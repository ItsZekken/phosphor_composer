/**
 * src/core/assistant/prismEarCore.ts
 * Motor DSP puro de análisis musical (MIR) ejecutable dentro de WebWorker o Node:
 * - FFT Radix-2 in-place
 * - Cromagrama HPCP + detección tonal ponderada + ventanas armónicas por compás
 * - Transcripción Audio -> Notas (Salience Armónica CQT + Onset Flux + supresión de octavas + Scale Snap)
 * - Audio/Beatbox -> Drums (Transientes espectrales 3-bandas: Kick / Snare / Hi-Hat)
 */

import { SCALE_INTERVALS, midiToNote, noteToMod12 } from '../music';
import { detectWeightedKeysFromChroma } from './harmonyEngine';
import type { DrumStep, NoteClass, ScaleType } from '../../utils/typeDefinitions';
import type {
  AudioPrismAnalysis,
  AudioToDrumsResult,
  ExtractedAudioNote,
  HarmonicChromaWindow
} from './types';

export const TARGET_ANALYSIS_SR = 22050;
const MAX_ANALYSIS_SECONDS = 90;

// ============================================================================
// 1. FFT RADIX-2 IN-PLACE + UTILIDADES DE AUDIO
// ============================================================================

function fftInPlace(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  // Permutación bit-reversal
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  // Mariposas Cooley-Tukey
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    const half = len >> 1;

    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < half; k++) {
        const uRe = re[i + k];
        const uIm = im[i + k];
        const vRe = re[i + k + half] * wRe - im[i + k + half] * wIm;
        const vIm = re[i + k + half] * wIm + im[i + k + half] * wRe;
        re[i + k] = uRe + vRe;
        im[i + k] = uIm + vIm;
        re[i + k + half] = uRe - vRe;
        im[i + k + half] = uIm - vIm;
        const nextWRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextWRe;
      }
    }
  }
}

function createHannWindow(size: number): Float32Array {
  const win = new Float32Array(size);
  const factor = (2 * Math.PI) / (size - 1);
  for (let i = 0; i < size; i++) {
    win[i] = 0.5 * (1 - Math.cos(factor * i));
  }
  return win;
}

/**
 * Remuestrea una señal mono a 22050 Hz (con promedio box-filter anti-aliasing simple)
 * y normaliza amplitud para análisis estable tanto en voces suaves como en mixes fuertes.
 */
export function prepareMonoForAnalysis(
  samples: Float32Array,
  sampleRate: number,
  options?: { reversed?: boolean; maxSeconds?: number }
): { mono: Float32Array; sampleRate: number; durationSeconds: number } {
  const maxSec = options?.maxSeconds ?? MAX_ANALYSIS_SECONDS;
  const maxSrcSamples = Math.min(samples.length, Math.floor(maxSec * sampleRate));
  const ratio = sampleRate / TARGET_ANALYSIS_SR;

  let mono: Float32Array;
  let outSr = TARGET_ANALYSIS_SR;

  if (Math.abs(ratio - 1) < 0.02) {
    mono = new Float32Array(maxSrcSamples);
    outSr = sampleRate;
    if (options?.reversed) {
      for (let i = 0; i < maxSrcSamples; i++) mono[i] = samples[maxSrcSamples - 1 - i];
    } else {
      mono.set(samples.subarray(0, maxSrcSamples));
    }
  } else {
    const outLen = Math.max(1, Math.floor(maxSrcSamples / ratio));
    mono = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(maxSrcSamples, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let acc = 0;
      for (let k = start; k < end; k++) {
        const idx = options?.reversed ? maxSrcSamples - 1 - k : k;
        acc += samples[idx];
      }
      mono[i] = acc / (end - start);
    }
  }

  // Normalizar pico a ~0.95 (evitando amplificar silencio puro)
  let peak = 0;
  for (let i = 0; i < mono.length; i++) {
    const a = Math.abs(mono[i]);
    if (a > peak) peak = a;
  }
  if (peak > 1e-4) {
    const scale = 0.95 / peak;
    for (let i = 0; i < mono.length; i++) mono[i] *= scale;
  }

  return {
    mono,
    sampleRate: outSr,
    durationSeconds: mono.length / outSr
  };
}

