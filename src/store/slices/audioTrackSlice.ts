/**
 * audioTrackSlice.ts
 * Slice de Zustand para la estación de trabajo de pistas multitrack y clips de audio no destructivos (DAW).
 * Incluye detección/sincronización de BPM (Warp), Fit-to-Bars, Normalización, Recorte de silencio,
 * Reverse no destructivo, Pitch Shift, Fades interactivos, duplicado de pistas y herramientas Cursor/Cuchilla.
 */

import type { StateCreator } from 'zustand';
import type { SongStore } from '../types';
import type {
  AudioTrack,
  AudioClip,
  AudioSnapGrid,
  AudioToolMode,
  AudioTracksTimelineViewport
} from '../../utils/typeDefinitions';
import { generateId } from '../../utils/idGenerator';
import { createTempoMap } from '../../core/music';
import { audioRecorder } from '../../core/audio/engine/AudioRecorder';
import { audioBufferRegistry } from '../../core/audio/audioBufferRegistry';
import {
  clamp,
  detectAudioBpm,
  findLeadingSilenceSeconds,
  getClipPeakMetrics,
  getEffectiveClipDurationBeats,
  getEffectiveClipDurationSeconds,
  getEffectiveClipPlaybackRate,
  MAX_CLIP_BPM,
  MAX_CLIP_PITCH_ST,
  MAX_CLIP_RATE,
  MIN_CLIP_BPM,
  MIN_CLIP_PITCH_ST,
  MIN_CLIP_RATE
} from '../../core/audio/audioClipDsp';
import { notify } from '../../core/ui/toastBus';

export const TRACK_COLORS = [
  '#e5a93c', // Ámbar Phosphor
  '#38bdf8', // Celeste Cyan
  '#a855f7', // Púrpura Neón
  '#22c55e', // Verde Esmeralda
  '#f43f5e', // Carmesí
  '#eab308', // Oro
  '#14b8a6', // Turquesa
  '#fb923c'  // Naranja Analógico
];

export const DEFAULT_AUDIO_TRACKS: AudioTrack[] = [
  {
    id: 'audio_track_1',
    name: 'Audio 1',
    color: TRACK_COLORS[0],
    volume: 0, // 0 dB (ganancia unitaria)
    pan: 0,
    muted: false,
    solo: false,
    isArmed: false,
    inputMonitoring: false
  }
];

export interface AudioTrackState {
  audioTracks: AudioTrack[];
  audioClips: AudioClip[];
  selectedClipIds: string[];
  selectedTrackId: string | null;
  armedTrackId: string | null;
  isRecordingAudio: boolean;
  recordingRms: number;
  audioSnapGrid: AudioSnapGrid;
  audioToolMode: AudioToolMode;
  audioAutoFollow: boolean;
  audioTrackCompact: boolean;
  audioTimelineViewport: AudioTracksTimelineViewport;
  audioLatencyCalibrationMs: number;
  isLatencyModalOpen: boolean;
}

