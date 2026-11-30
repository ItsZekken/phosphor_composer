/**
 * pianoSampler.ts
 * Sampler de piano acústico ultraligero (Phosphor Grand) basado en pool nativo Web Audio
 * (96 voces con LRU stealing) sobre buffers decodificados compartidos en memoria (sharedPianoBuffers),
 * equipado con motor DSP VST por canal:
 * - Envolvente ADSR real por voz (Attack, Decay, Sustain, Release) + Dynamics
 * - Filtro pasa-bajos de brillo (Tone) + MasterGain
 * - Reverb estéreo convolucional procedural (cero archivos externos) + Delay sincronizado al BPM
 * Con fallback automático a Tone.Sampler para entornos offline/mocks sin contexto nativo.
 */

import * as Tone from 'tone';
import { noteToMidi } from '../music/pitchClass';
import type { PianoSamplerSettings } from '../../utils/typeDefinitions';
import {
  DEFAULT_PIANO_SETTINGS,
  normalizePianoSettings,
  pianoDelayDivisionToSeconds
} from './instruments/pianoPresets';

export const PIANO_URLS: Record<string, string> = {
  A0: 'A0v10.mp3',
  C1: 'C1v10.mp3',
  'D#2': 'Ds2v10.mp3',
  'F#3': 'Fs3v10.mp3',
  A4: 'A4v10.mp3',
  C5: 'C5v10.mp3',
  'D#6': 'Ds6v10.mp3',
  'F#7': 'Fs7v10.mp3',
  C8: 'C8v10.mp3'
};

export const PIANO_BASE_URL = '/piano/';

const MAX_PIANO_VOICES = 96;
const MAX_SAME_PITCH_VOICES = 2;

let sharedPianoBuffers: Tone.ToneAudioBuffers | null = null;
let sharedPianoPromise: Promise<Tone.ToneAudioBuffers | null> | null = null;

// Cache de respuestas al impulso procedurales por (sampleRate, decayBucket)
const reverbIrCache = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>();

/**
 * Genera una respuesta al impulso (IR) estéreo cálida de sala de concierto en Float32 puro.
 * Funciona de forma determinista tanto en AudioContext en vivo como en OfflineAudioContext.
 */
export function createProceduralReverbIR(
  audioCtx: BaseAudioContext,
  decaySeconds: number
): AudioBuffer {
  const safeDecay = Math.max(0.4, Math.min(5.5, Number.isFinite(decaySeconds) ? decaySeconds : 2.1));
  const bucket = Math.round(safeDecay * 10); // precisión 0.1s para cache eficiente

  let ctxMap = reverbIrCache.get(audioCtx);
  if (!ctxMap) {
    ctxMap = new Map<number, AudioBuffer>();
    reverbIrCache.set(audioCtx, ctxMap);
  }
  const cached = ctxMap.get(bucket);
  if (cached) return cached;

  const sampleRate = audioCtx.sampleRate || 44100;
  const length = Math.max(1, Math.floor(sampleRate * safeDecay));
  const buffer = audioCtx.createBuffer(2, length, sampleRate);

  // Generador PRNG determinista (LCG) para paridad 1:1 en vivo y offline
  let seed = 0x51a7c3d1 ^ (bucket * 2654435761);
  const nextNoise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  const preDelaySamples = Math.min(length - 1, Math.floor(sampleRate * 0.012));

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lpState = 0;
    const dampCoeff = ch === 0 ? 0.34 : 0.31; // ligera descorrelación estéreo natural

    for (let i = preDelaySamples; i < length; i++) {
      const progress = (i - preDelaySamples) / Math.max(1, length - preDelaySamples);
      // Envolvente exponencial + suave fade-in inicial para evitar clic
      const env = Math.pow(1 - progress, 2.65) * Math.min(1, (i - preDelaySamples) / (sampleRate * 0.018));
      const white = nextNoise();
      // Amortiguación progresiva de agudos conforme decae la cola
      const alpha = dampCoeff * (1 - progress * 0.65);
      lpState = lpState + alpha * (white - lpState);
      data[i] = lpState * env * 0.42;
    }
  }

  ctxMap.set(bucket, buffer);
  return buffer;
}