// ============================================================================
// 2. CROMAGRAMA HPCP -> TONALIDADES SUGERIDAS + VENTANAS POR COMPÁS
// ============================================================================

export interface ChromaAnalysisParams {
  mono: Float32Array;
  sampleRate: number;
  bpm: number;
  beatsPerMeasure: number;
  clipStartBeat: number;
  /** Factor de velocidad efectivo del clip (Warp / playbackRate) */
  playbackRate?: number;
  /** Semitonos de transposición configurados en el clip */
  pitchSemitones?: number;
}

export function analyzeAudioChromaCore(params: ChromaAnalysisParams): AudioPrismAnalysis {
  const {
    mono,
    sampleRate,
    bpm,
    beatsPerMeasure,
    clipStartBeat,
    playbackRate = 1,
    pitchSemitones = 0
  } = params;

  const FFT_SIZE = 4096;
  const HOP = 1024;
  const hann = createHannWindow(FFT_SIZE);
  const re = new Float32Array(FFT_SIZE);
  const im = new Float32Array(FFT_SIZE);

  const rawDurationSec = mono.length / sampleRate;
  const effectiveDurSec = rawDurationSec / Math.max(0.1, playbackRate);
  const effectiveDurBeats = Math.max(1, effectiveDurSec * (bpm / 60));

  const barCount = Math.min(32, Math.max(1, Math.round(effectiveDurBeats / beatsPerMeasure)));
  const barDurBeats = effectiveDurBeats / barCount;

  const globalChroma = new Array<number>(12).fill(0);
  const globalBassChroma = new Array<number>(12).fill(0);
  const tailChroma = new Array<number>(12).fill(0);

  const barChroma: number[][] = Array.from({ length: barCount }, () => new Array<number>(12).fill(0));
  const barBassChroma: number[][] = Array.from({ length: barCount }, () => new Array<number>(12).fill(0));
  const barWeights = new Array<number>(barCount).fill(0);

  const binHz = sampleRate / FFT_SIZE;
  const minBin = Math.max(2, Math.floor(62 / binHz));   // ~C2
  const maxBin = Math.min((FFT_SIZE >> 1) - 2, Math.ceil(2400 / binHz)); // ~D7

  // Precalcular mapeo de bin -> pitch continuo MIDI (con ajuste de pitchSemitones del clip!)
  const binMidi = new Float32Array(maxBin + 1);
  for (let b = minBin; b <= maxBin; b++) {
    const freq = b * binHz;
    binMidi[b] = 69 + 12 * Math.log2(freq / 440) + pitchSemitones;
  }

  const totalFrames = Math.max(1, Math.floor((mono.length - FFT_SIZE) / HOP) + 1);
  const tailStartFrame = Math.floor(totalFrames * 0.82);

  for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
    const offset = frameIdx * HOP;
    let frameEnergy = 0;

    for (let i = 0; i < FFT_SIZE; i++) {
      const s = offset + i < mono.length ? mono[offset + i] : 0;
      frameEnergy += s * s;
      re[i] = s * hann[i];
      im[i] = 0;
    }

    const rms = Math.sqrt(frameEnergy / FFT_SIZE);
    if (rms < 0.008) continue; // Saltar silencio

    fftInPlace(re, im);

    const frameSec = (offset + FFT_SIZE * 0.5) / sampleRate;
    const frameBeat = (frameSec / Math.max(0.1, playbackRate)) * (bpm / 60);
    const barIdx = Math.max(0, Math.min(barCount - 1, Math.floor(frameBeat / barDurBeats)));

    const framePc = new Float32Array(12);
    const frameBassPc = new Float32Array(12);

    // Acumular picos espectrales locales (HPCP: rechaza ruido blanco de banda ancha)
    for (let b = minBin + 1; b < maxBin; b++) {
      const mag = Math.hypot(re[b], im[b]);
      const prevMag = Math.hypot(re[b - 1], im[b - 1]);
      const nextMag = Math.hypot(re[b + 1], im[b + 1]);
      if (mag <= prevMag || mag < nextMag) continue;

      const logMag = Math.log1p(mag * 4.5);
      if (logMag < 0.15) continue;

      const midiFloat = binMidi[b];
      const nearestMidi = Math.round(midiFloat);
      const dev = Math.abs(midiFloat - nearestMidi);
      if (dev > 0.42) continue;

      // Peso cosenoidal por afinación + caída suave en agudos extremos
      const tuneW = Math.cos((dev / 0.42) * (Math.PI * 0.5));
      const freqWeight = b * binHz < 260 ? 1.25 : b * binHz < 1200 ? 1.0 : 0.72;
      const contrib = logMag * tuneW * tuneW * freqWeight;
      const pc = ((nearestMidi % 12) + 12) % 12;

      framePc[pc] += contrib;
      if (b * binHz <= 230) {
        frameBassPc[pc] += contrib;
      }
    }

    // Normalizar frame para que secciones fuertes y suaves aporten balanceadamente
    let frameSum = 0;
    for (let pc = 0; pc < 12; pc++) frameSum += framePc[pc];
    if (frameSum <= 1e-4) continue;

    const frameWeight = Math.min(1.5, Math.sqrt(rms) * 2.2);
    for (let pc = 0; pc < 12; pc++) {
      const v = (framePc[pc] / frameSum) * frameWeight;
      globalChroma[pc] += v;
      globalBassChroma[pc] += frameBassPc[pc] * frameWeight;
      barChroma[barIdx][pc] += v;
      barBassChroma[barIdx][pc] += frameBassPc[pc] * frameWeight;
      if (frameIdx >= tailStartFrame) tailChroma[pc] += v;
    }
    barWeights[barIdx] += frameWeight;
  }

  // Determinar ancla de bajo y cierre de frase para desempatar relativas (ej. Am vs C)
  let anchorPc: number | null = null;
  let maxBass = 0;
  let finalPc: number | null = null;
  let maxTail = 0;
  for (let pc = 0; pc < 12; pc++) {
    if (globalBassChroma[pc] > maxBass) {
      maxBass = globalBassChroma[pc];
      anchorPc = pc;
    }
    if (tailChroma[pc] > maxTail) {
      maxTail = tailChroma[pc];
      finalPc = pc;
    }
  }

  const keys = detectWeightedKeysFromChroma(globalChroma, {
    anchorPc: maxBass > 0.05 ? anchorPc : null,
    finalPc: maxTail > 0.05 ? finalPc : null,
    limit: 3
  });

  // Construir ventanas por compás redondeando duración limpia en beats
  const quantizedBarBeats = Math.max(1, Math.round(barDurBeats * 2) / 2);
  const barWindows: HarmonicChromaWindow[] = barChroma.map((pcs, idx) => {
    let bestBassPc: number | undefined;
    let bestBassVal = 0;
    for (let pc = 0; pc < 12; pc++) {
      if (barBassChroma[idx][pc] > bestBassVal) {
        bestBassVal = barBassChroma[idx][pc];
        bestBassPc = pc;
      }
    }
    const totalW = pcs.reduce((a, b) => a + b, 0);
    return {
      startBeat: Number((clipStartBeat + idx * quantizedBarBeats).toFixed(3)),
      durationBeats: quantizedBarBeats,
      pitchWeights: pcs,
      totalWeight: totalW,
      ...(bestBassVal > 0.05 && bestBassPc !== undefined ? { bassPc: bestBassPc } : {})
    };
  });

  const maxGlobal = Math.max(1e-6, ...globalChroma);
  const normGlobal = globalChroma.map((v) => Number((v / maxGlobal).toFixed(3)));

  return {
    keys,
    globalChroma: normGlobal,
    barWindows,
    clipStartBeat,
    clipDurationBeats: Number(effectiveDurBeats.toFixed(3))
  };
}

