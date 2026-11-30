/**
 * ChannelInstrumentManager.ts
 * Gestor unificado y dinámico de instrumentos musicales por canal (Sintetizadores Virtuales y Samplers de Piano).
 * Elimina cualquier dependencia de canales fijos o hardcodeados permitiendo paridad total en N canales.
 */

import * as Tone from 'tone';
import type {
  ChannelConfig,
  ChannelInstrument,
  ChannelSoundFontConfig,
  InstrumentId,
  PianoSamplerSettings,
  SynthSettings
} from '../../../utils/typeDefinitions';
import type { MixerGraph } from './MixerGraph';
import { PhosphorAnalogSynth } from './PhosphorAnalogSynth';
import { normalizeSynthSettings } from './synthPresets';
import { PianoSampler } from '../pianoSampler';
import type { SoundFontSampler } from '../soundfont/WebAudioFontEngine';
import {
  getChannelPianoParams,
  getChannelSoundFontParams,
  getChannelSynthParams,
  resolveChannelInstrumentId
} from '../instruments/instrumentRegistry';
import { instrumentAssetLoader } from '../instruments/instrumentAssetLoader';

export class ChannelInstrumentManager {
  private synths = new Map<string, PhosphorAnalogSynth>();
  private pianos = new Map<string, PianoSampler>();
  private soundfonts = new Map<string, SoundFontSampler>();
  private soundfontPendingConfigs = new Map<string, ChannelSoundFontConfig | undefined>();
  private soundfontMod: typeof import('../soundfont/WebAudioFontEngine') | null = null;
  private soundfontModPromise: Promise<typeof import('../soundfont/WebAudioFontEngine')> | null = null;
  private mixerGraph: MixerGraph;
  private isSustainActive = false;
  private currentBpm = 120;

  constructor(mixerGraph: MixerGraph) {
    this.mixerGraph = mixerGraph;
  }

  private async ensureSoundFontModule(): Promise<typeof import('../soundfont/WebAudioFontEngine')> {
    if (this.soundfontMod) return this.soundfontMod;
    if (!this.soundfontModPromise) {
      this.soundfontModPromise = import('../soundfont/WebAudioFontEngine').then((mod) => {
        this.soundfontMod = mod;
        return mod;
      });
    }
    return this.soundfontModPromise;
  }

  public setBpm(bpm: number) {
    const safe = Number.isFinite(bpm) && bpm > 0 ? Math.max(20, Math.min(300, bpm)) : 120;
    if (safe === this.currentBpm) return;
    this.currentBpm = safe;
    this.synths.forEach((synth) => {
      try { synth.setBpm?.(safe); } catch (_) {}
    });
    this.pianos.forEach((piano) => {
      try { piano.setBpm(safe); } catch (_) {}
    });
  }

  /**
   * Obtiene o instancia el sintetizador analógico conectado al canal del mezclador.
   */
  public getChannelSynth(channelId: string): PhosphorAnalogSynth {
    let synth = this.synths.get(channelId);
    if (!synth) {
      const channelNode = this.mixerGraph.getChannelNode(channelId);
      try {
        synth = new PhosphorAnalogSynth(channelId, undefined, channelNode.volumeNode);
        synth.setBpm(this.currentBpm);
        if (this.isSustainActive) {
          synth.setSettings({ envelope: { ...synth.getSettings().envelope, release: 2.5 } });
        }
      } catch (_) {
        let settings = normalizeSynthSettings();
        synth = {
          getSettings: () => settings,
          setSettings: (next: Partial<SynthSettings>) => {
            settings = normalizeSynthSettings({ ...settings, ...next });
          },
          triggerAttackRelease: () => {},
          triggerAttack: () => {},
          triggerRelease: () => {},
          releaseAll: () => {},
          getWaveformData: (t?: Float32Array) => t || new Float32Array(512),
          getFrequencyData: (t?: Float32Array) => t || new Float32Array(64),
          disconnectAnalysers: () => {},
          dispose: () => {}
        } as unknown as PhosphorAnalogSynth;
      }
      this.synths.set(channelId, synth);
    }
    return synth;
  }

