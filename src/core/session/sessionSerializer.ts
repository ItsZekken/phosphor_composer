/**
 * sessionSerializer.ts
 * Motor de serialización, deserialización y migración retrocompatible de proyectos.
 */

import type { SessionV2, LegacySessionV1, SessionMetadata } from './sessionTypes';
import type { 
  PianoRollTrack, 
  ChordBlock, 
  MelodyNote, 
  StyleMarker, 
  TempoMarker,
  ChannelConfig,
  ChannelSoundFontConfig,
  DrumChannel,
  CustomDrumSample,
  SoundFontAsset,
  TimeSignature
} from '../../utils/typeDefinitions';
import type { NoteClass, ScaleType } from '../music';
import { normalizePitchClass, noteToMidi } from '../music';
import { normalizeSynthSettings } from '../audio/engine/synthPresets';
import { normalizePianoSettings } from '../audio/instruments/pianoPresets';
import { getInstrumentDefinition, resolveChannelInstrumentId } from '../audio/instruments/instrumentRegistry';
import { getEffectiveDrumLaneCount, normalizePatternChainItems } from '../../utils/typeDefinitions';
import { buildCustomSampleUrl, isCustomSampleUrl } from '../../constants/drumSamples';

function normalizeChannelSoundFontConfig(raw: unknown): ChannelSoundFontConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<ChannelSoundFontConfig>;
  const soundfontId = typeof obj.soundfontId === 'string' ? obj.soundfontId.trim() : '';
  if (!soundfontId) return undefined;

  const bank = typeof obj.bank === 'number' && Number.isFinite(obj.bank) ? Math.max(0, Math.floor(obj.bank)) : 0;
  const program =
    typeof obj.program === 'number' && Number.isFinite(obj.program)
      ? Math.max(0, Math.min(127, Math.floor(obj.program)))
      : 0;
  const gain =
    typeof obj.gain === 'number' && Number.isFinite(obj.gain)
      ? Math.max(0, Math.min(2.0, obj.gain))
      : undefined;
  const releaseMultiplier =
    typeof obj.releaseMultiplier === 'number' && Number.isFinite(obj.releaseMultiplier)
      ? Math.max(0.1, Math.min(4.0, obj.releaseMultiplier))
      : undefined;
  const transpose =
    typeof obj.transpose === 'number' && Number.isFinite(obj.transpose)
      ? Math.max(-24, Math.min(24, Math.round(obj.transpose)))
      : undefined;

  const chorus =
    obj.chorus && typeof obj.chorus === 'object'
      ? {
          enabled: Boolean(obj.chorus.enabled),
          rate:
            typeof obj.chorus.rate === 'number' && Number.isFinite(obj.chorus.rate)
              ? Math.max(0.1, Math.min(8.0, obj.chorus.rate))
              : 1.5,
          depth:
            typeof obj.chorus.depth === 'number' && Number.isFinite(obj.chorus.depth)
              ? Math.max(0, Math.min(1, obj.chorus.depth))
              : 0.45,
          mix:
            typeof obj.chorus.mix === 'number' && Number.isFinite(obj.chorus.mix)
              ? Math.max(0, Math.min(1, obj.chorus.mix))
              : 0.35
        }
      : undefined;

  const reverb =
    obj.reverb && typeof obj.reverb === 'object'
      ? {
          enabled: Boolean(obj.reverb.enabled),
          decay:
            typeof obj.reverb.decay === 'number' && Number.isFinite(obj.reverb.decay)
              ? Math.max(0.3, Math.min(6.0, obj.reverb.decay))
              : 2.2,
          mix:
            typeof obj.reverb.mix === 'number' && Number.isFinite(obj.reverb.mix)
              ? Math.max(0, Math.min(1, obj.reverb.mix))
              : 0.3
        }
      : undefined;

  return {
    soundfontId,
    bank,
    program,
    ...(typeof obj.patchName === 'string' && obj.patchName.trim() ? { patchName: obj.patchName.trim() } : {}),
    ...(gain !== undefined ? { gain } : {}),
    ...(releaseMultiplier !== undefined ? { releaseMultiplier } : {}),
    ...(transpose !== undefined ? { transpose } : {}),
    ...(chorus ? { chorus } : {}),
    ...(reverb ? { reverb } : {})
  };
}

