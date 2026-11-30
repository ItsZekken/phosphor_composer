/**
 * PatternPickerSidebar.tsx
 * Paleta lateral minimalista de 3 pestañas separadas (ACORDES · DRUMS · AUDIO) para el modo SONG 1:1.
 * Sin duplicidades con la toolbar ni con las cabeceras de pista; el panel se abre/cierra desde la toolbar.
 */

import React, { useMemo, useState, useEffect } from 'react';
import {
  AudioWaveform,
  Plus,
  Edit3,
  Copy,
  Trash2,
  Eraser,
  ExternalLink
} from 'lucide-react';
import { useSongStore } from '../../store/songStore';
import { useShallow } from 'zustand/react/shallow';
import { getDiatonicChords, getChordRomanDegree } from '../../core/music';
import { getChordRole } from '../chord-player/chordRoleUtils';
import {
  getBeatsPerMeasure,
  getDrumPatternColor,
  getDrumPatternName
} from '../../core/audio/arrangementResolver';
import { normalizePatternChainToLinear } from '../../utils/typeDefinitions';
import { toneEngine } from '../../audio/toneEngine';
import { PatternMiniPreview } from './PatternMiniPreview';
import { CHORD_DRAG_MIME } from './HarmonyTrackLane';
import { DRUM_PATTERN_DRAG_MIME } from './DrumTrackLane';
import { ContextMenuContainer } from '../ui/ContextMenuContainer';

export const AUDIO_CLIP_DRAG_MIME = 'application/x-phosphor-audio-source';

/** Icono compacto estilo teclado MIDI (reutilizado en clips de melodía) */
export const MidiKeysMiniIcon: React.FC<{ color?: string; size?: number }> = ({
  color = 'currentColor',
  size = 11
}) => (
  <svg
    viewBox="0 0 16 14"
    width={size}
    height={Math.round((size * 14) / 16)}
    fill="none"
    style={{ flexShrink: 0 }}
    aria-hidden="true"
  >
    <rect x="0.75" y="0.75" width="14.5" height="12.5" rx="1.6" stroke={color} strokeWidth="1.3" fill="rgba(0,0,0,0.28)" />
    <rect x="3.5" y="1" width="2.2" height="7" fill={color} />
    <rect x="7.0" y="1" width="2.2" height="7" fill={color} />
    <rect x="10.5" y="1" width="2.2" height="7" fill={color} />
  </svg>
);

interface DrumCtxMenuState {
  x: number;
  y: number;
  patternIndex: number;
}