// ============================================================================
// 3. AUDIO -> NOTAS (SALIENCE ARMÓNICA CQT + ONSET FLUX + SCALE SNAP)
// ============================================================================

export interface NoteExtractionParams {
  mono: Float32Array;
  sampleRate: number;
  bpm: number;
  clipStartBeat: number;
  playbackRate?: number;
  pitchSemitones?: number;
  snapToScale?: boolean;
  key?: NoteClass;
  scale?: ScaleType;
  maxPolyphony?: number;
}

function snapMidiToScale(midi: number, key: NoteClass, scale: ScaleType): number {
  const keyPc = noteToMod12(key);
  const intervals = SCALE_INTERVALS[scale] || SCALE_INTERVALS.major;
  const allowed = new Set(intervals.map((i) => (keyPc + i) % 12));
  const pc = ((midi % 12) + 12) % 12;
  if (allowed.has(pc)) return midi;

  // Buscar vecino más cercano dentro de la escala (±1 semitono primero)
  for (const delta of [1, -1, 2, -2]) {
    const cand = midi + delta;
    const cPc = ((cand % 12) + 12) % 12;
    if (allowed.has(cPc)) return cand;
  }
  return midi;
}

export function extractNotesFromAudioCore(params: NoteExtractionParams): ExtractedAudioNote[] {
  const {
    mono,
    sampleRate,
    bpm,
    clipStartBeat,
    playbackRate = 1,
    pitchSemitones = 0,
    snapToScale = false,
    key = 'C',
    scale = 'major',
    maxPolyphony = 4
  } = params;

  const FFT_SIZE = 4096;
  const HOP = 512; // ~23.2 ms por frame
  const MIN_MIDI = 36; // C2
  const MAX_MIDI = 92; // G#6
  const MIDI_SPAN = MAX_MIDI - MIN_MIDI + 1;

  const hann = createHannWindow(FFT_SIZE);
  const re = new Float32Array(FFT_SIZE);
  const im = new Float32Array(FFT_SIZE);
  const mag = new Float32Array(FFT_SIZE >> 1);

  const binHz = sampleRate / FFT_SIZE;
  const totalFrames = Math.max(1, Math.floor((mono.length - FFT_SIZE) / HOP) + 1);

  // Precalcular índices de bins para los primeros 4 armónicos de cada MIDI
  const harmonicBins: Int32Array[] = [];
  for (let m = MIN_MIDI; m <= MAX_MIDI; m++) {
    const f0 = 440 * Math.pow(2, (m - pitchSemitones - 69) / 12);
    const bins = new Int32Array(4);
    for (let h = 0; h < 4; h++) {
      const b = Math.round((f0 * (h + 1)) / binHz);
      bins[h] = b > 1 && b < (FFT_SIZE >> 1) - 2 ? b : -1;
    }
    harmonicBins.push(bins);
  }
  const HARMONIC_WEIGHTS = [1.0, 0.52, 0.32, 0.18];

  const salienceMatrix = new Float32Array(totalFrames * MIDI_SPAN);
  let globalMaxSalience = 0;

  for (let f = 0; f < totalFrames; f++) {
    const offset = f * HOP;
    let energy = 0;
    for (let i = 0; i < FFT_SIZE; i++) {
      const s = offset + i < mono.length ? mono[offset + i] : 0;
      energy += s * s;
      re[i] = s * hann[i];
      im[i] = 0;
    }
    if (Math.sqrt(energy / FFT_SIZE) < 0.01) continue;

    fftInPlace(re, im);

    const half = FFT_SIZE >> 1;
    for (let b = 0; b < half; b++) {
      mag[b] = Math.log1p(Math.hypot(re[b], im[b]) * 3.5);
    }

    const rowOffset = f * MIDI_SPAN;
    const rawSal = new Float32Array(MIDI_SPAN);

    for (let idx = 0; idx < MIDI_SPAN; idx++) {
      const bins = harmonicBins[idx];
      const b0 = bins[0];
      if (b0 < 0) continue;

      // Energía fundamental tomando máximo en vecindad ±1 bin para tolerancia de vibrato
      const fund = Math.max(mag[b0 - 1], mag[b0], mag[b0 + 1]);
      if (fund < 0.22) continue;

      let sal = fund * HARMONIC_WEIGHTS[0];
      for (let h = 1; h < 4; h++) {
        const bh = bins[h];
        if (bh > 0) {
          const hm = Math.max(mag[bh - 1], mag[bh], mag[bh + 1]);
          sal += hm * HARMONIC_WEIGHTS[h];
        }
      }
      rawSal[idx] = sal;
    }

    // Supresión de picos vecinos (±1 semitono) y fantasmas armónicos (-12, +12, +19, +24, +28)
    let frameMaxSal = 0;
    const localPeaks = new Float32Array(MIDI_SPAN);
    for (let idx = 0; idx < MIDI_SPAN; idx++) {
      const v = rawSal[idx];
      if (v <= 0) continue;
      if ((idx > 0 && rawSal[idx - 1] > v) || (idx < MIDI_SPAN - 1 && rawSal[idx + 1] > v)) {
        continue; // Solo picos locales en pitch
      }
      // Suprimir subarmónico fantasma una octava abajo si la octava arriba domina fuerte
      if (idx + 12 < MIDI_SPAN && rawSal[idx + 12] > v * 1.08) continue;
      // Suprimir armónicos fantasmas (2do +12, 3ro +19, 4to +24, 5to +28) cuando son claramente más débiles que la fundamental
      if (idx - 12 >= 0 && rawSal[idx - 12] > v * 1.35) continue;
      if (idx - 19 >= 0 && rawSal[idx - 19] > v * 1.22) continue;
      if (idx - 24 >= 0 && rawSal[idx - 24] > v * 1.22) continue;
      if (idx - 28 >= 0 && rawSal[idx - 28] > v * 1.35) continue;

      localPeaks[idx] = v;
      if (v > frameMaxSal) frameMaxSal = v;
    }

    const frameFloor = frameMaxSal * 0.42;
    for (let idx = 0; idx < MIDI_SPAN; idx++) {
      const v = localPeaks[idx];
      if (v > 0 && v >= frameFloor) {
        salienceMatrix[rowOffset + idx] = v;
        if (v > globalMaxSalience) globalMaxSalience = v;
      }
    }
  }

  if (globalMaxSalience <= 0.1) return [];

  const onsetThresh = globalMaxSalience * 0.34;
  const sustainThresh = globalMaxSalience * 0.22;
  const minFrames = Math.max(2, Math.round(0.065 / (HOP / sampleRate))); // >=65ms

  interface ActiveVoice {
    startFrame: number;
    peakSal: number;
    prevSal: number;
  }

  const active = new Map<number, ActiveVoice>();
  const rawNotes: Array<{ midi: number; startFrame: number; endFrame: number; peakSal: number }> = [];

  for (let f = 0; f < totalFrames; f++) {
    const rowOffset = f * MIDI_SPAN;

    // Seleccionar top-K voces del frame por salience
    const frameCandidates: Array<{ idx: number; sal: number }> = [];
    for (let idx = 0; idx < MIDI_SPAN; idx++) {
      const s = salienceMatrix[rowOffset + idx];
      if (s >= sustainThresh) frameCandidates.push({ idx, sal: s });
    }
    frameCandidates.sort((a, b) => b.sal - a.sal);
    const frameTopSet = new Set(frameCandidates.slice(0, maxPolyphony).map((c) => c.idx));

    // 1. Cerrar voces que cayeron o re-disparar si hubo un ataque claro (flux positivo)
    for (const [idx, voice] of Array.from(active.entries())) {
      const s = salienceMatrix[rowOffset + idx];
      const stillAlive = frameTopSet.has(idx) && s >= sustainThresh;
      const reAttack = stillAlive && f - voice.startFrame >= minFrames && s > voice.prevSal * 1.48 && s >= onsetThresh;

      if (!stillAlive || reAttack) {
        if (f - voice.startFrame >= minFrames) {
          rawNotes.push({
            midi: MIN_MIDI + idx,
            startFrame: voice.startFrame,
            endFrame: f,
            peakSal: voice.peakSal
          });
        }
        if (reAttack) {
          active.set(idx, { startFrame: f, peakSal: s, prevSal: s });
        } else {
          active.delete(idx);
        }
      } else {
        voice.peakSal = Math.max(voice.peakSal, s);
        voice.prevSal = s;
      }
    }

    // 2. Abrir nuevas notas sobre el umbral de ataque
    for (const c of frameCandidates.slice(0, maxPolyphony)) {
      if (!active.has(c.idx) && c.sal >= onsetThresh) {
        active.set(c.idx, { startFrame: f, peakSal: c.sal, prevSal: c.sal });
      }
    }
  }

  // Cerrar notas activas al final
  for (const [idx, voice] of active.entries()) {
    if (totalFrames - voice.startFrame >= minFrames) {
      rawNotes.push({
        midi: MIN_MIDI + idx,
        startFrame: voice.startFrame,
        endFrame: totalFrames,
        peakSal: voice.peakSal
      });
    }
  }

  // Convertir frames a beats cuantizados a semicorchea (0.25 beats) + opcional Scale Snap
  const secPerFrame = HOP / sampleRate;
  const beatsPerSec = (bpm / 60) / Math.max(0.1, playbackRate);
  const notes: ExtractedAudioNote[] = [];

  for (const rn of rawNotes) {
    const rawStartBeat = clipStartBeat + rn.startFrame * secPerFrame * beatsPerSec;
    const rawDurBeat = (rn.endFrame - rn.startFrame) * secPerFrame * beatsPerSec;

    const startBeat = Math.max(0, Math.round(rawStartBeat * 4) / 4);
    const durationBeats = Math.max(0.25, Math.round(rawDurBeat * 4) / 4);
    const finalMidi = snapToScale ? snapMidiToScale(rn.midi, key, scale) : rn.midi;
    const velocity = Math.max(0.35, Math.min(0.96, Number((0.35 + (rn.peakSal / globalMaxSalience) * 0.6).toFixed(2))));

    notes.push({
      midi: finalMidi,
      note: midiToNote(finalMidi),
      startBeat,
      durationBeats,
      velocity
    });
  }

  // Deduplicar notas exactas (mismo midi + mismo startBeat tras cuantizar/snap)
  const dedupMap = new Map<string, ExtractedAudioNote>();
  for (const n of notes) {
    const k = `${n.midi}:${n.startBeat}`;
    const existing = dedupMap.get(k);
    if (!existing || n.velocity > existing.velocity) {
      dedupMap.set(k, n);
    }
  }

  return Array.from(dedupMap.values()).sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);
}