function normalizeSessionSoundFonts(raw: unknown): SoundFontAsset[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const seen = new Set<string>();
  const out: SoundFontAsset[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<SoundFontAsset>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const format = obj.format === 'sf3' || obj.format === 'webaudiofont' ? obj.format : 'sf2';
    const fileName =
      typeof obj.fileName === 'string' && obj.fileName.trim()
        ? obj.fileName.trim()
        : `${name}.${format === 'webaudiofont' ? 'js' : format}`;
    const patches = Array.isArray(obj.patches)
      ? obj.patches
          .filter((p) => p && typeof p === 'object' && typeof p.name === 'string')
          .map((p) => ({
            bank: typeof p.bank === 'number' && Number.isFinite(p.bank) ? Math.max(0, Math.floor(p.bank)) : 0,
            program:
              typeof p.program === 'number' && Number.isFinite(p.program)
                ? Math.max(0, Math.min(127, Math.floor(p.program)))
                : 0,
            name: p.name.trim() || 'Patch',
            ...(typeof p.zoneCount === 'number' ? { zoneCount: p.zoneCount } : {})
          }))
      : [];
    out.push({
      id,
      name,
      fileName,
      format,
      sizeBytes: typeof obj.sizeBytes === 'number' && obj.sizeBytes >= 0 ? obj.sizeBytes : 0,
      patches,
      ...(typeof obj.createdAt === 'number' ? { createdAt: obj.createdAt } : {})
    });
  }
  return out.length > 0 ? out : undefined;
}

/**
 * Normaliza los metadatos de instrumento y memoria de parámetros por instrumento
 * en un canal de sesión, garantizando 100% compatibilidad con archivos legacy v1 y v2.
 */
function hydrateChannelInstrumentState(ch: ChannelConfig): ChannelConfig {
  if (!ch || ch.id === 'master' || ch.id === 'drums' || ch.type === 'master' || ch.type === 'drums') {
    return ch;
  }
  const instId = resolveChannelInstrumentId(ch);
  const def = getInstrumentDefinition(instId);

  const rawSynth = ch.instrumentParams?.synth || ch.synthSettings;
  const rawPiano = ch.instrumentParams?.piano || ch.pianoSettings;
  const rawSoundFont = ch.instrumentParams?.soundfont || ch.soundfontConfig;

  const synthSettings = rawSynth ? normalizeSynthSettings(rawSynth as any) : undefined;
  const pianoSettings = rawPiano ? normalizePianoSettings(rawPiano as any) : undefined;
  const soundfontConfig = rawSoundFont ? normalizeChannelSoundFontConfig(rawSoundFont) : undefined;

  const instrumentParams: ChannelConfig['instrumentParams'] = {
    ...(ch.instrumentParams || {}),
    ...(synthSettings ? { synth: synthSettings } : {}),
    ...(pianoSettings ? { piano: pianoSettings } : {}),
    ...(soundfontConfig ? { soundfont: soundfontConfig } : {})
  };

  return {
    ...ch,
    instrument: def.legacyInstrument,
    instrumentId: instId,
    ...(synthSettings ? { synthSettings } : {}),
    ...(pianoSettings ? { pianoSettings } : {}),
    ...(soundfontConfig ? { soundfontConfig } : {}),
    ...(Object.keys(instrumentParams).length > 0 ? { instrumentParams } : {})
  };
}

function normalizeSessionCustomSamples(raw: unknown): CustomDrumSample[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const seen = new Set<string>();
  const out: CustomDrumSample[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<CustomDrumSample>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name,
      sampleUrl:
        typeof obj.sampleUrl === 'string' && isCustomSampleUrl(obj.sampleUrl)
          ? obj.sampleUrl
          : buildCustomSampleUrl(id),
      ...(typeof obj.createdAt === 'number' ? { createdAt: obj.createdAt } : {})
    });
  }
  return out.length > 0 ? out : undefined;
}

