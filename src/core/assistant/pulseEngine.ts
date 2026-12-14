/**
 * src/core/assistant/pulseEngine.ts
 * Pulse Engine: Generador rítmico multi-género con continuidad XY determinista,
 * acoplamiento a cambios de acordes, candados por canal, choke inteligente y arreglos 4x (A·A'·B·Fill).
 * Diseñado para cargarse 100% lazy (chunk separado) y ejecutarse en <2 ms.
 */

import { inferCategoryFromChannel } from '../../constants/drumKits';
import type { DrumCategoryKey } from '../../constants/drumSamples';
import type { ChordBlock, DrumStep, TimeSignature } from '../../utils/typeDefinitions';
import type {
  DrumGenreId,
  DrumGenreMeta,
  PulseGenerateInput,
  PulsePatternResult,
  PulseArrangementInput,
  PulseArrangementResult
} from './types';

// ============================================================================
// 1. CATÁLOGO DE ADNs DE GÉNERO
// ============================================================================

export const DRUM_GENRE_CATALOG: DrumGenreMeta[] = [
  { id: 'pop',       label: 'POP',  bpmMin: 95,  bpmMax: 132, defaultSwing: 4,  accentColor: '#5296c4' },
  { id: 'lofi',      label: 'LOFI', bpmMin: 66,  bpmMax: 95,  defaultSwing: 30, accentColor: '#8470cc' },
  { id: 'house',     label: 'HOUS', bpmMin: 116, bpmMax: 134, defaultSwing: 16, accentColor: '#5fab82' },
  { id: 'trap',      label: 'TRAP', bpmMin: 124, bpmMax: 168, defaultSwing: 6,  accentColor: '#b3598f' },
  { id: 'reggaeton', label: 'DMBW', bpmMin: 84,  bpmMax: 108, defaultSwing: 4,  accentColor: '#f0954b' },
  { id: 'afro',      label: 'AFRO', bpmMin: 96,  bpmMax: 122, defaultSwing: 14, accentColor: '#c29f46' },
  { id: 'funk',      label: 'FUNK', bpmMin: 92,  bpmMax: 118, defaultSwing: 24, accentColor: '#e5a93c' },
  { id: 'rock',      label: 'ROCK', bpmMin: 102, bpmMax: 152, defaultSwing: 2,  accentColor: '#d96b6b' },
  { id: 'dnb',       label: 'DNB',  bpmMin: 155, bpmMax: 185, defaultSwing: 4,  accentColor: '#2dd4bf' }
];

export function suggestGenreForBpm(bpm: number): DrumGenreId {
  for (const g of DRUM_GENRE_CATALOG) {
    if (bpm >= g.bpmMin && bpm <= g.bpmMax) return g.id;
  }
  if (bpm < 80) return 'lofi';
  if (bpm > 152) return 'dnb';
  return 'pop';
}

// ============================================================================
// 2. GRAMÁTICAS RÍTMICAS (BASE DE 16 PASOS NORMALIZADA [0..1])
//    Cada array de 16 números representa la afinidad musical de ese paso (0..1).
//    syncBoost define pesos adicionales que crecen cuando X (síncopa) sube.
// ============================================================================

interface RoleGrammar {
  base: number[];      // 16 pasos: esqueleto musical recto
  sync: number[];      // 16 pasos: acentos sincopados / ghost / rolls que emergen con X
  velFloor: number;    // velocity mínima (ghosts)
  velCeil: number;     // velocity máxima (acentos)
  maxDensityBias: number; // escala cuántos hits pueden sonar a densidad alta
}

type GenreGrammar = Partial<Record<DrumCategoryKey, RoleGrammar>>;

