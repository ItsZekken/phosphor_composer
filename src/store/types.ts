import type { StateCreator } from 'zustand';
import type {
  NoteClass,
  ScaleType,
  TimeSignature,
  ChordBlock,
  MelodyNote,
  ChordSuggestion,
  ActiveHarmonicGap,
  ActiveView,
  ChannelConfig,
  ChannelInstrument,
  ChannelSoundFontConfig,
  InstrumentId,
  PianoSamplerSettings,
  SoundFontAsset,
  SynthSettings,
  CRTParams,
  DrumChannel,
  CustomDrumSample,
  DrumStep,
  PatternChainItem,
  PianoRollTrack,
  StyleMarker,
  TempoMarker
} from '../utils/typeDefinitions';
import type { PatternDef } from '../patterns/patternTypes';

export type PaletteMode = 'matrix' | 'alchemy' | 'builder' | 'fifths' | 'cadences';
export type MatrixMode = 'diatonic' | 'chromatic';
export type PianoRollGridSnap = '1' | '1/2' | '1/3' | '1/4' | '1/6' | '1/8' | '1/12' | '1/16' | 'off';

export interface TransportState {
  bpm: number;
  liveBpm: number;
  tempoMarkers: TempoMarker[];
  key: NoteClass;
  scale: ScaleType;
  isAutoKey: boolean;
  detectedKey: string | null;
  timeSignature: TimeSignature;
  isPlaying: boolean;
  currentBeat: number;
  playbackStep: number;
  isLooping: boolean;
  isMetronomeActive: boolean;
  metroSubdivision: '4n' | '8n' | '16n';
  metroVolume: number;
  swing: number;
  sustain: boolean;
  isAudioLoading: boolean;
  isEngineReady: boolean;
  isExporting: boolean;
  exportProgress: number;
  exportPhase: string;
}

export interface TransportActions {
  setBpm: (bpm: number) => void;
  setLiveBpm: (bpm: number) => void;
  addTempoMarker: (marker: TempoMarker) => void;
  removeTempoMarker: (id: string) => void;
  updateTempoMarker: (id: string, updates: Partial<TempoMarker>) => void;
  setTempoMarkers: (markers: TempoMarker[]) => void;
  setKey: (key: NoteClass) => void;
  setScale: (scale: ScaleType) => void;
  setIsAutoKey: (isAutoKey: boolean) => void;
  setTimeSignature: (timeSignature: TimeSignature) => void;
  setPlaying: (isPlaying: boolean) => void;
  setCurrentBeat: (beat: number) => void;
  setPlaybackStep: (step: number) => void;
  setLooping: (isLooping: boolean) => void;
  setMetronomeActive: (isMetronomeActive: boolean) => void;
  setMetroSubdivision: (subdivision: '4n' | '8n' | '16n') => void;
  setMetroVolume: (volume: number) => void;
  setSwing: (swing: number) => void;
  setSustain: (sustain: boolean) => void;
  setIsAudioLoading: (loading: boolean) => void;
  setIsEngineReady: (ready: boolean) => void;
  setIsExporting: (exporting: boolean) => void;
  setExportProgress: (progress: number) => void;
  setExportPhase: (phase: string) => void;
}

export interface HarmonyState {
  chordBlocks: ChordBlock[];
  selectedChordId: string | null;
  selectedChordIds: string[];
  chordGridSnap: '1' | '1/2' | '1/4' | 'off';
  chordClipboard: ChordBlock[];
  chordTimelineViewport: { scrollLeft: number; zoomLevel: number };
  chordSuggestions: ChordSuggestion[];
  harmonicTemperature: number;
  activeHarmonicGap: ActiveHarmonicGap | null;
  paletteMode: PaletteMode;
  matrixMode: MatrixMode;
  pattern: string;
  customPatterns: PatternDef[];
  chordOctaveShift: number;
  styleMarkers: StyleMarker[];
  draggingChord: string | null;
  draggingStyle: string | null;
}

