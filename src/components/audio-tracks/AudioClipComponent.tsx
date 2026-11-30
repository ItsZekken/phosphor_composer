/**
 * AudioClipComponent.tsx
 * Visualizador y manipulador DAW no destructivo de un AudioClip individual.
 * - Forma de onda en Canvas con pirámide de picos (LOD), modo espejado Reverse e indicador de picos/clipping
 * - Curvas visuales e interactivas de Fade-In / Fade-Out con tiradores en las esquinas
 * - Línea interactiva de ganancia en el clip (arrastre vertical con HUD en dB)
 * - Tiradores laterales de recorte (Trim) y estiramiento temporal visual (Shift + borde derecho)
 * - Movimiento libre o magnético entre pistas, clonación con Ctrl+Arrastre y modo Cuchilla (Razor) con guía viva
 * - Menú contextual completo con BPM, Warp, Fit-to-Bars, Normalizar, Recortar silencio y Reverse
 */

import React, { useRef, useEffect, useState, useCallback } from 'react';
import {
  Activity,
  ArrowUpRight,
  Copy,
  FlipHorizontal2,
  Gauge,
  RotateCcw,
  Scissors,
  ScissorsLineDashed,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX
} from 'lucide-react';
import type { AudioClip, AudioTrack, AudioSnapGrid } from '../../utils/typeDefinitions';
import { useSongStore } from '../../store/songStore';
import { audioBufferRegistry } from '../../core/audio/audioBufferRegistry';
import { waveformService } from '../../core/audio/waveformService';
import { startPlaylistGroupDrag } from './playlistGroupDrag';
import {
  clamp,
  dbToGainSafe,
  formatClipDb,
  gainToDbSafe,
  getEffectiveClipDurationBeats,
  getEffectiveClipDurationSeconds,
  getEffectiveClipPlaybackRate,
  MAX_CLIP_RATE,
  MIN_CLIP_RATE
} from '../../core/audio/audioClipDsp';

interface AudioClipComponentProps {
  clip: AudioClip;
  track: AudioTrack;
  zoomLevel: number; // Píxeles por beat
  isSelected: boolean;
  onSelect: (e: React.MouseEvent) => void;
}

