/**
 * src/core/assistant/harmonyEngine.ts
 * Motor Armónico Bidireccional (Viterbi + Tonnetz Voice-Leading + Melodía Multipista + Temperatura).
 * Diseñado para cargarse 100% lazy (chunk separado) y ejecutarse en <3 ms en el navegador.
 */

import {
  NOTE_CLASSES,
  SCALE_INTERVALS,
  getDiatonicChords,
  getChordRomanDegree,
  getModalBorrowChords,
  getSecondaryDominants,
  getChromaticPassingChords,
  getChromaticDegreePalette,
  isChordInScale,
  parseChord,
  noteToMod12,
  mod12ToNote
} from '../music';
import type { ChordBlock, ChordSuggestion, NoteClass, ScaleType, PianoRollTrack, ChannelConfig, MelodyNote } from '../../utils/typeDefinitions';
import type {
  HarmonicRole,
  TimelineGap,
  BridgeOption,
  BridgeChordStep,
  OrbitCandidate,
  MelodyPitchWeightMap,
  MagneticFieldInput,
  BridgeSolveInput,
  OrbitSolveInput,
  KeySuggestion,
  HarmonicChromaWindow,
  HarmonizeWindowsInput,
  HarmonizeMelodyInput,
  SectionBInput
} from './types';

// ============================================================================
// 1. UTILIDADES DE PERFIL ACÓRDICO, TONNETZ Y CONDUCCIÓN DE VOCES
// ============================================================================

interface ChordProfile {
  chord: string;
  root: NoteClass;
  rootPc: number;
  bassPc: number;
  pcs: number[];
  pcSet: Set<number>;
  quality: string;
  isMinorLike: boolean;
  isDom7: boolean;
  isDimLike: boolean;
  isAug: boolean;
  isSus: boolean;
  isExtended: boolean;
  hasTritone: boolean;
  hasSlash: boolean;
}

const profileCache = new Map<string, ChordProfile>();

function getChordProfile(chord: string): ChordProfile | null {
  const cached = profileCache.get(chord);
  if (cached) return cached;

  const parsed = parseChord(chord);
  if (!parsed) return null;

  const rootPc = noteToMod12(parsed.root);
  const bassPc = parsed.bass ? noteToMod12(parsed.bass) : rootPc;
  const pcs = Array.from(new Set(parsed.intervals.map((i) => (rootPc + i) % 12)));
  const pcSet = new Set(pcs);

  let hasTritone = false;
  for (let i = 0; i < pcs.length && !hasTritone; i++) {
    if (pcSet.has((pcs[i] + 6) % 12)) hasTritone = true;
  }

  const q = parsed.quality;
  const profile: ChordProfile = {
    chord,
    root: parsed.root,
    rootPc,
    bassPc,
    pcs,
    pcSet,
    quality: q,
    isMinorLike: q === 'minor' || q === 'minor7' || q === 'minor6',
    isDom7: q === 'dominant7',
    isDimLike: q === 'diminished' || q === 'diminished7' || q === 'halfDiminished',
    isAug: q === 'augmented',
    isSus: q === 'sus2' || q === 'sus4',
    isExtended: q === 'major7' || q === 'minor7' || q === 'dominant7' || q === 'major6' || q === 'minor6' || q === 'add9' || q === 'halfDiminished' || q === 'diminished7',
    hasTritone,
    hasSlash: Boolean(parsed.bass && bassPc !== rootPc)
  };

  if (profileCache.size < 1024) profileCache.set(chord, profile);
  return profile;
}

function circularSemitoneDist(a: number, b: number): number {
  const d = Math.abs(a - b) % 12;
  return d <= 6 ? d : 12 - d;
}

/**
 * Clasifica el rol visual armónico (--role-*) de cualquier acorde (incluidos slash chords y modos).
 */
export function classifyHarmonicRole(chord: string, key: NoteClass, scale: ScaleType): HarmonicRole {
  const prof = getChordProfile(chord);
  if (!prof) return 'spicy';

  const keyPc = noteToMod12(key);
  const rel = (prof.rootPc - keyPc + 12) % 12;

  if (prof.isDimLike || prof.isAug) return 'spicy';

  const scaleIntervals = SCALE_INTERVALS[scale] || SCALE_INTERVALS.major;
  const degIdx = scaleIntervals.indexOf(rel);

  if (degIdx === -1) {
    // Intercambio modal típico vs exótico
    if (rel === 8 || rel === 10 || rel === 3 || rel === 1) return 'spicy';
    return 'exotic';
  }

  // Verificar si la calidad altera la escala (ej. IV menor en mayor, o V7 en menor)
  const inScale = isChordInScale(chord.split('/')[0], key, scale);
  if (!inScale) {
    if (degIdx === 4 && prof.isDom7) return 'tension';
    return 'spicy';
  }

  if (degIdx === 0 || degIdx === 2 || degIdx === 5) return 'reposo';
  if (degIdx === 1 || degIdx === 3) return 'subdominante';
  return 'tension';
}

/**
 * Estima la tensión armónica [0.08..0.98] de un acorde en contexto para graficar la curva SVG.
 */
export function computeChordTension(chord: string, key: NoteClass, scale: ScaleType): number {
  const prof = getChordProfile(chord);
  if (!prof) return 0.5;

  const keyPc = noteToMod12(key);
  const rel = (prof.rootPc - keyPc + 12) % 12;
  const scaleIntervals = SCALE_INTERVALS[scale] || SCALE_INTERVALS.major;
  const degIdx = scaleIntervals.indexOf(rel);
  const scaleSet = new Set(scaleIntervals.map((i) => (keyPc + i) % 12));

  let tension = 0.45;
  if (degIdx === 0) tension = 0.14;
  else if (degIdx === 5) tension = 0.26;
  else if (degIdx === 2) tension = 0.30;
  else if (degIdx === 3) tension = 0.46;
  else if (degIdx === 1) tension = 0.52;
  else if (degIdx === 4) tension = 0.72;
  else if (degIdx === 6) tension = 0.80;
  else tension = 0.66; // cromático / préstamo modal

  // Aporte interno de disonancia / color
  if (prof.hasTritone) tension += 0.16;
  if (prof.isAug) tension += 0.18;
  if (prof.isDimLike) tension += 0.16;
  if (prof.isSus) tension += 0.08;
  if (prof.quality === 'major7' || prof.quality === 'minor7') tension += 0.04;

  // Notas fuera de escala
  let outOfScale = 0;
  for (const pc of prof.pcs) {
    if (!scaleSet.has(pc)) outOfScale++;
  }
  tension += outOfScale * 0.09;

  return Math.max(0.08, Math.min(0.98, Number(tension.toFixed(3))));
}

/**
 * Mide la suavidad de conducción de voces (Tonnetz + distancia Chamfer + bajo) entre A y B.
 * Retorna un valor en [-0.4 .. +1.0].
 */
export function computeVoiceLeadingScore(chordA: string, chordB: string): number {
  const a = getChordProfile(chordA);
  const b = getChordProfile(chordB);
  if (!a || !b) return 0;

  if (a.chord === b.chord) return -0.35;

  // Distancia Chamfer bidireccional entre clases de pitch
  let sumDist = 0;
  for (const pa of a.pcs) {
    let best = 12;
    for (const pb of b.pcs) {
      const d = circularSemitoneDist(pa, pb);
      if (d < best) best = d;
    }
    sumDist += best;
  }
  for (const pb of b.pcs) {
    let best = 12;
    for (const pa of a.pcs) {
      const d = circularSemitoneDist(pa, pb);
      if (d < best) best = d;
    }
    sumDist += best;
  }
  const avgDist = sumDist / Math.max(1, a.pcs.length + b.pcs.length);

  // Notas comunes (pivotes)
  let shared = 0;
  for (const pa of a.pcs) {
    if (b.pcSet.has(pa)) shared++;
  }

  // Movimiento de bajo (grado conjunto o salto de 5ta/4ta)
  const bassDist = circularSemitoneDist(a.bassPc, b.bassPc);
  let bassScore = 0;
  if (bassDist === 1) bassScore = 0.26;      // semitono cromático (muy musical)
  else if (bassDist === 2) bassScore = 0.22; // paso diatónico
  else if (bassDist === 5) bassScore = 0.20; // cuarta ascendente / quinta descendente (resolución V->I)
  else if (bassDist === 0 && a.rootPc !== b.rootPc) bassScore = 0.14; // pedal de bajo
  else if (bassDist === 3 || bassDist === 4) bassScore = 0.12; // mediante

  const vlCore = Math.max(0, 1 - avgDist / 2.6);
  const sharedBonus = Math.min(0.22, shared * 0.08);

  return Math.min(1, vlCore * 0.62 + bassScore + sharedBonus);
}

// ============================================================================
// 2. GRAFO DE TRANSICIONES FUNCIONALES Y GRAVEDAD ARMÓNICA
// ============================================================================

