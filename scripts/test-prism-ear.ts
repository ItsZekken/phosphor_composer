/**
 * scripts/test-prism-ear.ts
 * Suite de pruebas automatizadas para Fase 2:
 * - Oído Prisma DSP (cromagrama HPCP, tonalidades sugeridas, Audio->Acordes, Audio->Notas, Audio->Drums)
 * - Armonizador Viterbi de Melodía y Tonalidad Ponderada en Piano Roll
 * - Generador de Sección B contrastante en Chord Palette
 */

import {
  prepareMonoForAnalysis,
  analyzeAudioChromaCore,
  extractNotesFromAudioCore,
  extractDrumsFromAudioCore
} from '../src/core/assistant/prismEarCore';
import {
  detectWeightedKeysFromNotes,
  harmonizeTimelineWindows,
  harmonizeMelodyNotes,
  generateSectionB
} from '../src/core/assistant/harmonyEngine';
import type { ChordBlock, MelodyNote } from '../src/utils/typeDefinitions';

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`❌ FAIL: ${msg}`);
    process.exit(1);
  } else {
    console.log(`✅ PASS: ${msg}`);
  }
}

const SR = 22050;
const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** Sintetiza un acorde/nota con 3 armónicos y envolvente suave */
function synthPolyphonicClip(
  events: Array<{ midis: number[]; startSec: number; durSec: number }>,
  totalSec: number
): Float32Array {
  const buf = new Float32Array(Math.floor(totalSec * SR));
  for (const ev of events) {
    const s0 = Math.max(0, Math.floor(ev.startSec * SR));
    const s1 = Math.min(buf.length, Math.floor((ev.startSec + ev.durSec) * SR));
    const len = Math.max(1, s1 - s0);
    for (let i = s0; i < s1; i++) {
      const t = (i - s0) / SR;
      const frac = (i - s0) / len;
      const env = Math.min(1, frac / 0.04) * Math.min(1, (1 - frac) / 0.08);
      let sample = 0;
      for (const m of ev.midis) {
        const f = midiToHz(m);
        sample += Math.sin(2 * Math.PI * f * t) * 0.65;
        sample += Math.sin(2 * Math.PI * f * 2 * t) * 0.25;
        sample += Math.sin(2 * Math.PI * f * 3 * t) * 0.10;
      }
      buf[i] += (sample / Math.max(1, ev.midis.length)) * env * 0.8;
    }
  }
  return buf;
}

/** Sintetiza un loop percusivo de 1 compás a 120 BPM (2.0s): Kick en 1 y 3, Snare en 2 y 4, Hats en corcheas */
function synthDrumLoop120Bpm(): Float32Array {
  const totalSec = 2.0; // 4 beats a 120 BPM
  const buf = new Float32Array(Math.floor(totalSec * SR));

  const addKick = (startSec: number) => {
    const s0 = Math.floor(startSec * SR);
    const len = Math.floor(0.14 * SR);
    for (let i = 0; i < len && s0 + i < buf.length; i++) {
      const t = i / SR;
      const freq = 130 * Math.exp(-t * 22) + 52;
      const env = Math.exp(-t * 24);
      buf[s0 + i] += Math.sin(2 * Math.PI * freq * t) * env * 0.95;
    }
  };

  let rng = 12345;
  const nextNoise = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng / 4294967296) * 2 - 1;
  };

  const addSnare = (startSec: number) => {
    const s0 = Math.floor(startSec * SR);
    const len = Math.floor(0.11 * SR);
    let lp = 0;
    for (let i = 0; i < len && s0 + i < buf.length; i++) {
      const t = i / SR;
      const env = Math.exp(-t * 32);
      const n = nextNoise();
      lp = lp * 0.72 + n * 0.28; // banda media
      buf[s0 + i] += (Math.sin(2 * Math.PI * 240 * t) * 0.4 + lp * 0.8) * env * 0.85;
    }
  };

  const addHat = (startSec: number) => {
    const s0 = Math.floor(startSec * SR);
    const len = Math.floor(0.045 * SR);
    let prev = 0;
    for (let i = 0; i < len && s0 + i < buf.length; i++) {
      const t = i / SR;
      const env = Math.exp(-t * 70);
      const n = nextNoise();
      const hp = n - prev; // diferencia de 1er orden -> energía aguda >5kHz
      prev = n;
      buf[s0 + i] += hp * env * 0.55;
    }
  };

  // 120 BPM => 1 beat = 0.5s
  addKick(0.0);
  addKick(1.0);
  addSnare(0.5);
  addSnare(1.5);
  for (let i = 0; i < 8; i++) {
    addHat(i * 0.25);
  }
  return buf;
}

