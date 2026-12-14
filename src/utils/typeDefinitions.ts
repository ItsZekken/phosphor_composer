export type NoteClass = 'C' | 'C#' | 'D' | 'D#' | 'E' | 'F' | 'F#' | 'G' | 'G#' | 'A' | 'A#' | 'B';

export type ScaleType = 'major' | 'minor' | 'dorian' | 'mixolydian' | 'lydian' | 'phrygian' | 'locrian';

export type TimeSignature = '4/4' | '3/4' | '6/8';

export interface CRTParams {
  scanlineOpacity: number;
  scanlineSize: number;
  curvature: number;
  aberration: number;
  bloom: number;
  svgBlur: number;
  phosphorHue: number;
  phosphorSat: number;
  tintStrength: number;
  noise: number;
  flicker: number;
  vignette: number;
  brightness: number;
  contrast: number;
  saturation: number;
}

export interface ChordBlock {
  id: string;
  chord: string; // Ej: "C", "Dm", "G", "Am"
  startBeat: number;
  durationBeats: number;
  bassNote?: string; // Ej: "E" en C/E
  type?: 'play' | 'silence' | 'break' | 'bass-only' | 'chord-only';
  section?: string; // Ej: "Intro", "Chorus"
  inversion?: number;
  voicing?: 'default' | 'open' | 'drop2' | 'drop3';
}

export interface MelodyNote {
  id: string;
  note: string; // Ej: "C4"
  midi: number; // Ej: 60
  startBeat: number;
  durationBeats: number;
  velocity: number;
  /** Permite silenciar individualmente notas desde el Piano Roll o Tracks sin borrarlas */
  muted?: boolean;
}

export interface ChordSuggestion {
  chord: string;
  probability: number;
  category: 'reposo' | 'tensión' | 'spicy' | 'subdominante' | 'exotic';
  /** Nivel visual magnético (1 = sutil, 2 = fuerte, 3 = foco principal) */
  tier?: 1 | 2 | 3;
}

export interface ActiveHarmonicGap {
  id: string;
  startBeat: number;
  durationBeats: number;
  leftChord: string | null;
  rightChord: string | null;
}

export type ActiveView = 'chord' | 'piano-roll' | 'sequencer' | 'visualizer' | 'audio-tracks';

export type OscWaveType = 'sine' | 'triangle' | 'sawtooth' | 'square' | 'pulse';

export interface OscConfig {
  enabled: boolean;
  waveType: OscWaveType;
  octave: number; // -2, -1, 0, +1, +2
  semi: number;   // -12 to +12
  detune: number; // -50 to +50 cents
  volume: number; // 0.0 to 1.0 (gain/mix knob)
  pulseWidth?: number;
}

export interface SubOscConfig {
  enabled: boolean;
  waveType: 'sine' | 'square';
  octave: -1 | -2;
  volume: number; // 0.0 to 1.0
}

export interface NoiseConfig {
  enabled: boolean;
  type: 'white' | 'pink';
  volume: number; // 0.0 to 1.0
}

export interface ADSRConfig {
  attack: number;  // 0.001 to 4.0s
  decay: number;   // 0.001 to 4.0s
  sustain: number; // 0.0 to 1.0
  release: number; // 0.001 to 8.0s
}

export type SynthFilterType =
  | 'lowpass'
  | 'highpass'
  | 'bandpass'
  | 'notch'
  | 'lowshelf'
  | 'highshelf'
  | 'peaking';

export interface FilterConfig {
  enabled: boolean;
  type: SynthFilterType;
  frequency: number; // 20 to 20000 Hz
  Q: number;         // 0.1 to 20
  gain?: number;     // -15 to +15 dB (para lowshelf, highshelf, peaking)
  rolloff?: -12 | -24;
  drive?: number;    // 0.0 to 1.0 (analog saturation)
  driveType?: 'warm' | 'tube' | 'tape' | 'fuzz';
  envAmount?: number; // -1.0 to 1.0 (filter envelope modulation amount)
  keyTracking?: number; // 0.0 to 1.0
}

export interface SynthEQConfig {
  enabled: boolean;
  low: number;      // -12 to +12 dB (~100 Hz bass shelf)
  lowMid: number;   // -12 to +12 dB (~500 Hz peak)
  highMid: number;  // -12 to +12 dB (~2800 Hz peak)
  high: number;     // -12 to +12 dB (~10000 Hz treble shelf)
}

