import type { SliceCreator, TrackState, TrackActions } from '../types';
import type { MelodyNote, PianoRollTrack, ChannelConfig } from '../../utils/typeDefinitions';
import { generateId } from '../../utils/idGenerator';
import { PIANO_ROLL_COLOR_PALETTE } from '../../components/visualizer/hooks/useStageTimelineNotes';
import { getBeatsPerMeasure } from '../../core/audio/arrangementResolver';
import { invalidateRegionsAfterPianoRollEdit } from '../../core/audio/melodyRegionUtils';

const DEFAULT_TRACK_ID = 'track_melody_1';
const DEFAULT_CHANNEL_ID = 'melody';

/**
 * Sincroniza `regions` tras editar notas desde Piano Roll.
 * Early-return O(1) cuando la pista no tiene regiones explícitas (cero impacto en MIDIs masivos / Rush E).
 */
function syncTrackNotesAfterPianoRollEdit(
  track: PianoRollTrack,
  nextNotes: MelodyNote[],
  beatsPerMeasure: number
): PianoRollTrack {
  if (!track.regions || track.regions.length === 0) {
    return { ...track, notes: nextNotes };
  }
  const nextRegions = invalidateRegionsAfterPianoRollEdit(
    track.id,
    track.notes || [],
    nextNotes,
    track.regions,
    beatsPerMeasure
  );
  return {
    ...track,
    notes: nextNotes,
    regions: nextRegions && nextRegions.length > 0 ? nextRegions : undefined
  };
}

export const initialTrackState: TrackState = {
  tracks: [
    {
      id: DEFAULT_TRACK_ID,
      name: 'Melodía 1',
      channelId: DEFAULT_CHANNEL_ID,
      color: PIANO_ROLL_COLOR_PALETTE[0] || '#6880ad',
      notes: [],
      viewport: { scrollLeft: 0, scrollTop: 600, beatWidth: 40, rowHeight: 20 }
    }
  ],
  activeTrackId: DEFAULT_TRACK_ID,
  clipboardNotes: [],
  melodyNotes: [],
  pianoRollGridSnap: '1/4'
};

