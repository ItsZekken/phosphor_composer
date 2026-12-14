/**
 * ScaleFinderSection.tsx
 * Tonalidades sugeridas ponderadas en PIANO ROLL (3 píldoras luminosas con pre-escucha, 0 textos largos).
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Triangle } from 'lucide-react';
import type { MelodyNote, NoteClass, ScaleType } from '../../utils/typeDefinitions';
import type { KeySuggestion } from '../../core/assistant/types';
import { loadHarmonyEngine } from '../../core/assistant/loaders';
import { toneEngine } from '../../audio/toneEngine';

interface ScaleFinderSectionProps {
  selectedNoteIds: string[];
  melodyNotes: MelodyNote[];
  currentKey: NoteClass;
  currentScale: ScaleType;
  onSelectScale: (key: NoteClass, scale: ScaleType) => void;
}

export const ScaleFinderSection: React.FC<ScaleFinderSectionProps> = ({
  selectedNoteIds,
  melodyNotes,
  currentKey,
  currentScale,
  onSelectScale
}) => {
  const targetNotes = useMemo(() => {
    if (selectedNoteIds.length > 0) {
      const sel = new Set(selectedNoteIds);
      const filtered = melodyNotes.filter((n) => sel.has(n.id) && !n.muted);
      if (filtered.length > 0) return filtered;
    }
    return melodyNotes.filter((n) => !n.muted);
  }, [melodyNotes, selectedNoteIds]);

  const [suggestions, setSuggestions] = useState<KeySuggestion[]>([]);

  useEffect(() => {
    if (targetNotes.length === 0) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    loadHarmonyEngine().then((engine) => {
      if (cancelled) return;
      setSuggestions(engine.detectWeightedKeysFromNotes(targetNotes, 3));
    });
    return () => {
      cancelled = true;
    };
  }, [targetNotes]);

  return (
    <div
      className="scale-finder-section"
      onMouseLeave={() => toneEngine.playChordPreviewStop()}
    >
      <div className="scale-finder-header">
        <Triangle size={11} />
        <span>TONALIDAD</span>
      </div>

      {suggestions.length === 0 ? (
        <div className="prism-empty-dots" aria-hidden="true">
          <span className="prism-pip" />
          <span className="prism-pip" />
          <span className="prism-pip" />
        </div>
      ) : (
        <div className="prism-keys-row compact">
          {suggestions.map((ks) => {
            const isCurrent = ks.key === currentKey && ks.scale === currentScale;
            return (
              <button
                key={`${ks.key}-${ks.scale}`}
                type="button"
                className={`prism-key-pill ${isCurrent ? 'active' : ''}`}
                onMouseEnter={() => toneEngine.playChordPreviewStart(ks.tonicChord)}
                onMouseLeave={() => toneEngine.playChordPreviewStop()}
                onClick={() => {
                  toneEngine.playChordPreviewStop();
                  onSelectScale(ks.key, ks.scale);
                }}
              >
                <span className="prism-key-label">{ks.shortLabel}</span>
                <span className="prism-pips" aria-hidden="true">
                  {[1, 2, 3, 4].map((n) => (
                    <span key={n} className={`prism-pip ${n <= ks.pips ? 'on' : ''}`} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