export interface LFOConfig {
  enabled: boolean;
  waveType: 'sine' | 'triangle' | 'square' | 'sawtooth' | 'random';
  rate: number;    // 0.05 to 30 Hz
  depth: number;   // 0.0 to 1.0
  target: 'cutoff' | 'pitch' | 'amp';
}

export interface SynthFXConfig {
  chorus: {
    enabled: boolean;
    depth: number; // 0.0 to 1.0
    rate: number;  // 0.1 to 10 Hz
    mix: number;   // 0.0 to 1.0
  };
  delay: {
    enabled: boolean;
    time: string | number; // '16n', '8n', '8n.', '4n', etc., o milisegundos
    feedback: number; // 0.0 to 0.9
    mix: number;      // 0.0 to 1.0
    sync?: boolean;   // true = sincronizado a BPM, false = milisegundos
    damping?: number; // 0.0 to 1.0 (amortiguación analógica de agudos)
  };
  reverb: {
    enabled: boolean;
    decay: number; // 0.5 to 5.0s
    mix: number;   // 0.0 to 1.0
  };
}

export interface SynthSettings {
  // Legacy top-level properties for backward compatibility
  waveType: 'sine' | 'triangle' | 'square' | 'sawtooth';
  envelope: ADSRConfig;
  filter: FilterConfig;
  detune: number;

  // Advanced Analog Synthesis fields
  osc1?: OscConfig;
  osc2?: OscConfig;
  subOsc?: SubOscConfig;
  noise?: NoiseConfig;
  filterEnv?: ADSRConfig;
  lfo?: LFOConfig;
  eq?: SynthEQConfig;
  fx?: SynthFXConfig;
  glide?: number; // Portamento time in seconds
  masterGain?: number; // 0.0 to 2.0 (default 1.0 = 0 dB)
  presetName?: string;
}

export type ChannelInstrument = 'synth' | 'piano' | 'soundfont' | 'sampler';

/**
 * Identificador canónico y escalable de instrumentos registrados en Phosphor.
 * Preparado para crecer con sintes dedicados o samplers adicionales sin romper compatibilidad.
 */
export type InstrumentId = 'piano' | 'synth' | 'soundfont';

export type SoundFontFormat = 'sf2' | 'sf3' | 'webaudiofont';

export interface SoundFontPatchInfo {
  bank: number;
  program: number;
  name: string;
  zoneCount?: number;
}

export interface SoundFontAsset {
  id: string;
  name: string;
  fileName: string;
  format: SoundFontFormat;
  sizeBytes: number;
  patches: SoundFontPatchInfo[];
  createdAt?: number;
}

export interface SoundFontChorusConfig {
  enabled: boolean;
  /** Frecuencia LFO en Hz (0.1 a 8.0, default 1.5) */
  rate: number;
  /** Profundidad de modulación (0.0 a 1.0, default 0.45) */
  depth: number;
  /** Mezcla wet/dry (0.0 a 1.0, default 0.35) */
  mix: number;
}

export interface SoundFontReverbConfig {
  enabled: boolean;
  /** Tiempo de decaimiento RT60 en segundos (0.3 a 6.0, default 2.2) */
  decay: number;
  /** Mezcla wet/dry (0.0 a 1.0, default 0.30) */
  mix: number;
}

export interface ChannelSoundFontConfig {
  soundfontId: string;
  bank: number;
  program: number;
  patchName?: string;
  /** Multiplicador de ganancia de ajuste por canal (0.0 a 2.0, default 1.0) */
  gain?: number;
  /** Multiplicador de release para la envolvente AHDSR (0.1 a 4.0, default 1.0) */
  releaseMultiplier?: number;
  /** Transposición en semitonos (-24 a +24, default 0) */
  transpose?: number;
  /** Efecto Chorus estéreo integrado por canal */
  chorus?: SoundFontChorusConfig;
  /** Efecto Reverb de convolución estéreo integrado por canal */
  reverb?: SoundFontReverbConfig;
}

export type PianoDelayDivision = '16n' | '8n' | '8n.' | '4n' | '4n.';