export interface AudioTrackActions {
  addAudioTrack: (name?: string, color?: string) => string;
  removeAudioTrack: (id: string) => void;
  duplicateAudioTrack: (id: string) => string | null;
  cycleAudioTrackColor: (id: string) => void;
  updateAudioTrack: (id: string, updates: Partial<AudioTrack>) => void;
  setSelectedTrackId: (id: string | null) => void;
  addAudioClip: (clip: AudioClip) => void;
  removeAudioClip: (id: string) => void;
  updateAudioClip: (id: string, updates: Partial<AudioClip>) => void;
  splitAudioClip: (clipId: string, splitBeat: number) => void;
  duplicateAudioClip: (id: string) => string | null;
  cloneAudioClipAt: (clipId: string, targetTrackId: string, startBeat: number) => string | null;
  toggleClipMute: (id: string) => void;
  setClipGain: (id: string, gain: number) => void;
  setClipFade: (id: string, fadeInSeconds: number, fadeOutSeconds: number) => void;
  setClipPitch: (id: string, semitones: number) => void;
  toggleClipReverse: (id: string) => void;
  detectClipBpm: (id: string, silent?: boolean) => number | null;
  setClipDetectedBpm: (id: string, bpm: number) => void;
  toggleClipWarp: (id: string, enabled?: boolean) => void;
  toggleClipPreservePitch: (id: string) => void;
  applyClipBpmToProject: (id: string) => void;
  fitClipToBars: (id: string, bars: number) => void;
  normalizeClip: (id: string, targetPeakDb?: number) => void;
  trimClipLeadingSilence: (id: string) => void;
  resetClipTransforms: (id: string) => void;
  moveClipToTrack: (clipId: string, targetTrackId: string, newStartBeat?: number) => void;
  selectClip: (id: string, multi?: boolean) => void;
  selectClips: (ids: string[]) => void;
  clearClipSelection: () => void;
  setArmedTrackId: (id: string | null) => void;
  setIsRecordingAudio: (isRecording: boolean) => void;
  setRecordingRms: (rms: number) => void;
  setAudioSnapGrid: (grid: AudioSnapGrid) => void;
  setAudioToolMode: (mode: AudioToolMode) => void;
  setAudioAutoFollow: (enabled: boolean) => void;
  setAudioTrackCompact: (compact: boolean) => void;
  setAudioTimelineViewport: (viewport: Partial<AudioTracksTimelineViewport>) => void;
  setAudioLatencyCalibrationMs: (ms: number) => void;
  setIsLatencyModalOpen: (open: boolean) => void;
  startAudioRecording: () => Promise<boolean>;
  stopAudioRecording: () => Promise<void>;
}

export const initialAudioTrackState: AudioTrackState = {
  audioTracks: DEFAULT_AUDIO_TRACKS,
  audioClips: [],
  selectedClipIds: [],
  selectedTrackId: 'audio_track_1',
  armedTrackId: null,
  isRecordingAudio: false,
  recordingRms: 0,
  audioSnapGrid: 'beat',
  audioToolMode: 'select',
  audioAutoFollow: true,
  audioTrackCompact: false,
  audioTimelineViewport: { scrollLeft: 0, zoomLevel: 60 },
  audioLatencyCalibrationMs: 20, // Calibración por defecto razonable (20 ms)
  isLatencyModalOpen: false
};

export const createAudioTrackSlice: StateCreator<
  SongStore,
  [],
  [],
  AudioTrackState & AudioTrackActions
