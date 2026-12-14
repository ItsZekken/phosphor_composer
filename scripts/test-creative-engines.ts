/**
 * scripts/test-creative-engines.ts
 * Suite de pruebas para el Motor Armónico Bidireccional y el Pulse Engine de Batería.
 */

import {
  detectTimelineGaps,
  computeMagneticField,
  solveChordBridges,
  solveChordOrbit,
  computeChordTension
} from '../src/core/assistant/harmonyEngine';
import {
  DRUM_GENRE_CATALOG,
  generatePulsePattern,
  generatePulseArrangement
} from '../src/core/assistant/pulseEngine';
import { DEFAULT_DRUM_CHANNELS } from '../src/store/slices/drumSlice';
import type { ChordBlock, PianoRollTrack } from '../src/utils/typeDefinitions';

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`❌ FAIL: ${msg}`);
    process.exit(1);
  } else {
    console.log(`✅ PASS: ${msg}`);
  }
}

console.log('=== 1. TESTING BIDIRECTIONAL HARMONY ENGINE ===');

// 1A. Detección de huecos
const blocksWithGap: ChordBlock[] = [
  { id: 'b1', chord: 'C', startBeat: 0, durationBeats: 4 },
  { id: 'b2', chord: 'Am', startBeat: 8, durationBeats: 4 }
];
const gaps = detectTimelineGaps(blocksWithGap, 4);
assert(gaps.length === 2, `Detected 1 interior bridge gap + 1 tail slot (got ${gaps.length})`);
assert(gaps[0].kind === 'bridge' && gaps[0].startBeat === 4 && gaps[0].durationBeats === 4, 'Interior gap spans beats 4..8');
assert(gaps[0].leftChord === 'C' && gaps[0].rightChord === 'Am', 'Interior gap endpoints are C -> Am');
assert(gaps[1].kind === 'tail' && gaps[1].startBeat === 12, 'Tail slot starts at beat 12');

// 1B. Puentes bidireccionales en 1, 2 y 4 pasos
for (const steps of [1, 2, 4] as const) {
  const bridges = solveChordBridges({
    leftChord: 'C',
    rightChord: 'Am',
    startBeat: 4,
    durationBeats: 4,
    steps,
    key: 'C',
    scale: 'major',
    temperature: 0.45
  });
  assert(bridges.length === 4, `Solved 4 diverse ${steps}-step bridges for C -> [?] -> Am`);
  const uniqueSigs = new Set(bridges.map((b) => b.chords.map((c) => c.chord).join('|')));
  assert(uniqueSigs.size === 4, `All 4 ${steps}-step bridges are unique (${Array.from(uniqueSigs).join(' / ')})`);
  for (const b of bridges) {
    const sumDur = b.chords.reduce((acc, s) => acc + s.durationBeats, 0);
    assert(Math.abs(sumDur - 4) < 0.01, `Bridge duration sum matches exact gap width 4 (got ${sumDur})`);
    assert(b.tensionCurve.length === steps + 2, `Tension SVG curve has ${steps + 2} anchor points`);
  }
}

// 1C. Modulación entre tonalidades distintas (C -> D# / Eb)
const modBridges = solveChordBridges({
  leftChord: 'C',
  rightChord: 'D#',
  startBeat: 4,
  durationBeats: 4,
  steps: 2,
  key: 'C',
  scale: 'major',
  temperature: 0.6
});
assert(modBridges.length === 4, 'Solved 4 modulation bridges for C -> [?] -> D#(Eb)');
const hasApproachToEb = modBridges.some((b) =>
  b.chords.some((c) => c.chord.startsWith('A#') || c.chord.startsWith('F') || c.chord.startsWith('G#') || c.chord.startsWith('Ddim'))
);
assert(hasApproachToEb, `Modulation bridges include authentic approach chords toward Eb (${modBridges.map((b) => b.chords.map((c) => c.chord).join('→')).join(' | ')})`);