const GENRE_GRAMMARS: Record<DrumGenreId, GenreGrammar> = {
  pop: {
    kicks: {
      base: [1.0, 0.0, 0.08, 0.25, 0.0, 0.0, 0.35, 0.12, 0.88, 0.0, 0.42, 0.15, 0.0, 0.0, 0.28, 0.10],
      sync: [0.0, 0.12, 0.25, 0.55, 0.0, 0.18, 0.62, 0.40, 0.0, 0.22, 0.55, 0.48, 0.0, 0.15, 0.52, 0.35],
      velFloor: 0.72, velCeil: 0.98, maxDensityBias: 0.58
    },
    snares: {
      base: [0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.18, 0.0, 0.12, 0.0, 0.0, 1.0, 0.0, 0.0, 0.22],
      sync: [0.0, 0.0, 0.08, 0.16, 0.0, 0.0, 0.14, 0.42, 0.0, 0.36, 0.0, 0.18, 0.0, 0.0, 0.22, 0.46],
      velFloor: 0.32, velCeil: 0.95, maxDensityBias: 0.45
    },
    claps: {
      base: [0.0, 0.0, 0.0, 0.0, 0.82, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.88, 0.0, 0.16, 0.12],
      sync: [0.0, 0.0, 0.0, 0.12, 0.0, 0.0, 0.08, 0.18, 0.0, 0.0, 0.14, 0.20, 0.0, 0.0, 0.34, 0.28],
      velFloor: 0.58, velCeil: 0.88, maxDensityBias: 0.36
    },
    hihats_closed: {
      base: [0.95, 0.25, 0.88, 0.22, 0.92, 0.25, 0.85, 0.28, 0.95, 0.24, 0.88, 0.26, 0.92, 0.28, 0.84, 0.34],
      sync: [0.0, 0.45, 0.12, 0.52, 0.0, 0.48, 0.15, 0.55, 0.0, 0.44, 0.18, 0.58, 0.0, 0.48, 0.20, 0.62],
      velFloor: 0.34, velCeil: 0.84, maxDensityBias: 0.95
    },
    hihats_open: {
      base: [0.0, 0.0, 0.18, 0.0, 0.0, 0.0, 0.28, 0.0, 0.0, 0.0, 0.22, 0.0, 0.0, 0.0, 0.72, 0.0],
      sync: [0.0, 0.0, 0.36, 0.18, 0.0, 0.0, 0.42, 0.22, 0.0, 0.0, 0.46, 0.18, 0.0, 0.0, 0.55, 0.24],
      velFloor: 0.52, velCeil: 0.82, maxDensityBias: 0.32
    },
    crashes: {
      base: [0.42, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
      sync: [0.15, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.18, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
      velFloor: 0.55, velCeil: 0.80, maxDensityBias: 0.18
    },
    perc: {
      base: [0.0, 0.0, 0.24, 0.18, 0.0, 0.12, 0.30, 0.15, 0.0, 0.10, 0.28, 0.20, 0.0, 0.15, 0.32, 0.22],
      sync: [0.0, 0.28, 0.20, 0.52, 0.0, 0.30, 0.44, 0.48, 0.0, 0.32, 0.40, 0.54, 0.0, 0.28, 0.44, 0.48],
      velFloor: 0.38, velCeil: 0.76, maxDensityBias: 0.52
    }
  },

  lofi: {
    kicks: {
      base: [1.0, 0.0, 0.05, 0.18, 0.0, 0.0, 0.24, 0.42, 0.52, 0.0, 0.76, 0.22, 0.0, 0.0, 0.18, 0.32],
      sync: [0.0, 0.14, 0.12, 0.48, 0.0, 0.15, 0.35, 0.65, 0.0, 0.26, 0.55, 0.48, 0.0, 0.12, 0.38, 0.58],
      velFloor: 0.62, velCeil: 0.92, maxDensityBias: 0.48
    },
    snares: {
      base: [0.0, 0.0, 0.0, 0.0, 0.98, 0.0, 0.0, 0.24, 0.0, 0.26, 0.0, 0.0, 0.96, 0.0, 0.0, 0.30],
      sync: [0.0, 0.08, 0.12, 0.20, 0.0, 0.0, 0.18, 0.54, 0.0, 0.52, 0.14, 0.20, 0.0, 0.10, 0.24, 0.56],
      velFloor: 0.24, velCeil: 0.88, maxDensityBias: 0.48
    },
    claps: {
      base: [0.0, 0.0, 0.0, 0.0, 0.46, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.58, 0.0, 0.0, 0.0],
      sync: [0.0, 0.0, 0.0, 0.15, 0.0, 0.0, 0.0, 0.20, 0.0, 0.0, 0.12, 0.22, 0.0, 0.0, 0.24, 0.16],
      velFloor: 0.44, velCeil: 0.74, maxDensityBias: 0.26
    },
    hihats_closed: {
      base: [0.92, 0.12, 0.84, 0.14, 0.86, 0.12, 0.80, 0.20, 0.90, 0.14, 0.82, 0.18, 0.86, 0.16, 0.78, 0.26],
      sync: [0.0, 0.32, 0.12, 0.44, 0.0, 0.30, 0.14, 0.48, 0.0, 0.34, 0.16, 0.46, 0.0, 0.32, 0.18, 0.52],
      velFloor: 0.26, velCeil: 0.72, maxDensityBias: 0.82
    },
    hihats_open: {
      base: [0.0, 0.0, 0.12, 0.0, 0.0, 0.0, 0.20, 0.0, 0.0, 0.0, 0.18, 0.0, 0.0, 0.0, 0.56, 0.0],
      sync: [0.0, 0.0, 0.24, 0.18, 0.0, 0.0, 0.32, 0.22, 0.0, 0.0, 0.34, 0.24, 0.0, 0.0, 0.48, 0.20],
      velFloor: 0.38, velCeil: 0.68, maxDensityBias: 0.26
    },
    perc: {
      base: [0.0, 0.0, 0.18, 0.20, 0.0, 0.10, 0.22, 0.18, 0.0, 0.14, 0.22, 0.18, 0.0, 0.12, 0.26, 0.22],
      sync: [0.0, 0.26, 0.18, 0.54, 0.0, 0.28, 0.38, 0.48, 0.0, 0.30, 0.36, 0.52, 0.0, 0.26, 0.42, 0.46],
      velFloor: 0.28, velCeil: 0.66, maxDensityBias: 0.45
    }
  },

  house: {
    kicks: {
      base: [1.0, 0.0, 0.0, 0.0, 0.98, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.98, 0.0, 0.0, 0.16],
      sync: [0.0, 0.0, 0.08, 0.22, 0.0, 0.0, 0.10, 0.24, 0.0, 0.0, 0.10, 0.24, 0.0, 0.0, 0.22, 0.46],
      velFloor: 0.78, velCeil: 1.0, maxDensityBias: 0.55
    },
    snares: {
      base: [0.0, 0.0, 0.0, 0.0, 0.68, 0.0, 0.0, 0.12, 0.0, 0.0, 0.0, 0.0, 0.72, 0.0, 0.0, 0.18],
      sync: [0.0, 0.0, 0.0, 0.16, 0.0, 0.0, 0.14, 0.34, 0.0, 0.24, 0.0, 0.18, 0.0, 0.0, 0.16, 0.38],
      velFloor: 0.36, velCeil: 0.86, maxDensityBias: 0.38
    },
    claps: {
      base: [0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.12],
      sync: [0.0, 0.0, 0.0, 0.10, 0.0, 0.0, 0.08, 0.22, 0.0, 0.0, 0.0, 0.16, 0.0, 0.0, 0.26, 0.28],
      velFloor: 0.62, velCeil: 0.94, maxDensityBias: 0.34
    },
    hihats_closed: {
      base: [0.35, 0.30, 0.25, 0.42, 0.35, 0.32, 0.25, 0.44, 0.35, 0.30, 0.25, 0.42, 0.35, 0.34, 0.25, 0.48],
      sync: [0.15, 0.52, 0.15, 0.62, 0.15, 0.50, 0.15, 0.64, 0.15, 0.54, 0.15, 0.62, 0.15, 0.52, 0.15, 0.66],
      velFloor: 0.32, velCeil: 0.78, maxDensityBias: 0.88
    },
    hihats_open: {
      base: [0.0, 0.0, 0.96, 0.0, 0.0, 0.0, 0.94, 0.0, 0.0, 0.0, 0.96, 0.0, 0.0, 0.0, 0.94, 0.0],
      sync: [0.0, 0.0, 0.10, 0.16, 0.0, 0.0, 0.10, 0.18, 0.0, 0.0, 0.10, 0.18, 0.0, 0.0, 0.12, 0.22],
      velFloor: 0.62, velCeil: 0.88, maxDensityBias: 0.48
    },
    crashes: {
      base: [0.46, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
      sync: [0.12, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.15, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
      velFloor: 0.52, velCeil: 0.76, maxDensityBias: 0.18
    },
    perc: {
      base: [0.0, 0.16, 0.12, 0.44, 0.0, 0.14, 0.26, 0.30, 0.0, 0.16, 0.14, 0.46, 0.0, 0.18, 0.28, 0.34],
      sync: [0.0, 0.34, 0.18, 0.62, 0.0, 0.32, 0.42, 0.56, 0.0, 0.36, 0.22, 0.64, 0.0, 0.32, 0.44, 0.58],
      velFloor: 0.36, velCeil: 0.76, maxDensityBias: 0.55
    }
  },

  trap: {
    kicks: {
      base: [1.0, 0.0, 0.0, 0.22, 0.0, 0.0, 0.68, 0.28, 0.0, 0.0, 0.74, 0.24, 0.0, 0.16, 0.48, 0.18],
      sync: [0.0, 0.18, 0.14, 0.56, 0.0, 0.22, 0.52, 0.58, 0.0, 0.18, 0.58, 0.54, 0.0, 0.32, 0.58, 0.44],
      velFloor: 0.78, velCeil: 1.0, maxDensityBias: 0.52
    },
    snares: {
      base: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.12, 1.0, 0.0, 0.0, 0.16, 0.0, 0.0, 0.18, 0.22],
      sync: [0.0, 0.0, 0.0, 0.20, 0.0, 0.0, 0.14, 0.32, 0.0, 0.0, 0.12, 0.44, 0.0, 0.22, 0.46, 0.42],
      velFloor: 0.42, velCeil: 0.96, maxDensityBias: 0.36
    },
    claps: {
      base: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.96, 0.0, 0.0, 0.0, 0.0, 0.0, 0.14, 0.0],
      sync: [0.0, 0.0, 0.0, 0.10, 0.0, 0.0, 0.0, 0.18, 0.0, 0.0, 0.0, 0.22, 0.0, 0.0, 0.32, 0.24],
      velFloor: 0.66, velCeil: 0.94, maxDensityBias: 0.26
    },
    hihats_closed: {
      base: [0.96, 0.38, 0.92, 0.42, 0.94, 0.35, 0.92, 0.48, 0.95, 0.36, 0.92, 0.44, 0.94, 0.42, 0.92, 0.58],
      sync: [0.0, 0.64, 0.14, 0.68, 0.0, 0.62, 0.18, 0.72, 0.0, 0.58, 0.16, 0.70, 0.0, 0.66, 0.22, 0.78],
      velFloor: 0.32, velCeil: 0.86, maxDensityBias: 1.0
    },
    hihats_open: {
      base: [0.0, 0.0, 0.26, 0.0, 0.0, 0.0, 0.44, 0.0, 0.0, 0.0, 0.24, 0.0, 0.0, 0.0, 0.54, 0.0],
      sync: [0.0, 0.0, 0.36, 0.22, 0.0, 0.0, 0.46, 0.20, 0.0, 0.0, 0.38, 0.22, 0.0, 0.0, 0.52, 0.26],
      velFloor: 0.54, velCeil: 0.84, maxDensityBias: 0.34
    },
    perc: {
      base: [0.0, 0.0, 0.14, 0.28, 0.0, 0.0, 0.22, 0.18, 0.0, 0.0, 0.18, 0.34, 0.0, 0.0, 0.28, 0.22],
      sync: [0.0, 0.22, 0.16, 0.56, 0.0, 0.26, 0.38, 0.46, 0.0, 0.20, 0.28, 0.58, 0.0, 0.28, 0.44, 0.48],
      velFloor: 0.40, velCeil: 0.78, maxDensityBias: 0.42
    }
  },

  reggaeton: {
    kicks: {
      base: [1.0, 0.0, 0.0, 0.0, 0.96, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.96, 0.0, 0.0, 0.0],
      sync: [0.0, 0.0, 0.14, 0.24, 0.0, 0.0, 0.16, 0.18, 0.0, 0.0, 0.22, 0.24, 0.0, 0.0, 0.26, 0.32],
      velFloor: 0.80, velCeil: 1.0, maxDensityBias: 0.52
    },
    snares: {
      base: [0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.96, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.96, 0.0],
      sync: [0.0, 0.0, 0.12, 0.0, 0.0, 0.10, 0.0, 0.22, 0.0, 0.12, 0.16, 0.0, 0.0, 0.14, 0.0, 0.36],
      velFloor: 0.64, velCeil: 0.96, maxDensityBias: 0.52
    },
    claps: {
      base: [0.0, 0.0, 0.0, 0.48, 0.0, 0.0, 0.52, 0.0, 0.0, 0.0, 0.0, 0.48, 0.0, 0.0, 0.56, 0.0],
      sync: [0.0, 0.0, 0.0, 0.22, 0.0, 0.0, 0.26, 0.16, 0.0, 0.0, 0.0, 0.22, 0.0, 0.0, 0.30, 0.22],
      velFloor: 0.52, velCeil: 0.86, maxDensityBias: 0.38
    },
    hihats_closed: {
      base: [0.84, 0.20, 0.82, 0.30, 0.84, 0.20, 0.82, 0.28, 0.84, 0.20, 0.82, 0.30, 0.84, 0.22, 0.82, 0.34],
      sync: [0.0, 0.42, 0.16, 0.46, 0.0, 0.42, 0.16, 0.48, 0.0, 0.44, 0.16, 0.48, 0.0, 0.46, 0.18, 0.56],
      velFloor: 0.34, velCeil: 0.80, maxDensityBias: 0.86
    },
    hihats_open: {
      base: [0.0, 0.0, 0.24, 0.0, 0.0, 0.0, 0.18, 0.0, 0.0, 0.0, 0.28, 0.0, 0.0, 0.0, 0.42, 0.0],
      sync: [0.0, 0.0, 0.36, 0.12, 0.0, 0.0, 0.26, 0.18, 0.0, 0.0, 0.38, 0.12, 0.0, 0.0, 0.48, 0.20],
      velFloor: 0.52, velCeil: 0.80, maxDensityBias: 0.30
    },
    perc: {
      base: [0.0, 0.14, 0.24, 0.38, 0.0, 0.18, 0.36, 0.16, 0.0, 0.14, 0.26, 0.38, 0.0, 0.20, 0.36, 0.22],
      sync: [0.0, 0.32, 0.26, 0.44, 0.0, 0.36, 0.40, 0.42, 0.0, 0.34, 0.28, 0.44, 0.0, 0.38, 0.42, 0.48],
      velFloor: 0.40, velCeil: 0.78, maxDensityBias: 0.52
    }
  },

  afro: {
    kicks: {
      base: [1.0, 0.0, 0.0, 0.58, 0.0, 0.0, 0.44, 0.0, 0.86, 0.0, 0.52, 0.0, 0.76, 0.0, 0.26, 0.0],
      sync: [0.0, 0.14, 0.18, 0.62, 0.0, 0.12, 0.64, 0.28, 0.0, 0.20, 0.60, 0.34, 0.0, 0.16, 0.52, 0.30],
      velFloor: 0.72, velCeil: 0.96, maxDensityBias: 0.58
    },
    snares: {
      base: [0.0, 0.0, 0.0, 0.74, 0.0, 0.0, 0.88, 0.0, 0.0, 0.0, 0.0, 0.82, 0.0, 0.0, 0.78, 0.0],
      sync: [0.0, 0.0, 0.16, 0.40, 0.0, 0.16, 0.32, 0.26, 0.0, 0.20, 0.22, 0.40, 0.0, 0.18, 0.36, 0.34],
      velFloor: 0.46, velCeil: 0.90, maxDensityBias: 0.52
    },
    claps: {
      base: [0.0, 0.0, 0.0, 0.36, 0.44, 0.0, 0.42, 0.0, 0.0, 0.0, 0.0, 0.44, 0.46, 0.0, 0.38, 0.0],
      sync: [0.0, 0.0, 0.12, 0.34, 0.0, 0.12, 0.36, 0.20, 0.0, 0.0, 0.20, 0.38, 0.0, 0.16, 0.36, 0.22],
      velFloor: 0.48, velCeil: 0.84, maxDensityBias: 0.42
    },
    hihats_closed: {
      base: [0.88, 0.34, 0.84, 0.46, 0.86, 0.34, 0.84, 0.44, 0.88, 0.36, 0.84, 0.48, 0.86, 0.36, 0.84, 0.46],
      sync: [0.0, 0.52, 0.18, 0.58, 0.0, 0.54, 0.18, 0.56, 0.0, 0.54, 0.20, 0.60, 0.0, 0.56, 0.20, 0.58],
      velFloor: 0.30, velCeil: 0.78, maxDensityBias: 0.94
    },
    hihats_open: {
      base: [0.0, 0.0, 0.34, 0.0, 0.0, 0.0, 0.22, 0.0, 0.0, 0.0, 0.36, 0.0, 0.0, 0.0, 0.44, 0.0],
      sync: [0.0, 0.0, 0.42, 0.16, 0.0, 0.0, 0.36, 0.20, 0.0, 0.0, 0.44, 0.18, 0.0, 0.0, 0.50, 0.22],
      velFloor: 0.48, velCeil: 0.78, maxDensityBias: 0.34
    },
    perc: {
      base: [0.18, 0.0, 0.38, 0.42, 0.0, 0.26, 0.46, 0.20, 0.16, 0.0, 0.40, 0.44, 0.0, 0.28, 0.46, 0.26],
      sync: [0.0, 0.36, 0.30, 0.56, 0.0, 0.44, 0.48, 0.44, 0.0, 0.38, 0.32, 0.58, 0.0, 0.44, 0.50, 0.48],
      velFloor: 0.36, velCeil: 0.80, maxDensityBias: 0.64
    }
  },

  funk: {
    kicks: {
      base: [1.0, 0.0, 0.24, 0.20, 0.0, 0.0, 0.22, 0.58, 0.36, 0.0, 0.88, 0.22, 0.0, 0.0, 0.30, 0.24],
      sync: [0.0, 0.16, 0.38, 0.48, 0.0, 0.14, 0.44, 0.74, 0.0, 0.24, 0.62, 0.48, 0.0, 0.18, 0.46, 0.54],
      velFloor: 0.70, velCeil: 0.98, maxDensityBias: 0.56
    },
    snares: {
      base: [0.0, 0.0, 0.0, 0.10, 1.0, 0.0, 0.0, 0.38, 0.0, 0.44, 0.0, 0.14, 1.0, 0.0, 0.0, 0.42],
      sync: [0.0, 0.14, 0.12, 0.32, 0.0, 0.12, 0.20, 0.68, 0.0, 0.70, 0.12, 0.36, 0.0, 0.14, 0.24, 0.68],
      velFloor: 0.26, velCeil: 0.96, maxDensityBias: 0.58
    },
    claps: {
      base: [0.0, 0.0, 0.0, 0.0, 0.58, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.64, 0.0, 0.0, 0.14],
      sync: [0.0, 0.0, 0.0, 0.14, 0.0, 0.0, 0.12, 0.24, 0.0, 0.0, 0.18, 0.20, 0.0, 0.0, 0.26, 0.24],
      velFloor: 0.54, velCeil: 0.86, maxDensityBias: 0.30
    },
    hihats_closed: {
      base: [0.96, 0.54, 0.90, 0.50, 0.92, 0.52, 0.88, 0.56, 0.96, 0.52, 0.90, 0.54, 0.92, 0.54, 0.88, 0.60],
      sync: [0.0, 0.62, 0.16, 0.64, 0.0, 0.60, 0.18, 0.66, 0.0, 0.62, 0.18, 0.64, 0.0, 0.62, 0.20, 0.68],
      velFloor: 0.30, velCeil: 0.86, maxDensityBias: 0.96
    },
    hihats_open: {
      base: [0.0, 0.0, 0.42, 0.0, 0.0, 0.0, 0.28, 0.0, 0.0, 0.0, 0.48, 0.0, 0.0, 0.0, 0.64, 0.0],
      sync: [0.0, 0.0, 0.46, 0.22, 0.0, 0.0, 0.42, 0.24, 0.0, 0.0, 0.52, 0.24, 0.0, 0.0, 0.56, 0.26],
      velFloor: 0.54, velCeil: 0.86, maxDensityBias: 0.36
    },
    perc: {
      base: [0.0, 0.16, 0.24, 0.30, 0.0, 0.18, 0.28, 0.22, 0.0, 0.16, 0.28, 0.32, 0.0, 0.18, 0.32, 0.26],
      sync: [0.0, 0.34, 0.26, 0.56, 0.0, 0.36, 0.44, 0.50, 0.0, 0.36, 0.32, 0.56, 0.0, 0.36, 0.48, 0.52],
      velFloor: 0.36, velCeil: 0.78, maxDensityBias: 0.52
    }
  },

  rock: {
    kicks: {
      base: [1.0, 0.0, 0.42, 0.14, 0.0, 0.0, 0.22, 0.24, 0.96, 0.0, 0.76, 0.16, 0.0, 0.0, 0.32, 0.18],
      sync: [0.0, 0.10, 0.36, 0.44, 0.0, 0.12, 0.38, 0.48, 0.0, 0.14, 0.44, 0.42, 0.0, 0.14, 0.48, 0.46],
      velFloor: 0.78, velCeil: 1.0, maxDensityBias: 0.56
    },
    snares: {
      base: [0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.12, 0.0, 0.10, 0.0, 0.0, 1.0, 0.0, 0.16, 0.22],
      sync: [0.0, 0.0, 0.08, 0.14, 0.0, 0.0, 0.16, 0.34, 0.0, 0.30, 0.0, 0.16, 0.0, 0.10, 0.36, 0.48],
      velFloor: 0.40, velCeil: 1.0, maxDensityBias: 0.42
    },
    claps: {
      base: [0.0, 0.0, 0.0, 0.0, 0.28, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.34, 0.0, 0.0, 0.0],
      sync: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.12, 0.0, 0.0, 0.0, 0.12, 0.0, 0.0, 0.18, 0.16],
      velFloor: 0.56, velCeil: 0.82, maxDensityBias: 0.22
    },
    hihats_closed: {
      base: [0.96, 0.14, 0.90, 0.14, 0.94, 0.14, 0.88, 0.16, 0.96, 0.14, 0.90, 0.16, 0.94, 0.16, 0.88, 0.22],
      sync: [0.0, 0.34, 0.12, 0.36, 0.0, 0.34, 0.12, 0.38, 0.0, 0.34, 0.12, 0.38, 0.0, 0.36, 0.14, 0.46],
      velFloor: 0.44, velCeil: 0.90, maxDensityBias: 0.86
    },
    hihats_open: {
      base: [0.22, 0.0, 0.28, 0.0, 0.24, 0.0, 0.32, 0.0, 0.26, 0.0, 0.32, 0.0, 0.24, 0.0, 0.62, 0.0],
      sync: [0.0, 0.0, 0.32, 0.12, 0.0, 0.0, 0.36, 0.16, 0.0, 0.0, 0.38, 0.16, 0.0, 0.0, 0.48, 0.22],
      velFloor: 0.62, velCeil: 0.88, maxDensityBias: 0.38
    },
    crashes: {
      base: [0.74, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.24, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
      sync: [0.16, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.30, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
      velFloor: 0.66, velCeil: 0.90, maxDensityBias: 0.24
    }
  },

  dnb: {
    kicks: {
      base: [1.0, 0.0, 0.10, 0.18, 0.0, 0.0, 0.18, 0.0, 0.12, 0.0, 0.96, 0.16, 0.0, 0.0, 0.22, 0.10],
      sync: [0.0, 0.14, 0.32, 0.44, 0.0, 0.12, 0.40, 0.22, 0.0, 0.24, 0.30, 0.44, 0.0, 0.14, 0.48, 0.32],
      velFloor: 0.78, velCeil: 1.0, maxDensityBias: 0.48
    },
    snares: {
      base: [0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.56, 0.0, 0.62, 0.0, 0.0, 1.0, 0.0, 0.0, 0.52],
      sync: [0.0, 0.16, 0.12, 0.22, 0.0, 0.14, 0.20, 0.76, 0.0, 0.78, 0.12, 0.26, 0.0, 0.14, 0.24, 0.74],
      velFloor: 0.28, velCeil: 0.98, maxDensityBias: 0.62
    },
    claps: {
      base: [0.0, 0.0, 0.0, 0.0, 0.54, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.62, 0.0, 0.0, 0.14],
      sync: [0.0, 0.0, 0.0, 0.12, 0.0, 0.0, 0.0, 0.20, 0.0, 0.20, 0.0, 0.12, 0.0, 0.0, 0.24, 0.26],
      velFloor: 0.54, velCeil: 0.86, maxDensityBias: 0.28
    },
    hihats_closed: {
      base: [0.96, 0.54, 0.94, 0.52, 0.94, 0.54, 0.92, 0.60, 0.96, 0.58, 0.94, 0.54, 0.94, 0.56, 0.92, 0.64],
      sync: [0.0, 0.66, 0.18, 0.68, 0.0, 0.66, 0.18, 0.72, 0.0, 0.68, 0.18, 0.68, 0.0, 0.68, 0.20, 0.74],
      velFloor: 0.34, velCeil: 0.88, maxDensityBias: 1.0
    },
    hihats_open: {
      base: [0.0, 0.0, 0.34, 0.0, 0.0, 0.0, 0.30, 0.0, 0.0, 0.0, 0.36, 0.0, 0.0, 0.0, 0.56, 0.0],
      sync: [0.0, 0.0, 0.44, 0.18, 0.0, 0.0, 0.42, 0.22, 0.0, 0.0, 0.46, 0.18, 0.0, 0.0, 0.58, 0.26],
      velFloor: 0.54, velCeil: 0.86, maxDensityBias: 0.36
    },
    crashes: {
      base: [0.52, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
      sync: [0.18, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.22, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
      velFloor: 0.58, velCeil: 0.82, maxDensityBias: 0.20
    }
  }
};

// Fallback genérico para categorías secundarias (toms, rides, fx)
const FALLBACK_ROLE_GRAMMAR: Record<'toms' | 'rides' | 'fx' | 'perc', RoleGrammar> = {
  toms: {
    base: [0.0, 0.0, 0.0, 0.18, 0.0, 0.0, 0.22, 0.14, 0.0, 0.0, 0.20, 0.18, 0.0, 0.18, 0.34, 0.38],
    sync: [0.0, 0.14, 0.18, 0.36, 0.0, 0.16, 0.32, 0.34, 0.0, 0.18, 0.30, 0.38, 0.0, 0.28, 0.46, 0.56],
    velFloor: 0.44, velCeil: 0.86, maxDensityBias: 0.40
  },
  rides: {
    base: [0.88, 0.0, 0.78, 0.0, 0.84, 0.0, 0.76, 0.12, 0.88, 0.0, 0.78, 0.12, 0.84, 0.0, 0.76, 0.18],
    sync: [0.0, 0.24, 0.14, 0.34, 0.0, 0.24, 0.14, 0.38, 0.0, 0.26, 0.14, 0.38, 0.0, 0.26, 0.16, 0.42],
    velFloor: 0.36, velCeil: 0.78, maxDensityBias: 0.76
  },
  perc: {
    base: [0.0, 0.0, 0.24, 0.26, 0.0, 0.14, 0.30, 0.20, 0.0, 0.14, 0.26, 0.28, 0.0, 0.16, 0.32, 0.26],
    sync: [0.0, 0.30, 0.22, 0.54, 0.0, 0.32, 0.42, 0.48, 0.0, 0.34, 0.36, 0.54, 0.0, 0.32, 0.44, 0.50],
    velFloor: 0.36, velCeil: 0.76, maxDensityBias: 0.50
  },
  fx: {
    base: [0.36, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.16, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.24],
    sync: [0.12, 0.0, 0.0, 0.14, 0.0, 0.0, 0.12, 0.0, 0.18, 0.0, 0.0, 0.16, 0.0, 0.0, 0.20, 0.34],
    velFloor: 0.48, velCeil: 0.78, maxDensityBias: 0.22
  }
};

// ============================================================================
// 3. HASH DETERMINISTA + RE-MUESTREO A CUALQUIER LONGITUD DE PASOS
// ============================================================================

function hashFloat(seed: number, salt: string): number {
  let h = (seed ^ 0x811c9dc5) >>> 0;
  for (let i = 0; i < salt.length; i++) {
    h ^= salt.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296; // [0, 1)
}

/**
 * Mapea un paso `stepIdx` en una grilla de longitud `len` al peso correspondiente
 * de una plantilla de 16 pasos (conservando el pulso musical en 8, 12, 16, 24, 32, etc.).
 */
function sampleWeight16(template16: number[], stepIdx: number, len: number): number {
  if (len === 16) return template16[stepIdx];
  if (len === 32) {
    // 32 pasos = 1/32 (dos sub-pasos por cada 1/16): pasos pares heredan el 16o, impares son redobles
    if (stepIdx % 2 === 0) return template16[stepIdx >> 1];
    return template16[stepIdx >> 1] * 0.48;
  }
  if (len === 8) {
    return template16[(stepIdx * 2) % 16];
  }

  // Remuestreo por fase musical normalizada [0, 1) con captura del vecino más fuerte cercano
  const phase = (stepIdx / Math.max(1, len)) * 16;
  const lo = Math.floor(phase) % 16;
  const frac = phase - Math.floor(phase);
  const hi = (lo + 1) % 16;
  return template16[lo] * (1 - frac) + template16[hi] * frac;
}

/**
 * Extrae las posiciones de pasos [0..patternLength-1] donde caen cambios de acordes
 * para acoplar el groove del Kick a la armonía de la canción.
 */
function extractChordAnchorSteps(
  chordBlocks: ChordBlock[] | undefined,
  patternLength: number,
  timeSignature: TimeSignature = '4/4'
): Set<number> {
  const anchors = new Set<number>();
  if (!chordBlocks || chordBlocks.length === 0) return anchors;

  const beatsPerMeasure = timeSignature === '3/4' ? 3 : timeSignature === '6/8' ? 6 : 4;
  for (const blk of chordBlocks) {
    const beatInBar = ((blk.startBeat % beatsPerMeasure) + beatsPerMeasure) % beatsPerMeasure;
    const stepIdx = Math.round((beatInBar / beatsPerMeasure) * patternLength) % patternLength;
    anchors.add(stepIdx);
  }
  return anchors;
}

// ============================================================================
// 4. GENERADOR DE PATRÓN PRINCIPAL (CONTINUO POR SEMILLA + PAD XY)
// ============================================================================

export function generatePulsePattern(input: PulseGenerateInput): PulsePatternResult {
  const {
    channels,
    patternLength,
    genre,
    syncopation,
    density,
    seed,
    timeSignature = '4/4',
    lockedChannelIds = [],
    onlyChannelId,
    chordCoupling = true,
    chordBlocks,
    variation = 'A'
  } = input;

  const safeLen = Math.max(4, Math.min(32, Math.round(patternLength || 16)));
  const syncX = Math.max(0, Math.min(1, syncopation));
  const baseDensY = Math.max(0, Math.min(1, density));

  // Ajustes estructurales por variación (A, A', B, Fill)
  const effDensity =
    variation === 'A_prime' ? Math.min(1, baseDensY + 0.14) :
    variation === 'B'       ? Math.min(1, Math.max(0.2, baseDensY + 0.06)) :
    variation === 'fill'    ? Math.min(1, baseDensY + 0.24) :
    baseDensY;

  const effSync =
    variation === 'A_prime' ? Math.min(1, syncX + 0.08) :
    variation === 'B'       ? Math.min(1, syncX + 0.18) :
    variation === 'fill'    ? Math.min(1, syncX + 0.16) :
    syncX;

  const lockedSet = new Set(lockedChannelIds);
  const genreGrammar = GENRE_GRAMMARS[genre] || GENRE_GRAMMARS.pop;
  const genreMeta = DRUM_GENRE_CATALOG.find((g) => g.id === genre) || DRUM_GENRE_CATALOG[0];
  const chordAnchors = chordCoupling
    ? extractChordAnchorSteps(chordBlocks, safeLen, timeSignature)
    : new Set<number>();

  // Semilla ligeramente desplazada por variación pero manteniendo la columna vertebral del beat
  const varSeedOffset =
    variation === 'A_prime' ? 17 :
    variation === 'B'       ? 41 :
    variation === 'fill'    ? 73 : 0;

  const channelSteps: Record<string, DrumStep[]> = {};

  // Primer pase: generar cada canal desbloqueado
  const categoryById = new Map<string, DrumCategoryKey>();

  for (const ch of channels) {
    const category = inferCategoryFromChannel(ch);
    categoryById.set(ch.id, category);

    if (onlyChannelId && ch.id !== onlyChannelId) continue;
    if (!onlyChannelId && lockedSet.has(ch.id)) continue;

    const grammar: RoleGrammar | undefined =
      genreGrammar[category] ||
      (category === 'toms' || category === 'rides' || category === 'perc' || category === 'fx'
        ? FALLBACK_ROLE_GRAMMAR[category]
        : FALLBACK_ROLE_GRAMMAR.perc);

    if (!grammar) continue;

    const steps: DrumStep[] = Array.from({ length: safeLen }, () => ({ isActive: false, velocity: 0.8 }));

    // Calcular puntuación continua de cada paso -> umbral dinámico dependiente de Y (effDensity)
    // Esto garantiza que arrastrar el Pad XY añada/quite golpes de forma monotónica y musical!
    const threshold = 0.86 - effDensity * 0.72; // density=0 -> ~0.86 (solo anclas), density=1 -> ~0.14

    for (let i = 0; i < safeLen; i++) {
      const baseW = sampleWeight16(grammar.base, i, safeLen);
      const syncW = sampleWeight16(grammar.sync, i, safeLen);

      // Mezcla suave entre recto (base) y sincopado (sync) según X
      let score = baseW * (1 - effSync * 0.24) + syncW * effSync * 0.82;

      // Acoplamiento armónico: reforzar Kick (y leve Crash en step 0) donde cambian los acordes
      if (chordAnchors.has(i)) {
        if (category === 'kicks') {
          score += i === 0 ? 0.20 : 0.34;
        } else if (category === 'perc' && effDensity > 0.35) {
          score += 0.16;
        }
      }

      // Comportamiento especial para Fill (segunda mitad del compás = crescendo de snare/toms/claps)
      const isSecondHalf = i >= Math.floor(safeLen * 0.5);
      const isLastQuarter = i >= Math.floor(safeLen * 0.75);
      if (variation === 'fill') {
        if (category === 'kicks' && isLastQuarter) {
          score *= 0.22; // Abrir hueco de graves para el redoble
        } else if (category === 'snares' && isLastQuarter) {
          score = Math.max(score, 0.42 + ((i - Math.floor(safeLen * 0.75)) / Math.max(1, safeLen * 0.25)) * 0.55);
        } else if ((category === 'toms' || category === 'claps') && isSecondHalf) {
          score += 0.32;
        } else if (category === 'hihats_closed' && isLastQuarter) {
          score *= 0.25;
        } else if (category === 'crashes' && i === 0) {
          score = 0.92;
        }
      } else if (variation === 'B') {
        // Sección B: más presencia de open hat / ride y ligero aire en el primer compás
        if (category === 'hihats_open' || category === 'rides') score += 0.18;
        if (category === 'crashes' && i === 0) score = Math.max(score, 0.78);
      }

      // Ruido determinista suave de la semilla para variedad entre tiradas 🎲
      const rndCore = hashFloat(seed, `${genre}:${ch.id}:${i}`);
      const rndVar = varSeedOffset > 0 ? hashFloat(seed + varSeedOffset, `${genre}:${ch.id}:${i}`) : rndCore;
      const noise = (rndCore * 0.72 + rndVar * 0.28 - 0.5) * 0.30;

      // Las anclas muy fuertes (>0.92) nunca desaparecen por ruido
      const finalScore = baseW >= 0.92 ? baseW + Math.max(0, noise * 0.25) : score + noise;

      // Redoble característico de Trap en Hi-Hat cerrado a densidad media-alta
      let isTrapRoll = false;
      if (genre === 'trap' && category === 'hihats_closed' && effDensity >= 0.42) {
        const rollAnchor = Math.floor(hashFloat(seed + varSeedOffset, `trap-roll:${ch.id}`) * 4);
        const rollStart = rollAnchor * Math.max(2, Math.floor(safeLen / 4)) + Math.max(1, Math.floor(safeLen / 8));
        if (i >= rollStart && i <= Math.min(safeLen - 1, rollStart + 2)) {
          isTrapRoll = true;
        }
      }

      const active = isTrapRoll || finalScore >= threshold;

      if (active) {
        // Dinámica orgánica de velocity (Groove shaping):
        // - Pasos fuertes de base -> cerca de velCeil
        // - Pasos sincopados / ghost notes -> cerca de velFloor
        const velFactor = Math.max(0, Math.min(1, baseW * 0.75 + (finalScore - threshold) * 0.45));
        let vel = grammar.velFloor + velFactor * (grammar.velCeil - grammar.velFloor);

        // Micro-variación humana determinista (±0.06)
        const humanJitter = (hashFloat(seed + 991, `vel:${ch.id}:${i}`) - 0.5) * 0.12;
        vel += humanJitter;

        // Rampa de velocity en fills o trap rolls
        if (variation === 'fill' && isLastQuarter && (category === 'snares' || category === 'toms')) {
          const ramp = (i - Math.floor(safeLen * 0.75)) / Math.max(1, safeLen - Math.floor(safeLen * 0.75));
          vel = 0.52 + ramp * 0.46;
        } else if (isTrapRoll) {
          vel = 0.46 + ((i % 3) / 3) * 0.34;
        }

        steps[i] = {
          isActive: true,
          velocity: Math.max(0.22, Math.min(1.0, Number(vel.toFixed(2))))
        };
      }
    }

    // Garantía musical: en Kick o Snare (si no está en modo minimal extremo) asegurar al menos 1 golpe
    if ((category === 'kicks' || category === 'snares') && !steps.some((s) => s.isActive)) {
      let bestStep = 0;
      let bestVal = -1;
      for (let i = 0; i < safeLen; i++) {
        const v = sampleWeight16(grammar.base, i, safeLen);
        if (v > bestVal) {
          bestVal = v;
          bestStep = i;
        }
      }
      steps[bestStep] = { isActive: true, velocity: grammar.velCeil };
    }

    channelSteps[ch.id] = steps;
  }

  // Segundo pase: choke inteligente entre hihat_open y hihat_closed (como un baterista real)
  if (!onlyChannelId) {
    let closedId: string | null = null;
    let openId: string | null = null;
    categoryById.forEach((cat, id) => {
      if (cat === 'hihats_closed' && channelSteps[id]) closedId = id;
      if (cat === 'hihats_open' && channelSteps[id]) openId = id;
    });

    if (closedId && openId) {
      const closedArr = channelSteps[closedId];
      const openArr = channelSteps[openId];
      for (let i = 0; i < safeLen; i++) {
        if (openArr[i]?.isActive && closedArr[i]?.isActive) {
          // El open hat reemplaza al closed hat en el mismo paso
          closedArr[i] = { isActive: false, velocity: closedArr[i].velocity };
        }
      }
    }
  }

  return {
    channelSteps,
    recommendedSwing: genreMeta.defaultSwing
  };
}

// ============================================================================
// 5. GENERADOR DE ARREGLO 4× (A · A' · B · FILL + PATTERN CHAIN ARRANGER)
// ============================================================================

export function generatePulseArrangement(input: PulseArrangementInput): PulseArrangementResult {
  const {
    channels,
    patternLength,
    startPatternIndex,
    genre,
    syncopation,
    density,
    seed,
    timeSignature = '4/4',
    lockedChannelIds = [],
    chordCoupling = true,
    chordBlocks
  } = input;

  const baseIdx = Math.max(0, startPatternIndex);
  const genreMeta = DRUM_GENRE_CATALOG.find((g) => g.id === genre) || DRUM_GENRE_CATALOG[0];
  const variations: Array<{ key: 'A' | 'A_prime' | 'B' | 'fill'; label: string }> = [
    { key: 'A',       label: `${genreMeta.label} A` },
    { key: 'A_prime', label: `${genreMeta.label} A'` },
    { key: 'B',       label: `${genreMeta.label} B` },
    { key: 'fill',    label: `${genreMeta.label} FILL` }
  ];

  const patterns = variations.map((v, offset) => {
    const res = generatePulsePattern({
      channels,
      patternLength,
      genre,
      syncopation,
      density,
      seed,
      timeSignature,
      lockedChannelIds,
      chordCoupling,
      chordBlocks,
      variation: v.key
    });
    return {
      patternIndex: baseIdx + offset,
      name: v.label,
      channelSteps: res.channelSteps
    };
  });

  // Calcular compases objetivo según los chordBlocks del proyecto (mínimo 4, múltiplo de 4)
  const beatsPerMeasure = timeSignature === '3/4' ? 3 : timeSignature === '6/8' ? 6 : 4;
  const maxChordBeat = (chordBlocks || []).reduce((m, b) => Math.max(m, b.startBeat + b.durationBeats), 0);
  const songMeasures = maxChordBeat > 0
    ? Math.max(4, Math.ceil(maxChordBeat / beatsPerMeasure))
    : 4;

  // Secuencia musical de compases:
  // 4 compases -> A, A', A, Fill
  // 8+ compases -> bloques de 4 alternando [A, A', A, Fill] y [B, A', B, Fill]
  const chainClips: PulseArrangementResult['chainClips'] = [];
  for (let m = 0; m < songMeasures; m++) {
    const posInPhrase = m % 4;
    const phraseIndex = Math.floor(m / 4);
    let offset = 0;
    if (posInPhrase === 3) {
      offset = 3; // Fill al cierre de cada 4 compases
    } else if (posInPhrase === 1) {
      offset = 1; // A'
    } else if (phraseIndex % 2 === 1) {
      offset = 2; // B en la segunda frase
    } else {
      offset = 0; // A
    }

    chainClips.push({
      patternIndex: baseIdx + offset,
      startMeasure: m,
      durationMeasures: 1,
      laneIndex: 0
    });
  }

  return {
    patterns,
    chainClips,
    recommendedSwing: genreMeta.defaultSwing
  };
}
