/**
 * AudioTrackLane.tsx
 * Componentes modulares para la estación multitrack de pistas de audio:
 * - AudioTrackHeader: Panel de control de hardware de pista (izquierdo, fijo),
 *   con selector rápido de color, duplicado de pista, conteo de clips,
 *   knobs analógicos de VOL (dB) y PAN (L/C/R), Arm, Mute/Solo y LED de nivel en vivo.
 * - AudioTrackLane: Carril de clips con cuadrícula dinámica bloqueada al zoom y compás.
 */

import React, { useState, useEffect } from 'react';
import { Copy, Trash2 } from 'lucide-react';
import type { AudioTrack, AudioClip } from '../../utils/typeDefinitions';
import { useSongStore } from '../../store/songStore';
import { AudioClipComponent } from './AudioClipComponent';
import { AUDIO_CLIP_DRAG_MIME } from './PatternPickerSidebar';
import { Knob } from '../ui/Knob';
import { toneEngine } from '../../audio/toneEngine';
import { generateId } from '../../utils/idGenerator';
import {
  faderPosToDb,
  dbToFaderPos,
  normalizeTrackDb,
  formatDb
} from '../../core/audio/engine/audioTrackMath';
import { startTrackMSSwipe, useAnyGlobalSolo } from './trackHeaderSwipe';

interface AudioTrackHeaderProps {
  track: AudioTrack;
  clipCount: number;
  compact?: boolean;
  liveRms?: number;
}