export const createEmptyPatterns = (numPatterns = 8, length = 16) => 
  Array.from({ length: numPatterns }).map(() => 
    Array.from({ length }).map(() => ({ isActive: false, velocity: 0.8 }))
  );

export const DEFAULT_DRUM_CHANNELS: DrumChannel[] = [
  { id: 'kick_1', name: 'Kick', sampleUrl: '/drums/kicks/kick1.wav', patterns: createEmptyPatterns(), volume: 80, pan: 0, muted: false, solo: false },
  { id: 'snare_1', name: 'Snare', sampleUrl: '/drums/snares/snare1.wav', patterns: createEmptyPatterns(), volume: 80, pan: 0, muted: false, solo: false },
  { id: 'hihat_closed', name: 'HiHat (C)', sampleUrl: '/drums/hihats_closed/hihat_closed1.wav', patterns: createEmptyPatterns(), volume: 70, pan: 0, muted: false, solo: false },
  { id: 'hihat_open', name: 'HiHat (O)', sampleUrl: '/drums/hihats_open/hihat_open1.wav', patterns: createEmptyPatterns(), volume: 70, pan: 0, muted: false, solo: false },
  { id: 'clap_1', name: 'Clap', sampleUrl: '/drums/claps/clap1.wav', patterns: createEmptyPatterns(), volume: 75, pan: 0, muted: false, solo: false },
  { id: 'crash_1', name: 'Crash', sampleUrl: '/drums/crashes/crash1.wav', patterns: createEmptyPatterns(), volume: 70, pan: 0, muted: false, solo: false }
];

export const DEFAULT_CHANNELS: Record<string, ChannelConfig> = {
  master: { id: 'master', name: 'Master', type: 'master', volume: 80, pan: 0, muted: false, solo: false, color: '#ffffff', instrument: 'synth' },
  chords: { id: 'chords', name: 'Acordes', type: 'chords', volume: 80, pan: 0, muted: false, solo: false, color: '#4d627d', instrument: 'synth' },
  melody: { id: 'melody', name: 'Melodía', type: 'melody', volume: 85, pan: 0, muted: false, solo: false, color: '#6880ad', instrument: 'synth' },
  drums: { id: 'drums', name: 'Batería', type: 'drums', volume: 80, pan: 0, muted: false, solo: false, color: '#ffaa00', instrument: 'sampler' }
};

export const DEFAULT_VIEWPORT = { scrollLeft: 0, scrollTop: 600, beatWidth: 40, rowHeight: 20 };

/**
 * Normaliza y migra cualquier formato de sesión antiguo (v1 o parcial) a la estructura canónica SessionV2.
 */
