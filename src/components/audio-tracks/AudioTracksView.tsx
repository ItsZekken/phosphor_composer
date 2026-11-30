/**
 * AudioTracksView.tsx
 * Vista principal de TRACKS en Phosphor Composer con dos modos integrados sobre la misma fuente de verdad:
 * - PAT (por defecto): Estación de trabajo de Audio Multitrack pura (AudioClipInspectorBar, Warp BPM, WSOLA, Fades).
 * - SONG (opcional 1:1): Puente completo de arreglo sincronizado 1:1 con Chord Palette, Piano Roll, Drum Sequencer y Audio.
 */

import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import './audioTracks.css';
import { AudioWaveform, Upload, Mic, Plus, ChevronDown, ChevronRight } from 'lucide-react';
import { useSongStore } from '../../store/songStore';
import { toneEngine } from '../../audio/toneEngine';
import { AudioTracksToolbar } from './AudioTracksToolbar';
import { AudioClipInspectorBar } from './AudioClipInspectorBar';
import { AudioTimelineRuler } from './AudioTimelineRuler';
import { AudioPlayhead } from './AudioPlayhead';
import { AudioTrackHeader, AudioTrackLane } from './AudioTrackLane';
import { HarmonyTrackHeader, HarmonyTrackLane } from './HarmonyTrackLane';
import { MelodyTrackHeader, MelodyTrackLane } from './MelodyTrackLane';
import { DrumTrackHeader, DrumTrackLane } from './DrumTrackLane';
import { PatternPickerSidebar } from './PatternPickerSidebar';
import { AudioLatencyModal } from './AudioLatencyModal';
import { ConfirmModal } from '../ui/ConfirmModal';
import { useTimelineNavigation } from '../../hooks/useTimelineNavigation';
import { isTypingTarget, isModalBlockingShortcuts } from '../../core/shortcuts/isTypingTarget';
import { importAudioFilesToTracks, isSupportedAudioFile } from '../../core/session/projectFileImport';
import { getEffectiveClipDurationBeats } from '../../core/audio/audioClipDsp';
import { getBeatsPerMeasure } from '../../core/audio/arrangementResolver';
import {
  deleteMelodyRegions,
  duplicateMelodyRegions,
  extractMelodyRegionClipboard,
  moveOrCloneMelodyRegions,
  pasteMelodyRegions,
  reconcileTrackRegions,
  roundBeat,
  toggleMuteMelodyRegions
} from '../../core/audio/melodyRegionUtils';
import {
  MAX_DRUM_LANES,
  getEffectiveDrumLaneCount,
  normalizePatternChainItems,
  normalizePatternChainToLinear,
  type AudioClip,
  type ChordBlock,
  type PatternChainItem,
  type SelectedMelodyRegionRef
} from '../../utils/typeDefinitions';
import { generateId } from '../../utils/idGenerator';
import { clearAllTrackMutes, clearAllTrackSolos } from './trackHeaderSwipe';

interface MarqueeRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export const AudioTracksView: React.FC = () => {
  const tracksViewMode = useSongStore((state) => state.tracksViewMode);
  const isSongMode = tracksViewMode === 'song';

  const audioTracks = useSongStore((state) => state.audioTracks);
  const audioClips = useSongStore((state) => state.audioClips);
  const chordBlocks = useSongStore((state) => state.chordBlocks);
  const tracks = useSongStore((state) => state.tracks);
  const channels = useSongStore((state) => state.channels);
  const drumLaneMuted = useSongStore((state) => state.drumLaneMuted);
  const patternChain = useSongStore((state) => state.patternChain);
  const drumLaneCount = useSongStore((state) => state.drumLaneCount);
  const recordingRms = useSongStore((state) => state.recordingRms);
  const audioTimelineViewport = useSongStore((state) => state.audioTimelineViewport);
  const audioTrackCompact = useSongStore((state) => state.audioTrackCompact);
  const audioAutoFollow = useSongStore((state) => state.audioAutoFollow);
  const playlistTool = useSongStore((state) => state.playlistTool);
  const isPlaying = useSongStore((state) => state.isPlaying);
  const bpm = useSongStore((state) => state.bpm || 120);
  const timeSignature = useSongStore((state) => state.timeSignature || '4/4');

  const splitAudioClip = useSongStore((state) => state.splitAudioClip);
  const duplicateAudioClip = useSongStore((state) => state.duplicateAudioClip);
  const toggleClipMute = useSongStore((state) => state.toggleClipMute);
  const toggleClipWarp = useSongStore((state) => state.toggleClipWarp);
  const toggleClipReverse = useSongStore((state) => state.toggleClipReverse);
  const normalizeClip = useSongStore((state) => state.normalizeClip);
  const removeAudioClip = useSongStore((state) => state.removeAudioClip);
  const clearClipSelection = useSongStore((state) => state.clearClipSelection);
  const selectClips = useSongStore((state) => state.selectClips);
  const setAudioToolMode = useSongStore((state) => state.setAudioToolMode);
  const setAudioAutoFollow = useSongStore((state) => state.setAudioAutoFollow);
  const setAudioTimelineViewport = useSongStore((state) => state.setAudioTimelineViewport);
  const startAudioRecording = useSongStore((state) => state.startAudioRecording);
  const addAudioTrack = useSongStore((state) => state.addAudioTrack);

  // Acciones de modo SONG 1:1
  const addPianoRollTrack = useSongStore((state) => state.addPianoRollTrack);
  const removePianoRollTrack = useSongStore((state) => state.removePianoRollTrack);
  const addDrumLane = useSongStore((state) => state.addDrumLane);
  const removeDrumLane = useSongStore((state) => state.removeDrumLane);
  const splitChordBlock = useSongStore((state) => state.splitChordBlock);
  const splitMelodyRegion = useSongStore((state) => state.splitMelodyRegion);
  const splitChainItem = useSongStore((state) => state.splitChainItem);
  const setPlaylistTool = useSongStore((state) => state.setPlaylistTool);
  const clearAllPlaylistSelections = useSongStore((state) => state.clearAllPlaylistSelections);

  const headersListRef = useRef<HTMLDivElement | null>(null);
  const timelineViewportRef = useRef<HTMLDivElement | null>(null);
  const lanesContainerRef = useRef<HTMLDivElement | null>(null);
  const emptyFileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollLeaderRef = useRef<'timeline' | 'headers' | null>(null);
  const marqueeDidDragRef = useRef(false);
  const followYieldedRef = useRef(false);
  const isProgrammaticScrollRef = useRef(false);
  const lastAutoScrollLeftRef = useRef<number | null>(null);