const MAJOR_TRANSITIONS: Record<string, Record<string, number>> = {
  I:     { IV: 0.92, V: 0.88, vi: 0.84, ii: 0.68, iii: 0.56, bVII: 0.44, bVI: 0.40, iv: 0.36, II: 0.34, bIII: 0.28 },
  ii:    { V: 0.98, V7: 0.96, 'vii°': 0.62, IV: 0.52, vi: 0.48, I: 0.42, bII: 0.44 },
  iii:   { vi: 0.92, IV: 0.82, ii: 0.60, bVI: 0.38, V: 0.42, I: 0.35 },
  IV:    { V: 0.94, I: 0.88, ii: 0.72, iv: 0.76, vi: 0.62, V7: 0.86, bVII: 0.56, iii: 0.40 },
  V:     { I: 0.98, vi: 0.82, IV: 0.64, iii: 0.44, bVI: 0.48, ii: 0.38 },
  V7:    { I: 1.00, vi: 0.80, bVI: 0.46, IV: 0.42 },
  vi:    { IV: 0.94, ii: 0.86, V: 0.78, iii: 0.62, I: 0.56, bVII: 0.44, II: 0.46 },
  'vii°':{ I: 0.96, iii: 0.62, vi: 0.58 },
  iv:    { I: 0.95, V: 0.76, bVII: 0.64, bVI: 0.52 },
  bVI:   { bVII: 0.94, V: 0.82, I: 0.68, iv: 0.60 },
  bVII:  { I: 0.92, IV: 0.80, bVI: 0.52, V: 0.62 },
  bIII:  { IV: 0.84, bVII: 0.78, bVI: 0.72, I: 0.58 },
  bII:   { I: 0.92, V: 0.74 },
  II:    { V: 0.92, IV: 0.76, ii: 0.58 }
};

const MINOR_TRANSITIONS: Record<string, Record<string, number>> = {
  i:     { VI: 0.92, iv: 0.90, VII: 0.84, bVII: 0.84, V: 0.80, V7: 0.78, III: 0.74, 'ii°': 0.64, v: 0.58, IV: 0.52, bII: 0.38 },
  'ii°': { V: 0.96, V7: 0.98, v: 0.66, i: 0.50, VI: 0.48 },
  ii:    { V: 0.90, v: 0.78, IV: 0.70, i: 0.62 }, // Dórico
  III:   { VI: 0.90, VII: 0.82, bVII: 0.82, iv: 0.76, i: 0.58, V: 0.52 },
  iv:    { V: 0.94, V7: 0.94, i: 0.86, VII: 0.76, bVII: 0.76, VI: 0.68, 'ii°': 0.62, v: 0.64 },
  IV:    { i: 0.84, VII: 0.76, bVII: 0.76, V: 0.72, ii: 0.62 }, // Dórico
  v:     { i: 0.86, VI: 0.76, iv: 0.72, VII: 0.62, bVII: 0.62 },
  V:     { i: 0.98, VI: 0.82, iv: 0.52, I: 0.56 },
  V7:    { i: 1.00, VI: 0.80, I: 0.58 },
  VI:    { VII: 0.92, bVII: 0.92, iv: 0.82, V: 0.80, V7: 0.78, 'ii°': 0.72, III: 0.68, i: 0.58 },
  VII:   { i: 0.92, III: 0.84, VI: 0.72, iv: 0.56, V: 0.58 },
  bVII:  { i: 0.92, III: 0.84, VI: 0.72, iv: 0.56, V: 0.58 },
  bII:   { V: 0.90, V7: 0.92, i: 0.84 },
  I:     { iv: 0.78, VI: 0.74, VII: 0.68 }
};

function isMajorFamilyScale(scale: ScaleType): boolean {
  return scale === 'major' || scale === 'lydian' || scale === 'mixolydian';
}

function normalizeRomanForTable(roman: string): string {
  if (!roman) return '';
  if (roman === 'V7') return 'V7';
  if (roman.endsWith('°')) return roman;
  return roman.replace(/maj7|m7b5|m7|m6|add9|sus[24]|aug|dim7|7|6/g, '');
}

/**
 * Evalúa la fuerza de transición directa A -> B combinando:
 * 1) Gravedad funcional universal (V7->I, subV7->I, dim->+1, plagal IV/iv->I, ii->V) — funciona incluso modulando!
 * 2) Tabla de transiciones del modo activo.
 * 3) Conducción de voces Tonnetz.
 */
function scoreDirectTransition(
  chordA: string,
  chordB: string,
  key: NoteClass,
  scale: ScaleType,
  temperature: number
): number {
  const a = getChordProfile(chordA);
  const b = getChordProfile(chordB);
  if (!a || !b) return 0.1;

  if (a.chord === b.chord) return 0.04;

  // 1. Gravedad funcional relativa entre A y B (independiente de la tonalidad -> soporta modulaciones!)
  const rootDelta = (b.rootPc - a.rootPc + 12) % 12; // A -> B en semitonos
  let gravity = 0;

  // Resolución dominante auténtica: A es V o V7 de B (A baja 5ta / sube 4ta -> delta = 5)
  if (rootDelta === 5) {
    if (a.isDom7) gravity = Math.max(gravity, 0.98);
    else if (a.quality === 'major' || a.quality === 'augmented') gravity = Math.max(gravity, 0.82);
    else if (a.isMinorLike) gravity = Math.max(gravity, 0.64); // ii -> V o vi -> ii (círculo de quintas)
    else if (a.isSus) gravity = Math.max(gravity, 0.72);
  }

  // Sustitución tritonal: subV7 de B (A es 1 semitono arriba de B -> delta = 11)
  if (rootDelta === 11 && a.isDom7) {
    gravity = Math.max(gravity, 0.62 + temperature * 0.34);
  }

  // Disminuido de paso ascendente: #x° -> B (A es 1 semitono abajo de B -> delta = 1)
  if (rootDelta === 1 && (a.isDimLike || a.quality === 'halfDiminished')) {
    gravity = Math.max(gravity, 0.72 + temperature * 0.24);
  }

  // Resolución plagal: IV -> I o iv -> I (A sube 5ta -> delta = 7)
  if (rootDelta === 7) {
    if (a.isMinorLike && !b.isMinorLike) gravity = Math.max(gravity, 0.70 + temperature * 0.22); // iv -> I
    else gravity = Math.max(gravity, 0.68);
  }

  // Cadencia bVII -> I (A sube un tono -> delta = 2)
  if (rootDelta === 2 && !a.isDimLike) {
    gravity = Math.max(gravity, 0.62);
  }

  // Line cliché / aumentado de paso (misma tónica o semitono)
  if (a.isAug && (rootDelta === 0 || rootDelta === 5 || rootDelta === 9)) {
    gravity = Math.max(gravity, 0.56 + temperature * 0.32);
  }

  // Mediante cromática (delta = 3, 4, 8, 9 con calidades ricas)
  if ((rootDelta === 3 || rootDelta === 4 || rootDelta === 8 || rootDelta === 9) && a.rootPc !== b.rootPc) {
    gravity = Math.max(gravity, 0.40 + temperature * 0.28);
  }

  // 2. Transición funcional por grado romano en la tonalidad activa
  const table = isMajorFamilyScale(scale) ? MAJOR_TRANSITIONS : MINOR_TRANSITIONS;
  const romA = getChordRomanDegree(chordA.split('/')[0], key, scale);
  const romB = getChordRomanDegree(chordB.split('/')[0], key, scale);
  const baseA = normalizeRomanForTable(romA);
  const baseB = normalizeRomanForTable(romB);

  let corpusProb = 0.22;
  const row = table[romA] || table[baseA];
  if (row) {
    if (row[romB] !== undefined) corpusProb = row[romB];
    else if (row[baseB] !== undefined) corpusProb = row[baseB];
  }

  // 3. Conducción de voces Tonnetz
  const vl = computeVoiceLeadingScore(chordA, chordB);

  // Combinación equilibrada
  return Math.max(0.05, Math.min(1.0, Math.max(gravity, corpusProb) * 0.62 + vl * 0.38));
}

/**
 * Puntúa cuánto encaja un acorde con el nivel de Temperatura Armónica (0=frío, 1=fosforescente).
 */
function scoreTemperatureFit(chord: string, key: NoteClass, scale: ScaleType, temperature: number): number {
  const prof = getChordProfile(chord);
  if (!prof) return 0;

  const baseChord = chord.split('/')[0];
  const inScale = isChordInScale(baseChord, key, scale);

  // Clasificar "calor" intrínseco del acorde [0..1]
  let chordHeat = 0.12;
  if (inScale) {
    if (prof.quality === 'major' || prof.quality === 'minor') chordHeat = 0.10;
    else if (prof.quality === 'diminished') chordHeat = 0.28;
    else if (prof.isSus || prof.quality === 'major6' || prof.quality === 'minor6') chordHeat = 0.42;
    else if (prof.quality === 'major7' || prof.quality === 'minor7' || prof.quality === 'add9') chordHeat = 0.44;
    else if (prof.isDom7) chordHeat = 0.40;
    else chordHeat = 0.52;
  } else {
    if (prof.isDom7) chordHeat = 0.58; // Dominante secundaria / V7 en menor
    else if (prof.quality === 'major' || prof.quality === 'minor') chordHeat = 0.64; // Préstamo modal (iv, bVI, bVII)
    else if (prof.isDimLike) chordHeat = 0.74;
    else if (prof.isAug) chordHeat = 0.84;
    else chordHeat = 0.78;
  }
  if (prof.hasSlash) chordHeat = Math.min(0.9, chordHeat + 0.12);

  // Campana gaussiana centrada en `temperature` (anchura generosa para no volver rígida la paleta)
  const dist = Math.abs(chordHeat - temperature);
  const sigma = 0.42;
  const bell = Math.exp(-(dist * dist) / (2 * sigma * sigma));

  // En temperatura muy baja, penalizar cromatismos duros para mantener pureza
  if (temperature < 0.22 && !inScale) {
    return bell * 0.42;
  }
  return bell;
}

