/**
 * audioClipDsp.ts
 * Motor DSP puro para la estación de pistas de audio (DAW Multitrack) de Phosphor:
 * - Fuente única de verdad para tasa de reproducción efectiva (Warp BPM + Stretch manual)
 * - Detección rápida y precisa de BPM por envolvente multibanda de onsets + autocorrelación armónica
 * - Medición de pico/RMS y ganancia óptima de normalización (-1 dBFS)
 * - Detección de silencio inicial para recorte y alineación de transientes
 * - Inversión no destructiva (Reverse) y Time-Stretch / Pitch-Shift WSOLA con caché LRU
 *   garantizando paridad 1:1 entre reproducción en vivo (AudioTrackEngine) y exportación (offlineRenderer).
 */

import type { AudioClip } from '../../utils/typeDefinitions';

export interface AudioBufferLike {
  readonly sampleRate: number;
  readonly length: number;
  readonly duration: number;
  readonly numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

export interface BpmDetectionResult {
  bpm: number;
  confidence: number; // 0..1
  firstBeatOffsetSeconds: number;
  halfBpm: number;
  doubleBpm: number;
}

export interface ClipPeakMetrics {
  peakLinear: number;
  peakDb: number;
  rmsLinear: number;
  rmsDb: number;
  recommendedNormalizeGain: number;
}

export interface ResolvedClipPlayback {
  buffer: AudioBuffer;
  bufferOffsetSeconds: number;
  timelineDurationSeconds: number;
  sourcePlaybackRate: number;
  effectiveRate: number;
  usedProcessedBuffer: boolean;
}

export type BufferFactory = (
  numberOfChannels: number,
  length: number,
  sampleRate: number
) => AudioBufferLike;

export const MIN_CLIP_RATE = 0.25;
export const MAX_CLIP_RATE = 4.0;
export const MIN_CLIP_BPM = 30;
export const MAX_CLIP_BPM = 300;
export const MIN_CLIP_PITCH_ST = -12;
export const MAX_CLIP_PITCH_ST = 12;

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function gainToDbSafe(gain: number): number {
  if (!Number.isFinite(gain) || gain <= 0.0001) return -Infinity;
  return 20 * Math.log10(gain);
}

export function dbToGainSafe(db: number): number {
  if (!Number.isFinite(db) || db <= -60) return 0;
  return Math.pow(10, db / 20);
}

export function formatClipDb(gain: number): string {
  const db = gainToDbSafe(gain);
  if (!Number.isFinite(db) || db <= -59.5) return '-∞ dB';
  const rounded = Math.round(db * 10) / 10;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(1)} dB`;
}

/**
 * Calcula la velocidad efectiva de reproducción del clip en la línea de tiempo.
 * Combina sincronización automática al BPM del proyecto (Warp) + multiplicador manual.
 */
export function getEffectiveClipPlaybackRate(
  clip: Pick<AudioClip, 'warpToProjectBpm' | 'detectedBpm' | 'playbackRate'>,
  projectBpm: number
): number {
  const manualRate = clamp(
    typeof clip.playbackRate === 'number' && clip.playbackRate > 0 ? clip.playbackRate : 1.0,
    MIN_CLIP_RATE,
    MAX_CLIP_RATE
  );

  if (
    clip.warpToProjectBpm &&
    typeof clip.detectedBpm === 'number' &&
    Number.isFinite(clip.detectedBpm) &&
    clip.detectedBpm >= MIN_CLIP_BPM &&
    projectBpm > 0
  ) {
    const warpFactor = projectBpm / clip.detectedBpm;
    return clamp(manualRate * warpFactor, MIN_CLIP_RATE, MAX_CLIP_RATE);
  }

  return manualRate;
}

/**
 * Duración real (en segundos de reloj / línea de tiempo) que ocupa el clip al reproducirse.
 */
export function getEffectiveClipDurationSeconds(
  clip: Pick<AudioClip, 'durationSeconds' | 'warpToProjectBpm' | 'detectedBpm' | 'playbackRate'>,
  projectBpm: number
): number {
  const sourceDur = Math.max(0, clip.durationSeconds || 0);
  const rate = getEffectiveClipPlaybackRate(clip, projectBpm);
  return sourceDur / Math.max(MIN_CLIP_RATE, rate);
}

/**
 * Duración musical en beats del clip en el proyecto al BPM dado.
 * Si el clip está en modo Warp, su longitud en beats permanece invariante al cambiar el BPM del proyecto.
 */
export function getEffectiveClipDurationBeats(
  clip: Pick<AudioClip, 'durationSeconds' | 'warpToProjectBpm' | 'detectedBpm' | 'playbackRate'>,
  projectBpm: number
): number {
  const safeBpm = Math.max(15, projectBpm || 120);
  const timelineSec = getEffectiveClipDurationSeconds(clip, safeBpm);
  return timelineSec * (safeBpm / 60);
}

/**
 * Detecta el BPM de un AudioBuffer mediante envolvente de onsets en 2 bandas (graves + transientes)
 * y autocorrelación con refuerzo armónico (1x, 2x, 4x, 0.5x) + refinamiento parabólico.
 * Rápido (< 35 ms en pistas largas), 100% determinista y sin dependencias externas.
 */
export function detectAudioBpm(buffer: AudioBufferLike): BpmDetectionResult {
  const sr = buffer.sampleRate || 44100;
  const totalSamples = buffer.length;

  if (totalSamples < sr * 1.2) {
    return {
      bpm: 120,
      confidence: 0,
      firstBeatOffsetSeconds: 0,
      halfBpm: 60,
      doubleBpm: 240
    };
  }

  const numChannels = Math.max(1, buffer.numberOfChannels);
  const ch0 = buffer.getChannelData(0);
  const ch1 = numChannels > 1 ? buffer.getChannelData(1) : null;

  // Para canciones largas (> 65s), elegir la ventana de 45s con mayor energía para evitar intros ambientales
  const maxAnalysisSamples = Math.min(totalSamples, Math.floor(sr * 50));
  let startSample = 0;

  if (totalSamples > Math.floor(sr * 65)) {
    const windowLen = Math.floor(sr * 45);
    const stepSamples = Math.floor(sr * 5);
    let bestEnergy = -1;
    for (let s = 0; s + windowLen <= totalSamples; s += stepSamples) {
      let energy = 0;
      const stride = Math.max(1, Math.floor(sr / 200)); // muestreo grueso rápido
      for (let i = s; i < s + windowLen; i += stride) {
        const v = ch1 ? 0.5 * (ch0[i] + ch1[i]) : ch0[i];
        energy += v * v;
      }
      if (energy > bestEnergy) {
        bestEnergy = energy;
        startSample = s;
      }
    }
  }

  const analysisLen = Math.min(maxAnalysisSamples, totalSamples - startSample);

  // Hop de ~10ms -> frecuencia de envolvente ~100 Hz
  const hopSize = Math.max(64, Math.round(sr / 100));
  const envSr = sr / hopSize;
  const numFrames = Math.floor(analysisLen / hopSize);

  if (numFrames < 64) {
    return {
      bpm: 120,
      confidence: 0,
      firstBeatOffsetSeconds: 0,
      halfBpm: 60,
      doubleBpm: 240
    };
  }

  // Filtro paso bajo de 1 polo a ~180 Hz para separar bombo/bajo de caja/transientes agudos
  const lpAlpha = 1 - Math.exp((-2 * Math.PI * 180) / sr);
  let lpState = 0;

  const lowEnergy = new Float32Array(numFrames);
  const highEnergy = new Float32Array(numFrames);

  for (let f = 0; f < numFrames; f++) {
    const base = startSample + f * hopSize;
    let sumLowSq = 0;
    let sumHighSq = 0;

    for (let i = 0; i < hopSize; i++) {
      const idx = base + i;
      const mono = ch1 ? 0.5 * (ch0[idx] + ch1[idx]) : ch0[idx];
      lpState += lpAlpha * (mono - lpState);
      const hi = mono - lpState;
      sumLowSq += lpState * lpState;
      sumHighSq += hi * hi;
    }

    const rmsLow = Math.sqrt(sumLowSq / hopSize);
    const rmsHigh = Math.sqrt(sumHighSq / hopSize);
    // Compresión logarítmica para igualar ataques suaves y fuertes
    lowEnergy[f] = Math.log1p(12 * rmsLow);
    highEnergy[f] = Math.log1p(12 * rmsHigh);
  }

  // Curva de novedad de onset (derivada positiva en 2 bandas)
  const rawFlux = new Float32Array(numFrames);
  for (let f = 1; f < numFrames; f++) {
    const dLow = Math.max(0, lowEnergy[f] - lowEnergy[f - 1]);
    const dHigh = Math.max(0, highEnergy[f] - highEnergy[f - 1]);
    rawFlux[f] = 0.62 * dLow + 0.38 * dHigh;
  }

  // Resta de media móvil local (~0.28 s) para destacar ataques percusivos nítidos
  const winHalf = Math.max(4, Math.round(envSr * 0.14));
  const onset = new Float32Array(numFrames);
  let onsetEnergySum = 0;

  for (let f = 0; f < numFrames; f++) {
    const lo = Math.max(0, f - winHalf);
    const hi = Math.min(numFrames - 1, f + winHalf);
    let localSum = 0;
    for (let j = lo; j <= hi; j++) {
      localSum += rawFlux[j];
    }
    const localMean = localSum / (hi - lo + 1);
    const val = Math.max(0, rawFlux[f] - localMean * 1.05);
    onset[f] = val;
    onsetEnergySum += val * val;
  }

  if (onsetEnergySum < 1e-8) {
    return {
      bpm: 120,
      confidence: 0,
      firstBeatOffsetSeconds: 0,
      halfBpm: 60,
      doubleBpm: 240
    };
  }

  // Autocorrelación normalizada en lags que cubren ~28 BPM .. 260 BPM (para tener armónicos 0.5x, 2x, 4x)
  const minLag = Math.max(4, Math.floor((envSr * 60) / 260));
  const maxLag = Math.min(numFrames - 8, Math.ceil((envSr * 60) / 28));
  const ac = new Float32Array(maxLag + 2);

  for (let lag = minLag; lag <= maxLag; lag++) {
    const count = numFrames - lag;
    let sum = 0;
    for (let t = 0; t < count; t++) {
      sum += onset[t] * onset[t + lag];
    }
    ac[lag] = count > 0 ? sum / count : 0;
  }

  const sampleAc = (lagFloat: number): number => {
    if (lagFloat < minLag || lagFloat >= maxLag) return 0;
    const i0 = Math.floor(lagFloat);
    const frac = lagFloat - i0;
    return ac[i0] * (1 - frac) + ac[i0 + 1] * frac;
  };

  // Búsqueda sobre rejilla de 0.5 BPM entre 60 y 196 BPM con peine armónico y prior perceptual suave
  const minBpm = 60;
  const maxBpm = 196;
  const stepBpm = 0.5;
  const numCandidates = Math.floor((maxBpm - minBpm) / stepBpm) + 1;
  const scores = new Float32Array(numCandidates);

  let bestIdx = 0;
  let bestScore = -1;
  const scoreValues: number[] = [];

  for (let i = 0; i < numCandidates; i++) {
    const candidateBpm = minBpm + i * stepBpm;
    const lag = (envSr * 60) / candidateBpm;

    const r1 = sampleAc(lag);
    const r2 = sampleAc(lag * 2);
    const r4 = sampleAc(lag * 4);
    const rHalf = sampleAc(lag * 0.5);

    // Combinación armónica: favorece el pulso fundamental real y su múltiplos de compás (2x, 4x)
    const harmonicSum = r1 + 0.52 * r2 + 0.24 * r4 + 0.16 * rHalf;

    // Prior log-normal perceptual centrado en ~118 BPM (suave para no sesgar 75 ni 174 BPM reales)
    const logDist = Math.log2(candidateBpm / 118);
    const prior = 0.72 + 0.28 * Math.exp(-0.5 * (logDist / 0.65) * (logDist / 0.65));

    const score = harmonicSum * prior;
    scores[i] = score;
    scoreValues.push(score);

    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  // Refinamiento parabólico de 3 puntos alrededor del pico ganador
  let refinedBpm = minBpm + bestIdx * stepBpm;
  if (bestIdx > 0 && bestIdx < numCandidates - 1) {
    const y0 = scores[bestIdx - 1];
    const y1 = scores[bestIdx];
    const y2 = scores[bestIdx + 1];
    const denom = 2 * (y0 - 2 * y1 + y2);
    if (Math.abs(denom) > 1e-12) {
      const offset = clamp((y0 - y2) / denom, -0.5, 0.5);
      refinedBpm += offset * stepBpm;
    }
  }

  // Redondeo musical limpio: si está a ±0.22 BPM de un entero, ajustar al entero; sino a 0.1 BPM
  const nearestInt = Math.round(refinedBpm);
  const finalBpm =
    Math.abs(refinedBpm - nearestInt) <= 0.22
      ? nearestInt
      : Math.round(refinedBpm * 10) / 10;

  // Calcular confianza comparando el pico con la mediana del espectro de tempo
  scoreValues.sort((a, b) => a - b);
  const medianScore = scoreValues[Math.floor(scoreValues.length * 0.5)] || 1e-9;
  const snr = bestScore / Math.max(medianScore, 1e-9);
  const confidence = clamp((snr - 1.2) / 5.5, 0, 1);

  // Fase del primer beat fuerte (offset dentro de un período de beat)
  const beatFrames = (envSr * 60) / Math.max(MIN_CLIP_BPM, finalBpm);
  const phaseSteps = Math.max(12, Math.min(64, Math.round(beatFrames)));
  let bestPhase = 0;
  let bestPhaseScore = -1;

  for (let p = 0; p < phaseSteps; p++) {
    const phaseOffset = (p / phaseSteps) * beatFrames;
    let phaseSum = 0;
    let hits = 0;
    for (let pos = phaseOffset; pos < numFrames - 1; pos += beatFrames) {
      const idx = Math.round(pos);
      if (idx >= 0 && idx < numFrames) {
        phaseSum += onset[idx];
        hits++;
      }
    }
    const avg = hits > 0 ? phaseSum / hits : 0;
    if (avg > bestPhaseScore) {
      bestPhaseScore = avg;
      bestPhase = phaseOffset;
    }
  }

  const firstBeatOffsetSeconds = Math.max(0, (startSample + bestPhase * hopSize) / sr) % (60 / finalBpm);

  return {
    bpm: clamp(finalBpm, MIN_CLIP_BPM, MAX_CLIP_BPM),
    confidence: Math.round(confidence * 100) / 100,
    firstBeatOffsetSeconds: Math.round(firstBeatOffsetSeconds * 1000) / 1000,
    halfBpm: Math.round((finalBpm / 2) * 10) / 10,
    doubleBpm: Math.round(finalBpm * 2 * 10) / 10
  };
}

/**
 * Mide el nivel de pico y RMS dentro del rango visible de un clip, y calcula la ganancia
 * ideal para normalizar el pico a targetPeakDb (-1.0 dBFS por defecto).
 */
export function getClipPeakMetrics(
  buffer: AudioBufferLike,
  sourceOffsetSeconds = 0,
  durationSeconds?: number,
  targetPeakDb = -1.0
): ClipPeakMetrics {
  const sr = buffer.sampleRate || 44100;
  const startIdx = clamp(Math.floor(sourceOffsetSeconds * sr), 0, Math.max(0, buffer.length - 1));
  const durSec = durationSeconds ?? buffer.duration - sourceOffsetSeconds;
  const endIdx = clamp(Math.ceil((sourceOffsetSeconds + durSec) * sr), startIdx + 1, buffer.length);

  let peak = 0;
  let sumSq = 0;
  let totalCount = 0;

  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = startIdx; i < endIdx; i++) {
      const v = data[i];
      const av = Math.abs(v);
      if (av > peak) peak = av;
      sumSq += v * v;
    }
    totalCount += endIdx - startIdx;
  }

  const rms = totalCount > 0 ? Math.sqrt(sumSq / totalCount) : 0;
  const targetLinear = dbToGainSafe(targetPeakDb);
  const recommendedGain =
    peak > 1e-5 ? clamp(targetLinear / peak, 0.05, 4.0) : 1.0;

  return {
    peakLinear: peak,
    peakDb: gainToDbSafe(peak),
    rmsLinear: rms,
    rmsDb: gainToDbSafe(rms),
    recommendedNormalizeGain: Math.round(recommendedGain * 1000) / 1000
  };
}

/**
 * Encuentra cuántos segundos de silencio inicial preceden al primer transiente significativo.
 * Útil para alinear tomas o loops con el compás 1 con un solo clic.
 */
export function findLeadingSilenceSeconds(
  buffer: AudioBufferLike,
  sourceOffsetSeconds = 0,
  durationSeconds?: number,
  thresholdDb = -42
): number {
  const sr = buffer.sampleRate || 44100;
  const threshold = dbToGainSafe(thresholdDb);
  const startIdx = clamp(Math.floor(sourceOffsetSeconds * sr), 0, Math.max(0, buffer.length - 1));
  const durSec = durationSeconds ?? buffer.duration - sourceOffsetSeconds;
  const endIdx = clamp(Math.ceil((sourceOffsetSeconds + durSec) * sr), startIdx + 1, buffer.length);
  const numCh = Math.max(1, buffer.numberOfChannels);
  const channels: Float32Array[] = [];
  for (let c = 0; c < numCh; c++) channels.push(buffer.getChannelData(c));

  // Dejar un margen de seguridad de 3 ms antes del transiente para no cortar el ataque
  const lookbackSamples = Math.floor(sr * 0.003);

  for (let i = startIdx; i < endIdx; i++) {
    for (let c = 0; c < numCh; c++) {
      if (Math.abs(channels[c][i]) >= threshold) {
        const trimSamples = Math.max(0, i - startIdx - lookbackSamples);
        return trimSamples / sr;
      }
    }
  }

  return 0;
}

/**
 * Crea un AudioBuffer vacío compatible con el entorno (Browser AudioBuffer o fábrica inyectable para pruebas).
 */
function createOutputBuffer(
  numberOfChannels: number,
  length: number,
  sampleRate: number,
  factory?: BufferFactory
): AudioBufferLike {
  if (factory) {
    return factory(numberOfChannels, length, sampleRate);
  }
  if (typeof AudioBuffer !== 'undefined') {
    return new AudioBuffer({
      numberOfChannels,
      length: Math.max(1, length),
      sampleRate
    });
  }
  // Fallback puro para entornos Node sin AudioBuffer global
  const channels: Float32Array[] = [];
  for (let c = 0; c < numberOfChannels; c++) {
    channels.push(new Float32Array(Math.max(1, length)));
  }
  return {
    sampleRate,
    length: Math.max(1, length),
    duration: Math.max(1, length) / sampleRate,
    numberOfChannels,
    getChannelData: (ch: number) => channels[ch]
  };
}

/**
 * Genera una copia invertida (Reverse) de un AudioBuffer.
 */
export function createReversedAudioBuffer(
  source: AudioBufferLike,
  factory?: BufferFactory
): AudioBufferLike {
  const numCh = source.numberOfChannels;
  const len = source.length;
  const out = createOutputBuffer(numCh, len, source.sampleRate, factory);

  for (let c = 0; c < numCh; c++) {
    const src = source.getChannelData(c);
    const dst = out.getChannelData(c);
    for (let i = 0; i < len; i++) {
      dst[i] = src[len - 1 - i];
    }
  }
  return out;
}

/**
 * Estiramiento temporal WSOLA (Waveform Similarity Overlap-Add) con ventana Hanning al 50%
 * que cambia la velocidad por `speedRatio` (>1 más rápido/corto, <1 más lento/largo)
 * preservando la altura tonal (pitch).
 */
function wsolaTimeStretch(
  source: AudioBufferLike,
  speedRatio: number,
  factory?: BufferFactory
): AudioBufferLike {
  const sr = source.sampleRate;
  const numCh = source.numberOfChannels;
  const srcLen = source.length;
  const safeRatio = clamp(speedRatio, 0.2, 5.0);

  if (Math.abs(safeRatio - 1.0) < 0.002 || srcLen < 256) {
    const copy = createOutputBuffer(numCh, srcLen, sr, factory);
    for (let c = 0; c < numCh; c++) {
      copy.getChannelData(c).set(source.getChannelData(c));
    }
    return copy;
  }

  const outLen = Math.max(1, Math.round(srcLen / safeRatio));
  const out = createOutputBuffer(numCh, outLen, sr, factory);

  // Ventana de ~40 ms con solapamiento del 50% (Hanning suma exactamente 1.0 en OLA al 50%)
  const halfWin = Math.max(128, Math.min(2048, Math.round(sr * 0.02)));
  const winLen = halfWin * 2;
  const searchRadius = Math.max(32, Math.min(halfWin >> 1, Math.round(sr * 0.008)));
  const searchStep = 4; // Submuestreo de correlación 4x para velocidad máxima

  // Precalcular ventana Hanning periódica: w[i] + w[i + halfWin] === 1.0
  const hanning = new Float32Array(winLen);
  for (let i = 0; i < winLen; i++) {
    hanning[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / winLen));
  }

  const srcCh: Float32Array[] = [];
  const dstCh: Float32Array[] = [];
  for (let c = 0; c < numCh; c++) {
    srcCh.push(source.getChannelData(c));
    dstCh.push(out.getChannelData(c));
  }
  const refSrc = srcCh[0];

  // Primer bloque sin búsqueda
  const firstCopy = Math.min(winLen, srcLen, outLen);
  for (let c = 0; c < numCh; c++) {
    const s = srcCh[c];
    const d = dstCh[c];
    for (let i = 0; i < firstCopy; i++) {
      // Mitad izquierda plana al principio para no introducir fade-in artificial
      const w = i < halfWin ? 1.0 : hanning[i];
      d[i] = s[i] * w;
    }
  }

  let prevNaturalPos = halfWin; // Posición natural en la fuente después de la mitad solapada anterior

  for (let outPos = halfWin; outPos < outLen; outPos += halfWin) {
    const nominalSrcPos = Math.round(outPos * safeRatio);
    const minSearch = Math.max(0, nominalSrcPos - searchRadius);
    const maxSearch = Math.min(Math.max(0, srcLen - winLen), nominalSrcPos + searchRadius);

    let bestSrcPos = clamp(nominalSrcPos, 0, Math.max(0, srcLen - 1));

    // Buscar el desplazamiento con máxima similitud de forma de onda respecto a la continuación natural
    if (maxSearch > minSearch && prevNaturalPos + halfWin <= srcLen) {
      let bestCorr = -Infinity;
      for (let cand = minSearch; cand <= maxSearch; cand += searchStep) {
        let corr = 0;
        let normA = 0;
        let normB = 0;
        for (let k = 0; k < halfWin; k += searchStep) {
          const a = refSrc[prevNaturalPos + k];
          const b = refSrc[cand + k];
          corr += a * b;
          normA += a * a;
          normB += b * b;
        }
        const denom = Math.sqrt(normA * normB) + 1e-8;
        const ncc = corr / denom;
        if (ncc > bestCorr) {
          bestCorr = ncc;
          bestSrcPos = cand;
        }
      }
    }

    const availOut = Math.min(winLen, outLen - outPos);
    const availSrc = Math.max(0, srcLen - bestSrcPos);
    const copyLen = Math.min(availOut, availSrc);

    for (let c = 0; c < numCh; c++) {
      const s = srcCh[c];
      const d = dstCh[c];
      for (let i = 0; i < copyLen; i++) {
        d[outPos + i] += s[bestSrcPos + i] * hanning[i];
      }
    }

    prevNaturalPos = bestSrcPos + halfWin;
  }

  return out;
}

/**
 * Remuestrea un buffer con interpolación cúbica de Hermite de 4 puntos para transposición tonal limpia.
 */
function resampleHermite(
  source: AudioBufferLike,
  rate: number,
  factory?: BufferFactory
): AudioBufferLike {
  const safeRate = clamp(rate, 0.25, 4.0);
  const srcLen = source.length;
  const outLen = Math.max(1, Math.round(srcLen / safeRate));
  const out = createOutputBuffer(source.numberOfChannels, outLen, source.sampleRate, factory);

  for (let c = 0; c < source.numberOfChannels; c++) {
    const s = source.getChannelData(c);
    const d = out.getChannelData(c);
    const lastIdx = srcLen - 1;

    for (let i = 0; i < outLen; i++) {
      const pos = i * safeRate;
      const idx = Math.floor(pos);
      const t = pos - idx;

      const y0 = s[idx > 0 ? idx - 1 : 0];
      const y1 = s[Math.min(lastIdx, idx)];
      const y2 = s[Math.min(lastIdx, idx + 1)];
      const y3 = s[Math.min(lastIdx, idx + 2)];

      const c0 = y1;
      const c1 = 0.5 * (y2 - y0);
      const c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
      const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);

      d[i] = ((c3 * t + c2) * t + c1) * t + c0;
    }
  }

  return out;
}

/**
 * Combina Time-Stretch (tempoRatio) y Pitch-Shift (pitchSemitones) preservando la duración exacta
 * `source.duration / tempoRatio` en la línea de tiempo.
 */
export function createTimePitchAudioBuffer(
  source: AudioBufferLike,
  tempoRatio: number,
  pitchSemitones: number,
  factory?: BufferFactory
): AudioBufferLike {
  const safeTempo = clamp(tempoRatio, MIN_CLIP_RATE, MAX_CLIP_RATE);
  const safePitch = clamp(pitchSemitones, MIN_CLIP_PITCH_ST, MAX_CLIP_PITCH_ST);
  const pitchFactor = Math.pow(2, safePitch / 12);

  // Paso 1: WSOLA para compensar tempo / pitch -> duración intermedia = srcLen * pitchFactor / safeTempo
  const wsolaSpeed = safeTempo / pitchFactor;
  const stretched =
    Math.abs(wsolaSpeed - 1.0) > 0.002 ? wsolaTimeStretch(source, wsolaSpeed, factory) : source;

  // Paso 2: Si hay pitch shift, remuestrear a `pitchFactor` -> afinación desplazada y duración exacta `srcLen / safeTempo`
  if (Math.abs(pitchFactor - 1.0) > 0.001) {
    return resampleHermite(stretched, pitchFactor, factory);
  }

  if (stretched === source) {
    const copy = createOutputBuffer(source.numberOfChannels, source.length, source.sampleRate, factory);
    for (let c = 0; c < source.numberOfChannels; c++) {
      copy.getChannelData(c).set(source.getChannelData(c));
    }
    return copy;
  }

  return stretched;
}

// Caché LRU de buffers procesados (Reverse / WSOLA Stretch / Pitch) para reproducción instantánea sin re-procesar
const PROCESSED_CACHE_LIMIT = 24;
const processedBufferCache = new Map<string, AudioBuffer>();

function getCachedProcessedBuffer(key: string): AudioBuffer | undefined {
  const hit = processedBufferCache.get(key);
  if (hit) {
    // Promover en LRU
    processedBufferCache.delete(key);
    processedBufferCache.set(key, hit);
  }
  return hit;
}

function setCachedProcessedBuffer(key: string, buffer: AudioBuffer): void {
  if (processedBufferCache.size >= PROCESSED_CACHE_LIMIT) {
    const oldest = processedBufferCache.keys().next().value;
    if (oldest !== undefined) {
      processedBufferCache.delete(oldest);
    }
  }
  processedBufferCache.set(key, buffer);
}

export function clearClipDspCache(bufferId?: string): void {
  if (!bufferId) {
    processedBufferCache.clear();
    return;
  }
  for (const key of Array.from(processedBufferCache.keys())) {
    if (key.startsWith(`${bufferId}|`)) {
      processedBufferCache.delete(key);
    }
  }
}

/**
 * Resuelve el buffer y los parámetros exactos de reproducción de un AudioClip.
 * Usado por igual en AudioTrackEngine (tiempo real) y offlineRenderer (exportación WAV/MP3/M4A)
 * garantizando paridad acústica 1:1.
 */
export function resolveClipPlaybackBuffer(
  clip: AudioClip,
  rawBuffer: AudioBuffer,
  projectBpm: number
): ResolvedClipPlayback {
  const effectiveRate = getEffectiveClipPlaybackRate(clip, projectBpm);
  const timelineDurationSeconds = Math.max(0.005, (clip.durationSeconds || 0) / effectiveRate);
  const pitchSt = clamp(clip.pitchSemitones ?? 0, MIN_CLIP_PITCH_ST, MAX_CLIP_PITCH_ST);
  const isReversed = Boolean(clip.reversed);
  const needsPitchPreserve =
    Math.abs(pitchSt) >= 0.05 ||
    (Boolean(clip.preservePitch) && Math.abs(effectiveRate - 1.0) > 0.004);

  // Offset base dentro del audio fuente (espejado si está invertido)
  const rawOffset = clamp(clip.sourceOffsetSeconds || 0, 0, Math.max(0, rawBuffer.duration));
  const rawDur = clamp(clip.durationSeconds || 0, 0, Math.max(0, rawBuffer.duration - rawOffset));
  const baseOffset = isReversed
    ? Math.max(0, rawBuffer.duration - (rawOffset + rawDur))
    : rawOffset;

  // Caso 1: Modo cinta / directo (sin WSOLA, cero latencia, usa playbackRate nativo)
  if (!needsPitchPreserve) {
    if (!isReversed) {
      return {
        buffer: rawBuffer,
        bufferOffsetSeconds: baseOffset,
        timelineDurationSeconds,
        sourcePlaybackRate: effectiveRate,
        effectiveRate,
        usedProcessedBuffer: false
      };
    }

    const revKey = `${clip.bufferId}|rev`;
    let revBuf = getCachedProcessedBuffer(revKey);
    if (!revBuf) {
      revBuf = createReversedAudioBuffer(rawBuffer) as AudioBuffer;
      setCachedProcessedBuffer(revKey, revBuf);
    }

    return {
      buffer: revBuf,
      bufferOffsetSeconds: baseOffset,
      timelineDurationSeconds,
      sourcePlaybackRate: effectiveRate,
      effectiveRate,
      usedProcessedBuffer: true
    };
  }

  // Caso 2: Modo WSOLA Time-Stretch / Pitch-Shift (el buffer procesado ya está a velocidad 1.0)
  const cacheKey = `${clip.bufferId}|${isReversed ? 'r' : 'f'}|${effectiveRate.toFixed(4)}|${pitchSt.toFixed(2)}`;
  let processed = getCachedProcessedBuffer(cacheKey);

  if (!processed) {
    let sourceForWsola: AudioBuffer = rawBuffer;
    if (isReversed) {
      const revKey = `${clip.bufferId}|rev`;
      let revBuf = getCachedProcessedBuffer(revKey);
      if (!revBuf) {
        revBuf = createReversedAudioBuffer(rawBuffer) as AudioBuffer;
        setCachedProcessedBuffer(revKey, revBuf);
      }
      sourceForWsola = revBuf;
    }

    processed = createTimePitchAudioBuffer(sourceForWsola, effectiveRate, pitchSt) as AudioBuffer;
    setCachedProcessedBuffer(cacheKey, processed);
  }

  const procOffset = clamp(baseOffset / effectiveRate, 0, Math.max(0, processed.duration - 0.005));

  return {
    buffer: processed,
    bufferOffsetSeconds: procOffset,
    timelineDurationSeconds,
    sourcePlaybackRate: 1.0,
    effectiveRate,
    usedProcessedBuffer: true
  };
}
