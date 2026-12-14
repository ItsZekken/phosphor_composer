import React, { useEffect, useMemo, useState } from 'react';
import { useSongStore } from '../../store/songStore';
import { useShallow } from 'zustand/react/shallow';
import type { ChordSuggestion } from '../../utils/typeDefinitions';
import type { PaletteMode } from '../../store/songStore';
import { toneEngine } from '../../audio/toneEngine';
import { getDiatonicChords, getChromaticDegreePalette } from '../../core/music';
import type { NoteClass, ScaleType } from '../../utils/typeDefinitions';
import { CircleFifthsView } from './CircleFifthsView';
import { CadencesView } from './CadencesView';
import { HarmonicFlowView } from './HarmonicFlowView';
import { ChordBuilderView } from './ChordBuilderView';
import { getChordRole } from './chordRoleUtils';
import { LayoutGrid, GitFork, Sliders, Disc, Music, Plus, Flame } from 'lucide-react';
import { loadHarmonyEngine } from '../../core/assistant/loaders';

// ------- Helpers -------

const ROLE_CONFIG = {
  reposo:       { label: 'Reposo',       color: 'var(--role-reposo)',       glow: 'var(--glow-reposo)' },
  subdominante: { label: 'Subdominante', color: 'var(--role-subdominante)', glow: 'var(--glow-subdominante)' },
  tension:      { label: 'Tensión',      color: 'var(--role-tension)',      glow: 'var(--glow-tension)' },
  spicy:        { label: 'Spicy',        color: 'var(--role-spicy)',        glow: 'var(--glow-spicy)' },
  exotic:       { label: 'Exótico',      color: 'var(--role-exotic)',       glow: 'var(--glow-exotic)' },
};

// Variaciones de acordes para la matriz por grado
const VARIATION_ROWS: { label: string; suffix: string }[] = [
  { label: 'sus2',    suffix: 'sus2' },
  { label: 'sus4',    suffix: 'sus4' },
  { label: 'Tríada',  suffix: '' },
  { label: '7th',     suffix: '7th' },
  { label: 'aug (+)', suffix: 'aug' },
  { label: '6th',     suffix: '6' },
  { label: 'Modal',   suffix: 'modal' },
];

function getVariationSuffix(baseSuffix: string, baseQuality: string): string {
  if (baseSuffix === '') return baseQuality; // Tríada base
  if (baseSuffix === 'sus2') return 'sus2';
  if (baseSuffix === 'sus4') return 'sus4';
  if (baseSuffix === 'aug') return 'aug';
  if (baseSuffix === '6') return baseQuality === 'm' ? 'm6' : '6';
  if (baseSuffix === '7th') {
    if (baseQuality === '') return 'maj7';
    if (baseQuality === 'm') return 'm7';
    if (baseQuality === 'dim') return 'm7b5';
    return 'maj7';
  }
  if (baseSuffix === 'modal') {
    // Intercambio modal: mayor→menor y viceversa
    if (baseQuality === '') return 'm';
    if (baseQuality === 'm') return '';
    return 'dim';
  }
  return baseQuality;
}

const ROLE_RGB = {
  reposo:       '90, 158, 122',
  subdominante: '80, 114, 168',
  tension:      '176, 144, 64',
  spicy:        '160, 80, 128',
  exotic:       '112, 96, 176',
};

interface ChordCardProps {
  chord: string;
  probability?: number;
  tier?: 1 | 2 | 3;
  role: 'reposo' | 'tension' | 'subdominante' | 'spicy' | 'exotic';
  small?: boolean;
  onQuickAppend?: (chord: string) => void;
}

