/**
 * AudioPrismPopover.tsx
 * Oído Prisma visual CRT sobre un clip de audio en TRACKS (0 textos largos, 100% WebWorker lazy):
 * - Mini espectro cromático (12 bins) + 3 píldoras de tonalidad sugerida (hover oye, clic fija)
 * - Armonización Viterbi compás a compás con onda SVG + temperatura + 🎲 + clic para sembrar chordBlocks
 * - Extracción directa: Audio -> Piano Roll (con toggle 🧲 Scale Snap) y Audio -> Drum Sequencer
 */

import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import {
  Dices,
  Flame,
  Grid3X3,
  LayoutGrid,
  Magnet,
  Music,
  Volume2,
  X,
  Check
} from 'lucide-react';
import { loadHarmonyEngine, loadPrismEarEngine } from '../../core/assistant/loaders';
import { inferCategoryFromChannel } from '../../constants/drumKits';
import { useSongStore } from '../../store/songStore';
import { useShallow } from 'zustand/react/shallow';
import { toneEngine } from '../../audio/toneEngine';
import { generateId } from '../../utils/idGenerator';
import type { AudioClip, DrumStep, MelodyNote, NoteClass, ScaleType } from '../../utils/typeDefinitions';
import type { AudioPrismAnalysis, BridgeOption, KeySuggestion } from '../../core/assistant/types';

interface AudioPrismPopoverProps {
  clip: AudioClip;
  anchorRect: DOMRect;
  onClose: () => void;
}

