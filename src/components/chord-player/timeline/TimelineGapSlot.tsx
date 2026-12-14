/**
 * TimelineGapSlot.tsx
 * Ranura magnética visual sobre espacios vacíos del Timeline Armónico.
 * Cero texto: línea osciloscopio punteada + nodo pulsar que abre el Prisma de Puentes.
 */

import React from 'react';
import { Plus, Sparkles } from 'lucide-react';
import type { TimelineGap } from '../../../core/assistant/types';

interface TimelineGapSlotProps {
  gap: TimelineGap;
  beatWidth: number;
  isActive: boolean;
  isInteractionBlocked: boolean;
  onOpenGap: (gap: TimelineGap, anchorRect: DOMRect) => void;
}

export const TimelineGapSlot: React.FC<TimelineGapSlotProps> = React.memo(({
  gap,
  beatWidth,
  isActive,
  isInteractionBlocked,
  onOpenGap
}) => {
  const isTail = gap.kind === 'tail';
  const rawWidth = gap.durationBeats * beatWidth - 4;
  const width = isTail ? Math.max(38, Math.min(rawWidth, 88)) : Math.max(26, rawWidth);
  const left = gap.startBeat * beatWidth + 2;

  return (
    <div
      className={`timeline-gap-slot ${isTail ? 'tail' : 'bridge'} ${isActive ? 'active' : ''}`}
      style={{
        left: `${left}px`,
        width: `${width}px`,
        pointerEvents: isInteractionBlocked ? 'none' : 'auto'
      }}
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
      }}
      onClick={(e) => {
        e.stopPropagation();
        onOpenGap(gap, e.currentTarget.getBoundingClientRect());
      }}
    >
      {!isTail && <div className="gap-osc-wire" aria-hidden="true" />}
      <button
        type="button"
        className="gap-pulsar-node"
        tabIndex={-1}
        aria-label={isTail ? 'Continuar progresión' : 'Puente armónico'}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          const slotEl = e.currentTarget.parentElement;
          onOpenGap(gap, (slotEl || e.currentTarget).getBoundingClientRect());
        }}
      >
        {isTail ? <Plus size={12} strokeWidth={2.5} /> : <Sparkles size={11} />}
      </button>
    </div>
  );
});