console.log('=== 1. TESTING PRISM EAR AUDIO CHROMA -> KEY & CHORDS ===');

// Progresión Am -> F -> C -> G a 120 BPM (8 segundos = 4 compases)
const progAudio = synthPolyphonicClip([
  { midis: [45, 57, 60, 64], startSec: 0.0, durSec: 1.95 }, // Am
  { midis: [41, 53, 57, 60], startSec: 2.0, durSec: 1.95 }, // F
  { midis: [48, 60, 64, 67], startSec: 4.0, durSec: 1.95 }, // C
  { midis: [43, 55, 59, 62], startSec: 6.0, durSec: 1.95 }  // G
], 8.0);

const prepProg = prepareMonoForAnalysis(progAudio, SR);
const chromaAnalysis = analyzeAudioChromaCore({
  mono: prepProg.mono,
  sampleRate: prepProg.sampleRate,
  bpm: 120,
  beatsPerMeasure: 4,
  clipStartBeat: 0
});

assert(chromaAnalysis.keys.length === 3, `Prism Ear returned top 3 key suggestions (${chromaAnalysis.keys.map((k) => k.shortLabel).join(' / ')})`);
const topKeys = chromaAnalysis.keys.map((k) => `${k.key}:${k.scale}`);
assert(
  topKeys.includes('A:minor') || topKeys.includes('C:major'),
  `Detected A minor / C major family from Am-F-C-G audio (${topKeys.join(', ')})`
);
assert(chromaAnalysis.barWindows.length === 4, `Segmented audio cleanly into 4 bar windows (got ${chromaAnalysis.barWindows.length})`);

const audioHarm = harmonizeTimelineWindows({
  windows: chromaAnalysis.barWindows,
  key: 'A',
  scale: 'minor',
  temperature: 0.15
});
assert(audioHarm !== null && audioHarm.chords.length === 4, `Harmonized 4 bars from audio (${audioHarm?.chords.map((c) => c.chord).join(' → ')})`);
const matchedExact = ['Am', 'F', 'C', 'G'].filter((exp, i) => audioHarm!.chords[i].chord.startsWith(exp.replace('m', ''))).length;
assert(matchedExact >= 3, `Recovered at least 3/4 roots of Am-F-C-G directly from audio (${matchedExact}/4: ${audioHarm!.chords.map((c) => c.chord).join(' → ')})`);

console.log('\n=== 2. TESTING AUDIO -> NOTES EXTRACTION & SCALE SNAP ===');

// Melodía C4 (60) -> E4 (64) -> G4 (67) -> F#4 (66, fuera de escala)
const melodyAudio = synthPolyphonicClip([
  { midis: [60], startSec: 0.0, durSec: 0.45 },
  { midis: [64], startSec: 0.5, durSec: 0.45 },
  { midis: [67], startSec: 1.0, durSec: 0.45 },
  { midis: [66], startSec: 1.5, durSec: 0.45 }
], 2.0);
const prepMel = prepareMonoForAnalysis(melodyAudio, SR);

const rawNotes = extractNotesFromAudioCore({
  mono: prepMel.mono,
  sampleRate: prepMel.sampleRate,
  bpm: 120,
  clipStartBeat: 0,
  snapToScale: false
});
const rawMidis = rawNotes.map((n) => n.midi);
assert(rawMidis.includes(60) && rawMidis.includes(64) && rawMidis.includes(67), `Extracted C4(60), E4(64), G4(67) from audio (got [${rawMidis.join(', ')}])`);

const snappedNotes = extractNotesFromAudioCore({
  mono: prepMel.mono,
  sampleRate: prepMel.sampleRate,
  bpm: 120,
  clipStartBeat: 0,
  snapToScale: true,
  key: 'C',
  scale: 'major'
});
assert(!snappedNotes.some((n) => n.midi === 66), `Scale snap eliminated out-of-scale F#4(66) in C major (got [${snappedNotes.map((n) => n.midi).join(', ')}])`);

console.log('\n=== 3. TESTING AUDIO -> 3-BAND DRUMS EXTRACTION ===');

