/**
 * test-instrument-architecture.ts
 * Verificación automatizada de:
 * 1. Registro escalable de instrumentos y resolución retrocompatible.
 * 2. Normalización/clamping de PianoSamplerSettings y cálculo BPM de Delay.
 * 3. Detección perezosa de packs (0 descargas en proyectos solo-synth).
 * 4. Deserialización legacy v1/v2 y round-trip preservando memoria de ajustes por instrumento.
 */

import assert from 'node:assert/strict';
import {
  getAllInstrumentDefinitions,
  getChannelInstrumentBadgeLabel,
  getChannelPianoParams,
  getChannelSoundFontParams,
  getChannelSynthParams,
  getRequiredPackIdsForChannels,
  resolveChannelInstrumentId
} from '../src/core/audio/instruments/instrumentRegistry';
import {
  DEFAULT_PIANO_SETTINGS,
  normalizePianoSettings,
  pianoDelayDivisionToSeconds
} from '../src/core/audio/instruments/pianoPresets';
import { deserializeSession, serializeSession } from '../src/core/session/sessionSerializer';
import { soundfontRegistry } from '../src/core/audio/soundfont/soundfontRegistry';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('Ejecutando pruebas de arquitectura de instrumentos y persistencia legacy...\n');

check('Registro contiene Phosphor Grand, Phosphor-1 y Phosphor Sampler con metadatos completos', () => {
  const defs = getAllInstrumentDefinitions();
  assert.equal(defs.length, 3);
  assert.equal(defs[0].id, 'piano');
  assert.equal(defs[0].name, 'Phosphor Grand');
  assert.equal(defs[0].packId, 'piano-acoustic-v1');
  assert.equal(defs[1].id, 'synth');
  assert.equal(defs[1].name, 'Phosphor-1');
  assert.equal(defs[1].packId, null);
  assert.equal(defs[2].id, 'soundfont');
  assert.equal(defs[2].name, 'Phosphor Sampler');
  assert.equal(defs[2].tagline, 'SoundFont SF2 / SF3');
  assert.equal(defs[2].packId, null);
});

check('resolveChannelInstrumentId y getChannelInstrumentBadgeLabel soportan SoundFont y legacy', () => {
  assert.equal(resolveChannelInstrumentId({ instrument: 'piano' }), 'piano');
  assert.equal(resolveChannelInstrumentId({ instrument: 'synth' }), 'synth');
  assert.equal(resolveChannelInstrumentId({ instrument: 'soundfont' }), 'soundfont');
  assert.equal(resolveChannelInstrumentId({ instrument: 'piano', instrumentId: 'synth' }), 'synth');
  assert.equal(resolveChannelInstrumentId(undefined), 'synth');

  assert.equal(
    getChannelInstrumentBadgeLabel({
      instrument: 'soundfont',
      instrumentId: 'soundfont',
      soundfontConfig: { soundfontId: 'sf_1', bank: 0, program: 48, patchName: 'Strings' }
    }),
    'SF Strings'
  );
  assert.equal(
    getChannelInstrumentBadgeLabel({
      instrument: 'soundfont',
      instrumentId: 'soundfont'
    }),
    'SF Sampler'
  );
});

check('normalizePianoSettings aplica límites seguros y conserva presets válidos', () => {
  const clamped = normalizePianoSettings({
    envelope: { attack: -5, decay: 999, sustain: 2.5, release: 0 },
    tone: 50000,
    dynamics: -1,
    masterGain: 10,
    fx: { reverbMix: 2, reverbDecay: 0.01, delayMix: -0.5, delayTime: '4n', delayFeedback: 0.99 }
  });
  assert.equal(clamped.envelope.attack, 0.001);
  assert.equal(clamped.envelope.decay, 4.0);
  assert.equal(clamped.envelope.sustain, 1.0);
  assert.equal(clamped.envelope.release, 0.05);
  assert.equal(clamped.tone, 16000);
  assert.equal(clamped.dynamics, 0.2);
  assert.equal(clamped.masterGain, 1.75);
  assert.equal(clamped.fx.reverbMix, 0.85);
  assert.equal(clamped.fx.reverbDecay, 0.4);
  assert.equal(clamped.fx.delayMix, 0);
  assert.equal(clamped.fx.delayTime, '4n');
  assert.equal(clamped.fx.delayFeedback, 0.72);
});