export const createTrackSlice: SliceCreator<TrackState & TrackActions> = (set, get) => ({
  ...initialTrackState,

  addPianoRollTrack: (name) => set((state) => {
    const trackNum = state.tracks.length + 1;
    const trackId = generateId('track');
    const channelId = `ch_${trackId}`;
    const trackName = name || `Melodía ${trackNum}`;
    const trackColor = PIANO_ROLL_COLOR_PALETTE[state.tracks.length % PIANO_ROLL_COLOR_PALETTE.length];

    const newChannel: ChannelConfig = {
      id: channelId,
      name: trackName,
      type: 'melody',
      instrument: 'synth',
      instrumentId: 'synth',
      volume: 80,
      pan: 0,
      muted: false,
      solo: false,
      color: trackColor
    };

    const newTrack: PianoRollTrack = {
      id: trackId,
      name: trackName,
      channelId: channelId,
      color: trackColor,
      notes: [],
      viewport: { scrollLeft: 0, scrollTop: 600, beatWidth: 40, rowHeight: 20 }
    };

    const currentOrder = state.channelOrder || ['master', 'chords', 'melody', 'drums'];
    return {
      channels: { ...state.channels, [channelId]: newChannel },
      tracks: [...state.tracks, newTrack],
      channelOrder: [...currentOrder, channelId],
      activeTrackId: trackId,
      melodyNotes: [],
      selectedPlaylistTrack: { kind: 'melody', trackId }
    };
  }),

  removePianoRollTrack: (id) => set((state) => {
    if (state.tracks.length <= 1) return state;
    const track = state.tracks.find(t => t.id === id);
    const nextTracks = state.tracks.filter(t => t.id !== id);
    const nextActiveId = state.activeTrackId === id ? nextTracks[0].id : state.activeTrackId;
    const nextActiveTrack = nextTracks.find(t => t.id === nextActiveId) || nextTracks[0];
    const nextChannels = { ...state.channels };
    if (track) {
      delete nextChannels[track.channelId];
    }
    const currentOrder = state.channelOrder || Object.keys(state.channels || {});
    const nextChannelOrder = currentOrder.filter(chId => chId !== track?.channelId);
    const nextSelectedMelodyRegions = (state.selectedMelodyRegionRefs || []).filter(
      (ref) => ref.trackId !== id
    );
    const nextSelectedPlaylistTrack =
      state.selectedPlaylistTrack?.kind === 'melody' && state.selectedPlaylistTrack.trackId === id
        ? { kind: 'melody' as const, trackId: nextActiveId }
        : state.selectedPlaylistTrack;
    return {
      tracks: nextTracks,
      activeTrackId: nextActiveId,
      melodyNotes: nextActiveTrack ? nextActiveTrack.notes : [],
      channels: nextChannels,
      channelOrder: nextChannelOrder,
      selectedMelodyRegionRefs: nextSelectedMelodyRegions,
      selectedPlaylistTrack: nextSelectedPlaylistTrack
    };
  }),

  renamePianoRollTrack: (id, name) => set((state) => {
    const track = state.tracks.find(t => t.id === id);
    if (!track) return state;
    const nextTracks = state.tracks.map(t => t.id === id ? { ...t, name } : t);
    const nextChannels = { ...state.channels };
    if (nextChannels[track.channelId]) {
      nextChannels[track.channelId] = { ...nextChannels[track.channelId], name };
    }
    return { tracks: nextTracks, channels: nextChannels };
  }),

  setTrackColor: (id, color) => set((state) => {
    const track = state.tracks.find(t => t.id === id);
    if (!track) return state;
    const nextTracks = state.tracks.map(t => t.id === id ? { ...t, color } : t);
    const nextChannels = { ...state.channels };
    if (nextChannels[track.channelId]) {
      nextChannels[track.channelId] = { ...nextChannels[track.channelId], color };
    }
    return { tracks: nextTracks, channels: nextChannels };
  }),

  setActiveTrackId: (id) => set((state) => {
    const activeTrack = state.tracks.find(t => t.id === id);
    return {
      activeTrackId: id,
      melodyNotes: activeTrack ? activeTrack.notes : state.melodyNotes
    };
  }),

  updateTrackViewport: (id, viewport) => set((state) => {
    const track = state.tracks.find(t => t.id === id);
    if (!track || !viewport) return state;
    const currentVp = track.viewport || {};
    const hasChange = Object.entries(viewport).some(([k, v]) => (currentVp as any)[k] !== v);
    if (!hasChange) return state;
    return {
      tracks: state.tracks.map(t => t.id === id ? { ...t, viewport: { ...t.viewport, ...viewport } } : t)
    };
  }),

  resetActiveTrackScroll: () => set((state) => ({
    tracks: state.tracks.map(t => t.id === state.activeTrackId ? { ...t, viewport: { ...t.viewport, scrollLeft: 0 } } : t)
  })),

  setTrackNotes: (trackId, notes) => set((state) => {
    const barBeats = getBeatsPerMeasure(state.timeSignature);
    return {
      tracks: state.tracks.map(t => t.id === trackId ? syncTrackNotesAfterPianoRollEdit(t, notes, barBeats) : t),
      melodyNotes: state.activeTrackId === trackId ? notes : state.melodyNotes
    };
  }),

  addMelodyNote: (noteData) => {
    const newNote: MelodyNote = { id: generateId('mn'), ...noteData };
    set((state) => {
      const barBeats = getBeatsPerMeasure(state.timeSignature);
      const activeTrack = state.tracks.find(t => t.id === state.activeTrackId);
      const currentNotes = activeTrack ? activeTrack.notes : state.melodyNotes;
      const nextNotes = [...currentNotes, newNote];
      const nextTracks = state.tracks.map(t => t.id === state.activeTrackId ? syncTrackNotesAfterPianoRollEdit(t, nextNotes, barBeats) : t);
      return { melodyNotes: nextNotes, tracks: nextTracks };
    });
    if (get().isAutoSuggestions) get().updateSuggestions();
  },

  updateMelodyNote: (id, updates) => {
    set((state) => {
      const barBeats = getBeatsPerMeasure(state.timeSignature);
      const activeTrack = state.tracks.find(t => t.id === state.activeTrackId);
      const currentNotes = activeTrack ? activeTrack.notes : state.melodyNotes;
      const nextNotes = currentNotes.map(n => n.id === id ? { ...n, ...updates } : n);
      const nextTracks = state.tracks.map(t => t.id === state.activeTrackId ? syncTrackNotesAfterPianoRollEdit(t, nextNotes, barBeats) : t);
      return { melodyNotes: nextNotes, tracks: nextTracks };
    });
    if (get().isAutoSuggestions) get().updateSuggestions();
  },

  removeMelodyNote: (id) => {
    set((state) => {
      const barBeats = getBeatsPerMeasure(state.timeSignature);
      const activeTrack = state.tracks.find(t => t.id === state.activeTrackId);
      const currentNotes = activeTrack ? activeTrack.notes : state.melodyNotes;
      const nextNotes = currentNotes.filter(n => n.id !== id);
      const nextTracks = state.tracks.map(t => t.id === state.activeTrackId ? syncTrackNotesAfterPianoRollEdit(t, nextNotes, barBeats) : t);
      return { melodyNotes: nextNotes, tracks: nextTracks };
    });
    if (get().isAutoSuggestions) get().updateSuggestions();
  },

  setMelodyNotes: (melodyNotes) => {
    set((state) => {
      const barBeats = getBeatsPerMeasure(state.timeSignature);
      const nextTracks = state.tracks.map(t => t.id === state.activeTrackId ? syncTrackNotesAfterPianoRollEdit(t, melodyNotes, barBeats) : t);
      return { melodyNotes, tracks: nextTracks };
    });
    if (get().isAutoSuggestions) get().updateSuggestions();
  },

  setClipboardNotes: (notes) => set({ clipboardNotes: notes }),

  setPianoRollGridSnap: (pianoRollGridSnap) => set({ pianoRollGridSnap }),

  updateMelodyNotesBatch: (updates) => {
    if (!updates || updates.length === 0) return;
    const updateMap = new Map(updates.map(u => [u.id, u.changes]));
    set((state) => {
      const barBeats = getBeatsPerMeasure(state.timeSignature);
      const activeTrack = state.tracks.find(t => t.id === state.activeTrackId);
      const currentNotes = activeTrack ? activeTrack.notes : state.melodyNotes;
      const nextNotes = currentNotes.map(n => {
        const changes = updateMap.get(n.id);
        return changes ? { ...n, ...changes } : n;
      });
      const nextTracks = state.tracks.map(t => t.id === state.activeTrackId ? syncTrackNotesAfterPianoRollEdit(t, nextNotes, barBeats) : t);
      return { melodyNotes: nextNotes, tracks: nextTracks };
    });
    if (get().isAutoSuggestions) get().updateSuggestions();
  },

  removeMelodyNotesBatch: (ids) => {
    if (!ids || ids.length === 0) return;
    const idSet = new Set(ids);
    set((state) => {
      const barBeats = getBeatsPerMeasure(state.timeSignature);
      const activeTrack = state.tracks.find(t => t.id === state.activeTrackId);
      const currentNotes = activeTrack ? activeTrack.notes : state.melodyNotes;
      const nextNotes = currentNotes.filter(n => !idSet.has(n.id));
      const nextTracks = state.tracks.map(t => t.id === state.activeTrackId ? syncTrackNotesAfterPianoRollEdit(t, nextNotes, barBeats) : t);
      return { melodyNotes: nextNotes, tracks: nextTracks };
    });
    if (get().isAutoSuggestions) get().updateSuggestions();
  },
});