export const AudioTrackHeader: React.FC<AudioTrackHeaderProps> = ({
  track,
  clipCount,
  compact = false,
  liveRms = 0
}) => {
  const selectedTrackId = useSongStore((state) => state.selectedTrackId);
  const setSelectedTrackId = useSongStore((state) => state.setSelectedTrackId);
  const updateAudioTrack = useSongStore((state) => state.updateAudioTrack);
  const removeAudioTrack = useSongStore((state) => state.removeAudioTrack);
  const duplicateAudioTrack = useSongStore((state) => state.duplicateAudioTrack);
  const cycleAudioTrackColor = useSongStore((state) => state.cycleAudioTrackColor);
  const setArmedTrackId = useSongStore((state) => state.setArmedTrackId);
  const isPlaying = useSongStore((state) => state.isPlaying);

  const anyGlobalSolo = useAnyGlobalSolo();
  const [trackName, setTrackName] = useState(track.name);
  const [playbackRms, setPlaybackRms] = useState(0);
  const isSelected = selectedTrackId === track.id;
  const isSoloDimmed = anyGlobalSolo && !track.solo;
  const msTarget = { kind: 'audio' as const, trackId: track.id };

  useEffect(() => {
    setTrackName(track.name);
  }, [track.name]);

  const trackDb = normalizeTrackDb(track.volume);
  const faderPos = dbToFaderPos(trackDb);

  // Vúmetro en tiempo real durante la reproducción
  useEffect(() => {
    if (!isPlaying) {
      setPlaybackRms(0);
      return;
    }

    let animId: number;
    const updateMeter = () => {
      const db = toneEngine.getChannelMeterLevel(track.id);
      if (isFinite(db) && db > -60) {
        const linear = Math.pow(10, db / 20);
        setPlaybackRms((prev) => prev * 0.65 + linear * 0.35);
      } else {
        setPlaybackRms((prev) => Math.max(0, prev * 0.82));
      }
      animId = requestAnimationFrame(updateMeter);
    };

    animId = requestAnimationFrame(updateMeter);
    return () => cancelAnimationFrame(animId);
  }, [isPlaying, track.id]);

  const handleNameBlur = () => {
    if (trackName.trim()) {
      updateAudioTrack(track.id, { name: trackName.trim() });
    } else {
      setTrackName(track.name);
    }
  };

  const handleNameKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleNameBlur();
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      setTrackName(track.name);
      e.currentTarget.blur();
    }
  };

  const handleVolumeChange = (pos: number) => {
    const newDb = faderPosToDb(pos);
    updateAudioTrack(track.id, { volume: newDb });
  };

  const handleVolumeReset = () => {
    updateAudioTrack(track.id, { volume: 0 });
  };

  const handlePanChange = (panVal: number) => {
    const snapped = Math.abs(panVal) < 0.05 ? 0 : Math.round(panVal * 100) / 100;
    updateAudioTrack(track.id, { pan: snapped });
  };

  const handlePanReset = () => {
    updateAudioTrack(track.id, { pan: 0 });
  };

  const panTooltip =
    track.pan === 0
      ? 'Paneo: Centro'
      : track.pan < 0
      ? `Paneo: L${Math.round(track.pan * -100)}%`
      : `Paneo: R${Math.round(track.pan * 100)}%`;

  const volTooltip = `Volumen: ${formatDb(trackDb)} dB (0 dB al 75% · doble clic para reiniciar)`;
  const effectiveRms = track.isArmed ? liveRms : playbackRms;
  const vuHeightPercent = Math.min(100, Math.round(effectiveRms * 280));

  return (
    <div
      className={`audio-track-header ${isSelected ? 'selected' : ''} ${track.muted ? 'is-muted' : ''} ${track.solo ? 'is-soloed' : ''} ${isSoloDimmed ? 'is-solo-dimmed' : ''} ${compact ? 'compact' : ''}`}
      data-ms-kind="audio"
      data-ms-id={track.id}
      data-row-key={`audio:${track.id}`}
      onClick={() => setSelectedTrackId(track.id)}
      style={{ '--channel-color': track.color } as React.CSSProperties}
    >
      {/* Tira indicadora de color de canal en el borde izquierdo */}
      <div className="audio-track-color-strip" style={{ backgroundColor: track.color }} />

      {/* Identificador: Swatch de color clicable, Nombre editable, conteo y acciones rápidas */}
      <div className="audio-track-title-col" onClick={(e) => e.stopPropagation()}>
        <div className="audio-track-title-strip">
          <button
            type="button"
            className="audio-track-badge-btn"
            style={{ backgroundColor: track.color }}
            onClick={() => cycleAudioTrackColor(track.id)}
            title="Cambiar color de la pista"
            aria-label="Cambiar color de la pista"
          />
          <input
            className="audio-track-name-input"
            value={trackName}
            onChange={(e) => setTrackName(e.target.value)}
            onBlur={handleNameBlur}
            onKeyDown={handleNameKeyDown}
            title="Haz clic para renombrar la pista"
          />
          <div className="audio-track-mini-actions">
            <button
              type="button"
              className="audio-track-action-btn"
              onClick={() => duplicateAudioTrack(track.id)}
              title="Duplicar pista con sus clips"
            >
              <Copy size={11} />
            </button>
            <button
              type="button"
              className="audio-track-delete-btn"
              onClick={() => removeAudioTrack(track.id)}
              title="Eliminar pista"
            >
              <Trash2 size={11} />
            </button>
          </div>
        </div>
        {!compact && (
          <div className="audio-track-submeta">
            <span>{clipCount === 0 ? 'Vacía' : `${clipCount} ${clipCount === 1 ? 'clip' : 'clips'}`}</span>
            {track.isArmed && <span className="audio-track-rec-tag">ARMADA</span>}
          </div>
        )}
      </div>

      {/* Controles analógicos estilo hardware: Arm, VOL, PAN, M/S */}
      <div
        className="audio-track-hardware-controls"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className={`audio-arm-hardware-btn ${track.isArmed ? 'armed' : ''}`}
          onClick={() => setArmedTrackId(track.isArmed ? null : track.id)}
          title={track.isArmed ? 'Pista armada para grabación (Desarmar)' : 'Armar pista para grabar'}
        >
          <span className="arm-dot">●</span>
        </button>

        <div className="audio-hardware-knob-wrapper" title={volTooltip}>
          <Knob
            value={faderPos}
            min={0}
            max={1}
            size={compact ? 20 : 24}
            label="VOL"
            onChange={handleVolumeChange}
            onDoubleClick={handleVolumeReset}
          />
          <span className="audio-knob-readout">{formatDb(trackDb)}</span>
        </div>

        <div className="audio-hardware-knob-wrapper" title={panTooltip}>
          <Knob
            value={track.pan}
            min={-1}
            max={1}
            size={compact ? 20 : 24}
            label="PAN"
            onChange={handlePanChange}
            onDoubleClick={handlePanReset}
          />
          <span className="audio-knob-readout">
            {track.pan === 0 ? 'C' : track.pan < 0 ? `L${Math.round(track.pan * -100)}` : `R${Math.round(track.pan * 100)}`}
          </span>
        </div>

        <div className="drum-mute-solo">
          <button
            type="button"
            className={`ms-btn ${track.muted ? 'active-mute' : ''}`}
            onPointerDown={(e) => startTrackMSSwipe(e, msTarget, 'mute', Boolean(track.muted))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                updateAudioTrack(track.id, { muted: !track.muted });
              }
            }}
            title={
              track.muted
                ? 'Desmutear pista · Arrastra verticalmente sobre pistas · Alt+Clic: Desmutear todo'
                : 'Silenciar pista · Sostén y arrastra en vertical para mutear varias pistas · Alt+Clic: Mutear resto'
            }
          >
            M
          </button>
          <button
            type="button"
            className={`ms-btn ${track.solo ? 'active-solo' : ''}`}
            onPointerDown={(e) => startTrackMSSwipe(e, msTarget, 'solo', Boolean(track.solo))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                updateAudioTrack(track.id, { solo: !track.solo });
              }
            }}
            title={
              track.solo
                ? 'Desactivar Solo · Arrastra verticalmente sobre pistas · Alt+Clic: Solo exclusivo'
                : 'Aislar pista · Sostén y arrastra en vertical para solear varias pistas · Alt+Clic: Solo exclusivo'
            }
          >
            S
          </button>
        </div>
      </div>

      {/* Tira LED de actividad / nivel en el borde derecho */}
      <div className="audio-track-activity-strip" title="Nivel de actividad de la pista">
        <div
          className="audio-track-activity-led"
          style={{
            height: `${vuHeightPercent}%`,
            backgroundColor: vuHeightPercent > 85 ? '#ff3b30' : track.color
          }}
        />
      </div>
    </div>
  );
};