check('pianoDelayDivisionToSeconds sincroniza subdivisiones al BPM exacto', () => {
  assert.ok(Math.abs(pianoDelayDivisionToSeconds('4n', 120) - 0.5) < 1e-6);
  assert.ok(Math.abs(pianoDelayDivisionToSeconds('8n', 120) - 0.25) < 1e-6);
  assert.ok(Math.abs(pianoDelayDivisionToSeconds('8n.', 120) - 0.375) < 1e-6);
  assert.ok(Math.abs(pianoDelayDivisionToSeconds('16n', 120) - 0.125) < 1e-6);
});

check('Lazy-loading: proyecto solo-synth requiere 0 packs; proyecto con piano requiere piano-acoustic-v1', () => {
  const synthOnly = {
    master: { id: 'master', type: 'master' as const, instrument: 'synth' as const },
    drums: { id: 'drums', type: 'drums' as const, instrument: 'sampler' as const },
    chords: { id: 'chords', type: 'chords' as const, instrument: 'synth' as const },
    melody: { id: 'melody', type: 'melody' as const, instrument: 'synth' as const }
  };
  assert.deepEqual(getRequiredPackIdsForChannels(synthOnly), []);

  const withPiano = {
    ...synthOnly,
    chords: { id: 'chords', type: 'chords' as const, instrument: 'piano' as const }
  };
  assert.deepEqual(getRequiredPackIdsForChannels(withPiano), ['piano-acoustic-v1']);
});

check('Migración de archivo legacy v1 sin instrumentId ni pianoSettings', () => {
  const legacyV1 = {
    bpm: 112,
    key: 'D',
    scale: 'minor',
    chordBlocks: [{ id: 'c1', chord: 'Dm', startBeat: 0, durationBeats: 4 }],
    channels: {
      chords: { id: 'chords', name: 'Acordes', type: 'chords', instrument: 'piano', volume: 82, pan: -0.2, muted: false, solo: false, color: '#60a5fa' },
      melody: { id: 'melody', name: 'Lead', type: 'melody', instrument: 'synth', volume: 78, pan: 0.3, muted: false, solo: false, color: '#a78bfa', synthSettings: { waveType: 'sawtooth', detune: 12 } }
    }
  };

  const { session } = deserializeSession(legacyV1);
  assert.equal(session.schemaVersion, 2);
  assert.equal(session.mixer.channels.chords.instrument, 'piano');
  assert.equal(session.mixer.channels.chords.instrumentId, 'piano');
  assert.equal(session.mixer.channels.melody.instrumentId, 'synth');
  assert.equal(getChannelSynthParams(session.mixer.channels.melody).detune, 12);
  assert.deepEqual(getChannelPianoParams(session.mixer.channels.chords).envelope, DEFAULT_PIANO_SETTINGS.envelope);
});