export const PatternPickerSidebar: React.FC = () => {
  const {
    isPickerOpen,
    pickerTab,
    setPickerTab,
    key,
    scale,
    chordOctaveShift,
    selectedHarmonyBrushChord,
    setSelectedHarmonyBrushChord,
    drumChannels,
    patternLengths,
    drumPatternNames,
    currentDrumPatternEdit,
    setCurrentDrumPatternEdit,
    patternChain,
    audioClips,
    timeSignature,
    addDrumPattern,
    duplicateDrumPattern,
    renameDrumPattern,
    clearDrumPattern,
    removeDrumPattern,
    jumpToDrumEditor,
    setPlaylistTool
  } = useSongStore(
    useShallow((state) => ({
      isPickerOpen: state.isPickerOpen,
      pickerTab: state.pickerTab,
      setPickerTab: state.setPickerTab,
      key: state.key || 'C',
      scale: state.scale || 'major',
      chordOctaveShift: state.chordOctaveShift || 0,
      selectedHarmonyBrushChord: state.selectedHarmonyBrushChord || 'C',
      setSelectedHarmonyBrushChord: state.setSelectedHarmonyBrushChord,
      drumChannels: state.drumChannels || [],
      patternLengths: state.patternLengths || [],
      drumPatternNames: state.drumPatternNames || [],
      currentDrumPatternEdit: state.currentDrumPatternEdit || 0,
      setCurrentDrumPatternEdit: state.setCurrentDrumPatternEdit,
      patternChain: state.patternChain || [],
      audioClips: state.audioClips || [],
      timeSignature: state.timeSignature || '4/4',
      addDrumPattern: state.addDrumPattern,
      duplicateDrumPattern: state.duplicateDrumPattern,
      renameDrumPattern: state.renameDrumPattern,
      clearDrumPattern: state.clearDrumPattern,
      removeDrumPattern: state.removeDrumPattern,
      jumpToDrumEditor: state.jumpToDrumEditor,
      setPlaylistTool: state.setPlaylistTool
    }))
  );

  const [showAllEmptyDrums, setShowAllEmptyDrums] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<DrumCtxMenuState | null>(null);
  const [renamingDrumIdx, setRenamingDrumIdx] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const beatsPerMeasure = getBeatsPerMeasure(timeSignature);
  const totalDrumPatterns = drumChannels[0]?.patterns?.length || 8;
  const diatonicChords = useMemo(() => getDiatonicChords(key, scale), [key, scale]);

  useEffect(() => {
    if (!ctxMenu) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.picker-context-menu')) {
        setCtxMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCtxMenu(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [ctxMenu]);

  const drumPatternMeta = useMemo(() => {
    const linear = normalizePatternChainToLinear(patternChain);
    const usedSet = new Set<number>(linear.map((c) => c.patternIndex));

    const list: Array<{
      index: number;
      name: string;
      color: string;
      steps: number;
      hasHits: boolean;
      isUsed: boolean;
    }> = [];

    for (let i = 0; i < totalDrumPatterns; i++) {
      const steps = patternLengths[i] || 16;
      let hasHits = false;
      for (let c = 0; c < drumChannels.length; c++) {
        const pat = drumChannels[c].patterns?.[i];
        if (pat && pat.some((st, idx) => idx < steps && st?.isActive)) {
          hasHits = true;
          break;
        }
      }
      list.push({
        index: i,
        name: getDrumPatternName(i, drumPatternNames),
        color: getDrumPatternColor(i),
        steps,
        hasHits,
        isUsed: usedSet.has(i)
      });
    }
    return list;
  }, [drumChannels, patternLengths, drumPatternNames, patternChain, totalDrumPatterns]);

  const visibleDrumPatterns = useMemo(() => {
    if (showAllEmptyDrums) return drumPatternMeta;
    const filtered = drumPatternMeta.filter(
      (p) => p.hasHits || p.isUsed || p.index === currentDrumPatternEdit || p.index === 0
    );
    return filtered.length > 0 ? filtered : drumPatternMeta.slice(0, 1);
  }, [drumPatternMeta, showAllEmptyDrums, currentDrumPatternEdit]);

  const hiddenEmptyDrumCount = drumPatternMeta.length - visibleDrumPatterns.length;

  const uniqueAudioSources = useMemo(() => {
    const map = new Map<string, { bufferId: string; name: string; durationSeconds: number }>();
    for (const c of audioClips) {
      if (!map.has(c.bufferId)) {
        map.set(c.bufferId, {
          bufferId: c.bufferId,
          name: c.name,
          durationSeconds: c.durationSeconds
        });
      }
    }
    return Array.from(map.values());
  }, [audioClips]);

  const handleSelectChordBrush = (chord: string) => {
    setSelectedHarmonyBrushChord(chord);
    setPlaylistTool('paint');
    toneEngine.playChordPreview(chord, chordOctaveShift);
  };

  const handleSelectDrumPattern = (index: number) => {
    setCurrentDrumPatternEdit(index);
    setPlaylistTool('paint');
  };

  const handleAddDrumPatternQuick = () => {
    const firstHiddenEmpty = drumPatternMeta.find(
      (p) => !p.hasHits && !p.isUsed && !visibleDrumPatterns.some((v) => v.index === p.index)
    );
    if (firstHiddenEmpty) {
      handleSelectDrumPattern(firstHiddenEmpty.index);
    } else {
      const newIdx = addDrumPattern();
      handleSelectDrumPattern(newIdx);
    }
  };

  // El panel se controla únicamente desde el botón en la toolbar (sin riel lateral redundante)
  if (!isPickerOpen) return null;

  return (
    <aside className="pattern-picker-sidebar" aria-label="Paleta de bloques 1:1">
      {/* 1 sola barra limpia de 3 pestañas separadas */}
      <div className="pattern-picker-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={pickerTab === 'chords'}
          className={`pattern-picker-tab tab-chords ${pickerTab === 'chords' ? 'active' : ''}`}
          onClick={() => setPickerTab('chords')}
        >
          ACORDES
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={pickerTab === 'drums'}
          className={`pattern-picker-tab tab-drums ${pickerTab === 'drums' ? 'active' : ''}`}
          onClick={() => setPickerTab('drums')}
        >
          DRUMS
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={pickerTab === 'audio'}
          className={`pattern-picker-tab tab-audio ${pickerTab === 'audio' ? 'active' : ''}`}
          onClick={() => setPickerTab('audio')}
        >
          AUDIO
        </button>
      </div>

      <div className="pattern-picker-scroll">
        {/* PESTAÑA 1: ACORDES DIATÓNICOS */}
        {pickerTab === 'chords' && (
          <div className="picker-section">
            <div className="picker-section-header">
              <span className="picker-section-title">
                {key} {scale}
              </span>
            </div>

            <div className="picker-chord-grid">
              {diatonicChords.map((chord) => {
                const isSelected = selectedHarmonyBrushChord === chord;
                const degree = getChordRomanDegree(chord, key, scale);
                const role = getChordRole(chord, key, scale);
                return (
                  <div
                    key={chord}
                    draggable
                    onDragStart={(e) => {
                      setSelectedHarmonyBrushChord(chord);
                      setPlaylistTool('paint');
                      e.dataTransfer.setData(CHORD_DRAG_MIME, chord);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    onClick={() => handleSelectChordBrush(chord)}
                    className={`picker-chord-chip ${isSelected ? 'selected' : ''}`}
                    style={{ '--role-accent': `var(--role-${role})` } as React.CSSProperties}
                    title={`${chord} (${degree}) · Clic selecciona pincel · Arrastrar a pista de Armonía`}
                  >
                    <span className="picker-chord-name">{chord}</span>
                    <span className="picker-chord-deg">{degree}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* PESTAÑA 2: DRUMS */}
        {pickerTab === 'drums' && (
          <div className="picker-section">
            <div className="picker-section-header">
              <span className="picker-section-title">PATRONES</span>
              <button
                type="button"
                className="picker-icon-btn"
                onClick={handleAddDrumPatternQuick}
                title="Añadir patrón de batería"
              >
                <Plus size={12} />
              </button>
            </div>

            <div className="picker-cards-list">
              {visibleDrumPatterns.map((dp) => {
                const isSelected = currentDrumPatternEdit === dp.index;
                const isRenaming = renamingDrumIdx === dp.index;

                return (
                  <div
                    key={`drum_${dp.index}`}
                    draggable={!isRenaming}
                    onDragStart={(e) => {
                      handleSelectDrumPattern(dp.index);
                      e.dataTransfer.setData(DRUM_PATTERN_DRAG_MIME, String(dp.index));
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    onClick={() => handleSelectDrumPattern(dp.index)}
                    onDoubleClick={() => jumpToDrumEditor(dp.index)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setCtxMenu({ x: e.clientX, y: e.clientY, patternIndex: dp.index });
                    }}
                    className={`picker-pattern-card ${isSelected ? 'selected' : ''}`}
                    style={{ '--pattern-accent': dp.color } as React.CSSProperties}
                    title={`${dp.name} · Clic selecciona pincel · Arrastrar a Batería · Doble clic edita · Clic derecho opciones`}
                  >
                    <div className="picker-card-top">
                      <span className="picker-pattern-dot" style={{ backgroundColor: dp.color }} />
                      {isRenaming ? (
                        <input
                          type="text"
                          className="picker-rename-input"
                          value={renameDraft}
                          autoFocus
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => {
                            renameDrumPattern(dp.index, renameDraft);
                            setRenamingDrumIdx(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              renameDrumPattern(dp.index, renameDraft);
                              setRenamingDrumIdx(null);
                            } else if (e.key === 'Escape') {
                              setRenamingDrumIdx(null);
                            }
                          }}
                        />
                      ) : (
                        <span className="picker-card-name">{dp.name}</span>
                      )}
                    </div>
                    <div className="picker-card-preview">
                      <PatternMiniPreview
                        kind="drums"
                        drumChannels={drumChannels}
                        patternIndex={dp.index}
                        patternSteps={dp.steps}
                        beatsPerMeasure={beatsPerMeasure}
                        durationBeats={beatsPerMeasure}
                        color={dp.color}
                        width={162}
                        height={15}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {hiddenEmptyDrumCount > 0 && (
              <button
                type="button"
                className="picker-show-more-btn"
                onClick={() => setShowAllEmptyDrums(true)}
              >
                + {hiddenEmptyDrumCount} vacíos
              </button>
            )}
            {showAllEmptyDrums && totalDrumPatterns > 1 && (
              <button
                type="button"
                className="picker-show-more-btn"
                onClick={() => setShowAllEmptyDrums(false)}
              >
                Ocultar vacíos
              </button>
            )}
          </div>
        )}

        {/* PESTAÑA 3: AUDIO */}
        {pickerTab === 'audio' && (
          <div className="picker-section">
            <div className="picker-section-header">
              <span className="picker-section-title">FUENTES EN PROYECTO</span>
            </div>

            {uniqueAudioSources.length === 0 ? (
              <div className="picker-empty-audio">
                Sin audio cargado. Arrastra un archivo al lienzo o graba con <strong>R</strong>.
              </div>
            ) : (
              <div className="picker-cards-list">
                {uniqueAudioSources.map((src) => (
                  <div
                    key={src.bufferId}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(AUDIO_CLIP_DRAG_MIME, JSON.stringify(src));
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    className="picker-pattern-card"
                    style={{ '--pattern-accent': '#e5a93c' } as React.CSSProperties}
                    title={`${src.name} (${src.durationSeconds.toFixed(1)}s) · Arrastrar a un carril de Audio`}
                  >
                    <div className="picker-card-top">
                      <AudioWaveform size={11} style={{ color: '#e5a93c', flexShrink: 0, opacity: 0.85 }} />
                      <span className="picker-card-name">{src.name}</span>
                      <span className="picker-card-meta">{src.durationSeconds.toFixed(1)}s</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Menú contextual de Patrón de Batería */}
      {ctxMenu && (
        <ContextMenuContainer
          x={ctxMenu.x}
          y={ctxMenu.y}
          className="picker-context-menu custom-context-menu"
        >
          {(() => {
            const pIdx = ctxMenu.patternIndex;
            const pName = getDrumPatternName(pIdx, drumPatternNames);
            return (
              <>
                <div className="menu-header">
                  <span>{pName}</span>
                </div>
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    jumpToDrumEditor(pIdx);
                    setCtxMenu(null);
                  }}
                >
                  <ExternalLink size={12} /> Editar en Drum Sequencer
                </button>
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setRenamingDrumIdx(pIdx);
                    setRenameDraft(pName);
                    setCtxMenu(null);
                  }}
                >
                  <Edit3 size={12} /> Renombrar patrón
                </button>
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    const newIdx = duplicateDrumPattern(pIdx);
                    handleSelectDrumPattern(newIdx);
                    setCtxMenu(null);
                  }}
                >
                  <Copy size={12} /> Duplicar patrón
                </button>
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    clearDrumPattern(pIdx);
                    setCtxMenu(null);
                  }}
                >
                  <Eraser size={12} /> Limpiar pasos
                </button>
                {totalDrumPatterns > 1 && (
                  <>
                    <hr className="menu-separator" />
                    <button
                      type="button"
                      className="menu-danger"
                      onClick={() => {
                        removeDrumPattern(pIdx);
                        setCtxMenu(null);
                      }}
                    >
                      <Trash2 size={12} /> Eliminar patrón
                    </button>
                  </>
                )}
              </>
            );
          })()}
        </ContextMenuContainer>
      )}
    </aside>
  );
};