const drumAudio = synthDrumLoop120Bpm();
const prepDrums = prepareMonoForAnalysis(drumAudio, SR);
const drumsRes = extractDrumsFromAudioCore({
  mono: prepDrums.mono,
  sampleRate: prepDrums.sampleRate,
  bpm: 120,
  beatsPerMeasure: 4,
  patternLength: 16
});

assert(drumsRes.kickSteps[0].isActive && drumsRes.kickSteps[8].isActive, '3-band transient detector caught Kick on steps 0 & 8');
assert(drumsRes.snareSteps[4].isActive && drumsRes.snareSteps[12].isActive, '3-band transient detector caught Snare on steps 4 & 12');
assert(drumsRes.hatSteps.filter((s) => s.isActive).length >= 4, `3-band transient detector caught Hi-Hat groove (${drumsRes.hatSteps.filter((s) => s.isActive).length} steps)`);

console.log('\n=== 4. TESTING PIANO ROLL WEIGHTED KEYS & MELODY HARMONIZER ===');

const minorMelody: MelodyNote[] = [
  { id: 'm1', midi: 57, note: 'A3', startBeat: 0, durationBeats: 2, velocity: 0.9 },
  { id: 'm2', midi: 60, note: 'C4', startBeat: 2, durationBeats: 2, velocity: 0.85 },
  { id: 'm3', midi: 64, note: 'E4', startBeat: 4, durationBeats: 2, velocity: 0.9 },
  { id: 'm4', midi: 62, note: 'D4', startBeat: 6, durationBeats: 2, velocity: 0.8 },
  { id: 'm5', midi: 60, note: 'C4', startBeat: 8, durationBeats: 2, velocity: 0.85 },
  { id: 'm6', midi: 59, note: 'B3', startBeat: 10, durationBeats: 2, velocity: 0.8 },
  { id: 'm7', midi: 57, note: 'A3', startBeat: 12, durationBeats: 4, velocity: 0.95 }
];

const weightedKeys = detectWeightedKeysFromNotes(minorMelody, 3);
assert(weightedKeys.length === 3 && weightedKeys[0].key === 'A' && weightedKeys[0].scale === 'minor', `Weighted key detection picked A minor #1 (${weightedKeys.map((k) => k.shortLabel).join(' / ')})`);

const melHarm1 = harmonizeMelodyNotes({
  notes: minorMelody,
  beatsPerMeasure: 4,
  chordsPerMeasure: 1,
  key: 'A',
  scale: 'minor',
  temperature: 0.4,
  seed: 0
});
assert(melHarm1.option !== null && melHarm1.option.chords.length === 4, `Harmonized 4-bar melody into 4 chords (${melHarm1.option?.chords.map((c) => c.chord).join(' → ')})`);

const melHarm2 = harmonizeMelodyNotes({
  notes: minorMelody,
  beatsPerMeasure: 4,
  chordsPerMeasure: 2,
  key: 'A',
  scale: 'minor',
  temperature: 0.55,
  seed: 2
});
assert(melHarm2.option !== null && melHarm2.option.chords.length === 8, `Half-bar harmonization produced 8 chords (${melHarm2.option?.chords.map((c) => c.chord).join(' → ')})`);

console.log('\n=== 5. TESTING SECTION B CONTRAST GENERATOR ===');

const sectionA: ChordBlock[] = [
  { id: 'a1', chord: 'C', startBeat: 0, durationBeats: 4 },
  { id: 'a2', chord: 'G', startBeat: 4, durationBeats: 4 },
  { id: 'a3', chord: 'Am', startBeat: 8, durationBeats: 4 },
  { id: 'a4', chord: 'F', startBeat: 12, durationBeats: 4 }
];
const secBOptions = generateSectionB({
  chordBlocks: sectionA,
  startBeat: 16,
  beatsPerMeasure: 4,
  key: 'C',
  scale: 'major',
  temperature: 0.45,
  seed: 0
});
assert(secBOptions.length >= 3, `Generated ${secBOptions.length} contrasting 4-bar Section B progressions`);
assert(secBOptions.every((o) => o.chords.length === 4), 'Every Section B option spans 4 bars');
assert(secBOptions.every((o) => !o.chords[0].chord.startsWith('C')), `Every Section B contrasts opener against C (${secBOptions.map((o) => o.chords.map((c) => c.chord).join('→')).join(' | ')})`);

console.log('\n🎉 ALL PHASE 2 PRISM EAR, HARMONIZER & SECTION B TESTS PASSED 100%!\n');