interface NativePianoVoice {
  note: string;
  midi: number;
  src: AudioBufferSourceNode;
  gain: GainNode;
  age: number;
  released: boolean;
  sustainedByPedal: boolean;
}

/**
 * Precarga el banco global de 9 muestras de piano en memoria compartida.
 */
export async function preloadPianoBuffers(): Promise<Tone.ToneAudioBuffers | null> {
  if (sharedPianoBuffers && (sharedPianoBuffers as unknown as { loaded?: boolean }).loaded) {
    return sharedPianoBuffers;
  }
  if (sharedPianoPromise) {
    return sharedPianoPromise;
  }

  sharedPianoPromise = new Promise<Tone.ToneAudioBuffers | null>((resolve) => {
    try {
      const buffers = new Tone.ToneAudioBuffers({
        urls: PIANO_URLS,
        baseUrl: PIANO_BASE_URL,
        onload: () => {
          sharedPianoBuffers = buffers;
          resolve(buffers);
        },
        onerror: (err) => {
          console.warn('[PianoSampler] Error precargando buffers de piano:', err);
          sharedPianoPromise = null;
          resolve(null);
        }
      });
    } catch (e) {
      console.warn('[PianoSampler] Excepción al precargar buffers de piano:', e);
      sharedPianoPromise = null;
      resolve(null);
    }
  });

  return sharedPianoPromise;
}

/**
 * Obtiene los buffers de piano precargados si ya están listos en memoria.
 */
export function getSharedPianoBuffers(): Tone.ToneAudioBuffers | null {
  return sharedPianoBuffers && (sharedPianoBuffers as unknown as { loaded?: boolean }).loaded
    ? sharedPianoBuffers
    : null;
}

export class PianoSampler {
  private sampler: Tone.Sampler | null = null;
  private nativeSamples: Array<{ midi: number; buffer: AudioBuffer }> = [];
  private nearestSampleByMidi: Array<{ midi: number; buffer: AudioBuffer } | null> = new Array(128).fill(null);
  private nativeVoices: NativePianoVoice[] = [];

  // Bus DSP persistente por canal
  private busInput: GainNode | null = null;
  private toneFilter: BiquadFilterNode | null = null;
  private dryGain: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private reverbConvolver: ConvolverNode | null = null;
  private delaySend: GainNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private delayTone: BiquadFilterNode | null = null;
  private busCompressor: DynamicsCompressorNode | null = null;
  private busMasterGain: GainNode | null = null;
  private lastReverbDecayBucket = -1;

  private useNativePool = false;
  private voiceAgeCounter = 0;
  private settings: PianoSamplerSettings = normalizePianoSettings(DEFAULT_PIANO_SETTINGS);
  private currentBpm = 120;

  public loaded: boolean = false;
  public isLoading: boolean = false;
  private loadPromise: Promise<boolean> | null = null;
  private targetNode: Tone.InputNode;
  private isPedalActive: boolean = false;

  constructor(targetNode: Tone.InputNode, initialSettings?: Partial<PianoSamplerSettings>) {
    this.targetNode = targetNode;
    if (initialSettings) {
      this.settings = normalizePianoSettings(initialSettings);
    }
  }

  public getSettings(): PianoSamplerSettings {
    return this.settings;
  }

  public setSettings(next: Partial<PianoSamplerSettings>): void {
    const merged: Partial<PianoSamplerSettings> = {
      ...this.settings,
      ...next,
      envelope: next.envelope
        ? { ...this.settings.envelope, ...next.envelope }
        : this.settings.envelope,
      fx: next.fx ? { ...this.settings.fx, ...next.fx } : this.settings.fx
    };
    this.settings = normalizePianoSettings(merged);
    this.applySettingsToBus();
  }

  public setBpm(bpm: number): void {
    const safe = Number.isFinite(bpm) && bpm > 0 ? Math.max(20, Math.min(300, bpm)) : 120;
    if (safe === this.currentBpm) return;
    this.currentBpm = safe;
    this.applyDelayTimeToBus();
  }