export interface HarmonyActions {
  addChordBlock: (chord: string, startBeat: number, durationBeats?: number) => void;
  updateChordBlock: (id: string, updates: Partial<Omit<ChordBlock, 'id'>>) => void;
  updateChordBlocksBatch: (updates: Array<{ id: string; changes: Partial<Omit<ChordBlock, 'id'>> }>) => void;
  addChordBlocksBatch: (blocks: Array<Omit<ChordBlock, 'id'>>) => string[];
  splitChordBlock: (id: string, splitBeat: number) => void;
  transposeChordBlocks: (ids: string[], semitones: number) => void;
  clearChordBlocks: () => void;
  removeChordBlock: (id: string) => void;
  setSelectedChordId: (id: string | null) => void;
  setSelectedChordIds: (ids: string[]) => void;
  toggleSelectChordId: (id: string, multi?: boolean) => void;
  selectAllChords: () => void;
  setChordGridSnap: (gridSnap: '1' | '1/2' | '1/4' | 'off') => void;
  setChordTimelineViewport: (viewport: Partial<{ scrollLeft: number; zoomLevel: number }>) => void;
  resetChordTimelineScroll: () => void;
  copySelectedChords: () => void;
  cutSelectedChords: () => void;
  pasteChords: (targetBeat?: number) => void;
  duplicateSelectedChords: () => void;
  deleteSelectedChords: () => void;
  moveSelectedChords: (deltaBeats: number) => void;
  setPaletteMode: (paletteMode: PaletteMode) => void;
  setMatrixMode: (matrixMode: MatrixMode) => void;
  setPattern: (pattern: string) => void;
  setCustomPatterns: (customPatterns: PatternDef[]) => void;
  setChordOctaveShift: (chordOctaveShift: number) => void;
  addStyleMarker: (marker: StyleMarker) => void;
  removeStyleMarker: (id: string) => void;
  updateStyleMarker: (id: string, updates: Partial<StyleMarker>) => void;
  setHarmonicTemperature: (temperature: number) => void;
  setActiveHarmonicGap: (gap: ActiveHarmonicGap | null) => void;
  setChordSuggestions: (suggestions: ChordSuggestion[]) => void;
  setDraggingChord: (chord: string | null) => void;
  setDraggingStyle: (style: string | null) => void;
  syncAutoKey: () => void;
  refreshPatterns: () => Promise<void>;
}

export interface TrackState {
  tracks: PianoRollTrack[];
  activeTrackId: string;
  clipboardNotes: MelodyNote[];
  melodyNotes: MelodyNote[]; // Sincronizado para retrocompatibilidad con componentes existentes
  pianoRollGridSnap: PianoRollGridSnap;
}

export interface TrackActions {
  addPianoRollTrack: (name?: string) => void;
  removePianoRollTrack: (id: string) => void;
  renamePianoRollTrack: (id: string, name: string) => void;
  setTrackColor: (id: string, color: string) => void;
  setActiveTrackId: (id: string) => void;
  updateTrackViewport: (id: string, viewport: Partial<PianoRollTrack['viewport']>) => void;
  resetActiveTrackScroll: () => void;
  setTrackNotes: (trackId: string, notes: MelodyNote[]) => void;
  addMelodyNote: (note: Omit<MelodyNote, 'id'>) => void;
  updateMelodyNote: (id: string, updates: Partial<Omit<MelodyNote, 'id'>>) => void;
  removeMelodyNote: (id: string) => void;
  setMelodyNotes: (notes: MelodyNote[]) => void;
  setClipboardNotes: (notes: MelodyNote[]) => void;
  setPianoRollGridSnap: (snap: PianoRollGridSnap) => void;
  updateMelodyNotesBatch: (updates: Array<{ id: string; changes: Partial<MelodyNote> }>) => void;
  removeMelodyNotesBatch: (ids: string[]) => void;
}

export interface DrumState {
  drumChannels: DrumChannel[];
  customDrumSamples: CustomDrumSample[];
  activeDrumKitId: string;
  patternLengths: number[];
  drumPatternNames: string[];
  userDrumPatternEdit: number;
  currentDrumPatternEdit: number;
  isLiveFollowLocked: boolean;
  clipboardPattern: DrumStep[][] | null;
  clipboardPatternLength?: number | null;
  patternChain: PatternChainItem[];
  drumLaneCount: number;
  drumLaneMuted: boolean[];
  selectedChainIds: string[];
  chainClipboard: PatternChainItem[];
  drumTimelineViewport: { scrollLeft: number; zoomLevel: number };
  isPatternRepeatOn: boolean;
  currentChainItemId: string | null;
  lockedDrumChannelIds: string[];
}

