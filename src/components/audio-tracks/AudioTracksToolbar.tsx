/**
 * AudioTracksToolbar.tsx
 * Barra superior contextual y minimalista para la vista TRACKS (PAT | SONG):
 * - En PAT: controles completos de estación de Audio Multitrack (Pista activa, M/S, Cursor/Cuchilla, Grabar, Cargar, Split, Snap, Latencia).
 * - En SONG: controles limpios y sin duplicidades (Switch PAT|SONG, toggle Paleta, indicador de pista activa, Cursor/Pintar/Navaja, Split multi-capa).
 * - Reloj LCD en vivo a 60 FPS (cero re-renders) + Smart Auto-Follow con estado de cesión temporal.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import {
  Plus,
  Mic,
  Upload,
  Scissors,
  Sliders,
  Magnet,
  MousePointer2,
  Paintbrush,
  Slice,
  Maximize2,
  Navigation,
  Rows3,
  PanelLeft
} from 'lucide-react';
import { useSongStore } from '../../store/songStore';
import { toneEngine } from '../../audio/toneEngine';
import { UnifiedToolbar } from '../shared/UnifiedToolbar';
import { PhysicalZoomControl } from '../shared/PhysicalZoomControl';
import { CustomSelect } from '../ui/CustomSelect';
import { importAudioFilesToTracks, isSupportedAudioFile } from '../../core/session/projectFileImport';
import { getEffectiveClipDurationBeats } from '../../core/audio/audioClipDsp';
import { getBeatsPerMeasure } from '../../core/audio/arrangementResolver';
import { reconcileTrackRegions } from '../../core/audio/melodyRegionUtils';
import { createTempoMap } from '../../core/music';
import { normalizePatternChainToLinear } from '../../utils/typeDefinitions';

interface AudioTracksToolbarProps {
  onZoomToFit?: () => void;
  isFollowYielded?: boolean;
  onAutoFollowClick?: () => void;
}

function formatMiniClock(secondsTotal: number): string {
  const safe = Math.max(0, Math.floor(secondsTotal));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/** Reloj LCD aislado que lee toneEngine.getLiveBeat() a 60 FPS sin re-renderizar la toolbar */