export function migrateLegacyToV2(raw: LegacySessionV1): { session: SessionV2; warnings: string[] } {
  const warnings: string[] = [];

  // 1. Validar y normalizar Transporte (soporta acelerandos extremos hasta 999 BPM)
  const bpm = typeof raw.bpm === 'number' && raw.bpm >= 15 && raw.bpm <= 999 ? raw.bpm : 120;
  const rawKey = typeof raw.key === 'string' ? raw.key : 'C';
  const key: NoteClass = normalizePitchClass(rawKey);
  const scale: ScaleType = (['major', 'minor', 'dorian', 'mixolydian', 'lydian', 'phrygian', 'locrian'].includes(raw.scale as any))
    ? (raw.scale as ScaleType)
    : 'major';
  const timeSignature: TimeSignature = (raw.timeSignature === '3/4' || raw.timeSignature === '6/8') ? raw.timeSignature : '4/4';
  const rawSwing = (raw as any).swing ?? (raw as any).transport?.swing;
  const swing = typeof rawSwing === 'number' && !Number.isNaN(rawSwing) ? Math.max(0, Math.min(1, rawSwing)) : 0;
  const isAutoKey = Boolean(raw.isAutoKey);
  const rawTempoMarkers = (raw as any).transport?.tempoMarkers || (raw as any).tempoMarkers;
  const tempoMarkers: TempoMarker[] = Array.isArray(rawTempoMarkers)
    ? rawTempoMarkers
        .filter((tm: any) => typeof tm === 'object' && typeof tm.bpm === 'number')
        .map((tm: any, index: number) => ({
          id: tm.id || `tm_${Date.now()}_${index}`,
          beat: typeof tm.beat === 'number' ? Math.max(0, tm.beat) : 0,
          bpm: Math.max(15, Math.min(999, tm.bpm))
        }))
        .sort((a: TempoMarker, b: TempoMarker) => a.beat - b.beat)
    : [];

  // 2. Normalizar Armonía
  const chordBlocks: ChordBlock[] = Array.isArray(raw.chordBlocks)
    ? raw.chordBlocks.map((b, index) => ({
        id: b.id || `cb_${Date.now()}_${index}`,
        chord: typeof b.chord === 'string' ? b.chord : 'C',
        startBeat: typeof b.startBeat === 'number' ? b.startBeat : index * 4,
        durationBeats: typeof b.durationBeats === 'number' ? b.durationBeats : 4,
        voicing: b.voicing || 'default',
        inversion: typeof b.inversion === 'number' ? b.inversion : 0,
        type: b.type || 'play',
        bassNote: b.bassNote
      }))
    : [];

  const styleMarkers: StyleMarker[] = Array.isArray((raw as any).styleMarkers)
    ? (raw as any).styleMarkers.map((m: any, index: number) => ({
        id: m.id || `sm_${Date.now()}_${index}`,
        beat: typeof m.beat === 'number' ? m.beat : 0,
        pattern: typeof m.pattern === 'string' ? m.pattern : 'hold'
      }))
    : [];

  const chordOctaveShift = typeof raw.chordOctaveShift === 'number' ? raw.chordOctaveShift : 0;
  const defaultPattern = typeof raw.pattern === 'string' ? raw.pattern : 'hold';

  // 3. Normalizar Pistas y Notas (Unificación del Split-Brain)
  let tracks: PianoRollTrack[] = [];
  const rawNotes: MelodyNote[] = Array.isArray(raw.melodyNotes)
    ? raw.melodyNotes.map((n, index) => {
        const noteName = typeof n.note === 'string' ? n.note : 'C4';
        return {
          id: n.id || `mn_${Date.now()}_${index}`,
          note: noteName,
          midi: typeof n.midi === 'number' ? n.midi : noteToMidi(noteName),
          startBeat: typeof n.startBeat === 'number' ? n.startBeat : 0,
          durationBeats: typeof n.durationBeats === 'number' ? n.durationBeats : 1,
          velocity: typeof n.velocity === 'number' ? n.velocity : 0.8
        };
      })
    : [];

  if (Array.isArray(raw.tracks) && raw.tracks.length > 0) {
    tracks = raw.tracks.map((t, index) => {
      const trackNotes: MelodyNote[] = Array.isArray(t.notes)
        ? t.notes.map((n: any, nIdx: number) => {
            const noteName = typeof n.note === 'string' ? n.note : 'C4';
            return {
              id: n.id || `tn_${Date.now()}_${nIdx}`,
              note: noteName,
              midi: typeof n.midi === 'number' ? n.midi : noteToMidi(noteName),
              startBeat: typeof n.startBeat === 'number' ? n.startBeat : 0,
              durationBeats: typeof n.durationBeats === 'number' ? n.durationBeats : 1,
              velocity: typeof n.velocity === 'number' ? n.velocity : 0.8
            };
          })
        : [];

      return {
        id: t.id || `track_melody_${index + 1}`,
        name: t.name || `Pista ${index + 1}`,
        channelId: t.channelId || (index === 0 ? 'melody' : `ch_${t.id || `track_${index + 1}`}`),
        color: t.color || '#ff00aa',
        notes: trackNotes,
        viewport: t.viewport || { ...DEFAULT_VIEWPORT }
      };
    });

    // Si la primera pista no tiene notas pero existía melodyNotes plano en la raíz, sincronizar
    if (rawNotes.length > 0 && tracks[0].notes.length === 0) {
      tracks[0].notes = rawNotes;
      warnings.push('Se migraron notas planas de melodyNotes a la primera pista de Piano Roll.');
    }
  } else {
    // Si no había tracks definidos (v1 plano), construir la pista inicial
    tracks = [
      {
        id: 'track_melody_1',
        name: 'Melodía 1',
        channelId: 'melody',
        color: '#ff00aa',
        notes: rawNotes,
        viewport: { ...DEFAULT_VIEWPORT }
      }
    ];
    if (rawNotes.length > 0) {
      warnings.push('Sesión Legacy v1: Se creó la pista principal a partir de melodyNotes.');
    }
  }

  const activeTrackId = (raw.activeTrackId && tracks.some(t => t.id === raw.activeTrackId))
    ? raw.activeTrackId
    : tracks[0].id;

  // 4. Normalizar Baterías (migrar cadena secuencial legada a clips lineales)
  const rawChain = Array.isArray(raw.patternChain) ? raw.patternChain : [];
  const patternChain = normalizePatternChainItems(rawChain);
  const isPatternRepeatOn = Boolean(raw.isPatternRepeatOn);
  const activeDrumKitId = typeof raw.activeDrumKitId === 'string' ? raw.activeDrumKitId : 'kit_1';

  let drumChannels: DrumChannel[] = DEFAULT_DRUM_CHANNELS;
  if (Array.isArray(raw.drumChannels)) {
    drumChannels = raw.drumChannels;
  } else if (raw.drumChannels && typeof raw.drumChannels === 'object') {
    drumChannels = Object.values(raw.drumChannels);
  }

  // 5. Normalizar Canales del Mixer
  const channels: Record<string, ChannelConfig> = { ...DEFAULT_CHANNELS };
  if (raw.channels && typeof raw.channels === 'object') {
    Object.keys(raw.channels).forEach(chId => {
      const ch = raw.channels![chId];
      if (ch && typeof ch === 'object') {
        const rawSynth = ch.synthSettings || ch.instrumentParams?.synth || (ch.instrument === 'synth' ? raw.synthSettings : undefined);
        const rawPiano = ch.pianoSettings || ch.instrumentParams?.piano;
        const rawSoundFont = ch.soundfontConfig || ch.instrumentParams?.soundfont;
        channels[chId] = hydrateChannelInstrumentState({
          id: chId,
          name: ch.name || chId,
          type: ch.type || (chId === 'master' ? 'master' : chId === 'chords' ? 'chords' : chId === 'drums' ? 'drums' : 'melody'),
          volume: typeof ch.volume === 'number' ? ch.volume : 80,
          pan: typeof ch.pan === 'number' ? ch.pan : 0,
          muted: Boolean(ch.muted || ch.mute),
          solo: Boolean(ch.solo),
          color: (chId === 'chords' && (!ch.color || ch.color === '#00ffcc' || ch.color === '#00e5ff'))
            ? '#4d627d'
            : (ch.color || '#6880ad'),
          instrument: ch.instrument || 'synth',
          instrumentId: ch.instrumentId,
          synthSettings: rawSynth ? normalizeSynthSettings(rawSynth) : undefined,
          pianoSettings: rawPiano ? normalizePianoSettings(rawPiano) : undefined,
          soundfontConfig: rawSoundFont ? normalizeChannelSoundFontConfig(rawSoundFont) : undefined,
          instrumentParams: ch.instrumentParams
        });
      }
    });
  }

  // Asegurar que cada pista tenga su canal en el mixer
  tracks.forEach(track => {
    if (!channels[track.channelId]) {
      channels[track.channelId] = {
        id: track.channelId,
        name: track.name,
        type: 'synth',
        volume: 80,
        pan: 0,
        muted: false,
        solo: false,
        color: track.color || '#ff00aa',
        instrument: 'synth',
        synthSettings: track.synthSettings ? normalizeSynthSettings(track.synthSettings) : undefined
      };
    }
  });

  const channelOrder = Array.isArray(raw.channelOrder) && raw.channelOrder.length > 0
    ? raw.channelOrder
    : ['master', 'chords', 'melody', 'drums', ...tracks.filter(t => t.channelId !== 'melody').map(t => t.channelId)];

  // 6. Ensamblar SessionV2 Canónica
  const sessionV2: SessionV2 = {
    schemaVersion: 2,
    metadata: {
      title: 'Phosphor Composition',
      createdAt: Date.now(),
      modifiedAt: Date.now(),
      clientVersion: '2.0.0'
    },
    transport: {
      bpm,
      tempoMarkers,
      timeSignature,
      swing,
      key,
      scale,
      isAutoKey
    },
    harmony: {
      chordBlocks,
      styleMarkers,
      chordOctaveShift,
      defaultPattern,
      chordGridSnap: (raw as any).chordGridSnap || (raw as any).harmony?.chordGridSnap || '1',
      chordTimelineViewport: (raw as any).chordTimelineViewport || (raw as any).harmony?.chordTimelineViewport || { scrollLeft: 0, zoomLevel: 1.0 }
    },
    tracks,
    activeTrackId,
    drums: {
      patternChain,
      drumLaneCount: getEffectiveDrumLaneCount(
        patternChain,
        (raw as any).drumLaneCount ?? (raw as any).drums?.drumLaneCount
      ),
      drumLaneMuted: Array.isArray((raw as any).drumLaneMuted)
        ? (raw as any).drumLaneMuted.map(Boolean)
        : Array.isArray((raw as any).drums?.drumLaneMuted)
        ? (raw as any).drums.drumLaneMuted.map(Boolean)
        : [],
      isPatternRepeatOn,
      activeDrumKitId,
      drumChannels,
      customSamples: normalizeSessionCustomSamples((raw as any).customDrumSamples || (raw as any).drums?.customSamples),
      patternLengths: Array.isArray((raw as any).patternLengths)
        ? (raw as any).patternLengths
        : Array.isArray((raw as any).drums?.patternLengths)
        ? (raw as any).drums.patternLengths
        : Array.from({ length: drumChannels[0]?.patterns?.length || 8 }).map(() => 16),
      drumPatternNames: Array.isArray((raw as any).drumPatternNames)
        ? (raw as any).drumPatternNames
        : Array.isArray((raw as any).drums?.drumPatternNames)
        ? (raw as any).drums.drumPatternNames
        : [],
      drumTimelineViewport: (raw as any).drumTimelineViewport || (raw as any).drums?.drumTimelineViewport || { scrollLeft: 0, zoomLevel: 1.0 }
    },
    mixer: {
      channels,
      channelOrder
    },
    audio: {
      tracks: (raw as any).audio?.tracks || (raw as any).audioTracks || [],
      clips: (raw as any).audio?.clips || (raw as any).audioClips || [],
      latencyMs: (raw as any).audio?.latencyMs ?? 20
    },
    ui: {
      isCrtEnabled: raw.isCrtEnabled,
      crtParams: raw.crtParams,
      isKeyboardMelodyEnabled: raw.isKeyboardMelodyEnabled,
      isKeyboardChromatic: raw.isKeyboardChromatic,
      keyboardCenterNote: raw.keyboardCenterNote || 'C4',
      isAutoSuggestions: raw.isAutoSuggestions
    }
  };

  return { session: sessionV2, warnings };
}