export interface DrumActions {
  selectDrumKit: (kitId: string) => void;
  setCurrentDrumPatternEdit: (pattern: number) => void;
  setCurrentDrumPatternEditLive: (pattern: number) => void;
  setDrumPatternLength: (patternIndex: number, length: number) => void;
  renameDrumPattern: (patternIndex: number, name: string) => void;
  addDrumChannel: (channel: DrumChannel) => void;
  updateDrumChannel: (id: string, updates: Partial<DrumChannel>) => void;
  removeDrumChannel: (id: string) => void;
  addCustomDrumSample: (sample: CustomDrumSample) => void;
  removeCustomDrumSample: (sampleId: string) => void;
  setCustomDrumSamples: (samples: CustomDrumSample[]) => void;
  reorderDrumChannels: (fromIndex: number, toIndex: number) => void;
  toggleDrumStep: (channelId: string, stepIndex: number, patternIndex: number, forceState?: boolean) => void;
  setDrumStepVelocity: (channelId: string, stepIndex: number, patternIndex: number, velocity: number) => void;
  copyDrumPattern: (sourcePatternIndex: number) => void;
  pasteDrumPattern: (targetPatternIndex: number) => void;
  addDrumPattern: () => number;
  duplicateDrumPattern: (sourceIndex: number) => number;
  removeDrumPattern: (targetIndex: number) => void;
  clearDrumPattern: (targetIndex: number) => void;
  setPatternRepeatOn: (active: boolean) => void;
  setCurrentChainItemId: (id: string | null) => void;
  setSelectedChainIds: (ids: string[]) => void;
  toggleSelectChainId: (id: string, multi?: boolean) => void;
  selectAllChainItems: () => void;
  copySelectedChainItems: () => void;
  cutSelectedChainItems: () => void;
  pasteChainItems: (targetId?: string, targetMeasure?: number) => void;
  duplicateSelectedChainItems: () => void;
  deleteSelectedChainItems: () => void;
  toggleMuteChainItem: (id: string) => void;
  groupSelectedChainItems: () => void;
  ungroupSelectedChainItems: () => void;
  setDrumTimelineViewport: (viewport: Partial<{ scrollLeft: number; zoomLevel: number }>) => void;
  resetDrumTimelineScroll: () => void;
  addDrumLane: () => number;
  removeDrumLane: (laneIndex: number) => void;
  toggleMuteDrumLane: (laneIndex: number) => void;
  addChainItem: (patternIndex: number, repeatCount?: number, startMeasure?: number, laneIndex?: number) => void;
  addChainItemsBatch: (clips: Array<{ patternIndex: number; startMeasure: number; durationMeasures: number; laneIndex?: number }>) => string[];
  updateChainItem: (id: string, updates: Partial<PatternChainItem>) => void;
  updateChainItemsBatch: (updates: Array<{ id: string; changes: Partial<PatternChainItem> }>) => void;
  splitChainItem: (id: string, splitMeasure: number) => void;
  makeChainItemUnique: (id: string) => number | null;
  fillChainToSong: (patternIndex: number, targetMeasures: number, laneIndex?: number) => void;
  clearPatternChain: () => void;
  removeChainItem: (id: string) => void;
  moveChainItem: (fromIndex: number, toIndex: number) => void;
  toggleLockDrumChannel: (channelId: string) => void;
  applyGeneratedDrumPattern: (
    patternIndex: number,
    channelSteps: Record<string, DrumStep[]>,
    options?: { swing?: number }
  ) => void;
  applyGeneratedDrumArrangement: (payload: {
    patterns: Array<{ patternIndex: number; name?: string; channelSteps: Record<string, DrumStep[]> }>;
    chainClips: Array<{ patternIndex: number; startMeasure: number; durationMeasures: number; laneIndex?: number }>;
    patternLength?: number;
    swing?: number;
  }) => void;
}

export interface MixerState {
  channels: Record<string, ChannelConfig>;
  channelOrder: string[];
  isMixerOpen: boolean;
}