// ============================================================================
// 4. AUDIO / BEATBOX -> DRUMS (TRANSIENTES ESPECTRALES 3-BANDAS)
// ============================================================================

export interface DrumExtractionParams {
  mono: Float32Array;
  sampleRate: number;
  bpm: number;
  beatsPerMeasure: number;
  patternLength: number;
  playbackRate?: number;
}

export function extractDrumsFromAudioCore(params: DrumExtractionParams): AudioToDrumsResult {
  const {
    mono,
    sampleRate,
    bpm,
    beatsPerMeasure,
    patternLength,
    playbackRate = 1
  } = params;

  const safeLen = Math.max(4, Math.min(32, Math.round(patternLength || 16)));
  const FFT_SIZE = 1024;
  const HOP = 256; // ~11.6 ms resolución rítmica
  const hann = createHannWindow(FFT_SIZE);
  const re = new Float32Array(FFT_SIZE);
  const im = new Float32Array(FFT_SIZE);
  const half = FFT_SIZE >> 1;
  const prevMag = new Float32Array(half);

  const binHz = sampleRate / FFT_SIZE;
  const lowStart = Math.max(1, Math.floor(35 / binHz));
  const lowEnd = Math.min(half - 1, Math.ceil(190 / binHz));
  const midStart = Math.max(lowEnd + 1, Math.floor(215 / binHz));
  const midEnd = Math.min(half - 1, Math.ceil(2600 / binHz));
  const highStart = Math.max(midEnd + 1, Math.floor(4200 / binHz));
  const highEnd = Math.min(half - 1, Math.ceil(10500 / binHz));

  // Centramos cada frame f en sample = (f - padFrames) * HOP con 2 frames silenciosos de pre-roll
  // para que un transiente exacto en t = 0.0s (paso 0) tenga pico limpio y simétrico con el resto.
  const padFrames = 2;
  const coreFrames = Math.max(1, Math.ceil(mono.length / HOP));
  const totalFrames = coreFrames + padFrames;
  const lowFlux = new Float32Array(totalFrames);
  const midFlux = new Float32Array(totalFrames);
  const highFlux = new Float32Array(totalFrames);

  for (let f = 0; f < totalFrames; f++) {
    const centerSample = (f - padFrames) * HOP;
    const winStart = centerSample - half;
    for (let i = 0; i < FFT_SIZE; i++) {
      const idx = winStart + i;
      const s = idx >= 0 && idx < mono.length ? mono[idx] : 0;
      re[i] = s * hann[i];
      im[i] = 0;
    }
    fftInPlace(re, im);

    let lAcc = 0;
    let mAcc = 0;
    let hAcc = 0;

    for (let b = 1; b < half; b++) {
      const m = Math.hypot(re[b], im[b]);
      const diff = m - prevMag[b];
      prevMag[b] = m;
      if (diff <= 0) continue;

      if (b >= lowStart && b <= lowEnd) lAcc += diff;
      else if (b >= midStart && b <= midEnd) mAcc += diff;
      else if (b >= highStart && b <= highEnd) hAcc += diff;
    }

    lowFlux[f] = lAcc;
    midFlux[f] = mAcc;
    highFlux[f] = hAcc;
  }

  const secPerFrame = HOP / sampleRate;
  const beatsPerSec = (bpm / 60) / Math.max(0.1, playbackRate);

  const foldFluxToSteps = (flux: Float32Array, sensitivity: number, minRatio: number): DrumStep[] => {
    // Calcular promedio global y máximo para umbral adaptativo robusto
    let sum = 0;
    let maxVal = 0;
    for (let i = 0; i < flux.length; i++) {
      sum += flux[i];
      if (flux[i] > maxVal) maxVal = flux[i];
    }
    const mean = sum / Math.max(1, flux.length);
    const thresh = Math.max(mean * sensitivity, maxVal * minRatio);

    const stepEnergy = new Float32Array(safeLen);

    for (let f = 1; f < flux.length - 1; f++) {
      const v = flux[f];
      if (v < thresh || v < flux[f - 1] || v < flux[f + 1]) continue;
      if (v === flux[f - 1] && v === flux[f + 1]) continue;

      const timeSec = Math.max(0, (f - padFrames) * secPerFrame);
      const beat = timeSec * beatsPerSec;
      const beatInBar = ((beat % beatsPerMeasure) + beatsPerMeasure) % beatsPerMeasure;
      const stepIdx = Math.round((beatInBar / beatsPerMeasure) * safeLen) % safeLen;
      if (v > stepEnergy[stepIdx]) stepEnergy[stepIdx] = v;
    }

    let stepMax = 0;
    for (let s = 0; s < safeLen; s++) {
      if (stepEnergy[s] > stepMax) stepMax = stepEnergy[s];
    }

    return Array.from({ length: safeLen }, (_, s) => {
      const e = stepEnergy[s];
      if (stepMax <= 1e-5 || e < stepMax * minRatio) {
        return { isActive: false, velocity: 0.8 };
      }
      const vel = 0.44 + (e / stepMax) * 0.54;
      return {
        isActive: true,
        velocity: Math.max(0.4, Math.min(0.98, Number(vel.toFixed(2))))
      };
    });
  };

  return {
    kickSteps: foldFluxToSteps(lowFlux, 2.2, 0.24),
    snareSteps: foldFluxToSteps(midFlux, 2.3, 0.24),
    hatSteps: foldFluxToSteps(highFlux, 1.8, 0.18),
    patternLength: safeLen
  };
}
