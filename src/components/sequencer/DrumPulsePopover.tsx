/**
 * DrumPulsePopover.tsx
 * Módulo hardware CRT flotante del Pulse Engine para DRUM SEQUENCER (0 texto explicativo).
 * - 9 ADNs de género con LED de afinidad BPM
 * - Pad XY Osciloscopio arrastrable en vivo (X = Síncopa, Y = Densidad)
 * - 3 acciones icónicas: 🎲 (nueva semilla), 🧲 (acople a acordes), 4× (arreglo A·A'·B·Fill)
 */

import React, { useEffect, useRef, useCallback } from 'react';
import { Dices, Magnet, Layers, X } from 'lucide-react';
import { useSongStore } from '../../store/songStore';
import { loadPulseEngine } from '../../core/assistant/loaders';
import type { DrumGenreId } from '../../core/assistant/types';

export interface PulseState {
  genre: DrumGenreId;
  syncopation: number; // 0..1 (X)
  density: number;     // 0..1 (Y)
  seed: number;
  chordCoupling: boolean;
}

interface GenreChipDef {
  id: DrumGenreId;
  label: string;
  bpmMin: number;
  bpmMax: number;
  color: string;
}

const GENRE_CHIPS: GenreChipDef[] = [
  { id: 'pop',       label: 'POP',  bpmMin: 95,  bpmMax: 132, color: '#5296c4' },
  { id: 'lofi',      label: 'LOFI', bpmMin: 66,  bpmMax: 95,  color: '#8470cc' },
  { id: 'house',     label: 'HOUS', bpmMin: 116, bpmMax: 134, color: '#5fab82' },
  { id: 'trap',      label: 'TRAP', bpmMin: 124, bpmMax: 168, color: '#b3598f' },
  { id: 'reggaeton', label: 'DMBW', bpmMin: 84,  bpmMax: 108, color: '#f0954b' },
  { id: 'afro',      label: 'AFRO', bpmMin: 96,  bpmMax: 122, color: '#c29f46' },
  { id: 'funk',      label: 'FUNK', bpmMin: 92,  bpmMax: 118, color: '#e5a93c' },
  { id: 'rock',      label: 'ROCK', bpmMin: 102, bpmMax: 152, color: '#d96b6b' },
  { id: 'dnb',       label: 'DNB',  bpmMin: 155, bpmMax: 185, color: '#2dd4bf' }
];

interface DrumPulsePopoverProps {
  anchorRect: DOMRect;
  pulseState: PulseState;
  bpm: number;
  hasChords: boolean;
  onUpdateState: (next: PulseState) => void;
  onGenerateSingle: (next: PulseState, syncSwing?: boolean) => void;
  onGenerateArrangement: (next: PulseState) => void;
  onClose: () => void;
}

