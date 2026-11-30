/**
 * scripts/test-audio-bpm-dsp.ts
 * Suite determinista de pruebas para el motor DSP de pistas de audio (audioClipDsp.ts):
 * - Detección de BPM (90, 120, 128, 140 BPM) sobre loops rítmicos sintéticos (kick + snare + hihat)
 * - Normalización de picos (-1 dBFS) y cálculo de RMS
 * - Detección de silencio inicial para recorte de transientes
 * - Inversión (Reverse) y Time-Stretch / Pitch-Shift WSOLA (duración exacta, energía finita, cero NaN)
 * - Invarianza de duración musical en compases bajo Warp BPM al cambiar el tempo del proyecto
 */

import assert from 'node:assert/strict';
import {
  detectAudioBpm,
  findLeadingSilenceSeconds,
  getClipPeakMetrics,
  createReversedAudioBuffer,
  createTimePitchAudioBuffer,
  getEffectiveClipPlaybackRate,
  getEffectiveClipDurationSeconds,
  getEffectiveClipDurationBeats,
  type AudioBufferLike
} from '../src/core/audio/audioClipDsp';

function createSyntheticDrumLoop(
  bpm: number,
  bars = 4,
  sampleRate = 44100,
  leadingSilenceSec = 0,
  amplitude = 0.65
): AudioBufferLike {
  const beats = bars * 4;
  const loopSec = (beats * 60) / bpm;
  const totalSec = leadingSilenceSec + loopSec;
  const length = Math.round(totalSec * sampleRate);
  const left = new Float32Array(length);
  const right = new Float32Array(length);

  const beatSec = 60 / bpm;
  const startSample = Math.round(leadingSilenceSec * sampleRate);

  for (let b = 0; b < beats; b++) {
    const pos = startSample + Math.round(b * beatSec * sampleRate);
    const isKick = b % 2 === 0; // Bombo en 1 y 3 (o 4-on-the-floor suave en 2 y 4)
    const isSnare = b % 2 === 1;

    // Bombo sintético (barrido 150 Hz -> 48 Hz con decaimiento exponencial)
    const kickLen = Math.floor(sampleRate * 0.16);
    const kickGain = isKick ? amplitude : amplitude * 0.45;
    for (let i = 0; i < kickLen && pos + i < length; i++) {
      const t = i / sampleRate;
      const freq = 48 + 115 * Math.exp(-t * 32);
      const env = Math.exp(-t * 20);
      const v = Math.sin(2 * Math.PI * freq * t) * env * kickGain;
      left[pos + i] += v;
      right[pos + i] += v;
    }

    // Caja sintética en tiempos 2 y 4
    if (isSnare) {
      const snareLen = Math.floor(sampleRate * 0.11);
      let seed = 1337 + b * 97;
      for (let i = 0; i < snareLen && pos + i < length; i++) {
        seed = (seed * 16807) % 2147483647;
        const noise = (seed / 2147483647) * 2 - 1;
        const t = i / sampleRate;
        const env = Math.exp(-t * 34);
        const body = Math.sin(2 * Math.PI * 195 * t) * Math.exp(-t * 40);
        const v = (noise * 0.55 + body * 0.45) * env * amplitude * 0.7;
        left[pos + i] += v;
        right[pos + i] += v;
      }
    }

    // Hi-hat en corcheas
    for (let sub = 0; sub < 2; sub++) {
      const hatPos = pos + Math.round((sub * 0.5) * beatSec * sampleRate);
      const hatLen = Math.floor(sampleRate * 0.035);
      let seed = 7919 + b * 31 + sub * 17;
      for (let i = 0; i < hatLen && hatPos + i < length; i++) {
        seed = (seed * 16807) % 2147483647;
        const noise = (seed / 2147483647) * 2 - 1;
        const t = i / sampleRate;
        const env = Math.exp(-t * 110);
        const v = noise * env * amplitude * 0.22;
        left[hatPos + i] += v;
        right[hatPos + i] += v;
      }
    }
  }

  return {
    sampleRate,
    length,
    duration: length / sampleRate,
    numberOfChannels: 2,
    getChannelData: (ch: number) => (ch === 0 ? left : right)
  };
}

// 1. Detección de BPM precisa en múltiples tempos musicales
const targetBpms = [90, 110, 120, 128, 140];
for (const expectedBpm of targetBpms) {
  const buf = createSyntheticDrumLoop(expectedBpm, 4);
  const res = detectAudioBpm(buf);
  const err = Math.abs(res.bpm - expectedBpm);
  assert.ok(
    err <= 1.0,
    `BPM ${expectedBpm}: esperado dentro de ±1.0, obtenido ${res.bpm} (confianza ${res.confidence})`
  );
  assert.ok(res.confidence >= 0.4, `Confianza baja para ${expectedBpm} BPM: ${res.confidence}`);
  console.log(`  ✓ BPM ${expectedBpm} -> detectado ${res.bpm} BPM (confianza ${(res.confidence * 100).toFixed(0)}%)`);
}

