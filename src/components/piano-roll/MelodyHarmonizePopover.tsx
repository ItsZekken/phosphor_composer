/**
 * MelodyHarmonizePopover.tsx
 * Prisma visual CRT en PIANO ROLL (0 texto explicativo, carga lazy de harmonyEngine):
 * - 3 píldoras luminosas de tonalidad ponderada (hover oye tónica, clic fija tonalidad global)
 * - Armonización Viterbi de la melodía (o selección activa) con curva SVG, densidad (1 o 2 acordes/compás),
 *   dial cromático de Temperatura y 🎲 para mutar. Hover = pre-escucha, 1 clic = aplica chordBlocks.
 */

import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { Check, Dices, Flame, LayoutGrid, Volume2, X } from 'lucide-react';
import { loadHarmonyEngine } from '../../core/assistant/loaders';
import { useSongStore } from '../../store/songStore';
import { useShallow } from 'zustand/react/shallow';
import { toneEngine } from '../../audio/toneEngine';
import type { MelodyNote, NoteClass, ScaleType } from '../../utils/typeDefinitions';
import type { BridgeOption, KeySuggestion } from '../../core/assistant/types';

interface MelodyHarmonizePopoverProps {
  anchorRect: DOMRect;
  melodyNotes: MelodyNote[];
  selectedNoteIds: string[];
  beatsPerMeasure: number;
  onClose: () => void;
}

