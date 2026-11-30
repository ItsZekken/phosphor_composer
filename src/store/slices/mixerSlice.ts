import type { SliceCreator, MixerState, MixerActions } from '../types';
import type { ChannelConfig, ChannelSoundFontConfig, InstrumentId } from '../../utils/typeDefinitions';
import {
  getChannelPianoParams,
  getChannelSoundFontParams,
  getChannelSynthParams,
  getInstrumentDefinition,
  resolveChannelInstrumentId
} from '../../core/audio/instruments/instrumentRegistry';
import { normalizePianoSettings } from '../../core/audio/instruments/pianoPresets';
import { instrumentAssetLoader } from '../../core/audio/instruments/instrumentAssetLoader';

export const DEFAULT_CHANNELS: Record<string, ChannelConfig> = {
  master: {
    id: 'master',
    name: 'MASTER',
    type: 'master',
    instrument: 'synth',
    volume: 80,
    pan: 0,
    muted: false,
    solo: false,
    color: '#ffaa00'
  },
  chords: {
    id: 'chords',
    name: 'Armonía',
    type: 'chords',
    instrument: 'synth',
    volume: 80,
    pan: 0,
    muted: false,
    solo: false,
    color: '#4d627d'
  },
  melody: {
    id: 'melody',
    name: 'Melodía 1',
    type: 'melody',
    instrument: 'synth',
    volume: 85,
    pan: 0,
    muted: false,
    solo: false,
    color: '#6880ad'
  },
  drums: {
    id: 'drums',
    name: 'Batería',
    type: 'drums',
    instrument: 'sampler',
    volume: 80,
    pan: 0,
    muted: false,
    solo: false,
    color: '#00e5ff'
  }
};

export const initialMixerState: MixerState = {
  channels: DEFAULT_CHANNELS,
  channelOrder: ['master', 'chords', 'melody', 'drums'],
  isMixerOpen: false,
};