// ============================================================================
// 3. ANÁLISIS MELÓDICO MULTIPISTA (TODAS LAS PISTAS NO MUTEADAS)
// ============================================================================

export function extractMelodyWeights(
  tracks: PianoRollTrack[] | undefined,
  channels: Record<string, ChannelConfig> | undefined,
  startBeat: number,
  endBeat: number
): MelodyPitchWeightMap {
  const weights = new Array<number>(12).fill(0);
  if (!tracks || tracks.length === 0 || endBeat <= startBeat) {
    return { weights, totalWeight: 0 };
  }

  let totalWeight = 0;
  for (const track of tracks) {
    if (!track || !track.notes || track.notes.length === 0) continue;
    if (channels && channels[track.channelId]?.muted) continue;

    for (const note of track.notes) {
      if (note.muted) continue;
      const nStart = note.startBeat;
      const nEnd = nStart + Math.max(0.05, note.durationBeats);
      if (nEnd <= startBeat || nStart >= endBeat) continue;

      const overlap = Math.min(nEnd, endBeat) - Math.max(nStart, startBeat);
      if (overlap <= 0) continue;

      // Ponderar tiempos fuertes (beats enteros) y velocity
      const beatFrac = Math.abs(nStart - Math.round(nStart));
      const metricBoost = beatFrac < 0.08 ? 1.35 : 1.0;
      const vel = typeof note.velocity === 'number' ? Math.max(0.2, Math.min(1, note.velocity)) : 0.8;
      const w = overlap * metricBoost * vel;

      const pc = ((note.midi % 12) + 12) % 12;
      weights[pc] += w;
      totalWeight += w;
    }
  }

  return { weights, totalWeight };
}

function scoreMelodyFit(chord: string, melody: MelodyPitchWeightMap): number {
  if (!melody || melody.totalWeight <= 0.001) return 0;
  const prof = getChordProfile(chord);
  if (!prof) return 0;

  let fit = 0;
  for (let pc = 0; pc < 12; pc++) {
    const w = melody.weights[pc];
    if (w <= 0) continue;
    const normW = w / melody.totalWeight;

    if (prof.pcSet.has(pc)) {
      fit += normW * 1.0; // Nota del acorde
    } else {
      // Comprobar distancia a notas del acorde (2da menor = choque fuerte, 2da mayor = color aceptable)
      let minDist = 12;
      for (const cpc of prof.pcs) {
        const d = circularSemitoneDist(pc, cpc);
        if (d < minDist) minDist = d;
      }
      if (minDist === 1) fit -= normW * 0.72; // Choque semitonal
      else if (minDist === 2) fit += normW * 0.25; // Tensión diatónica/color (9na, 11na, 13na)
    }
  }

  return Math.max(-0.45, Math.min(0.55, fit * 0.55));
}

// ============================================================================
// 4. DETECCIÓN DE HUECOS MAGNÉTICOS EN EL TIMELINE
// ============================================================================

export function detectTimelineGaps(
  chordBlocks: ChordBlock[],
  beatsPerMeasure = 4
): TimelineGap[] {
  if (!chordBlocks || chordBlocks.length === 0) return [];

  const sorted = [...chordBlocks].sort((a, b) => a.startBeat - b.startBeat);
  const gaps: TimelineGap[] = [];

  // Hueco inicial si el primer acorde no arranca en beat 0 (y deja >= 1 beat)
  if (sorted[0].startBeat >= 1) {
    gaps.push({
      id: `gap-lead-0-${sorted[0].startBeat}`,
      startBeat: 0,
      durationBeats: sorted[0].startBeat,
      leftChord: null,
      rightChord: sorted[0].chord,
      kind: 'bridge'
    });
  }

  // Huecos interiores entre bloques consecutivos
  let cursorEnd = sorted[0].startBeat + sorted[0].durationBeats;
  let cursorChord = sorted[0].chord;

  for (let i = 1; i < sorted.length; i++) {
    const block = sorted[i];
    const gapBeats = block.startBeat - cursorEnd;
    if (gapBeats >= 1 - 1e-4) {
      gaps.push({
        id: `gap-${cursorEnd}-${block.startBeat}`,
        startBeat: cursorEnd,
        durationBeats: Number(gapBeats.toFixed(3)),
        leftChord: cursorChord,
        rightChord: block.chord,
        kind: 'bridge'
      });
    }
    const blockEnd = block.startBeat + block.durationBeats;
    if (blockEnd >= cursorEnd) {
      cursorEnd = blockEnd;
      cursorChord = block.chord;
    }
  }

  // Ranura final de continuación tras el último bloque
  const lastBlock = sorted[sorted.length - 1];
  const tailDur = Math.max(2, Math.min(beatsPerMeasure * 2, lastBlock.durationBeats || beatsPerMeasure));
  gaps.push({
    id: `gap-tail-${cursorEnd}`,
    startBeat: cursorEnd,
    durationBeats: tailDur,
    leftChord: cursorChord,
    rightChord: null,
    kind: 'tail'
  });

  return gaps;
}

// ============================================================================
// 5. CAMPO MAGNÉTICO PARA PALETA, QUINTAS Y CADENCIAS
// ============================================================================

function getVariationsForDegree(root: NoteClass, quality: '' | 'm' | 'dim' | 'aug'): string[] {
  const seventh =
    quality === 'm' ? 'm7' :
    quality === 'dim' ? 'm7b5' :
    'maj7';
  const sixth = quality === 'm' ? 'm6' : '6';
  const modal =
    quality === '' ? 'm' :
    quality === 'm' ? '' :
    'dim';

  return Array.from(new Set([
    `${root}${quality}`,
    `${root}${seventh}`,
    `${root}7`,
    `${root}sus2`,
    `${root}sus4`,
    `${root}${sixth}`,
    `${root}aug`,
    `${root}${modal}`,
    `${root}dim`,
    `${root}add9`
  ]));
}

