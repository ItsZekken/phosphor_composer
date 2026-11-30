/**
 * AudioTracksToolbar.tsx
 * Barra superior de herramientas y controles para la estación de trabajo de pistas de audio (Tracks).
 * Sigue la suite unificada de hardware analógico de Phosphor (UnifiedToolbar, botones físicos, bandejas táctiles)
 * con herramientas Cursor/Cuchilla, Snap musical, Auto-Follow, Modo Compacto y Zoom-to-Fit.
 */

import React, { useRef } from 'react';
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
import { UnifiedToolbar } from '../shared/UnifiedToolbar';
import { PhysicalZoomControl } from '../shared/PhysicalZoomControl';
import { CustomSelect } from '../ui/CustomSelect';
import { importAudioFilesToTracks, isSupportedAudioFile } from '../../core/session/projectFileImport';
import { getEffectiveClipDurationBeats } from '../../core/audio/audioClipDsp';
import { createTempoMap } from '../../core/music';

interface AudioTracksToolbarProps {
  onZoomToFit?: () => void;
}

function formatMiniClock(secondsTotal: number): string {
  const safe = Math.max(0, Math.floor(secondsTotal));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const AudioTracksToolbar: React.FC<AudioTracksToolbarProps> = ({ onZoomToFit }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const audioTracks = useSongStore((state) => state.audioTracks);
  const audioClips = useSongStore((state) => state.audioClips);
  const bpm = useSongStore((state) => state.bpm || 120);
  const tempoMarkers = useSongStore((state) => state.tempoMarkers || []);
  const timeSignature = useSongStore((state) => state.timeSignature || '4/4');
  const selectedTrackId = useSongStore((state) => state.selectedTrackId);
  const selectedClipIds = useSongStore((state) => state.selectedClipIds);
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

  const activeTrack = audioTracks.find((t) => t.id === selectedTrackId) || audioTracks[0];
  const isMuted = activeTrack?.muted ?? false;
  const isSolo = activeTrack?.solo ?? false;

  const handleToggleMute = () => {
    if (activeTrack) {
      updateAudioTrack(activeTrack.id, { muted: !activeTrack.muted });
    }
  };

  const handleToggleSolo = () => {
    if (activeTrack) {
      updateAudioTrack(activeTrack.id, { solo: !activeTrack.solo });
    }
  };

  const handleToggleRecord = async () => {
    if (isRecordingAudio) {
      await stopAudioRecording();
    } else {
      await startAudioRecording();
    }
  };

  // Importación unificada multi-archivo con auto-detección de BPM y toast Phosphor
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

  // Herramienta Split en el cabezal
  const clipUnderPlayhead = activeTrack
    ? audioClips.find(
        (c) =>
          c.trackId === activeTrack.id &&
          currentBeat >= c.startBeat &&
          currentBeat <= c.startBeat + getEffectiveClipDurationBeats(c, bpm)
      )
    : undefined;

  const canSplit = selectedClipIds.length > 0 || Boolean(clipUnderPlayhead);

  const handleSplitAtPlayhead = () => {
    if (selectedClipIds.length > 0) {
      selectedClipIds.forEach((id) => splitAudioClip(id, currentBeat));
    } else if (clipUnderPlayhead) {
      splitAudioClip(clipUnderPlayhead.id, currentBeat);
    }
  };

  const beatsPerMeasure = timeSignature === '3/4' ? 3 : timeSignature === '6/8' ? 6 : 4;
  const measureNum = Math.floor(currentBeat / beatsPerMeasure) + 1;
  const beatInMeasure = Math.floor(currentBeat % beatsPerMeasure) + 1;
  const currentClockSec = createTempoMap(bpm, tempoMarkers).beatToSeconds(currentBeat);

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

  return (
    <UnifiedToolbar
      className="audio-tracks-unified-toolbar"
      left={
        <>
          {/* Switch PAT | SONG: PAT = solo Audio (clásico), SONG = puente 1:1 Armonía + Melodías + Batería + Audio */}
          <div
            className="physical-segment-tray tracks-mode-switch"
            role="group"
            aria-label="Modo de vista Tracks"
            title="PAT: Solo pistas de Audio · SONG: Arreglo completo 1:1 (Armonía, Piano Roll, Batería y Audio)"
          >
            <button
              type="button"
              className={`physical-segment-btn tracks-mode-btn ${tracksViewMode === 'pat' ? 'active' : ''}`}
              onClick={() => setTracksViewMode('pat')}
              aria-pressed={tracksViewMode === 'pat'}
            >
              PAT
            </button>
            <button
              type="button"
              className={`physical-segment-btn tracks-mode-btn mode-song ${tracksViewMode === 'song' ? 'active' : ''}`}
              onClick={() => setTracksViewMode('song')}
              aria-pressed={tracksViewMode === 'song'}
            >
              SONG
            </button>
          </div>

          {tracksViewMode === 'song' && (
            <button
              type="button"
              className={`physical-btn ${isPickerOpen ? 'active' : ''}`}
              onClick={() => setIsPickerOpen(!isPickerOpen)}
              title={isPickerOpen ? 'Ocultar panel de bloques y patrones' : 'Mostrar panel de bloques y patrones (1:1)'}
              aria-pressed={isPickerOpen}
            >
              <PanelLeft size={13} />
            </button>
          )}

          <div style={{ display: 'inline-flex', gap: '4px', alignItems: 'center' }}>
            <button
              type="button"
              className={`control-btn mute-toggle ${isMuted ? 'active' : ''}`}
              onClick={handleToggleMute}
              disabled={!activeTrack}
              title={isMuted ? 'Desmutear pista activa' : 'Silenciar pista activa (Mute)'}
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
              className={`control-btn solo-toggle ${isSolo ? 'active' : ''}`}
              onClick={handleToggleSolo}
              disabled={!activeTrack}
              title={isSolo ? 'Desactivar Solo de pista activa' : 'Aislar pista activa (Solo)'}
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
              value={activeTrack?.id || ''}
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
      }
      center={
        <>
          {/* Selector de Herramienta: en PAT (Cursor / Cuchilla), en SONG (Cursor / Pintar / Navaja) */}
          {tracksViewMode === 'song' ? (
            <div
              className="physical-segment-tray"
              title="Herramientas de edición 1:1 (E/V = Cursor · P = Pintar · C = Navaja)"
            >
              <button
                type="button"
                className={`physical-segment-btn ${playlistTool === 'select' ? 'active' : ''}`}
                onClick={() => setPlaylistTool('select')}
                title="Herramienta Cursor / Seleccionar / Mover / Lazo (Tecla E o V)"
              >
                <MousePointer2 size={12} />
              </button>
              <button
                type="button"
                className={`physical-segment-btn ${playlistTool === 'paint' ? 'active' : ''}`}
                onClick={() => setPlaylistTool('paint')}
                title="Herramienta Pintar bloques de Armonía o Batería (Tecla P)"
              >
                <Paintbrush size={12} />
              </button>
              <button
                type="button"
                className={`physical-segment-btn ${playlistTool === 'slice' ? 'active' : ''}`}
                onClick={() => setPlaylistTool('slice')}
                title="Herramienta Navaja: clic sobre cualquier bloque o clip para dividir (Tecla C)"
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

          {/* Grabación Analógica */}
          <button
            type="button"
            className={`physical-btn ${isRecordingAudio ? 'active' : ''}`}
            onClick={handleToggleRecord}
            title={isRecordingAudio ? 'Detener grabación (Tecla R)' : 'Grabar en pista armada (Tecla R)'}
            style={{
              borderColor: isRecordingAudio ? 'rgba(239, 68, 68, 0.7)' : undefined,
              color: isRecordingAudio ? '#fca5a5' : undefined
            }}
          >
            <Mic size={13} style={{ color: isRecordingAudio ? '#ef4444' : 'inherit' }} />
            <span>{isRecordingAudio ? 'DETENER' : 'GRABAR'}</span>
            {isRecordingAudio && <span className="physical-led-dot lit-red" />}
          </button>

          {/* Importar Audio (multi-archivo + auto-BPM) */}
          <button
            type="button"
            className="physical-btn"
            onClick={() => fileInputRef.current?.click()}
            title="Importar archivos de audio (WAV, MP3, FLAC, OGG) con detección automática de BPM"
          >
            <Upload size={13} />
            <span>CARGAR</span>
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
                ? 'Dividir clip en la posición del cabezal (Tecla S)'
                : 'Selecciona un clip o sitúa el cabezal sobre una pista con audio (Tecla S)'
            }
          >
            <Scissors size={13} />
            <span>SPLIT</span>
          </button>

          {/* Bandeja de Snap magnético ampliada */}
          <div className="physical-segment-tray" title="Ajuste magnético a la cuadrícula (Snap)">
            <button
              type="button"
              className={`physical-segment-btn ${audioSnapGrid !== 'off' ? 'active' : ''}`}
              onClick={() => setAudioSnapGrid(audioSnapGrid === 'off' ? 'beat' : 'off')}
              title={audioSnapGrid === 'off' ? 'Activar ajuste magnético (Snap)' : 'Desactivar ajuste magnético (Snap)'}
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
              title="Ajuste a 1 beat (negra)"
            >
              1
            </button>
            <button
              type="button"
              className={`physical-segment-btn ${audioSnapGrid === '1/2' ? 'active' : ''}`}
              onClick={() => setAudioSnapGrid('1/2')}
              title="Ajuste a 1/2 beat (corchea)"
            >
              1/2
            </button>
            <button
              type="button"
              className={`physical-segment-btn ${audioSnapGrid === '1/4' ? 'active' : ''}`}
              onClick={() => setAudioSnapGrid('1/4')}
              title="Ajuste a 1/4 beat (semicorchea)"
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
          {/* Display LCD de Compás y Reloj */}
          <div className="audio-display-badge" title="Posición actual del cabezal (Compás.Beat · Tiempo)">
            <span>{measureNum}.{beatInMeasure}</span>
            <span className="audio-display-sep">·</span>
            <span className="audio-display-clock">{formatMiniClock(currentClockSec)}</span>
          </div>

          {/* Utilidades de vista: Auto-Follow, Altura Compacta y Encuadrar Todo */}
          <div className="physical-segment-tray">
            <button
              type="button"
              className={`physical-segment-btn ${audioAutoFollow ? 'active' : ''}`}
              onClick={() => setAudioAutoFollow(!audioAutoFollow)}
              title={audioAutoFollow ? 'Seguimiento automático del cabezal activo' : 'Activar seguimiento automático del cabezal'}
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
                title="Encuadrar todos los clips en pantalla (Ctrl+0)"
              >
                <Maximize2 size={12} />
              </button>
            )}
          </div>

          {/* Calibración de Latencia */}
          <button
            type="button"
            className="physical-btn"
            onClick={() => setIsLatencyModalOpen(true)}
            title="Calibración de latencia de interfaz de audio"
          >
            <Sliders size={13} />
            <span>{audioLatencyCalibrationMs}ms</span>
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
