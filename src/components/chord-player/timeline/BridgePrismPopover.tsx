/**
 * BridgePrismPopover.tsx
 * Prisma visual flotante de Puentes Armónicos (0 texto).
 * Muestra 4 trayectorias con onda SVG de tensión + chips proporcionales.
 * Hover = pre-escucha en contexto (origen -> puente -> destino). Clic = encaja en el hueco.
 */

import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { Dices, X, Volume2 } from 'lucide-react';
import { loadHarmonyEngine } from '../../../core/assistant/loaders';
import type { BridgeOption, TimelineGap } from '../../../core/assistant/types';
import { useSongStore } from '../../../store/songStore';
import { useShallow } from 'zustand/react/shallow';
import { toneEngine } from '../../../audio/toneEngine';

interface BridgePrismPopoverProps {
  gap: TimelineGap;
  anchorRect: DOMRect;
  onCommitBridge: (gap: TimelineGap, option: BridgeOption) => void;
  onClose: () => void;
}

const STEP_COUNTS: Array<1 | 2 | 4> = [1, 2, 4];

const TensionSparkline: React.FC<{ curve: number[]; role: BridgeOption['accentRole']; isPlaying: boolean }> = ({
  curve,
  role,
  isPlaying
}) => {
  const width = 52;
  const height = 24;
  const padX = 4;
  const padY = 4;

  const points = useMemo(() => {
    const safe = curve.length >= 2 ? curve : [0.25, 0.5, 0.25];
    return safe.map((val, idx) => {
      const x = padX + (idx / Math.max(1, safe.length - 1)) * (width - padX * 2);
      const y = height - padY - Math.max(0, Math.min(1, val)) * (height - padY * 2);
      return { x, y };
    });
  }, [curve]);

  const pathD = useMemo(() => {
    if (points.length < 2) return '';
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      const cx = ((prev.x + curr.x) / 2).toFixed(1);
      d += ` Q ${cx} ${prev.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
    }
    return d;
  }, [points]);

  const strokeColor = `var(--role-${role})`;

  return (
    <svg
      className={`bridge-tension-svg ${isPlaying ? 'playing' : ''}`}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
      <path d={pathD} fill="none" stroke={strokeColor} strokeWidth="1.8" strokeLinecap="round" />
      {points.map((pt, i) => (
        <circle
          key={i}
          cx={pt.x}
          cy={pt.y}
          r={i === 0 || i === points.length - 1 ? 1.5 : 2.1}
          fill={i === 0 || i === points.length - 1 ? 'rgba(255,255,255,0.45)' : strokeColor}
        />
      ))}
    </svg>
  );
};

export const BridgePrismPopover: React.FC<BridgePrismPopoverProps> = ({
  gap,
  anchorRect,
  onCommitBridge,
  onClose
}) => {
  const { key, scale, harmonicTemperature, tracks, channels, chordBlocks, timeSignature } = useSongStore(
    useShallow((s) => ({
      key: s.key,
      scale: s.scale,
      harmonicTemperature: s.harmonicTemperature,
      tracks: s.tracks,
      channels: s.channels,
      chordBlocks: s.chordBlocks,
      timeSignature: s.timeSignature || '4/4'
    }))
  );

  const beatsPerMeasure = timeSignature === '3/4' ? 3 : timeSignature === '6/8' ? 6 : 4;
  const canGenerateSectionB = gap.kind === 'tail' && chordBlocks.length >= 2;
  const defaultSteps: 1 | 2 | 4 = gap.durationBeats <= 2.5 ? 1 : gap.durationBeats <= 6 ? 2 : 4;
  const [steps, setSteps] = useState<1 | 2 | 4>(defaultSteps);
  const [isSectionBMode, setIsSectionBMode] = useState(false);
  const [seed, setSeed] = useState(0);
  const [options, setOptions] = useState<BridgeOption[]>([]);
  const [auditionState, setAuditionState] = useState<{ optionId: string; stepIndex: number } | null>(null);

  const popoverRef = useRef<HTMLDivElement>(null);
  const previewTimersRef = useRef<number[]>([]);

  const stopAudition = useCallback(() => {
    for (const id of previewTimersRef.current) {
      window.clearTimeout(id);
    }
    previewTimersRef.current = [];
    toneEngine.playChordPreviewStop();
    setAuditionState(null);
  }, []);

  // Resolver puentes o Sección B de forma lazy (chunk separado)
  useEffect(() => {
    let cancelled = false;
    loadHarmonyEngine().then((engine) => {
      if (cancelled) return;
      if (isSectionBMode && canGenerateSectionB) {
        const secB = engine.generateSectionB({
          chordBlocks,
          startBeat: gap.startBeat,
          beatsPerMeasure,
          key,
          scale,
          temperature: harmonicTemperature,
          seed
        });
        setOptions(secB);
        return;
      }
      const solved = engine.solveChordBridges({
        leftChord: gap.leftChord,
        rightChord: gap.rightChord,
        startBeat: gap.startBeat,
        durationBeats: gap.durationBeats,
        steps,
        key,
        scale,
        temperature: harmonicTemperature,
        tracks,
        channels,
        seed
      });
      setOptions(solved);
    });
    return () => {
      cancelled = true;
    };
  }, [gap, steps, isSectionBMode, canGenerateSectionB, chordBlocks, beatsPerMeasure, seed, key, scale, harmonicTemperature, tracks, channels]);

  // Limpiar pre-escucha al desmontar + cerrar con Esc o clic fuera
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopAudition();
        onClose();
      }
    };
    const handlePointerDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        const targetEl = e.target as HTMLElement;
        if (!targetEl.closest('.timeline-gap-slot')) {
          stopAudition();
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('mousedown', handlePointerDown);
      stopAudition();
    };
  }, [onClose, stopAudition]);

  // Audición en contexto: [leftChord] -> [bridge steps] -> [rightChord]
  const startAudition = useCallback((option: BridgeOption) => {
    stopAudition();

    const seq: Array<{ chord: string; ms: number; stepIndex: number }> = [];
    if (gap.leftChord) {
      seq.push({ chord: gap.leftChord, ms: 280, stepIndex: -1 });
    }
    const perStepMs = option.chords.length >= 4 ? 320 : 400;
    option.chords.forEach((c, idx) => {
      seq.push({ chord: c.chord, ms: perStepMs, stepIndex: idx });
    });
    if (gap.rightChord) {
      seq.push({ chord: gap.rightChord, ms: 440, stepIndex: 99 });
    }

    let elapsed = 0;
    seq.forEach((item) => {
      const t = window.setTimeout(() => {
        setAuditionState({ optionId: option.id, stepIndex: item.stepIndex });
        toneEngine.playChordPreviewStart(item.chord);
      }, elapsed);
      previewTimersRef.current.push(t);
      elapsed += item.ms;
    });

    const endTimer = window.setTimeout(() => {
      toneEngine.playChordPreviewStop();
      setAuditionState(null);
    }, elapsed + 40);
    previewTimersRef.current.push(endTimer);
  }, [gap.leftChord, gap.rightChord, stopAudition]);

  // Posicionamiento seguro dentro del viewport (evita cortes de overflow)
  const POPOVER_W = 316;
  const POPOVER_H = 228;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;

  const centerX = anchorRect.left + anchorRect.width / 2;
  const left = Math.max(12, Math.min(vw - POPOVER_W - 12, centerX - POPOVER_W / 2));
  const preferBelow = anchorRect.bottom + 10 + POPOVER_H <= vh - 12;
  const top = preferBelow
    ? anchorRect.bottom + 8
    : Math.max(12, anchorRect.top - POPOVER_H - 8);

  return (
    <div
      ref={popoverRef}
      className="bridge-prism-popover"
      style={{ left: `${left}px`, top: `${top}px`, width: `${POPOVER_W}px` }}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseLeave={stopAudition}
    >
      {/* Cabecera puramente visual: [Origen] ⋯ [Destino] + puntos de paso + dado */}
      <div className="bridge-prism-header">
        <div className="bridge-endpoints">
          {gap.leftChord && (
            <span className={`bridge-end-pill ${auditionState?.stepIndex === -1 ? 'lit' : ''}`}>
              {gap.leftChord}
            </span>
          )}
          <span className="bridge-end-wire" />
          {gap.rightChord && (
            <span className={`bridge-end-pill ${auditionState?.stepIndex === 99 ? 'lit' : ''}`}>
              {gap.rightChord}
            </span>
          )}
        </div>

        <div className="bridge-controls">
          <div className="bridge-step-dots" role="group" aria-label="Subdivisión">
            {STEP_COUNTS.map((cnt) => (
              <button
                key={cnt}
                type="button"
                className={`bridge-step-btn ${!isSectionBMode && steps === cnt ? 'active' : ''}`}
                onClick={() => {
                  setIsSectionBMode(false);
                  setSteps(cnt);
                }}
                disabled={cnt === 4 && gap.durationBeats < 2}
              >
                {Array.from({ length: cnt }).map((_, i) => (
                  <span key={i} className="step-dot" />
                ))}
              </button>
            ))}
            {canGenerateSectionB && (
              <button
                type="button"
                className={`bridge-step-btn section-b-btn ${isSectionBMode ? 'active' : ''}`}
                onClick={() => setIsSectionBMode((prev) => !prev)}
                aria-label="Sección B contrastante"
              >
                B
              </button>
            )}
          </div>

          <button
            type="button"
            className="bridge-icon-btn"
            onClick={() => setSeed((s) => s + 1)}
            aria-label="Nuevas opciones"
          >
            <Dices size={13} />
          </button>

          <button
            type="button"
            className="bridge-icon-btn close"
            onClick={() => {
              stopAudition();
              onClose();
            }}
            aria-label="Cerrar"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* 4 trayectorias visuales */}
      <div className="bridge-options-list">
        {options.map((opt) => {
          const isAuditioningThis = auditionState?.optionId === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              className={`bridge-option-row ${isAuditioningThis ? 'auditioning' : ''}`}
              onMouseEnter={() => startAudition(opt)}
              onClick={() => {
                stopAudition();
                onCommitBridge(gap, opt);
              }}
            >
              <TensionSparkline
                curve={opt.tensionCurve}
                role={opt.accentRole}
                isPlaying={isAuditioningThis}
              />

              <div className="bridge-chips-rail">
                {opt.chords.map((step, idx) => {
                  const isStepLit = isAuditioningThis && auditionState?.stepIndex === idx;
                  return (
                    <span
                      key={`${step.chord}-${idx}`}
                      className={`bridge-chord-chip ${step.role} ${isStepLit ? 'lit' : ''}`}
                      style={{ flexGrow: Math.max(1, step.durationBeats) }}
                    >
                      {step.chord}
                      <span
                        className="bridge-chip-bar"
                        style={{ backgroundColor: `var(--role-${step.role})` }}
                      />
                    </span>
                  );
                })}
              </div>

              <span className={`bridge-audition-dot ${isAuditioningThis ? 'on' : ''}`}>
                <Volume2 size={11} />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