export const AudioClipComponent: React.FC<AudioClipComponentProps> = ({
  clip,
  track,
  zoomLevel,
  isSelected,
  onSelect
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const clipElRef = useRef<HTMLDivElement | null>(null);

  const bpm = useSongStore((state) => state.bpm || 120);
  const timeSignature = useSongStore((state) => state.timeSignature || '4/4');
  const snapGrid = useSongStore((state) => state.audioSnapGrid);
  const toolMode = useSongStore((state) => state.audioToolMode);
  const currentBeat = useSongStore((state) => state.currentBeat);

  const updateAudioClip = useSongStore((state) => state.updateAudioClip);
  const splitAudioClip = useSongStore((state) => state.splitAudioClip);
  const duplicateAudioClip = useSongStore((state) => state.duplicateAudioClip);
  const cloneAudioClipAt = useSongStore((state) => state.cloneAudioClipAt);
  const toggleClipMute = useSongStore((state) => state.toggleClipMute);
  const removeAudioClip = useSongStore((state) => state.removeAudioClip);
  const detectClipBpm = useSongStore((state) => state.detectClipBpm);
  const toggleClipWarp = useSongStore((state) => state.toggleClipWarp);
  const applyClipBpmToProject = useSongStore((state) => state.applyClipBpmToProject);
  const fitClipToBars = useSongStore((state) => state.fitClipToBars);
  const normalizeClip = useSongStore((state) => state.normalizeClip);
  const trimClipLeadingSilence = useSongStore((state) => state.trimClipLeadingSilence);
  const toggleClipReverse = useSongStore((state) => state.toggleClipReverse);
  const resetClipTransforms = useSongStore((state) => state.resetClipTransforms);
  const setClipGain = useSongStore((state) => state.setClipGain);
  const setClipFade = useSongStore((state) => state.setClipFade);

  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [dragHud, setDragHud] = useState<string | null>(null);
  const [razorHoverX, setRazorHoverX] = useState<number | null>(null);
  const [isStretching, setIsStretching] = useState(false);

  const beatsPerMeasure = timeSignature === '3/4' ? 3 : timeSignature === '6/8' ? 6 : 4;
  const beatsPerSecond = bpm / 60;
  const effectiveRate = getEffectiveClipPlaybackRate(clip, bpm);
  const effectiveDurationSec = getEffectiveClipDurationSeconds(clip, bpm);
  const clipDurationBeats = getEffectiveClipDurationBeats(clip, bpm);

  const leftPx = clip.startBeat * zoomLevel;
  const widthPx = Math.max(14, clipDurationBeats * zoomLevel);

  const fadeInPx = Math.min(
    widthPx * 0.48,
    Math.max(0, ((clip.fadeInSeconds || 0) / Math.max(0.01, effectiveDurationSec)) * widthPx)
  );
  const fadeOutPx = Math.min(
    widthPx * 0.48,
    Math.max(0, ((clip.fadeOutSeconds || 0) / Math.max(0.01, effectiveDurationSec)) * widthPx)
  );

  // Posición vertical (%) de la línea de ganancia sobre el área de la forma de onda (+12 dB arriba, -24 dB abajo)
  const clipGain = clip.gain ?? 1.0;
  const clipGainDb = gainToDbSafe(clipGain);
  const clampedGainDb = Number.isFinite(clipGainDb) ? clamp(clipGainDb, -24, 12) : -24;
  const gainLineTopPct = ((12 - clampedGainDb) / 36) * 100; // 0 dB -> 33.3% desde arriba

  const snapBeat = useCallback(
    (beat: number, grid: AudioSnapGrid): number => {
      if (grid === 'off') return Math.max(0, beat);
      let step = 1;
      if (grid === 'bar') step = beatsPerMeasure;
      else if (grid === 'beat') step = 1;
      else if (grid === '1/2') step = 0.5;
      else if (grid === '1/4') step = 0.25;
      else if (grid === '1/8') step = 0.125;
      else if (grid === '1/16') step = 0.0625;
      return Math.max(0, Math.round(beat / step) * step);
    },
    [beatsPerMeasure]
  );

  const formatBarBeat = useCallback(
    (beat: number) => {
      const bar = Math.floor(beat / beatsPerMeasure) + 1;
      const b = (beat % beatsPerMeasure) + 1;
      return `${bar}.${b.toFixed(1)}`;
    },
    [beatsPerMeasure]
  );

  // 1. Cargar o calcular pirámide de picos (LOD)
  useEffect(() => {
    let isMounted = true;
    const buffer = audioBufferRegistry.getBuffer(clip.bufferId);

    if (buffer) {
      waveformService.getOrGeneratePeaks(clip.bufferId, buffer).then((lodMap) => {
        if (!isMounted) return;
        const bestLod = widthPx > 520 ? 64 : widthPx > 200 ? 256 : 1024;
        const targetPeaks = lodMap[bestLod] || lodMap[256] || Object.values(lodMap)[0];
        setPeaks(targetPeaks || null);
      });
    }

    return () => {
      isMounted = false;
    };
  }, [clip.bufferId, widthPx]);

  // 2. Dibujar forma de onda, marcas de beat internas (Warp), indicador de clipping y curvas de Fade
  const drawWaveform = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.floor(widthPx));
    const h = Math.max(20, canvas.clientHeight || 48);

    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    // Sub-rejilla de beats sutil dentro del clip cuando tiene Warp activo
    if (clip.warpToProjectBpm && zoomLevel >= 28) {
      const firstWholeBeat = Math.ceil(clip.startBeat);
      const endBeat = clip.startBeat + clipDurationBeats;
      for (let b = firstWholeBeat; b < endBeat; b++) {
        const bx = (b - clip.startBeat) * zoomLevel;
        const isBar = b % beatsPerMeasure === 0;
        ctx.strokeStyle = isBar ? 'rgba(229, 169, 60, 0.22)' : 'rgba(255, 255, 255, 0.06)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx + 0.5, 0);
        ctx.lineTo(bx + 0.5, h);
        ctx.stroke();
      }
    }

    // Eje central de 0 dB sutil
    const midY = h / 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();

    if (!peaks || peaks.length === 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fillRect(0, midY - 1, w, 2);
      ctx.restore();
      return;
    }

    const buffer = audioBufferRegistry.getBuffer(clip.bufferId);
    const totalBufferDuration = buffer ? buffer.duration : Math.max(0.01, clip.durationSeconds);

    const startNorm = clamp(clip.sourceOffsetSeconds / Math.max(0.01, totalBufferDuration), 0, 1);
    const endNorm = clamp(
      (clip.sourceOffsetSeconds + clip.durationSeconds) / Math.max(0.01, totalBufferDuration),
      startNorm,
      1
    );

    const totalBuckets = peaks.length / 2;
    const startBucket = Math.floor(startNorm * totalBuckets);
    const endBucket = Math.ceil(endNorm * totalBuckets);
    const visibleBuckets = Math.max(1, endBucket - startBucket);
    const isReversed = Boolean(clip.reversed);

    const gainFactor = clip.gain ?? 1.0;
    const maxAmp = h * 0.46;
    const baseColor = track.color || '#e5a93c';

    // Función de atenuación visual por fade in / fade out
    const getFadeEnvelope = (x: number): number => {
      let env = 1.0;
      if (fadeInPx > 2 && x < fadeInPx) {
        const t = x / fadeInPx;
        env *= Math.sqrt(Math.max(0, t)); // curva perceptual suave
      }
      if (fadeOutPx > 2 && x > w - fadeOutPx) {
        const t = (w - x) / fadeOutPx;
        env *= Math.sqrt(Math.max(0, t));
      }
      return env;
    };

    // Relleno degradado de la envolvente
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, `${baseColor}48`);
    grad.addColorStop(0.5, `${baseColor}18`);
    grad.addColorStop(1, `${baseColor}48`);
    ctx.fillStyle = grad;

    const clipXs: number[] = [];

    for (let x = 0; x < w; x++) {
      const progress = isReversed ? 1 - x / w : x / w;
      const bucketIdx = startBucket + Math.floor(progress * visibleBuckets);
      if (bucketIdx < 0 || bucketIdx >= totalBuckets) continue;

      const fadeEnv = getFadeEnvelope(x);
      const rawMin = peaks[bucketIdx * 2] * gainFactor * fadeEnv;
      const rawMax = peaks[bucketIdx * 2 + 1] * gainFactor * fadeEnv;

      if (Math.abs(rawMin) > 0.99 || Math.abs(rawMax) > 0.99) {
        clipXs.push(x);
      }

      const clampedMin = clamp(rawMin, -1, 1);
      const clampedMax = clamp(rawMax, -1, 1);

      const y1 = midY + clampedMin * maxAmp;
      const y2 = midY + clampedMax * maxAmp;
      const barH = Math.max(1.5, y2 - y1);
      ctx.fillRect(x, y1, 1, barH);
    }

    // Trazo principal nítido de la onda
    ctx.strokeStyle = baseColor;
    ctx.lineWidth = 1;
    ctx.beginPath();

    for (let x = 0; x < w; x++) {
      const progress = isReversed ? 1 - x / w : x / w;
      const bucketIdx = startBucket + Math.floor(progress * visibleBuckets);
      if (bucketIdx < 0 || bucketIdx >= totalBuckets) continue;

      const fadeEnv = getFadeEnvelope(x);
      const minVal = clamp(peaks[bucketIdx * 2] * gainFactor * fadeEnv, -1, 1);
      const maxVal = clamp(peaks[bucketIdx * 2 + 1] * gainFactor * fadeEnv, -1, 1);

      const y1 = midY + minVal * maxAmp;
      const y2 = midY + maxVal * maxAmp;

      ctx.moveTo(x + 0.5, y1);
      ctx.lineTo(x + 0.5, y2);
    }
    ctx.stroke();

    // Puntas de clipping en rojo si la ganancia satura > 0 dBFS
    if (clipXs.length > 0) {
      ctx.fillStyle = '#ef4444';
      for (let i = 0; i < clipXs.length; i++) {
        const cx = clipXs[i];
        ctx.fillRect(cx, 0, 1.5, 3);
        ctx.fillRect(cx, h - 3, 1.5, 3);
      }
    }

    // Cortina y curva visual de Fade-In
    if (fadeInPx > 2) {
      ctx.fillStyle = 'rgba(12, 10, 18, 0.56)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(fadeInPx, 0);
      ctx.quadraticCurveTo(fadeInPx * 0.28, 0, 0, h);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 216, 117, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.quadraticCurveTo(fadeInPx * 0.28, 0, fadeInPx, 0);
      ctx.stroke();
    }

    // Cortina y curva visual de Fade-Out
    if (fadeOutPx > 2) {
      const startX = w - fadeOutPx;
      ctx.fillStyle = 'rgba(12, 10, 18, 0.56)';
      ctx.beginPath();
      ctx.moveTo(startX, 0);
      ctx.lineTo(w, 0);
      ctx.lineTo(w, h);
      ctx.quadraticCurveTo(w - fadeOutPx * 0.28, 0, startX, 0);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 216, 117, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(startX, 0);
      ctx.quadraticCurveTo(w - fadeOutPx * 0.28, 0, w, h);
      ctx.stroke();
    }

    ctx.restore();
  }, [
    widthPx,
    peaks,
    clip.bufferId,
    clip.sourceOffsetSeconds,
    clip.durationSeconds,
    clip.gain,
    clip.reversed,
    clip.warpToProjectBpm,
    clip.startBeat,
    clipDurationBeats,
    beatsPerMeasure,
    zoomLevel,
    track.color,
    fadeInPx,
    fadeOutPx
  ]);

  useEffect(() => {
    drawWaveform();
  }, [drawWaveform]);

  // 3. Arrastre del cuerpo del clip (Move horizontal + Cross-track vertical + Ctrl+Drag Clone + Razor Click)
  const handleBodyPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const targetEl = e.target as HTMLElement;
    if (
      targetEl.classList.contains('audio-clip-trim-handle') ||
      targetEl.classList.contains('audio-clip-fade-handle') ||
      targetEl.classList.contains('audio-clip-gain-line')
    ) {
      return;
    }
    if (e.button !== 0) return;
    e.stopPropagation();

    // Modo Cuchilla (Razor / Slice): cortar justo donde se hizo clic
    const currentStore = useSongStore.getState();
    if (toolMode === 'razor' || (currentStore.tracksViewMode === 'song' && currentStore.playlistTool === 'slice')) {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      const rawBeat = clip.startBeat + relX / zoomLevel;
      const targetBeat = e.altKey ? rawBeat : snapBeat(rawBeat, snapGrid);
      splitAudioClip(clip.id, targetBeat);
      setRazorHoverX(null);
      return;
    }

    // En modo SONG, delegar al arrastre grupal 1:1 cuando hay selección multi-capa/multi-clip o Shift+Drag
    if (currentStore.tracksViewMode === 'song') {
      const hasMultiSelection =
        currentStore.selectedClipIds.length > 1 ||
        currentStore.selectedChordIds.length > 0 ||
        currentStore.selectedMelodyRegionRefs.length > 0 ||
        currentStore.selectedChainIds.length > 0;
      if ((hasMultiSelection && currentStore.selectedClipIds.includes(clip.id)) || (e.shiftKey && !e.ctrlKey && !e.metaKey)) {
        startPlaylistGroupDrag({
          e,
          anchorKind: 'audio',
          anchorClipId: clip.id,
          anchorTrackId: clip.trackId,
          zoomLevel,
          snapGrid,
          beatsPerMeasure
        });
        return;
      }
    }

    onSelect(e);

    const isCloning = e.ctrlKey || e.metaKey;
    let activeClipId = clip.id;
    const startX = e.clientX;
    const initialStartBeat = clip.startBeat;
    const initialTrackId = clip.trackId;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);

    useSongStore.temporal.getState().pause();
    let clonedCreated = false;
    let lastUpdates: Partial<AudioClip> | null = null;

    const onPointerMove = (moveEvent: PointerEvent) => {
      const deltaX = moveEvent.clientX - startX;
      if (isCloning && !clonedCreated && Math.abs(deltaX) > 3) {
        const clonedId = cloneAudioClipAt(clip.id, initialTrackId, initialStartBeat);
        if (clonedId) {
          activeClipId = clonedId;
          clonedCreated = true;
        }
      }

      const deltaBeat = deltaX / zoomLevel;
      const rawBeat = initialStartBeat + deltaBeat;
      const newBeat = moveEvent.altKey ? Math.max(0, rawBeat) : snapBeat(rawBeat, snapGrid);

      const elements = document.elementsFromPoint(moveEvent.clientX, moveEvent.clientY);
      const laneEl = elements.find((node) => (node as HTMLElement).dataset?.trackId) as HTMLElement | undefined;
      const targetTrackId = laneEl?.dataset?.trackId || initialTrackId;

      lastUpdates = { startBeat: newBeat, trackId: targetTrackId };
      updateAudioClip(activeClipId, lastUpdates);
      setDragHud(
        `${clonedCreated ? 'Clonar · ' : ''}Compás ${formatBarBeat(newBeat)}`
      );
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      try {
        el.releasePointerCapture(upEvent.pointerId);
      } catch (_) {}

      setDragHud(null);
      useSongStore.temporal.getState().resume();
      if (lastUpdates) {
        updateAudioClip(activeClipId, lastUpdates);
      }
    };

    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
  };

  // 4. Guía visual de Cuchilla (Razor) al pasar el ratón por encima del clip
  const handleBodyPointerMoveHover = (e: React.PointerEvent<HTMLDivElement>) => {
    if (toolMode !== 'razor') {
      if (razorHoverX !== null) setRazorHoverX(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    const rawBeat = clip.startBeat + relX / zoomLevel;
    const targetBeat = e.altKey ? rawBeat : snapBeat(rawBeat, snapGrid);
    const snappedX = (targetBeat - clip.startBeat) * zoomLevel;
    if (snappedX > 3 && snappedX < widthPx - 3) {
      setRazorHoverX(snappedX);
    } else {
      setRazorHoverX(null);
    }
  };

  // 5. Tirador de recorte izquierdo (Trim Start) respetando effectiveRate
  const handleTrimLeftDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    onSelect(e);

    const startX = e.clientX;
    const initialStartBeat = clip.startBeat;
    const initialDuration = clip.durationSeconds;
    const initialOffset = clip.sourceOffsetSeconds;
    const rate = effectiveRate;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);

    useSongStore.temporal.getState().pause();
    let lastUpdates: Partial<AudioClip> | null = null;

    const onPointerMove = (moveEvent: PointerEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const deltaBeat = deltaX / zoomLevel;
      const rawTargetBeat = initialStartBeat + deltaBeat;
      const targetBeat = moveEvent.altKey ? rawTargetBeat : snapBeat(rawTargetBeat, snapGrid);
      const clampedBeat = Math.max(0, targetBeat);
      const deltaTimelineSec = (clampedBeat - initialStartBeat) / beatsPerSecond;
      const deltaSourceSec = deltaTimelineSec * rate;

      const maxDelta = initialDuration - 0.05;
      const minDelta = -initialOffset;
      const clampedDeltaSource = clamp(deltaSourceSec, minDelta, maxDelta);
      const clampedDeltaTimelineSec = clampedDeltaSource / rate;
      const clampedDeltaBeat = clampedDeltaTimelineSec * beatsPerSecond;

      const nextStartBeat = initialStartBeat + clampedDeltaBeat;
      const nextDuration = initialDuration - clampedDeltaSource;
      lastUpdates = {
        startBeat: nextStartBeat,
        sourceOffsetSeconds: initialOffset + clampedDeltaSource,
        durationSeconds: nextDuration
      };
      updateAudioClip(clip.id, lastUpdates);
      setDragHud(`Inicio ${formatBarBeat(nextStartBeat)} · ${(nextDuration / rate).toFixed(2)}s`);
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      try {
        el.releasePointerCapture(upEvent.pointerId);
      } catch (_) {}

      setDragHud(null);
      useSongStore.temporal.getState().resume();
      if (lastUpdates) {
        updateAudioClip(clip.id, lastUpdates);
      }
    };

    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
  };

  // 6. Tirador derecho: Recorte (Trim End) o Estiramiento Temporal (Shift + Drag = Warp/Stretch)
  const handleTrimRightDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    onSelect(e);

    const stretchMode = e.shiftKey;
    setIsStretching(stretchMode);

    const startX = e.clientX;
    const initialStartBeat = clip.startBeat;
    const initialDuration = clip.durationSeconds;
    const initialRate = effectiveRate;
    const initialEndBeat = initialStartBeat + (initialDuration / initialRate) * beatsPerSecond;
    const buffer = audioBufferRegistry.getBuffer(clip.bufferId);
    const maxAllowedDuration = buffer ? buffer.duration - clip.sourceOffsetSeconds : 600;
    const warpFactor =
      clip.warpToProjectBpm && clip.detectedBpm && clip.detectedBpm > 0
        ? bpm / clip.detectedBpm
        : 1.0;

    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);

    useSongStore.temporal.getState().pause();
    let lastUpdates: Partial<AudioClip> | null = null;

    const onPointerMove = (moveEvent: PointerEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const deltaBeat = deltaX / zoomLevel;
      const rawEndBeat = initialEndBeat + deltaBeat;
      const targetEndBeat = moveEvent.altKey ? rawEndBeat : snapBeat(rawEndBeat, snapGrid);
      const newTimelineBeats = Math.max(0.25, targetEndBeat - initialStartBeat);
      const newTimelineSec = newTimelineBeats / beatsPerSecond;

      if (stretchMode) {
        const desiredEffectiveRate = clamp(initialDuration / newTimelineSec, MIN_CLIP_RATE, MAX_CLIP_RATE);
        const nextManualRate = clamp(desiredEffectiveRate / warpFactor, MIN_CLIP_RATE, MAX_CLIP_RATE);
        lastUpdates = {
          playbackRate: Math.round(nextManualRate * 1000) / 1000,
          preservePitch: clip.preservePitch ?? true
        };
        updateAudioClip(clip.id, lastUpdates);
        const bars = newTimelineBeats / beatsPerMeasure;
        setDragHud(`Estirar ${desiredEffectiveRate.toFixed(2)}× · ${bars.toFixed(2)}c`);
      } else {
        const newSourceDuration = clamp(newTimelineSec * initialRate, 0.05, maxAllowedDuration);
        lastUpdates = { durationSeconds: newSourceDuration };
        updateAudioClip(clip.id, lastUpdates);
        setDragHud(`Duración ${(newSourceDuration / initialRate).toFixed(2)}s`);
      }
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      try {
        el.releasePointerCapture(upEvent.pointerId);
      } catch (_) {}

      setIsStretching(false);
      setDragHud(null);
      useSongStore.temporal.getState().resume();
      if (lastUpdates) {
        updateAudioClip(clip.id, lastUpdates);
      }
    };

    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
  };

  // 7. Tiradores interactivos de Fade-In / Fade-Out
  const handleFadeDown = (side: 'in' | 'out') => (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    onSelect(e);

    const startX = e.clientX;
    const initialFade = side === 'in' ? (clip.fadeInSeconds ?? 0.005) : (clip.fadeOutSeconds ?? 0.005);
    const otherFade = side === 'in' ? (clip.fadeOutSeconds ?? 0.005) : (clip.fadeInSeconds ?? 0.005);
    const maxFade = Math.max(0.005, effectiveDurationSec * 0.49);
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);

    useSongStore.temporal.getState().pause();
    let finalFade = initialFade;

    const onPointerMove = (moveEvent: PointerEvent) => {
      const deltaPx = side === 'in' ? moveEvent.clientX - startX : startX - moveEvent.clientX;
      const deltaSec = (deltaPx / Math.max(1, widthPx)) * effectiveDurationSec;
      finalFade = clamp(initialFade + deltaSec, 0.003, maxFade);

      if (side === 'in') {
        setClipFade(clip.id, finalFade, otherFade);
        setDragHud(`Fade In ${Math.round(finalFade * 1000)} ms`);
      } else {
        setClipFade(clip.id, otherFade, finalFade);
        setDragHud(`Fade Out ${Math.round(finalFade * 1000)} ms`);
      }
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      try {
        el.releasePointerCapture(upEvent.pointerId);
      } catch (_) {}

      setDragHud(null);
      useSongStore.temporal.getState().resume();
      if (side === 'in') {
        setClipFade(clip.id, finalFade, otherFade);
      } else {
        setClipFade(clip.id, otherFade, finalFade);
      }
    };

    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
  };

  // 8. Arrastre vertical de la línea de ganancia directamente en el clip
  const handleGainLineDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    onSelect(e);

    const startY = e.clientY;
    const initialDb = clampedGainDb;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);

    useSongStore.temporal.getState().pause();
    let finalGain = clipGain;

    const onPointerMove = (moveEvent: PointerEvent) => {
      const deltaY = startY - moveEvent.clientY; // arriba = más ganancia
      const nextDb = clamp(initialDb + deltaY * 0.35, -24, 12);
      const snappedDb = Math.abs(nextDb) < 0.45 ? 0 : Math.round(nextDb * 10) / 10;
      finalGain = dbToGainSafe(snappedDb);
      setClipGain(clip.id, finalGain);
      setDragHud(`Ganancia ${formatClipDb(finalGain)}`);
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      try {
        el.releasePointerCapture(upEvent.pointerId);
      } catch (_) {}

      setDragHud(null);
      useSongStore.temporal.getState().resume();
      setClipGain(clip.id, finalGain);
    };

    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
  };

  // 9. Menú contextual de clic derecho (acotado al viewport)
  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect(e);
    const menuW = 228;
    const menuH = 380;
    const x = Math.min(e.clientX, window.innerWidth - menuW - 8);
    const y = Math.min(e.clientY, window.innerHeight - menuH - 8);
    setContextMenu({ x: Math.max(8, x), y: Math.max(8, y) });
  };

  useEffect(() => {
    if (!contextMenu) return;
    const closeMenu = () => setContextMenu(null);
    window.addEventListener('click', closeMenu);
    window.addEventListener('contextmenu', closeMenu);
    return () => {
      window.removeEventListener('click', closeMenu);
      window.removeEventListener('contextmenu', closeMenu);
    };
  }, [contextMenu]);

  const showPrimaryBadges = widthPx >= 135;
  const showSecondaryBadges = widthPx >= 220;
  const showDurationTag = widthPx >= 100;
  const pitchSt = clip.pitchSemitones ?? 0;

  return (
    <>
      <div
        ref={clipElRef}
        className={`audio-clip ${isSelected ? 'selected' : ''} ${clip.isMuted ? 'muted' : ''} ${toolMode === 'razor' ? 'razor-mode' : ''} ${isStretching ? 'stretching' : ''}`}
        style={{
          left: leftPx,
          width: widthPx,
          borderColor: isSelected ? 'var(--accent)' : `${track.color}70`
        }}
        onPointerDown={handleBodyPointerDown}
        onPointerMove={handleBodyPointerMoveHover}
        onPointerLeave={() => setRazorHoverX(null)}
        onContextMenu={handleContextMenu}
      >
        {/* Tirador Izquierdo de Recorte */}
        <div
          className="audio-clip-trim-handle left"
          onPointerDown={handleTrimLeftDown}
          title="Recortar inicio (Alt = recorte libre)"
        />

        {/* Cabecera del Clip con Badges DSP */}
        <div className="audio-clip-header" style={{ background: `${track.color}20` }}>
          <span className="audio-clip-title midi-clip-sticky-label">{clip.name}</span>
          <div className="audio-clip-badges">
            {showPrimaryBadges && clip.warpToProjectBpm && (
              <span className="clip-badge warp" title="Sincronizado al BPM del proyecto">
                WARP {clip.detectedBpm ? Math.round(clip.detectedBpm) : ''}
              </span>
            )}
            {showSecondaryBadges && !clip.warpToProjectBpm && clip.detectedBpm && (
              <span className="clip-badge bpm" title="BPM original detectado">
                {Math.round(clip.detectedBpm)} BPM
              </span>
            )}
            {showSecondaryBadges && Math.abs(effectiveRate - 1) > 0.01 && !clip.warpToProjectBpm && (
              <span className="clip-badge rate">{effectiveRate.toFixed(2)}×</span>
            )}
            {showPrimaryBadges && pitchSt !== 0 && (
              <span className="clip-badge pitch">{pitchSt > 0 ? `+${pitchSt}` : pitchSt}st</span>
            )}
            {showPrimaryBadges && clip.reversed && <span className="clip-badge rev">REV</span>}
            {showSecondaryBadges && Math.abs(clipGain - 1) > 0.03 && (
              <span className="clip-badge gain">{formatClipDb(clipGain)}</span>
            )}
            {showDurationTag && <span className="clip-duration-tag">{effectiveDurationSec.toFixed(1)}s</span>}
          </div>
        </div>

        {/* Área de Forma de Onda + Controles Directos (Fades, Gain Line, Razor Guide) */}
        <div className="audio-clip-wave-area">
          <canvas ref={canvasRef} className="audio-clip-canvas" />

          {/* Línea interactiva de ganancia */}
          {widthPx >= 42 && toolMode === 'select' && (
            <div
              className={`audio-clip-gain-line ${Math.abs(clipGain - 1) > 0.02 ? 'modified' : ''}`}
              style={{ top: `${clamp(gainLineTopPct, 6, 94)}%` }}
              onPointerDown={handleGainLineDown}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setClipGain(clip.id, 1.0);
              }}
              title={`Ganancia del clip: ${formatClipDb(clipGain)} (arrastra arriba/abajo · doble clic = 0 dB)`}
            />
          )}

          {/* Tirador de Fade-In (esquina superior izquierda de la onda) */}
          {widthPx >= 36 && toolMode === 'select' && (
            <div
              className={`audio-clip-fade-handle left ${(clip.fadeInSeconds ?? 0) > 0.015 ? 'visible' : ''}`}
              style={{ left: Math.max(0, fadeInPx - 5) }}
              onPointerDown={handleFadeDown('in')}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setClipFade(clip.id, 0.005, clip.fadeOutSeconds ?? 0.005);
              }}
              title={`Fade In: ${Math.round((clip.fadeInSeconds ?? 0.005) * 1000)} ms (arrastra · doble clic para reiniciar)`}
            />
          )}

          {/* Tirador de Fade-Out (esquina superior derecha de la onda) */}
          {widthPx >= 36 && toolMode === 'select' && (
            <div
              className={`audio-clip-fade-handle right ${(clip.fadeOutSeconds ?? 0) > 0.015 ? 'visible' : ''}`}
              style={{ right: Math.max(0, fadeOutPx - 5) }}
              onPointerDown={handleFadeDown('out')}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setClipFade(clip.id, clip.fadeInSeconds ?? 0.005, 0.005);
              }}
              title={`Fade Out: ${Math.round((clip.fadeOutSeconds ?? 0.005) * 1000)} ms (arrastra · doble clic para reiniciar)`}
            />
          )}

          {/* Guía de corte en modo Cuchilla */}
          {toolMode === 'razor' && razorHoverX !== null && (
            <div className="audio-clip-razor-guide" style={{ left: razorHoverX }} />
          )}
        </div>

        {/* Tirador Derecho de Recorte / Estiramiento (Shift + Drag) */}
        <div
          className="audio-clip-trim-handle right"
          onPointerDown={handleTrimRightDown}
          title="Recortar final · Shift+Arrastre para Estirar tiempo (Alt = libre)"
        />

        {/* HUD flotante durante manipulación en vivo */}
        {dragHud && <div className="audio-clip-drag-hud">{dragHud}</div>}
      </div>

      {/* Menú contextual DAW completo */}
      {contextMenu && (
        <div
          className="audio-clip-context-menu"
          style={{ top: contextMenu.y, left: contextMenu.x }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              splitAudioClip(clip.id, currentBeat);
              setContextMenu(null);
            }}
          >
            <Scissors size={12} />
            <span>Dividir en cabezal</span>
            <span className="shortcut-hint">S</span>
          </button>
          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              duplicateAudioClip(clip.id);
              setContextMenu(null);
            }}
          >
            <Copy size={12} />
            <span>Duplicar</span>
            <span className="shortcut-hint">Ctrl+D</span>
          </button>
          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              toggleClipMute(clip.id);
              setContextMenu(null);
            }}
          >
            {clip.isMuted ? <Volume2 size={12} /> : <VolumeX size={12} />}
            <span>{clip.isMuted ? 'Activar sonido' : 'Silenciar clip'}</span>
            <span className="shortcut-hint">M</span>
          </button>

          <div className="context-menu-divider" />

          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              detectClipBpm(clip.id);
              setContextMenu(null);
            }}
          >
            <Activity size={12} />
            <span>Detectar BPM</span>
          </button>
          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              toggleClipWarp(clip.id);
              setContextMenu(null);
            }}
          >
            <Gauge size={12} />
            <span>{clip.warpToProjectBpm ? 'Desactivar Sync BPM' : 'Sincronizar al BPM del proyecto'}</span>
            <span className="shortcut-hint">W</span>
          </button>
          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              applyClipBpmToProject(clip.id);
              setContextMenu(null);
            }}
          >
            <ArrowUpRight size={12} />
            <span>Aplicar BPM al proyecto</span>
          </button>

          <div className="context-menu-fit-row">
            <span className="context-menu-fit-label">Encajar:</span>
            {[1, 2, 4, 8].map((bars) => (
              <button
                key={bars}
                type="button"
                className="context-menu-fit-chip"
                onClick={() => {
                  fitClipToBars(clip.id, bars);
                  setContextMenu(null);
                }}
              >
                {bars}c
              </button>
            ))}
          </div>

          <div className="context-menu-divider" />

          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              normalizeClip(clip.id, -1.0);
              setContextMenu(null);
            }}
          >
            <Sparkles size={12} />
            <span>Normalizar (-1 dBFS)</span>
            <span className="shortcut-hint">N</span>
          </button>
          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              trimClipLeadingSilence(clip.id);
              setContextMenu(null);
            }}
          >
            <ScissorsLineDashed size={12} />
            <span>Recortar silencio inicial</span>
          </button>
          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              toggleClipReverse(clip.id);
              setContextMenu(null);
            }}
          >
            <FlipHorizontal2 size={12} />
            <span>{clip.reversed ? 'Quitar inversión (Reverse)' : 'Invertir audio (Reverse)'}</span>
            <span className="shortcut-hint">Shift+R</span>
          </button>
          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              resetClipTransforms(clip.id);
              setContextMenu(null);
            }}
          >
            <RotateCcw size={12} />
            <span>Restablecer transformaciones</span>
          </button>

          <div className="context-menu-divider" />

          <button
            type="button"
            className="context-menu-item danger"
            onClick={() => {
              removeAudioClip(clip.id);
              setContextMenu(null);
            }}
          >
            <Trash2 size={12} />
            <span>Eliminar</span>
            <span className="shortcut-hint">Supr</span>
          </button>
        </div>
      )}
    </>
  );
};