export interface PianoSamplerSettings {
  envelope: {
    attack: number;  // 0.001 .. 0.8 s
    decay: number;   // 0.05  .. 4.0 s
    sustain: number; // 0.0   .. 1.0
    release: number; // 0.05  .. 3.5 s
  };
  tone: number;        // 600 .. 16000 Hz (brillo / filtro pasa-bajos)
  dynamics: number;    // 0.2 .. 1.0 (sensibilidad a la velocidad)
  masterGain: number;  // 0.25 .. 1.75 (default 1.0 = 0 dB)
  fx: {
    reverbMix: number;            // 0 .. 0.85
    reverbDecay: number;          // 0.4 .. 5.5 s
    delayMix: number;             // 0 .. 0.7
    delayTime: PianoDelayDivision;
    delayFeedback: number;        // 0 .. 0.72
  };
  presetName?: string;
}

export interface ChannelInstrumentParamsMap {
  synth?: SynthSettings;
  piano?: PianoSamplerSettings;
  soundfont?: ChannelSoundFontConfig;
  [instrumentId: string]: unknown;
}

export interface MelodyRegion {
  id: string;
  startBeat: number;
  durationBeats: number;
  /** Longitud del motivo base cuando la región fue repetida/estirada en Tracks */
  loopLengthBeats?: number;
  name?: string;
}

export interface PianoRollTrack {
  id: string;
  name: string;
  color: string;
  channelId: string;
  notes: MelodyNote[];
  /** Límites visuales opcionales (1:1 sobre `notes`) creados al cortar/repetir regiones en Tracks */
  regions?: MelodyRegion[];
  synthSettings?: SynthSettings;
  viewport?: {
    scrollLeft?: number;
    scrollTop?: number;
    zoomX?: number;
    zoomY?: number;
    beatWidth?: number;
    rowHeight?: number;
  };
}

export interface StyleMarker {
  id: string;
  beat: number;
  pattern: string;
}

export interface TempoMarker {
  id: string;
  beat: number;
  bpm: number;
}

export interface ChannelConfig {
  id: string; // Ej: 'master', 'chords', 'melody', 'drums', 'track_123'
  name: string; // Ej: 'Master', 'Armonía', 'Melodía'
  type: 'master' | 'chord' | 'chords' | 'melody' | 'drums' | 'bass' | 'synth';
  instrument: ChannelInstrument;
  /** ID canónico del instrumento en INSTRUMENT_REGISTRY (retrocompatible con `instrument`) */
  instrumentId?: InstrumentId;
  volume: number; // 0 a 100 (80 es nominal 0 dB)
  pan: number; // -1.0 (L) a +1.0 (R)
  muted: boolean;
  solo: boolean;
  color: string;
  synthSettings?: SynthSettings;
  pianoSettings?: PianoSamplerSettings;
  soundfontConfig?: ChannelSoundFontConfig;
  /** Memoria escalable de ajustes por instrumento para recordar cada uno al cambiar */
  instrumentParams?: ChannelInstrumentParamsMap;
}

export interface DrumStep {
  isActive: boolean;
  velocity: number;
}

export interface DrumChannel {
  id: string;
  name: string;
  sampleUrl: string;
  patterns: DrumStep[][]; // Array de hasta 8 patrones, cada uno con 16 pasos
  volume: number; // 0 a 100
  pan: number; // -1.0 a 1.0
  muted: boolean;
  solo: boolean;
}

export interface CustomDrumSample {
  id: string;
  name: string;
  sampleUrl: string;
  createdAt?: number;
}

export const MAX_DRUM_LANES = 6;

export interface PatternChainItem {
  id: string;
  type: 'pattern' | 'group' | 'rest';
  repeatCount: number;        // Duración aproximada en compases enteros (retrocompatibilidad)
  patternIndex?: number;      // 0 a N, o -1 para silencio legado
  startMeasure?: number;      // Posición lineal absoluta en compases (base 0, soporta decimales ej: 3.5)
  durationMeasures?: number;  // Duración lineal exacta en compases (ej: 1, 2, 4, 0.5)
  laneIndex?: number;         // Capa/carril de batería (0..5, default 0) sincronizado 1:1 entre Drum Sequencer y Tracks
  isMuted?: boolean;          // Silencio individual sincronizado entre Drum Sequencer y Tracks
  items?: PatternChainItem[]; // Legado (se aplana automáticamente a clips lineales)
}

export interface LinearDrumClip {
  id: string;
  patternIndex: number;
  startMeasure: number;
  durationMeasures: number;
  laneIndex: number;
  isMuted?: boolean;
}