/**
 * Deserializa una sesión desde un objeto JSON o string garantizando validación y migración.
 */
export function deserializeSession(rawInput: unknown): { session: SessionV2; warnings: string[] } {
  let parsedObj: any = rawInput;

  if (typeof rawInput === 'string') {
    try {
      parsedObj = JSON.parse(rawInput);
    } catch (e) {
      throw new Error(`JSON de sesión inválido: ${(e as Error).message}`);
    }
  }

  if (!parsedObj || typeof parsedObj !== 'object') {
    throw new Error('La estructura de la sesión debe ser un objeto válido.');
  }

  // Si ya es un schemaVersion: 2 válido con campos completos
  if (parsedObj.schemaVersion === 2 && parsedObj.transport && parsedObj.tracks && parsedObj.harmony) {
    if (parsedObj.drums) {
      let drumChannels = parsedObj.drums.drumChannels;
      if (!Array.isArray(drumChannels) || drumChannels.length === 0) {
        if (drumChannels && typeof drumChannels === 'object' && Object.values(drumChannels).length > 0) {
          parsedObj.drums.drumChannels = Object.values(drumChannels);
        } else {
          parsedObj.drums.drumChannels = DEFAULT_DRUM_CHANNELS;
        }
      }
      if (!Array.isArray(parsedObj.drums.patternLengths)) {
        parsedObj.drums.patternLengths = Array.from({ 
          length: parsedObj.drums.drumChannels[0]?.patterns?.length || 8 
        }).map(() => 16);
      }
      if (Array.isArray(parsedObj.drums.patternChain)) {
        parsedObj.drums.patternChain = normalizePatternChainItems(parsedObj.drums.patternChain);
      }
      parsedObj.drums.drumLaneCount = getEffectiveDrumLaneCount(
        parsedObj.drums.patternChain,
        parsedObj.drums.drumLaneCount
      );
      parsedObj.drums.drumLaneMuted = Array.isArray(parsedObj.drums.drumLaneMuted)
        ? parsedObj.drums.drumLaneMuted.map(Boolean)
        : [];
      parsedObj.drums.customSamples = normalizeSessionCustomSamples(parsedObj.drums.customSamples);
    }
    // Normalizar instrumentos, synthSettings, pianoSettings, soundfontConfig e instrumentParams en todos los canales
    if (parsedObj.mixer?.channels) {
      Object.keys(parsedObj.mixer.channels).forEach((chId) => {
        const ch = parsedObj.mixer.channels[chId];
        if (ch) {
          parsedObj.mixer.channels[chId] = hydrateChannelInstrumentState(ch);
        }
      });
    }
    if (parsedObj.soundfonts?.assets) {
      const normAssets = normalizeSessionSoundFonts(parsedObj.soundfonts.assets);
      parsedObj.soundfonts = normAssets ? { assets: normAssets } : undefined;
    }
    return { session: parsedObj as SessionV2, warnings: [] };
  }

  // Si es un formato legacy v1 o un volcado plano de Zustand
  return migrateLegacyToV2(parsedObj as LegacySessionV1);
}