  private applyDelayTimeToBus(): void {
    if (!this.delayNode) return;
    const audioCtx = Tone.getContext().rawContext as AudioContext;
    const now = audioCtx ? audioCtx.currentTime : 0;
    const sec = Math.min(1.95, Math.max(0.04, pianoDelayDivisionToSeconds(this.settings.fx.delayTime, this.currentBpm)));
    try {
      this.delayNode.delayTime.setTargetAtTime(sec, now, 0.02);
    } catch (_) {
      this.delayNode.delayTime.value = sec;
    }
  }

  private applySettingsToBus(): void {
    const audioCtx = Tone.getContext().rawContext as AudioContext;
    if (!audioCtx || !this.busInput) return;
    const now = audioCtx.currentTime;

    if (this.toneFilter) {
      try {
        this.toneFilter.frequency.setTargetAtTime(this.settings.tone, now, 0.015);
      } catch (_) {
        this.toneFilter.frequency.value = this.settings.tone;
      }
    }

    if (this.busMasterGain) {
      try {
        this.busMasterGain.gain.setTargetAtTime(this.settings.masterGain, now, 0.015);
      } catch (_) {
        this.busMasterGain.gain.value = this.settings.masterGain;
      }
    }

    // Dry / Reverb / Delay balance
    const revMix = this.settings.fx.reverbMix;
    const delMix = this.settings.fx.delayMix;

    if (this.dryGain) {
      const dryLevel = Math.max(0.45, 1 - revMix * 0.35 - delMix * 0.2);
      try {
        this.dryGain.gain.setTargetAtTime(dryLevel, now, 0.015);
      } catch (_) {
        this.dryGain.gain.value = dryLevel;
      }
    }

    if (this.reverbSend) {
      try {
        this.reverbSend.gain.setTargetAtTime(revMix, now, 0.02);
      } catch (_) {
        this.reverbSend.gain.value = revMix;
      }
    }

    if (this.reverbConvolver && revMix > 0.005) {
      const decayBucket = Math.round(this.settings.fx.reverbDecay * 10);
      if (decayBucket !== this.lastReverbDecayBucket) {
        this.lastReverbDecayBucket = decayBucket;
        try {
          this.reverbConvolver.buffer = createProceduralReverbIR(audioCtx, this.settings.fx.reverbDecay);
        } catch (_) {}
      }
    }

    if (this.delaySend) {
      try {
        this.delaySend.gain.setTargetAtTime(delMix, now, 0.02);
      } catch (_) {
        this.delaySend.gain.value = delMix;
      }
    }

    if (this.delayFeedback) {
      try {
        this.delayFeedback.gain.setTargetAtTime(this.settings.fx.delayFeedback, now, 0.02);
      } catch (_) {
        this.delayFeedback.gain.value = this.settings.fx.delayFeedback;
      }
    }

    this.applyDelayTimeToBus();
  }