export interface FlatChainStep {
  patternIndex: number;
  originalItemId: string; // ID for UI highlighting
}

const sanitizeDrumLaneIndex = (raw: unknown): number => {
  if (typeof raw !== 'number' || Number.isNaN(raw)) return 0;
  return Math.max(0, Math.min(MAX_DRUM_LANES - 1, Math.floor(raw)));
};

/**
 * Convierte cualquier cadena de patrones (legada secuencial/grupos o lineal moderna)
 * a una lista ordenada y determinista de clips lineales acoplados al timeline global.
 */
export const normalizePatternChainToLinear = (chain: PatternChainItem[]): LinearDrumClip[] => {
  if (!chain || chain.length === 0) return [];
  const clips: LinearDrumClip[] = [];
  let sequentialCursor = 0;

  for (const item of chain) {
    if (!item) continue;
    const isLinear = typeof item.startMeasure === 'number' && !Number.isNaN(item.startMeasure);
    const laneIndex = sanitizeDrumLaneIndex(item.laneIndex);

    if (item.type === 'group' && item.items && item.items.length > 0 && !isLinear) {
      const repeats = Math.max(1, item.repeatCount || 1);
      for (let r = 0; r < repeats; r++) {
        for (const sub of item.items) {
          const subDur = Math.max(0.25, sub.durationMeasures ?? (sub.repeatCount || 1));
          const subIsRest = sub.type === 'rest' || sub.patternIndex === -1;
          if (!subIsRest) {
            clips.push({
              id: r === 0 ? sub.id : `${sub.id}_r${r}`,
              patternIndex: Math.max(0, sub.patternIndex ?? 0),
              startMeasure: sequentialCursor,
              durationMeasures: subDur,
              laneIndex: sanitizeDrumLaneIndex(sub.laneIndex ?? laneIndex)
            });
          }
          sequentialCursor += subDur;
        }
      }
      continue;
    }

    const dur = Math.max(0.25, item.durationMeasures ?? (item.repeatCount || 1));
    const isRest = item.type === 'rest' || item.patternIndex === -1;

    if (isLinear) {
      const start = Math.max(0, item.startMeasure!);
      if (!isRest) {
        clips.push({
          id: item.id,
          patternIndex: Math.max(0, item.patternIndex ?? 0),
          startMeasure: start,
          durationMeasures: dur,
          laneIndex,
          ...(item.isMuted ? { isMuted: true } : {})
        });
      }
      sequentialCursor = Math.max(sequentialCursor, start + dur);
    } else {
      if (!isRest) {
        clips.push({
          id: item.id || `clip_${sequentialCursor}`,
          patternIndex: Math.max(0, item.patternIndex ?? 0),
          startMeasure: sequentialCursor,
          durationMeasures: dur,
          laneIndex,
          ...(item.isMuted ? { isMuted: true } : {})
        });
      }
      sequentialCursor += dur;
    }
  }

  return clips.sort((a, b) => a.startMeasure - b.startMeasure || a.laneIndex - b.laneIndex);
};

/**
 * Normaliza PatternChainItem[] in-place de formato legado a objetos PatternChainItem lineales persistibles.
 */
export const normalizePatternChainItems = (chain: PatternChainItem[]): PatternChainItem[] => {
  return normalizePatternChainToLinear(chain).map((clip) => ({
    id: clip.id,
    type: 'pattern' as const,
    patternIndex: clip.patternIndex,
    startMeasure: clip.startMeasure,
    durationMeasures: clip.durationMeasures,
    repeatCount: Math.max(1, Math.round(clip.durationMeasures)),
    ...(clip.laneIndex > 0 ? { laneIndex: clip.laneIndex } : {}),
    ...(clip.isMuted ? { isMuted: true } : {})
  }));
};

/**
 * Calcula la cantidad efectiva de carriles (capas) de batería, garantizando que
 * todo clip existente tenga su carril visible en Drum Sequencer y en Tracks.
 */
export const getEffectiveDrumLaneCount = (
  chain: PatternChainItem[] | undefined,
  declaredCount?: number
): number => {
  let maxLane = 0;
  if (Array.isArray(chain)) {
    for (let i = 0; i < chain.length; i++) {
      const idx = sanitizeDrumLaneIndex(chain[i]?.laneIndex);
      if (idx > maxLane) maxLane = idx;
    }
  }
  const base = typeof declaredCount === 'number' && !Number.isNaN(declaredCount)
    ? Math.floor(declaredCount)
    : 1;
  return Math.max(1, Math.min(MAX_DRUM_LANES, Math.max(base, maxLane + 1)));
};