/**
 * Serializa el estado de la aplicación en una estructura limpia SessionV2.
 */
export function serializeSession(state: any, metadataUpdates?: Partial<SessionMetadata>): SessionV2 {
  const synchronizedTracks: PianoRollTrack[] = (state.tracks || []).map((t: PianoRollTrack) => {
    const notes = t.id === state.activeTrackId && state.melodyNotes ? state.melodyNotes : (t.notes || []);
    return {
      ...t,
      notes,
      ...(Array.isArray(t.regions) && t.regions.length > 0 ? { regions: t.regions } : {})
    };
  });

  return {
    schemaVersion: 2,
    metadata: {
      title: metadataUpdates?.title || (state.projectTitle && state.projectTitle !== 'Sin título' ? state.projectTitle : 'Phosphor Project'),
      author: metadataUpdates?.author,
      createdAt: metadataUpdates?.createdAt || Date.now(),
      modifiedAt: Date.now(),
      clientVersion: '2.0.0'
    },
    transport: {
      bpm: state.bpm || 120,
      tempoMarkers: state.tempoMarkers || [],
      timeSignature: state.timeSignature || '4/4',
      swing: typeof state.swing === 'number' ? state.swing : 0,
      key: state.key || 'C',
      scale: state.scale || 'major',
      isAutoKey: Boolean(state.isAutoKey)
    },
    harmony: {
      chordBlocks: state.chordBlocks || [],
      styleMarkers: state.styleMarkers || [],
      chordOctaveShift: state.chordOctaveShift || 0,
      defaultPattern: state.pattern || 'hold',
      chordGridSnap: state.chordGridSnap || '1',
      chordTimelineViewport: state.chordTimelineViewport || { scrollLeft: 0, zoomLevel: 1.0 }
    },
    tracks: synchronizedTracks,
    activeTrackId: state.activeTrackId || synchronizedTracks[0]?.id || 'track_melody_1',
    drums: {
      patternChain: state.patternChain || [],
      drumLaneCount: getEffectiveDrumLaneCount(state.patternChain, state.drumLaneCount),
      drumLaneMuted: Array.isArray(state.drumLaneMuted) ? state.drumLaneMuted.map(Boolean) : [],
      isPatternRepeatOn: Boolean(state.isPatternRepeatOn),
      activeDrumKitId: state.activeDrumKitId || 'kit_1',
      drumChannels: state.drumChannels || DEFAULT_DRUM_CHANNELS,
      customSamples: normalizeSessionCustomSamples(state.customDrumSamples),
      patternLengths: state.patternLengths || Array.from({ length: (state.drumChannels || DEFAULT_DRUM_CHANNELS)[0]?.patterns?.length || 8 }).map(() => 16),
      drumPatternNames: state.drumPatternNames || [],
      currentDrumPatternEdit: state.currentDrumPatternEdit,
      drumTimelineViewport: state.drumTimelineViewport || { scrollLeft: 0, zoomLevel: 1.0 }
    },
    mixer: {
      channels: (() => {
        const baseChannels: Record<string, ChannelConfig> = {
          ...(state.channels || DEFAULT_CHANNELS),
          chords: {
            ...((state.channels || DEFAULT_CHANNELS).chords),
            instrument: (state.channels || DEFAULT_CHANNELS).chords?.instrument || (state.instrumentType === 'piano' ? 'piano' : 'synth')
          },
          melody: {
            ...((state.channels || DEFAULT_CHANNELS).melody),
            instrument: (state.channels || DEFAULT_CHANNELS).melody?.instrument || (state.instrumentType === 'piano' ? 'piano' : 'synth')
          }
        };
        const out: Record<string, ChannelConfig> = {};
        for (const [chId, ch] of Object.entries(baseChannels)) {
          out[chId] = hydrateChannelInstrumentState(ch);
        }
        return out;
      })(),
      channelOrder: state.channelOrder || ['master', 'chords', 'melody', 'drums']
    },
    audio: {
      tracks: state.audioTracks || [],
      clips: state.audioClips || [],
      latencyMs: state.audioLatencyCalibrationMs ?? 20
    },
    ...(() => {
      const allAssets = normalizeSessionSoundFonts(state.soundfonts);
      if (!allAssets || allAssets.length === 0) return {};
      const referencedIds = new Set<string>();
      const channelsObj: Record<string, ChannelConfig> = state.channels || {};
      for (const ch of Object.values(channelsObj)) {
        const sfId = ch?.soundfontConfig?.soundfontId || ch?.instrumentParams?.soundfont?.soundfontId;
        if (sfId) referencedIds.add(sfId);
      }
      const referencedAssets = allAssets.filter((a) => referencedIds.has(a.id));
      return referencedAssets.length > 0 ? { soundfonts: { assets: referencedAssets } } : {};
    })(),
    ui: {
      isCrtEnabled: state.isCrtEnabled,
      crtParams: state.crtParams,
      isKeyboardMelodyEnabled: state.isKeyboardMelodyEnabled,
      isKeyboardChromatic: state.isKeyboardChromatic,
      keyboardCenterNote: state.keyboardCenterNote || 'C4',
      isAutoSuggestions: state.isAutoSuggestions
    }
  };
}

/**
 * Exporta el estado a una cadena formateada JSON v2 lista para descarga.
 */
export function exportSessionToJson(state: any, metadataUpdates?: Partial<SessionMetadata>): string {
  const session = serializeSession(state, metadataUpdates);
  return JSON.stringify(session, null, 2);
}