check('Round-trip serializeSession -> deserializeSession conserva ajustes de Piano y Synth en el mismo canal', () => {
  const state = {
    bpm: 96,
    timeSignature: '4/4',
    key: 'E',
    scale: 'minor',
    tracks: [{ id: 't1', name: 'Lead', color: '#ff00aa', channelId: 'melody', notes: [] }],
    activeTrackId: 't1',
    chordBlocks: [],
    patternChain: [],
    drumChannels: [],
    channels: {
      master: { id: 'master', name: 'MASTER', type: 'master', instrument: 'synth', volume: 80, pan: 0, muted: false, solo: false, color: '#ffaa00' },
      chords: { id: 'chords', name: 'Armonía', type: 'chords', instrument: 'synth', instrumentId: 'synth', volume: 80, pan: 0, muted: false, solo: false, color: '#4d627d' },
      melody: {
        id: 'melody',
        name: 'Lead',
        type: 'melody',
        instrument: 'piano',
        instrumentId: 'piano',
        volume: 85,
        pan: -0.25,
        muted: false,
        solo: false,
        color: '#a78bfa',
        synthSettings: { waveType: 'square', detune: 19 },
        pianoSettings: {
          ...DEFAULT_PIANO_SETTINGS,
          tone: 3200,
          fx: { ...DEFAULT_PIANO_SETTINGS.fx, reverbMix: 0.44, delayMix: 0.22, delayTime: '8n' }
        },
        instrumentParams: {
          synth: { waveType: 'square', detune: 19 },
          piano: {
            ...DEFAULT_PIANO_SETTINGS,
            tone: 3200,
            fx: { ...DEFAULT_PIANO_SETTINGS.fx, reverbMix: 0.44, delayMix: 0.22, delayTime: '8n' }
          }
        }
      },
      drums: { id: 'drums', name: 'Batería', type: 'drums', instrument: 'sampler', volume: 80, pan: 0, muted: false, solo: false, color: '#00e5ff' }
    }
  };

  const serialized = serializeSession(state);
  const { session: reloaded } = deserializeSession(JSON.stringify(serialized));

  const ch = reloaded.mixer.channels.melody;
  assert.equal(ch.instrumentId, 'piano');
  assert.equal(ch.instrument, 'piano');
  assert.equal(getChannelPianoParams(ch).tone, 3200);
  assert.equal(getChannelPianoParams(ch).fx.reverbMix, 0.44);
  assert.equal(getChannelPianoParams(ch).fx.delayTime, '8n');
  // Los ajustes del Synth siguen intactos en memoria al volver a cambiar!
  assert.equal(getChannelSynthParams(ch).detune, 19);
});

check('Round-trip SoundFont (formato PR #1 y Phosphor v2) preserva patch, FX y memoria por instrumento', () => {
  const pr1StyleSession = {
    schemaVersion: 2,
    metadata: { title: 'Test SF', createdAt: 1, modifiedAt: 1 },
    transport: { bpm: 110, timeSignature: '4/4', key: 'C', scale: 'major', isAutoKey: false },
    harmony: { chordBlocks: [], styleMarkers: [], chordOctaveShift: 0, defaultPattern: 'hold' },
    tracks: [{ id: 't1', name: 'Strings', color: '#f59e0b', channelId: 'melody', notes: [] }],
    activeTrackId: 't1',
    drums: { patternChain: [], isPatternRepeatOn: false, activeDrumKitId: 'kit_1', drumChannels: [] },
    soundfonts: {
      assets: [
        {
          id: 'sf_demo',
          name: 'Retro Bank',
          fileName: 'retro.sf2',
          format: 'sf2',
          sizeBytes: 2048,
          patches: [{ bank: 0, program: 48, name: 'Strings' }]
        }
      ]
    },
    mixer: {
      channelOrder: ['master', 'chords', 'melody', 'drums'],
      channels: {
        master: { id: 'master', name: 'Master', type: 'master', instrument: 'synth', volume: 80, pan: 0, muted: false, solo: false, color: '#fff' },
        chords: { id: 'chords', name: 'Acordes', type: 'chords', instrument: 'synth', volume: 80, pan: 0, muted: false, solo: false, color: '#4d627d' },
        melody: {
          id: 'melody',
          name: 'Strings',
          type: 'melody',
          instrument: 'soundfont',
          volume: 85,
          pan: 0,
          muted: false,
          solo: false,
          color: '#f59e0b',
          soundfontConfig: {
            soundfontId: 'sf_demo',
            bank: 0,
            program: 48,
            patchName: 'Strings',
            gain: 1.25,
            releaseMultiplier: 1.5,
            transpose: -12,
            chorus: { enabled: true, rate: 2.0, depth: 0.5, mix: 0.4 },
            reverb: { enabled: true, decay: 3.1, mix: 0.35 }
          }
        },
        drums: { id: 'drums', name: 'Batería', type: 'drums', instrument: 'sampler', volume: 80, pan: 0, muted: false, solo: false, color: '#ffaa00' }
      }
    }
  };

  const { session: loaded } = deserializeSession(pr1StyleSession);
  const melodyCh = loaded.mixer.channels.melody;
  assert.equal(melodyCh.instrumentId, 'soundfont');
  assert.equal(getChannelInstrumentBadgeLabel(melodyCh), 'SF Strings');
  const sfCfg = getChannelSoundFontParams(melodyCh);
  assert.equal(sfCfg?.soundfontId, 'sf_demo');
  assert.equal(sfCfg?.transpose, -12);
  assert.equal(sfCfg?.chorus?.enabled, true);
  assert.equal(sfCfg?.reverb?.decay, 3.1);
  assert.equal(loaded.soundfonts?.assets.length, 1);

  const reserialized = serializeSession({
    ...loaded.transport,
    ...loaded.harmony,
    tracks: loaded.tracks,
    activeTrackId: loaded.activeTrackId,
    ...loaded.drums,
    channels: loaded.mixer.channels,
    channelOrder: loaded.mixer.channelOrder,
    soundfonts: loaded.soundfonts?.assets || []
  });
  assert.equal(reserialized.soundfonts?.assets.length, 1);
  assert.equal(reserialized.mixer.channels.melody.instrumentParams?.soundfont?.patchName, 'Strings');
});