  /**
   * Obtiene o instancia el sampler de piano conectado al canal del mezclador.
   */
  public getChannelPiano(channelId: string): PianoSampler {
    let piano = this.pianos.get(channelId);
    if (!piano) {
      const channelNode = this.mixerGraph.getChannelNode(channelId);
      piano = new PianoSampler(channelNode.volumeNode);
      piano.setBpm(this.currentBpm);
      if (this.isSustainActive) {
        piano.pedalDown();
      }
      this.pianos.set(channelId, piano);
    }
    return piano;
  }

  public isPianoLoaded(channelId: string): boolean {
    const piano = this.pianos.get(channelId);
    return piano ? piano.loaded : false;
  }

  public isPianoLoading(channelId: string): boolean {
    const piano = this.pianos.get(channelId);
    return piano ? piano.isLoading : false;
  }

  /**
   * Obtiene o instancia de forma perezosa el sampler SoundFont conectado al canal del mezclador.
   */
  public async getChannelSoundFontAsync(channelId: string): Promise<SoundFontSampler> {
    let sf = this.soundfonts.get(channelId);
    if (!sf) {
      const mod = await this.ensureSoundFontModule();
      sf = this.soundfonts.get(channelId);
      if (!sf) {
        const channelNode = this.mixerGraph.getChannelNode(channelId);
        sf = new mod.SoundFontSampler(channelNode.volumeNode);
        if (this.isSustainActive) {
          sf.pedalDown();
        }
        const pendingCfg = this.soundfontPendingConfigs.get(channelId);
        if (pendingCfg) {
          sf.setConfig(pendingCfg);
        }
        this.soundfonts.set(channelId, sf);
      }
    }
    return sf;
  }

  public updateSoundFontConfig(channelId: string, config?: ChannelSoundFontConfig): void {
    this.soundfontPendingConfigs.set(channelId, config);
    const existing = this.soundfonts.get(channelId);
    if (existing) {
      existing.setConfig(config);
      return;
    }
    if (!config?.soundfontId) return;
    this.getChannelSoundFontAsync(channelId)
      .then((sf) => {
        sf.setConfig(this.soundfontPendingConfigs.get(channelId));
      })
      .catch(() => {});
  }

  public releaseChannelSoundFont(channelId: string): void {
    const sf = this.soundfonts.get(channelId);
    if (sf) {
      try { sf.dispose(); } catch (_) {}
      this.soundfonts.delete(channelId);
    }
    this.soundfontPendingConfigs.delete(channelId);
  }

  /**
   * Precarga de forma asíncrona todos los samplers de piano, soundfonts y sintetizadores para los canales activos.
   */
  public async preloadChannelInstruments(channels: Record<string, ChannelConfig>): Promise<void> {
    if (!channels) return;

    // 1. Carga perezosa estricta: descarga SOLO los packs usados por los canales activos del proyecto
    await instrumentAssetLoader.ensurePacksForChannels(channels);

    const loadPromises: Promise<unknown>[] = [];

    // 2. Instanciar y sincronizar samplers, soundfonts y sintes únicamente para su instrumento activo
    Object.entries(channels).forEach(([channelId, config]) => {
      if (!config || channelId === 'master' || channelId === 'drums' || config.type === 'master' || config.type === 'drums') {
        return;
      }
      const instId = resolveChannelInstrumentId(config);
      if (instId === 'piano') {
        const piano = this.getChannelPiano(channelId);
        piano.setSettings(getChannelPianoParams(config));
        if (!piano.loaded && !piano.isLoading) {
          loadPromises.push(piano.load());
        }
      } else if (instId === 'soundfont') {
        const sfCfg = getChannelSoundFontParams(config);
        this.soundfontPendingConfigs.set(channelId, sfCfg);
        if (sfCfg?.soundfontId) {
          loadPromises.push(
            this.getChannelSoundFontAsync(channelId).then((sf) => {
              sf.setConfig(sfCfg);
              return sf.load();
            })
          );
        }
      } else {
        const synth = this.getChannelSynth(channelId);
        synth.setSettings(getChannelSynthParams(config));
      }
    });

    if (loadPromises.length > 0) {
      await Promise.allSettled(loadPromises);
    }
  }