const ChordCard: React.FC<ChordCardProps> = ({
  chord,
  probability = 0,
  tier = 1,
  role,
  small,
  onQuickAppend
}) => {
  const draggingChord = useSongStore(state => state.draggingChord);
  const setDraggingChord = useSongStore(state => state.setDraggingChord);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return; // solo click izquierdo
    if (e.shiftKey && onQuickAppend) {
      e.preventDefault();
      e.stopPropagation();
      onQuickAppend(chord);
      return;
    }
    toneEngine.playChordPreviewStart(chord);
    setDraggingChord(chord);
  };

  const handleMouseEnter = (e: React.MouseEvent) => {
    // Si el botón izquierdo está presionado (deslizando click)
    if (e.buttons === 1) {
      // Solo actualizamos las notas activas; el loop del patrón continúa sin reiniciarse
      toneEngine.playChordPreviewStart(chord);
      if (!draggingChord) {
        setDraggingChord(chord);
      }
    }
  };

  const rgb = ROLE_RGB[role];
  const isFocal = tier === 3 || probability >= 0.62;
  const isWarm = tier === 2 || probability >= 0.36;

  // Campo magnético visual: luminosidad, elevación y aura CRT sin porcentajes
  const cardStyle: React.CSSProperties = {
    backgroundColor: `rgba(${rgb}, ${0.06 + probability * 0.56})`,
    borderColor: isFocal
      ? `rgba(${rgb}, 0.92)`
      : `rgba(${rgb}, ${0.14 + probability * 0.55})`,
    boxShadow: isFocal
      ? `0 0 14px rgba(${rgb}, 0.48), inset 0 0 8px rgba(${rgb}, 0.25)`
      : isWarm
        ? `0 0 7px rgba(${rgb}, ${probability * 0.28})`
        : 'none',
    opacity: probability > 0 ? Math.min(1, 0.52 + probability * 0.54) : 0.78,
    color: '#F3F4F6'
  };

  const handleTouchStart = () => {
    toneEngine.playChordPreviewStart(chord);
    setDraggingChord(chord);
    if (window.__initialDragChordRef) {
      window.__initialDragChordRef.current = chord;
    }
  };

  return (
    <div
      className={`chord-card-matrix ${role} ${small ? 'small' : ''} ${isFocal ? 'magnetic-focal' : ''}`}
      data-chord={chord}
      style={cardStyle}
      onMouseDown={handleMouseDown}
      onMouseEnter={handleMouseEnter}
      onTouchStart={handleTouchStart}
    >
      {isFocal && <span className="chord-magnetic-pip" style={{ backgroundColor: `rgb(${rgb})` }} />}
      {onQuickAppend && (
        <button
          type="button"
          className="chord-card-quick-add"
          onMouseDown={(e) => {
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.stopPropagation();
            onQuickAppend(chord);
          }}
          aria-label={`Añadir ${chord}`}
        >
          <Plus size={10} strokeWidth={2.5} />
        </button>
      )}
      <span className="chord-matrix-name">{chord}</span>
      {probability > 0.14 && (
        <span
          className="chord-magnetic-bar"
          style={{
            width: `${Math.round(Math.min(1, probability) * 86)}%`,
            backgroundColor: `rgba(${rgb}, ${isFocal ? 0.95 : 0.65})`
          }}
        />
      )}
    </div>
  );
};

// Declaro ref global accesible por los ChordCard y ChordPalette
declare global {
  interface Window {
    __initialDragChordRef?: React.MutableRefObject<string | null>;
  }
}

// ------- Matrix View (Desktop) -------

interface MatrixViewProps {
  key_: NoteClass;
  scale: ScaleType;
  suggestions: ChordSuggestion[];
  onQuickAppend: (chord: string) => void;
}