interface AudioTrackLaneProps {
  track: AudioTrack;
  clips: AudioClip[];
  zoomLevel: number;
  beatsPerMeasure: number;
  totalWidth: number;
  compact?: boolean;
  onEmptyLaneClick?: (trackId: string, beat: number) => void;
}

export const AudioTrackLane: React.FC<AudioTrackLaneProps> = ({
  track,
  clips,
  zoomLevel,
  beatsPerMeasure,
  totalWidth,
  compact = false,
  onEmptyLaneClick
}) => {
  const selectedTrackId = useSongStore((state) => state.selectedTrackId);
  const selectedClipIds = useSongStore((state) => state.selectedClipIds);
  const selectClip = useSongStore((state) => state.selectClip);
  const addAudioClip = useSongStore((state) => state.addAudioClip);
  const setSelectedTrackId = useSongStore((state) => state.setSelectedTrackId);
  const snapGrid = useSongStore((state) => state.audioSnapGrid);

  const anyGlobalSolo = useAnyGlobalSolo();
  const isSelectedTrack = selectedTrackId === track.id;
  const isSoloDimmed = anyGlobalSolo && !track.solo;

  const snapRawBeat = (rawBeat: number, bypassSnap: boolean): number => {
    if (bypassSnap || snapGrid === 'off') return Math.max(0, rawBeat);
    let step = 1;
    if (snapGrid === 'bar') step = beatsPerMeasure;
    else if (snapGrid === 'beat') step = 1;
    else if (snapGrid === '1/2') step = 0.5;
    else if (snapGrid === '1/4') step = 0.25;
    else if (snapGrid === '1/8') step = 0.125;
    else if (snapGrid === '1/16') step = 0.0625;
    return Math.max(0, Math.round(rawBeat / step) * step);
  };

  const handleLaneClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    setSelectedTrackId(track.id);

    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const targetBeat = snapRawBeat(clickX / zoomLevel, e.altKey);
    if (onEmptyLaneClick) {
      onEmptyLaneClick(track.id, targetBeat);
    } else {
      toneEngine.seekToBeat(targetBeat);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes(AUDIO_CLIP_DRAG_MIME)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const raw = e.dataTransfer.getData(AUDIO_CLIP_DRAG_MIME);
    if (!raw) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      const src = JSON.parse(raw) as { bufferId: string; name: string; durationSeconds: number };
      const rect = e.currentTarget.getBoundingClientRect();
      const targetBeat = snapRawBeat((e.clientX - rect.left) / zoomLevel, e.altKey);
      const newClip: AudioClip = {
        id: `clip_${generateId()}`,
        trackId: track.id,
        bufferId: src.bufferId,
        name: src.name,
        startBeat: targetBeat,
        sourceOffsetSeconds: 0,
        durationSeconds: src.durationSeconds,
        gain: 1.0,
        fadeInSeconds: 0.005,
        fadeOutSeconds: 0.005,
        isMuted: false
      };
      addAudioClip(newClip);
      setSelectedTrackId(track.id);
      selectClip(newClip.id);
    } catch (err) {
      console.warn('[AudioTrackLane] Error al soltar fuente de audio:', err);
    }
  };

  return (
    <div
      className={`audio-track-lane ${isSelectedTrack ? 'selected-lane' : ''} ${track.muted ? 'lane-muted' : ''} ${track.solo ? 'lane-soloed' : ''} ${isSoloDimmed ? 'lane-solo-dimmed' : ''} ${compact ? 'compact' : ''}`}
      data-track-id={track.id}
      data-row-key={`audio:${track.id}`}
      style={
        {
          width: totalWidth,
          minWidth: totalWidth,
          '--beat-px': `${zoomLevel}px`,
          '--bar-px': `${zoomLevel * beatsPerMeasure}px`
        } as React.CSSProperties
      }
      onClick={handleLaneClick}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {clips.map((clip) => (
        <AudioClipComponent
          key={clip.id}
          clip={clip}
          track={track}
          zoomLevel={zoomLevel}
          isSelected={selectedClipIds.includes(clip.id)}
          onSelect={(e) => selectClip(clip.id, e.shiftKey || e.ctrlKey || e.metaKey)}
        />
      ))}
    </div>
  );
};