  /**
   * Dispara una nota o conjunto de notas según el instrumento asignado al canal.
   */
  public triggerAttackRelease(
    channelId: string,
    instrument: ChannelInstrument | InstrumentId,
    notes: string | string[],
    duration: number | string,
    time?: number,
    velocity = 0.8
  ) {
    if (instrument === 'soundfont') {
      const sf = this.soundfonts.get(channelId);
      if (sf?.loaded) {
        sf.triggerAttackRelease(notes, duration, time, velocity);
        return;
      }
      const pending = sf?.getConfig() || this.soundfontPendingConfigs.get(channelId);
      if (pending?.soundfontId) {
        if (sf && !sf.isLoading) {
          sf.load().catch(() => {});
        } else if (!sf) {
          this.getChannelSoundFontAsync(channelId)
            .then((inst) => {
              inst.setConfig(pending);
              return inst.load();
            })
            .catch(() => {});
        }
      }
      return;
    }

    if (instrument === 'piano') {
      const piano = this.getChannelPiano(channelId);
      if (piano.loaded) {
        piano.triggerAttackRelease(notes, duration, time, velocity);
        return;
      }
      if (!piano.isLoading) {
        piano.load().catch(() => {});
      }
    }
    const synth = this.getChannelSynth(channelId);
    synth.triggerAttackRelease(notes, duration, time, velocity);
  }

  /**
   * Inicia el ataque continuo de una nota.
   */
  public keyDown(
    channelId: string,
    instrument: ChannelInstrument | InstrumentId,
    note: string,
    time?: number,
    velocity = 0.8
  ) {
    if (instrument === 'soundfont') {
      const sf = this.soundfonts.get(channelId);
      if (sf?.loaded) {
        sf.keyDown({ note, time, velocity });
        return;
      }
      const pending = sf?.getConfig() || this.soundfontPendingConfigs.get(channelId);
      if (pending?.soundfontId) {
        if (sf && !sf.isLoading) {
          sf.load().catch(() => {});
        } else if (!sf) {
          this.getChannelSoundFontAsync(channelId)
            .then((inst) => {
              inst.setConfig(pending);
              return inst.load();
            })
            .catch(() => {});
        }
      }
      return;
    }

    if (instrument === 'piano') {
      const piano = this.getChannelPiano(channelId);
      if (piano.loaded) {
        piano.keyDown({ note, time, velocity });
        return;
      }
      if (!piano.isLoading) {
        piano.load().catch(() => {});
      }
    }
    const synth = this.getChannelSynth(channelId);
    synth.triggerAttack(note, time, velocity);
  }

  /**
   * Libera la nota sostenida.
   */
  public keyUp(
    channelId: string,
    instrument: ChannelInstrument | InstrumentId,
    note: string,
    time?: number
  ) {
    if (instrument === 'soundfont') {
      const sf = this.soundfonts.get(channelId);
      sf?.keyUp({ note, time });
      return;
    }

    if (instrument === 'piano') {
      const piano = this.getChannelPiano(channelId);
      if (piano.loaded) {
        piano.keyUp({ note, time });
        return;
      }
    }
    const synth = this.getChannelSynth(channelId);
    synth.triggerRelease(note, time);
  }