// 1D. Temperatura armónica (Frío vs Fosforescente)
const coldField = computeMagneticField({
  key: 'C',
  scale: 'major',
  chordBlocks: [{ id: 'b1', chord: 'C', startBeat: 0, durationBeats: 4 }],
  temperature: 0.05
});
const hotField = computeMagneticField({
  key: 'C',
  scale: 'major',
  chordBlocks: [{ id: 'b1', chord: 'C', startBeat: 0, durationBeats: 4 }],
  temperature: 0.92
});
const coldTop5 = coldField.slice(0, 5).map((s) => s.chord);
const hotTop12 = hotField.slice(0, 12).map((s) => s.chord);
const coldSpicyCount = coldField.slice(0, 8).filter((s) => s.category === 'spicy' || s.category === 'exotic').length;
const hotSpicyCount = hotField.slice(0, 8).filter((s) => s.category === 'spicy' || s.category === 'exotic').length;
assert(coldTop5.some((c) => ['F', 'G', 'Am', 'Dm'].includes(c)), `Cold temp favors clean diatonic triads (${coldTop5.join(', ')})`);
assert(hotSpicyCount >= coldSpicyCount, `High temperature elevates spicy/exotic color (${hotSpicyCount} vs ${coldSpicyCount}; hot top: ${hotTop12.slice(0, 6).join(', ')})`);

// 1E. Alineación con melodía multipista (ignorando pistas muteadas)
const tracks: PianoRollTrack[] = [
  {
    id: 't1',
    name: 'Lead',
    channelId: 'melody',
    color: '#a78bfa',
    notes: [
      { id: 'n1', note: 'F4', midi: 65, startBeat: 4, durationBeats: 2, velocity: 0.9 },
      { id: 'n2', note: 'A4', midi: 69, startBeat: 6, durationBeats: 2, velocity: 0.9 }
    ],
    viewport: { scrollLeft: 0, scrollTop: 0, zoomLevel: 1 }
  },
  {
    id: 't2',
    name: 'MutedNoise',
    channelId: 'muted_ch',
    color: '#666',
    notes: [
      { id: 'n3', note: 'F#4', midi: 66, startBeat: 4, durationBeats: 4, velocity: 1 }
    ],
    viewport: { scrollLeft: 0, scrollTop: 0, zoomLevel: 1 }
  }
];
const melodyField = computeMagneticField({
  key: 'C',
  scale: 'major',
  chordBlocks: blocksWithGap,
  activeGap: { startBeat: 4, durationBeats: 4, leftChord: 'C', rightChord: 'Am' },
  tracks,
  channels: {
    melody: { id: 'melody', name: 'Lead', volume: 80, pan: 0, muted: false, solo: false, instrument: 'synth' },
    muted_ch: { id: 'muted_ch', name: 'Muted', volume: 80, pan: 0, muted: true, solo: false, instrument: 'synth' }
  },
  temperature: 0.35
});
const topMelodyChords = melodyField.slice(0, 6).map((s) => s.chord);
assert(
  topMelodyChords.some((c) => c.startsWith('F') || c.startsWith('Dm')),
  `Melody notes F+A pull magnetic field toward F/Dm family (got ${topMelodyChords.join(', ')})`
);

// 1F. Órbita de 6 sustituciones
const orbit = solveChordOrbit({
  chord: 'G',
  leftChord: 'F',
  rightChord: 'C',
  startBeat: 8,
  durationBeats: 4,
  key: 'C',
  scale: 'major',
  temperature: 0.5
});
assert(orbit.length === 6, `Orbit returned 6 substitutions (${orbit.map((o) => o.chord).join(', ')})`);
assert(orbit.every((o) => o.chord !== 'G'), 'Orbit never duplicates source chord G');
assert(computeChordTension('G7', 'C', 'major') > computeChordTension('C', 'C', 'major'), 'Tension(G7) > Tension(C) in C major');

console.log('\n=== 2. TESTING DRUM PULSE ENGINE ===');

// 2A. Los 9 géneros x 5 longitudes de paso
for (const genreMeta of DRUM_GENRE_CATALOG) {
  for (const len of [8, 12, 16, 24, 32]) {
    const res = generatePulsePattern({
      channels: DEFAULT_DRUM_CHANNELS,
      patternLength: len,
      genre: genreMeta.id,
      syncopation: 0.45,
      density: 0.58,
      seed: 7
    });
    const kickSteps = res.channelSteps['kick_1'];
    const snareSteps = res.channelSteps['snare_1'];
    assert(kickSteps && kickSteps.length === len, `${genreMeta.id} (${len} steps): kick length valid`);
    assert(kickSteps.some((s) => s.isActive), `${genreMeta.id} (${len} steps): kick has active hits`);
    assert(snareSteps && snareSteps.some((s) => s.isActive), `${genreMeta.id} (${len} steps): snare has active hits`);

    // Verificar choke open/closed hi-hat
    const closed = res.channelSteps['hihat_closed'];
    const open = res.channelSteps['hihat_open'];
    if (closed && open) {
      const collision = closed.some((c, i) => c.isActive && open[i]?.isActive);
      assert(!collision, `${genreMeta.id} (${len} steps): zero closed/open hi-hat choke collisions`);
    }
  }
}

