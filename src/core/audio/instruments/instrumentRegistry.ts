/**
 * instrumentRegistry.ts
 * Registro canónico y escalable de instrumentos musicales de Phosphor Composer.
 * Añadir un nuevo sintetizador dedicado o instrumento sampleado consiste únicamente en
 * registrar aquí su definición + su motor DSP + su editor visual en InstrumentStudioModal.
 */

import type {
  ChannelConfig,
  ChannelInstrument,
  ChannelSoundFontConfig,
  InstrumentId,
  PianoSamplerSettings,
  SynthSettings
} from '../../../utils/typeDefinitions';
import { DEFAULT_SYNTH_SETTINGS, normalizeSynthSettings } from '../engine/synthPresets';
import { DEFAULT_PIANO_SETTINGS, normalizePianoSettings } from './pianoPresets';

export type InstrumentCategory = 'keys' | 'synth' | 'strings' | 'bass' | 'sampler';

export interface InstrumentDefinition {
  id: InstrumentId;
  /** Nombre comercial visible en el catálogo y cabecera */
  name: string;
  /** Nombre compacto para botones de cabecera de pista */
  shortName: string;
  /** Etiqueta de categoría (minimalista) */
  category: InstrumentCategory;
  categoryLabel: string;
  /** Descriptor breve (2-3 palabras) */
  tagline: string;
  /** Motor subyacente para routing DSP */
  engineType: 'sampler' | 'synth' | 'soundfont';
  /** Valor legacy equivalente para retrocompatibilidad en ChannelConfig.instrument */
  legacyInstrument: ChannelInstrument;
  /** Color Phosphor característico */
  accentColor: string;
  /** ID del paquete de muestras descargable bajo demanda (null = DSP nativo o bancos del usuario) */
  packId: string | null;
  /** Etiqueta de peso / muestras para transparencia en la cuadrícula */
  packLabel: string;
}

export const INSTRUMENT_REGISTRY: Record<InstrumentId, InstrumentDefinition> = {
  piano: {
    id: 'piano',
    name: 'Phosphor Grand',
    shortName: 'Grand',
    category: 'keys',
    categoryLabel: 'SAMPLER',
    tagline: 'Acoustic Concert Piano',
    engineType: 'sampler',
    legacyInstrument: 'piano',
    accentColor: '#60a5fa',
    packId: 'piano-acoustic-v1',
    packLabel: '9 muestras · bajo demanda'
  },
  synth: {
    id: 'synth',
    name: 'Phosphor-1',
    shortName: 'Phosphor-1',
    category: 'synth',
    categoryLabel: 'ANALOG SYNTH',
    tagline: 'Dual-Osc Virtual Analog',
    engineType: 'synth',
    legacyInstrument: 'synth',
    accentColor: '#a78bfa',
    packId: null,
    packLabel: 'DSP nativo instantáneo'
  },
  soundfont: {
    id: 'soundfont',
    name: 'Phosphor Sampler',
    shortName: 'SF Sampler',
    category: 'sampler',
    categoryLabel: 'SOUNDFONT',
    tagline: 'SoundFont SF2 / SF3',
    engineType: 'soundfont',
    legacyInstrument: 'soundfont',
    accentColor: '#f59e0b',
    packId: null,
    packLabel: 'SF2 / SF3 bajo demanda'
  }
};

export const INSTRUMENT_ORDER: InstrumentId[] = ['piano', 'synth', 'soundfont'];

export function getAllInstrumentDefinitions(): InstrumentDefinition[] {
  return INSTRUMENT_ORDER.map((id) => INSTRUMENT_REGISTRY[id]);
}

export function getInstrumentDefinition(id: InstrumentId): InstrumentDefinition {
  return INSTRUMENT_REGISTRY[id] || INSTRUMENT_REGISTRY.synth;
}

export function isRegisteredInstrumentId(raw: unknown): raw is InstrumentId {
  return typeof raw === 'string' && raw in INSTRUMENT_REGISTRY;
}

/**
 * Resuelve el InstrumentId canónico de un canal, 100% retrocompatible con proyectos legacy
 * que solo tenían `channel.instrument: 'piano' | 'synth' | 'soundfont'`.
 */
export function resolveChannelInstrumentId(channel?: Partial<ChannelConfig> | null): InstrumentId {
  if (!channel) return 'synth';
  if (isRegisteredInstrumentId(channel.instrumentId)) {
    return channel.instrumentId;
  }
  if (channel.instrument === 'piano') return 'piano';
  if (channel.instrument === 'soundfont') return 'soundfont';
  return 'synth';
}

export function getChannelSynthParams(channel?: Partial<ChannelConfig> | null): SynthSettings {
  const fromMap = channel?.instrumentParams?.synth;
  const raw = (fromMap && typeof fromMap === 'object' ? fromMap : channel?.synthSettings) as
    | Partial<SynthSettings>
    | undefined;
  return normalizeSynthSettings(raw || DEFAULT_SYNTH_SETTINGS);
}

export function getChannelPianoParams(channel?: Partial<ChannelConfig> | null): PianoSamplerSettings {
  const fromMap = channel?.instrumentParams?.piano;
  const raw = (fromMap && typeof fromMap === 'object' ? fromMap : channel?.pianoSettings) as
    | Partial<PianoSamplerSettings>
    | undefined;
  return normalizePianoSettings(raw || DEFAULT_PIANO_SETTINGS);
}

export function getChannelSoundFontParams(
  channel?: Partial<ChannelConfig> | null
): ChannelSoundFontConfig | undefined {
  const fromMap = channel?.instrumentParams?.soundfont;
  const raw = (fromMap && typeof fromMap === 'object' ? fromMap : channel?.soundfontConfig) as
    | ChannelSoundFontConfig
    | undefined;
  if (!raw || !raw.soundfontId) return undefined;
  return raw;
}

/**
 * Etiqueta corta unificada para mostrar en cabeceras de pistas y barras de control.
 * En SoundFont muestra "SF <Patch>" (ej. "SF Strings", "SF EPiano 1").
 */
export function getChannelInstrumentBadgeLabel(channel?: Partial<ChannelConfig> | null): string {
  const instId = resolveChannelInstrumentId(channel);
  if (instId === 'soundfont') {
    const sfCfg = getChannelSoundFontParams(channel);
    const patchName = sfCfg?.patchName?.trim();
    return patchName ? `SF ${patchName}` : 'SF Sampler';
  }
  return getInstrumentDefinition(instId).shortName;
}

/**
 * Devuelve la lista única de packIds efectivamente requeridos por los canales de un proyecto.
 * Ignora `master` y `drums` (que tienen su propio gestor de kits).
 */
export function getRequiredPackIdsForChannels(
  channels?: Record<string, Partial<ChannelConfig>> | null
): string[] {
  if (!channels) return [];
  const packs = new Set<string>();
  for (const [chId, ch] of Object.entries(channels)) {
    if (!ch || chId === 'master' || chId === 'drums' || ch.type === 'master' || ch.type === 'drums') {
      continue;
    }
    const instId = resolveChannelInstrumentId(ch);
    const def = getInstrumentDefinition(instId);
    if (def.packId) {
      packs.add(def.packId);
    }
  }
  return Array.from(packs);
}