export const MelodyHarmonizePopover: React.FC<MelodyHarmonizePopoverProps> = ({
  anchorRect,
  melodyNotes,
  selectedNoteIds,
  beatsPerMeasure,
  onClose
}) => {
  const {
    key: projectKey,
    scale: projectScale,
    harmonicTemperature,
    setHarmonicTemperature,
    setKey,
    setScale,
    addChordBlocksBatch
  } = useSongStore(
    useShallow((s) => ({
      key: s.key,
      scale: s.scale,
      harmonicTemperature: s.harmonicTemperature,
      setHarmonicTemperature: s.setHarmonicTemperature,
      setKey: s.setKey,
      setScale: s.setScale,
      addChordBlocksBatch: s.addChordBlocksBatch
    }))
  );

  const targetNotes = useMemo(() => {
    if (selectedNoteIds.length > 0) {
      const sel = new Set(selectedNoteIds);
      const filtered = melodyNotes.filter((n) => sel.has(n.id) && !n.muted);
      if (filtered.length > 0) return filtered;
    }
    return melodyNotes.filter((n) => !n.muted);
  }, [melodyNotes, selectedNoteIds]);

  const popoverRef = useRef<HTMLDivElement>(null);
  const previewTimersRef = useRef<number[]>([]);

  const [keys, setKeys] = useState<KeySuggestion[]>([]);
  const [chosenKey, setChosenKey] = useState<{ key: NoteClass; scale: ScaleType }>({
    key: projectKey,
    scale: projectScale
  });
  const [chordsPerMeasure, setChordsPerMeasure] = useState<1 | 2>(1);
  const [seed, setSeed] = useState(0);
  const [result, setResult] = useState<{ startBeat: number; option: BridgeOption | null }>({
    startBeat: 0,
    option: null
  });
  const [auditionIdx, setAuditionIdx] = useState<number | null>(null);
  const [appliedFlash, setAppliedFlash] = useState(false);

  const stopPreview = useCallback(() => {
    for (const id of previewTimersRef.current) window.clearTimeout(id);
    previewTimersRef.current = [];
    toneEngine.playChordPreviewStop();
    setAuditionIdx(null);
  }, []);

  // 1. Detectar tonalidades ponderadas (lazy)
  useEffect(() => {
    if (targetNotes.length === 0) {
      setKeys([]);
      return;
    }
    let cancelled = false;
    loadHarmonyEngine().then((engine) => {
      if (cancelled) return;
      const detected = engine.detectWeightedKeysFromNotes(targetNotes, 3);
      setKeys(detected);
    });
    return () => {
      cancelled = true;
    };
  }, [targetNotes]);

  // 2. Armonizar melodía compás a compás (lazy)
  useEffect(() => {
    if (targetNotes.length === 0) {
      setResult({ startBeat: 0, option: null });
      return;
    }
    let cancelled = false;
    loadHarmonyEngine().then((engine) => {
      if (cancelled) return;
      const res = engine.harmonizeMelodyNotes({
        notes: targetNotes,
        beatsPerMeasure,
        chordsPerMeasure,
        key: chosenKey.key,
        scale: chosenKey.scale,
        temperature: harmonicTemperature,
        seed
      });
      setResult(res);
    });
    return () => {
      cancelled = true;
    };
  }, [targetNotes, beatsPerMeasure, chordsPerMeasure, chosenKey, harmonicTemperature, seed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopPreview();
        onClose();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        const el = e.target as HTMLElement;
        if (!el.closest('.prism-trigger-btn')) {
          stopPreview();
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
      stopPreview();
    };
  }, [onClose, stopPreview]);

  const handleSelectKey = (ks: KeySuggestion) => {
    stopPreview();
    setChosenKey({ key: ks.key, scale: ks.scale });
    setKey(ks.key);
    setScale(ks.scale);
  };

  const handlePreview = useCallback(() => {
    const opt = result.option;
    if (!opt || opt.chords.length === 0) return;
    stopPreview();
    const slice = opt.chords.slice(0, 8);
    let elapsed = 0;
    slice.forEach((step, idx) => {
      const t = window.setTimeout(() => {
        setAuditionIdx(idx);
        toneEngine.playChordPreviewStart(step.chord);
      }, elapsed);
      previewTimersRef.current.push(t);
      elapsed += 360;
    });
    const endT = window.setTimeout(() => {
      toneEngine.playChordPreviewStop();
      setAuditionIdx(null);
    }, elapsed + 40);
    previewTimersRef.current.push(endT);
  }, [result.option, stopPreview]);

  const handleCommit = () => {
    const opt = result.option;
    if (!opt || opt.chords.length === 0) return;
    stopPreview();
    let cursor = result.startBeat;
    const blocks = opt.chords.map((step) => {
      const b = {
        chord: step.chord,
        startBeat: Number(cursor.toFixed(3)),
        durationBeats: step.durationBeats
      };
      cursor += step.durationBeats;
      return b;
    });
    addChordBlocksBatch(blocks);
    setAppliedFlash(true);
    window.setTimeout(() => setAppliedFlash(false), 1100);
  };

  const sparkPath = useMemo(() => {
    const curve = result.option?.tensionCurve;
    if (!curve || curve.length < 2) return '';
    const w = 52;
    const h = 22;
    const pts = curve.slice(0, 8).map((v, i, arr) => ({
      x: 3 + (i / Math.max(1, arr.length - 1)) * (w - 6),
      y: h - 3 - Math.max(0, Math.min(1, v)) * (h - 6)
    }));
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1];
      const c = pts[i];
      const cx = ((p.x + c.x) / 2).toFixed(1);
      d += ` Q ${cx} ${p.y.toFixed(1)}, ${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
    }
    return d;
  }, [result.option]);

  const POPOVER_W = 326;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const left = Math.max(10, Math.min(vw - POPOVER_W - 10, anchorRect.right - POPOVER_W));
  const top = anchorRect.bottom + 8;

  return (
    <div
      ref={popoverRef}
      className="prism-ear-popover"
      style={{ left: `${left}px`, top: `${top}px`, width: `${POPOVER_W}px` }}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseLeave={stopPreview}
    >
      {/* Cabecera: densidad armónica (1 vs 2/compás) + Temperatura + cerrar */}
      <div className="prism-header">
        <div className="bridge-step-dots" role="group" aria-label="Acordes por compás">
          {([1, 2] as const).map((cnt) => (
            <button
              key={cnt}
              type="button"
              className={`bridge-step-btn ${chordsPerMeasure === cnt ? 'active' : ''}`}
              onClick={() => setChordsPerMeasure(cnt)}
            >
              {Array.from({ length: cnt }).map((_, i) => (
                <span key={i} className="step-dot" />
              ))}
            </button>
          ))}
        </div>

        <div className="prism-header-right">
          <div className="harmonic-temp-control compact">
            <Flame
              size={11}
              className="harmonic-temp-icon"
              style={{
                color:
                  harmonicTemperature < 0.34
                    ? '#5296c4'
                    : harmonicTemperature < 0.68
                      ? '#c29f46'
                      : '#d46ea8'
              }}
            />
            <input
              type="range"
              className="harmonic-temp-slider mini"
              min={0}
              max={1}
              step={0.02}
              value={harmonicTemperature}
              onChange={(e) => setHarmonicTemperature(parseFloat(e.target.value))}
              aria-label="Temperatura armónica"
            />
          </div>

          <button
            type="button"
            className="bridge-icon-btn"
            onClick={() => setSeed((s) => s + 1)}
            disabled={targetNotes.length === 0}
            aria-label="Nueva armonización"
          >
            <Dices size={13} />
          </button>

          <button
            type="button"
            className="bridge-icon-btn close"
            onClick={() => {
              stopPreview();
              onClose();
            }}
            aria-label="Cerrar"
          >
            <X size={12} />
          </button>
        </div>
      </div>

      {/* 3 píldoras de Tonalidad Ponderada */}
      {keys.length > 0 && (
        <div className="prism-keys-row">
          {keys.map((ks) => {
            const isActive = chosenKey.key === ks.key && chosenKey.scale === ks.scale;
            return (
              <button
                key={`${ks.key}-${ks.scale}`}
                type="button"
                className={`prism-key-pill ${isActive ? 'active' : ''}`}
                onMouseEnter={() => toneEngine.playChordPreviewStart(ks.tonicChord)}
                onMouseLeave={() => toneEngine.playChordPreviewStop()}
                onClick={() => handleSelectKey(ks)}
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

      {/* Progresión sugerida + aplicar al timeline armónico */}
      {result.option && result.option.chords.length > 0 ? (
        <div className="prism-harmony-strip">
          <button
            type="button"
            className={`prism-harmony-preview ${auditionIdx !== null ? 'auditioning' : ''}`}
            onMouseEnter={handlePreview}
            onMouseLeave={stopPreview}
            onClick={handleCommit}
          >
            <svg width={52} height={22} viewBox="0 0 52 22" className="bridge-tension-svg" aria-hidden="true">
              <path
                d={sparkPath}
                fill="none"
                stroke={`var(--role-${result.option.accentRole})`}
                strokeWidth="1.7"
                strokeLinecap="round"
              />
            </svg>
            <div className="prism-chord-rail">
              {result.option.chords.slice(0, 8).map((c, idx) => (
                <span
                  key={`${c.chord}-${idx}`}
                  className={`bridge-chord-chip ${c.role} ${auditionIdx === idx ? 'lit' : ''}`}
                >
                  {c.chord}
                  <span
                    className="bridge-chip-bar"
                    style={{ backgroundColor: `var(--role-${c.role})` }}
                  />
                </span>
              ))}
            </div>
            <span className={`bridge-audition-dot ${auditionIdx !== null ? 'on' : ''}`}>
              <Volume2 size={11} />
            </span>
          </button>

          <button
            type="button"
            className={`prism-commit-pill ${appliedFlash ? 'done' : ''}`}
            onClick={handleCommit}
            aria-label="Aplicar progresión"
          >
            {appliedFlash ? <Check size={13} /> : <LayoutGrid size={13} />}
          </button>
        </div>
      ) : (
        <div className="prism-empty-dots" aria-hidden="true">
          <span className="prism-pip" />
          <span className="prism-pip" />
          <span className="prism-pip" />
        </div>
      )}
    </div>
  );
};