// 2B. Candados (lockedChannelIds) y Re-roll por canal único (onlyChannelId)
const lockedRes = generatePulsePattern({
  channels: DEFAULT_DRUM_CHANNELS,
  patternLength: 16,
  genre: 'house',
  syncopation: 0.4,
  density: 0.6,
  seed: 3,
  lockedChannelIds: ['kick_1', 'snare_1']
});
assert(!('kick_1' in lockedRes.channelSteps) && !('snare_1' in lockedRes.channelSteps), 'Locked channels are strictly untouched');
assert('hihat_closed' in lockedRes.channelSteps, 'Unlocked channels are generated');

const singleChRes = generatePulsePattern({
  channels: DEFAULT_DRUM_CHANNELS,
  patternLength: 16,
  genre: 'trap',
  syncopation: 0.7,
  density: 0.75,
  seed: 12,
  onlyChannelId: 'hihat_closed'
});
assert(Object.keys(singleChRes.channelSteps).length === 1 && 'hihat_closed' in singleChRes.channelSteps, 'Single-channel reroll modifies ONLY target channel');

// 2C. Continuidad monotónica de densidad en Pad XY con la misma semilla
const lowDens = generatePulsePattern({
  channels: DEFAULT_DRUM_CHANNELS,
  patternLength: 16,
  genre: 'funk',
  syncopation: 0.5,
  density: 0.15,
  seed: 42
});
const highDens = generatePulsePattern({
  channels: DEFAULT_DRUM_CHANNELS,
  patternLength: 16,
  genre: 'funk',
  syncopation: 0.5,
  density: 0.85,
  seed: 42
});
const countHits = (map: Record<string, Array<{ isActive: boolean }>>) =>
  Object.values(map).reduce((sum, arr) => sum + arr.filter((s) => s.isActive).length, 0);
const lowHits = countHits(lowDens.channelSteps);
const highHits = countHits(highDens.channelSteps);
assert(highHits > lowHits, `XY Pad density increases active hits smoothly (${lowHits} -> ${highHits})`);

// 2D. Acoplamiento armónico a chordBlocks
const syncChords: ChordBlock[] = [
  { id: 'c1', chord: 'Am', startBeat: 0, durationBeats: 2.5 },
  { id: 'c2', chord: 'F', startBeat: 2.5, durationBeats: 1.5 } // paso 10 en 16 pasos!
];
const coupledRes = generatePulsePattern({
  channels: DEFAULT_DRUM_CHANNELS,
  patternLength: 16,
  genre: 'pop',
  syncopation: 0.35,
  density: 0.5,
  seed: 5,
  chordCoupling: true,
  chordBlocks: syncChords
});
assert(coupledRes.channelSteps['kick_1'][10]?.isActive, 'Chord coupling anchors kick onto syncopated chord change (step 10 / beat 2.5)');

// 2E. Arreglo 4x (A · A' · B · Fill)
const arr = generatePulseArrangement({
  channels: DEFAULT_DRUM_CHANNELS,
  patternLength: 16,
  startPatternIndex: 0,
  genre: 'lofi',
  syncopation: 0.45,
  density: 0.55,
  seed: 9,
  chordBlocks: [
    { id: 'c1', chord: 'Am', startBeat: 0, durationBeats: 4 },
    { id: 'c2', chord: 'F', startBeat: 4, durationBeats: 4 },
    { id: 'c3', chord: 'C', startBeat: 8, durationBeats: 4 },
    { id: 'c4', chord: 'G', startBeat: 12, durationBeats: 4 },
    { id: 'c5', chord: 'Am', startBeat: 16, durationBeats: 4 },
    { id: 'c6', chord: 'F', startBeat: 20, durationBeats: 4 },
    { id: 'c7', chord: 'C', startBeat: 24, durationBeats: 4 },
    { id: 'c8', chord: 'G', startBeat: 28, durationBeats: 4 }
  ]
});
assert(arr.patterns.length === 4, '4x Arrangement generates 4 cohesive patterns (A, A\', B, Fill)');
assert(arr.chainClips.length === 8, `4x Arrangement spans 8 measures matching chordBlocks (got ${arr.chainClips.length})`);
assert(arr.chainClips[3].patternIndex === 3 && arr.chainClips[7].patternIndex === 3, 'Fill lands cleanly on measure 4 and measure 8');

console.log('\n🎉 ALL HARMONY ENGINE & PULSE ENGINE TESTS PASSED 100%!\n');