check('Parser WebAudioFont JSON + evicción LRU de RAM en soundfontRegistry conserva metadata', () => {
  const wafJsonA = JSON.stringify({
    name: 'EPiano A',
    zones: [
      {
        keyRangeLow: 0,
        keyRangeHigh: 127,
        originalPitch: 6000,
        sampleRate: 44100,
        loopStart: 0,
        loopEnd: 0,
        sample: 'AAAAAAAAAAAAAAAAAAAAAA=='
      }
    ]
  });
  const wafJsonB = JSON.stringify({
    name: 'Pad B',
    zones: [
      {
        keyRangeLow: 0,
        keyRangeHigh: 127,
        originalPitch: 6000,
        sampleRate: 44100,
        loopStart: 0,
        loopEnd: 0,
        sample: 'AAAAAAAAAAAAAAAAAAAAAA=='
      }
    ]
  });

  const enc = new TextEncoder();
  const resA = soundfontRegistry.registerFromBytes(enc.encode(wafJsonA), 'epiano_a.json', 'sf_test_a');
  const resB = soundfontRegistry.registerFromBytes(enc.encode(wafJsonB), 'pad_b.json', 'sf_test_b');
  assert.equal(resA.asset.patches.length, 1);
  assert.equal(resB.asset.patches.length, 1);
  assert.ok(soundfontRegistry.getTotalRamBytes() > 0);

  // Evictar bancos no pineados con presupuesto 1 byte -> debe liberar sf_test_a pero mantener sf_test_b pineado
  const evicted = soundfontRegistry.evictInactiveFromRam(['sf_test_b'], 1);
  assert.deepEqual(evicted, ['sf_test_a']);
  assert.equal(soundfontRegistry.has('sf_test_a'), false);
  assert.equal(soundfontRegistry.has('sf_test_b'), true);
  // La metadata sigue intacta para UI/recarga desde IndexedDB
  assert.equal(soundfontRegistry.getAssetMeta('sf_test_a')?.name, 'EPiano A');

  soundfontRegistry.delete('sf_test_a');
  soundfontRegistry.delete('sf_test_b');
});

console.log(`\n[PASS] ${passed}/${passed} pruebas de arquitectura de instrumentos y retrocompatibilidad pasaron con éxito.`);