export const DrumPulsePopover: React.FC<DrumPulsePopoverProps> = ({
  anchorRect,
  pulseState,
  bpm,
  hasChords,
  onUpdateState,
  onGenerateSingle,
  onGenerateArrangement,
  onClose
}) => {
  const popoverRef = useRef<HTMLDivElement>(null);
  const padRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const rafMoveRef = useRef<number>(0);
  const pendingCoordsRef = useRef<{ syncopation: number; density: number } | null>(null);
  const latestStateRef = useRef(pulseState);
  latestStateRef.current = pulseState;

  // Pre-calentar el chunk lazy al abrir el módulo para latencia 0ms al arrastrar el Pad XY
  useEffect(() => {
    loadPulseEngine();
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        const el = e.target as HTMLElement;
        if (!el.closest('.pulse-toolbar-group')) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('mousedown', handleDown);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('mousedown', handleDown);
    };
  }, [onClose]);

  const activeGenreMeta = GENRE_CHIPS.find((g) => g.id === pulseState.genre) || GENRE_CHIPS[0];

  const computeXYFromPointer = useCallback((clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / Math.max(1, rect.height)));
    return {
      syncopation: Number(x.toFixed(3)),
      density: Number(y.toFixed(3))
    };
  }, []);

  const handlePadPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;

    const coords = computeXYFromPointer(e.clientX, e.clientY);
    if (!coords) return;

    // Registrar un único paso de Undo para todo el gesto de arrastre en el Pad XY
    const next: PulseState = { ...latestStateRef.current, ...coords };
    onUpdateState(next);
    onGenerateSingle(next, false);
    useSongStore.temporal.getState().pause();
  };

  const handlePadPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const coords = computeXYFromPointer(e.clientX, e.clientY);
    if (!coords) return;
    pendingCoordsRef.current = coords;
    if (rafMoveRef.current) return;
    rafMoveRef.current = requestAnimationFrame(() => {
      rafMoveRef.current = 0;
      const latestCoords = pendingCoordsRef.current;
      if (!latestCoords) return;
      pendingCoordsRef.current = null;
      const next: PulseState = { ...latestStateRef.current, ...latestCoords };
      onUpdateState(next);
      onGenerateSingle(next, false);
    });
  };

  const handlePadPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (rafMoveRef.current) {
      cancelAnimationFrame(rafMoveRef.current);
      rafMoveRef.current = 0;
    }
    const pending = pendingCoordsRef.current;
    if (pending) {
      pendingCoordsRef.current = null;
      const next: PulseState = { ...latestStateRef.current, ...pending };
      onUpdateState(next);
      onGenerateSingle(next, false);
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if pointer already released
    }
    useSongStore.temporal.getState().resume();
  };

  useEffect(() => {
    return () => {
      if (rafMoveRef.current) cancelAnimationFrame(rafMoveRef.current);
    };
  }, []);

  const POPOVER_W = 244;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const left = Math.max(10, Math.min(vw - POPOVER_W - 10, anchorRect.left));
  const top = anchorRect.bottom + 8;

  const puckLeftPct = `${(pulseState.syncopation * 100).toFixed(1)}%`;
  const puckTopPct = `${((1 - pulseState.density) * 100).toFixed(1)}%`;

  return (
    <div
      ref={popoverRef}
      className="drum-pulse-popover"
      style={{
        left: `${left}px`,
        top: `${top}px`,
        width: `${POPOVER_W}px`,
        '--pulse-accent': activeGenreMeta.color
      } as React.CSSProperties}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Cabecera minimalista */}
      <div className="pulse-popover-header">
        <span className="pulse-brand-dot" style={{ backgroundColor: activeGenreMeta.color }} />
        <span className="pulse-brand-tag">PULSE</span>
        <button type="button" className="bridge-icon-btn close" onClick={onClose} aria-label="Cerrar">
          <X size={12} />
        </button>
      </div>

      {/* 9 chips LED de ADN rítmico */}
      <div className="pulse-genre-grid">
        {GENRE_CHIPS.map((g) => {
          const isActive = pulseState.genre === g.id;
          const isBpmMatch = bpm >= g.bpmMin && bpm <= g.bpmMax;
          return (
            <button
              key={g.id}
              type="button"
              className={`pulse-genre-chip ${isActive ? 'active' : ''}`}
              style={{ '--chip-color': g.color } as React.CSSProperties}
              onClick={() => {
                const next: PulseState = { ...pulseState, genre: g.id };
                onUpdateState(next);
                onGenerateSingle(next, true);
              }}
            >
              {isBpmMatch && <span className="pulse-bpm-pip" />}
              <span>{g.label}</span>
            </button>
          );
        })}
      </div>

      {/* Pad XY Osciloscopio CRT (X = Síncopa, Y = Densidad) */}
      <div
        ref={padRef}
        className="pulse-xy-pad"
        onPointerDown={handlePadPointerDown}
        onPointerMove={handlePadPointerMove}
        onPointerUp={handlePadPointerUp}
        onPointerCancel={handlePadPointerUp}
      >
        <svg className="pulse-xy-grid" viewBox="0 0 200 130" preserveAspectRatio="none" aria-hidden="true">
          {/* Cuadrícula CRT */}
          <line x1="50" y1="0" x2="50" y2="130" stroke="rgba(255,255,255,0.06)" strokeWidth="1" strokeDasharray="2 3" />
          <line x1="100" y1="0" x2="100" y2="130" stroke="rgba(255,255,255,0.11)" strokeWidth="1" />
          <line x1="150" y1="0" x2="150" y2="130" stroke="rgba(255,255,255,0.06)" strokeWidth="1" strokeDasharray="2 3" />
          <line x1="0" y1="32.5" x2="200" y2="32.5" stroke="rgba(255,255,255,0.06)" strokeWidth="1" strokeDasharray="2 3" />
          <line x1="0" y1="65" x2="200" y2="65" stroke="rgba(255,255,255,0.11)" strokeWidth="1" />
          <line x1="0" y1="97.5" x2="200" y2="97.5" stroke="rgba(255,255,255,0.06)" strokeWidth="1" strokeDasharray="2 3" />
          {/* Retícula dinámica siguiendo el punto */}
          <line
            x1={pulseState.syncopation * 200}
            y1="0"
            x2={pulseState.syncopation * 200}
            y2="130"
            stroke="var(--pulse-accent)"
            strokeOpacity="0.32"
            strokeWidth="1"
          />
          <line
            x1="0"
            y1={(1 - pulseState.density) * 130}
            x2="200"
            y2={(1 - pulseState.density) * 130}
            stroke="var(--pulse-accent)"
            strokeOpacity="0.32"
            strokeWidth="1"
          />
        </svg>

        {/* Glifos minimalistas de ejes (0 palabras) */}
        <span className="xy-glyph top-left" aria-hidden="true">❖</span>
        <span className="xy-glyph bottom-left" aria-hidden="true">·</span>
        <span className="xy-glyph bottom-center" aria-hidden="true">|||| ⟶ |·||·</span>

        {/* Punto luminoso CRT */}
        <div
          className="pulse-xy-puck"
          style={{ left: puckLeftPct, top: puckTopPct }}
        />
      </div>

      {/* 3 acciones hardware sin párrafos */}
      <div className="pulse-actions-bar">
        <button
          type="button"
          className="pulse-action-btn primary"
          onClick={() => {
            const next: PulseState = { ...pulseState, seed: pulseState.seed + 1 };
            onUpdateState(next);
            onGenerateSingle(next, false);
          }}
          aria-label="Nueva variación"
        >
          <Dices size={14} />
        </button>

        <button
          type="button"
          className={`pulse-action-btn ${pulseState.chordCoupling ? 'active' : ''}`}
          disabled={!hasChords}
          onClick={() => {
            const next: PulseState = { ...pulseState, chordCoupling: !pulseState.chordCoupling };
            onUpdateState(next);
            onGenerateSingle(next, false);
          }}
          aria-label="Acoplar a acordes"
        >
          <Magnet size={14} />
        </button>

        <button
          type="button"
          className="pulse-action-btn arrange"
          onClick={() => onGenerateArrangement(pulseState)}
          aria-label="Arreglo 4x"
        >
          <Layers size={13} />
          <span>4×</span>
        </button>
      </div>
    </div>
  );
};