export const flattenPatternChain = (chain: PatternChainItem[]): FlatChainStep[] => {
  const clips = normalizePatternChainToLinear(chain);
  if (clips.length === 0) return [];

  const maxEndMeasure = clips.reduce((max, c) => Math.max(max, c.startMeasure + c.durationMeasures), 0);
  const totalMeasures = Math.max(1, Math.ceil(maxEndMeasure));
  const result: FlatChainStep[] = Array.from({ length: totalMeasures }, () => ({
    patternIndex: -1,
    originalItemId: ''
  }));

  for (const clip of clips) {
    if (clip.isMuted) continue;
    const startM = Math.max(0, Math.floor(clip.startMeasure));
    const endM = Math.min(totalMeasures, Math.ceil(clip.startMeasure + clip.durationMeasures));
    for (let m = startM; m < endM; m++) {
      result[m] = {
        patternIndex: clip.patternIndex,
        originalItemId: clip.id
      };
    }
  }

  return result;
};

export type AudioSnapGrid = 'bar' | 'beat' | '1/2' | '1/4' | '1/8' | '1/16' | 'off';

export type AudioToolMode = 'select' | 'razor';

export interface AudioClip {
  id: string;
  trackId: string;
  bufferId: string; // Referencia al buffer en AudioBufferRegistry / IndexedDB
  name: string;
  startBeat: number; // Posición de inicio en beats musicales
  sourceOffsetSeconds: number; // Desplazamiento inicial dentro del audio fuente (segundos del buffer original)
  durationSeconds: number; // Duración del recorte fuente en segundos (sin dividir por playbackRate)
  gain: number; // Multiplicador de ganancia lineal del clip (1.0 = 0 dB, rango 0..4.0)
  fadeInSeconds: number; // Fade de entrada en segundos de tiempo efectivo de reproducción
  fadeOutSeconds: number; // Fade de salida en segundos de tiempo efectivo de reproducción
  isMuted: boolean;
  // --- Propiedades DAW avanzadas (opcionales, 100% retrocompatibles con .phos / .json) ---
  detectedBpm?: number; // BPM original detectado automáticamente o editado manualmente
  detectedBpmConfidence?: number; // Confianza de la detección de BPM (0..1)
  warpToProjectBpm?: boolean; // Si true, el clip se sincroniza dinámicamente al BPM del proyecto
  preservePitch?: boolean; // Si true, time-stretch WSOLA preservando afinación; si false, repitch tipo cinta
  playbackRate?: number; // Multiplicador manual de velocidad (1.0 por defecto, rango 0.25..4.0)
  pitchSemitones?: number; // Transposición en semitonos (-12..+12, 0 por defecto)
  reversed?: boolean; // Reproducción invertida no destructiva + onda espejada
}

export interface AudioTrack {
  id: string;
  name: string;
  color: string;
  volume: number; // Decibeles: -60 a +24 dB (0 = 0 dB ganancia unitaria, <= -59 dB es -∞ / silencio)
  pan: number; // -1.0 a 1.0
  muted: boolean;
  solo: boolean;
  isArmed: boolean;
  inputMonitoring: boolean;
}

export interface AudioTracksTimelineViewport {
  scrollLeft: number;
  zoomLevel: number; // Píxeles por beat (default 60)
}

export type TracksViewMode = 'pat' | 'song';

export type PlaylistTool = 'paint' | 'slice' | 'select';

export type PlaylistTrackSelection =
  | { kind: 'harmony' }
  | { kind: 'melody'; trackId: string }
  | { kind: 'drums'; laneIndex?: number }
  | { kind: 'audio'; trackId: string };

export interface SelectedMelodyRegionRef {
  trackId: string;
  regionId: string;
}

export interface MelodyRegionClipboardItem {
  trackId: string;
  relativeStartBeat: number;
  originalStartBeat?: number;
  durationBeats: number;
  loopLengthBeats?: number;
  name?: string;
  /** Notas normalizadas relativas al inicio (0..durationBeats) de la región copiada */
  notes: MelodyNote[];
}