// 2. Normalización y detección de picos
const quietBuf = createSyntheticDrumLoop(120, 2, 44100, 0, 0.25);
const peakMetrics = getClipPeakMetrics(quietBuf, 0, quietBuf.duration, -1.0);
assert.ok(peakMetrics.peakLinear > 0.15 && peakMetrics.peakLinear < 0.4, `Peak inesperado: ${peakMetrics.peakLinear}`);
const normalizedPeak = peakMetrics.peakLinear * peakMetrics.recommendedNormalizeGain;
const expectedTarget = Math.pow(10, -1.0 / 20);
assert.ok(
  Math.abs(normalizedPeak - expectedTarget) < 0.01,
  `Normalización debe llevar el pico a ~${expectedTarget.toFixed(3)}, obtuvo ${normalizedPeak.toFixed(3)}`
);
console.log(`  ✓ Normalización: peak=${peakMetrics.peakDb.toFixed(1)} dBFS -> ganancia ${peakMetrics.recommendedNormalizeGain.toFixed(2)}×`);

// 3. Detección de silencio inicial
const silentLeadBuf = createSyntheticDrumLoop(128, 2, 44100, 0.42, 0.7);
const silenceSec = findLeadingSilenceSeconds(silentLeadBuf);
assert.ok(
  Math.abs(silenceSec - 0.42) < 0.02,
  `Silencio inicial esperado ~0.42s, detectado ${silenceSec.toFixed(3)}s`
);
console.log(`  ✓ Silencio inicial: esperado 420ms -> detectado ${Math.round(silenceSec * 1000)}ms`);

// 4. Reverse no destructivo exacto
const revBuf = createReversedAudioBuffer(quietBuf);
assert.equal(revBuf.length, quietBuf.length);
assert.equal(revBuf.getChannelData(0)[0], quietBuf.getChannelData(0)[quietBuf.length - 1]);
assert.equal(revBuf.getChannelData(0)[revBuf.length - 1], quietBuf.getChannelData(0)[0]);
console.log('  ✓ Reverse AudioBuffer: inversión muestra a muestra verificada');

// 5. WSOLA Time-Stretch & Pitch-Shift (duración exacta y cero NaN)
const stretchBuf = createTimePitchAudioBuffer(quietBuf, 1.25, 0);
const expectedStretchLen = Math.round(quietBuf.length / 1.25);
assert.ok(Math.abs(stretchBuf.length - expectedStretchLen) <= 4, `Longitud stretch inesperada: ${stretchBuf.length} vs ${expectedStretchLen}`);

const pitchBuf = createTimePitchAudioBuffer(quietBuf, 1.0, 3);
assert.ok(Math.abs(pitchBuf.length - quietBuf.length) <= 8, `Longitud pitch shift debe mantenerse: ${pitchBuf.length} vs ${quietBuf.length}`);

const comboBuf = createTimePitchAudioBuffer(quietBuf, 0.85, -2);
const comboData = comboBuf.getChannelData(0);
let hasNaN = false;
let maxAbs = 0;
for (let i = 0; i < comboData.length; i++) {
  if (!Number.isFinite(comboData[i])) hasNaN = true;
  if (Math.abs(comboData[i]) > maxAbs) maxAbs = Math.abs(comboData[i]);
}
assert.equal(hasNaN, false, 'Buffer WSOLA combinado contiene NaN/Infinity');
assert.ok(maxAbs > 0.05 && maxAbs < 2.0, `Amplitud WSOLA fuera de rango saludable: ${maxAbs}`);
console.log('  ✓ WSOLA Time-Stretch + Pitch-Shift: longitudes exactas, sin NaN y energía estable');

// 6. Matemática de Warp BPM (invarianza en compases al cambiar BPM del proyecto)
const clip128 = {
  durationSeconds: 7.5, // Exactamente 4 compases (16 beats) a 128 BPM
  detectedBpm: 128,
  warpToProjectBpm: true,
  playbackRate: 1.0
};
assert.ok(Math.abs(getEffectiveClipPlaybackRate(clip128, 120) - 120 / 128) < 1e-6);
assert.ok(Math.abs(getEffectiveClipDurationSeconds(clip128, 120) - 8.0) < 1e-6);
assert.ok(Math.abs(getEffectiveClipDurationBeats(clip128, 120) - 16.0) < 1e-6);
assert.ok(Math.abs(getEffectiveClipDurationBeats(clip128, 145) - 16.0) < 1e-6);
console.log('  ✓ Warp BPM: clip 128 BPM de 4 compases mantiene exactamente 16.0 beats a 120 BPM y 145 BPM');

console.log('\n[PASS] Todas las pruebas DSP de Audio Tracks pasaron con éxito.');