> = (set, get) => ({
  ...initialAudioTrackState,

  addAudioTrack: (name, color) => {
    const state = get();
    const index = state.audioTracks.length;
    const id = `audio_track_${generateId()}`;
    const newTrack: AudioTrack = {
      id,
      name: name || `Audio ${index + 1}`,
      color: color || TRACK_COLORS[index % TRACK_COLORS.length],
      volume: 0, // 0 dB
      pan: 0,
      muted: false,
      solo: false,
      isArmed: false,
      inputMonitoring: false
    };

    set({
      audioTracks: [...state.audioTracks, newTrack],
      selectedTrackId: id,
      selectedPlaylistTrack: { kind: 'audio', trackId: id }
    });
    return id;
  },

  removeAudioTrack: (id) => {
    set((state) => {
      const remainingTracks = state.audioTracks.filter((t) => t.id !== id);
      const removedClipIds = new Set(state.audioClips.filter((c) => c.trackId === id).map((c) => c.id));
      const nextSelected = state.selectedTrackId === id
        ? (remainingTracks[0]?.id || null)
        : state.selectedTrackId;

      return {
        audioTracks: remainingTracks,
        audioClips: state.audioClips.filter((c) => c.trackId !== id),
        selectedClipIds: state.selectedClipIds.filter((cid) => !removedClipIds.has(cid)),
        armedTrackId: state.armedTrackId === id ? null : state.armedTrackId,
        selectedTrackId: nextSelected
      };
    });
  },

  duplicateAudioTrack: (id) => {
    const state = get();
    const sourceTrack = state.audioTracks.find((t) => t.id === id);
    if (!sourceTrack) return null;

    const newTrackId = `audio_track_${generateId()}`;
    const nextColorIdx = (TRACK_COLORS.indexOf(sourceTrack.color) + 1) % TRACK_COLORS.length;
    const newTrack: AudioTrack = {
      ...sourceTrack,
      id: newTrackId,
      name: `${sourceTrack.name} (copia)`,
      color: TRACK_COLORS[nextColorIdx >= 0 ? nextColorIdx : 0],
      isArmed: false,
      solo: false
    };

    const trackIdx = state.audioTracks.findIndex((t) => t.id === id);
    const nextTracks = [...state.audioTracks];
    nextTracks.splice(trackIdx + 1, 0, newTrack);

    const clonedClips: AudioClip[] = state.audioClips
      .filter((c) => c.trackId === id)
      .map((c) => ({
        ...c,
        id: `clip_${generateId()}`,
        trackId: newTrackId
      }));

    set({
      audioTracks: nextTracks,
      audioClips: [...state.audioClips, ...clonedClips],
      selectedTrackId: newTrackId
    });
    notify.info(`Pista duplicada: ${newTrack.name}`);
    return newTrackId;
  },

  cycleAudioTrackColor: (id) => {
    set((state) => ({
      audioTracks: state.audioTracks.map((t) => {
        if (t.id !== id) return t;
        const idx = TRACK_COLORS.indexOf(t.color);
        const nextColor = TRACK_COLORS[(idx + 1) % TRACK_COLORS.length];
        return { ...t, color: nextColor };
      })
    }));
  },

  updateAudioTrack: (id, updates) => {
    set((state) => ({
      audioTracks: state.audioTracks.map((t) => (t.id === id ? { ...t, ...updates } : t))
    }));
  },

  setSelectedTrackId: (id) => {
    set((state) => ({
      selectedTrackId: id,
      ...(id
        ? { selectedPlaylistTrack: { kind: 'audio' as const, trackId: id } }
        : { selectedPlaylistTrack: state.selectedPlaylistTrack })
    }));
  },

  addAudioClip: (clip) => {
    set((state) => ({
      audioClips: [...state.audioClips, clip]
    }));
  },

  removeAudioClip: (id) => {
    set((state) => ({
      audioClips: state.audioClips.filter((c) => c.id !== id),
      selectedClipIds: state.selectedClipIds.filter((cid) => cid !== id)
    }));
  },

  updateAudioClip: (id, updates) => {
    set((state) => ({
      audioClips: state.audioClips.map((c) => (c.id === id ? { ...c, ...updates } : c))
    }));
  },

  /**
   * Corte no destructivo (Split): divide un clip en dos en el compás especificado sin duplicar buffers.
   * Respeta con exactitud el Warp BPM, playbackRate manual y modo Reverse.
   */
  splitAudioClip: (clipId, splitBeat) => {
    const state = get();
    const clip = state.audioClips.find((c) => c.id === clipId);
    if (!clip) return;

    const projectBpm = state.bpm || 120;
    const tempoMap = createTempoMap(projectBpm, state.tempoMarkers);
    const clipStartSec = tempoMap.beatToSeconds(clip.startBeat);
    const splitSec = tempoMap.beatToSeconds(splitBeat);
    const deltaTimelineSec = splitSec - clipStartSec;

    const effectiveRate = getEffectiveClipPlaybackRate(clip, projectBpm);
    const totalTimelineSec = getEffectiveClipDurationSeconds(clip, projectBpm);

    // Verificar que el corte cae estrictamente dentro del cuerpo visible del clip
    if (deltaTimelineSec <= 0.02 || deltaTimelineSec >= totalTimelineSec - 0.02) {
      return;
    }

    const deltaSourceSec = deltaTimelineSec * effectiveRate;
    const rightSourceSec = Math.max(0.01, clip.durationSeconds - deltaSourceSec);

    // En modo invertido, la primera porción reproducida proviene del tramo final del buffer fuente
    const leftOffset = clip.reversed
      ? clip.sourceOffsetSeconds + rightSourceSec
      : clip.sourceOffsetSeconds;
    const rightOffset = clip.reversed
      ? clip.sourceOffsetSeconds
      : clip.sourceOffsetSeconds + deltaSourceSec;

    const updatedLeftClip: AudioClip = {
      ...clip,
      sourceOffsetSeconds: leftOffset,
      durationSeconds: deltaSourceSec,
      fadeOutSeconds: 0.005
    };

    const newRightClip: AudioClip = {
      ...clip,
      id: `clip_${generateId()}`,
      name: clip.name.endsWith('(corte)') ? clip.name : `${clip.name} (corte)`,
      startBeat: splitBeat,
      sourceOffsetSeconds: rightOffset,
      durationSeconds: rightSourceSec,
      fadeInSeconds: 0.005,
      fadeOutSeconds: clip.fadeOutSeconds
    };

    set({
      audioClips: state.audioClips.map((c) => (c.id === clipId ? updatedLeftClip : c)).concat(newRightClip),
      selectedClipIds: [newRightClip.id]
    });
  },

  duplicateAudioClip: (id) => {
    const state = get();
    const clip = state.audioClips.find((c) => c.id === id);
    if (!clip) return null;

    const clipDurationBeats = getEffectiveClipDurationBeats(clip, state.bpm || 120);
    const newStartBeat = Math.round((clip.startBeat + clipDurationBeats) * 1000) / 1000;

    const newClip: AudioClip = {
      ...clip,
      id: `clip_${generateId()}`,
      name: clip.name.endsWith('(copia)') ? clip.name : `${clip.name} (copia)`,
      startBeat: newStartBeat
    };

    set({
      audioClips: [...state.audioClips, newClip],
      selectedClipIds: [newClip.id]
    });
    return newClip.id;
  },

  cloneAudioClipAt: (clipId, targetTrackId, startBeat) => {
    const state = get();
    const clip = state.audioClips.find((c) => c.id === clipId);
    if (!clip) return null;

    const newClip: AudioClip = {
      ...clip,
      id: `clip_${generateId()}`,
      trackId: targetTrackId,
      startBeat: Math.max(0, startBeat)
    };

    set({
      audioClips: [...state.audioClips, newClip],
      selectedClipIds: [newClip.id]
    });
    return newClip.id;
  },

  toggleClipMute: (id) => {
    set((state) => ({
      audioClips: state.audioClips.map((c) => (c.id === id ? { ...c, isMuted: !c.isMuted } : c))
    }));
  },

  setClipGain: (id, gain) => {
    set((state) => ({
      audioClips: state.audioClips.map((c) =>
        c.id === id ? { ...c, gain: clamp(gain, 0, 4.0) } : c
      )
    }));
  },

  setClipFade: (id, fadeInSeconds, fadeOutSeconds) => {
    set((state) => ({
      audioClips: state.audioClips.map((c) => {
        if (c.id !== id) return c;
        const timelineDur = getEffectiveClipDurationSeconds(c, state.bpm || 120);
        const maxFade = Math.max(0.005, timelineDur * 0.49);
        return {
          ...c,
          fadeInSeconds: clamp(fadeInSeconds, 0.003, maxFade),
          fadeOutSeconds: clamp(fadeOutSeconds, 0.003, maxFade)
        };
      })
    }));
  },

  setClipPitch: (id, semitones) => {
    const clamped = Math.round(clamp(semitones, MIN_CLIP_PITCH_ST, MAX_CLIP_PITCH_ST));
    set((state) => ({
      audioClips: state.audioClips.map((c) =>
        c.id === id ? { ...c, pitchSemitones: clamped } : c
      )
    }));
  },

  toggleClipReverse: (id) => {
    set((state) => ({
      audioClips: state.audioClips.map((c) =>
        c.id === id ? { ...c, reversed: !c.reversed } : c
      )
    }));
  },

  detectClipBpm: (id, silent = false) => {
    const state = get();
    const clip = state.audioClips.find((c) => c.id === id);
    if (!clip) return null;

    const buffer = audioBufferRegistry.getBuffer(clip.bufferId);
    if (!buffer) {
      if (!silent) notify.warning('Buffer de audio aún cargando');
      return null;
    }

    const result = detectAudioBpm(buffer);
    set((s) => ({
      audioClips: s.audioClips.map((c) =>
        c.id === id
          ? {
              ...c,
              detectedBpm: result.bpm,
              detectedBpmConfidence: result.confidence
            }
          : c
      )
    }));

    if (!silent) {
      const confPct = Math.round(result.confidence * 100);
      notify.info(
        `BPM detectado: ${result.bpm} BPM`,
        `${clip.name} · confianza ${confPct}%`
      );
    }
    return result.bpm;
  },

  setClipDetectedBpm: (id, bpm) => {
    const safeBpm = Math.round(clamp(bpm, MIN_CLIP_BPM, MAX_CLIP_BPM) * 10) / 10;
    set((state) => ({
      audioClips: state.audioClips.map((c) =>
        c.id === id ? { ...c, detectedBpm: safeBpm } : c
      )
    }));
  },

  toggleClipWarp: (id, enabled) => {
    const state = get();
    const clip = state.audioClips.find((c) => c.id === id);
    if (!clip) return;

    const nextEnabled = enabled !== undefined ? enabled : !clip.warpToProjectBpm;
    let detectedBpm = clip.detectedBpm;
    let detectedConfidence = clip.detectedBpmConfidence;

    if (nextEnabled && (!detectedBpm || detectedBpm < MIN_CLIP_BPM)) {
      const buffer = audioBufferRegistry.getBuffer(clip.bufferId);
      if (buffer) {
        const res = detectAudioBpm(buffer);
        detectedBpm = res.bpm;
        detectedConfidence = res.confidence;
      } else {
        detectedBpm = state.bpm || 120;
      }
    }

    set((s) => ({
      audioClips: s.audioClips.map((c) =>
        c.id === id
          ? {
              ...c,
              warpToProjectBpm: nextEnabled,
              detectedBpm,
              detectedBpmConfidence: detectedConfidence,
              preservePitch: c.preservePitch ?? true
            }
          : c
      )
    }));

    if (nextEnabled && detectedBpm) {
      notify.success(
        `Warp BPM activado (${detectedBpm} → ${state.bpm} BPM)`,
        clip.name
      );
    }
  },

  toggleClipPreservePitch: (id) => {
    set((state) => ({
      audioClips: state.audioClips.map((c) =>
        c.id === id ? { ...c, preservePitch: !(c.preservePitch ?? true) } : c
      )
    }));
  },

  applyClipBpmToProject: (id) => {
    const state = get();
    const clip = state.audioClips.find((c) => c.id === id);
    if (!clip) return;

    let clipBpm = clip.detectedBpm;
    if (!clipBpm || clipBpm < MIN_CLIP_BPM) {
      const detected = get().detectClipBpm(id, true);
      if (!detected) return;
      clipBpm = detected;
    }

    const roundedProjectBpm = Math.max(15, Math.min(999, Math.round(clipBpm)));
    state.setBpm(roundedProjectBpm);
    // Ajustar el clip a velocidad 1.0x sincronizada al nuevo BPM del proyecto
    set((s) => ({
      audioClips: s.audioClips.map((c) =>
        c.id === id
          ? {
              ...c,
              detectedBpm: roundedProjectBpm,
              playbackRate: 1.0,
              warpToProjectBpm: true
            }
          : c
      )
    }));

    notify.success(
      `Tempo del proyecto ajustado a ${roundedProjectBpm} BPM`,
      `Sincronizado desde "${clip.name}"`
    );
  },

  fitClipToBars: (id, bars) => {
    const state = get();
    const clip = state.audioClips.find((c) => c.id === id);
    if (!clip || bars <= 0 || clip.durationSeconds <= 0.05) return;

    const beatsPerMeasure = state.timeSignature === '3/4' ? 3 : state.timeSignature === '6/8' ? 6 : 4;
    const targetBeats = bars * beatsPerMeasure;
    const impliedOriginalBpm = (targetBeats * 60) / clip.durationSeconds;

    // Si el BPM implícito cae dentro del rango de Warp, guardar como detectedBpm + warpToProjectBpm
    // para que el clip siga clavado a N compases aunque luego cambie el BPM del proyecto.
    if (impliedOriginalBpm >= MIN_CLIP_BPM && impliedOriginalBpm <= MAX_CLIP_BPM) {
      const cleanBpm = Math.round(impliedOriginalBpm * 10) / 10;
      set((s) => ({
        audioClips: s.audioClips.map((c) =>
          c.id === id
            ? {
                ...c,
                detectedBpm: cleanBpm,
                warpToProjectBpm: true,
                playbackRate: 1.0,
                preservePitch: c.preservePitch ?? true
              }
            : c
        )
      }));
    } else {
      const projectBpm = state.bpm || 120;
      const targetSec = targetBeats / (projectBpm / 60);
      const rate = clamp(clip.durationSeconds / targetSec, MIN_CLIP_RATE, MAX_CLIP_RATE);
      set((s) => ({
        audioClips: s.audioClips.map((c) =>
          c.id === id
            ? {
                ...c,
                warpToProjectBpm: false,
                playbackRate: Math.round(rate * 1000) / 1000,
                preservePitch: c.preservePitch ?? true
              }
            : c
        )
      }));
    }

    notify.success(
      `Clip ajustado a ${bars} ${bars === 1 ? 'compás' : 'compases'}`,
      clip.name
    );
  },

  normalizeClip: (id, targetPeakDb = -1.0) => {
    const state = get();
    const clip = state.audioClips.find((c) => c.id === id);
    if (!clip) return;

    const buffer = audioBufferRegistry.getBuffer(clip.bufferId);
    if (!buffer) return;

    const metrics = getClipPeakMetrics(
      buffer,
      clip.sourceOffsetSeconds,
      clip.durationSeconds,
      targetPeakDb
    );

    set((s) => ({
      audioClips: s.audioClips.map((c) =>
        c.id === id ? { ...c, gain: metrics.recommendedNormalizeGain } : c
      )
    }));

    const appliedDb = 20 * Math.log10(Math.max(1e-4, metrics.recommendedNormalizeGain));
    notify.success(
      `Clip normalizado a ${targetPeakDb.toFixed(1)} dBFS`,
      `${clip.name} · ganancia ${appliedDb >= 0 ? '+' : ''}${appliedDb.toFixed(1)} dB`
    );
  },

  trimClipLeadingSilence: (id) => {
    const state = get();
    const clip = state.audioClips.find((c) => c.id === id);
    if (!clip) return;

    const buffer = audioBufferRegistry.getBuffer(clip.bufferId);
    if (!buffer) return;

    const trimSec = findLeadingSilenceSeconds(
      buffer,
      clip.sourceOffsetSeconds,
      clip.durationSeconds
    );

    if (trimSec < 0.008 || trimSec >= clip.durationSeconds - 0.05) {
      notify.info('El clip ya comienza sobre el primer transiente');
      return;
    }

    set((s) => ({
      audioClips: s.audioClips.map((c) =>
        c.id === id
          ? {
              ...c,
              sourceOffsetSeconds: c.sourceOffsetSeconds + trimSec,
              durationSeconds: Math.max(0.05, c.durationSeconds - trimSec)
            }
          : c
      )
    }));

    notify.success(
      `Silencio inicial recortado (${Math.round(trimSec * 1000)} ms)`,
      clip.name
    );
  },

  resetClipTransforms: (id) => {
    set((state) => ({
      audioClips: state.audioClips.map((c) =>
        c.id === id
          ? {
              ...c,
              gain: 1.0,
              fadeInSeconds: 0.005,
              fadeOutSeconds: 0.005,
              warpToProjectBpm: false,
              playbackRate: 1.0,
              pitchSemitones: 0,
              reversed: false
            }
          : c
      )
    }));
  },

  moveClipToTrack: (clipId, targetTrackId, newStartBeat) => {
    set((state) => ({
      audioClips: state.audioClips.map((c) => {
        if (c.id !== clipId) return c;
        return {
          ...c,
          trackId: targetTrackId,
          ...(newStartBeat !== undefined ? { startBeat: Math.max(0, newStartBeat) } : {})
        };
      })
    }));
  },

  selectClip: (id, multi = false) => {
    set((state) => {
      if (multi) {
        const exists = state.selectedClipIds.includes(id);
        return {
          selectedClipIds: exists
            ? state.selectedClipIds.filter((cid) => cid !== id)
            : [...state.selectedClipIds, id]
        };
      }
      return {
        selectedClipIds: [id],
        selectedChordIds: [],
        selectedChordId: null,
        selectedMelodyRegionRefs: [],
        selectedChainIds: []
      };
    });
  },

  selectClips: (ids) => {
    set({ selectedClipIds: ids });
  },

  clearClipSelection: () => {
    set({ selectedClipIds: [] });
  },

  setArmedTrackId: (id) => {
    set((state) => {
      const nextArmed = state.armedTrackId === id ? null : id;
      if (nextArmed) {
        audioRecorder.prepare().catch(() => {});
      }
      return {
        armedTrackId: nextArmed,
        audioTracks: state.audioTracks.map((t) => ({
          ...t,
          isArmed: t.id === nextArmed
        }))
      };
    });
  },

  setIsRecordingAudio: (isRecording) => {
    set({ isRecordingAudio: isRecording });
  },

  setRecordingRms: (rms) => {
    set({ recordingRms: rms });
  },

  setAudioSnapGrid: (grid) => {
    set({ audioSnapGrid: grid });
  },

  setAudioToolMode: (mode) => {
    set((state) => ({
      audioToolMode: mode,
      playlistTool: mode === 'razor' ? 'slice' : state.playlistTool === 'slice' ? 'select' : state.playlistTool
    }));
  },

  setAudioAutoFollow: (enabled) => {
    set({ audioAutoFollow: enabled });
  },

  setAudioTrackCompact: (compact) => {
    set({ audioTrackCompact: compact });
  },

  setAudioTimelineViewport: (viewport) => {
    set((state) => ({
      audioTimelineViewport: { ...state.audioTimelineViewport, ...viewport }
    }));
  },

  setAudioLatencyCalibrationMs: (ms) => {
    set({ audioLatencyCalibrationMs: ms });
  },

  setIsLatencyModalOpen: (open) => {
    set({ isLatencyModalOpen: open });
  },

  /**
   * Inicia la grabación sincronizada de la pista armada.
   */
  startAudioRecording: async () => {
    const state = get();
    if (!state.armedTrackId) {
      // Si no hay pista armada, armar la primera disponible
      const firstTrack = state.audioTracks[0];
      if (firstTrack) {
        get().setArmedTrackId(firstTrack.id);
      } else {
        const newId = get().addAudioTrack();
        get().setArmedTrackId(newId);
      }
    }

    const currentStartBeat = state.currentBeat;

    audioRecorder.setOnMeter((rms) => {
      get().setRecordingRms(rms);
    });

    const ok = await audioRecorder.startRecording(currentStartBeat);
    if (ok) {
      set({ isRecordingAudio: true });
      if (!state.isPlaying) {
        state.setPlaying(true);
      }
      return true;
    }
    return false;
  },

  /**
   * Detiene la grabación y crea el nuevo AudioClip compensado en la pista correspondiente.
   */
  stopAudioRecording: async () => {
    const state = get();
    if (!state.isRecordingAudio) return;

    set({ isRecordingAudio: false, recordingRms: 0 });

    const result = await audioRecorder.stopRecording(state.audioLatencyCalibrationMs);
    if (!result) return;

    const targetTrackId = state.armedTrackId || state.audioTracks[0]?.id;
    if (!targetTrackId) return;

    const newClip: AudioClip = {
      id: `clip_${generateId()}`,
      trackId: targetTrackId,
      bufferId: result.bufferId,
      name: `Toma ${state.audioClips.length + 1}`,
      startBeat: result.startBeat,
      sourceOffsetSeconds: 0,
      durationSeconds: result.durationSeconds,
      gain: 1.0,
      fadeInSeconds: 0.005,
      fadeOutSeconds: 0.005,
      isMuted: false,
      detectedBpm: state.bpm || 120,
      detectedBpmConfidence: 1.0,
      warpToProjectBpm: false,
      preservePitch: true,
      playbackRate: 1.0,
      pitchSemitones: 0,
      reversed: false
    };

    get().addAudioClip(newClip);
    get().selectClip(newClip.id);
  }
});