export interface MixerActions {
  setMixerOpen: (open: boolean) => void;
  updateChannel: (id: string, updates: Partial<ChannelConfig>) => void;
  toggleMute: (id: string) => void;
  toggleSolo: (id: string) => void;
  setChannelVolume: (id: string, volume: number) => void;
  setChannelPan: (id: string, pan: number) => void;
  setChannelInstrument: (id: string, instrument: ChannelInstrument | InstrumentId) => void;
  setChannelPianoSettings: (channelId: string, settings: Partial<PianoSamplerSettings>) => void;
  setChannelOrder: (channelOrder: string[]) => void;
  reorderChannels: (fromIndex: number, toIndex: number) => void;
}

export type CommandPaletteMode = 'closed' | 'commands' | 'shortcuts';

export interface UIState {
  activeView: ActiveView;
  projectTitle: string;
  lastSavedAt: number | null;
  commandPaletteMode: CommandPaletteMode;
  activeNotes: string[];
  activeMelodyNotes: string[];
  instrumentType: 'synth' | 'piano';
  isKeyboardMelodyEnabled: boolean;
  isKeyboardChromatic: boolean;
  keyboardCenterNote: string;
  isSynthModalOpen: boolean;
  instrumentModalMode: 'editor' | 'browser';
  editingChannelId: string | null;
  synthSettings: SynthSettings;
  synthClipboard: SynthSettings | null;
  pianoClipboard: PianoSamplerSettings | null;
  soundfonts: SoundFontAsset[];
  soundfontClipboard: ChannelSoundFontConfig | null;
  soundfontCatalogHydrated: boolean;
  isCrtEnabled: boolean;
  isSettingsOpen: boolean;
  crtParams: CRTParams;
}

export interface UIActions {
  setActiveView: (view: ActiveView) => void;
  setProjectTitle: (title: string) => void;
  setLastSavedAt: (timestamp: number | null) => void;
  setCommandPaletteMode: (mode: CommandPaletteMode) => void;
  setActiveNotes: (notes: string[]) => void;
  setActiveMelodyNotes: (notes: string[]) => void;
  setInstrumentType: (type: 'synth' | 'piano') => void;
  setKeyboardMelodyEnabled: (enabled: boolean) => void;
  setKeyboardChromatic: (chromatic: boolean) => void;
  setKeyboardCenterNote: (centerNote: string) => void;
  setSynthModalOpen: (open: boolean) => void;
  setInstrumentModalMode: (mode: 'editor' | 'browser') => void;
  openInstrumentStudio: (channelId: string, mode?: 'editor' | 'browser') => void;
  openSynthConfigForChannel: (channelId: string) => void;
  setChannelSynthSettings: (channelId: string, settings: SynthSettings) => void;
  setSynthSettings: (settings: Partial<SynthSettings>) => void;
  copySynthSettings: (channelId?: string) => void;
  pasteSynthSettings: (channelId?: string) => boolean;
  copyPianoSettings: (channelId?: string) => void;
  pastePianoSettings: (channelId?: string) => boolean;
  setChannelSoundFontConfig: (channelId: string, config?: ChannelSoundFontConfig) => void;
  addSoundFontAsset: (asset: SoundFontAsset) => void;
  removeSoundFontAsset: (soundfontId: string) => void;
  setSoundFontAssets: (assets: SoundFontAsset[]) => void;
  hydrateSoundFontCatalog: () => Promise<void>;
  copySoundFontConfig: (channelId?: string) => void;
  pasteSoundFontConfig: (channelId?: string) => boolean;
  setCrtEnabled: (enabled: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setCrtParams: (params: Partial<CRTParams>) => void;
}

export interface ProjectActions {
  transposeSong: (semitones: number) => void;
  clearSong: () => void;
  importSong: (sessionInput: unknown, fallbackTitle?: string) => void;
}

export type SongStore = TransportState &
  TransportActions &
  HarmonyState &
  HarmonyActions &
  TrackState &
  TrackActions &
  DrumState &
  DrumActions &
  MixerState &
  MixerActions &
  UIState &
  UIActions &
  import('./slices/audioTrackSlice').AudioTrackState &
  import('./slices/audioTrackSlice').AudioTrackActions &
  import('./slices/playlistSlice').PlaylistState &
  import('./slices/playlistSlice').PlaylistActions &
  ProjectActions;

export type SliceCreator<T> = StateCreator<SongStore, [], [], T>;