  private ensureNativeBus(audioCtx: AudioContext): GainNode {
    if (this.busInput) return this.busInput;

    const bus = audioCtx.createGain();
    bus.gain.value = 1.0;

    // 1. Filtro Tone (Brillo pasa-bajos)
    let postToneNode: AudioNode = bus;
    if (typeof audioCtx.createBiquadFilter === 'function') {
      const filter = audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = this.settings.tone;
      filter.Q.value = 0.7;
      bus.connect(filter);
      this.toneFilter = filter;
      postToneNode = filter;
    }

    // 2. Sumador Master + Compresor de protección
    const masterGain = audioCtx.createGain();
    masterGain.gain.value = this.settings.masterGain;
    this.busMasterGain = masterGain;

    let finalInput: AudioNode = masterGain;
    if (typeof audioCtx.createDynamicsCompressor === 'function') {
      const comp = audioCtx.createDynamicsCompressor();
      comp.threshold.value = -5;
      comp.knee.value = 12;
      comp.ratio.value = 8;
      comp.attack.value = 0.002;
      comp.release.value = 0.08;
      comp.connect(masterGain);
      this.busCompressor = comp;
      finalInput = comp;
    }

    Tone.connect(masterGain, this.targetNode as unknown as Tone.InputNode);

    // 3. Ruta Dry
    const dry = audioCtx.createGain();
    dry.gain.value = 1.0;
    postToneNode.connect(dry);
    dry.connect(finalInput);
    this.dryGain = dry;

    // 4. Envío paralelo Reverb (ConvolverNode procedural)
    if (typeof audioCtx.createConvolver === 'function') {
      const revSend = audioCtx.createGain();
      revSend.gain.value = this.settings.fx.reverbMix;
      const conv = audioCtx.createConvolver();
      try {
        conv.buffer = createProceduralReverbIR(audioCtx, this.settings.fx.reverbDecay);
        this.lastReverbDecayBucket = Math.round(this.settings.fx.reverbDecay * 10);
      } catch (_) {}
      postToneNode.connect(revSend);
      revSend.connect(conv);
      conv.connect(finalInput);
      this.reverbSend = revSend;
      this.reverbConvolver = conv;
    }

    // 5. Envío paralelo Delay sincronizado al BPM con feedback filtrado
    if (typeof audioCtx.createDelay === 'function') {
      const delSend = audioCtx.createGain();
      delSend.gain.value = this.settings.fx.delayMix;

      const delay = audioCtx.createDelay(2.0);
      delay.delayTime.value = Math.min(
        1.95,
        Math.max(0.04, pianoDelayDivisionToSeconds(this.settings.fx.delayTime, this.currentBpm))
      );

      const fb = audioCtx.createGain();
      fb.gain.value = this.settings.fx.delayFeedback;

      let delayOut: AudioNode = delay;
      if (typeof audioCtx.createBiquadFilter === 'function') {
        const dTone = audioCtx.createBiquadFilter();
        dTone.type = 'lowpass';
        dTone.frequency.value = 3400;
        delay.connect(dTone);
        dTone.connect(fb);
        fb.connect(delay);
        this.delayTone = dTone;
        delayOut = dTone;
      } else {
        delay.connect(fb);
        fb.connect(delay);
      }

      postToneNode.connect(delSend);
      delSend.connect(delay);
      delayOut.connect(finalInput);

      this.delaySend = delSend;
      this.delayNode = delay;
      this.delayFeedback = fb;
    }

    this.busInput = bus;
    this.applySettingsToBus();
    return bus;
  }

  private buildNearestSampleLookup(samples: Array<{ midi: number; buffer: AudioBuffer }>): void {
    this.nearestSampleByMidi.fill(null);
    if (samples.length === 0) return;
    for (let midi = 0; midi < 128; midi++) {
      let best = samples[0];
      let minDist = Math.abs(best.midi - midi);
      for (let i = 1; i < samples.length; i++) {
        const dist = Math.abs(samples[i].midi - midi);
        if (dist < minDist) {
          minDist = dist;
          best = samples[i];
        }
      }
      this.nearestSampleByMidi[midi] = best;
    }
  }

  private indexNativeSamples(buffers: Tone.ToneAudioBuffers): Array<{ midi: number; buffer: AudioBuffer }> {
    const entries: Array<{ midi: number; buffer: AudioBuffer }> = [];
    for (const noteName of Object.keys(PIANO_URLS)) {
      if (!buffers.has(noteName)) continue;
      const toneBuf = buffers.get(noteName);
      const rawBuf = (toneBuf as unknown as { get?: () => AudioBuffer; _buffer?: AudioBuffer })?.get?.()
        || (toneBuf as unknown as { _buffer?: AudioBuffer })?._buffer;
      if (rawBuf && typeof rawBuf.getChannelData === 'function') {
        entries.push({ midi: noteToMidi(noteName), buffer: rawBuf });
      }
    }
    entries.sort((a, b) => a.midi - b.midi);
    return entries;
  }