export const createMixerSlice: SliceCreator<MixerState & MixerActions> = (set, get) => ({
  ...initialMixerState,

  setMixerOpen: (isMixerOpen) => set({ isMixerOpen }),

  updateChannel: (id, updates) => set((state) => {
    const existing = state.channels[id];
    if (!existing) return state;
    const updatedChannel = { ...existing, ...updates };
    return { channels: { ...state.channels, [id]: updatedChannel } };
  }),

  toggleMute: (id) => get().updateChannel(id, { muted: !get().channels[id]?.muted }),
  toggleSolo: (id) => get().updateChannel(id, { solo: !get().channels[id]?.solo }),
  setChannelVolume: (id, volume) => get().updateChannel(id, { volume }),
  setChannelPan: (id, pan) => get().updateChannel(id, { pan }),

  setChannelInstrument: (id, instrument) => {
    const nextId: InstrumentId =
      instrument === 'piano' ? 'piano' : instrument === 'soundfont' ? 'soundfont' : 'synth';
    const def = getInstrumentDefinition(nextId);

    set((state) => {
      const existing = state.channels[id];
      if (!existing) return state;

      const prevId = resolveChannelInstrumentId(existing);
      const nextParams = { ...(existing.instrumentParams || {}) };

      // Memorizar el estado del instrumento anterior antes de cambiar
      if (prevId === 'synth' && existing.synthSettings) {
        nextParams.synth = existing.synthSettings;
      } else if (prevId === 'piano' && existing.pianoSettings) {
        nextParams.piano = existing.pianoSettings;
      } else if (prevId === 'soundfont' && existing.soundfontConfig) {
        nextParams.soundfont = existing.soundfontConfig;
      }

      // Restaurar los ajustes previos del nuevo instrumento si existían
      const restoredSynth =
        nextParams.synth || existing.synthSettings || (nextId === 'synth' ? getChannelSynthParams(existing) : undefined);
      const restoredPiano =
        nextParams.piano || existing.pianoSettings || (nextId === 'piano' ? getChannelPianoParams(existing) : undefined);

      let restoredSoundFont: ChannelSoundFontConfig | undefined =
        nextParams.soundfont || existing.soundfontConfig || getChannelSoundFontParams(existing);

      // Si cambia a SoundFont sin configuración previa pero ya hay bancos en el catálogo, preseleccionar el primero
      if (nextId === 'soundfont' && !restoredSoundFont) {
        const available = state.soundfonts || [];
        if (available.length > 0) {
          const firstSf = available[0];
          const firstPatch =
            firstSf.patches.find((p) => p.bank === 0 && p.program === 0) || firstSf.patches[0];
          if (firstPatch) {
            restoredSoundFont = {
              soundfontId: firstSf.id,
              bank: firstPatch.bank,
              program: firstPatch.program,
              patchName: firstPatch.name,
              gain: 1.0,
              releaseMultiplier: 1.0,
              transpose: 0
            };
          }
        }
      }

      if (nextId === 'synth' && restoredSynth) nextParams.synth = restoredSynth;
      if (nextId === 'piano' && restoredPiano) nextParams.piano = restoredPiano;
      if (nextId === 'soundfont' && restoredSoundFont) nextParams.soundfont = restoredSoundFont;

      const updatedChannel: ChannelConfig = {
        ...existing,
        instrument: def.legacyInstrument,
        instrumentId: nextId,
        ...(restoredSynth ? { synthSettings: restoredSynth } : {}),
        ...(restoredPiano ? { pianoSettings: restoredPiano } : {}),
        ...(restoredSoundFont ? { soundfontConfig: restoredSoundFont } : {}),
        instrumentParams: nextParams
      };

      const nextState: Partial<typeof state> = {
        channels: { ...state.channels, [id]: updatedChannel }
      };
      if (id === 'chords' && (nextId === 'piano' || nextId === 'synth')) {
        nextState.instrumentType = nextId;
      }
      return nextState;
    });

    // Descarga perezosa bajo demanda solo si el instrumento requiere pack de muestras
    instrumentAssetLoader.ensureInstrumentLoaded(nextId).catch(() => {});

    // Si dejó de usar SoundFont o cambió a otro instrumento, liberar recursos inactivos (evicción LRU de RAM)
    if (nextId !== 'soundfont') {
      import('../../audio/toneEngine')
        .then((mod) => mod.toneEngine.releaseChannelSoundFontIfUnused(id))
        .catch(() => {});
    }
  },

  setChannelPianoSettings: (channelId, settings) => {
    const existing = get().channels[channelId];
    if (!existing) return;
    const current = getChannelPianoParams(existing);
    const merged = normalizePianoSettings({
      ...current,
      ...settings,
      envelope: settings.envelope ? { ...current.envelope, ...settings.envelope } : current.envelope,
      fx: settings.fx ? { ...current.fx, ...settings.fx } : current.fx
    });

    set((state) => {
      const ch = state.channels[channelId];
      if (!ch) return state;
      return {
        channels: {
          ...state.channels,
          [channelId]: {
            ...ch,
            pianoSettings: merged,
            instrumentParams: {
              ...(ch.instrumentParams || {}),
              piano: merged
            }
          }
        }
      };
    });

    import('../../audio/toneEngine')
      .then((mod) => {
        mod.toneEngine.updatePianoSettings(merged, channelId);
      })
      .catch(() => {});
  },

  setChannelOrder: (channelOrder) => set({ channelOrder }),

  reorderChannels: (fromIndex, toIndex) => set((state) => {
    const currentOrder = (state.channelOrder && Array.isArray(state.channelOrder) && state.channelOrder.length > 0)
      ? state.channelOrder
      : ['master', ...Object.keys(state.channels || {}).filter(k => k !== 'master')];
    const newOrder = [...currentOrder];
    if (fromIndex < 0 || fromIndex >= newOrder.length || toIndex < 0 || toIndex >= newOrder.length) return state;
    const [moved] = newOrder.splice(fromIndex, 1);
    newOrder.splice(toIndex, 0, moved);
    return { channelOrder: newOrder };
  }),
});