const MatrixView: React.FC<MatrixViewProps> = ({
  key_,
  scale,
  suggestions,
  onQuickAppend
}) => {
  const matrixMode = useSongStore(state => state.matrixMode);
  const setMatrixMode = useSongStore(state => state.setMatrixMode);

  const columns = useMemo(() => {
    if (matrixMode === 'chromatic') {
      const chromatic = getChromaticDegreePalette(key_);
      return chromatic.map(c => ({
        degree: c.degree,
        baseChord: c.root,
        root: c.root,
        quality: ''
      }));
    } else {
      const diatonic = getDiatonicChords(key_, scale);
      const ROMAN_DEGREES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
      return diatonic.map((baseChord, idx) => {
        const m = baseChord.match(/^([A-G]#?)(m|dim|aug)?$/);
        return {
          degree: ROMAN_DEGREES[idx],
          baseChord,
          root: m ? m[1] : baseChord,
          quality: m ? (m[2] || '') : ''
        };
      });
    }
  }, [key_, scale, matrixMode]);

  const sugMap = useMemo(() => {
    const m: Record<string, { prob: number; tier?: 1 | 2 | 3 }> = {};
    suggestions.forEach(s => { m[s.chord] = { prob: s.probability, tier: s.tier }; });
    return m;
  }, [suggestions]);

  const rows = VARIATION_ROWS;

  return (
    <div className="matrix-view">
      <div className="matrix-controls-bar">
        <div className="matrix-mode-pills">
          <button
            type="button"
            className={`matrix-mode-pill ${matrixMode === 'diatonic' ? 'active' : ''}`}
            onClick={() => setMatrixMode('diatonic')}
            title="Mostrar los 7 grados diatónicos de la escala"
          >
            Diatónico (7)
          </button>
          <button
            type="button"
            className={`matrix-mode-pill ${matrixMode === 'chromatic' ? 'active' : ''}`}
            onClick={() => setMatrixMode('chromatic')}
            title="Mostrar los 12 grados cromáticos completos de la tonalidad"
          >
            Cromático (12)
          </button>
        </div>
      </div>

      <div className="matrix-grid" style={{ 
        gridTemplateColumns: `80px repeat(${columns.length}, 1fr)`,
        gridTemplateRows: `auto repeat(${rows.length}, 1fr)`
      }}>
        <div className="matrix-row-label" />
        {columns.map((col, idx) => (
          <div key={idx} className="matrix-degree-header">
            {col.degree}
          </div>
        ))}

        {rows.map((row) => (
          <React.Fragment key={row.suffix}>
            <div className="matrix-row-label">{row.label}</div>
            {columns.map((col, colIdx) => {
              const varSuffix = getVariationSuffix(row.suffix, col.quality);
              const chordName = `${col.root}${varSuffix}`;
              const role = getChordRole(chordName, key_, scale);
              const hit = sugMap[chordName];
              return (
                <ChordCard
                  key={`${row.suffix}-${colIdx}`}
                  chord={chordName}
                  probability={hit?.prob}
                  tier={hit?.tier}
                  role={role}
                  small={row.suffix !== ''}
                  onQuickAppend={onQuickAppend}
                />
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};

// ------- Transposed Matrix View (Móvil: Grados Verticales, Variaciones Horizontales sin Divisiones) -------

const TransposedMatrixView: React.FC<MatrixViewProps> = ({
  key_,
  scale,
  suggestions,
  onQuickAppend
}) => {
  const matrixMode = useSongStore(state => state.matrixMode);
  const setMatrixMode = useSongStore(state => state.setMatrixMode);

  const columns = useMemo(() => {
    if (matrixMode === 'chromatic') {
      const chromatic = getChromaticDegreePalette(key_);
      return chromatic.map(c => ({
        degree: c.degree,
        baseChord: c.root,
        root: c.root,
        quality: ''
      }));
    } else {
      const diatonic = getDiatonicChords(key_, scale);
      const ROMAN_DEGREES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
      return diatonic.map((baseChord, idx) => {
        const m = baseChord.match(/^([A-G]#?)(m|dim|aug)?$/);
        return {
          degree: ROMAN_DEGREES[idx],
          baseChord,
          root: m ? m[1] : baseChord,
          quality: m ? (m[2] || '') : ''
        };
      });
    }
  }, [key_, scale, matrixMode]);

  const sugMap = useMemo(() => {
    const m: Record<string, { prob: number; tier?: 1 | 2 | 3 }> = {};
    suggestions.forEach(s => { m[s.chord] = { prob: s.probability, tier: s.tier }; });
    return m;
  }, [suggestions]);

  const variations = VARIATION_ROWS;

  return (
    <div className="transposed-matrix-view">
      <div className="matrix-controls-bar mobile">
        <div className="matrix-mode-pills">
          <button
            type="button"
            className={`matrix-mode-pill ${matrixMode === 'diatonic' ? 'active' : ''}`}
            onClick={() => setMatrixMode('diatonic')}
          >
            Diatónico (7)
          </button>
          <button
            type="button"
            className={`matrix-mode-pill ${matrixMode === 'chromatic' ? 'active' : ''}`}
            onClick={() => setMatrixMode('chromatic')}
          >
            Cromático (12)
          </button>
        </div>
      </div>

      <div className="transposed-single-grid">
        <div className="transposed-grid-header-corner" />
        {variations.map((v) => (
          <div key={v.suffix} className="transposed-grid-header-cell">
            {v.label}
          </div>
        ))}

        {columns.map((col, degreeIdx) => (
          <React.Fragment key={degreeIdx}>
            <div className="transposed-grid-degree-label">
              <span className="degree-roman">{col.degree}</span>
              <span className="degree-base">{col.baseChord}</span>
            </div>
            {variations.map((row) => {
              const varSuffix = getVariationSuffix(row.suffix, col.quality);
              const chordName = `${col.root}${varSuffix}`;
              const role = getChordRole(chordName, key_, scale);
              const hit = sugMap[chordName];
              return (
                <ChordCard
                  key={`${degreeIdx}-${row.suffix}`}
                  chord={chordName}
                  probability={hit?.prob}
                  tier={hit?.tier}
                  role={role}
                  small={row.suffix !== ''}
                  onQuickAppend={onQuickAppend}
                />
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};

// ------- Main Component -------

export const ChordPalette: React.FC = () => {
  const {
    key,
    scale,
    selectedChordId,
    chordBlocks,
    tracks,
    channels,
    chordSuggestions,
    setChordSuggestions,
    harmonicTemperature,
    setHarmonicTemperature,
    activeHarmonicGap,
    draggingChord,
    setDraggingChord,
    detectedKey,
    isAutoKey,
    paletteMode,
    setPaletteMode
  } = useSongStore(useShallow(state => ({
    key: state.key,
    scale: state.scale,
    selectedChordId: state.selectedChordId,
    chordBlocks: state.chordBlocks,
    tracks: state.tracks,
    channels: state.channels,
    chordSuggestions: state.chordSuggestions,
    setChordSuggestions: state.setChordSuggestions,
    harmonicTemperature: state.harmonicTemperature,
    setHarmonicTemperature: state.setHarmonicTemperature,
    activeHarmonicGap: state.activeHarmonicGap,
    draggingChord: state.draggingChord,
    setDraggingChord: state.setDraggingChord,
    detectedKey: state.detectedKey,
    isAutoKey: state.isAutoKey,
    paletteMode: state.paletteMode,
    setPaletteMode: state.setPaletteMode,
  })));

  const [isMouseOutside, setIsMouseOutside] = React.useState(false);
  const [mousePos, setMousePos] = React.useState({ x: 0, y: 0 });
  const [touchPos, setTouchPos] = useState<{ x: number; y: number } | null>(null);
  const isPlaying = useSongStore(state => state.isPlaying);
  const matrixMode = useSongStore(state => state.matrixMode);
  const paletteRef = React.useRef<HTMLDivElement | null>(null);

  const sortedChordBlocks = useMemo(() => {
    return [...(chordBlocks || [])].sort((a, b) => a.startBeat - b.startBeat);
  }, [chordBlocks]);

  // Highlight imperativo por RAF + búsqueda binaria O(log N) sin setInterval ni re-renders React
  useEffect(() => {
    const container = paletteRef.current;
    if (!container) return;

    const cardGroups = new Map<string, HTMLElement[]>();
    const cardNodes = container.querySelectorAll<HTMLElement>('.chord-card-matrix[data-chord]');
    cardNodes.forEach((el) => {
      const ch = el.dataset.chord;
      if (!ch) return;
      let list = cardGroups.get(ch);
      if (!list) {
        list = [];
        cardGroups.set(ch, list);
      }
      list.push(el);
    });

    let activeChord: string | null = null;
    const setHighlight = (nextChord: string | null) => {
      if (nextChord === activeChord) return;
      if (activeChord) {
        const prevEls = cardGroups.get(activeChord);
        if (prevEls) {
          for (let i = 0; i < prevEls.length; i++) prevEls[i].classList.remove('playing-match');
        }
      }
      activeChord = nextChord;
      if (activeChord) {
        const nextEls = cardGroups.get(activeChord);
        if (nextEls) {
          for (let i = 0; i < nextEls.length; i++) nextEls[i].classList.add('playing-match');
        }
      }
    };

    if (!isPlaying || paletteMode !== 'matrix' || sortedChordBlocks.length === 0) {
      setHighlight(null);
      return;
    }

    let animId = 0;
    const findChordAtBeat = (beat: number): string | null => {
      const blocks = sortedChordBlocks;
      let lo = 0;
      let hi = blocks.length - 1;
      let candidateIdx = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        if (blocks[mid].startBeat <= beat) {
          candidateIdx = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      if (candidateIdx >= 0) {
        const blk = blocks[candidateIdx];
        if (beat >= blk.startBeat && beat < blk.startBeat + blk.durationBeats) {
          return blk.chord;
        }
      }
      return null;
    };

    const tick = () => {
      const beat = toneEngine.getLiveBeat();
      setHighlight(findChordAtBeat(beat));
      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(animId);
      setHighlight(null);
    };
  }, [isPlaying, paletteMode, matrixMode, key, scale, sortedChordBlocks]);

  const handleQuickAppend = React.useCallback((chord: string) => {
    const state = useSongStore.getState();
    const blocks = state.chordBlocks || [];
    const beatsPerMeasure = state.timeSignature === '3/4' ? 3 : state.timeSignature === '6/8' ? 6 : 4;
    const sorted = [...blocks].sort((a, b) => a.startBeat - b.startBeat);
    const lastBlock = sorted[sorted.length - 1];
    const nextBeat = lastBlock ? lastBlock.startBeat + lastBlock.durationBeats : 0;
    const duration = lastBlock ? lastBlock.durationBeats : beatsPerMeasure;
    state.addChordBlock(chord, nextBeat, duration);
    toneEngine.playChordPreview(chord, state.chordOctaveShift || 0);
  }, []);

  const lastHoveredTouchChordRef = React.useRef<string | null>(null);
  const initialDragChordRef = React.useRef<string | null>(null);
  window.__initialDragChordRef = initialDragChordRef;

  // Motor armónico lazy: polariza la paleta en tiempo real según contexto, hueco activo, melodía y temperatura
  useEffect(() => {
    let cancelled = false;
    const rafId = requestAnimationFrame(() => {
      loadHarmonyEngine().then((engine) => {
        if (cancelled) return;
        const field = engine.computeMagneticField({
          key,
          scale,
          chordBlocks,
          selectedChordId,
          activeGap: activeHarmonicGap,
          tracks,
          channels,
          temperature: harmonicTemperature
        });
        setChordSuggestions(field);
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [
    key,
    scale,
    chordBlocks,
    selectedChordId,
    activeHarmonicGap,
    tracks,
    channels,
    harmonicTemperature,
    setChordSuggestions
  ]);

  // Listener global de ratón y táctil para seguir movimiento y manejar drop
  useEffect(() => {
    const handleGlobalMouseMove = (e: MouseEvent) => {
      if (draggingChord) {
        setMousePos({ x: e.clientX, y: e.clientY });
      }
    };

    const handleGlobalMouseUp = () => {
      if (draggingChord) {
        toneEngine.playChordPreviewStop(draggingChord);
        setDraggingChord(null);
        setIsMouseOutside(false);
        initialDragChordRef.current = null;
      }
    };

    const handleGlobalTouchMove = (e: TouchEvent) => {
      const state = useSongStore.getState();
      if (!state.draggingChord) return;
      if (e.touches.length !== 1) return;

      const touch = e.touches[0];
      const currentEl = document.elementFromPoint(touch.clientX, touch.clientY);
      if (!currentEl) return;

      const cardEl = currentEl.closest('[data-chord]') as HTMLElement | null;
      const paletteEl = currentEl.closest('.chord-palette');

      if (paletteEl && cardEl) {
        // DENTRO de la paleta: Deslizar entre acordes y hacerlos sonar en tiempo real
        const hoveredChord = cardEl.getAttribute('data-chord');
        if (hoveredChord && hoveredChord !== lastHoveredTouchChordRef.current) {
          lastHoveredTouchChordRef.current = hoveredChord;
          state.setDraggingChord(hoveredChord);
          toneEngine.playChordPreviewStart(hoveredChord);
        }
        setTouchPos(null);
        setIsMouseOutside(false);
        e.preventDefault();
      } else {
        // FUERA de la paleta: Arrastrar hacia la línea de tiempo (mostrar fantasma)
        lastHoveredTouchChordRef.current = null;
        setTouchPos({ x: touch.clientX, y: touch.clientY });
        setIsMouseOutside(true);
        e.preventDefault();
      }
    };

    const handleGlobalTouchEnd = (e: TouchEvent) => {
      const state = useSongStore.getState();
      const initialChord = initialDragChordRef.current || state.draggingChord;
      if (!initialChord) return;

      if (e.changedTouches.length === 1) {
        const touch = e.changedTouches[0];
        const dropEl = document.elementFromPoint(touch.clientX, touch.clientY);
        const timelineViewport = dropEl?.closest('.timeline-viewport') || dropEl?.closest('.timeline-section') || dropEl?.closest('.timeline-canvas');
        
        if (timelineViewport) {
          const canvasEl = document.querySelector('.timeline-canvas');
          if (canvasEl) {
            const rect = canvasEl.getBoundingClientRect();
            const dropX = touch.clientX - rect.left;
            const dropBeat = Math.max(0, Math.round(dropX / 40));
            state.addChordBlock(initialChord, dropBeat, 4);
          }
        }
      }

      toneEngine.playChordPreviewStop();
      state.setDraggingChord(null);
      setIsMouseOutside(false);
      setTouchPos(null);
      lastHoveredTouchChordRef.current = null;
      initialDragChordRef.current = null;
    };

    window.addEventListener('mousemove', handleGlobalMouseMove);
    window.addEventListener('mouseup', handleGlobalMouseUp);
    window.addEventListener('touchmove', handleGlobalTouchMove, { passive: false });
    window.addEventListener('touchend', handleGlobalTouchEnd);

    return () => {
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      window.removeEventListener('mouseup', handleGlobalMouseUp);
      window.removeEventListener('touchmove', handleGlobalTouchMove);
      window.removeEventListener('touchend', handleGlobalTouchEnd);
    };
  }, [draggingChord, setDraggingChord]);

  const paletteModes: { id: PaletteMode; label: string; icon: React.ReactNode }[] = [
    { id: 'matrix',   label: 'Matriz',      icon: <LayoutGrid size={13} /> },
    { id: 'alchemy',  label: 'Alquimia',    icon: <GitFork size={13} /> },
    { id: 'builder',  label: 'Constructor', icon: <Sliders size={13} /> },
    { id: 'fifths',   label: 'Quintas',     icon: <Disc size={13} /> },
    { id: 'cadences', label: 'Cadencias',   icon: <Music size={13} /> },
  ];

  const activeGhostChord = initialDragChordRef.current || draggingChord;

  return (
    <div 
      ref={paletteRef}
      className="chord-palette"
      onMouseLeave={() => {
        if (draggingChord) {
          setIsMouseOutside(true);
        }
      }}
      onMouseEnter={() => {
        setIsMouseOutside(false);
      }}
    >
      <div className="palette-header">
        <div className="palette-title-row">
          <h2 className="palette-title">
            Acordes{' '}
            {isAutoKey && detectedKey ? (
              <span className="palette-key-badge">{detectedKey}</span>
            ) : (
              <span className="palette-key-badge manual">{key} {scale}</span>
            )}
            {activeHarmonicGap && (
              <span className="palette-gap-focus-pill">
                {activeHarmonicGap.leftChord || '·'}
                <span className="gap-focus-dots" />
                {activeHarmonicGap.rightChord || '→'}
              </span>
            )}
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {/* Dial cromático de Temperatura Armónica (0 = puro, 1 = fosforescente) */}
            <div className="harmonic-temp-control" aria-label="Temperatura armónica">
              <Flame
                size={13}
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
                className="harmonic-temp-slider"
                min={0}
                max={1}
                step={0.02}
                value={harmonicTemperature}
                onChange={(e) => setHarmonicTemperature(parseFloat(e.target.value))}
                aria-label="Temperatura armónica"
              />
            </div>

            {/* Selector de vista */}
            <div className="palette-mode-tabs">
              {paletteModes.map(m => (
                <button
                  key={m.id}
                  className={`palette-mode-tab ${paletteMode === m.id ? 'active' : ''}`}
                  onClick={() => setPaletteMode(m.id)}
                  title={m.label}
                >
                  <span className="tab-icon">{m.icon}</span>
                  <span className="tab-label">{m.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="palette-body-wrap">
        {paletteMode === 'matrix' && (
          <>
            <div className="desktop-matrix-container">
              <MatrixView
                key_={key}
                scale={scale}
                suggestions={chordSuggestions}
                onQuickAppend={handleQuickAppend}
              />
            </div>
            <div className="mobile-transposed-matrix-container">
              <TransposedMatrixView
                key_={key}
                scale={scale}
                suggestions={chordSuggestions}
                onQuickAppend={handleQuickAppend}
              />
            </div>
          </>
        )}
        {paletteMode === 'alchemy' && (
          <HarmonicFlowView currentKey={key} scale={scale} />
        )}
        {paletteMode === 'builder' && (
          <ChordBuilderView currentKey={key} />
        )}
        {paletteMode === 'fifths' && (
          <CircleFifthsView currentKey={key} scale={scale} suggestions={chordSuggestions} />
        )}
        {paletteMode === 'cadences' && (
          <CadencesView currentKey={key} scale={scale} suggestions={chordSuggestions} />
        )}
      </div>

      {/* Leyenda de colores */}
      <div className="palette-legend">
        {Object.entries(ROLE_CONFIG).map(([role, conf]) => (
          <div key={role} className={`legend-item ${role}`}>
            <span className="legend-dot" style={{ background: conf.color }} />
            <span className="legend-label">{conf.label}</span>
          </div>
        ))}
      </div>

      {/* Fantasma visual flotante de arrastre */}
      {draggingChord && (isMouseOutside || touchPos) && activeGhostChord && (
        <div 
          className="virtual-drag-ghost"
          style={{
            position: 'fixed',
            left: (touchPos ? touchPos.x : mousePos.x) + 12,
            top: (touchPos ? touchPos.y : mousePos.y) + 12,
            pointerEvents: 'none',
            zIndex: 9999,
            background: 'var(--accent)',
            border: '1px solid rgba(255,255,255,0.25)',
            color: '#000',
            padding: '6px 12px',
            borderRadius: '4px',
            fontWeight: 'bold',
            boxShadow: '0 4px 15px rgba(0,0,0,0.6)',
            fontSize: '0.85rem',
            transform: 'translate(-50%, -50%)'
          }}
        >
          {activeGhostChord}
        </div>
      )}
    </div>
  );
};
