/**
 * src/workers/prismEarWorker.ts
 * WebWorker dedicado (carga lazy) para análisis de audio DSP sin bloquear el hilo de UI.
 */

import {
  prepareMonoForAnalysis,
  analyzeAudioChromaCore,
  extractNotesFromAudioCore,
  extractDrumsFromAudioCore
} from '../core/assistant/prismEarCore';
import type { NoteClass, ScaleType } from '../utils/typeDefinitions';
import type {
  AudioPrismAnalysis,
  AudioToDrumsResult,
  ExtractedAudioNote
} from '../core/assistant/types';

export type PrismEarWorkerRequest =
  | {
      id: string;
      kind: 'analyze-chroma';
      samples: Float32Array;
      sampleRate: number;
      reversed?: boolean;
      bpm: number;
      beatsPerMeasure: number;
      clipStartBeat: number;
      playbackRate?: number;
      pitchSemitones?: number;
    }
  | {
      id: string;
      kind: 'extract-notes';
      samples: Float32Array;
      sampleRate: number;
      reversed?: boolean;
      bpm: number;
      clipStartBeat: number;
      playbackRate?: number;
      pitchSemitones?: number;
      snapToScale?: boolean;
      key?: NoteClass;
      scale?: ScaleType;
    }
  | {
      id: string;
      kind: 'extract-drums';
      samples: Float32Array;
      sampleRate: number;
      reversed?: boolean;
      bpm: number;
      beatsPerMeasure: number;
      patternLength: number;
      playbackRate?: number;
    };

export type PrismEarWorkerResponse =
  | { id: string; kind: 'analyze-chroma'; result: AudioPrismAnalysis }
  | { id: string; kind: 'extract-notes'; result: ExtractedAudioNote[] }
  | { id: string; kind: 'extract-drums'; result: AudioToDrumsResult }
  | { id: string; kind: 'error'; error: string };

self.onmessage = (e: MessageEvent<PrismEarWorkerRequest>) => {
  const req = e.data;
  try {
    const { mono, sampleRate } = prepareMonoForAnalysis(req.samples, req.sampleRate, {
      reversed: req.reversed
    });

    if (req.kind === 'analyze-chroma') {
      const result = analyzeAudioChromaCore({
        mono,
        sampleRate,
        bpm: req.bpm,
        beatsPerMeasure: req.beatsPerMeasure,
        clipStartBeat: req.clipStartBeat,
        playbackRate: req.playbackRate,
        pitchSemitones: req.pitchSemitones
      });
      self.postMessage({ id: req.id, kind: 'analyze-chroma', result } satisfies PrismEarWorkerResponse);
      return;
    }

    if (req.kind === 'extract-notes') {
      const result = extractNotesFromAudioCore({
        mono,
        sampleRate,
        bpm: req.bpm,
        clipStartBeat: req.clipStartBeat,
        playbackRate: req.playbackRate,
        pitchSemitones: req.pitchSemitones,
        snapToScale: req.snapToScale,
        key: req.key,
        scale: req.scale
      });
      self.postMessage({ id: req.id, kind: 'extract-notes', result } satisfies PrismEarWorkerResponse);
      return;
    }

    if (req.kind === 'extract-drums') {
      const result = extractDrumsFromAudioCore({
        mono,
        sampleRate,
        bpm: req.bpm,
        beatsPerMeasure: req.beatsPerMeasure,
        patternLength: req.patternLength,
        playbackRate: req.playbackRate
      });
      self.postMessage({ id: req.id, kind: 'extract-drums', result } satisfies PrismEarWorkerResponse);
      return;
    }
  } catch (err) {
    self.postMessage({
      id: req.id,
      kind: 'error',
      error: err instanceof Error ? err.message : String(err)
    } satisfies PrismEarWorkerResponse);
  }
};
