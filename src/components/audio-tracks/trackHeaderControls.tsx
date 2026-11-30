/**
 * trackHeaderControls.tsx
 * Micro-controles visuales de cabecera para pistas 1:1:
 * - TrackMicroVolumeFader: fader horizontal táctil sincronizado 1:1 con el Mixer (doble clic = 0 dB).
 * - TrackLiveVuStrip: vúmetro LED de 3px a 60 FPS vía ref (cero re-renders de React).
 */

import React, { useEffect, useRef, useState } from 'react';
import { useSongStore } from '../../store/songStore';
import { toneEngine } from '../../audio/toneEngine';
import { faderToDb } from '../../core/audio/engine/MixerGraph';

function formatChannelDbShort(volume: number): string {
  if (volume <= 0) return '-∞';
  const db = faderToDb(volume);
  if (Math.abs(db) < 0.3) return '0dB';
  return `${db > 0 ? '+' : ''}${Math.round(db)}dB`;
}

interface TrackMicroVolumeFaderProps {
  volume: number; // 0..100 (80 = 0 dB)
  accent: string;
  muted?: boolean;
  compact?: boolean;
  onChange: (nextVolume: number) => void;
  onReset?: () => void;
}

/**
 * Fader horizontal compacto de volumen para cabeceras de pistas 1:1.
 * Arrastra para ajustar, doble clic para reiniciar a 0 dB (80%).
 * Muestra lectura dB solo durante interacción para mantener el reposo limpio.
 */
export const TrackMicroVolumeFader: React.FC<TrackMicroVolumeFaderProps> = React.memo(({
  volume,
  accent,
  muted = false,
  compact = false,
  onChange,
  onReset
}) => {
  const railRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const clamped = Math.max(0, Math.min(100, Number.isFinite(volume) ? volume : 80));

  const computeVolFromClientX = (clientX: number): number => {
    const rect = railRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return clamped;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(ratio * 100);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const targetEl = e.currentTarget;
    targetEl.setPointerCapture(e.pointerId);
    setIsDragging(true);

    const initialVol = computeVolFromClientX(e.clientX);
    onChange(initialVol);

    const onMove = (me: PointerEvent) => {
      onChange(computeVolFromClientX(me.clientX));
    };

    const onUp = (ue: PointerEvent) => {
      targetEl.removeEventListener('pointermove', onMove);
      targetEl.removeEventListener('pointerup', onUp);
      targetEl.removeEventListener('pointercancel', onUp);
      try {
        targetEl.releasePointerCapture(ue.pointerId);
      } catch {}
      setIsDragging(false);
    };

    targetEl.addEventListener('pointermove', onMove);
    targetEl.addEventListener('pointerup', onUp);
    targetEl.addEventListener('pointercancel', onUp);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (onReset) onReset();
    else onChange(80);
  };

  return (
    <div
      className={`track-micro-fader ${isDragging ? 'dragging' : ''} ${muted ? 'muted' : ''} ${compact ? 'compact' : ''}`}
      onPointerDown={handlePointerDown}
      onDoubleClick={handleDoubleClick}
      onClick={(e) => e.stopPropagation()}
      title={`Volumen: ${formatChannelDbShort(clamped)} · Arrastra para ajustar · Doble clic = 0 dB`}
      role="slider"
      aria-label="Volumen de pista"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
    >
      <div ref={railRef} className="track-micro-fader-rail">
        <div className="track-micro-fader-unity" />
        <div
          className="track-micro-fader-fill"
          style={{
            width: `${clamped}%`,
            backgroundColor: muted ? '#6b647d' : accent
          }}
        />
        <div
          className="track-micro-fader-thumb"
          style={{
            left: `${clamped}%`,
            borderColor: muted ? '#8f87a3' : accent
          }}
        />
      </div>
      <span className="track-micro-fader-readout">{formatChannelDbShort(clamped)}</span>
    </div>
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
