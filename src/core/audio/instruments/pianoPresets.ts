/**
 * pianoPresets.ts
 * Presets y normalización canónica para Phosphor Grand (Sampler Acústico con DSP).
 */

import type { PianoDelayDivision, PianoSamplerSettings } from '../../../utils/typeDefinitions';

const VALID_DELAY_DIVISIONS: readonly PianoDelayDivision[] = ['16n', '8n', '8n.', '4n', '4n.'];

export const DEFAULT_PIANO_SETTINGS: PianoSamplerSettings = {
  envelope: {
    attack: 0.003,
    decay: 1.2,
    sustain: 0.85,
    release: 0.35
  },
  tone: 11500,
  dynamics: 0.75,
  masterGain: 1.0,
  fx: {
    reverbMix: 0.18,
    reverbDecay: 2.1,
    delayMix: 0,
    delayTime: '8n.',
    delayFeedback: 0.32
  },
  presetName: 'Concert Grand'
};

export interface PianoPresetDef {
  id: string;
  name: string;
  shortName: string;
  settings: PianoSamplerSettings;
}

export const PIANO_PRESETS: PianoPresetDef[] = [
  {
    id: 'concert-grand',
    name: 'Concert Grand',
    shortName: 'Grand',
    settings: { ...DEFAULT_PIANO_SETTINGS }
  },
  {
    id: 'warm-felt',
    name: 'Warm Felt',
    shortName: 'Felt',
    settings: {
      envelope: { attack: 0.016, decay: 1.4, sustain: 0.8, release: 0.55 },
      tone: 2400,
      dynamics: 0.85,
      masterGain: 1.05,
      fx: { reverbMix: 0.28, reverbDecay: 2.4, delayMix: 0, delayTime: '8n.', delayFeedback: 0.28 },
      presetName: 'Warm Felt'
    }
  },
  {
    id: 'ambient-hall',
    name: 'Ambient Hall',
    shortName: 'Hall',
    settings: {
      envelope: { attack: 0.045, decay: 1.8, sustain: 0.9, release: 2.1 },
      tone: 6200,
      dynamics: 0.7,
      masterGain: 0.95,
      fx: { reverbMix: 0.48, reverbDecay: 4.2, delayMix: 0.18, delayTime: '8n.', delayFeedback: 0.42 },
      presetName: 'Ambient Hall'
    }
  },
  {
    id: 'bright-pop',
    name: 'Bright Pop',
    shortName: 'Pop',
    settings: {
      envelope: { attack: 0.002, decay: 0.9, sustain: 0.78, release: 0.24 },
      tone: 15200,
      dynamics: 0.48,
      masterGain: 1.02,
      fx: { reverbMix: 0.12, reverbDecay: 1.4, delayMix: 0, delayTime: '8n', delayFeedback: 0.25 },
      presetName: 'Bright Pop'
    }
  },
  {
    id: 'lofi-tape',
    name: 'Lo-Fi Tape',
    shortName: 'Lo-Fi',
    settings: {
      envelope: { attack: 0.01, decay: 0.75, sustain: 0.68, release: 0.22 },
      tone: 1850,
      dynamics: 0.55,
      masterGain: 1.08,
      fx: { reverbMix: 0.22, reverbDecay: 1.8, delayMix: 0.16, delayTime: '8n', delayFeedback: 0.34 },
      presetName: 'Lo-Fi Tape'
    }
  }
];

function clamp(val: number, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

export function normalizePianoSettings(
  raw?: Partial<PianoSamplerSettings> | null
): PianoSamplerSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_PIANO_SETTINGS,
      envelope: { ...DEFAULT_PIANO_SETTINGS.envelope },
      fx: { ...DEFAULT_PIANO_SETTINGS.fx }
    };
  }

  const env = raw.envelope ?? DEFAULT_PIANO_SETTINGS.envelope;
  const fx = raw.fx ?? DEFAULT_PIANO_SETTINGS.fx;
  const delayTime = VALID_DELAY_DIVISIONS.includes(fx.delayTime as PianoDelayDivision)
    ? (fx.delayTime as PianoDelayDivision)
    : DEFAULT_PIANO_SETTINGS.fx.delayTime;

  return {
    envelope: {
      attack: clamp(env.attack, 0.001, 0.8, DEFAULT_PIANO_SETTINGS.envelope.attack),
      decay: clamp(env.decay, 0.05, 4.0, DEFAULT_PIANO_SETTINGS.envelope.decay),
      sustain: clamp(env.sustain, 0.0, 1.0, DEFAULT_PIANO_SETTINGS.envelope.sustain),
      release: clamp(env.release, 0.05, 3.5, DEFAULT_PIANO_SETTINGS.envelope.release)
    },
    tone: clamp(raw.tone ?? DEFAULT_PIANO_SETTINGS.tone, 600, 16000, DEFAULT_PIANO_SETTINGS.tone),
    dynamics: clamp(raw.dynamics ?? DEFAULT_PIANO_SETTINGS.dynamics, 0.2, 1.0, DEFAULT_PIANO_SETTINGS.dynamics),
    masterGain: clamp(raw.masterGain ?? DEFAULT_PIANO_SETTINGS.masterGain, 0.25, 1.75, DEFAULT_PIANO_SETTINGS.masterGain),
    fx: {
      reverbMix: clamp(fx.reverbMix, 0, 0.85, DEFAULT_PIANO_SETTINGS.fx.reverbMix),
      reverbDecay: clamp(fx.reverbDecay, 0.4, 5.5, DEFAULT_PIANO_SETTINGS.fx.reverbDecay),
      delayMix: clamp(fx.delayMix, 0, 0.7, DEFAULT_PIANO_SETTINGS.fx.delayMix),
      delayTime,
      delayFeedback: clamp(fx.delayFeedback, 0, 0.72, DEFAULT_PIANO_SETTINGS.fx.delayFeedback)
    },
    presetName: typeof raw.presetName === 'string' && raw.presetName.trim()
      ? raw.presetName.trim()
      : DEFAULT_PIANO_SETTINGS.presetName
  };
}

/** Convierte una división rítmica a segundos según el BPM activo */
export function pianoDelayDivisionToSeconds(division: PianoDelayDivision, bpm: number): number {
  const safeBpm = Number.isFinite(bpm) && bpm > 0 ? Math.max(20, Math.min(300, bpm)) : 120;
  const beatSec = 60 / safeBpm;
  switch (division) {
    case '16n': return beatSec * 0.25;
    case '8n':  return beatSec * 0.5;
    case '8n.': return beatSec * 0.75;
    case '4n':  return beatSec * 1.0;
    case '4n.': return beatSec * 1.5;
    default:    return beatSec * 0.75;
  }
}
