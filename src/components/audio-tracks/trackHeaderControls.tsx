/**
 * trackHeaderControls.tsx
 * Controles analógicos de cabecera para pistas 1:1:
 * - TrackHeaderMixerKnobs: pareja fija de knobs VOL y PAN conectados 1:1 al mixerSlice
 *   (cero cambios de tamaño en hover, doble clic para reset, Shift para ajuste fino).
 * - TrackInstrumentBadgeBtn: botón compacto de instrumento con ícono Phosphor, estado de carga
 *   del pack y apertura directa del Instrument Studio Modal (clic = editor, clic derecho = cuadrícula).
 * - TrackLiveVuStrip: vúmetro LED de 3px a 60 FPS vía ref (cero re-renders de React).
 */

import React, { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import { useSongStore } from '../../store/songStore';
import { toneEngine } from '../../audio/toneEngine';
import { faderToDb } from '../../core/audio/engine/MixerGraph';
import { Knob } from '../ui/Knob';
import { InstrumentMiniIcon } from '../ui/instruments/InstrumentArtwork';
import { getInstrumentDefinition } from '../../core/audio/instruments/instrumentRegistry';
import { useInstrumentPackState } from '../../core/audio/instruments/instrumentAssetLoader';
import type { InstrumentId } from '../../utils/typeDefinitions';

function formatChannelDbShort(volume: number): string {
  if (volume <= 0) return '-∞ dB';
  const db = faderToDb(volume);
  if (Math.abs(db) < 0.3) return '0 dB';
  return `${db > 0 ? '+' : ''}${Math.round(db)} dB`;
}

function formatPanShort(pan: number): string {
  if (Math.abs(pan) < 0.03) return 'Centro';
  return pan < 0 ? `L${Math.round(-pan * 100)}%` : `R${Math.round(pan * 100)}%`;
}

interface TrackHeaderMixerKnobsProps {
  volume: number; // 0..100 (80 = 0 dB)
  pan: number;    // -1..+1
  accent: string;
  compact?: boolean;
  onVolumeChange: (nextVolume: number) => void;
  onPanChange: (nextPan: number) => void;
}

/**
 * Pareja estable de knobs VOL + PAN conectados 1:1 con el Mixer (cero desplazamientos en hover).
 */
export const TrackHeaderMixerKnobs: React.FC<TrackHeaderMixerKnobsProps> = React.memo(({
  volume,
  pan,
  accent,
  compact = false,
  onVolumeChange,
  onPanChange
}) => {
  const safeVol = Math.max(0, Math.min(100, Number.isFinite(volume) ? volume : 80));
  const safePan = Math.max(-1, Math.min(1, Number.isFinite(pan) ? pan : 0));
  const knobSize = compact ? 16 : 20;

  return (
    <div className={`tracks-header-knobs ${compact ? 'compact' : ''}`} onClick={(e) => e.stopPropagation()}>
      <div
        className="tracks-header-knob-slot"
        title={`Volumen: ${formatChannelDbShort(safeVol)} (Doble clic = 0 dB · Shift = fino)`}
      >
        <Knob
          value={safeVol}
          min={0}
          max={100}
          size={knobSize}
          accentColor={accent}
          onChange={(v) => onVolumeChange(Math.round(v))}
          onDoubleClick={() => onVolumeChange(80)}
        />
        {!compact && <span className="tracks-header-knob-tag">V</span>}
      </div>

      <div
        className="tracks-header-knob-slot"
        title={`Paneo: ${formatPanShort(safePan)} (Doble clic = Centro · Shift = fino)`}
      >
        <Knob
          value={safePan}
          min={-1}
          max={1}
          size={knobSize}
          bipolar
          accentColor="#ffd875"
          onChange={(p) => {
            const snapped = Math.abs(p) < 0.04 ? 0 : Math.round(p * 100) / 100;
            onPanChange(snapped);
          }}
          onDoubleClick={() => onPanChange(0)}
        />
        {!compact && <span className="tracks-header-knob-tag">P</span>}
      </div>
    </div>
  );
});

interface TrackInstrumentBadgeBtnProps {
  instrumentId: InstrumentId;
  label?: string;
  compact?: boolean;
  onOpenEditor: () => void;
  onOpenBrowser: () => void;
}

/**
 * Botón compacto de Instrumento en la cabecera de pista.
 * Clic izquierdo: abre el editor VST del instrumento activo.
 * Clic derecho: salta directo a la cuadrícula visual para cambiar de instrumento.
 */
export const TrackInstrumentBadgeBtn: React.FC<TrackInstrumentBadgeBtnProps> = React.memo(({
  instrumentId,
  label,
  compact = false,
  onOpenEditor,
  onOpenBrowser
}) => {
  const def = getInstrumentDefinition(instrumentId);
  const packState = useInstrumentPackState(def.packId);
  const isLoading = packState.status === 'loading';
  const badgeText = label || def.shortName;

  return (
    <button
      type="button"
      className={`track-instrument-pill-btn ${isLoading ? 'is-loading' : ''} ${compact ? 'compact' : ''}`}
      style={{ '--inst-accent': def.accentColor } as React.CSSProperties}
      onClick={(e) => {
        e.stopPropagation();
        onOpenEditor();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onOpenBrowser();
      }}
      title={`${badgeText} · ${def.name} · Clic: abrir editor · Clic derecho: cambiar instrumento`}
    >
      {isLoading ? (
        <Loader2 size={11} className="track-inst-spin" />
      ) : (
        <InstrumentMiniIcon instrumentId={instrumentId} size={compact ? 10 : 12} color={def.accentColor} />
      )}
      <span className="track-instrument-pill-label">{badgeText}</span>
    </button>
  );
});

interface TrackLiveVuStripProps {
  channelId: string;
  accent: string;
  silenced?: boolean;
}

/**
 * Tira LED vertical de 3px en el borde derecho de la cabecera.
 * Lee `toneEngine.getChannelMeterLevel(channelId)` en rAF y muta directamente el DOM (0 re-renders).
 */
export const TrackLiveVuStrip: React.FC<TrackLiveVuStripProps> = React.memo(({
  channelId,
  accent,
  silenced = false
}) => {
  const isPlaying = useSongStore((s) => s.isPlaying);
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const barEl = barRef.current;
    if (!barEl) return;

    if (!isPlaying || silenced) {
      barEl.style.transform = 'scaleY(0)';
      return;
    }

    let rafId = 0;
    let smoothed = 0;

    const tick = () => {
      const db = toneEngine.getChannelMeterLevel(channelId);
      if (Number.isFinite(db) && db > -56) {
        const norm = Math.max(0, Math.min(1, (db + 56) / 56));
        smoothed = norm > smoothed ? smoothed * 0.45 + norm * 0.55 : smoothed * 0.82 + norm * 0.18;
      } else {
        smoothed *= 0.78;
        if (smoothed < 0.01) smoothed = 0;
      }

      barEl.style.transform = `scaleY(${smoothed.toFixed(3)})`;
      if (smoothed > 0.92) {
        barEl.style.backgroundColor = '#ef4444';
      } else if (smoothed > 0.76) {
        barEl.style.backgroundColor = '#ffd875';
      } else {
        barEl.style.backgroundColor = accent;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      barEl.style.transform = 'scaleY(0)';
    };
  }, [isPlaying, silenced, channelId, accent]);

  return (
    <div className="track-live-vu-strip" aria-hidden="true">
      <div
        ref={barRef}
        className="track-live-vu-fill"
        style={{ backgroundColor: accent }}
      />
    </div>
  );
});
