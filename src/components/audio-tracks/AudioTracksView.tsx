/**
 * AudioTracksView.tsx
 * Vista principal de la estación de trabajo de pistas de audio (DAW Multitrack) de Phosphor.
 * Orquesta la barra de herramientas, el inspector contextual de clip (BPM/Warp/Pitch/Fades),
 * la regla de compases, los carriles sincronizados, selección múltiple por lazo (Marquee),
 * auto-seguimiento del cabezal, Drag & Drop directo a pista/compás y atajos DAW completos.
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import './audioTracks.css';
import { AudioWaveform, Upload, Mic } from 'lucide-react';
import { useSongStore } from '../../store/songStore';
import { toneEngine } from '../../audio/toneEngine';
import { AudioTracksToolbar } from './AudioTracksToolbar';
import { AudioClipInspectorBar } from './AudioClipInspectorBar';
import { AudioTimelineRuler } from './AudioTimelineRuler';
import { AudioPlayhead } from './AudioPlayhead';
import { AudioTrackHeader, AudioTrackLane } from './AudioTrackLane';
import { AudioLatencyModal } from './AudioLatencyModal';
import { useTimelineNavigation } from '../../hooks/useTimelineNavigation';
import { isTypingTarget, isModalBlockingShortcuts } from '../../core/shortcuts/isTypingTarget';
import { importAudioFilesToTracks, isSupportedAudioFile } from '../../core/session/projectFileImport';
import { getEffectiveClipDurationBeats } from '../../core/audio/audioClipDsp';

interface MarqueeRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export const AudioTracksView: React.FC = () => {
  const audioTracks = useSongStore((state) => state.audioTracks);
  const audioClips = useSongStore((state) => state.audioClips);
  const recordingRms = useSongStore((state) => state.recordingRms);
  const audioTimelineViewport = useSongStore((state) => state.audioTimelineViewport);
  const audioTrackCompact = useSongStore((state) => state.audioTrackCompact);
  const audioAutoFollow = useSongStore((state) => state.audioAutoFollow);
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
  const setAudioTimelineViewport = useSongStore((state) => state.setAudioTimelineViewport);
  const startAudioRecording = useSongStore((state) => state.startAudioRecording);

  const headersListRef = useRef<HTMLDivElement | null>(null);
  const timelineViewportRef = useRef<HTMLDivElement | null>(null);
  const lanesContainerRef = useRef<HTMLDivElement | null>(null);
  const emptyFileInputRef = useRef<HTMLInputElement | null>(null);
  const isSyncingScrollRef = useRef(false);
  const marqueeDidDragRef = useRef(false);

  const [dragOver, setDragOver] = useState(false);
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null);

  const beatsPerMeasure = timeSignature === '3/4' ? 3 : timeSignature === '6/8' ? 6 : 4;
  const laneHeight = audioTrackCompact ? 56 : 76;

  // Calcular beats totales respetando duraciones efectivas con Warp/Stretch
  const maxClipEndBeat = audioClips.reduce((max, clip) => {
    const clipBeats = getEffectiveClipDurationBeats(clip, bpm);
    return Math.max(max, clip.startBeat + clipBeats);
  }, 32);

  const totalBeats = Math.max(64, Math.ceil(maxClipEndBeat + 16));
  const zoomLevel = audioTimelineViewport.zoomLevel || 60;
  const totalTimelineWidth = totalBeats * zoomLevel;

  // Zoom-to-Fit reutilizable (Botón Toolbar + Ctrl+0)
  const handleZoomToFit = useCallback(() => {
    const state = useSongStore.getState();
    const viewport = timelineViewportRef.current;
    if (!viewport || state.audioClips.length === 0) {
      setAudioTimelineViewport({ zoomLevel: 60, scrollLeft: 0 });
      if (viewport) viewport.scrollLeft = 0;
      return;
    }
    const curBpm = state.bpm || 120;
    const minBeat = Math.min(...state.audioClips.map((c) => c.startBeat));
    const maxBeat = Math.max(
      ...state.audioClips.map((c) => c.startBeat + getEffectiveClipDurationBeats(c, curBpm))
    );
    const spanBeats = Math.max(4, maxBeat - minBeat + 1);
    const viewW = Math.max(300, viewport.clientWidth - 40);
    const nextZoom = Math.max(20, Math.min(180, Math.floor(viewW / spanBeats)));
    setAudioTimelineViewport({ zoomLevel: nextZoom });
    requestAnimationFrame(() => {
      if (timelineViewportRef.current) {
        timelineViewportRef.current.scrollLeft = Math.max(0, minBeat * nextZoom - 16);
      }
    });
  }, [setAudioTimelineViewport]);

  // 1. Sincronización bidireccional del scroll vertical
  const handleTimelineScroll = useCallback(() => {
    if (isSyncingScrollRef.current) return;
    if (!timelineViewportRef.current || !headersListRef.current) return;

    isSyncingScrollRef.current = true;
    headersListRef.current.scrollTop = timelineViewportRef.current.scrollTop;
    requestAnimationFrame(() => {
      isSyncingScrollRef.current = false;
    });
  }, []);

  const handleHeadersScroll = useCallback(() => {
    if (isSyncingScrollRef.current) return;
    if (!timelineViewportRef.current || !headersListRef.current) return;

    isSyncingScrollRef.current = true;
    timelineViewportRef.current.scrollTop = headersListRef.current.scrollTop;
    requestAnimationFrame(() => {
      isSyncingScrollRef.current = false;
    });
  }, []);

  // 2. Auto-Follow del cabezal durante la reproducción
  useEffect(() => {
    if (!isPlaying || !audioAutoFollow) return;
    let rafId = 0;

    const tick = () => {
      const vp = timelineViewportRef.current;
      if (vp) {
        const beat = toneEngine.getLiveBeat();
        const x = beat * zoomLevel;
        const left = vp.scrollLeft;
        const right = left + vp.clientWidth;
        if (x > right - vp.clientWidth * 0.14 || x < left) {
          vp.scrollLeft = Math.max(0, x - vp.clientWidth * 0.22);
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, audioAutoFollow, zoomLevel]);

  // 3. Atajos de teclado DAW unificados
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

      // V: Herramienta Selección
      if (keyLower === 'v' && !isCtrlOrCmd && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        setAudioToolMode('select');
        return;
      }

      // C: Alternar herramienta Cuchilla (Razor)
      if (keyLower === 'c' && !isCtrlOrCmd && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        setAudioToolMode(state.audioToolMode === 'razor' ? 'select' : 'razor');
        return;
      }

      // S: Dividir clip seleccionado (o bajo cabezal) en la posición actual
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

      // W: Alternar Sync BPM (Warp) en clips seleccionados
      if (keyLower === 'w' && !isCtrlOrCmd && !e.altKey && !e.shiftKey && state.selectedClipIds.length > 0) {
        e.preventDefault();
        state.selectedClipIds.forEach((id) => toggleClipWarp(id));
        return;
      }

      // N: Normalizar clips seleccionados a -1 dBFS
      if (keyLower === 'n' && !isCtrlOrCmd && !e.altKey && !e.shiftKey && state.selectedClipIds.length > 0) {
        e.preventDefault();
        state.selectedClipIds.forEach((id) => normalizeClip(id, -1.0));
        return;
      }

      // Shift+R: Invertir (Reverse) clips seleccionados
      if (keyLower === 'r' && e.shiftKey && !isCtrlOrCmd && !e.altKey && state.selectedClipIds.length > 0) {
        e.preventDefault();
        state.selectedClipIds.forEach((id) => toggleClipReverse(id));
        return;
      }

      // Supr / Backspace: Eliminar clips seleccionados
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const selIds = state.selectedClipIds;
        if (selIds.length > 0) {
          e.preventDefault();
          selIds.forEach((id) => removeAudioClip(id));
        }
        return;
      }

      // Ctrl+A: Seleccionar todos los clips de audio
      if (isCtrlOrCmd && keyLower === 'a') {
        e.preventDefault();
        selectClips(state.audioClips.map((c) => c.id));
        return;
      }

      // Ctrl+0: Zoom to Fit
      if (isCtrlOrCmd && e.key === '0') {
        e.preventDefault();
        handleZoomToFit();
        return;
      }

      // Ctrl+D: Duplicar clips seleccionados
      if (isCtrlOrCmd && keyLower === 'd') {
        const selIds = state.selectedClipIds;
        if (selIds.length > 0) {
          e.preventDefault();
          selIds.forEach((id) => duplicateAudioClip(id));
        }
        return;
      }

      // M: Silenciar / Desmutear clips seleccionados
      if (keyLower === 'm' && !isCtrlOrCmd && !e.altKey && !e.shiftKey) {
        const selIds = state.selectedClipIds;
        if (selIds.length > 0) {
          e.preventDefault();
          selIds.forEach((id) => toggleClipMute(id));
        }
        return;
      }

      // Flechas Izquierda / Derecha: Mover clips seleccionados por el snap activo
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !isCtrlOrCmd && state.selectedClipIds.length > 0) {
        e.preventDefault();
        const bPerM = state.timeSignature === '3/4' ? 3 : state.timeSignature === '6/8' ? 6 : 4;
        const snapStep =
          e.altKey ? 0.25 :
          state.audioSnapGrid === 'bar' ? bPerM :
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

      // Escape: Volver a Cursor y deseleccionar
      if (e.key === 'Escape') {
        setAudioToolMode('select');
        clearClipSelection();
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    splitAudioClip,
    removeAudioClip,
    duplicateAudioClip,
    toggleClipMute,
    toggleClipWarp,
    toggleClipReverse,
    normalizeClip,
    clearClipSelection,
    selectClips,
    setAudioToolMode,
    handleZoomToFit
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
    }, [setAudioTimelineViewport])
  });

  // 5. Selección por lazo (Marquee) al arrastrar sobre espacio vacío de los carriles
  const handleLanesPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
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
        // Evitar que el click subsiguiente borre la selección por lazo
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
    clearClipSelection();
    toneEngine.seekToBeat(beat);
  }, [clearClipSelection]);

  // 6. Drag & Drop inteligente (coloca el archivo justo en la pista y compás donde se suelta)
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setDragOver(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);

    const files = Array.from(e.dataTransfer.files).filter(isSupportedAudioFile);
    if (files.length === 0) return;

    // Detectar carril y beat bajo el puntero al soltar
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
      className={`audio-tracks-container ${dragOver ? 'drag-over' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Barra superior de herramientas */}
      <AudioTracksToolbar onZoomToFit={handleZoomToFit} />

      {/* Barra contextual DAW de inspección de clip (BPM, Warp, Pitch, Ganancia, Fades, Reverse) */}
      <AudioClipInspectorBar />

      {/* Espacio de trabajo de pistas */}
      <div className="audio-workspace">
        {/* Columna Izquierda: Cabeceras de Pistas fijas con scroll sincronizado */}
        <div className="audio-headers-column">
          <div className="audio-headers-top-spacer">
            <span>PISTAS / MEZCLA</span>
            <span className="audio-headers-count">{audioTracks.length}</span>
          </div>
          <div
            ref={headersListRef}
            className="audio-headers-list"
            onScroll={handleHeadersScroll}
          >
            {audioTracks.map((track) => (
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
                {audioTracks.map((track) => {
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
                    className="audio-marquee-box"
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

          {/* Watermark de estado vacío siempre centrado en el área visible */}
          {audioClips.length === 0 && (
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
                Arrastra pistas o loops (WAV, MP3, FLAC) para detectar su <strong>BPM automáticamente</strong> y sincronizarlos al tempo del proyecto, o pulsa <strong>R</strong> para grabar.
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

      {/* Modal de Calibración de Latencia */}
      <AudioLatencyModal />
    </div>
  );
};