  public updateSynthSettings(settings: Partial<SynthSettings>, channelId?: string) {
    if (!settings) return;
    if (channelId) {
      const synth = this.getChannelSynth(channelId);
      synth.setSettings(settings);
    } else {
      this.synths.forEach((synth) => {
        synth.setSettings(settings);
      });
    }
  }

  public updatePianoSettings(settings: Partial<PianoSamplerSettings>, channelId?: string) {
    if (!settings) return;
    if (channelId) {
      const piano = this.getChannelPiano(channelId);
      piano.setSettings(settings);
    } else {
      this.pianos.forEach((piano) => {
        piano.setSettings(settings);
      });
    }
  }

  public updateSustain(sustain: boolean) {
    this.isSustainActive = sustain;
    const releaseTime = sustain ? 2.5 : 0.8;

    this.synths.forEach((synth) => {
      synth.setSettings({ envelope: { ...synth.getSettings().envelope, release: releaseTime } });
    });

    this.pianos.forEach((piano) => {
      try {
        if (sustain) piano.pedalDown();
        else piano.pedalUp();
      } catch (e) {
        console.warn('Error al aplicar sustain en el piano:', e);
      }
    });

    this.soundfonts.forEach((sf) => {
      try {
        if (sustain) sf.pedalDown();
        else sf.pedalUp();
      } catch (e) {
        console.warn('Error al aplicar sustain en SoundFont:', e);
      }
    });
  }

  public getChannelWaveform(channelId: string, target?: Float32Array): Float32Array {
    const synth = this.getChannelSynth(channelId);
    return synth.getWaveformData(target);
  }

  public getChannelFrequency(channelId: string, target?: Float32Array): Float32Array {
    const synth = this.getChannelSynth(channelId);
    return synth.getFrequencyData(target);
  }

  public disconnectAnalysers() {
    this.synths.forEach((synth) => {
      try { synth.disconnectAnalysers(); } catch (_) {}
    });
  }

  public releaseAll(time?: number) {
    const triggerTime = time !== undefined ? time : Tone.now();
    this.synths.forEach((synth) => {
      try { synth.releaseAll(triggerTime); } catch (_) {}
    });
    this.pianos.forEach((piano) => {
      try { piano.stopAll(); } catch (_) {}
    });
    this.soundfonts.forEach((sf) => {
      try { sf.stopAll(); } catch (_) {}
    });
  }

  public stopAll() {
    this.releaseAll();
  }

  public syncActiveChannels(activeChannelIds: string[]) {
    const activeSet = new Set(activeChannelIds);

    // Limpiar sintetizadores de canales que fueron eliminados
    for (const [chId, synth] of this.synths.entries()) {
      if (!activeSet.has(chId) && chId !== 'chords' && chId !== 'melody') {
        try { synth.dispose(); } catch (_) {}
        this.synths.delete(chId);
      }
    }

    // Limpiar samplers de piano de canales eliminados
    for (const [chId, piano] of this.pianos.entries()) {
      if (!activeSet.has(chId) && chId !== 'chords' && chId !== 'melody') {
        try { piano.dispose(); } catch (_) {}
        this.pianos.delete(chId);
      }
    }

    // Limpiar samplers SoundFont de canales eliminados
    for (const [chId, sf] of this.soundfonts.entries()) {
      if (!activeSet.has(chId) && chId !== 'chords' && chId !== 'melody') {
        try { sf.dispose(); } catch (_) {}
        this.soundfonts.delete(chId);
        this.soundfontPendingConfigs.delete(chId);
      }
    }
  }

  public dispose() {
    this.releaseAll();
    this.synths.forEach((synth) => {
      try { synth.dispose(); } catch (_) {}
    });
    this.synths.clear();

    this.pianos.forEach((piano) => {
      try { piano.dispose(); } catch (_) {}
    });
    this.pianos.clear();

    this.soundfonts.forEach((sf) => {
      try { sf.dispose(); } catch (_) {}
    });
    this.soundfonts.clear();
    this.soundfontPendingConfigs.clear();
  }
}