  const [dragOver, setDragOver] = useState(false);
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null);
  const [isFollowYielded, setIsFollowYielded] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<{
    harmony: boolean;
    melody: boolean;
    drums: boolean;
    audio: boolean;
  }>({
    harmony: false,
    melody: false,
    drums: false,
    audio: false
  });
  const [trackPendingDelete, setTrackPendingDelete] = useState<{ id: string; name: string } | null>(null);
  const [drumLanePendingDelete, setDrumLanePendingDelete] = useState<{
    laneIndex: number;
    clipCount: number;
  } | null>(null);

  const beatsPerMeasure = getBeatsPerMeasure(timeSignature);
  const laneHeight = audioTrackCompact ? 56 : 76;
  const effectiveDrumLaneCount = useMemo(
    () => getEffectiveDrumLaneCount(patternChain, drumLaneCount),
    [patternChain, drumLaneCount]
  );

  // Conteo global de pistas en Mute / Solo para botones de limpieza rápida en 1 clic
  const { activeMuteCount, activeSoloCount } = useMemo(() => {
    let mutes = 0;
    let solos = 0;
    if (isSongMode) {
      const seenChannels = new Set<string>();
      const checkCh = (id: string) => {
        if (seenChannels.has(id)) return;
        seenChannels.add(id);
        const ch = channels?.[id];
        if (!ch) return;
        if (ch.muted) mutes++;
        if (ch.solo) solos++;
      };
      checkCh('chords');
      tracks.forEach((t) => checkCh(t.channelId));
      if (effectiveDrumLaneCount > 1) {
        for (let i = 0; i < effectiveDrumLaneCount; i++) {
          if (drumLaneMuted?.[i]) mutes++;
        }
        if (channels?.drums?.muted) mutes++;
        if (channels?.drums?.solo) solos++;
      } else {
        checkCh('drums');
      }
    }
    audioTracks.forEach((tr) => {
      if (tr.muted) mutes++;
      if (tr.solo) solos++;
    });
    return { activeMuteCount: mutes, activeSoloCount: solos };
  }, [isSongMode, channels, tracks, effectiveDrumLaneCount, drumLaneMuted, audioTracks]);

  // Resaltado sincronizado Header <-> Carril sin causar re-renders de React
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const hoveredRowKeyRef = useRef<string | null>(null);

  const applyRowHover = useCallback((nextKey: string | null) => {
    if (hoveredRowKeyRef.current === nextKey) return;
    const root = workspaceRef.current;
    if (!root) return;
    if (hoveredRowKeyRef.current) {
      root
        .querySelectorAll(`[data-row-key="${hoveredRowKeyRef.current}"]`)
        .forEach((el) => el.classList.remove('row-hovered'));
    }
    hoveredRowKeyRef.current = nextKey;
    if (nextKey) {
      root
        .querySelectorAll(`[data-row-key="${nextKey}"]`)
        .forEach((el) => el.classList.add('row-hovered'));
    }
  }, []);

  const handleWorkspacePointerOver = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const target = (e.target as HTMLElement | null)?.closest?.('[data-row-key]') as HTMLElement | null;
      applyRowHover(target?.dataset.rowKey ?? null);
    },
    [applyRowHover]
  );

  const handleWorkspacePointerLeave = useCallback(() => {
    applyRowHover(null);
  }, [applyRowHover]);

  // Calcular beats totales respetando duraciones efectivas con Warp/Stretch y (en SONG) las 4 capas
  const maxContentEndBeat = useMemo(() => {
    let maxBeat = 32;
    for (let i = 0; i < audioClips.length; i++) {
      const c = audioClips[i];
      const clipBeats = getEffectiveClipDurationBeats(c, bpm);
      if (c.startBeat + clipBeats > maxBeat) {
        maxBeat = c.startBeat + clipBeats;
      }
    }
    if (isSongMode) {
      for (let i = 0; i < chordBlocks.length; i++) {
        const b = chordBlocks[i];
        if (b.startBeat + b.durationBeats > maxBeat) {
          maxBeat = b.startBeat + b.durationBeats;
        }
      }
      for (let i = 0; i < tracks.length; i++) {
        const notes = tracks[i].notes || [];
        for (let j = 0; j < notes.length; j++) {
          const end = notes[j].startBeat + notes[j].durationBeats;
          if (end > maxBeat) maxBeat = end;
        }
      }
      const linearDrums = normalizePatternChainToLinear(patternChain);
      for (let i = 0; i < linearDrums.length; i++) {
        const end = (linearDrums[i].startMeasure + linearDrums[i].durationMeasures) * beatsPerMeasure;
        if (end > maxBeat) maxBeat = end;
      }
    }
    return maxBeat;
  }, [audioClips, bpm, isSongMode, chordBlocks, tracks, patternChain, beatsPerMeasure]);

  const totalBeats = Math.max(64, Math.ceil(maxContentEndBeat + 16));
  const zoomLevel = audioTimelineViewport.zoomLevel || 60;
  const totalTimelineWidth = totalBeats * zoomLevel;

  const isTimelineCompletelyEmpty =
    audioClips.length === 0 &&
    chordBlocks.length === 0 &&
    patternChain.length === 0 &&
    tracks.every((t) => (t.notes || []).length === 0);

  // Zoom-to-Fit reutilizable (Botón Toolbar + Ctrl+0)
  const handleZoomToFit = useCallback(() => {
    const state = useSongStore.getState();
    const viewport = timelineViewportRef.current;
    const curBpm = state.bpm || 120;
    const barBeats = getBeatsPerMeasure(state.timeSignature);

    const starts: number[] = [];
    const ends: number[] = [];

    state.audioClips.forEach((c) => {
      starts.push(c.startBeat);
      ends.push(c.startBeat + getEffectiveClipDurationBeats(c, curBpm));
    });

    if (state.tracksViewMode === 'song') {
      state.chordBlocks.forEach((b) => {
        starts.push(b.startBeat);
        ends.push(b.startBeat + b.durationBeats);
      });
      state.tracks.forEach((tr) => {
        reconcileTrackRegions(tr.id, tr.notes, tr.regions, barBeats).forEach((r) => {
          starts.push(r.startBeat);
          ends.push(r.startBeat + r.durationBeats);
        });
      });
      normalizePatternChainToLinear(state.patternChain).forEach((d) => {
        starts.push(d.startMeasure * barBeats);
        ends.push((d.startMeasure + d.durationMeasures) * barBeats);
      });
    }

    if (!viewport || starts.length === 0) {
      setAudioTimelineViewport({ zoomLevel: 60, scrollLeft: 0 });
      if (viewport) viewport.scrollLeft = 0;
      return;
    }

    const minBeat = Math.min(...starts);
    const maxBeat = Math.max(...ends);
    const spanBeats = Math.max(4, maxBeat - minBeat + 1.5);
    const viewW = Math.max(300, viewport.clientWidth - 40);
    const nextZoom = Math.max(20, Math.min(180, Math.floor(viewW / spanBeats)));
    setAudioTimelineViewport({ zoomLevel: nextZoom });
    requestAnimationFrame(() => {
      if (timelineViewportRef.current) {
        timelineViewportRef.current.scrollLeft = Math.max(0, minBeat * nextZoom - 16);
      }
    });
  }, [setAudioTimelineViewport]);

  const toggleSectionCollapsed = useCallback(
    (section: 'harmony' | 'melody' | 'drums' | 'audio') => {
      setCollapsedSections((prev) => ({ ...prev, [section]: !prev[section] }));
    },
    []
  );

  // Cede temporalmente el Auto-Follow ante cualquier scroll horizontal iniciado por el usuario
  const yieldAutoFollow = useCallback(() => {
    const state = useSongStore.getState();
    if (!state.isPlaying || !state.audioAutoFollow) return;
    if (!followYieldedRef.current) {
      followYieldedRef.current = true;
      setIsFollowYielded(true);
    }
  }, []);

  // Re-centra inmediatamente el viewport sobre el cabezal activo
  const centerPlayheadNow = useCallback(() => {
    const vp = timelineViewportRef.current;
    if (!vp) return;
    const state = useSongStore.getState();
    const beat = state.isPlaying ? toneEngine.getLiveBeat() : state.currentBeat || 0;
    const x = beat * zoomLevel;
    const targetLeft = Math.max(0, x - vp.clientWidth * 0.28);
    isProgrammaticScrollRef.current = true;
    lastAutoScrollLeftRef.current = targetLeft;
    vp.scrollLeft = targetLeft;
    requestAnimationFrame(() => {
      isProgrammaticScrollRef.current = false;
    });
  }, [zoomLevel]);

  // Botón Follow / Tecla F: si estaba cedido, re-engancha y centra; si no, alterna el botón
  const handleAutoFollowClick = useCallback(() => {
    const state = useSongStore.getState();
    if (state.audioAutoFollow && followYieldedRef.current) {
      followYieldedRef.current = false;
      setIsFollowYielded(false);
      centerPlayheadNow();
      return;
    }
    const next = !state.audioAutoFollow;
    setAudioAutoFollow(next);
    followYieldedRef.current = false;
    setIsFollowYielded(false);
    if (next) {
      centerPlayheadNow();
    }
  }, [centerPlayheadNow, setAudioAutoFollow]);

  // Al pausar/detener, limpiar la cesión temporal para que al volver a reproducir se reactive el seguimiento
  useEffect(() => {
    if (!isPlaying && followYieldedRef.current) {
      followYieldedRef.current = false;
      setIsFollowYielded(false);
    }
  }, [isPlaying]);

  // 1. Sincronización unidireccional por líder activo (elimina cualquier temblor/rebote en límites)
  const claimTimelineScrollLeader = useCallback(() => {
    scrollLeaderRef.current = 'timeline';
  }, []);

  const claimHeadersScrollLeader = useCallback(() => {
    scrollLeaderRef.current = 'headers';
  }, []);

  const handleTimelineScroll = useCallback(() => {
    const vp = timelineViewportRef.current;
    if (vp && !isProgrammaticScrollRef.current) {
      const state = useSongStore.getState();
      if (
        state.isPlaying &&
        state.audioAutoFollow &&
        !followYieldedRef.current &&
        lastAutoScrollLeftRef.current !== null &&
        Math.abs(vp.scrollLeft - lastAutoScrollLeftRef.current) > 4
      ) {
        yieldAutoFollow();
      }
    }

    if (scrollLeaderRef.current === 'headers') return;
    const headers = headersListRef.current;
    if (!vp || !headers) return;

    const maxHeadersTop = Math.max(0, headers.scrollHeight - headers.clientHeight);
    const nextTop = Math.min(vp.scrollTop, maxHeadersTop);
    if (Math.abs(headers.scrollTop - nextTop) >= 0.5) {
      headers.scrollTop = nextTop;
    }
  }, [yieldAutoFollow]);

  const handleHeadersScroll = useCallback(() => {
    if (scrollLeaderRef.current === 'timeline') return;
    const vp = timelineViewportRef.current;
    const headers = headersListRef.current;
    if (!vp || !headers) return;

    const maxVpTop = Math.max(0, vp.scrollHeight - vp.clientHeight);
    const nextTop = Math.min(headers.scrollTop, maxVpTop);
    if (Math.abs(vp.scrollTop - nextTop) >= 0.5) {
      vp.scrollTop = nextTop;
    }
  }, []);

  // 2. Smart Auto-Follow del cabezal durante la reproducción (cede si el usuario hace scroll manual)
  useEffect(() => {
    const vp = timelineViewportRef.current;
    if (!isPlaying || !audioAutoFollow) {
      lastAutoScrollLeftRef.current = null;
      return;
    }
    if (vp) {
      lastAutoScrollLeftRef.current = vp.scrollLeft;
    }
    let rafId = 0;

    const tick = () => {
      const viewport = timelineViewportRef.current;
      if (viewport && !followYieldedRef.current) {
        const beat = toneEngine.getLiveBeat();
        const x = beat * zoomLevel;
        const left = viewport.scrollLeft;
        const right = left + viewport.clientWidth;
        if (x > right - viewport.clientWidth * 0.16 || x < left) {
          const nextLeft = Math.max(0, x - viewport.clientWidth * 0.22);
          isProgrammaticScrollRef.current = true;
          lastAutoScrollLeftRef.current = nextLeft;
          viewport.scrollLeft = nextLeft;
          requestAnimationFrame(() => {
            isProgrammaticScrollRef.current = false;
          });
        } else {
          lastAutoScrollLeftRef.current = viewport.scrollLeft;
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, audioAutoFollow, zoomLevel]);

  // 3. Atajos de teclado DAW unificados (modo PAT = Audio clásico; modo SONG = 4 capas 1:1)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const state = useSongStore.getState();
      if (state.activeView !== 'audio-tracks' || isModalBlockingShortcuts(state)) {
        return;
      }
      if (isTypingTarget(e.target)) {
        return;
      }

      const keyLower = e.key.toLowerCase();
      const isCtrlOrCmd = e.ctrlKey || e.metaKey;
      const curBpm = state.bpm || 120;
      const barBeats = getBeatsPerMeasure(state.timeSignature);
      const songMode = state.tracksViewMode === 'song';

      // Ctrl+0: Zoom to Fit
      if (isCtrlOrCmd && e.key === '0') {
        e.preventDefault();
        handleZoomToFit();
        return;
      }

      // F: Re-enganchar / alternar Smart Auto-Follow
      if (keyLower === 'f' && !isCtrlOrCmd && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        handleAutoFollowClick();
        return;
      }

      // Herramientas: V / E = Cursor, C = Navaja/Cuchilla, P = Pintar (solo SONG)
      if ((keyLower === 'v' || (songMode && keyLower === 'e')) && !isCtrlOrCmd && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        if (songMode) setPlaylistTool('select');
        else setAudioToolMode('select');
        return;
      }

      if (keyLower === 'p' && songMode && !isCtrlOrCmd && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        setPlaylistTool('paint');
        return;
      }

      if (keyLower === 'c' && !isCtrlOrCmd && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        if (songMode) {
          setPlaylistTool(state.playlistTool === 'slice' ? 'select' : 'slice');
        } else {
          setAudioToolMode(state.audioToolMode === 'razor' ? 'select' : 'razor');
        }
        return;
      }

      // Atajos DSP exclusivos cuando hay clips de audio seleccionados (funcionan tanto en PAT como en SONG)
      if (keyLower === 'w' && !isCtrlOrCmd && !e.altKey && !e.shiftKey && state.selectedClipIds.length > 0) {
        e.preventDefault();
        state.selectedClipIds.forEach((id) => toggleClipWarp(id));
        return;
      }

      if (keyLower === 'n' && !isCtrlOrCmd && !e.altKey && !e.shiftKey && state.selectedClipIds.length > 0) {
        e.preventDefault();
        state.selectedClipIds.forEach((id) => normalizeClip(id, -1.0));
        return;
      }

      if (keyLower === 'r' && e.shiftKey && !isCtrlOrCmd && !e.altKey && state.selectedClipIds.length > 0) {
        e.preventDefault();
        state.selectedClipIds.forEach((id) => toggleClipReverse(id));
        return;
      }

      // ====== MODO PAT (100% flujo clásico de Audio Multitrack) ======
      if (!songMode) {
        if (keyLower === 's' && !isCtrlOrCmd && !e.altKey && !e.shiftKey) {
          e.preventDefault();
          const selId = state.selectedClipIds[0];
          if (selId) {
            splitAudioClip(selId, state.currentBeat);
          } else if (state.selectedTrackId) {
            const trackClip = state.audioClips.find(
              (c) =>
                c.trackId === state.selectedTrackId &&
                state.currentBeat >= c.startBeat &&
                state.currentBeat <= c.startBeat + getEffectiveClipDurationBeats(c, curBpm)
            );
            if (trackClip) {
              splitAudioClip(trackClip.id, state.currentBeat);
            }
          }
          return;
        }

        if (e.key === 'Delete' || e.key === 'Backspace') {
          const selIds = state.selectedClipIds;
          if (selIds.length > 0) {
            e.preventDefault();
            selIds.forEach((id) => removeAudioClip(id));
          }
          return;
        }

        if (isCtrlOrCmd && keyLower === 'a') {
          e.preventDefault();
          selectClips(state.audioClips.map((c) => c.id));
          return;
        }

        if (isCtrlOrCmd && keyLower === 'd') {
          const selIds = state.selectedClipIds;
          if (selIds.length > 0) {
            e.preventDefault();
            selIds.forEach((id) => duplicateAudioClip(id));
          }
          return;
        }

        if (keyLower === 'm' && !isCtrlOrCmd && !e.altKey && !e.shiftKey) {
          const selIds = state.selectedClipIds;
          if (selIds.length > 0) {
            e.preventDefault();
            selIds.forEach((id) => toggleClipMute(id));
          }
          return;
        }

        if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !isCtrlOrCmd && state.selectedClipIds.length > 0) {
          e.preventDefault();
          const snapStep =
            e.altKey ? 0.25 :
            state.audioSnapGrid === 'bar' ? barBeats :
            state.audioSnapGrid === '1/2' ? 0.5 :
            state.audioSnapGrid === '1/4' ? 0.25 :
            state.audioSnapGrid === '1/8' ? 0.125 :
            state.audioSnapGrid === '1/16' ? 0.0625 :
            1;
          const delta = (e.key === 'ArrowRight' ? 1 : -1) * snapStep;
          const updateClip = state.updateAudioClip;
          state.selectedClipIds.forEach((clipId) => {
            const clip = state.audioClips.find((c) => c.id === clipId);
            if (clip) {
              updateClip(clipId, { startBeat: Math.max(0, clip.startBeat + delta) });
            }
          });
          return;
        }

        if (e.key === 'Escape') {
          setAudioToolMode('select');
          clearClipSelection();
          return;
        }
        return;
      }

      // ====== MODO SONG (Atajos unificados 1:1 en las 4 capas) ======
      const hasChordSel = state.selectedChordIds.length > 0;
      const hasMelodySel = state.selectedMelodyRegionRefs.length > 0;
      const hasDrumSel = state.selectedChainIds.length > 0;
      const hasAudioSel = state.selectedClipIds.length > 0;
      const hasAnySel = hasChordSel || hasMelodySel || hasDrumSel || hasAudioSel;

      // S: Dividir en el cabezal
      if (keyLower === 's' && !isCtrlOrCmd && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        const curBeat = state.currentBeat || 0;
        const curMeasure = curBeat / barBeats;
        const linearDrums = normalizePatternChainToLinear(state.patternChain);

        if (hasAnySel) {
          state.selectedChordIds.forEach((id) => {
            const b = state.chordBlocks.find((c) => c.id === id);
            if (b && curBeat > b.startBeat + 0.06 && curBeat < b.startBeat + b.durationBeats - 0.06) {
              splitChordBlock(id, curBeat);
            }
          });
          state.selectedMelodyRegionRefs.forEach((ref) => {
            const tr = state.tracks.find((t) => t.id === ref.trackId);
            if (!tr) return;
            const reg = reconcileTrackRegions(tr.id, tr.notes, tr.regions, barBeats).find(
              (r) => r.id === ref.regionId
            );
            if (reg && curBeat > reg.startBeat + 0.06 && curBeat < reg.startBeat + reg.durationBeats - 0.06) {
              splitMelodyRegion(ref.trackId, ref.regionId, curBeat);
            }
          });
          state.selectedChainIds.forEach((id) => {
            const d = linearDrums.find((c) => c.id === id);
            if (d && curMeasure > d.startMeasure + 0.05 && curMeasure < d.startMeasure + d.durationMeasures - 0.05) {
              splitChainItem(id, curMeasure);
            }
          });
          state.selectedClipIds.forEach((id) => {
            const c = state.audioClips.find((a) => a.id === id);
            if (
              c &&
              curBeat > c.startBeat + 0.06 &&
              curBeat < c.startBeat + getEffectiveClipDurationBeats(c, curBpm) - 0.06
            ) {
              splitAudioClip(id, curBeat);
            }
          });
        } else if (state.selectedPlaylistTrack.kind === 'harmony') {
          const b = state.chordBlocks.find(
            (c) => curBeat > c.startBeat + 0.06 && curBeat < c.startBeat + c.durationBeats - 0.06
          );
          if (b) splitChordBlock(b.id, curBeat);
        } else if (state.selectedPlaylistTrack.kind === 'melody') {
          const melodyTrackId = state.selectedPlaylistTrack.trackId;
          const tr = state.tracks.find((t) => t.id === melodyTrackId);
          if (tr) {
            const reg = reconcileTrackRegions(tr.id, tr.notes, tr.regions, barBeats).find(
              (r) => curBeat > r.startBeat + 0.06 && curBeat < r.startBeat + r.durationBeats - 0.06
            );
            if (reg) splitMelodyRegion(tr.id, reg.id, curBeat);
          }
        } else if (state.selectedPlaylistTrack.kind === 'drums') {
          const laneIdx = state.selectedPlaylistTrack.laneIndex ?? 0;
          const d = linearDrums.find(
            (c) =>
              c.laneIndex === laneIdx &&
              curMeasure > c.startMeasure + 0.05 &&
              curMeasure < c.startMeasure + c.durationMeasures - 0.05
          );
          if (d) splitChainItem(d.id, curMeasure);
        } else {
          const audioTrackId = state.selectedPlaylistTrack.trackId || state.selectedTrackId;
          const c = state.audioClips.find(
            (a) =>
              a.trackId === audioTrackId &&
              curBeat > a.startBeat + 0.06 &&
              curBeat < a.startBeat + getEffectiveClipDurationBeats(a, curBpm) - 0.06
          );
          if (c) splitAudioClip(c.id, curBeat);
        }
        return;
      }

      const deleteAllSelectedAtomic = () => {
        const chordSet = new Set(state.selectedChordIds);
        const drumSet = new Set(state.selectedChainIds);
        const audioSet = new Set(state.selectedClipIds);

        const nextChordBlocks = hasChordSel
          ? state.chordBlocks.filter((b) => !chordSet.has(b.id))
          : state.chordBlocks;
        const nextTracks = hasMelodySel
          ? deleteMelodyRegions(state.tracks, state.selectedMelodyRegionRefs, barBeats)
          : state.tracks;
        const nextActiveTrack = nextTracks.find((t) => t.id === state.activeTrackId);
        const nextPatternChain = hasDrumSel
          ? normalizePatternChainItems(state.patternChain).filter((c) => !drumSet.has(c.id))
          : state.patternChain;
        const nextAudioClips = hasAudioSel
          ? state.audioClips.filter((c) => !audioSet.has(c.id))
          : state.audioClips;

        useSongStore.setState({
          chordBlocks: nextChordBlocks,
          tracks: nextTracks,
          melodyNotes: nextActiveTrack ? nextActiveTrack.notes : state.melodyNotes,
          patternChain: nextPatternChain,
          audioClips: nextAudioClips,
          selectedChordIds: [],
          selectedChordId: null,
          selectedMelodyRegionRefs: [],
          selectedChainIds: [],
          selectedClipIds: []
        });
        if (state.isAutoSuggestions) useSongStore.getState().updateSuggestions();
      };

      // Supr / Backspace: Borrar selección en las 4 capas (1 paso Undo)
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (hasAnySel) {
          e.preventDefault();
          deleteAllSelectedAtomic();
        }
        return;
      }

      // Ctrl+A: Seleccionar todo en las 4 capas
      if (isCtrlOrCmd && keyLower === 'a') {
        e.preventDefault();
        const allMelodyRefs: SelectedMelodyRegionRef[] = [];
        state.tracks.forEach((tr) => {
          reconcileTrackRegions(tr.id, tr.notes, tr.regions, barBeats).forEach((reg) => {
            allMelodyRefs.push({ trackId: tr.id, regionId: reg.id });
          });
        });
        const allDrums = normalizePatternChainToLinear(state.patternChain).map((d) => d.id);
        useSongStore.setState({
          selectedChordIds: state.chordBlocks.map((b) => b.id),
          selectedChordId: state.chordBlocks[0]?.id ?? null,
          selectedMelodyRegionRefs: allMelodyRefs,
          selectedChainIds: allDrums,
          selectedClipIds: state.audioClips.map((c) => c.id)
        });
        return;
      }

      // Ctrl+C / Ctrl+X: Copiar o cortar selección unificada
      if (isCtrlOrCmd && (keyLower === 'c' || keyLower === 'x')) {
        if (!hasAnySel) return;
        e.preventDefault();

        const chordSet = new Set(state.selectedChordIds);
        const drumSet = new Set(state.selectedChainIds);
        const audioSet = new Set(state.selectedClipIds);

        const copiedChords = hasChordSel
          ? state.chordBlocks.filter((b) => chordSet.has(b.id)).map((b) => ({ ...b }))
          : [];
        const copiedMelodies = hasMelodySel
          ? extractMelodyRegionClipboard(state.tracks, state.selectedMelodyRegionRefs, barBeats)
          : [];
        const copiedDrums = hasDrumSel
          ? normalizePatternChainItems(state.patternChain)
              .filter((c) => drumSet.has(c.id))
              .map((c) => ({ ...c }))
          : [];
        const copiedAudio = hasAudioSel
          ? state.audioClips.filter((c) => audioSet.has(c.id)).map((c) => ({ ...c }))
          : [];

        useSongStore.setState({
          chordClipboard: copiedChords,
          melodyRegionClipboard: copiedMelodies,
          chainClipboard: copiedDrums,
          audioClipClipboard: copiedAudio
        });

        if (keyLower === 'x') {
          deleteAllSelectedAtomic();
        }
        return;
      }

      // Ctrl+V: Pegar selección unificada en el cabezal
      if (isCtrlOrCmd && keyLower === 'v') {
        const hasChordCb = state.chordClipboard.length > 0;
        const hasMelodyCb = state.melodyRegionClipboard.length > 0;
        const hasDrumCb = state.chainClipboard.length > 0;
        const hasAudioCb = state.audioClipClipboard.length > 0;

        if (hasChordCb || hasMelodyCb || hasDrumCb || hasAudioCb) {
          e.preventDefault();
          const targetBeat = Math.max(0, roundBeat(state.currentBeat || 0));

          const chordOrigin = hasChordCb
            ? Math.min(...state.chordClipboard.map((b) => b.startBeat))
            : Infinity;
          const melodyOrigin = hasMelodyCb
            ? Math.min(
                ...state.melodyRegionClipboard.map(
                  (m) => m.originalStartBeat ?? m.relativeStartBeat
                )
              )
            : Infinity;
          const drumCbLinear = hasDrumCb ? normalizePatternChainToLinear(state.chainClipboard) : [];
          const drumOrigin = hasDrumCb
            ? Math.min(...drumCbLinear.map((d) => d.startMeasure * barBeats))
            : Infinity;
          const audioOrigin = hasAudioCb
            ? Math.min(...state.audioClipClipboard.map((a) => a.startBeat))
            : Infinity;

          const globalOrigin = Math.min(chordOrigin, melodyOrigin, drumOrigin, audioOrigin);

          let nextChordBlocks = state.chordBlocks;
          const pastedChordIds: string[] = [];
          if (hasChordCb) {
            const addedChords: ChordBlock[] = state.chordClipboard.map((b) => {
              const id = generateId();
              pastedChordIds.push(id);
              return {
                ...b,
                id,
                startBeat: Math.max(0, roundBeat(targetBeat + (b.startBeat - globalOrigin)))
              };
            });
            nextChordBlocks = [...state.chordBlocks, ...addedChords].sort(
              (a, b) => a.startBeat - b.startBeat
            );
          }

          let nextTracks = state.tracks;
          let pastedMelodyRefs: SelectedMelodyRegionRef[] = [];
          if (hasMelodyCb) {
            const melodyBaseBeat = Math.max(
              0,
              roundBeat(targetBeat + (melodyOrigin - globalOrigin))
            );
            const fallbackTrackId =
              state.selectedPlaylistTrack.kind === 'melody'
                ? state.selectedPlaylistTrack.trackId
                : state.activeTrackId;
            const res = pasteMelodyRegions(
              state.tracks,
              state.melodyRegionClipboard,
              melodyBaseBeat,
              fallbackTrackId,
              barBeats
            );
            nextTracks = res.tracks;
            pastedMelodyRefs = res.nextSelectedRefs;
          }

          let nextPatternChain = state.patternChain;
          const pastedDrumIds: string[] = [];
          if (hasDrumCb) {
            const baseChain = normalizePatternChainItems(state.patternChain);
            const addedDrums: PatternChainItem[] = drumCbLinear.map((d) => {
              const id = `chain-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
              pastedDrumIds.push(id);
              const nextStartBeat = Math.max(
                0,
                roundBeat(targetBeat + (d.startMeasure * barBeats - globalOrigin))
              );
              const nextStartMeasure = Math.round((nextStartBeat / barBeats) * 16) / 16;
              return {
                id,
                type: 'pattern',
                patternIndex: d.patternIndex,
                startMeasure: nextStartMeasure,
                durationMeasures: d.durationMeasures,
                repeatCount: Math.max(1, Math.round(d.durationMeasures)),
                ...(d.laneIndex > 0 ? { laneIndex: d.laneIndex } : {}),
                ...(d.isMuted ? { isMuted: true } : {})
              };
            });
            nextPatternChain = [...baseChain, ...addedDrums].sort(
              (a, b) => (a.startMeasure ?? 0) - (b.startMeasure ?? 0)
            );
          }

          let nextAudioClips = state.audioClips;
          const pastedAudioIds: string[] = [];
          if (hasAudioCb) {
            const validTrackIds = new Set(state.audioTracks.map((t) => t.id));
            const fallbackAudioTrack =
              state.selectedPlaylistTrack.kind === 'audio'
                ? state.selectedPlaylistTrack.trackId
                : state.selectedTrackId || state.audioTracks[0]?.id;

            const addedAudio: AudioClip[] = state.audioClipClipboard
              .filter((a) => validTrackIds.has(a.trackId) || Boolean(fallbackAudioTrack))
              .map((a) => {
                const id = `clip_${generateId()}`;
                pastedAudioIds.push(id);
                return {
                  ...a,
                  id,
                  trackId: validTrackIds.has(a.trackId) ? a.trackId : fallbackAudioTrack!,
                  startBeat: Math.max(0, roundBeat(targetBeat + (a.startBeat - globalOrigin)))
                };
              });
            nextAudioClips = [...state.audioClips, ...addedAudio];
          }

          const activeTrack = nextTracks.find((t) => t.id === state.activeTrackId);
          useSongStore.setState({
            chordBlocks: nextChordBlocks,
            tracks: nextTracks,
            melodyNotes: activeTrack ? activeTrack.notes : state.melodyNotes,
            patternChain: nextPatternChain,
            drumLaneCount: getEffectiveDrumLaneCount(nextPatternChain, state.drumLaneCount),
            audioClips: nextAudioClips,
            selectedChordIds: pastedChordIds,
            selectedChordId: pastedChordIds[0] ?? null,
            selectedMelodyRegionRefs: pastedMelodyRefs,
            selectedChainIds: pastedDrumIds,
            selectedClipIds: pastedAudioIds
          });
          if (state.isAutoSuggestions) useSongStore.getState().updateSuggestions();
        }
        return;
      }

      // Ctrl+D: Duplicar selección en bloque
      if (isCtrlOrCmd && keyLower === 'd') {
        if (!hasAnySel) return;
        e.preventDefault();

        const chordSet = new Set(state.selectedChordIds);
        const drumSet = new Set(state.selectedChainIds);
        const audioSet = new Set(state.selectedClipIds);

        let minStart = Infinity;
        let maxEnd = 0;

        if (hasChordSel) {
          state.chordBlocks.forEach((b) => {
            if (!chordSet.has(b.id)) return;
            minStart = Math.min(minStart, b.startBeat);
            maxEnd = Math.max(maxEnd, b.startBeat + b.durationBeats);
          });
        }
        if (hasMelodySel) {
          state.selectedMelodyRegionRefs.forEach((ref) => {
            const tr = state.tracks.find((t) => t.id === ref.trackId);
            if (!tr) return;
            const reg = reconcileTrackRegions(tr.id, tr.notes, tr.regions, barBeats).find(
              (r) => r.id === ref.regionId
            );
            if (!reg) return;
            minStart = Math.min(minStart, reg.startBeat);
            maxEnd = Math.max(maxEnd, reg.startBeat + reg.durationBeats);
          });
        }
        const linearDrums = normalizePatternChainToLinear(state.patternChain);
        if (hasDrumSel) {
          linearDrums.forEach((d) => {
            if (!drumSet.has(d.id)) return;
            minStart = Math.min(minStart, d.startMeasure * barBeats);
            maxEnd = Math.max(maxEnd, (d.startMeasure + d.durationMeasures) * barBeats);
          });
        }
        if (hasAudioSel) {
          state.audioClips.forEach((c) => {
            if (!audioSet.has(c.id)) return;
            minStart = Math.min(minStart, c.startBeat);
            maxEnd = Math.max(maxEnd, c.startBeat + getEffectiveClipDurationBeats(c, curBpm));
          });
        }

        if (!Number.isFinite(minStart) || maxEnd <= minStart) return;
        const spanBeats = roundBeat(maxEnd - minStart);

        let nextChordBlocks = state.chordBlocks;
        const dupChordIds: string[] = [];
        if (hasChordSel) {
          const added: ChordBlock[] = state.chordBlocks
            .filter((b) => chordSet.has(b.id))
            .map((b) => {
              const id = generateId();
              dupChordIds.push(id);
              return { ...b, id, startBeat: roundBeat(b.startBeat + spanBeats) };
            });
          nextChordBlocks = [...state.chordBlocks, ...added].sort((a, b) => a.startBeat - b.startBeat);
        }

        let nextTracks = state.tracks;
        let dupMelodyRefs: SelectedMelodyRegionRef[] = [];
        if (hasMelodySel) {
          const res = duplicateMelodyRegions(
            state.tracks,
            state.selectedMelodyRegionRefs,
            barBeats,
            spanBeats
          );
          nextTracks = res.tracks;
          dupMelodyRefs = res.nextSelectedRefs;
        }

        let nextPatternChain = state.patternChain;
        const dupDrumIds: string[] = [];
        if (hasDrumSel) {
          const baseChain = normalizePatternChainItems(state.patternChain);
          const added: PatternChainItem[] = linearDrums
            .filter((d) => drumSet.has(d.id))
            .map((d) => {
              const id = `chain-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
              dupDrumIds.push(id);
              const nextStartMeasure =
                Math.round(((d.startMeasure * barBeats + spanBeats) / barBeats) * 16) / 16;
              return {
                id,
                type: 'pattern',
                patternIndex: d.patternIndex,
                startMeasure: nextStartMeasure,
                durationMeasures: d.durationMeasures,
                repeatCount: Math.max(1, Math.round(d.durationMeasures)),
                ...(d.laneIndex > 0 ? { laneIndex: d.laneIndex } : {}),
                ...(d.isMuted ? { isMuted: true } : {})
              };
            });
          nextPatternChain = [...baseChain, ...added].sort(
            (a, b) => (a.startMeasure ?? 0) - (b.startMeasure ?? 0)
          );
        }

        let nextAudioClips = state.audioClips;
        const dupAudioIds: string[] = [];
        if (hasAudioSel) {
          const added: AudioClip[] = state.audioClips
            .filter((c) => audioSet.has(c.id))
            .map((c) => {
              const id = `clip_${generateId()}`;
              dupAudioIds.push(id);
              return { ...c, id, startBeat: roundBeat(c.startBeat + spanBeats) };
            });
          nextAudioClips = [...state.audioClips, ...added];
        }

        const activeTrack = nextTracks.find((t) => t.id === state.activeTrackId);
        useSongStore.setState({
          chordBlocks: nextChordBlocks,
          tracks: nextTracks,
          melodyNotes: activeTrack ? activeTrack.notes : state.melodyNotes,
          patternChain: nextPatternChain,
          audioClips: nextAudioClips,
          selectedChordIds: dupChordIds,
          selectedChordId: dupChordIds[0] ?? null,
          selectedMelodyRegionRefs: dupMelodyRefs,
          selectedChainIds: dupDrumIds,
          selectedClipIds: dupAudioIds
        });
        if (state.isAutoSuggestions) useSongStore.getState().updateSuggestions();
        return;
      }

      // M: Silenciar / Desmutear selección en las 4 capas
      if (keyLower === 'm' && !isCtrlOrCmd && !e.altKey && !e.shiftKey) {
        if (!hasAnySel) return;
        e.preventDefault();

        const chordSet = new Set(state.selectedChordIds);
        const drumSet = new Set(state.selectedChainIds);
        const audioSet = new Set(state.selectedClipIds);

        const nextChordBlocks = hasChordSel
          ? state.chordBlocks.map((b) => {
              if (!chordSet.has(b.id)) return b;
              const isSilent = b.type === 'silence' || b.type === 'break';
              return { ...b, type: isSilent ? ('play' as const) : ('silence' as const) };
            })
          : state.chordBlocks;

        const nextTracks = hasMelodySel
          ? toggleMuteMelodyRegions(state.tracks, state.selectedMelodyRegionRefs, barBeats)
          : state.tracks;

        const nextPatternChain = hasDrumSel
          ? normalizePatternChainItems(state.patternChain).map((c) =>
              drumSet.has(c.id) ? { ...c, isMuted: !c.isMuted ? true : undefined } : c
            )
          : state.patternChain;

        const nextAudioClips = hasAudioSel
          ? state.audioClips.map((c) => (audioSet.has(c.id) ? { ...c, isMuted: !c.isMuted } : c))
          : state.audioClips;

        const activeTrack = nextTracks.find((t) => t.id === state.activeTrackId);
        useSongStore.setState({
          chordBlocks: nextChordBlocks,
          tracks: nextTracks,
          melodyNotes: activeTrack ? activeTrack.notes : state.melodyNotes,
          patternChain: nextPatternChain,
          audioClips: nextAudioClips
        });
        return;
      }

      // Flechas Izquierda / Derecha: Mover selección en bloque
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !isCtrlOrCmd && hasAnySel) {
        e.preventDefault();
        const snapStep =
          e.altKey ? 0.25 :
          state.audioSnapGrid === 'bar' ? barBeats :
          state.audioSnapGrid === '1/2' ? 0.5 :
          state.audioSnapGrid === '1/4' ? 0.25 :
          state.audioSnapGrid === '1/8' ? 0.125 :
          state.audioSnapGrid === '1/16' ? 0.0625 :
          1;
        const rawDelta = (e.key === 'ArrowRight' ? 1 : -1) * snapStep;

        const chordSet = new Set(state.selectedChordIds);
        const drumSet = new Set(state.selectedChainIds);
        const audioSet = new Set(state.selectedClipIds);

        let minStart = Infinity;
        if (hasChordSel) {
          state.chordBlocks.forEach((b) => {
            if (chordSet.has(b.id)) minStart = Math.min(minStart, b.startBeat);
          });
        }
        if (hasMelodySel) {
          state.selectedMelodyRegionRefs.forEach((ref) => {
            const tr = state.tracks.find((t) => t.id === ref.trackId);
            const reg = tr
              ? reconcileTrackRegions(tr.id, tr.notes, tr.regions, barBeats).find(
                  (r) => r.id === ref.regionId
                )
              : undefined;
            if (reg) minStart = Math.min(minStart, reg.startBeat);
          });
        }
        if (hasDrumSel) {
          normalizePatternChainToLinear(state.patternChain).forEach((d) => {
            if (drumSet.has(d.id)) minStart = Math.min(minStart, d.startMeasure * barBeats);
          });
        }
        if (hasAudioSel) {
          state.audioClips.forEach((c) => {
            if (audioSet.has(c.id)) minStart = Math.min(minStart, c.startBeat);
          });
        }

        const safeDelta = Number.isFinite(minStart) ? Math.max(-minStart, rawDelta) : rawDelta;
        if (Math.abs(safeDelta) < 1e-5) return;

        const nextChordBlocks = hasChordSel
          ? state.chordBlocks
              .map((b) =>
                chordSet.has(b.id)
                  ? { ...b, startBeat: Math.max(0, roundBeat(b.startBeat + safeDelta)) }
                  : b
              )
              .sort((a, b) => a.startBeat - b.startBeat)
          : state.chordBlocks;

        let nextTracks = state.tracks;
        let nextMelodyRefs = state.selectedMelodyRegionRefs;
        if (hasMelodySel) {
          const moved = moveOrCloneMelodyRegions(
            state.tracks,
            state.selectedMelodyRegionRefs,
            safeDelta,
            0,
            false,
            barBeats
          );
          nextTracks = moved.tracks;
          nextMelodyRefs = moved.nextSelectedRefs;
        }

        const nextPatternChain = hasDrumSel
          ? normalizePatternChainItems(state.patternChain)
              .map((c) =>
                drumSet.has(c.id)
                  ? {
                      ...c,
                      startMeasure: Math.max(
                        0,
                        Math.round(((c.startMeasure ?? 0) + safeDelta / barBeats) * 16) / 16
                      )
                    }
                  : c
              )
              .sort((a, b) => (a.startMeasure ?? 0) - (b.startMeasure ?? 0))
          : state.patternChain;

        const nextAudioClips = hasAudioSel
          ? state.audioClips.map((c) =>
              audioSet.has(c.id)
                ? { ...c, startBeat: Math.max(0, roundBeat(c.startBeat + safeDelta)) }
                : c
            )
          : state.audioClips;

        const activeTrack = nextTracks.find((t) => t.id === state.activeTrackId);
        useSongStore.setState({
          chordBlocks: nextChordBlocks,
          tracks: nextTracks,
          melodyNotes: activeTrack ? activeTrack.notes : state.melodyNotes,
          patternChain: nextPatternChain,
          audioClips: nextAudioClips,
          selectedMelodyRegionRefs: nextMelodyRefs
        });
        return;
      }

      // Escape: Volver a Cursor o limpiar selección
      if (e.key === 'Escape') {
        if (state.playlistTool !== 'select') {
          setPlaylistTool('select');
        } else {
          clearAllPlaylistSelections();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    splitAudioClip,
    splitChordBlock,
    splitMelodyRegion,
    splitChainItem,
    removeAudioClip,
    duplicateAudioClip,
    toggleClipMute,
    toggleClipWarp,
    toggleClipReverse,
    normalizeClip,
    clearClipSelection,
    clearAllPlaylistSelections,
    selectClips,
    setAudioToolMode,
    setPlaylistTool,
    handleZoomToFit,
    handleAutoFollowClick
  ]);

  // 4. Navegación unificada: Ctrl/Alt+Rueda Zoom al cursor, Shift+Rueda scroll, Middle-click pan
  useTimelineNavigation({
    viewportRef: timelineViewportRef,
    baseBeatWidth: 60,
    zoomLevel: zoomLevel / 60,
    minZoom: 20 / 60,
    maxZoom: 3.0,
    onZoomChange: useCallback((nextScale: number) => {
      setAudioTimelineViewport({ zoomLevel: Math.max(20, Math.min(180, Math.round(nextScale * 60))) });
    }, [setAudioTimelineViewport]),
    onScrollChange: useCallback((nextLeft: number) => {
      setAudioTimelineViewport({ scrollLeft: nextLeft });
    }, [setAudioTimelineViewport]),
    onUserHorizontalScroll: yieldAutoFollow
  });

  // 5. Selección por lazo (Marquee): en PAT sobre Audio; en SONG unificada sobre las 4 capas
  const handleLanesPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;

    if (!isSongMode) {
      if (!target.classList.contains('audio-track-lane') && target !== lanesContainerRef.current) {
        return;
      }
      const container = lanesContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const startX = e.clientX - rect.left;
      const startY = e.clientY - rect.top;
      marqueeDidDragRef.current = false;

      const onMove = (me: PointerEvent) => {
        const curX = me.clientX - rect.left;
        const curY = me.clientY - rect.top;
        if (!marqueeDidDragRef.current && Math.hypot(curX - startX, curY - startY) < 6) {
          return;
        }
        marqueeDidDragRef.current = true;
        setMarquee({ x1: startX, y1: startY, x2: curX, y2: curY });

        const minX = Math.min(startX, curX);
        const maxX = Math.max(startX, curX);
        const minY = Math.min(startY, curY);
        const maxY = Math.max(startY, curY);

        const state = useSongStore.getState();
        const curBpm = state.bpm || 120;
        const hitIds: string[] = [];

        state.audioTracks.forEach((tr, trackIdx) => {
          const laneTop = trackIdx * laneHeight;
          const laneBottom = laneTop + laneHeight;
          if (laneBottom < minY || laneTop > maxY) return;

          state.audioClips.forEach((c) => {
            if (c.trackId !== tr.id) return;
            const cLeft = c.startBeat * zoomLevel;
            const cRight = cLeft + getEffectiveClipDurationBeats(c, curBpm) * zoomLevel;
            if (cRight >= minX && cLeft <= maxX) {
              hitIds.push(c.id);
            }
          });
        });

        selectClips(hitIds);
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        setMarquee(null);
        if (marqueeDidDragRef.current) {
          setTimeout(() => {
            marqueeDidDragRef.current = false;
          }, 0);
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      return;
    }

    // Modo SONG: Lazo multi-capa en espacio vacío cuando la herramienta es Cursor o Ctrl/Cmd
    if (target.closest('.midi-pattern-clip') || target.closest('.audio-clip')) return;
    const isLassoTrigger = playlistTool === 'select' || e.ctrlKey || e.metaKey;
    if (!isLassoTrigger) return;

    const container = lanesContainerRef.current;
    if (!container) return;

    const startRect = container.getBoundingClientRect();
    const startX = e.clientX - startRect.left;
    const startY = e.clientY - startRect.top;

    const isAdditive = e.shiftKey;
    const initialState = useSongStore.getState();
    const baseChordSel = isAdditive ? [...initialState.selectedChordIds] : [];
    const baseMelodySel = isAdditive ? [...initialState.selectedMelodyRegionRefs] : [];
    const baseDrumSel = isAdditive ? [...initialState.selectedChainIds] : [];
    const baseAudioSel = isAdditive ? [...initialState.selectedClipIds] : [];

    marqueeDidDragRef.current = false;

    const onMove = (me: PointerEvent) => {
      const curRect = container.getBoundingClientRect();
      const curX = me.clientX - curRect.left;
      const curY = me.clientY - curRect.top;
      if (!marqueeDidDragRef.current && Math.hypot(curX - startX, curY - startY) < 6) {
        return;
      }
      marqueeDidDragRef.current = true;
      setMarquee({ x1: startX, y1: startY, x2: curX, y2: curY });

      const minX = Math.min(startX, curX);
      const maxX = Math.max(startX, curX);
      const minY = Math.min(startY, curY);
      const maxY = Math.max(startY, curY);

      const state = useSongStore.getState();
      const curBpm = state.bpm || 120;
      const barBeats = getBeatsPerMeasure(state.timeSignature);
      const laneNodes = container.querySelectorAll<HTMLElement>(
        '[data-harmony-lane], [data-melody-track-id], [data-drum-lane], [data-track-id]'
      );

      const hitChordSet = new Set<string>(baseChordSel);
      const hitMelodyMap = new Map<string, SelectedMelodyRegionRef>();
      baseMelodySel.forEach((r) => hitMelodyMap.set(`${r.trackId}::${r.regionId}`, r));
      const hitDrumSet = new Set<string>(baseDrumSel);
      const hitAudioSet = new Set<string>(baseAudioSel);

      laneNodes.forEach((laneEl) => {
        const laneTop = laneEl.offsetTop;
        const laneBottom = laneTop + laneEl.offsetHeight;
        if (laneBottom < minY || laneTop > maxY) return;

        if (laneEl.dataset.harmonyLane) {
          state.chordBlocks.forEach((b) => {
            const cx1 = b.startBeat * zoomLevel;
            const cx2 = cx1 + b.durationBeats * zoomLevel;
            if (cx2 >= minX && cx1 <= maxX) hitChordSet.add(b.id);
          });
        }

        const melodyTrackId = laneEl.dataset.melodyTrackId;
        if (melodyTrackId) {
          const tr = state.tracks.find((t) => t.id === melodyTrackId);
          if (tr) {
            reconcileTrackRegions(tr.id, tr.notes, tr.regions, barBeats).forEach((reg) => {
              const cx1 = reg.startBeat * zoomLevel;
              const cx2 = cx1 + reg.durationBeats * zoomLevel;
              if (cx2 >= minX && cx1 <= maxX) {
                hitMelodyMap.set(`${tr.id}::${reg.id}`, { trackId: tr.id, regionId: reg.id });
              }
            });
          }
        }

        if (laneEl.dataset.drumLane) {
          const laneIdx = Number(laneEl.dataset.drumLaneIndex ?? 0);
          normalizePatternChainToLinear(state.patternChain)
            .filter((d) => d.laneIndex === laneIdx)
            .forEach((d) => {
              const cx1 = d.startMeasure * barBeats * zoomLevel;
              const cx2 = cx1 + d.durationMeasures * barBeats * zoomLevel;
              if (cx2 >= minX && cx1 <= maxX) hitDrumSet.add(d.id);
            });
        }

        const audioTrackId = laneEl.dataset.trackId;
        if (audioTrackId) {
          state.audioClips
            .filter((c) => c.trackId === audioTrackId)
            .forEach((c) => {
              const cx1 = c.startBeat * zoomLevel;
              const cx2 = cx1 + getEffectiveClipDurationBeats(c, curBpm) * zoomLevel;
              if (cx2 >= minX && cx1 <= maxX) hitAudioSet.add(c.id);
            });
        }
      });

      const chordArr = Array.from(hitChordSet);
      useSongStore.setState({
        selectedChordIds: chordArr,
        selectedChordId: chordArr[0] ?? null,
        selectedMelodyRegionRefs: Array.from(hitMelodyMap.values()),
        selectedChainIds: Array.from(hitDrumSet),
        selectedClipIds: Array.from(hitAudioSet)
      });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setMarquee(null);
      if (marqueeDidDragRef.current) {
        setTimeout(() => {
          marqueeDidDragRef.current = false;
        }, 0);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleEmptyLaneClick = useCallback((_trackId: string, beat: number) => {
    if (marqueeDidDragRef.current) return;
    if (useSongStore.getState().tracksViewMode === 'song') {
      clearAllPlaylistSelections();
    } else {
      clearClipSelection();
    }
    toneEngine.seekToBeat(beat);
  }, [clearClipSelection, clearAllPlaylistSelections]);

  // 6. Drag & Drop inteligente (coloca el archivo justo en la pista y compás donde se suelta)
  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    setDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setDragOver(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);

    const files = Array.from(e.dataTransfer.files).filter(isSupportedAudioFile);
    if (files.length === 0) return;

    let targetTrackId: string | null = null;
    let targetBeat: number | undefined;
    const laneEl = (e.target as HTMLElement)?.closest?.('[data-track-id]') as HTMLElement | null;
    if (laneEl) {
      targetTrackId = laneEl.dataset.trackId || null;
      const rect = laneEl.getBoundingClientRect();
      const rawBeat = Math.max(0, (e.clientX - rect.left) / zoomLevel);
      targetBeat = Math.round(rawBeat);
    }

    await importAudioFilesToTracks(files, {
      targetTrackId,
      startBeat: targetBeat
    });
  };

  const handleEmptyImportChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter(isSupportedAudioFile);
    if (files.length > 0) {
      await importAudioFilesToTracks(files);
    }
    if (emptyFileInputRef.current) {
      emptyFileInputRef.current.value = '';
    }
  };

  return (
    <div
      className={`audio-tracks-container ${isSongMode ? 'is-song-mode' : 'is-pat-mode'} ${dragOver ? 'drag-over' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Barra superior de herramientas (con switch PAT | SONG y Smart Auto-Follow) */}
      <AudioTracksToolbar
        onZoomToFit={handleZoomToFit}
        isFollowYielded={isFollowYielded}
        onAutoFollowClick={handleAutoFollowClick}
      />

      {/* Barra contextual DAW de inspección de clip de audio (disponible tanto en PAT como en SONG) */}
      <AudioClipInspectorBar />

      {/* Espacio de trabajo de pistas */}
      <div
        ref={workspaceRef}
        className="audio-workspace"
        onPointerOver={handleWorkspacePointerOver}
        onPointerLeave={handleWorkspacePointerLeave}
      >
        {/* Paleta lateral de 3 pestañas (solo en modo SONG cuando el usuario la abre) */}
        {isSongMode && <PatternPickerSidebar />}

        {/* Columna Izquierda: Cabeceras de Pistas fijas con scroll sincronizado */}
        <div className="audio-headers-column">
          <div className="audio-headers-top-spacer">
            <span>{isSongMode ? 'PISTAS 1:1' : 'PISTAS / MEZCLA'}</span>
            {isSongMode ? (
              (activeMuteCount > 0 || activeSoloCount > 0) && (
                <div className="tracks-global-ms-clear">
                  {activeMuteCount > 0 && (
                    <button
                      type="button"
                      className="tracks-global-clear-pill is-mute"
                      onClick={clearAllTrackMutes}
                      title={`Desmutear todas las pistas (${activeMuteCount} silenciadas)`}
                    >
                      M<span>{activeMuteCount}</span>
                    </button>
                  )}
                  {activeSoloCount > 0 && (
                    <button
                      type="button"
                      className="tracks-global-clear-pill is-solo"
                      onClick={clearAllTrackSolos}
                      title={`Limpiar todos los Solos (${activeSoloCount} activas)`}
                    >
                      S<span>{activeSoloCount}</span>
                    </button>
                  )}
                </div>
              )
            ) : (
              <span className="audio-headers-count">{audioTracks.length}</span>
            )}
          </div>
          <div
            ref={headersListRef}
            className="audio-headers-list"
            onPointerEnter={claimHeadersScrollLeader}
            onPointerDown={claimHeadersScrollLeader}
            onWheel={claimHeadersScrollLeader}
            onTouchStart={claimHeadersScrollLeader}
            onScroll={handleHeadersScroll}
          >
            {isSongMode && (
              <>
                {/* 1. ARMONÍA (colapsable) */}
                <div
                  className="tracks-section-bar harmony-section-bar"
                  onClick={() => toggleSectionCollapsed('harmony')}
                  title={collapsedSections.harmony ? 'Expandir Armonía' : 'Colapsar Armonía'}
                >
                  <span className="tracks-section-label">
                    {collapsedSections.harmony ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
                    <span>ARMONÍA</span>
                  </span>
                </div>
                {!collapsedSections.harmony && <HarmonyTrackHeader compact={audioTrackCompact} />}

                {/* 2. PIANO ROLL / MELODÍAS (colapsable) */}
                <div
                  className="tracks-section-bar melody-section-bar"
                  onClick={() => toggleSectionCollapsed('melody')}
                  title={collapsedSections.melody ? 'Expandir Piano Roll' : 'Colapsar Piano Roll'}
                >
                  <span className="tracks-section-label">
                    {collapsedSections.melody ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
                    <span>PIANO ROLL</span>
                  </span>
                  <button
                    type="button"
                    className="tracks-section-add-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (collapsedSections.melody) toggleSectionCollapsed('melody');
                      addPianoRollTrack();
                      const created = useSongStore.getState().tracks.at(-1);
                      if (created) {
                        useSongStore.getState().openInstrumentStudio(created.channelId, 'browser');
                      }
                    }}
                    title="Añadir nueva pista de Piano Roll"
                  >
                    <Plus size={11} />
                  </button>
                </div>
                {!collapsedSections.melody &&
                  tracks.map((track) => (
                    <MelodyTrackHeader
                      key={track.id}
                      track={track}
                      canDelete={tracks.length > 1}
                      compact={audioTrackCompact}
                      onRequestDeleteTrack={(id, name) => setTrackPendingDelete({ id, name })}
                    />
                  ))}

                {/* 3. BATERÍA (colapsable) */}
                <div
                  className="tracks-section-bar drum-section-bar"
                  onClick={() => toggleSectionCollapsed('drums')}
                  title={collapsedSections.drums ? 'Expandir Batería' : 'Colapsar Batería'}
                >
                  <span className="tracks-section-label">
                    {collapsedSections.drums ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
                    <span>BATERÍA</span>
                  </span>
                  <button
                    type="button"
                    className="tracks-section-add-btn"
                    disabled={effectiveDrumLaneCount >= MAX_DRUM_LANES}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (collapsedSections.drums) toggleSectionCollapsed('drums');
                      addDrumLane();
                    }}
                    title={
                      effectiveDrumLaneCount >= MAX_DRUM_LANES
                        ? `Máximo ${MAX_DRUM_LANES} capas de batería`
                        : 'Añadir capa de batería en paralelo'
                    }
                  >
                    <Plus size={11} />
                  </button>
                </div>
                {!collapsedSections.drums &&
                  Array.from({ length: effectiveDrumLaneCount }).map((_, laneIdx) => (
                    <DrumTrackHeader
                      key={`drum_hdr_${laneIdx}`}
                      laneIndex={laneIdx}
                      laneCount={effectiveDrumLaneCount}
                      compact={audioTrackCompact}
                      onRequestDeleteLane={(idx, clipCount) =>
                        setDrumLanePendingDelete({ laneIndex: idx, clipCount })
                      }
                    />
                  ))}

                {/* 4. AUDIO MULTITRACK (colapsable) */}
                <div
                  className="tracks-section-bar audio-section-bar"
                  onClick={() => toggleSectionCollapsed('audio')}
                  title={collapsedSections.audio ? 'Expandir Audio' : 'Colapsar Audio'}
                >
                  <span className="tracks-section-label">
                    {collapsedSections.audio ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
                    <span>AUDIO</span>
                  </span>
                  <button
                    type="button"
                    className="tracks-section-add-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (collapsedSections.audio) toggleSectionCollapsed('audio');
                      addAudioTrack();
                    }}
                    title="Añadir nueva pista de audio"
                  >
                    <Plus size={11} />
                  </button>
                </div>
              </>
            )}

            {(!isSongMode || !collapsedSections.audio) &&
              audioTracks.map((track) => (
                <AudioTrackHeader
                  key={track.id}
                  track={track}
                  clipCount={audioClips.filter((c) => c.trackId === track.id).length}
                  compact={audioTrackCompact}
                  liveRms={track.isArmed ? recordingRms : 0}
                />
              ))}
          </div>
        </div>

        {/* Columna Derecha: Regla y Carriles de Clips con Scroll Sincronizado */}
        <div className="audio-timeline-column">
          <div
            ref={timelineViewportRef}
            className="audio-timeline-viewport"
            onPointerEnter={claimTimelineScrollLeader}
            onPointerDown={claimTimelineScrollLeader}
            onWheel={claimTimelineScrollLeader}
            onTouchStart={claimTimelineScrollLeader}
            onScroll={handleTimelineScroll}
          >
            <div className="audio-timeline-inner" style={{ width: totalTimelineWidth }}>
              <AudioTimelineRuler
                totalBeats={totalBeats}
                zoomLevel={zoomLevel}
                onSeek={(beat) => toneEngine.seekToBeat(beat)}
              />

              <AudioPlayhead zoomLevel={zoomLevel} />

              {/* Carriles de Clips + Lazo de selección múltiple */}
              <div
                ref={lanesContainerRef}
                className="audio-lanes-container"
                onPointerDown={handleLanesPointerDown}
              >
                {isSongMode && (
                  <>
                    {/* 1. Separador + Carril ARMONÍA */}
                    <div
                      className="tracks-lane-section-spacer harmony-spacer"
                      style={{ width: totalTimelineWidth }}
                    />
                    {!collapsedSections.harmony && (
                      <HarmonyTrackLane
                        zoomLevel={zoomLevel}
                        totalWidth={totalTimelineWidth}
                        compact={audioTrackCompact}
                      />
                    )}

                    {/* 2. Separador + Carriles PIANO ROLL */}
                    <div
                      className="tracks-lane-section-spacer melody-spacer"
                      style={{ width: totalTimelineWidth }}
                    />
                    {!collapsedSections.melody &&
                      tracks.map((track) => (
                        <MelodyTrackLane
                          key={track.id}
                          track={track}
                          zoomLevel={zoomLevel}
                          totalWidth={totalTimelineWidth}
                          compact={audioTrackCompact}
                        />
                      ))}

                    {/* 3. Separador + Carriles BATERÍA */}
                    <div
                      className="tracks-lane-section-spacer drum-spacer"
                      style={{ width: totalTimelineWidth }}
                    />
                    {!collapsedSections.drums &&
                      Array.from({ length: effectiveDrumLaneCount }).map((_, laneIdx) => (
                        <DrumTrackLane
                          key={`drum_lane_${laneIdx}`}
                          laneIndex={laneIdx}
                          zoomLevel={zoomLevel}
                          totalWidth={totalTimelineWidth}
                          compact={audioTrackCompact}
                        />
                      ))}

                    {/* 4. Separador AUDIO MULTITRACK */}
                    <div
                      className="tracks-lane-section-spacer audio-spacer"
                      style={{ width: totalTimelineWidth }}
                    />
                  </>
                )}

                {(!isSongMode || !collapsedSections.audio) &&
                  audioTracks.map((track) => {
                    const trackClips = audioClips.filter((c) => c.trackId === track.id);
                    return (
                      <AudioTrackLane
                        key={track.id}
                        track={track}
                        clips={trackClips}
                        zoomLevel={zoomLevel}
                        beatsPerMeasure={beatsPerMeasure}
                        totalWidth={totalTimelineWidth}
                        compact={audioTrackCompact}
                        onEmptyLaneClick={handleEmptyLaneClick}
                      />
                    );
                  })}

                {marquee && (
                  <div
                    className={isSongMode ? 'playlist-marquee-rect' : 'audio-marquee-box'}
                    style={{
                      left: Math.min(marquee.x1, marquee.x2),
                      top: Math.min(marquee.y1, marquee.y2),
                      width: Math.abs(marquee.x2 - marquee.x1),
                      height: Math.abs(marquee.y2 - marquee.y1)
                    }}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Watermark en modo PAT cuando no hay clips de audio */}
          {!isSongMode && audioClips.length === 0 && (
            <div className="audio-tracks-empty-watermark">
              <input
                ref={emptyFileInputRef}
                type="file"
                accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a"
                multiple
                style={{ display: 'none' }}
                onChange={handleEmptyImportChange}
              />
              <div className="watermark-icon">
                <AudioWaveform size={24} />
              </div>
              <div className="watermark-title">ESTACIÓN DE AUDIO MULTITRACK</div>
              <div className="watermark-subtitle">
                Arrastra pistas o loops (WAV, MP3, FLAC) para detectar su <strong>BPM automáticamente</strong> y sincronizarlos al tempo del proyecto, o pulsa <strong>R</strong> para grabar. Cambia a <strong>SONG</strong> arriba si deseas ver el arreglo completo 1:1.
              </div>
              <div className="audio-tracks-empty-actions">
                <button
                  type="button"
                  className="audio-empty-action-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    emptyFileInputRef.current?.click();
                  }}
                >
                  <Upload size={13} />
                  <span>IMPORTAR AUDIO</span>
                </button>
                <button
                  type="button"
                  className="audio-empty-action-btn record-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    startAudioRecording();
                  }}
                >
                  <Mic size={13} />
                  <span>GRABAR (R)</span>
                </button>
              </div>
            </div>
          )}

          {/* Guía compacta en modo SONG solo si todo el proyecto está vacío */}
          {isSongMode && isTimelineCompletelyEmpty && (
            <div className="audio-tracks-empty-watermark compact-playlist-hint">
              <input
                ref={emptyFileInputRef}
                type="file"
                accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a"
                multiple
                style={{ display: 'none' }}
                onChange={handleEmptyImportChange}
              />
              <div className="watermark-title">ARREGLO COMPLETO 1:1 (SONG)</div>
              <div className="watermark-subtitle">
                <strong>Armonía</strong>, <strong>Piano Roll</strong> y <strong>Batería</strong> comparten exactamente la misma línea de tiempo con sus editores. Abre el panel izquierdo para pintar bloques, haz doble clic en cualquier pista para abrir su editor, o importa / graba audio.
              </div>
              <div className="audio-tracks-empty-actions">
                <button
                  type="button"
                  className="audio-empty-action-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    emptyFileInputRef.current?.click();
                  }}
                >
                  <Upload size={13} />
                  <span>IMPORTAR AUDIO</span>
                </button>
                <button
                  type="button"
                  className="audio-empty-action-btn record-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    startAudioRecording();
                  }}
                >
                  <Mic size={13} />
                  <span>GRABAR (R)</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Overlay sutil al arrastrar archivos de audio sobre la vista */}
      {dragOver && (
        <div className="audio-tracks-drop-indicator">
          <span>SUELTA EL AUDIO EN CUALQUIER PISTA PARA IMPORTAR Y DETECTAR BPM</span>
        </div>
      )}

      {/* Modal de confirmación para eliminar canal de Piano Roll con notas */}
      <ConfirmModal
        isOpen={Boolean(trackPendingDelete)}
        title="Eliminar Pista de Piano Roll"
        message={
          trackPendingDelete
            ? `¿Seguro que deseas eliminar la pista "${trackPendingDelete.name}" y todas sus notas? Esta acción también eliminará su canal en el Mixer.`
            : ''
        }
        confirmText="Eliminar Pista"
        cancelText="Cancelar"
        isDanger={true}
        onConfirm={() => {
          if (trackPendingDelete) {
            removePianoRollTrack(trackPendingDelete.id);
          }
          setTrackPendingDelete(null);
        }}
        onCancel={() => setTrackPendingDelete(null)}
      />

      {/* Modal de confirmación para eliminar capa de batería con clips */}
      <ConfirmModal
        isOpen={Boolean(drumLanePendingDelete)}
        title="Eliminar Capa de Batería"
        message={
          drumLanePendingDelete
            ? `¿Seguro que deseas eliminar la Capa C${drumLanePendingDelete.laneIndex + 1} de batería y sus ${drumLanePendingDelete.clipCount} clips? (Puedes deshacer con Ctrl+Z)`
            : ''
        }
        confirmText="Eliminar Capa"
        cancelText="Cancelar"
        isDanger={true}
        onConfirm={() => {
          if (drumLanePendingDelete) {
            removeDrumLane(drumLanePendingDelete.laneIndex);
          }
          setDrumLanePendingDelete(null);
        }}
        onCancel={() => setDrumLanePendingDelete(null)}
      />

      {/* Modal de Calibración de Latencia */}
      <AudioLatencyModal />
    </div>
  );
};