const LiveTracksClock: React.FC = React.memo(() => {
  const isPlaying = useSongStore((state) => state.isPlaying);
  const currentBeat = useSongStore((state) => state.currentBeat);
  const bpm = useSongStore((state) => state.bpm || 120);
  const tempoMarkers = useSongStore((state) => state.tempoMarkers || []);
  const timeSignature = useSongStore((state) => state.timeSignature || '4/4');

  const barBeatRef = useRef<HTMLSpanElement | null>(null);
  const clockRef = useRef<HTMLSpanElement | null>(null);

  const beatsPerMeasure = getBeatsPerMeasure(timeSignature);
  const tempoMap = useMemo(() => createTempoMap(bpm, tempoMarkers), [bpm, tempoMarkers]);

  useEffect(() => {
    const paint = (beat: number) => {
      const safeBeat = Math.max(0, beat || 0);
      const measureNum = Math.floor(safeBeat / beatsPerMeasure) + 1;
      const beatInMeasure = Math.floor(safeBeat % beatsPerMeasure) + 1;
      const sec = tempoMap.beatToSeconds(safeBeat);
      if (barBeatRef.current) {
        barBeatRef.current.textContent = `${measureNum}.${beatInMeasure}`;
      }
      if (clockRef.current) {
        clockRef.current.textContent = formatMiniClock(sec);
      }
    };

    if (!isPlaying) {
      paint(currentBeat);
      return;
    }

    let rafId = 0;
    const tick = () => {
      paint(toneEngine.getLiveBeat());
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, currentBeat, beatsPerMeasure, tempoMap]);

  return (
    <div className="audio-display-badge" title="Posición del cabezal en vivo (Compás.Beat · Tiempo)">
      <span ref={barBeatRef}>1.1</span>
      <span className="audio-display-sep">·</span>
      <span ref={clockRef} className="audio-display-clock">0:00</span>
    </div>
  );
});

export const AudioTracksToolbar: React.FC<AudioTracksToolbarProps> = ({
  onZoomToFit,
  isFollowYielded = false,
  onAutoFollowClick
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const audioTracks = useSongStore((state) => state.audioTracks);
  const audioClips = useSongStore((state) => state.audioClips);
  const tracks = useSongStore((state) => state.tracks);
  const channels = useSongStore((state) => state.channels);
  const bpm = useSongStore((state) => state.bpm || 120);
  const timeSignature = useSongStore((state) => state.timeSignature || '4/4');
  const selectedTrackId = useSongStore((state) => state.selectedTrackId);
  const selectedClipIds = useSongStore((state) => state.selectedClipIds);
  const selectedChordIds = useSongStore((state) => state.selectedChordIds);
  const selectedMelodyRegionRefs = useSongStore((state) => state.selectedMelodyRegionRefs);
  const selectedChainIds = useSongStore((state) => state.selectedChainIds);
  const selectedPlaylistTrack = useSongStore((state) => state.selectedPlaylistTrack);
  const currentBeat = useSongStore((state) => state.currentBeat);
  const isRecordingAudio = useSongStore((state) => state.isRecordingAudio);
  const armedTrackId = useSongStore((state) => state.armedTrackId);
  const audioSnapGrid = useSongStore((state) => state.audioSnapGrid);
  const audioToolMode = useSongStore((state) => state.audioToolMode);
  const tracksViewMode = useSongStore((state) => state.tracksViewMode);
  const playlistTool = useSongStore((state) => state.playlistTool);
  const isPickerOpen = useSongStore((state) => state.isPickerOpen);
  const audioAutoFollow = useSongStore((state) => state.audioAutoFollow);
  const audioTrackCompact = useSongStore((state) => state.audioTrackCompact);
  const audioTimelineViewport = useSongStore((state) => state.audioTimelineViewport);
  const audioLatencyCalibrationMs = useSongStore((state) => state.audioLatencyCalibrationMs);

  const addAudioTrack = useSongStore((state) => state.addAudioTrack);
  const updateAudioTrack = useSongStore((state) => state.updateAudioTrack);
  const setSelectedTrackId = useSongStore((state) => state.setSelectedTrackId);
  const splitAudioClip = useSongStore((state) => state.splitAudioClip);
  const splitChordBlock = useSongStore((state) => state.splitChordBlock);
  const splitMelodyRegion = useSongStore((state) => state.splitMelodyRegion);
  const splitChainItem = useSongStore((state) => state.splitChainItem);
  const setAudioSnapGrid = useSongStore((state) => state.setAudioSnapGrid);
  const setAudioToolMode = useSongStore((state) => state.setAudioToolMode);
  const setTracksViewMode = useSongStore((state) => state.setTracksViewMode);
  const setPlaylistTool = useSongStore((state) => state.setPlaylistTool);
  const setIsPickerOpen = useSongStore((state) => state.setIsPickerOpen);
  const setAudioAutoFollow = useSongStore((state) => state.setAudioAutoFollow);
  const setAudioTrackCompact = useSongStore((state) => state.setAudioTrackCompact);
  const setAudioTimelineViewport = useSongStore((state) => state.setAudioTimelineViewport);
  const setIsLatencyModalOpen = useSongStore((state) => state.setIsLatencyModalOpen);
  const startAudioRecording = useSongStore((state) => state.startAudioRecording);
  const stopAudioRecording = useSongStore((state) => state.stopAudioRecording);

  const isSongMode = tracksViewMode === 'song';
  const beatsPerMeasure = getBeatsPerMeasure(timeSignature);

  const activeAudioTrack = audioTracks.find((t) => t.id === selectedTrackId) || audioTracks[0];
  const isAudioMuted = activeAudioTrack?.muted ?? false;
  const isAudioSolo = activeAudioTrack?.solo ?? false;

  // Etiqueta contextual de la pista seleccionada en modo SONG
  const activeSongTrackMeta = useMemo(() => {
    if (selectedPlaylistTrack.kind === 'harmony') {
      return { name: channels?.chords?.name || 'Acordes', color: '#60a5fa' };
    }
    if (selectedPlaylistTrack.kind === 'melody') {
      const tr = tracks.find((t) => t.id === selectedPlaylistTrack.trackId);
      return { name: tr?.name || 'Melodía', color: tr?.color || '#a78bfa' };
    }
    if (selectedPlaylistTrack.kind === 'drums') {
      const laneIdx = selectedPlaylistTrack.laneIndex ?? 0;
      const base = channels?.drums?.name || 'Batería';
      return { name: laneIdx > 0 ? `${base} · C${laneIdx + 1}` : base, color: '#2dd4bf' };
    }
    const audioTr = audioTracks.find((t) => t.id === selectedPlaylistTrack.trackId) || activeAudioTrack;
    return { name: audioTr?.name || 'Audio', color: audioTr?.color || '#e5a93c' };
  }, [selectedPlaylistTrack, channels, tracks, audioTracks, activeAudioTrack]);

  const handleToggleRecord = async () => {
    if (isRecordingAudio) {
      await stopAudioRecording();
    } else {
      await startAudioRecording();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter(isSupportedAudioFile);
    if (files.length > 0) {
      await importAudioFilesToTracks(files, {
        targetTrackId: armedTrackId || selectedTrackId || null,
        startBeat: Math.floor(currentBeat || 0)
      });
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const clipUnderPlayhead = activeAudioTrack
    ? audioClips.find(
        (c) =>
          c.trackId === activeAudioTrack.id &&
          currentBeat >= c.startBeat &&
          currentBeat <= c.startBeat + getEffectiveClipDurationBeats(c, bpm)
      )
    : undefined;

  const hasSongSelection =
    selectedChordIds.length > 0 ||
    selectedMelodyRegionRefs.length > 0 ||
    selectedChainIds.length > 0 ||
    selectedClipIds.length > 0;

  const canSplit = isSongMode
    ? hasSongSelection || Boolean(clipUnderPlayhead)
    : selectedClipIds.length > 0 || Boolean(clipUnderPlayhead);

  const handleSplitAtPlayhead = () => {
    const state = useSongStore.getState();
    const curBeat = state.isPlaying ? toneEngine.getLiveBeat() : state.currentBeat || 0;

    if (!isSongMode) {
      if (state.selectedClipIds.length > 0) {
        state.selectedClipIds.forEach((id) => splitAudioClip(id, curBeat));
      } else if (clipUnderPlayhead) {
        splitAudioClip(clipUnderPlayhead.id, curBeat);
      }
      return;
    }

    const curMeasure = curBeat / beatsPerMeasure;
    const linearDrums = normalizePatternChainToLinear(state.patternChain);

    state.selectedChordIds.forEach((id) => {
      const b = state.chordBlocks.find((c) => c.id === id);
      if (b && curBeat > b.startBeat + 0.06 && curBeat < b.startBeat + b.durationBeats - 0.06) {
        splitChordBlock(id, curBeat);
      }
    });
    state.selectedMelodyRegionRefs.forEach((ref) => {
      const tr = state.tracks.find((t) => t.id === ref.trackId);
      if (!tr) return;
      const reg = reconcileTrackRegions(tr.id, tr.notes, tr.regions, beatsPerMeasure).find(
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
      if (c && curBeat > c.startBeat + 0.06 && curBeat < c.startBeat + getEffectiveClipDurationBeats(c, bpm) - 0.06) {
        splitAudioClip(id, curBeat);
      }
    });
  };

  const trackOptions = audioTracks.map((t) => ({
    value: t.id,
    label: (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
        <span
          style={{
            width: '8px',
            height: '8px',
            borderRadius: '2px',
            backgroundColor: t.color,
            display: 'inline-block'
          }}
        />
        {t.name}
      </span>
    )
  }));

  const handleFollowBtnClick = () => {
    if (onAutoFollowClick) {
      onAutoFollowClick();
    } else {
      setAudioAutoFollow(!audioAutoFollow);
    }
  };

  const followTitle = !audioAutoFollow
    ? 'Activar seguimiento automático del cabezal (Tecla F)'
    : isFollowYielded
    ? 'Seguimiento pausado por desplazamiento manual · Clic o F para re-centrar (se reactiva al pausar/reproducir)'
    : 'Seguimiento automático activo · Haz scroll manual para explorar libremente (Tecla F)';

  return (
    <UnifiedToolbar
      className="audio-tracks-unified-toolbar"
      left={
        <>
          {/* Switch PAT | SONG */}
          <div
            className="physical-segment-tray tracks-mode-switch"
            role="group"
            aria-label="Modo de vista Tracks"
            title="PAT: Solo pistas de Audio · SONG: Arreglo completo 1:1"
          >
            <button
              type="button"
              className={`physical-segment-btn tracks-mode-btn ${!isSongMode ? 'active' : ''}`}
              onClick={() => setTracksViewMode('pat')}
              aria-pressed={!isSongMode}
            >
              PAT
            </button>
            <button
              type="button"
              className={`physical-segment-btn tracks-mode-btn mode-song ${isSongMode ? 'active' : ''}`}
              onClick={() => setTracksViewMode('song')}
              aria-pressed={isSongMode}
            >
              SONG
            </button>
          </div>

          {isSongMode ? (
            <>
              <button
                type="button"
                className={`physical-btn ${isPickerOpen ? 'active' : ''}`}
                onClick={() => setIsPickerOpen(!isPickerOpen)}
                title={isPickerOpen ? 'Ocultar paleta (Acordes · Drums · Audio)' : 'Abrir paleta (Acordes · Drums · Audio)'}
                aria-pressed={isPickerOpen}
              >
                <PanelLeft size={13} />
              </button>

              <div className="song-active-track-pill" title={`Pista activa: ${activeSongTrackMeta.name}`}>
                <span
                  className="song-active-track-dot"
                  style={{ backgroundColor: activeSongTrackMeta.color }}
                />
                <span className="song-active-track-name">{activeSongTrackMeta.name}</span>
              </div>
            </>
          ) : (
            <>
              <div style={{ display: 'inline-flex', gap: '4px', alignItems: 'center' }}>
                <button
                  type="button"
                  className={`control-btn mute-toggle ${isAudioMuted ? 'active' : ''}`}
                  onClick={() => activeAudioTrack && updateAudioTrack(activeAudioTrack.id, { muted: !activeAudioTrack.muted })}
                  disabled={!activeAudioTrack}
                  title={isAudioMuted ? 'Desmutear pista activa' : 'Silenciar pista activa (Mute)'}
                  style={{
                    width: '28px',
                    height: '28px',
                    fontSize: '0.7rem',
                    fontWeight: 'bold',
                    fontFamily: "'Share Tech Mono', monospace"
                  }}
                >
                  M
                </button>
                <button
                  type="button"
                  className={`control-btn solo-toggle ${isAudioSolo ? 'active' : ''}`}
                  onClick={() => activeAudioTrack && updateAudioTrack(activeAudioTrack.id, { solo: !activeAudioTrack.solo })}
                  disabled={!activeAudioTrack}
                  title={isAudioSolo ? 'Desactivar Solo de pista activa' : 'Aislar pista activa (Solo)'}
                  style={{
                    width: '28px',
                    height: '28px',
                    fontSize: '0.7rem',
                    fontWeight: 'bold',
                    fontFamily: "'Share Tech Mono', monospace"
                  }}
                >
                  S
                </button>
              </div>

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span
                  style={{
                    fontSize: '0.68rem',
                    fontFamily: "'Share Tech Mono', monospace",
                    color: 'var(--text-secondary)'
                  }}
                >
                  PISTA:
                </span>
                <CustomSelect
                  value={activeAudioTrack?.id || ''}
                  onChange={(val) => setSelectedTrackId(val)}
                  options={trackOptions}
                  style={{ minWidth: '112px' }}
                />
              </div>

              <button
                type="button"
                className="physical-btn"
                onClick={() => addAudioTrack()}
                title="Añadir nueva pista de audio"
              >
                <Plus size={13} />
              </button>
            </>
          )}
        </>
      }
      center={
        <>
          {/* Herramientas */}
          {isSongMode ? (
            <div
              className="physical-segment-tray"
              title="Herramientas 1:1 (V/E = Cursor · P = Pintar · C = Navaja)"
            >
              <button
                type="button"
                className={`physical-segment-btn ${playlistTool === 'select' ? 'active' : ''}`}
                onClick={() => setPlaylistTool('select')}
                title="Cursor / Seleccionar / Lazo (V o E)"
              >
                <MousePointer2 size={12} />
              </button>
              <button
                type="button"
                className={`physical-segment-btn ${playlistTool === 'paint' ? 'active' : ''}`}
                onClick={() => setPlaylistTool('paint')}
                title="Pintar acordes o patrones de batería (P)"
              >
                <Paintbrush size={12} />
              </button>
              <button
                type="button"
                className={`physical-segment-btn ${playlistTool === 'slice' ? 'active' : ''}`}
                onClick={() => setPlaylistTool('slice')}
                title="Navaja: clic sobre cualquier bloque o clip para dividir (C)"
              >
                <Slice size={12} />
              </button>
            </div>
          ) : (
            <div className="physical-segment-tray" title="Herramienta de edición (V = Selección, C = Cuchilla)">
              <button
                type="button"
                className={`physical-segment-btn ${audioToolMode === 'select' ? 'active' : ''}`}
                onClick={() => setAudioToolMode('select')}
                title="Herramienta Selección / Mover / Fades (Tecla V)"
              >
                <MousePointer2 size={12} />
              </button>
              <button
                type="button"
                className={`physical-segment-btn ${audioToolMode === 'razor' ? 'active' : ''}`}
                onClick={() => setAudioToolMode('razor')}
                title="Herramienta Cuchilla: clic sobre cualquier clip para cortar (Tecla C)"
              >
                <Slice size={12} />
              </button>
            </div>
          )}

          {/* Grabación Analógica (compacta en SONG para reducir densidad) */}
          <button
            type="button"
            className={`physical-btn ${isRecordingAudio ? 'active' : ''}`}
            onClick={handleToggleRecord}
            title={isRecordingAudio ? 'Detener grabación (R)' : 'Grabar audio en pista armada (R)'}
            style={{
              borderColor: isRecordingAudio ? 'rgba(239, 68, 68, 0.7)' : undefined,
              color: isRecordingAudio ? '#fca5a5' : undefined
            }}
          >
            <Mic size={13} style={{ color: isRecordingAudio ? '#ef4444' : 'inherit' }} />
            {(!isSongMode || isRecordingAudio) && (
              <span>{isRecordingAudio ? 'DETENER' : 'GRABAR'}</span>
            )}
            {isRecordingAudio && <span className="physical-led-dot lit-red" />}
          </button>

          {/* Importar Audio */}
          <button
            type="button"
            className="physical-btn"
            onClick={() => fileInputRef.current?.click()}
            title="Importar archivos de audio (WAV, MP3, FLAC, OGG) con detección automática de BPM"
          >
            <Upload size={13} />
            {!isSongMode && <span>CARGAR</span>}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a"
            multiple
            style={{ display: 'none' }}
            onChange={handleFileChange}
          />

          {/* Dividir en el cabezal */}
          <button
            type="button"
            className="physical-btn"
            onClick={handleSplitAtPlayhead}
            disabled={!canSplit}
            title={
              canSplit
                ? 'Dividir selección en la posición del cabezal (Tecla S)'
                : 'Selecciona un bloque/clip para dividir en el cabezal (Tecla S)'
            }
          >
            <Scissors size={13} />
            {!isSongMode && <span>SPLIT</span>}
          </button>

          {/* Bandeja de Snap magnético */}
          <div className="physical-segment-tray" title="Ajuste magnético a la cuadrícula (Snap)">
            <button
              type="button"
              className={`physical-segment-btn ${audioSnapGrid !== 'off' ? 'active' : ''}`}
              onClick={() => setAudioSnapGrid(audioSnapGrid === 'off' ? 'beat' : 'off')}
              title={audioSnapGrid === 'off' ? 'Activar Snap' : 'Desactivar Snap'}
            >
              <Magnet size={12} />
            </button>
            <button
              type="button"
              className={`physical-segment-btn ${audioSnapGrid === 'bar' ? 'active' : ''}`}
              onClick={() => setAudioSnapGrid('bar')}
              title="Ajuste a compás completo"
            >
              C
            </button>
            <button
              type="button"
              className={`physical-segment-btn ${audioSnapGrid === 'beat' ? 'active' : ''}`}
              onClick={() => setAudioSnapGrid('beat')}
              title="Ajuste a 1 beat"
            >
              1
            </button>
            <button
              type="button"
              className={`physical-segment-btn ${audioSnapGrid === '1/2' ? 'active' : ''}`}
              onClick={() => setAudioSnapGrid('1/2')}
              title="Ajuste a 1/2 beat"
            >
              1/2
            </button>
            <button
              type="button"
              className={`physical-segment-btn ${audioSnapGrid === '1/4' ? 'active' : ''}`}
              onClick={() => setAudioSnapGrid('1/4')}
              title="Ajuste a 1/4 beat"
            >
              1/4
            </button>
            <button
              type="button"
              className={`physical-segment-btn ${audioSnapGrid === '1/8' ? 'active' : ''}`}
              onClick={() => setAudioSnapGrid('1/8')}
              title="Ajuste a 1/8 beat"
            >
              1/8
            </button>
          </div>
        </>
      }
      right={
        <>
          <LiveTracksClock />

          {/* Utilidades de vista: Smart Auto-Follow, Modo Compacto unificado y Zoom-to-Fit */}
          <div className="physical-segment-tray">
            <button
              type="button"
              className={`physical-segment-btn ${audioAutoFollow ? 'active' : ''} ${
                audioAutoFollow && isFollowYielded ? 'follow-yielded' : ''
              }`}
              onClick={handleFollowBtnClick}
              title={followTitle}
            >
              <Navigation size={12} />
            </button>
            <button
              type="button"
              className={`physical-segment-btn ${audioTrackCompact ? 'active' : ''}`}
              onClick={() => setAudioTrackCompact(!audioTrackCompact)}
              title={audioTrackCompact ? 'Cambiar a carriles amplios' : 'Cambiar a carriles compactos'}
            >
              <Rows3 size={12} />
            </button>
            {onZoomToFit && (
              <button
                type="button"
                className="physical-segment-btn"
                onClick={onZoomToFit}
                title="Encuadrar todo en pantalla (Ctrl+0)"
              >
                <Maximize2 size={12} />
              </button>
            )}
          </div>

          {/* Calibración de Latencia (compacta en SONG) */}
          <button
            type="button"
            className="physical-btn"
            onClick={() => setIsLatencyModalOpen(true)}
            title={`Calibración de latencia de audio (${audioLatencyCalibrationMs}ms)`}
          >
            <Sliders size={13} />
            {!isSongMode && <span>{audioLatencyCalibrationMs}ms</span>}
          </button>

          {/* Zoom Físico Analógico */}
          <PhysicalZoomControl
            zoomLevel={audioTimelineViewport.zoomLevel / 60}
            onZoomChange={(newZoom) =>
              setAudioTimelineViewport({ zoomLevel: Math.max(20, Math.min(180, Math.round(newZoom * 60))) })
            }
            minZoom={0.35}
            maxZoom={3.0}
            step={0.15}
          />
        </>
      }
    />
  );
};
