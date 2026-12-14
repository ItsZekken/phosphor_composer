import type { SliceCreator, HarmonyState, HarmonyActions } from '../types';
import type { ChordBlock } from '../../utils/typeDefinitions';
import { detectKey, transposeChordName } from '../../core/music';
import { loadCustomPatterns, invalidatePatternCache, getDefaultCustomPatterns } from '../../patterns/patternLoader';
import { generateId } from '../../utils/idGenerator';

export const initialHarmonyState: HarmonyState = {
  chordBlocks: [],
  selectedChordId: null,
  selectedChordIds: [],
  chordGridSnap: '1',
  chordClipboard: [],
  chordTimelineViewport: { scrollLeft: 0, zoomLevel: 1.0 },
  chordSuggestions: [],
  harmonicTemperature: 0.38,
  activeHarmonicGap: null,
  paletteMode: 'matrix',
  matrixMode: 'diatonic',
  pattern: 'hold',
  customPatterns: getDefaultCustomPatterns(),
  chordOctaveShift: 0,
  styleMarkers: [],
  draggingChord: null,
  draggingStyle: null,
};

export const createHarmonySlice: SliceCreator<HarmonyState & HarmonyActions> = (set, get) => ({
  ...initialHarmonyState,

  setPaletteMode: (paletteMode) => set({ paletteMode }),
  setMatrixMode: (matrixMode) => set({ matrixMode }),
  setPattern: (pattern) => set({ pattern }),
  setCustomPatterns: (customPatterns) => set({ customPatterns }),
  setChordOctaveShift: (chordOctaveShift) => set({ chordOctaveShift }),
  setHarmonicTemperature: (temperature) => set({ harmonicTemperature: Math.max(0, Math.min(1, temperature)) }),
  setActiveHarmonicGap: (activeHarmonicGap) => set({ activeHarmonicGap }),
  setChordSuggestions: (chordSuggestions) => set({ chordSuggestions }),
  setDraggingChord: (draggingChord) => set({ draggingChord }),
  setDraggingStyle: (draggingStyle) => set({ draggingStyle }),
  setChordGridSnap: (chordGridSnap) => set({ chordGridSnap }),

  setChordTimelineViewport: (viewport) => set((state) => ({
    chordTimelineViewport: { ...state.chordTimelineViewport, ...viewport }
  })),

  resetChordTimelineScroll: () => set((state) => ({
    chordTimelineViewport: { ...state.chordTimelineViewport, scrollLeft: 0 }
  })),

  addChordBlock: (chord, startBeat, durationBeats = 4) => {
    const newBlock: ChordBlock = {
      id: generateId('cb'),
      chord,
      startBeat,
      durationBeats
    };
    set((state) => {
      const filtered = state.chordBlocks.filter(b => b.startBeat !== startBeat);
      return {
        chordBlocks: [...filtered, newBlock].sort((a, b) => a.startBeat - b.startBeat),
        selectedChordId: newBlock.id,
        selectedChordIds: [newBlock.id]
      };
    });
    if (get().isAutoKey) get().syncAutoKey();
  },

  updateChordBlock: (id, updates) => {
    set((state) => ({
      chordBlocks: state.chordBlocks.map(b => b.id === id ? { ...b, ...updates } : b)
        .sort((a, b) => a.startBeat - b.startBeat)
    }));
    if (get().isAutoKey) get().syncAutoKey();
  },

  updateChordBlocksBatch: (updates) => {
    if (!updates || updates.length === 0) return;
    const updateMap = new Map(updates.map(u => [u.id, u.changes]));
    set((state) => ({
      chordBlocks: state.chordBlocks.map(b => {
        const changes = updateMap.get(b.id);
        return changes ? { ...b, ...changes } : b;
      }).sort((a, b) => a.startBeat - b.startBeat)
    }));
    if (get().isAutoKey) get().syncAutoKey();
  },

  addChordBlocksBatch: (blocks) => {
    if (!blocks || blocks.length === 0) return [];
    const created: ChordBlock[] = blocks.map(b => ({
      ...b,
      id: generateId('cb')
    }));
    const newIds = created.map(b => b.id);
    const newStarts = new Set(created.map(b => b.startBeat));

    set((state) => ({
      chordBlocks: [
        ...state.chordBlocks.filter(b => !newStarts.has(b.startBeat)),
        ...created
      ].sort((a, b) => a.startBeat - b.startBeat),
      selectedChordIds: newIds,
      selectedChordId: newIds[0] || null
    }));

    if (get().isAutoKey) get().syncAutoKey();
    return newIds;
  },

  splitChordBlock: (id, splitBeat) => {
    const block = get().chordBlocks.find(b => b.id === id);
    if (!block) return;
    const endBeat = block.startBeat + block.durationBeats;
    if (splitBeat <= block.startBeat + 0.05 || splitBeat >= endBeat - 0.05) return;

    const firstDur = splitBeat - block.startBeat;
    const secondDur = endBeat - splitBeat;
    const secondBlock: ChordBlock = {
      ...block,
      id: generateId('cb'),
      startBeat: splitBeat,
      durationBeats: secondDur
    };

    set((state) => ({
      chordBlocks: [
        ...state.chordBlocks.map(b => b.id === id ? { ...b, durationBeats: firstDur } : b),
        secondBlock
      ].sort((a, b) => a.startBeat - b.startBeat),
      selectedChordId: secondBlock.id,
      selectedChordIds: [id, secondBlock.id]
    }));

    if (get().isAutoKey) get().syncAutoKey();
  },

  transposeChordBlocks: (ids, semitones) => {
    if (!ids || ids.length === 0 || semitones === 0) return;
    const idSet = new Set(ids);
    set((state) => ({
      chordBlocks: state.chordBlocks.map(b =>
        idSet.has(b.id) ? { ...b, chord: transposeChordName(b.chord, semitones) } : b
      )
    }));
    if (get().isAutoKey) get().syncAutoKey();
  },

  clearChordBlocks: () => {
    set({
      chordBlocks: [],
      selectedChordId: null,
      selectedChordIds: []
    });
    if (get().isAutoKey) get().syncAutoKey();
  },

  removeChordBlock: (id) => {
    set((state) => ({
      chordBlocks: state.chordBlocks.filter(b => b.id !== id),
      selectedChordId: state.selectedChordId === id ? null : state.selectedChordId,
      selectedChordIds: state.selectedChordIds.filter(selectedId => selectedId !== id)
    }));
    if (get().isAutoKey) get().syncAutoKey();
  },

  setSelectedChordId: (selectedChordId) => {
    set({
      selectedChordId,
      selectedChordIds: selectedChordId ? [selectedChordId] : []
    });
  },

  setSelectedChordIds: (selectedChordIds) => {
    set({
      selectedChordIds,
      selectedChordId: selectedChordIds[0] || null
    });
  },

  toggleSelectChordId: (id, multi = false) => {
    set((state) => {
      if (!multi) {
        return {
          selectedChordId: id,
          selectedChordIds: id ? [id] : []
        };
      }
      const exists = state.selectedChordIds.includes(id);
      const nextIds = exists
        ? state.selectedChordIds.filter(i => i !== id)
        : [...state.selectedChordIds, id];
      return {
        selectedChordIds: nextIds,
        selectedChordId: nextIds[0] || null
      };
    });
  },

  selectAllChords: () => {
    set((state) => ({
      selectedChordIds: state.chordBlocks.map(b => b.id),
      selectedChordId: state.chordBlocks[0]?.id || null
    }));
  },

  copySelectedChords: () => {
    const { chordBlocks, selectedChordIds } = get();
    if (selectedChordIds.length === 0) return;
    const selected = chordBlocks.filter(b => selectedChordIds.includes(b.id));
    if (selected.length === 0) return;
    set({ chordClipboard: JSON.parse(JSON.stringify(selected)) });
  },

  cutSelectedChords: () => {
    const { chordBlocks, selectedChordIds } = get();
    if (selectedChordIds.length === 0) return;
    const selected = chordBlocks.filter(b => selectedChordIds.includes(b.id));
    if (selected.length === 0) return;
    set((state) => ({
      chordClipboard: JSON.parse(JSON.stringify(selected)),
      chordBlocks: state.chordBlocks.filter(b => !selectedChordIds.includes(b.id)),
      selectedChordId: null,
      selectedChordIds: []
    }));
    if (get().isAutoKey) get().syncAutoKey();
  },

  pasteChords: (targetBeat) => {
    const { chordClipboard, chordBlocks } = get();
    if (!chordClipboard || chordClipboard.length === 0) return;

    // Determinar beat base de pegado
    const baseBeat = targetBeat !== undefined
      ? targetBeat
      : get().currentBeat || 0;

    const sortedClipboard = [...chordClipboard].sort((a, b) => a.startBeat - b.startBeat);
    const minStart = sortedClipboard[0].startBeat;

    const newBlocks: ChordBlock[] = sortedClipboard.map((b) => {
      const offset = b.startBeat - minStart;
      return {
        ...b,
        id: generateId('cb'),
        startBeat: baseBeat + offset
      };
    });

    const newIds = newBlocks.map(b => b.id);
    const newStartBeats = new Set(newBlocks.map(b => b.startBeat));

    set({
      chordBlocks: [
        ...chordBlocks.filter(b => !newStartBeats.has(b.startBeat)),
        ...newBlocks
      ].sort((a, b) => a.startBeat - b.startBeat),
      selectedChordIds: newIds,
      selectedChordId: newIds[0] || null
    });

    if (get().isAutoKey) get().syncAutoKey();
  },

  duplicateSelectedChords: () => {
    const { chordBlocks, selectedChordIds } = get();
    if (selectedChordIds.length === 0) return;
    const selected = chordBlocks.filter(b => selectedChordIds.includes(b.id));
    if (selected.length === 0) return;

    const sortedSelected = [...selected].sort((a, b) => a.startBeat - b.startBeat);
    const minStart = sortedSelected[0].startBeat;
    const maxEnd = sortedSelected.reduce((max, b) => Math.max(max, b.startBeat + b.durationBeats), 0);
    const totalSpan = maxEnd - minStart;

    const duplicatedBlocks: ChordBlock[] = sortedSelected.map((b) => ({
      ...b,
      id: generateId('cb'),
      startBeat: b.startBeat + totalSpan
    }));

    const newIds = duplicatedBlocks.map(b => b.id);
    const newStartBeats = new Set(duplicatedBlocks.map(b => b.startBeat));

    set({
      chordBlocks: [
        ...chordBlocks.filter(b => !newStartBeats.has(b.startBeat)),
        ...duplicatedBlocks
      ].sort((a, b) => a.startBeat - b.startBeat),
      selectedChordIds: newIds,
      selectedChordId: newIds[0] || null
    });

    if (get().isAutoKey) get().syncAutoKey();
  },

  deleteSelectedChords: () => {
    const { selectedChordIds } = get();
    if (selectedChordIds.length === 0) return;
    set((state) => ({
      chordBlocks: state.chordBlocks.filter(b => !selectedChordIds.includes(b.id)),
      selectedChordId: null,
      selectedChordIds: []
    }));
    if (get().isAutoKey) get().syncAutoKey();
  },

  moveSelectedChords: (deltaBeats) => {
    if (deltaBeats === 0) return;
    const { selectedChordIds, chordBlocks } = get();
    if (selectedChordIds.length === 0) return;

    const selected = chordBlocks.filter(b => selectedChordIds.includes(b.id));
    const minStart = selected.reduce((min, b) => Math.min(min, b.startBeat), Infinity);
    const safeDelta = Math.max(-minStart, deltaBeats);

    set((state) => ({
      chordBlocks: state.chordBlocks.map((b) => {
        if (!state.selectedChordIds.includes(b.id)) return b;
        return {
          ...b,
          startBeat: Math.max(0, b.startBeat + safeDelta)
        };
      }).sort((a, b) => a.startBeat - b.startBeat)
    }));

    if (get().isAutoKey) get().syncAutoKey();
  },

  addStyleMarker: (marker) => set((state) => ({
    styleMarkers: [...state.styleMarkers.filter(m => m.beat !== marker.beat), marker].sort((a, b) => a.beat - b.beat)
  })),

  removeStyleMarker: (id) => set((state) => ({
    styleMarkers: state.styleMarkers.filter(m => m.id !== id)
  })),

  updateStyleMarker: (id, updates) => set((state) => ({
    styleMarkers: state.styleMarkers.map(m => m.id === id ? { ...m, ...updates } : m)
  })),

  refreshPatterns: async () => {
    try {
      const response = await fetch('/api/process-patterns');
      if (!response.ok) {
        console.warn('API de procesamiento falló o no está disponible en este entorno.');
      }
    } catch (e) {
      console.warn('No se pudo invocar la API de procesamiento (puede estar en modo producción):', e);
    }
    invalidatePatternCache();
    const newPatterns = await loadCustomPatterns();
    set({ customPatterns: newPatterns });
  },

  syncAutoKey: () => {
    const state = get();
    if (!state.isAutoKey) return;
    const { chordBlocks } = state;

    if (chordBlocks.length > 0) {
      const detected = detectKey(chordBlocks.map((b) => b.chord));
      if (detected) {
        const newDetectedKey = `${detected.key} ${detected.scale}`;
        if (state.key !== detected.key || state.scale !== detected.scale || state.detectedKey !== newDetectedKey) {
          set({ key: detected.key, scale: detected.scale, detectedKey: newDetectedKey });
        }
      } else if (state.detectedKey !== null) {
        set({ detectedKey: null });
      }
    } else if (state.detectedKey !== null) {
      set({ detectedKey: null });
    }
  }
});