  public async load(): Promise<boolean> {
    if (this.loaded && (this.useNativePool || this.sampler)) return true;
    if (this.loadPromise) return this.loadPromise;

    this.isLoading = true;
    this.loadPromise = (async () => {
      try {
        let buffers = getSharedPianoBuffers();
        if (!buffers) {
          buffers = await preloadPianoBuffers();
        }

        if (buffers && (buffers as unknown as { loaded?: boolean }).loaded) {
          const audioCtx = Tone.getContext().rawContext as AudioContext;
          const samples = this.indexNativeSamples(buffers);

          if (
            audioCtx &&
            samples.length > 0 &&
            typeof audioCtx.createBufferSource === 'function' &&
            typeof audioCtx.createGain === 'function'
          ) {
            this.nativeSamples = samples;
            this.buildNearestSampleLookup(samples);
            this.ensureNativeBus(audioCtx);
            this.useNativePool = true;
            this.loaded = true;
            this.isLoading = false;
            return true;
          }

          // Fallback Tone.Sampler si no hay contexto nativo directo (ej. entorno de pruebas)
          const bufferMap: Record<string, Tone.ToneAudioBuffer> = {};
          Object.keys(PIANO_URLS).forEach((note) => {
            if (buffers!.has(note)) {
              bufferMap[note] = buffers!.get(note);
            }
          });

          this.sampler = new Tone.Sampler({
            urls: bufferMap,
            onload: () => {
              this.loaded = true;
              this.isLoading = false;
            }
          }).connect(this.targetNode);

          this.loaded = true;
          this.isLoading = false;
          return true;
        }

        // 2. Fallback de carga por URL directa si la precarga global falló
        return new Promise<boolean>((resolve) => {
          this.sampler = new Tone.Sampler({
            urls: PIANO_URLS,
            baseUrl: PIANO_BASE_URL,
            onload: () => {
              this.loaded = true;
              this.isLoading = false;
              resolve(true);
            },
            onerror: (err) => {
              console.warn('[PianoSampler] Fallback por error cargando samples:', err);
              this.loaded = false;
              this.isLoading = false;
              resolve(false);
            }
          }).connect(this.targetNode);
        });
      } catch (e) {
        console.warn('[PianoSampler] Error inicializando sampler:', e);
        this.loaded = false;
        this.isLoading = false;
        return false;
      }
    })();

    return this.loadPromise;
  }

  private findNearestSample(midi: number): { midi: number; buffer: AudioBuffer } {
    const clamped = Math.max(0, Math.min(127, midi | 0));
    const cached = this.nearestSampleByMidi[clamped];
    if (cached) return cached;
    return this.nativeSamples[0];
  }

  private fadeAndDropVoice(victim: NativePianoVoice, audioCtx: AudioContext, atTime?: number): void {
    try {
      const t = atTime !== undefined ? Math.max(audioCtx.currentTime, atTime) : audioCtx.currentTime;
      victim.gain.gain.cancelScheduledValues(t);
      victim.gain.gain.setTargetAtTime(0, t, 0.004);
      victim.src.stop(t + 0.022);
    } catch (_) {}
  }

  private enforceSamePitchCap(midi: number, audioCtx: AudioContext, startAt: number): void {
    let sameCount = 0;
    let oldestIdx = -1;
    let oldestAge = Infinity;
    for (let i = 0; i < this.nativeVoices.length; i++) {
      const v = this.nativeVoices[i];
      if (v.midi === midi) {
        sameCount++;
        if (v.age < oldestAge) {
          oldestAge = v.age;
          oldestIdx = i;
        }
      }
    }
    if (sameCount >= MAX_SAME_PITCH_VOICES && oldestIdx !== -1) {
      const victim = this.nativeVoices.splice(oldestIdx, 1)[0];
      if (victim) {
        this.fadeAndDropVoice(victim, audioCtx, startAt);
      }
    }
  }

  private stealOldestVoiceIfNeeded(audioCtx: AudioContext): void {
    while (this.nativeVoices.length >= MAX_PIANO_VOICES) {
      let victimIdx = 0;
      let victimScore = Infinity;
      for (let i = 0; i < this.nativeVoices.length; i++) {
        const v = this.nativeVoices[i];
        const score = v.released ? v.age - 1_000_000 : v.age;
        if (score < victimScore) {
          victimScore = score;
          victimIdx = i;
        }
      }
      const victim = this.nativeVoices.splice(victimIdx, 1)[0];
      if (victim) {
        this.fadeAndDropVoice(victim, audioCtx);
      }
    }
  }

