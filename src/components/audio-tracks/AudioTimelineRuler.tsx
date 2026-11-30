/**
 * AudioTimelineRuler.tsx
 * Regla superior de la línea de tiempo sincronizada con los compases musicales y reloj de tiempo.
 * Dibuja marcas de compás, beats, subdivisiones en zoom alto y marcas MM:SS; permite seek por clic o arrastre.
 */

import React, { useRef, useEffect, useCallback } from 'react';
import { useSongStore } from '../../store/songStore';
import { toneEngine } from '../../audio/toneEngine';
import { createTempoMap } from '../../core/music';

interface AudioTimelineRulerProps {
  totalBeats: number;
  zoomLevel: number; // Píxeles por beat
  onSeek?: (beat: number) => void;
}

function formatRulerTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const AudioTimelineRuler: React.FC<AudioTimelineRulerProps> = ({
  totalBeats,
  zoomLevel,
  onSeek
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isScrubbingRef = useRef(false);

  const bpm = useSongStore((state) => state.bpm || 120);
  const tempoMarkers = useSongStore((state) => state.tempoMarkers || []);
  const timeSignature = useSongStore((state) => state.timeSignature || '4/4');
  const beatsPerMeasure = timeSignature === '3/4' ? 3 : timeSignature === '6/8' ? 6 : 4;

  const totalWidth = Math.max(1200, totalBeats * zoomLevel);

  const drawRuler = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = totalWidth;
    const height = 28;

    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    ctx.fillStyle = '#221d2c';
    ctx.fillRect(0, 0, width, height);

    ctx.textBaseline = 'middle';

    const tempoMap = createTempoMap(bpm, tempoMarkers);
    const numMeasures = Math.ceil(totalBeats / beatsPerMeasure) + 4;
    const measurePx = beatsPerMeasure * zoomLevel;
    const showTimecodeEvery = measurePx >= 150 ? 1 : measurePx >= 75 ? 2 : 4;
    const showHalfBeats = zoomLevel >= 88;

    for (let m = 0; m < numMeasures; m++) {
      const measureBeat = m * beatsPerMeasure;
      const measureX = measureBeat * zoomLevel;

      // Línea principal de compás
      ctx.strokeStyle = '#534768';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(measureX + 0.5, 0);
      ctx.lineTo(measureX + 0.5, height);
      ctx.stroke();

      // Número de compás
      ctx.font = 'bold 10px "Share Tech Mono", monospace';
      ctx.fillStyle = '#c8bfe0';
      ctx.fillText(`${m + 1}`, measureX + 5, 11);

      // Tiempo MM:SS sutil junto al número de compás
      if (m % showTimecodeEvery === 0 && measurePx >= 64) {
        const sec = tempoMap.beatToSeconds(measureBeat);
        ctx.font = '9px "Share Tech Mono", monospace';
        ctx.fillStyle = 'rgba(168, 159, 192, 0.52)';
        const labelOffset = m + 1 >= 100 ? 28 : m + 1 >= 10 ? 22 : 16;
        ctx.fillText(formatRulerTime(sec), measureX + labelOffset, 11);
      }

      // Ticks de beats dentro del compás
      for (let b = 0; b < beatsPerMeasure; b++) {
        if (b > 0) {
          const beatX = (measureBeat + b) * zoomLevel;
          ctx.strokeStyle = '#38304a';
          ctx.beginPath();
          ctx.moveTo(beatX + 0.5, height - 9);
          ctx.lineTo(beatX + 0.5, height);
          ctx.stroke();
        }
        if (showHalfBeats) {
          const halfX = (measureBeat + b + 0.5) * zoomLevel;
          ctx.strokeStyle = 'rgba(168, 159, 192, 0.14)';
          ctx.beginPath();
          ctx.moveTo(halfX + 0.5, height - 5);
          ctx.lineTo(halfX + 0.5, height);
          ctx.stroke();
        }
      }
    }

    // Línea divisoria inferior
    ctx.strokeStyle = '#38304a';
    ctx.beginPath();
    ctx.moveTo(0, height - 0.5);
    ctx.lineTo(width, height - 0.5);
    ctx.stroke();

    ctx.restore();
  }, [totalWidth, totalBeats, beatsPerMeasure, zoomLevel, bpm, tempoMarkers]);

  useEffect(() => {
    drawRuler();
  }, [drawRuler]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const beat = Math.max(0, x / zoomLevel);

    isScrubbingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);

    toneEngine.seekToBeat(beat);
    onSeek?.(beat);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isScrubbingRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const beat = Math.max(0, x / zoomLevel);

    toneEngine.seekToBeat(beat);
    onSeek?.(beat);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    isScrubbingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch (_) {}
  };

  return (
    <div className="audio-timeline-ruler" style={{ width: totalWidth }}>
      <canvas
        ref={canvasRef}
        className="audio-ruler-canvas"
        style={{ width: totalWidth, height: 28 }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      />
    </div>
  );
};
