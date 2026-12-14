/**
 * ChordOrbitPopover.tsx
 * Anillo flotante de 6 sustituciones contextuales para un acorde seleccionado (0 texto).
 * Hover = pre-escucha. Clic = reemplaza con 1 Ctrl+Z.
 */

import React, { useEffect, useState, useRef } from 'react';
import { X } from 'lucide-react';
import { loadHarmonyEngine } from '../../../core/assistant/loaders';
import type { OrbitCandidate } from '../../../core/assistant/types';
import type { ChordBlock } from '../../../utils/typeDefinitions';
import { useSongStore } from '../../../store/songStore';
import { useShallow } from 'zustand/react/shallow';
import { toneEngine } from '../../../audio/toneEngine';

interface ChordOrbitPopoverProps {
  block: ChordBlock;
  leftChord: string | null;
  rightChord: string | null;
  anchorRect: DOMRect;
  onReplace: (blockId: string, nextChord: string) => void;
  onClose: () => void;
}

export const ChordOrbitPopover: React.FC<ChordOrbitPopoverProps> = ({
  block,
  leftChord,
  rightChord,
  anchorRect,
  onReplace,
  onClose
}) => {
  const { key, scale, harmonicTemperature, tracks, channels } = useSongStore(
    useShallow((s) => ({
      key: s.key,
      scale: s.scale,
      harmonicTemperature: s.harmonicTemperature,
      tracks: s.tracks,
      channels: s.channels
    }))
  );

  const [candidates, setCandidates] = useState<OrbitCandidate[]>([]);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    loadHarmonyEngine().then((engine) => {
      if (cancelled) return;
      const list = engine.solveChordOrbit({
        chord: block.chord,
        leftChord,
        rightChord,
        startBeat: block.startBeat,
        durationBeats: block.durationBeats,
        key,
        scale,
        temperature: harmonicTemperature,
        tracks,
        channels
      });
      setCandidates(list);
    });
    return () => {
      cancelled = true;
    };
  }, [block, leftChord, rightChord, key, scale, harmonicTemperature, tracks, channels]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        toneEngine.playChordPreviewStop();
        onClose();
      }
    };
    const handleDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        toneEngine.playChordPreviewStop();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('mousedown', handleDown);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('mousedown', handleDown);
      toneEngine.playChordPreviewStop();
    };
  }, [onClose]);

  const POPOVER_W = 248;
  const POPOVER_H = 114;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;

  const centerX = anchorRect.left + anchorRect.width / 2;
  const left = Math.max(12, Math.min(vw - POPOVER_W - 12, centerX - POPOVER_W / 2));
  const preferBelow = anchorRect.bottom + 8 + POPOVER_H <= vh - 12;
  const top = preferBelow ? anchorRect.bottom + 8 : Math.max(12, anchorRect.top - POPOVER_H - 8);

  return (
    <div
      ref={popoverRef}
      className="chord-orbit-popover"
      style={{ left: `${left}px`, top: `${top}px`, width: `${POPOVER_W}px` }}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseLeave={() => toneEngine.playChordPreviewStop()}
    >
      <div className="chord-orbit-top">
        <span className="chord-orbit-center">{block.chord}</span>
        <button
          type="button"
          className="bridge-icon-btn close"
          onClick={() => {
            toneEngine.playChordPreviewStop();
            onClose();
          }}
          aria-label="Cerrar"
        >
          <X size={12} />
        </button>
      </div>

      <div className="chord-orbit-grid">
        {candidates.map((cand) => (
          <button
            key={cand.chord}
            type="button"
            className={`chord-orbit-pill ${cand.role}`}
            style={{ '--orbit-role-color': `var(--role-${cand.role})` } as React.CSSProperties}
            onMouseEnter={() => toneEngine.playChordPreviewStart(cand.chord)}
            onClick={() => {
              toneEngine.playChordPreviewStop();
              onReplace(block.id, cand.chord);
              onClose();
            }}
          >
            <span>{cand.chord}</span>
            <span
              className="orbit-affinity-bar"
              style={{
                width: `${Math.round(Math.max(0.25, cand.affinity) * 100)}%`,
                backgroundColor: `var(--role-${cand.role})`
              }}
            />
          </button>
        ))}
      </div>
    </div>
  );
};