  private spawnNativeVoice(note: string, durationSec: number | null, time?: number, velocity = 0.8): void {
    const audioCtx = Tone.getContext().rawContext as AudioContext;
    if (!audioCtx || this.nativeSamples.length === 0) return;

    const midi = noteToMidi(note);
    const nearest = this.findNearestSample(midi);
    const playbackRate = Math.pow(2, (midi - nearest.midi) / 12);

    const now = audioCtx.currentTime;
    const startAt = time !== undefined ? Math.max(now, time) : now;

    this.enforceSamePitchCap(midi, audioCtx, startAt);
    this.stealOldestVoiceIfNeeded(audioCtx);

    const activeCount = this.nativeVoices.length;
    const densityHeadroom = activeCount > 8 ? Math.max(0.32, 1 / Math.sqrt(activeCount / 8)) : 1.0;

    // Curva dinámica parametrizada (0.2 = uniforme/pop .. 1.0 = expresivo concierto)
    const clampedVel = Math.max(0.05, Math.min(1.0, velocity));
    const velExp = 0.35 + this.settings.dynamics * 1.35;
    const peakGain = Math.pow(clampedVel, velExp) * densityHeadroom;

    const { attack, decay, sustain, release } = this.settings.envelope;
    const sustainGain = Math.max(0.0001, peakGain * sustain);

    const src = audioCtx.createBufferSource();
    src.buffer = nearest.buffer;
    src.playbackRate.value = playbackRate;

    const gainNode = audioCtx.createGain();
    gainNode.gain.setValueAtTime(0.0001, startAt);
    gainNode.gain.linearRampToValueAtTime(peakGain, startAt + attack);
    if (sustain < 0.995) {
      gainNode.gain.setTargetAtTime(sustainGain, startAt + attack, Math.max(0.02, decay / 3));
    }

    const bus = this.ensureNativeBus(audioCtx);
    src.connect(gainNode);
    gainNode.connect(bus);

    const voice: NativePianoVoice = {
      note,
      midi,
      src,
      gain: gainNode,
      age: ++this.voiceAgeCounter,
      released: false,
      sustainedByPedal: false
    };

    src.start(startAt);

    if (durationSec !== null) {
      if (this.isPedalActive) {
        voice.sustainedByPedal = true;
      } else {
        const denseLoad = activeCount > 40;
        const effRelease = denseLoad ? Math.min(release, 0.22) : release;
        const releaseTau = Math.max(0.015, effRelease / 3.4);
        const tailStop = Math.max(0.08, effRelease * 1.15);
        const relAt = startAt + Math.max(0.02, durationSec);
        gainNode.gain.setTargetAtTime(0, relAt, releaseTau);
        src.stop(relAt + tailStop);
        voice.released = true;
      }
    }

    this.nativeVoices.push(voice);
    src.onended = () => {
      const idx = this.nativeVoices.indexOf(voice);
      if (idx !== -1) this.nativeVoices.splice(idx, 1);
      try {
        src.disconnect();
        gainNode.disconnect();
      } catch (_) {}
    };
  }

  public keyDown({ note, time, velocity = 0.8 }: { note: string; time?: number; velocity?: number }) {
    if (!this.loaded) return;
    if (this.useNativePool) {
      try {
        this.spawnNativeVoice(note, null, time, velocity);
      } catch (err) {
        console.warn('[PianoSampler] Error en keyDown:', err);
      }
      return;
    }
    if (!this.sampler) return;
    try {
      this.sampler.triggerAttack(note, time, velocity);
    } catch (_) {}
  }

  public keyUp({ note, time }: { note: string; time?: number }) {
    if (!this.loaded) return;
    if (this.useNativePool) {
      const audioCtx = Tone.getContext().rawContext as AudioContext;
      const now = audioCtx ? audioCtx.currentTime : 0;
      const relAt = time !== undefined ? Math.max(now, time) : now;
      const release = this.settings.envelope.release;
      const releaseTau = Math.max(0.015, release / 3.4);
      const tailStop = Math.max(0.1, release * 1.2);

      for (let i = 0; i < this.nativeVoices.length; i++) {
        const v = this.nativeVoices[i];
        if (!v.released && v.note === note) {
          if (this.isPedalActive) {
            v.sustainedByPedal = true;
          } else {
            try {
              v.gain.gain.cancelScheduledValues(relAt);
              v.gain.gain.setTargetAtTime(0, relAt, releaseTau);
              v.src.stop(relAt + tailStop);
              v.released = true;
            } catch (_) {}
          }
        }
      }
      return;
    }
    if (!this.sampler || this.isPedalActive) return;
    try {
      this.sampler.triggerRelease(note, time);
    } catch (_) {}
  }