export function computeMagneticField(input: MagneticFieldInput): ChordSuggestion[] {
  const {
    key,
    scale,
    chordBlocks,
    selectedChordId,
    activeGap,
    tracks,
    channels,
    temperature
  } = input;

  const temp = Math.max(0, Math.min(1, temperature));
  const sortedBlocks = [...(chordBlocks || [])].sort((a, b) => a.startBeat - b.startBeat);

  // Determinar contexto (leftChord, rightChord y ventana de melodía)
  let leftChord: string | null = null;
  let rightChord: string | null = null;
  let windowStart = 0;
  let windowEnd = 4;

  if (activeGap) {
    leftChord = activeGap.leftChord;
    rightChord = activeGap.rightChord;
    windowStart = activeGap.startBeat;
    windowEnd = activeGap.startBeat + activeGap.durationBeats;
  } else if (sortedBlocks.length > 0) {
    const selIdx = selectedChordId ? sortedBlocks.findIndex((b) => b.id === selectedChordId) : -1;
    const anchorIdx = selIdx >= 0 ? selIdx : sortedBlocks.length - 1;
    const anchor = sortedBlocks[anchorIdx];
    leftChord = anchor.chord;

    // Si hay un bloque inmediatamente después separado por un hueco o contiguo, dar leve atracción hacia él
    const nextBlock = sortedBlocks[anchorIdx + 1];
    if (nextBlock && nextBlock.startBeat - (anchor.startBeat + anchor.durationBeats) >= 1) {
      rightChord = nextBlock.chord;
      windowStart = anchor.startBeat + anchor.durationBeats;
      windowEnd = nextBlock.startBeat;
    } else {
      windowStart = anchor.startBeat;
      windowEnd = anchor.startBeat + anchor.durationBeats;
    }
  } else {
    windowStart = 0;
    windowEnd = 8;
  }

  const melody = extractMelodyWeights(tracks, channels, windowStart, windowEnd);

  // Reunir universo completo de acordes evaluables (diatónicos + cromáticos + modales + dominantes secundarias)
  const candidateSet = new Set<string>();
  const diatonic = getDiatonicChords(key, scale);

  diatonic.forEach((base) => {
    const m = base.match(/^([A-G]#?)(m|dim|aug)?$/);
    if (!m) {
      candidateSet.add(base);
      return;
    }
    const root = m[1] as NoteClass;
    const qual = (m[2] || '') as '' | 'm' | 'dim' | 'aug';
    getVariationsForDegree(root, qual).forEach((v) => candidateSet.add(v));
  });

  // 12 grados cromáticos (para modo cromático y Círculo de Quintas)
  getChromaticDegreePalette(key).forEach(({ root }) => {
    candidateSet.add(root);
    candidateSet.add(`${root}m`);
    candidateSet.add(`${root}7`);
    candidateSet.add(`${root}maj7`);
    candidateSet.add(`${root}m7`);
    candidateSet.add(`${root}sus2`);
    candidateSet.add(`${root}sus4`);
    candidateSet.add(`${root}6`);
    candidateSet.add(`${root}m6`);
    candidateSet.add(`${root}aug`);
    candidateSet.add(`${root}dim`);
    candidateSet.add(`${root}m7b5`);
  });

  getModalBorrowChords(key, scale).forEach((mb) => candidateSet.add(mb.chord));
  getSecondaryDominants(key, scale).forEach((sd) => candidateSet.add(sd.chord));
  if (leftChord) {
    getChromaticPassingChords(leftChord, key, scale).forEach((cp) => candidateSet.add(cp.chord));
  }

  const scored: Array<{ chord: string; rawScore: number; role: HarmonicRole }> = [];

  candidateSet.forEach((chord) => {
    const role = classifyHarmonicRole(chord, key, scale);
    const tempScore = scoreTemperatureFit(chord, key, scale, temp);
    const melodyBonus = scoreMelodyFit(chord, melody);

    let contextScore = 0;

    if (!leftChord && !rightChord) {
      // Sin acordes aún: priorizar apertura tonal natural según el modo y temperatura
      const rom = normalizeRomanForTable(getChordRomanDegree(chord, key, scale));
      const inScale = isChordInScale(chord, key, scale);
      if (rom === 'I' || rom === 'i') contextScore = 0.96;
      else if (rom === 'vi' || rom === 'VI') contextScore = 0.80;
      else if (rom === 'IV' || rom === 'iv') contextScore = 0.74;
      else if (rom === 'ii' || rom === 'III') contextScore = 0.62;
      else if (rom === 'V' || rom === 'VII' || rom === 'bVII') contextScore = 0.56;
      else if (inScale) contextScore = 0.42;
      else contextScore = 0.18 + temp * 0.28;
    } else if (leftChord && rightChord) {
      // Modo HUECO BIDIRECCIONAL: maximizar tanto salida de left como resolución a right!
      const fromLeft = scoreDirectTransition(leftChord, chord, key, scale, temp);
      const toRight = scoreDirectTransition(chord, rightChord, key, scale, temp);
      contextScore = fromLeft * 0.46 + toRight * 0.54;
      if (chord === leftChord || chord === rightChord) contextScore *= 0.25;
    } else if (leftChord) {
      // Continuación hacia adelante desde leftChord
      contextScore = scoreDirectTransition(leftChord, chord, key, scale, temp);
    } else if (rightChord) {
      // Aproximación hacia rightChord (hueco inicial)
      contextScore = scoreDirectTransition(chord, rightChord, key, scale, temp);
    }

    const total = contextScore * 0.64 + tempScore * 0.36 + melodyBonus;
    scored.push({ chord, rawScore: total, role });
  });

  // Normalización relativa suave para que la paleta tenga contraste visual claro sin saturarse
  scored.sort((a, b) => b.rawScore - a.rawScore);
  const maxRaw = scored[0]?.rawScore || 1;
  const minRaw = scored[Math.min(scored.length - 1, 48)]?.rawScore || 0;
  const span = Math.max(0.18, maxRaw - minRaw);

  return scored.map((item, idx) => {
    const normalized = Math.max(0.04, Math.min(0.99, (item.rawScore - minRaw) / span));
    // Curva de contraste para que los 5-8 ganadores brillen con claridad
    const shaped = Math.pow(normalized, 1.35);
    const probability = Math.max(0.04, Math.min(0.99, Math.round(shaped * 100) / 100));
    const tier: 1 | 2 | 3 =
      idx < 6 && probability >= 0.62 ? 3 :
      probability >= 0.38 ? 2 : 1;

    const category: ChordSuggestion['category'] =
      item.role === 'tension' ? 'tensión' : item.role;

    return {
      chord: item.chord,
      probability,
      category,
      tier
    };
  });
}

// ============================================================================
// 6. SOLVER DE PUENTES BIDIRECCIONALES (VITERBI + MODULACIONES + DIVERSIDAD)
// ============================================================================

function seededNoise(seed: number, keyStr: string): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (let i = 0; i < keyStr.length; i++) {
    h = Math.imul(h ^ keyStr.charCodeAt(i), 0x85ebca6b) >>> 0;
  }
  h ^= h >>> 13;
  return (h % 1000) / 1000; // 0..0.999
}

function splitDurationEvenly(totalBeats: number, steps: number): number[] {
  if (steps <= 1) return [Number(totalBeats.toFixed(3))];
  // Reparto musical limpio en múltiplos de 0.5 beats cuando sea posible
  const rawStep = totalBeats / steps;
  const snapped = Math.round(rawStep * 4) / 4;
  if (snapped >= 0.5 && Math.abs(snapped * steps - totalBeats) < 1e-4) {
    return Array.from({ length: steps }, () => snapped);
  }
  // Ej. 3 beats en 2 pasos -> [2, 1]; 6 beats en 4 pasos -> [2, 1, 2, 1]
  const out: number[] = [];
  let remaining = totalBeats;
  for (let i = 0; i < steps; i++) {
    const leftCount = steps - i;
    const val = i === steps - 1
      ? Number(remaining.toFixed(3))
      : Math.max(0.5, Math.ceil((remaining / leftCount) * 2) / 2);
    out.push(val);
    remaining = Math.max(0.25, remaining - val);
  }
  return out;
}

/**
 * Construye el pool de acordes candidatos especializados para un puente (incluyendo
 * enfoques directos hacia rightChord, acordes pivote de modulación y bajos de paso).
 */
function buildBridgeCandidatePool(
  leftChord: string | null,
  rightChord: string | null,
  key: NoteClass,
  scale: ScaleType,
  temperature: number
): string[] {
  const pool = new Set<string>();
  const diatonic = getDiatonicChords(key, scale);

  // 1. Acordes diatónicos + extensiones según temperatura
  diatonic.forEach((base, idx) => {
    pool.add(base);
    const parsed = parseChord(base);
    if (!parsed) return;
    const r = parsed.root;
    const isMin = parsed.quality === 'minor';
    const isDim = parsed.quality === 'diminished';

    if (temperature >= 0.25) {
      if (isMin) pool.add(`${r}m7`);
      else if (isDim) pool.add(`${r}m7b5`);
      else if (idx === 4) pool.add(`${r}7`);
      else pool.add(`${r}maj7`);
    }
    if (temperature >= 0.35 && !isDim) {
      pool.add(`${r}sus4`);
      if (temperature >= 0.50) pool.add(`${r}sus2`);
    }
  });

  // 2. Intercambio modal y dominantes secundarias
  if (temperature >= 0.28) {
    getModalBorrowChords(key, scale).forEach((mb) => pool.add(mb.chord));
  }
  if (temperature >= 0.32) {
    getSecondaryDominants(key, scale).forEach((sd) => {
      if (sd.type === 'secondary_dominant' || temperature >= 0.58) {
        pool.add(sd.chord);
      }
    });
  }

  // 3. Aproximaciones dirigidas hacia rightChord (¡permite puentes modulantes!)
  if (rightChord) {
    const rp = parseChord(rightChord);
    if (rp) {
      const rPc = noteToMod12(rp.root);
      const isRightMinor = rp.quality === 'minor' || rp.quality === 'minor7';

      // V7 hacia rightChord
      const domRoot = mod12ToNote((rPc + 7) % 12);
      pool.add(`${domRoot}7`);
      pool.add(domRoot);

      // ii -> V hacia rightChord (para puentes de 2 o 4 pasos)
      const iiRoot = mod12ToNote((rPc + 2) % 12);
      pool.add(isRightMinor ? `${iiRoot}m7b5` : `${iiRoot}m7`);
      pool.add(`${iiRoot}m`);

      // IV y iv plagal hacia rightChord
      const ivRoot = mod12ToNote((rPc + 5) % 12);
      pool.add(ivRoot);
      if (temperature >= 0.30) pool.add(`${ivRoot}m`);

      // bVII hacia rightChord
      const b7Root = mod12ToNote((rPc + 10) % 12);
      pool.add(b7Root);

      // Disminuido de paso ascendente (#vii° hacia right)
      if (temperature >= 0.35) {
        const leadRoot = mod12ToNote((rPc + 11) % 12);
        pool.add(`${leadRoot}dim`);
      }

      // Sustitución tritonal hacia rightChord
      if (temperature >= 0.55) {
        const subVRoot = mod12ToNote((rPc + 1) % 12);
        pool.add(`${subVRoot}7`);
      }

      // Acordes pivote de la tonalidad implícita de rightChord (si es una modulación)
      const destScale: ScaleType = isRightMinor ? 'minor' : 'major';
      const destDiatonic = getDiatonicChords(rp.root, destScale);
      const srcSet = new Set(diatonic);
      destDiatonic.forEach((dc) => {
        if (srcSet.has(dc)) pool.add(dc); // Pivote exacto!
      });
    }
  }

  // 4. Bajos de paso (slash chords) y cromatismos entre leftChord y rightChord
  if (leftChord && rightChord) {
    const lp = parseChord(leftChord);
    const rp = parseChord(rightChord);
    if (lp && rp) {
      const lPc = noteToMod12(lp.root);
      const rPc = noteToMod12(rp.root);
      const stepDiff = (rPc - lPc + 12) % 12;

      // Paso de bajo descendente de 3ra menor/mayor (ej: C -> G/B -> Am, o Am -> G/B -> C)
      if (stepDiff === 9 || stepDiff === 8) {
        const midBass = mod12ToNote((lPc + 11) % 12);
        const fifthAboveMid = mod12ToNote((lPc + 7) % 12);
        pool.add(`${fifthAboveMid}/${midBass}`);
      } else if (stepDiff === 3 || stepDiff === 4) {
        const midBass = mod12ToNote((lPc + 2) % 12);
        const fifthBelowMid = mod12ToNote((lPc + 7) % 12);
        pool.add(`${fifthBelowMid}/${midBass}`);
      } else if (stepDiff === 5) {
        // C -> C/E -> F o C -> C7 -> F
        const thirdBass = mod12ToNote((lPc + 4) % 12);
        pool.add(`${lp.root}/${thirdBass}`);
        pool.add(`${lp.root}7`);
      } else if (stepDiff === 2) {
        // F -> F#dim -> G
        const passRoot = mod12ToNote((lPc + 1) % 12);
        pool.add(`${passRoot}dim`);
      }

      if (temperature >= 0.45) {
        pool.add(`${lp.root}aug`);
      }
    }
  } else if (leftChord && temperature >= 0.48) {
    getChromaticPassingChords(leftChord, key, scale).forEach((cp) => pool.add(cp.chord));
  }

  // Limpiar acordes inválidos y limitar a un tamaño ultra-rápido (~48 candidatos)
  return Array.from(pool).filter((c) => Boolean(getChordProfile(c))).slice(0, 48);
}

/**
 * Resuelve los 4 mejores puentes musicales diversos para un hueco (o continuación).
 * Usa búsqueda Beam/Viterbi bidireccional + selección MMR para garantizar variedad real.
 */
export function solveChordBridges(input: BridgeSolveInput): BridgeOption[] {
  const {
    leftChord,
    rightChord,
    startBeat,
    durationBeats,
    key,
    scale,
    temperature,
    tracks,
    channels,
    seed = 0
  } = input;

  const temp = Math.max(0, Math.min(1, temperature));
  const steps: 1 | 2 | 4 = input.steps
    ? input.steps
    : durationBeats <= 2.5
      ? 1
      : durationBeats <= 6
        ? 2
        : 4;

  const stepDurations = splitDurationEvenly(durationBeats, steps);
  const candidates = buildBridgeCandidatePool(leftChord, rightChord, key, scale, temp);
  if (candidates.length === 0) return [];

  // Precalcular pesos melódicos por cada sub-paso del puente
  const stepMelodies: MelodyPitchWeightMap[] = [];
  let beatCursor = startBeat;
  for (let s = 0; s < steps; s++) {
    stepMelodies.push(extractMelodyWeights(tracks, channels, beatCursor, beatCursor + stepDurations[s]));
    beatCursor += stepDurations[s];
  }

  const jitterScale = seed > 0 ? 0.16 : 0;

  interface BeamPath {
    chords: string[];
    score: number;
  }

  const BEAM_WIDTH = steps === 1 ? 24 : steps === 2 ? 28 : 24;
  let beam: BeamPath[] = [{ chords: [], score: 0 }];

  for (let s = 0; s < steps; s++) {
    const nextBeam: BeamPath[] = [];
    const melody = stepMelodies[s];

    for (const path of beam) {
      const prevChord = s === 0 ? leftChord : path.chords[s - 1];

      for (const cand of candidates) {
        // Evitar repetir inmediatamente el acorde anterior o el acorde destino en el último paso
        if (prevChord && cand === prevChord) continue;
        if (s === steps - 1 && rightChord && cand === rightChord) continue;
        // Evitar repetir el mismo acorde dos veces dentro de puentes cortos
        if (path.chords.includes(cand)) continue;

        const candProf = getChordProfile(cand);
        const prevProf = prevChord ? getChordProfile(prevChord) : null;
        const rightProf = rightChord ? getChordProfile(rightChord) : null;

        // Evitar eco redundante de tónica contigua (ej. C -> Cmaj7 o Am7 -> Am), salvo paso intencional (7, aug, slash)
        let redundancyPenalty = 0;
        if (candProf && prevProf && candProf.rootPc === prevProf.rootPc && !candProf.isDom7 && !candProf.isAug && !candProf.hasSlash) {
          redundancyPenalty -= 0.42;
        }
        if (s === steps - 1 && candProf && rightProf && candProf.rootPc === rightProf.rootPc) {
          redundancyPenalty -= 0.55;
        }
        if (steps <= 2 && candProf && rightProf && s === 0 && candProf.rootPc === rightProf.rootPc && steps === 2) {
          redundancyPenalty -= 0.35;
        }
        // Evitar encadenar dos acordes suspendidos seguidos
        if (candProf?.isSus && prevProf?.isSus) {
          redundancyPenalty -= 0.25;
        }
        // Bonificación a bajos de paso (slash chords) que conectan limpiamente por semitono/tono
        let passingBonus = 0;
        if (candProf?.hasSlash && prevProf && rightProf) {
          const dLeft = circularSemitoneDist(prevProf.bassPc, candProf.bassPc);
          const dRight = circularSemitoneDist(candProf.bassPc, rightProf.bassPc);
          if (dLeft <= 2 && dRight <= 2) passingBonus += 0.26;
        }

        let stepScore = scoreTemperatureFit(cand, key, scale, temp) * 0.34 + scoreMelodyFit(cand, melody) + redundancyPenalty + passingBonus;

        if (prevChord) {
          stepScore += scoreDirectTransition(prevChord, cand, key, scale, temp) * 0.66;
        } else {
          // Sin acorde izquierdo (hueco inicial): apertura natural
          const rom = normalizeRomanForTable(getChordRomanDegree(cand.split('/')[0], key, scale));
          stepScore += (rom === 'I' || rom === 'i' ? 0.60 : rom === 'vi' || rom === 'VI' || rom === 'IV' || rom === 'iv' ? 0.50 : 0.36);
        }

        // En el último paso, evaluar la resolución hacia rightChord!
        if (s === steps - 1 && rightChord) {
          stepScore += scoreDirectTransition(cand, rightChord, key, scale, temp) * 0.92;
        }

        // Jitter determinista si el usuario pulsó Re-roll (seed > 0)
        if (jitterScale > 0) {
          stepScore += (seededNoise(seed, `${s}:${path.chords.join('-')}:${cand}`) - 0.5) * jitterScale;
        }

        nextBeam.push({
          chords: [...path.chords, cand],
          score: path.score + stepScore
        });
      }
    }

    nextBeam.sort((a, b) => b.score - a.score);
    beam = nextBeam.slice(0, BEAM_WIDTH);
    if (beam.length === 0) break;
  }

  // Selección MMR (Maximal Marginal Relevance): elegir 4 puentes musicalmente distintos
  const selected: BeamPath[] = [];
  const usedSignatures = new Set<string>();

  for (let pick = 0; pick < 4 && beam.length > 0; pick++) {
    let bestIdx = -1;
    let bestMmr = -Infinity;

    for (let i = 0; i < beam.length; i++) {
      const candidate = beam[i];
      const sig = candidate.chords.join('|');
      if (usedSignatures.has(sig)) continue;

      let maxOverlap = 0;
      for (const chosen of selected) {
        let sameRoots = 0;
        let sameExact = 0;
        for (let k = 0; k < candidate.chords.length; k++) {
          if (candidate.chords[k] === chosen.chords[k]) sameExact++;
          const r1 = parseChord(candidate.chords[k])?.root;
          const r2 = parseChord(chosen.chords[k])?.root;
          if (r1 && r1 === r2) sameRoots++;
        }
        const sim = (sameExact * 0.65 + sameRoots * 0.35) / Math.max(1, candidate.chords.length);
        if (sim > maxOverlap) maxOverlap = sim;
      }

      // Penalizar similitud para forzar 4 ideas realmente diferentes
      const mmrScore = candidate.score / Math.max(1, steps) - maxOverlap * 0.58;
      if (mmrScore > bestMmr) {
        bestMmr = mmrScore;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) break;
    const winner = beam[bestIdx];
    selected.push(winner);
    usedSignatures.add(winner.chords.join('|'));
  }

  // Construir BridgeOption con curva de tensión SVG
  const leftTension = leftChord ? computeChordTension(leftChord, key, scale) : 0.2;
  const rightTension = rightChord ? computeChordTension(rightChord, key, scale) : 0.25;

  return selected.map((path, idx) => {
    const chordSteps: BridgeChordStep[] = path.chords.map((c, ci) => ({
      chord: c,
      durationBeats: stepDurations[ci],
      role: classifyHarmonicRole(c, key, scale),
      tension: computeChordTension(c, key, scale)
    }));

    const tensionCurve = [
      leftTension,
      ...chordSteps.map((cs) => cs.tension),
      ...(rightChord ? [rightTension] : [])
    ];

    // Rol visual dominante del puente (priorizar spicy/tension sobre reposo para diferenciar ondas)
    const accentRole =
      chordSteps.find((c) => c.role === 'spicy')?.role ||
      chordSteps.find((c) => c.role === 'exotic')?.role ||
      chordSteps.find((c) => c.role === 'tension')?.role ||
      chordSteps[chordSteps.length - 1]?.role ||
      'subdominante';

    return {
      id: `bridge-${seed}-${idx}-${path.chords.join('_')}`,
      chords: chordSteps,
      tensionCurve,
      accentRole,
      score: Number((path.score / Math.max(1, steps)).toFixed(3))
    };
  });
}

// ============================================================================
// 7. SOLVER DE ÓRBITA (6 SUSTITUCIONES CONTEXTUALES PARA UN BLOQUE)
// ============================================================================

export function solveChordOrbit(input: OrbitSolveInput): OrbitCandidate[] {
  const {
    chord,
    leftChord,
    rightChord,
    startBeat,
    durationBeats,
    key,
    scale,
    temperature,
    tracks,
    channels
  } = input;

  const prof = getChordProfile(chord);
  if (!prof) return [];

  const temp = Math.max(0, Math.min(1, temperature));
  const melody = extractMelodyWeights(tracks, channels, startBeat, startBeat + durationBeats);
  const r = prof.root;
  const rPc = prof.rootPc;

  const candidates = new Set<string>();

  // 1. Extensión / color de misma tónica
  if (prof.quality === 'major') {
    candidates.add(`${r}maj7`);
    candidates.add(`${r}add9`);
    candidates.add(`${r}6`);
  } else if (prof.quality === 'minor') {
    candidates.add(`${r}m7`);
    candidates.add(`${r}m6`);
  } else if (prof.isExtended) {
    candidates.add(prof.isMinorLike ? `${r}m` : r);
    candidates.add(prof.isMinorLike ? `${r}m6` : `${r}6`);
  }

  // 2. Relativo mayor/menor (comparten 2 notas -> sustitución funcional suave)
  if (prof.isMinorLike) {
    const relMaj = mod12ToNote((rPc + 3) % 12);
    candidates.add(relMaj);
    if (temp >= 0.35) candidates.add(`${relMaj}maj7`);
  } else {
    const relMin = mod12ToNote((rPc + 9) % 12);
    candidates.add(`${relMin}m`);
    if (temp >= 0.35) candidates.add(`${relMin}m7`);
  }

  // 3. Intercambio modal paralelo (Mayor <-> Menor)
  candidates.add(prof.isMinorLike ? r : `${r}m`);

  // 4. Suspendido / abierto
  candidates.add(`${r}sus2`);
  candidates.add(`${r}sus4`);

  // 5. Inversión / Slash chord suave hacia vecinos
  const thirdInterval = prof.isMinorLike ? 3 : 4;
  const thirdNote = mod12ToNote((rPc + thirdInterval) % 12);
  const fifthNote = mod12ToNote((rPc + 7) % 12);
  const baseNoSlash = chord.split('/')[0];
  candidates.add(`${baseNoSlash}/${thirdNote}`);
  candidates.add(`${baseNoSlash}/${fifthNote}`);

  // 6. Sustituto tritonal o cromático / aumentado
  const tritoneRoot = mod12ToNote((rPc + 6) % 12);
  candidates.add(`${tritoneRoot}7`);
  candidates.add(`${r}aug`);

  // 7. Mediante cromática (bVI o III)
  const mediantRoot = mod12ToNote((rPc + (prof.isMinorLike ? 8 : 4)) % 12);
  candidates.add(prof.isMinorLike ? mediantRoot : `${mediantRoot}m`);

  candidates.delete(chord);

  const scored: OrbitCandidate[] = [];
  candidates.forEach((cand) => {
    const role = classifyHarmonicRole(cand, key, scale);
    const tension = computeChordTension(cand, key, scale);
    let score = scoreTemperatureFit(cand, key, scale, temp) * 0.35 + scoreMelodyFit(cand, melody);

    if (leftChord) score += scoreDirectTransition(leftChord, cand, key, scale, temp) * 0.32;
    if (rightChord) score += scoreDirectTransition(cand, rightChord, key, scale, temp) * 0.38;
    if (!leftChord && !rightChord) score += computeVoiceLeadingScore(chord, cand) * 0.55;

    scored.push({
      chord: cand,
      role,
      tension,
      affinity: Math.max(0.1, Math.min(0.99, Number(score.toFixed(3))))
    });
  });

  scored.sort((a, b) => b.affinity - a.affinity);

  // Garantizar diversidad de cualidades en los 6 satélites (máx 2 con la misma tónica sin slash)
  const result: OrbitCandidate[] = [];
  let sameRootCount = 0;
  for (const item of scored) {
    if (result.length >= 6) break;
    const p = getChordProfile(item.chord);
    const isSameRootPlain = p && p.rootPc === rPc && !p.hasSlash;
    if (isSameRootPlain) {
      if (sameRootCount >= 2) continue;
      sameRootCount++;
    }
    result.push(item);
  }

  return result;
}

// ============================================================================
// 8. DETECCIÓN TONAL PONDERADA (PERFILES TEMPERLEY/KRUMHANSL + MODOS)
// ============================================================================

const MODE_KEY_PROFILES: Record<Exclude<ScaleType, 'locrian'>, number[]> = {
  // Perfiles de afinidad por semitono relativo a la tónica (0..11)
  major:      [6.35, 1.50, 3.48, 1.80, 4.38, 4.09, 1.90, 5.19, 1.80, 3.66, 1.75, 2.88],
  minor:      [6.33, 1.65, 3.52, 5.38, 1.85, 3.53, 1.90, 4.75, 3.98, 2.15, 3.34, 2.75],
  dorian:     [6.20, 1.40, 3.70, 5.20, 1.50, 3.70, 1.70, 4.85, 1.75, 4.25, 3.55, 1.65],
  mixolydian: [6.25, 1.45, 3.50, 1.60, 4.45, 3.95, 1.65, 5.10, 1.65, 3.60, 4.10, 1.65],
  lydian:     [6.20, 1.40, 3.65, 1.55, 4.45, 1.70, 4.20, 5.10, 1.60, 3.65, 1.55, 3.10],
  phrygian:   [6.20, 4.15, 1.60, 5.10, 1.55, 3.65, 1.60, 4.85, 3.85, 1.60, 3.45, 1.55]
};

const MODE_SHORT_LABEL: Record<ScaleType, (root: NoteClass) => string> = {
  major:      (r) => r,
  minor:      (r) => `${r}m`,
  dorian:     (r) => `${r} dor`,
  mixolydian: (r) => `${r} mix`,
  lydian:     (r) => `${r} lyd`,
  phrygian:   (r) => `${r} phr`,
  locrian:    (r) => `${r} loc`
};

function pearsonCorrelation(a: number[], b: number[]): number {
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < 12; i++) {
    meanA += a[i];
    meanB += b[i];
  }
  meanA /= 12;
  meanB /= 12;

  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < 12; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const denom = Math.sqrt(denA * denB);
  return denom > 1e-8 ? num / denom : 0;
}

/**
 * Estima las mejores tonalidades sugeridas desde un vector cromático de 12 bins (audio o melodía).
 * Opcionalmente acepta pistas de tónica (nota grave/inicial/final de frase) para desempatar relativos.
 */
export function detectWeightedKeysFromChroma(
  chroma12: number[],
  options?: { anchorPc?: number | null; finalPc?: number | null; limit?: number }
): KeySuggestion[] {
  const sum = chroma12.reduce((acc, v) => acc + Math.max(0, v), 0);
  if (sum <= 1e-6) return [];

  const normChroma = chroma12.map((v) => Math.max(0, v) / sum);
  const modes: Array<Exclude<ScaleType, 'locrian'>> = ['major', 'minor', 'dorian', 'mixolydian', 'lydian', 'phrygian'];

  const raw: Array<{ key: NoteClass; scale: ScaleType; score: number }> = [];

  for (let rootPc = 0; rootPc < 12; rootPc++) {
    const key = NOTE_CLASSES[rootPc];
    // Rotar el cromagrama para alinearlo a la tónica candidata
    const rotated = new Array<number>(12);
    for (let i = 0; i < 12; i++) {
      rotated[i] = normChroma[(rootPc + i) % 12];
    }

    for (const scale of modes) {
      const profile = MODE_KEY_PROFILES[scale];
      const corr = pearsonCorrelation(rotated, profile); // [-1..1]

      // Cobertura diatónica real
      const scaleSet = new Set(SCALE_INTERVALS[scale]);
      let inScaleMass = 0;
      for (let i = 0; i < 12; i++) {
        if (scaleSet.has(i)) inScaleMass += rotated[i];
      }

      // Desempates musicales naturales:
      // 1) Tónica presente en el bajo/inicio/final de frase
      let anchorBonus = 0;
      if (options?.anchorPc === rootPc) anchorBonus += 0.11;
      if (options?.finalPc === rootPc) anchorBonus += 0.14;
      // 2) Mayor y menor tradicional tienen ligero prior sobre modos que comparten exactamente las mismas notas
      const priorBonus = scale === 'major' || scale === 'minor' ? 0.08 : 0;
      // 3) Presencia de la tónica + 5ta en el cromagrama
      const tonicStrength = rotated[0] * 0.18 + rotated[7] * 0.08;

      const score = corr * 0.52 + inScaleMass * 0.28 + anchorBonus + priorBonus + tonicStrength;
      raw.push({ key, scale, score });
    }
  }

  raw.sort((a, b) => b.score - a.score);
  const limit = options?.limit ?? 3;
  const topScore = raw[0]?.score ?? 1;
  const floorScore = raw[Math.min(raw.length - 1, 14)]?.score ?? 0;
  const span = Math.max(0.15, topScore - floorScore);

  const picked: KeySuggestion[] = [];
  const usedLabels = new Set<string>();

  for (const cand of raw) {
    if (picked.length >= limit) break;
    const label = MODE_SHORT_LABEL[cand.scale](cand.key);
    if (usedLabels.has(label)) continue;
    usedLabels.add(label);

    const conf = Math.max(0.2, Math.min(0.99, (cand.score - floorScore) / span));
    const pips: 1 | 2 | 3 | 4 =
      picked.length === 0 ? 4 :
      conf >= 0.78 ? 3 :
      conf >= 0.52 ? 2 : 1;

    const isMinorMode = cand.scale === 'minor' || cand.scale === 'dorian' || cand.scale === 'phrygian';
    picked.push({
      key: cand.key,
      scale: cand.scale,
      shortLabel: label,
      tonicChord: isMinorMode ? `${cand.key}m` : cand.key,
      confidence: Number(conf.toFixed(2)),
      pips
    });
  }

  return picked;
}

/**
 * Estima el top-3 de tonalidades sugeridas desde notas del Piano Roll (ponderadas por duración,
 * tiempo fuerte, velocity, nota más grave y cierre de frase).
 */
export function detectWeightedKeysFromNotes(notes: MelodyNote[], limit = 3): KeySuggestion[] {
  const active = (notes || []).filter((n) => !n.muted);
  if (active.length === 0) return [];

  const chroma = new Array<number>(12).fill(0);
  const sorted = [...active].sort((a, b) => a.startBeat - b.startBeat);

  let lowestMidi = Infinity;
  let lowestPc: number | null = null;

  for (const n of sorted) {
    const pc = ((n.midi % 12) + 12) % 12;
    const dur = Math.max(0.125, n.durationBeats);
    const beatFrac = Math.abs(n.startBeat - Math.round(n.startBeat));
    const metricBoost = beatFrac < 0.08 ? 1.35 : 1.0;
    const vel = typeof n.velocity === 'number' ? Math.max(0.25, Math.min(1, n.velocity)) : 0.8;
    // Notas graves llevan más peso armónico
    const registerBoost = n.midi < 55 ? 1.3 : 1.0;
    chroma[pc] += dur * metricBoost * vel * registerBoost;

    if (n.midi < lowestMidi) {
      lowestMidi = n.midi;
      lowestPc = pc;
    }
  }

  const firstNote = sorted[0];
  const lastNote = sorted[sorted.length - 1];
  const anchorPc = lowestMidi < 56 && lowestPc !== null ? lowestPc : ((firstNote.midi % 12) + 12) % 12;
  const finalPc = ((lastNote.midi % 12) + 12) % 12;

  return detectWeightedKeysFromChroma(chroma, { anchorPc, finalPc, limit });
}

// ============================================================================
// 9. ARMONIZADOR VITERBI COMPÁS A COMPÁS (PARA AUDIO Y MELODÍAS)
// ============================================================================

function scoreChromaWindowMatch(chord: string, win: HarmonicChromaWindow): number {
  if (!win || win.totalWeight <= 1e-5) return 0;
  const prof = getChordProfile(chord);
  if (!prof) return -0.5;

  let hit = 0;
  let clash = 0;
  let color = 0;

  for (let pc = 0; pc < 12; pc++) {
    const w = (win.pitchWeights[pc] || 0) / win.totalWeight;
    if (w <= 0.001) continue;

    if (prof.pcSet.has(pc)) {
      // Bonificar tónica y tercera del acorde
      const isRoot = pc === prof.rootPc;
      hit += w * (isRoot ? 1.15 : 1.0);
    } else {
      let minDist = 12;
      for (const cpc of prof.pcs) {
        const d = circularSemitoneDist(pc, cpc);
        if (d < minDist) minDist = d;
      }
      if (minDist === 1) clash += w;
      else if (minDist === 2) color += w;
    }
  }

  let bassBonus = 0;
  if (win.bassPc !== undefined) {
    if (prof.bassPc === win.bassPc) bassBonus = 0.24;
    else if (prof.pcSet.has(win.bassPc)) bassBonus = 0.09;
  }

  return hit * 0.92 + color * 0.16 - clash * 0.78 + bassBonus;
}

/**
 * Resuelve la secuencia óptima de acordes para una serie de ventanas cromáticas (de audio o melodía)
 * usando programación dinámica Viterbi (coherencia armónica global + ajuste real al contenido).
 */
export function harmonizeTimelineWindows(input: HarmonizeWindowsInput): BridgeOption | null {
  const { windows, key, scale, temperature, seed = 0 } = input;
  if (!windows || windows.length === 0) return null;

  const temp = Math.max(0, Math.min(1, temperature));
  const candidates = buildBridgeCandidatePool(null, null, key, scale, temp);
  if (candidates.length === 0) return null;

  const T = windows.length;
  const C = candidates.length;
  const jitterScale = seed > 0 ? 0.22 : 0;

  // Matriz Viterbi: dp[t][c] = mejor puntuación acumulada terminando en candidato c en paso t
  const dp: Float64Array[] = Array.from({ length: T }, () => new Float64Array(C).fill(-1e9));
  const back: Int16Array[] = Array.from({ length: T }, () => new Int16Array(C).fill(-1));

  // Paso t = 0
  for (let c = 0; c < C; c++) {
    const chord = candidates[c];
    const match = scoreChromaWindowMatch(chord, windows[0]);
    const tempFit = scoreTemperatureFit(chord, key, scale, temp);
    const rom = normalizeRomanForTable(getChordRomanDegree(chord.split('/')[0], key, scale));
    const openBonus = rom === 'I' || rom === 'i' ? 0.20 : rom === 'vi' || rom === 'VI' || rom === 'IV' || rom === 'iv' ? 0.10 : 0;
    const jitter = jitterScale > 0 ? (seededNoise(seed, `h0:${chord}`) - 0.5) * jitterScale : 0;
    dp[0][c] = match * 1.15 + tempFit * 0.34 + openBonus + jitter;
  }

  // Transiciones t = 1..T-1
  for (let t = 1; t < T; t++) {
    const win = windows[t];
    const isPhraseEnd = (t + 1) % 4 === 0 || t === T - 1;

    for (let c = 0; c < C; c++) {
      const chord = candidates[c];
      const match = scoreChromaWindowMatch(chord, win);
      const tempFit = scoreTemperatureFit(chord, key, scale, temp);
      const rom = normalizeRomanForTable(getChordRomanDegree(chord.split('/')[0], key, scale));

      let phraseBonus = 0;
      if (isPhraseEnd && (rom === 'V' || rom === 'V7' || rom === 'I' || rom === 'i' || rom === 'IV' || rom === 'bVII')) {
        phraseBonus = 0.08;
      }
      const jitter = jitterScale > 0 ? (seededNoise(seed, `h${t}:${chord}`) - 0.5) * jitterScale : 0;
      const emission = match * 1.15 + tempFit * 0.32 + phraseBonus + jitter;

      let bestVal = -1e9;
      let bestPrev = 0;

      for (let p = 0; p < C; p++) {
        const prevChord = candidates[p];
        let trans = scoreDirectTransition(prevChord, chord, key, scale, temp) * 0.55;
        // Permitir pedal ocasional si la melodía lo pide, pero desalentar estancamiento total
        if (prevChord === chord) {
          trans = win.totalWeight > 0 ? -0.14 : -0.35;
        }
        const total = dp[t - 1][p] + trans + emission;
        if (total > bestVal) {
          bestVal = total;
          bestPrev = p;
        }
      }

      dp[t][c] = bestVal;
      back[t][c] = bestPrev;
    }
  }

  // Backtracking
  let bestLast = 0;
  let bestFinal = -1e9;
  for (let c = 0; c < C; c++) {
    if (dp[T - 1][c] > bestFinal) {
      bestFinal = dp[T - 1][c];
      bestLast = c;
    }
  }

  const chosenIndices = new Array<number>(T);
  chosenIndices[T - 1] = bestLast;
  for (let t = T - 1; t >= 1; t--) {
    chosenIndices[t - 1] = back[t][chosenIndices[t]];
  }

  const chordSteps: BridgeChordStep[] = chosenIndices.map((ci, idx) => {
    const chord = candidates[ci];
    return {
      chord,
      durationBeats: windows[idx].durationBeats,
      role: classifyHarmonicRole(chord, key, scale),
      tension: computeChordTension(chord, key, scale)
    };
  });

  const tensionCurve = chordSteps.map((cs) => cs.tension);
  const accentRole =
    chordSteps.find((c) => c.role === 'spicy')?.role ||
    chordSteps.find((c) => c.role === 'tension')?.role ||
    chordSteps[0]?.role ||
    'subdominante';

  return {
    id: `harm-${seed}-${chordSteps.map((c) => c.chord).join('_')}`,
    chords: chordSteps,
    tensionCurve: tensionCurve.length >= 2 ? tensionCurve : [tensionCurve[0] ?? 0.3, tensionCurve[0] ?? 0.3],
    accentRole,
    score: Number((bestFinal / Math.max(1, T)).toFixed(3))
  };
}

/**
 * Armoniza directamente una lista de notas del Piano Roll (toda la pista o la selección activa).
 */
export function harmonizeMelodyNotes(input: HarmonizeMelodyInput): {
  startBeat: number;
  option: BridgeOption | null;
} {
  const { notes, beatsPerMeasure, chordsPerMeasure = 1, key, scale, temperature, seed = 0 } = input;
  const active = (notes || []).filter((n) => !n.muted);
  if (active.length === 0) return { startBeat: 0, option: null };

  const stepBeats = Math.max(1, beatsPerMeasure / chordsPerMeasure);
  const minBeat = Math.min(...active.map((n) => n.startBeat));
  const maxBeat = Math.max(...active.map((n) => n.startBeat + Math.max(0.125, n.durationBeats)));

  const startAligned = Math.floor(minBeat / beatsPerMeasure) * beatsPerMeasure;
  const endAligned = Math.max(startAligned + stepBeats, Math.ceil(maxBeat / stepBeats) * stepBeats);
  // Tope razonable de 32 ventanas por armonización interactiva (<4ms)
  const maxWindows = Math.min(32, Math.max(1, Math.round((endAligned - startAligned) / stepBeats)));

  const windows: HarmonicChromaWindow[] = [];
  for (let i = 0; i < maxWindows; i++) {
    const wStart = startAligned + i * stepBeats;
    const wEnd = wStart + stepBeats;
    const weights = new Array<number>(12).fill(0);
    let totalWeight = 0;
    let lowestMidi = Infinity;
    let bassPc: number | undefined;

    for (const n of active) {
      const nStart = n.startBeat;
      const nEnd = nStart + Math.max(0.05, n.durationBeats);
      if (nEnd <= wStart || nStart >= wEnd) continue;
      const overlap = Math.min(nEnd, wEnd) - Math.max(nStart, wStart);
      if (overlap <= 0) continue;

      const beatFrac = Math.abs(nStart - Math.round(nStart));
      const metricBoost = beatFrac < 0.08 ? 1.35 : 1.0;
      const vel = typeof n.velocity === 'number' ? Math.max(0.2, Math.min(1, n.velocity)) : 0.8;
      const pc = ((n.midi % 12) + 12) % 12;
      const w = overlap * metricBoost * vel;
      weights[pc] += w;
      totalWeight += w;

      if (n.midi < lowestMidi) {
        lowestMidi = n.midi;
        bassPc = pc;
      }
    }

    windows.push({
      startBeat: wStart,
      durationBeats: stepBeats,
      pitchWeights: weights,
      totalWeight,
      ...(lowestMidi < 58 && bassPc !== undefined ? { bassPc } : {})
    });
  }

  const option = harmonizeTimelineWindows({
    windows,
    key,
    scale,
    temperature,
    seed
  });

  return { startBeat: startAligned, option };
}

// ============================================================================
// 10. GENERADOR DE SECCIÓN B / CONTRASTE (4 COMPASES DESDE LA PROGRESIÓN A)
// ============================================================================

/**
 * Genera 4 propuestas de Sección B (Coro / Puente contrastante de 4 compases)
 * analizando la progresión actual para contrastar inicio, elevar energía y preparar el regreso.
 */
export function generateSectionB(input: SectionBInput): BridgeOption[] {
  const { chordBlocks, beatsPerMeasure, key, scale, temperature, seed = 0 } = input;
  const temp = Math.max(0, Math.min(1, temperature));
  const sorted = [...(chordBlocks || [])].sort((a, b) => a.startBeat - b.startBeat);

  const firstAChord = sorted[0]?.chord || null;
  const lastAChord = sorted[sorted.length - 1]?.chord || null;
  const firstARoot = firstAChord ? getChordProfile(firstAChord)?.rootPc : -1;
  const diatonic = getDiatonicChords(key, scale);
  const isMaj = isMajorFamilyScale(scale);

  // 4 arquetipos contrastantes de apertura para la Sección B:
  // (ej. si A empieza en I, B abre en IV, vi, ii o bVI/bVII para crear sensación real de Coro/Puente)
  const liftAnchors: string[] = isMaj
    ? [
        diatonic[3], // IV (Coro luminoso / lift)
        diatonic[5], // vi (Puente emotivo / relativo)
        diatonic[1], // ii (Pre-coro ascendente)
        temp >= 0.35 ? getModalBorrowChords(key, scale)[0]?.chord || diatonic[2] : diatonic[2] // bVI o iii
      ]
    : [
        diatonic[5], // VI (Coro épico en menor)
        diatonic[3], // iv (Puente profundo)
        diatonic[2], // III (Apertura relativa mayor)
        diatonic[6]  // VII (Empuje modal)
      ];

  const pool = buildBridgeCandidatePool(lastAChord, firstAChord, key, scale, temp);
  const results: BridgeOption[] = [];
  const usedSigs = new Set<string>();

  for (let archIdx = 0; archIdx < liftAnchors.length; archIdx++) {
    let opener = liftAnchors[archIdx];
    if (!opener) continue;

    // Si la Sección A ya empezaba en este mismo acorde, desplazar al siguiente grado contrastante
    const openerProf = getChordProfile(opener);
    if (openerProf && openerProf.rootPc === firstARoot) {
      opener = diatonic[(archIdx + 3) % diatonic.length] || opener;
    }

    // Colorear apertura según temperatura
    const parsedOpener = parseChord(opener);
    if (parsedOpener && temp >= 0.42 && !opener.includes('7')) {
      if (parsedOpener.quality === 'major') opener = `${parsedOpener.root}maj7`;
      else if (parsedOpener.quality === 'minor') opener = `${parsedOpener.root}m7`;
    }

    // Resolver los 3 compases restantes llevando energía hacia un turnaround que vuelva a firstAChord!
    const tailBridges = solveChordBridges({
      leftChord: opener,
      rightChord: firstAChord,
      startBeat: input.startBeat + beatsPerMeasure,
      durationBeats: beatsPerMeasure * 3,
      steps: 2,
      key,
      scale,
      temperature: Math.min(1, temp + 0.08),
      seed: seed * 11 + archIdx + 1
    });

    // Construir 4 compases completos: [opener] + [bar2, bar3] + [turnaround hacia A]
    const middleTwo = tailBridges[0]?.chords.map((c) => c.chord) || [diatonic[4], diatonic[5]];
    const bar2 = middleTwo[0] || diatonic[4];
    const bar3 = middleTwo[1] || diatonic[3];

    // Turnaround compás 4: buscar el mejor acorde de tensión hacia firstAChord (distinto a bar3)
    const turnaroundCandidates = pool.filter((c) => c !== bar3 && c !== firstAChord);
    turnaroundCandidates.sort((a, b) => {
      const sa =
        scoreDirectTransition(bar3, a, key, scale, temp) * 0.45 +
        (firstAChord ? scoreDirectTransition(a, firstAChord, key, scale, temp) * 0.55 : computeChordTension(a, key, scale) * 0.55) +
        (seededNoise(seed + archIdx * 13, `turn:${a}`) - 0.5) * 0.14;
      const sb =
        scoreDirectTransition(bar3, b, key, scale, temp) * 0.45 +
        (firstAChord ? scoreDirectTransition(b, firstAChord, key, scale, temp) * 0.55 : computeChordTension(b, key, scale) * 0.55) +
        (seededNoise(seed + archIdx * 13, `turn:${b}`) - 0.5) * 0.14;
      return sb - sa;
    });
    const bar4 = turnaroundCandidates[0] || (isMaj ? `${mod12ToNote((noteToMod12(key) + 7) % 12)}7` : diatonic[4]);

    const seq = [opener, bar2, bar3, bar4];
    const sig = seq.join('|');
    if (usedSigs.has(sig)) continue;
    usedSigs.add(sig);

    const chordSteps: BridgeChordStep[] = seq.map((c) => ({
      chord: c,
      durationBeats: beatsPerMeasure,
      role: classifyHarmonicRole(c, key, scale),
      tension: computeChordTension(c, key, scale)
    }));

    const startT = lastAChord ? computeChordTension(lastAChord, key, scale) : 0.2;
    const endT = firstAChord ? computeChordTension(firstAChord, key, scale) : 0.2;
    const tensionCurve = [startT, ...chordSteps.map((s) => s.tension), endT];

    const accentRole =
      chordSteps.find((c) => c.role === 'spicy')?.role ||
      chordSteps.find((c) => c.role === 'tension')?.role ||
      chordSteps[0].role;

    results.push({
      id: `secB-${seed}-${archIdx}-${seq.join('_')}`,
      chords: chordSteps,
      tensionCurve,
      accentRole,
      score: Number((0.88 - archIdx * 0.04).toFixed(3))
    });
  }

  return results;
}
