/**
 * src/core/assistant/types.ts
 * Tipos ligeros compartidos (solo TypeScript, 0 bytes en runtime) para los motores creativos lazy.
 */

import type { ChordBlock, ChordSuggestion, NoteClass, ScaleType, PianoRollTrack, ChannelConfig, DrumChannel, DrumStep, TimeSignature, MelodyNote } from '../../utils/typeDefinitions';

export type HarmonicRole = 'reposo' | 'subdominante' | 'tension' | 'spicy' | 'exotic';

export interface TimelineGap {
  id: string;
  startBeat: number;
  durationBeats: number;
  leftChord: string | null;
  rightChord: string | null;
  kind: 'bridge' | 'tail';
}

export interface BridgeChordStep {
  chord: string;
  durationBeats: number;
  role: HarmonicRole;
  tension: number;
}

export interface BridgeOption {
  id: string;
  chords: BridgeChordStep[];
  /** Curva normalizada [0..1] desde el acorde origen -> puente -> acorde destino para render SVG */
  tensionCurve: number[];
  accentRole: HarmonicRole;
  score: number;
}

export interface OrbitCandidate {
  chord: string;
  role: HarmonicRole;
  tension: number;
  affinity: number;
}

export interface MelodyPitchWeightMap {
  /** Peso acumulado por clase de pitch (0..11) */
  weights: number[];
  totalWeight: number;
}

export interface MagneticFieldInput {
  key: NoteClass;
  scale: ScaleType;
  chordBlocks: ChordBlock[];
  selectedChordId?: string | null;
  activeGap?: {
    startBeat: number;
    durationBeats: number;
    leftChord: string | null;
    rightChord: string | null;
  } | null;
  tracks?: PianoRollTrack[];
  channels?: Record<string, ChannelConfig>;
  temperature: number; // 0..1
}

export interface BridgeSolveInput {
  leftChord: string | null;
  rightChord: string | null;
  startBeat: number;
  durationBeats: number;
  steps?: 1 | 2 | 4;
  key: NoteClass;
  scale: ScaleType;
  temperature: number; // 0..1
  tracks?: PianoRollTrack[];
  channels?: Record<string, ChannelConfig>;
  seed?: number;
}

export interface OrbitSolveInput {
  chord: string;
  leftChord: string | null;
  rightChord: string | null;
  startBeat: number;
  durationBeats: number;
  key: NoteClass;
  scale: ScaleType;
  temperature: number; // 0..1
  tracks?: PianoRollTrack[];
  channels?: Record<string, ChannelConfig>;
}

export type MagneticFieldResult = ChordSuggestion[];

// --- Pulse Engine (Drum Sequencer) ---

export type DrumGenreId =
  | 'pop'
  | 'lofi'
  | 'house'
  | 'trap'
  | 'reggaeton'
  | 'afro'
  | 'funk'
  | 'rock'
  | 'dnb';

export interface DrumGenreMeta {
  id: DrumGenreId;
  label: string;
  bpmMin: number;
  bpmMax: number;
  defaultSwing: number;
  accentColor: string;
}

export interface PulseGenerateInput {
  channels: DrumChannel[];
  patternLength: number;
  genre: DrumGenreId;
  /** X del Pad XY: 0 = recto/cuadrado, 1 = sincopado/roto */
  syncopation: number;
  /** Y del Pad XY: 0 = minimal/aireado, 1 = denso/explosivo */
  density: number;
  seed: number;
  timeSignature?: TimeSignature;
  /** IDs de canales bloqueados que no se modifican */
  lockedChannelIds?: string[];
  /** Si se especifica, solo regenera este canal (re-roll quirúrgico) */
  onlyChannelId?: string;
  /** Acoplar acentos de kick/perc a los cambios de chordBlocks */
  chordCoupling?: boolean;
  chordBlocks?: ChordBlock[];
  /** Tipo de variación estructural */
  variation?: 'A' | 'A_prime' | 'B' | 'fill';
}

export interface PulsePatternResult {
  /** Mapa channelId -> array de DrumStep de longitud patternLength */
  channelSteps: Record<string, DrumStep[]>;
  recommendedSwing: number;
}

export interface PulseArrangementInput {
  channels: DrumChannel[];
  patternLength: number;
  startPatternIndex: number;
  genre: DrumGenreId;
  syncopation: number;
  density: number;
  seed: number;
  timeSignature?: TimeSignature;
  lockedChannelIds?: string[];
  chordCoupling?: boolean;
  chordBlocks?: ChordBlock[];
}

export interface PulseArrangementResult {
  /** 4 patrones generados: [A, A', B, Fill] */
  patterns: Array<{
    patternIndex: number;
    name: string;
    channelSteps: Record<string, DrumStep[]>;
  }>;
  /** Clips encadenados listos para PatternChainArranger */
  chainClips: Array<{
    patternIndex: number;
    startMeasure: number;
    durationMeasures: number;
    laneIndex: number;
  }>;
  recommendedSwing: number;
}

// --- Fase 2: Oído Prisma, Armonizador de Melodía y Sección B ---

export interface KeySuggestion {
  key: NoteClass;
  scale: ScaleType;
  /** Etiqueta compacta visual: ej. "C", "Am", "D dor", "F lyd" */
  shortLabel: string;
  /** Acorde tónico para pre-escucha al hacer hover */
  tonicChord: string;
  confidence: number; // 0..1
  /** Puntos visuales de afinidad (1..4) */
  pips: 1 | 2 | 3 | 4;
}

export interface HarmonicChromaWindow {
  startBeat: number;
  durationBeats: number;
  /** Vector de 12 clases de pitch (C..B) con pesos >= 0 */
  pitchWeights: number[];
  totalWeight: number;
  /** Clase de pitch más grave/fuerte opcional (0..11) */
  bassPc?: number;
}

export interface HarmonizeWindowsInput {
  windows: HarmonicChromaWindow[];
  key: NoteClass;
  scale: ScaleType;
  temperature: number; // 0..1
  seed?: number;
}

export interface HarmonizeMelodyInput {
  notes: MelodyNote[];
  beatsPerMeasure: number;
  chordsPerMeasure?: 1 | 2;
  key: NoteClass;
  scale: ScaleType;
  temperature: number;
  seed?: number;
}

export interface SectionBInput {
  chordBlocks: ChordBlock[];
  startBeat: number;
  beatsPerMeasure: number;
  key: NoteClass;
  scale: ScaleType;
  temperature: number;
  seed?: number;
}

export interface AudioPrismAnalysis {
  /** Top 3 tonalidades sugeridas con afinidad */
  keys: KeySuggestion[];
  /** Cromagrama global normalizado (12 bins C..B) */
  globalChroma: number[];
  /** Ventanas por compás listas para armonización Viterbi instantánea */
  barWindows: HarmonicChromaWindow[];
  /** Compás de inicio del clip en el timeline */
  clipStartBeat: number;
  /** Duración efectiva del clip en beats */
  clipDurationBeats: number;
}

export interface ExtractedAudioNote {
  midi: number;
  note: string;
  startBeat: number;
  durationBeats: number;
  velocity: number;
}

export interface AudioToDrumsResult {
  kickSteps: DrumStep[];
  snareSteps: DrumStep[];
  hatSteps: DrumStep[];
  patternLength: number;
}