export const AudioPrismPopover: React.FC<AudioPrismPopoverProps> = ({
  clip,
  anchorRect,
  onClose
}) => {
  const {
    bpm,
    timeSignature,
    key: projectKey,
    scale: projectScale,
    harmonicTemperature,
    setHarmonicTemperature,
    setKey,
    setScale,
    addChordBlocksBatch,
    addPianoRollTrack,
    setTrackNotes,
    drumChannels,
    currentDrumPatternEdit,
    patternLengths,
    applyGeneratedDrumPattern
  } = useSongStore(
    useShallow((s) => ({
      bpm: s.bpm || 120,
      timeSignature: s.timeSignature || '4/4',
      key: s.key,
      scale: s.scale,
      harmonicTemperature: s.harmonicTemperature,
      setHarmonicTemperature: s.setHarmonicTemperature,
      setKey: s.setKey,
      setScale: s.setScale,
      addChordBlocksBatch: s.addChordBlocksBatch,
      addPianoRollTrack: s.addPianoRollTrack,
      setTrackNotes: s.setTrackNotes,
      drumChannels: s.drumChannels || [],
      currentDrumPatternEdit: s.currentDrumPatternEdit,
      patternLengths: s.patternLengths,
      applyGeneratedDrumPattern: s.applyGeneratedDrumPattern
    }))
  );

  const beatsPerMeasure = timeSignature === '3/4' ? 3 : timeSignature === '6/8' ? 6 : 4;
  const popoverRef = useRef<HTMLDivElement>(null);
  const previewTimersRef = useRef<number[]>([]);

  const [isAnalyzing, setIsAnalyzing] = useState(true);
  const [analysis, setAnalysis] = useState<AudioPrismAnalysis | null>(null);
  const [selectedKeyChoice, setSelectedKeyChoice] = useState<{ key: NoteClass; scale: ScaleType } | null>(null);
  const [seed, setSeed] = useState(0);
  const [harmonyOption, setHarmonyOption] = useState<BridgeOption | null>(null);
  const [auditionIdx, setAuditionIdx] = useState<number | null>(null);
  const [snapToScale, setSnapToScale] = useState(true);
  const [busyAction, setBusyAction] = useState<'notes' | 'drums' | null>(null);
  const [doneFlash, setDoneFlash] = useState<'chords' | 'notes' | 'drums' | null>(null);

  const stopPreview = useCallback(() => {
    for (const id of previewTimersRef.current) window.clearTimeout(id);
    previewTimersRef.current = [];
    toneEngine.playChordPreviewStop();
    setAuditionIdx(null);
  }, []);

  // 1. Análisis espectral en WebWorker al abrir
  useEffect(() => {
    let cancelled = false;
    setIsAnalyzing(true);
    setAnalysis(null);
    setHarmonyOption(null);

    loadPrismEarEngine()
      .then((engine) => engine.analyzeClipWithPrism(clip, bpm, beatsPerMeasure))
      .then((res) => {
        if (cancelled) return;
        setAnalysis(res);
        if (res && res.keys.length > 0) {
          setSelectedKeyChoice({ key: res.keys[0].key, scale: res.keys[0].scale });
        } else {
          setSelectedKeyChoice({ key: projectKey, scale: projectScale });
        }
        setIsAnalyzing(false);
      })
      .catch(() => {
        if (!cancelled) setIsAnalyzing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [clip, bpm, beatsPerMeasure, projectKey, projectScale]);

  // 2. Armonización Viterbi instantánea al cambiar tonalidad elegida, temperatura o seed
  useEffect(() => {
    if (!analysis || analysis.barWindows.length === 0) return;
    const activeKey = selectedKeyChoice?.key || projectKey;
    const activeScale = selectedKeyChoice?.scale || projectScale;

    let cancelled = false;
    loadHarmonyEngine().then((engine) => {
      if (cancelled) return;
      const opt = engine.harmonizeTimelineWindows({
        windows: analysis.barWindows,
        key: activeKey,
        scale: activeScale,
        temperature: harmonicTemperature,
        seed
      });
      setHarmonyOption(opt);
    });
    return () => {
      cancelled = true;
    };
  }, [analysis, selectedKeyChoice, projectKey, projectScale, harmonicTemperature, seed]);

  // Cierre con Esc o clic fuera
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

  const flashSuccess = (tag: 'chords' | 'notes' | 'drums') => {
    setDoneFlash(tag);
    window.setTimeout(() => setDoneFlash((prev) => (prev === tag ? null : prev)), 1100);
  };

  const handleSelectKeyPill = (ks: KeySuggestion) => {
    stopPreview();
    setSelectedKeyChoice({ key: ks.key, scale: ks.scale });
    setKey(ks.key);
    setScale(ks.scale);
  };

  const handlePreviewProgression = useCallback(() => {
    if (!harmonyOption || harmonyOption.chords.length === 0) return;
    stopPreview();
    const previewSlice = harmonyOption.chords.slice(0, 8);
    let elapsed = 0;
    previewSlice.forEach((step, idx) => {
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
  }, [harmonyOption, stopPreview]);

  const handleApplyChords = () => {
    if (!analysis || !harmonyOption || harmonyOption.chords.length === 0) return;
    stopPreview();
    const newBlocks = harmonyOption.chords.map((step, idx) => ({
      chord: step.chord,
      startBeat: analysis.barWindows[idx]?.startBeat ?? clip.startBeat + idx * step.durationBeats,
      durationBeats: step.durationBeats
    }));
    addChordBlocksBatch(newBlocks);
    flashSuccess('chords');
  };

  const handleExtractNotes = async () => {
    if (busyAction) return;
    stopPreview();
    setBusyAction('notes');
    try {
      const engine = await loadPrismEarEngine();
      const activeKey = selectedKeyChoice?.key || projectKey;
      const activeScale = selectedKeyChoice?.scale || projectScale;
      const extracted = await engine.extractClipNotesWithPrism(clip, bpm, {
        snapToScale,
        key: activeKey,
        scale: activeScale
      });
      if (extracted.length > 0) {
        addPianoRollTrack(clip.name ? `${clip.name} · MIDI` : 'Prisma MIDI');
        const createdTrackId = useSongStore.getState().activeTrackId;
        const melodyNotes: MelodyNote[] = extracted.map((n) => ({
          id: generateId('mn'),
          midi: n.midi,
          note: n.note,
          startBeat: n.startBeat,
          durationBeats: n.durationBeats,
          velocity: n.velocity
        }));
        setTrackNotes(createdTrackId, melodyNotes);
        flashSuccess('notes');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleExtractDrums = async () => {
    if (busyAction) return;
    stopPreview();
    setBusyAction('drums');
    try {
      const engine = await loadPrismEarEngine();
      const patLen = (patternLengths && patternLengths[currentDrumPatternEdit]) || 16;
      const drums = await engine.extractClipDrumsWithPrism(clip, bpm, beatsPerMeasure, patLen);
      if (drums) {
        const map: Record<string, DrumStep[]> = {};
        let assignedKick = false;
        let assignedSnare = false;
        let assignedHat = false;
        for (const ch of drumChannels) {
          const cat = inferCategoryFromChannel(ch);
          if (!assignedKick && cat === 'kicks') {
            map[ch.id] = drums.kickSteps;
            assignedKick = true;
          } else if (!assignedSnare && (cat === 'snares' || cat === 'claps')) {
            map[ch.id] = drums.snareSteps;
            assignedSnare = true;
          } else if (!assignedHat && cat === 'hihats_closed') {
            map[ch.id] = drums.hatSteps;
            assignedHat = true;
          }
        }
        if (Object.keys(map).length > 0) {
          applyGeneratedDrumPattern(currentDrumPatternEdit, map);
          flashSuccess('drums');
        }
      }
    } finally {
      setBusyAction(null);
    }
  };

  // Curva SVG de tensión para la armonización propuesta
  const sparkPath = useMemo(() => {
    const curve = harmonyOption?.tensionCurve;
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
  }, [harmonyOption]);

  const POPOVER_W = 328;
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
      {/* Header minimalista */}
      <div className="prism-header">
        <div className="prism-chroma-bars" aria-hidden="true">
          {(analysis?.globalChroma || new Array(12).fill(0.18)).map((v, i) => (
            <span
              key={i}
              className={`prism-chroma-bar ${isAnalyzing ? 'scanning' : ''}`}
              style={{
                height: `${Math.max(18, Math.round(v * 100))}%`,
                animationDelay: `${i * 45}ms`
              }}
            />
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

      {/* Fila 1: 3 píldoras luminosas de Tonalidad Sugerida */}
      <div className="prism-keys-row">
        {isAnalyzing ? (
          <div className="prism-skeleton-row">
            <span className="prism-skeleton-pill" />
            <span className="prism-skeleton-pill" />
            <span className="prism-skeleton-pill" />
          </div>
        ) : (
          (analysis?.keys || []).map((ks) => {
            const isActive =
              (selectedKeyChoice?.key || projectKey) === ks.key &&
              (selectedKeyChoice?.scale || projectScale) === ks.scale;
            return (
              <button
                key={`${ks.key}-${ks.scale}`}
                type="button"
                className={`prism-key-pill ${isActive ? 'active' : ''}`}
                onMouseEnter={() => toneEngine.playChordPreviewStart(ks.tonicChord)}
                onMouseLeave={() => toneEngine.playChordPreviewStop()}
                onClick={() => handleSelectKeyPill(ks)}
              >
                <span className="prism-key-label">{ks.shortLabel}</span>
                <span className="prism-pips" aria-hidden="true">
                  {[1, 2, 3, 4].map((n) => (
                    <span key={n} className={`prism-pip ${n <= ks.pips ? 'on' : ''}`} />
                  ))}
                </span>
              </button>
            );
          })
        )}
      </div>

      {/* Fila 2: Progresión armonizada + onda SVG + 🎲 + Aplicar */}
      {harmonyOption && harmonyOption.chords.length > 0 && (
        <div className="prism-harmony-strip">
          <button
            type="button"
            className={`prism-harmony-preview ${auditionIdx !== null ? 'auditioning' : ''}`}
            onMouseEnter={handlePreviewProgression}
            onMouseLeave={stopPreview}
            onClick={handleApplyChords}
          >
            <svg width={52} height={22} viewBox="0 0 52 22" className="bridge-tension-svg" aria-hidden="true">
              <path
                d={sparkPath}
                fill="none"
                stroke={`var(--role-${harmonyOption.accentRole})`}
                strokeWidth="1.7"
                strokeLinecap="round"
              />
            </svg>
            <div className="prism-chord-rail">
              {harmonyOption.chords.slice(0, 8).map((c, idx) => (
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
            className="bridge-icon-btn"
            onClick={() => setSeed((s) => s + 1)}
            aria-label="Nueva armonización"
          >
            <Dices size={13} />
          </button>
        </div>
      )}

      {/* Fila 3: 3 acciones directas (Acordes · Piano Roll + 🧲 · Drums) */}
      <div className="prism-actions-grid">
        <button
          type="button"
          className={`prism-action-btn chords ${doneFlash === 'chords' ? 'done' : ''}`}
          disabled={isAnalyzing || !harmonyOption}
          onClick={handleApplyChords}
          aria-label="Aplicar acordes"
        >
          {doneFlash === 'chords' ? <Check size={13} /> : <LayoutGrid size={13} />}
        </button>

        <div className="prism-split-action">
          <button
            type="button"
            className={`prism-action-btn notes ${doneFlash === 'notes' ? 'done' : ''}`}
            disabled={isAnalyzing || busyAction !== null}
            onClick={handleExtractNotes}
            aria-label="Extraer a Piano Roll"
          >
            {doneFlash === 'notes' ? <Check size={13} /> : <Music size={13} />}
          </button>
          <button
            type="button"
            className={`prism-snap-btn ${snapToScale ? 'active' : ''}`}
            onClick={() => setSnapToScale((v) => !v)}
            aria-label="Ajustar notas a escala"
          >
            <Magnet size={11} />
          </button>
        </div>

        <button
          type="button"
          className={`prism-action-btn drums ${doneFlash === 'drums' ? 'done' : ''}`}
          disabled={isAnalyzing || busyAction !== null}
          onClick={handleExtractDrums}
          aria-label="Extraer ritmo a Drums"
        >
          {doneFlash === 'drums' ? <Check size={13} /> : <Grid3X3 size={13} />}
        </button>
      </div>
    </div>
  );
};