  public triggerAttackRelease(note: string | string[], duration: number | string, time?: number, velocity = 0.8) {
    if (!this.loaded) return;
    const durSec = typeof duration === 'number' ? duration : Tone.Time(duration).toSeconds();

    if (this.useNativePool) {
      try {
        if (Array.isArray(note)) {
          for (let i = 0; i < note.length; i++) {
            this.spawnNativeVoice(note[i], durSec, time, velocity);
          }
        } else {
          this.spawnNativeVoice(note, durSec, time, velocity);
        }
      } catch (err) {
        console.warn('[PianoSampler] Error en triggerAttackRelease:', err);
      }
      return;
    }

    if (!this.sampler) return;
    try {
      const actualDur = this.isPedalActive ? Math.max(durSec, 2.5) : durSec;
      this.sampler.triggerAttackRelease(note, actualDur, time, velocity);
    } catch (_) {}
  }

  public stopAll() {
    if (!this.loaded) return;
    if (this.useNativePool) {
      const audioCtx = Tone.getContext().rawContext as AudioContext;
      const now = audioCtx ? audioCtx.currentTime : 0;
      const voices = this.nativeVoices.splice(0, this.nativeVoices.length);
      for (let i = 0; i < voices.length; i++) {
        const v = voices[i];
        try {
          v.gain.gain.cancelScheduledValues(now);
          v.gain.gain.setTargetAtTime(0, now, 0.008);
          v.src.stop(now + 0.04);
        } catch (_) {}
      }
      return;
    }
    if (!this.sampler) return;
    try {
      this.sampler.releaseAll();
    } catch (_) {}
  }

  public pedalDown(_options?: { time?: number }) {
    this.isPedalActive = true;
  }

  public pedalUp(options?: { time?: number }) {
    this.isPedalActive = false;
    if (this.useNativePool) {
      const audioCtx = Tone.getContext().rawContext as AudioContext;
      const now = audioCtx ? audioCtx.currentTime : 0;
      const relAt = options?.time !== undefined ? Math.max(now, options.time) : now;
      const release = this.settings.envelope.release;
      const releaseTau = Math.max(0.015, release / 3.4);
      const tailStop = Math.max(0.1, release * 1.2);
      for (let i = 0; i < this.nativeVoices.length; i++) {
        const v = this.nativeVoices[i];
        if (v.sustainedByPedal && !v.released) {
          v.sustainedByPedal = false;
          v.released = true;
          try {
            v.gain.gain.setTargetAtTime(0, relAt, releaseTau);
            v.src.stop(relAt + tailStop);
          } catch (_) {}
        }
      }
      return;
    }
    if (this.sampler && this.loaded) {
      try {
        const t = options?.time !== undefined ? options.time : Tone.now();
        this.sampler.releaseAll(t);
      } catch (_) {}
    }
  }

  public dispose() {
    this.stopAll();
    this.nativeSamples = [];
    this.nearestSampleByMidi.fill(null);
    this.useNativePool = false;

    const nodes: Array<AudioNode | null> = [
      this.busInput,
      this.toneFilter,
      this.dryGain,
      this.reverbSend,
      this.reverbConvolver,
      this.delaySend,
      this.delayNode,
      this.delayFeedback,
      this.delayTone,
      this.busCompressor,
      this.busMasterGain
    ];
    nodes.forEach((n) => {
      if (n) {
        try { n.disconnect(); } catch (_) {}
      }
    });

    this.busInput = null;
    this.toneFilter = null;
    this.dryGain = null;
    this.reverbSend = null;
    this.reverbConvolver = null;
    this.delaySend = null;
    this.delayNode = null;
    this.delayFeedback = null;
    this.delayTone = null;
    this.busCompressor = null;
    this.busMasterGain = null;

    if (this.sampler) {
      try {
        this.sampler.dispose();
      } catch (_) {}
      this.sampler = null;
    }
    this.loaded = false;
    this.isLoading = false;
  }
}
