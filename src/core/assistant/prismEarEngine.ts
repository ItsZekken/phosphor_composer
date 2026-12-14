/**
 * src/core/assistant/prismEarEngine.ts
 * Orquestador lazy del Oído Prisma (AudioBuffer -> WebWorker -> Tonalidad, Armonía, Notas y Drums).
 * Se carga dinámicamente solo cuando el usuario abre el Prisma sobre un clip en TRACKS.
 */

import { audioBufferRegistry } from '../audio/audioBufferRegistry';
import { getEffectiveClipPlaybackRate } from '../audio/audioClipDsp';
import {
  prepareMonoForAnalysis,
  analyzeAudioChromaCore,
  extractNotesFromAudioCore,
  extractDrumsFromAudioCore
} from './prismEarCore';
import type { AudioClip, NoteClass, ScaleType } from '../../utils/typeDefinitions';
import type {
  AudioPrismAnalysis,
  AudioToDrumsResult,
  ExtractedAudioNote
} from './types';
import type { PrismEarWorkerRequest, PrismEarWorkerResponse } from '../../workers/prismEarWorker';

let workerInstance: Worker | null = null;
let reqSeq = 0;
const pending = new Map<string, { resolve: (val: unknown) => void; reject: (err: Error) => void }>();

function getPrismWorker(): Worker | null {
  if (workerInstance) return workerInstance;
  if (typeof Worker === 'undefined') return null;
  try {
    const w = new Worker(new URL('../../workers/prismEarWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<PrismEarWorkerResponse>) => {
      const msg = e.data;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.kind === 'error') {
        entry.reject(new Error(msg.error));
      } else {
        entry.resolve(msg.result);
      }
    };
    w.onerror = (err) => {
      console.warn('[PrismEar] Worker error, usando fallback síncrono:', err);
      for (const [, p] of pending) p.reject(new Error('PrismEar worker error'));
      pending.clear();
      workerInstance = null;
    };
    workerInstance = w;
    return w;
  } catch {
    return null;
  }
}

/**
 * Extrae el segmento mono recortado del AudioBuffer correspondiente al AudioClip.
 */
function extractClipMonoSlice(clip: AudioClip): { samples: Float32Array<ArrayBuffer>; sampleRate: number } | null {
  const buf = audioBufferRegistry.getBuffer(clip.bufferId);
  if (!buf || buf.length === 0) return null;

  const sr = buf.sampleRate;
  const startSample = Math.max(0, Math.min(buf.length - 1, Math.floor((clip.sourceOffsetSeconds || 0) * sr)));
  const rawDurSamples = clip.durationSeconds > 0
    ? Math.floor(clip.durationSeconds * sr)
    : buf.length - startSample;
  const endSample = Math.min(buf.length, startSample + Math.max(1, rawDurSamples));
  const len = Math.max(1, endSample - startSample);

  const mono = new Float32Array(new ArrayBuffer(len * 4));
  const numCh = buf.numberOfChannels;
  if (numCh === 1) {
    mono.set(buf.getChannelData(0).subarray(startSample, endSample));
  } else {
    const ch0 = buf.getChannelData(0);
    const ch1 = buf.getChannelData(1);
    for (let i = 0; i < len; i++) {
      mono[i] = 0.5 * (ch0[startSample + i] + ch1[startSample + i]);
    }
  }

  return { samples: mono, sampleRate: sr };
}

function dispatchToWorker<T>(req: PrismEarWorkerRequest, transferBuffer: ArrayBuffer): Promise<T> {
  const w = getPrismWorker();
  if (!w) {
    // Fallback síncrono seguro
    const { mono, sampleRate } = prepareMonoForAnalysis(req.samples, req.sampleRate, {
      reversed: req.reversed
    });
    if (req.kind === 'analyze-chroma') {
      return Promise.resolve(analyzeAudioChromaCore({
        mono,
        sampleRate,
        bpm: req.bpm,
        beatsPerMeasure: req.beatsPerMeasure,
        clipStartBeat: req.clipStartBeat,
        playbackRate: req.playbackRate,
        pitchSemitones: req.pitchSemitones
      }) as T);
    }
    if (req.kind === 'extract-notes') {
      return Promise.resolve(extractNotesFromAudioCore({
        mono,
        sampleRate,
        bpm: req.bpm,
        clipStartBeat: req.clipStartBeat,
        playbackRate: req.playbackRate,
        pitchSemitones: req.pitchSemitones,
        snapToScale: req.snapToScale,
        key: req.key,
        scale: req.scale
      }) as T);
    }
    return Promise.resolve(extractDrumsFromAudioCore({
      mono,
      sampleRate,
      bpm: req.bpm,
      beatsPerMeasure: req.beatsPerMeasure,
      patternLength: req.patternLength,
      playbackRate: req.playbackRate
    }) as T);
  }

  return new Promise<T>((resolve, reject) => {
    pending.set(req.id, { resolve: resolve as (v: unknown) => void, reject });
    w.postMessage(req, [transferBuffer]);
  });
}

export async function analyzeClipWithPrism(
  clip: AudioClip,
  projectBpm: number,
  beatsPerMeasure: number
): Promise<AudioPrismAnalysis | null> {
  const slice = extractClipMonoSlice(clip);
  if (!slice) return null;

  const playbackRate = getEffectiveClipPlaybackRate(clip, projectBpm);
  const id = `prism-ch-${++reqSeq}`;
  return dispatchToWorker<AudioPrismAnalysis>(
    {
      id,
      kind: 'analyze-chroma',
      samples: slice.samples,
      sampleRate: slice.sampleRate,
      reversed: Boolean(clip.reversed),
      bpm: projectBpm,
      beatsPerMeasure,
      clipStartBeat: clip.startBeat,
      playbackRate,
      pitchSemitones: clip.pitchSemitones ?? 0
    },
    slice.samples.buffer
  );
}

export async function extractClipNotesWithPrism(
  clip: AudioClip,
  projectBpm: number,
  options?: { snapToScale?: boolean; key?: NoteClass; scale?: ScaleType }
): Promise<ExtractedAudioNote[]> {
  const slice = extractClipMonoSlice(clip);
  if (!slice) return [];

  const playbackRate = getEffectiveClipPlaybackRate(clip, projectBpm);
  const id = `prism-nt-${++reqSeq}`;
  return dispatchToWorker<ExtractedAudioNote[]>(
    {
      id,
      kind: 'extract-notes',
      samples: slice.samples,
      sampleRate: slice.sampleRate,
      reversed: Boolean(clip.reversed),
      bpm: projectBpm,
      clipStartBeat: clip.startBeat,
      playbackRate,
      pitchSemitones: clip.pitchSemitones ?? 0,
      snapToScale: options?.snapToScale ?? false,
      key: options?.key,
      scale: options?.scale
    },
    slice.samples.buffer
  );
}

export async function extractClipDrumsWithPrism(
  clip: AudioClip,
  projectBpm: number,
  beatsPerMeasure: number,
  patternLength: number
): Promise<AudioToDrumsResult | null> {
  const slice = extractClipMonoSlice(clip);
  if (!slice) return null;

  const playbackRate = getEffectiveClipPlaybackRate(clip, projectBpm);
  const id = `prism-dr-${++reqSeq}`;
  return dispatchToWorker<AudioToDrumsResult>(
    {
      id,
      kind: 'extract-drums',
      samples: slice.samples,
      sampleRate: slice.sampleRate,
      reversed: Boolean(clip.reversed),
      bpm: projectBpm,
      beatsPerMeasure,
      patternLength,
      playbackRate
    },
    slice.samples.buffer
  );
}
