/**
 * PhosphorAnalogSynth.ts
 * Sintetizador analógico virtual polifónico de alto rendimiento, baja latencia y True DSP Bypass.
 * 
 * Arquitectura:
 * - Multi-oscilador híbrido (OSC 1, OSC 2, Sub-Osc, Noise Generator bajo demanda)
 * - Grafo DSP con True Dynamic Bypass: Los nodos de FX (Freeverb, Chorus, Delay, Drive) se desconectan
 *   del audio thread cuando están apagados o su mix es 0, consumiendo 0% CPU.
 * - Parameter Diffing ultra-eficiente para cero caídas de frames en manipulación de perillas.
 * - Transposición rápida con aritmética entera y cero Garbage Collection.
 */

import * as Tone from 'tone';
import type { SynthSettings } from '../../../utils/typeDefinitions';
import { normalizeSynthSettings } from './synthPresets';
import { noteToMidi, midiToNote } from '../../music/pitchClass';
import { PhosphorWorkletNode } from '../worklet/PhosphorWorkletNode';

/**
 * Transpone una nota musical (ej: "C4") por octavas y semitonos mediante aritmética entera pura (0 GC).
 */
function transposeNoteFast(noteName: string, octaves: number, semi: number): string {
  if (!noteName) return 'C4';
  if (octaves === 0 && semi === 0) return noteName;
  const midi = noteToMidi(noteName);
  const transposed = Math.max(12, Math.min(127, midi + octaves * 12 + semi));
  return midiToNote(transposed);
}

export class PhosphorAnalogSynth {
  public id: string;
  private settings: SynthSettings;

  // Nodo AudioWorklet (Motor de síntesis DSP en el hilo de audio nativo del SO)
  private workletNode: PhosphorWorkletNode | null = null;
  private isWorkletSupported = false;
  private usingIntegratedWorklet = false;
  private shelfFilterNode: Tone.BiquadFilter | null = null;
  private isShelfFilterConnected = false;

  // Oscilador Principal 1 (Fallback Tone.PolySynth)
  private osc1Synth: Tone.PolySynth | null = null;
  private osc1Gain: Tone.Gain | null = null;

  // Osciladores Secundarios (Fallback bajo demanda)
  private osc2Synth: Tone.PolySynth | null = null;
  private osc2Gain: Tone.Gain | null = null;

  private subSynth: Tone.PolySynth | null = null;
  private subGain: Tone.Gain | null = null;

  // Generador de Ruido Real (Fallback bajo demanda)
  private noiseSynth: Tone.NoiseSynth | null = null;
  private noiseGain: Tone.Gain | null = null;

  // Sumador de Mezcla y Salida Calibrada (Fallback bajo demanda)
  private mixerSumNode: Tone.Gain | null = null;
  private fxInputNode: Tone.Gain | null = null;
  public outputNode: Tone.Gain;

  // Nodos DSP con True Dynamic Bypass (creados e insertados solo en fallback)
  private vibratoNode: Tone.Vibrato | null = null;
  private driveNode: Tone.Distortion | null = null;
  private filterNode: Tone.Filter | null = null;
  private lfoAmpNode: Tone.Gain | null = null;
  private chorusNode: Tone.Chorus | null = null;
  private delayNode: Tone.FeedbackDelay | null = null;
  private reverbNode: Tone.Freeverb | null = null;

  // Analizadores Bajo Demanda
  private analyserNode: Tone.Analyser | null = null;
  private fftNode: Tone.Analyser | null = null;
  private isAnalyserActive = false;

  // Ecualizador Gráfico 4-Bandas (Fallback Offline)
  private eqLowNode: Tone.BiquadFilter | null = null;
  private eqLowMidNode: Tone.BiquadFilter | null = null;
  private eqHighMidNode: Tone.BiquadFilter | null = null;
  private eqHighNode: Tone.BiquadFilter | null = null;

  // LFO
  private lfoNode: Tone.LFO | null = null;
  private currentLfoTarget: 'cutoff' | 'pitch' | 'amp' | 'none' = 'none';

  private isDisposed = false;

  constructor(id: string, initialSettings?: Partial<SynthSettings>, destinationNode?: Tone.ToneAudioNode) {
    this.id = id;
    this.settings = normalizeSynthSettings(initialSettings);

    // 1. Salida principal calibrada (0.6 = -4.4 dB)
    this.outputNode = new Tone.Gain(0.6 * (this.settings.masterGain ?? 1.0));
    if (destinationNode) {
      this.outputNode.connect(destinationNode);
    }

    // 2. Detección de contexto offline vs tiempo real antes de construir grafo Tone fallback
    const rawContext = Tone.getContext().rawContext as any;
    const isOffline = Boolean(
      Tone.getContext().isOffline ||
      (typeof OfflineAudioContext !== 'undefined' && rawContext instanceof OfflineAudioContext) ||
      rawContext?.constructor?.name === 'OfflineAudioContext' ||
      rawContext?._nativeOfflineAudioContext ||
      typeof rawContext?.startRendering === 'function'
    );
    this.isWorkletSupported = !isOffline && typeof AudioWorkletNode !== 'undefined' && typeof rawContext?.audioWorklet?.addModule === 'function';

    if (this.isWorkletSupported) {
      try {
        this.workletNode = new PhosphorWorkletNode(this.id, rawContext);
        if (this.workletNode.hasIntegratedFx) {
          // Conexión directa zero-overhead: AudioWorklet WASM+FX -> [shelfFilterNode opcional] -> outputNode
          this.usingIntegratedWorklet = true;
          this.syncIntegratedWorkletRouting(this.settings);
          this.outputNode.gain.value = this.getOutputGain(this.settings.masterGain);
          return;
        }
        this.ensureFallbackGraph();
        this.rebuildAudioGraph();
        this.workletNode.connect(this.fxInputNode!);
        this.workletNode.setSettings(this.settings);
      } catch (err) {
        console.warn(`[PhosphorAnalogSynth] Falló AudioWorklet para ${this.id}, operando en fallback PolySynth:`, err);
        this.workletNode = null;
        this.isWorkletSupported = false;
        this.usingIntegratedWorklet = false;
        this.ensureFallbackGraph();
        this.rebuildAudioGraph();
      }
    } else {
      this.ensureFallbackGraph();
      this.rebuildAudioGraph();
    }

    // Evitar doble escalado de masterGain cuando el AudioWorklet DSP lo aplica internamente
    this.outputNode.gain.value = this.getOutputGain(this.settings.masterGain);

    // Si estamos en render offline, inicializar inmediatamente las voces de fallback para el timeline
    if (isOffline) {
      this.initFallbackSynths();
    }

    // 7. Sincronizar LFO fallback
    this.applyLFO();
  }

  private isExtendedBiquadFilter(type?: string): type is 'lowshelf' | 'highshelf' | 'peaking' {
    return type === 'lowshelf' || type === 'highshelf' || type === 'peaking';
  }

  /**
   * Enruta el worklet WASM integrado directamente a outputNode para LP/HP/BP/Notch,
   * o inserta un Tone.BiquadFilter nativo para curvas de bajos/agudos/campana (lowshelf/highshelf/peaking).
   */
  private syncIntegratedWorkletRouting(next: SynthSettings): void {
    if (!this.workletNode) return;
    const f = next.filter;
    const useExtended = Boolean(f?.enabled && this.isExtendedBiquadFilter(f.type));

    if (useExtended) {
      // Bypass del filtro SVF interno en WASM para que la señal limpia entre al filtro Shelf/Peak
      this.workletNode.setSettings({
        ...next,
        filter: { ...f, enabled: false }
      });

      const safeFreq = Math.max(20, Math.min(20000, f.frequency));
      const safeQ = Math.max(0.1, Math.min(20, f.Q));
      const safeGain = Math.max(-15, Math.min(15, f.gain ?? 0));

      if (!this.shelfFilterNode) {
        this.shelfFilterNode = new Tone.BiquadFilter({
          type: f.type as BiquadFilterType,
          frequency: safeFreq,
          Q: safeQ,
          gain: safeGain
        });
      } else {
        this.shelfFilterNode.type = f.type as BiquadFilterType;
        this.shelfFilterNode.frequency.rampTo(safeFreq, 0.015);
        this.shelfFilterNode.Q.rampTo(safeQ, 0.015);
        this.shelfFilterNode.gain.rampTo(safeGain, 0.015);
      }

      if (!this.isShelfFilterConnected) {
        try { this.workletNode.disconnect(); } catch {}
        try { this.shelfFilterNode.disconnect(); } catch {}
        this.workletNode.connect(this.shelfFilterNode);
        this.shelfFilterNode.connect(this.outputNode);
        this.isShelfFilterConnected = true;
      }
    } else {
      this.workletNode.setSettings(next);
      if (this.isShelfFilterConnected || !this.shelfFilterNode) {
        if (this.isShelfFilterConnected) {
          try { this.workletNode.disconnect(); } catch {}
          if (this.shelfFilterNode) {
            try { this.shelfFilterNode.disconnect(); } catch {}
          }
          this.isShelfFilterConnected = false;
        }
        try { this.workletNode.disconnect(); } catch {}
        this.workletNode.connect(this.outputNode);
      }
    }
  }

  public setBpm(bpm: number) {
    this.workletNode?.setBpm(bpm);
  }

  private ensureFallbackGraph() {
    if (!this.fxInputNode) this.fxInputNode = new Tone.Gain(1.0);
    if (!this.mixerSumNode) this.mixerSumNode = new Tone.Gain(1.0);
    if (!this.lfoAmpNode) this.lfoAmpNode = new Tone.Gain(1.0);
    if (!this.filterNode) {
      const filter = this.settings.filter;
      const safeToneFilterType =
        filter.enabled && !this.isExtendedBiquadFilter(filter.type) ? filter.type : 'lowpass';
      this.filterNode = new Tone.Filter({
        frequency: filter.enabled ? Math.max(20, Math.min(20000, filter.frequency)) : 20000,
        type: safeToneFilterType,
        Q: filter.enabled ? filter.Q : 1,
        rolloff: filter.rolloff === -24 ? -24 : -12
      });
    }
  }

  private getOutputGain(masterGain?: number): number {
    if (this.isWorkletSupported && this.workletNode) {
      return 0.6;
    }
    return 0.6 * (masterGain ?? 1.0);
  }

  private initFallbackSynths() {
    if (this.osc1Synth) return;
    this.ensureFallbackGraph();
    this.osc1Gain = new Tone.Gain(this.settings.osc1?.volume ?? 0.8);
    this.osc1Gain.connect(this.mixerSumNode!);

    this.osc1Synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: this.mapWaveType(this.settings.osc1?.waveType || 'triangle') },
      envelope: { ...this.settings.envelope },
      portamento: this.settings.glide || 0
    });
    this.osc1Synth.maxPolyphony = 6;
    this.osc1Synth.connect(this.osc1Gain);

    this.syncSecondarySources();
  }

  private mapWaveType(wave?: string): any {
    if (wave === 'pulse') return 'square';
    if (wave && ['sine', 'triangle', 'square', 'sawtooth'].includes(wave)) {
      return wave;
    }
    return 'triangle';
  }

  /**
   * Reconstruye dinámicamente la cadena de efectos en serie conectando SOLO los nodos activos.
   * Si un efecto está apagado o su mix es 0, queda completamente desconectado del grafo Web Audio (0% CPU).
   */
  private rebuildAudioGraph() {
    if (this.isDisposed || this.usingIntegratedWorklet) return;
    this.ensureFallbackGraph();

    // Desconectar etapas intermedias de fallback y FX
    try { this.mixerSumNode!.disconnect(); } catch (_) {}
    if (this.vibratoNode) try { this.vibratoNode.disconnect(); } catch (_) {}
    if (this.driveNode) try { this.driveNode.disconnect(); } catch (_) {}
    try { this.filterNode!.disconnect(); } catch (_) {}
    try { this.lfoAmpNode!.disconnect(); } catch (_) {}
    if (this.eqLowNode) try { this.eqLowNode.disconnect(); } catch (_) {}
    if (this.eqLowMidNode) try { this.eqLowMidNode.disconnect(); } catch (_) {}
    if (this.eqHighMidNode) try { this.eqHighMidNode.disconnect(); } catch (_) {}
    if (this.eqHighNode) try { this.eqHighNode.disconnect(); } catch (_) {}
    try { this.fxInputNode!.disconnect(); } catch (_) {}
    if (this.chorusNode) try { this.chorusNode.disconnect(); } catch (_) {}
    if (this.delayNode) try { this.delayNode.disconnect(); } catch (_) {}
    if (this.reverbNode) try { this.reverbNode.disconnect(); } catch (_) {}
    
    // Resetear el target de LFO actual para que applyLFO() se vea forzado a re-inicializar
    // los valores base (ej: frequency.value = 0) la próxima vez que se llame.
    this.currentLfoTarget = 'none';

    // --- PARTE 1: CADENA PRE-FX DE FALLBACK (Osciladores -> VCF/Drive/Amp/EQ -> fxInputNode) ---
    let fallbackChain: Tone.ToneAudioNode = this.mixerSumNode!;

    // 0. Etapa de Modulación de Tono / Pitch Vibrato (Solo si LFO pitch activo y depth > 0.01)
    const lfo = this.settings.lfo;
    const isPitchLfoActive = Boolean(lfo?.enabled && lfo?.target === 'pitch' && (lfo?.depth ?? 0) > 0.01);
    if (isPitchLfoActive) {
      const rate = Math.max(0.1, Math.min(20, lfo?.rate ?? 2.5));
      const depth = Math.max(0.01, Math.min(1, lfo?.depth ?? 0.25));
      const waveType = lfo?.waveType === 'random' ? 'sine' : (lfo?.waveType || 'sine');

      if (!this.vibratoNode) {
        this.vibratoNode = new Tone.Vibrato({
          frequency: rate,
          depth: depth * 0.9,
          type: waveType as any
        });
      } else {
        this.vibratoNode.frequency.rampTo(rate, 0.02);
        this.vibratoNode.depth.value = depth * 0.9;
        this.vibratoNode.type = waveType as any;
      }
      fallbackChain.connect(this.vibratoNode);
      fallbackChain = this.vibratoNode;
    } else if (this.vibratoNode) {
      try { this.vibratoNode.dispose(); } catch (_) {}
      this.vibratoNode = null;
    }

    // 1. Etapa de Saturación / Drive (Solo si drive > 0.02)
    const filter = this.settings.filter;
    const driveVal = Math.max(0, Math.min(1, filter.drive ?? 0));
    if (driveVal > 0.02) {
      if (!this.driveNode) {
        this.driveNode = new Tone.Distortion({ distortion: driveVal * 0.4, oversample: 'none' });
      } else {
        this.driveNode.distortion = driveVal * 0.4;
      }
      fallbackChain.connect(this.driveNode);
      fallbackChain = this.driveNode;
    }

    // 2. Etapa de Filtro VCF (Solo si filter.enabled === true)
    if (filter.enabled && this.filterNode) {
      if (this.isExtendedBiquadFilter(filter.type)) {
        if (!this.shelfFilterNode) {
          this.shelfFilterNode = new Tone.BiquadFilter({
            type: filter.type,
            frequency: Math.max(20, Math.min(20000, filter.frequency)),
            Q: Math.max(0.1, Math.min(20, filter.Q)),
            gain: Math.max(-15, Math.min(15, filter.gain ?? 0))
          });
        } else {
          this.shelfFilterNode.type = filter.type;
          this.shelfFilterNode.frequency.value = Math.max(20, Math.min(20000, filter.frequency));
          this.shelfFilterNode.Q.value = Math.max(0.1, Math.min(20, filter.Q));
          this.shelfFilterNode.gain.value = Math.max(-15, Math.min(15, filter.gain ?? 0));
        }
        fallbackChain.connect(this.shelfFilterNode);
        fallbackChain = this.shelfFilterNode;
      } else {
        this.filterNode.type = filter.type;
        this.filterNode.rolloff = filter.rolloff === -24 ? -24 : -12;
        this.filterNode.frequency.value = Math.max(20, Math.min(20000, filter.frequency));
        this.filterNode.Q.value = Math.max(0.1, Math.min(20, filter.Q));
        fallbackChain.connect(this.filterNode);
        fallbackChain = this.filterNode;
      }
    }

    // 3. Etapa de Modulación de Amplitud (LFO Amp Tremolo)
    if (this.lfoAmpNode) {
      fallbackChain.connect(this.lfoAmpNode);
      fallbackChain = this.lfoAmpNode;
    }

    // 3.5. Ecualizador Gráfico 4-Bandas (Fallback Offline)
    const eq = this.settings.eq;
    if (eq && eq.enabled) {
      if (!this.eqLowNode) this.eqLowNode = new Tone.BiquadFilter(100, 'lowshelf');
      this.eqLowNode.gain.value = eq.low ?? 0;

      if (!this.eqLowMidNode) this.eqLowMidNode = new Tone.BiquadFilter(500, 'peaking');
      this.eqLowMidNode.Q.value = 1.0;
      this.eqLowMidNode.gain.value = eq.lowMid ?? 0;

      if (!this.eqHighMidNode) this.eqHighMidNode = new Tone.BiquadFilter(2800, 'peaking');
      this.eqHighMidNode.Q.value = 1.0;
      this.eqHighMidNode.gain.value = eq.highMid ?? 0;

      if (!this.eqHighNode) this.eqHighNode = new Tone.BiquadFilter(10000, 'highshelf');
      this.eqHighNode.gain.value = eq.high ?? 0;

      fallbackChain.connect(this.eqLowNode);
      this.eqLowNode.connect(this.eqLowMidNode);
      this.eqLowMidNode.connect(this.eqHighMidNode);
      this.eqHighMidNode.connect(this.eqHighNode);
      fallbackChain = this.eqHighNode;
    }

    // La síntesis de fallback se conecta al bus de entrada de efectos
    fallbackChain.connect(this.fxInputNode!);

    // --- PARTE 2: FX RACK UNIFICADO (fxInputNode -> Chorus -> Delay -> Reverb -> outputNode) ---
    // Tanto el AudioWorklet en tiempo real como la síntesis fallback offline pasan por este rack
    let fxChain: Tone.ToneAudioNode = this.fxInputNode!;

    // 4. Etapa de Chorus (Solo si chorus.enabled && mix > 0.01)
    const fx = this.settings.fx;
    const isChorusActive = Boolean(fx?.chorus?.enabled && (fx.chorus.mix ?? 0) > 0.01);
    if (isChorusActive) {
      if (!this.chorusNode) {
        this.chorusNode = new Tone.Chorus({
          frequency: fx?.chorus?.rate ?? 1.5,
          delayTime: 3.5,
          depth: fx?.chorus?.depth ?? 0.4,
          wet: fx!.chorus.mix ?? 0.3
        });
      } else {
        this.chorusNode.frequency.value = fx?.chorus?.rate ?? 1.5;
        this.chorusNode.depth = fx?.chorus?.depth ?? 0.4;
        this.chorusNode.wet.value = fx!.chorus.mix ?? 0.3;
      }
      try { this.chorusNode.start(); } catch (_) {}
      fxChain.connect(this.chorusNode);
      fxChain = this.chorusNode;
    } else if (this.chorusNode) {
      try { this.chorusNode.stop(); } catch (_) {}
    }

    // 5. Etapa de Delay (Solo si delay.enabled && mix > 0.01)
    const isDelayActive = Boolean(fx?.delay?.enabled && (fx.delay.mix ?? 0) > 0.01);
    if (isDelayActive) {
      if (!this.delayNode) {
        this.delayNode = new Tone.FeedbackDelay({
          delayTime: fx?.delay?.time ?? '8n',
          feedback: Math.min(0.75, fx?.delay?.feedback ?? 0.25),
          wet: Math.min(0.55, fx!.delay.mix ?? 0.2)
        });
      } else {
        this.delayNode.delayTime.value = fx?.delay?.time ?? '8n' as any;
        this.delayNode.feedback.value = Math.min(0.75, fx?.delay?.feedback ?? 0.25);
        this.delayNode.wet.value = Math.min(0.55, fx!.delay.mix ?? 0.2);
      }
      fxChain.connect(this.delayNode);
      fxChain = this.delayNode;
    }

    // 6. Etapa de Reverb (Solo si reverb.enabled && mix > 0.01)
    const isReverbActive = Boolean(fx?.reverb?.enabled && (fx.reverb.mix ?? 0) > 0.01);
    if (isReverbActive) {
      if (!this.reverbNode) {
        this.reverbNode = new Tone.Freeverb({
          roomSize: Math.max(0.1, Math.min(0.9, (fx?.reverb?.decay ?? 1.8) / 4)),
          dampening: 2400,
          wet: fx!.reverb.mix ?? 0.15
        });
      } else {
        this.reverbNode.roomSize.value = Math.max(0.1, Math.min(0.9, (fx?.reverb?.decay ?? 1.8) / 4));
        this.reverbNode.dampening = 2400;
        this.reverbNode.wet.value = fx!.reverb.mix ?? 0.15;
      }
      fxChain.connect(this.reverbNode);
      fxChain = this.reverbNode;
    }

    // Conectar el final del FX Rack a la salida principal calibrada
    fxChain.connect(this.outputNode);
  }

  private syncSecondarySources() {
    if (!this.mixerSumNode) return;
    // OSC 2
    const osc2 = this.settings.osc2;
    if (osc2 && osc2.enabled && (osc2.volume ?? 0) > 0) {
      if (!this.osc2Synth) {
        this.osc2Gain = new Tone.Gain(osc2.volume);
        this.osc2Gain.connect(this.mixerSumNode!);
        this.osc2Synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: this.mapWaveType(osc2.waveType || 'sawtooth') },
          envelope: { ...this.settings.envelope },
          portamento: this.settings.glide || 0
        });
        this.osc2Synth.maxPolyphony = 6;
        this.osc2Synth.connect(this.osc2Gain);
      } else {
        if (this.osc2Gain) this.osc2Gain.gain.rampTo(osc2.volume, 0.02);
      }
    } else if (this.osc2Gain) {
      this.osc2Gain.gain.rampTo(0, 0.02);
    }

    // SUB OSC
    const sub = this.settings.subOsc;
    if (sub && sub.enabled && (sub.volume ?? 0) > 0) {
      if (!this.subSynth) {
        this.subGain = new Tone.Gain(sub.volume);
        this.subGain.connect(this.mixerSumNode!);
        this.subSynth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: this.mapWaveType(sub.waveType || 'sine') },
          envelope: { ...this.settings.envelope },
          portamento: this.settings.glide || 0
        });
        this.subSynth.maxPolyphony = 4;
        this.subSynth.connect(this.subGain);
      } else {
        if (this.subGain) this.subGain.gain.rampTo(sub.volume, 0.02);
      }
    } else if (this.subGain) {
      this.subGain.gain.rampTo(0, 0.02);
    }

    // NOISE GENERATOR REAL
    const noise = this.settings.noise;
    if (noise && noise.enabled && (noise.volume ?? 0) > 0) {
      if (!this.noiseSynth) {
        this.noiseGain = new Tone.Gain(noise.volume * 0.4);
        this.noiseGain.connect(this.mixerSumNode!);
        this.noiseSynth = new Tone.NoiseSynth({
          noise: { type: (noise.type || 'white') as any },
          envelope: {
            attack: Math.max(0.001, this.settings.envelope.attack),
            decay: Math.max(0.01, this.settings.envelope.decay),
            sustain: Math.max(0, Math.min(1, this.settings.envelope.sustain)),
            release: Math.max(0.01, this.settings.envelope.release)
          }
        });
        this.noiseSynth.connect(this.noiseGain);
      } else if (this.noiseGain) {
        this.noiseGain.gain.rampTo(noise.volume * 0.4, 0.02);
      }
    } else if (this.noiseGain) {
      this.noiseGain.gain.rampTo(0, 0.02);
    }
  }

  /**
   * Actualización ultra-rápida y atómica de parámetros sin recargar innecesariamente las voces de audio (0 Lag).
   */
  public setSettings(newSettings: Partial<SynthSettings>) {
    if (this.isDisposed) return;
    const prev = this.settings;
    const next = normalizeSynthSettings({ ...this.settings, ...newSettings });
    this.settings = next;

    try {
      // 0. Actualizar AudioWorklet DSP si está activo
      if (this.workletNode) {
        if (this.usingIntegratedWorklet) {
          this.syncIntegratedWorkletRouting(next);
          return;
        }
        this.workletNode.setSettings(next);
      }

      // 1. Oscilador 1 (Fallback Tone.PolySynth)
      const osc1Next = next.osc1!;
      const osc1Prev = prev.osc1;
      if (this.osc1Gain && (osc1Prev?.volume !== osc1Next.volume || osc1Prev?.enabled !== osc1Next.enabled)) {
        this.osc1Gain.gain.rampTo(osc1Next.enabled ? osc1Next.volume : 0, 0.02);
      }
      if (this.osc1Synth && osc1Prev?.waveType !== osc1Next.waveType) {
        this.osc1Synth.set({ oscillator: { type: this.mapWaveType(osc1Next.waveType) } });
      }
      if (this.osc1Synth && osc1Prev?.detune !== osc1Next.detune) {
        this.osc1Synth.set({ detune: osc1Next.detune });
      }

      // Envolvente de Amplitud (Fallback)
      const envPrev = prev.envelope;
      const envNext = next.envelope;
      if (
        this.osc1Synth &&
        (envPrev.attack !== envNext.attack ||
        envPrev.decay !== envNext.decay ||
        envPrev.sustain !== envNext.sustain ||
        envPrev.release !== envNext.release)
      ) {
        const cleanEnv = {
          attack: Math.max(0.001, envNext.attack),
          decay: Math.max(0.001, envNext.decay),
          sustain: Math.max(0, Math.min(1, envNext.sustain)),
          release: Math.max(0.001, envNext.release)
        };
        this.osc1Synth.set({ envelope: cleanEnv });
        if (this.osc2Synth) this.osc2Synth.set({ envelope: cleanEnv });
        if (this.subSynth) this.subSynth.set({ envelope: cleanEnv });
        if (this.noiseSynth) {
          try {
            this.noiseSynth.envelope.attack = cleanEnv.attack;
            this.noiseSynth.envelope.decay = cleanEnv.decay;
            this.noiseSynth.envelope.sustain = cleanEnv.sustain;
            this.noiseSynth.envelope.release = cleanEnv.release;
          } catch (_) {}
        }
      }

      // Glide / Portamento (Fallback)
      if (this.osc1Synth && prev.glide !== next.glide) {
        const portamento = next.glide || 0;
        this.osc1Synth.set({ portamento });
        if (this.osc2Synth) this.osc2Synth.set({ portamento });
        if (this.subSynth) this.subSynth.set({ portamento });
      }

      // 2. Verificar si la topología del grafo DSP cambió (activar/desactivar efectos)
      const fPrev = prev.filter;
      const fNext = next.filter;
      const fxPrev = prev.fx;
      const fxNext = next.fx;
      const lfoPrev = prev.lfo;
      const lfoNext = next.lfo;

      const eqPrev = prev.eq;
      const eqNext = next.eq;

      const isPitchLfoPrev = Boolean(lfoPrev?.enabled && lfoPrev?.target === 'pitch' && (lfoPrev?.depth ?? 0) > 0.01);
      const isPitchLfoNext = Boolean(lfoNext?.enabled && lfoNext?.target === 'pitch' && (lfoNext?.depth ?? 0) > 0.01);

      const topologyChanged =
        fPrev.enabled !== fNext.enabled ||
        fPrev.type !== fNext.type ||
        fPrev.rolloff !== fNext.rolloff ||
        (Math.abs(fPrev.drive ?? 0) > 0.02) !== (Math.abs(fNext.drive ?? 0) > 0.02) ||
        isPitchLfoPrev !== isPitchLfoNext ||
        Boolean(eqPrev?.enabled) !== Boolean(eqNext?.enabled) ||
        Boolean(fxPrev?.chorus?.enabled && (fxPrev.chorus.mix ?? 0) > 0.01) !== Boolean(fxNext?.chorus?.enabled && (fxNext.chorus?.mix ?? 0) > 0.01) ||
        Boolean(fxPrev?.delay?.enabled && (fxPrev.delay.mix ?? 0) > 0.01) !== Boolean(fxNext?.delay?.enabled && (fxNext.delay?.mix ?? 0) > 0.01) ||
        Boolean(fxPrev?.reverb?.enabled && (fxPrev.reverb.mix ?? 0) > 0.01) !== Boolean(fxNext?.reverb?.enabled && (fxNext.reverb?.mix ?? 0) > 0.01);

      if (topologyChanged) {
        this.rebuildAudioGraph();
      } else {
        // Actualizaciones continuas de parámetros si el grafo ya está conectado
        if (fNext.enabled && this.filterNode) {
          if (fPrev.frequency !== fNext.frequency) {
            this.filterNode.frequency.rampTo(Math.max(20, Math.min(20000, fNext.frequency)), 0.02);
          }
          if (fPrev.Q !== fNext.Q) {
            this.filterNode.Q.rampTo(Math.max(0.1, Math.min(20, fNext.Q)), 0.02);
          }
        }
        if (this.driveNode && fPrev.drive !== fNext.drive) {
          this.driveNode.distortion = Math.max(0, Math.min(1, fNext.drive ?? 0)) * 0.4;
        }
        if (eqNext?.enabled) {
          if (this.eqLowNode && eqPrev?.low !== eqNext.low) this.eqLowNode.gain.rampTo(eqNext.low, 0.02);
          if (this.eqLowMidNode && eqPrev?.lowMid !== eqNext.lowMid) this.eqLowMidNode.gain.rampTo(eqNext.lowMid, 0.02);
          if (this.eqHighMidNode && eqPrev?.highMid !== eqNext.highMid) this.eqHighMidNode.gain.rampTo(eqNext.highMid, 0.02);
          if (this.eqHighNode && eqPrev?.high !== eqNext.high) this.eqHighNode.gain.rampTo(eqNext.high, 0.02);
        }
        if (this.chorusNode && fxNext?.chorus) {
          if (fxPrev?.chorus?.mix !== fxNext.chorus.mix) this.chorusNode.wet.rampTo(fxNext.chorus.mix, 0.02);
          if (fxPrev?.chorus?.depth !== fxNext.chorus.depth) this.chorusNode.depth = fxNext.chorus.depth;
          if (fxPrev?.chorus?.rate !== fxNext.chorus.rate) this.chorusNode.frequency.rampTo(fxNext.chorus.rate, 0.02);
        }
        if (this.delayNode && fxNext?.delay) {
          if (fxPrev?.delay?.time !== fxNext.delay.time) this.delayNode.delayTime.value = fxNext.delay.time as any;
          if (fxPrev?.delay?.mix !== fxNext.delay.mix) this.delayNode.wet.rampTo(fxNext.delay.mix, 0.02);
          if (fxPrev?.delay?.feedback !== fxNext.delay.feedback) this.delayNode.feedback.rampTo(Math.min(0.85, fxNext.delay.feedback), 0.02);
        }
        if (this.reverbNode && fxNext?.reverb) {
          if (fxPrev?.reverb?.mix !== fxNext.reverb.mix) this.reverbNode.wet.rampTo(fxNext.reverb.mix, 0.02);
          if (fxPrev?.reverb?.decay !== fxNext.reverb.decay) this.reverbNode.roomSize.rampTo(Math.max(0.1, Math.min(0.9, fxNext.reverb.decay / 4)), 0.02);
        }
        if (prev.masterGain !== next.masterGain && this.currentLfoTarget !== 'amp') {
          this.outputNode.gain.rampTo(this.getOutputGain(next.masterGain), 0.02);
        }
      }

      // 4. Sincronizar fuentes secundarias de fallback si están instanciadas
      if (this.osc1Synth) {
        this.syncSecondarySources();

        if (this.osc2Synth && next.osc2) {
          if (prev.osc2?.waveType !== next.osc2.waveType) {
            this.osc2Synth.set({ oscillator: { type: this.mapWaveType(next.osc2.waveType) } });
          }
          if (prev.osc2?.detune !== next.osc2.detune) {
            this.osc2Synth.set({ detune: next.osc2.detune });
          }
        }

        if (this.subSynth && next.subOsc) {
          if (prev.subOsc?.waveType !== next.subOsc.waveType) {
            this.subSynth.set({ oscillator: { type: this.mapWaveType(next.subOsc.waveType) } });
          }
        }
      }

      // 5. Sincronizar LFO
      this.applyLFO();
    } catch (e) {
      console.warn('Error aplicando parámetros al sinte:', e);
    }
  }

  private cleanupLfoConnections() {
    if (this.lfoNode) {
      try {
        this.lfoNode.stop();
        this.lfoNode.disconnect();
        this.lfoNode.dispose();
      } catch (_) {}
      this.lfoNode = null;
    }

    // 1. Restaurar frecuencia estática del filtro VCF
    if (this.filterNode && this.currentLfoTarget === 'cutoff') {
      try {
        this.filterNode.frequency.cancelScheduledValues(0);
        this.filterNode.frequency.value = this.settings.filter.enabled ? this.settings.filter.frequency : 20000;
      } catch (_) {}
    }

    // 2. Restaurar ganancia estática de modulación de amplitud (Tremolo)
    if (this.lfoAmpNode && this.currentLfoTarget === 'amp') {
      try {
        this.lfoAmpNode.gain.cancelScheduledValues(0);
        this.lfoAmpNode.gain.value = 1.0;
      } catch (_) {}
    }

    // 3. Restaurar ganancia estática de salida
    if (this.outputNode && this.currentLfoTarget !== 'none') {
      try {
        this.outputNode.gain.cancelScheduledValues(0);
        this.outputNode.gain.value = this.getOutputGain(this.settings.masterGain);
      } catch (_) {}
    }

    this.currentLfoTarget = 'none';
  }

  private applyLFO() {
    if (this.usingIntegratedWorklet) return;
    try {
      const lfo = this.settings.lfo;
      if (!lfo || !lfo.enabled || (lfo.depth ?? 0) <= 0) {
        this.cleanupLfoConnections();
        return;
      }

      const rate = Math.max(0.1, Math.min(20, lfo.rate ?? 2.5));
      const depth = Math.max(0.01, Math.min(1, lfo.depth ?? 0.25));
      const newTarget = lfo.target || 'cutoff';
      const waveType = lfo.waveType === 'random' ? 'sine' : (lfo.waveType || 'sine');

      // 1. Modulación de Tono / Pitch Vibrato
      if (newTarget === 'pitch') {
        if (this.currentLfoTarget !== 'pitch') {
          this.cleanupLfoConnections();
          this.currentLfoTarget = 'pitch';
        }
        if (!this.vibratoNode) {
          this.rebuildAudioGraph();
        }
        if (this.vibratoNode) {
          this.vibratoNode.frequency.rampTo(rate, 0.02);
          this.vibratoNode.depth.value = depth * 0.9;
          this.vibratoNode.type = waveType as any;
        }
        return;
      }

      // Si teníamos vibratoNode activo y cambiamos a otro target, remover vibrato del grafo
      if (this.vibratoNode) {
        this.rebuildAudioGraph();
      }

      // 2. Modulación de VCF (Cutoff) o Amp (Tremolo) mediante Tone.LFO
      if (this.currentLfoTarget !== newTarget) {
        this.cleanupLfoConnections();
      }

      if (!this.lfoNode) {
        this.lfoNode = new Tone.LFO({
          frequency: rate,
          type: waveType as any,
          min: 100,
          max: 5000
        });
        this.lfoNode.start();
      } else {
        this.lfoNode.frequency.rampTo(rate, 0.02);
        this.lfoNode.type = waveType as any;
      }

      if (newTarget === 'cutoff' && this.settings.filter.enabled && this.filterNode) {
        const baseCutoff = Math.max(50, Math.min(18000, this.settings.filter.frequency || 5000));
        const minCutoff = Math.max(20, baseCutoff * Math.pow(0.5, depth * 3.5));
        const maxCutoff = Math.min(20000, baseCutoff * Math.pow(2.0, depth * 3.5));
        this.lfoNode.min = minCutoff;
        this.lfoNode.max = maxCutoff;

        if (this.currentLfoTarget !== 'cutoff') {
          this.filterNode.frequency.cancelScheduledValues(0);
          this.filterNode.frequency.value = 0;
          this.lfoNode.connect(this.filterNode.frequency);
          this.currentLfoTarget = 'cutoff';
        }
      } else if (newTarget === 'amp' && this.lfoAmpNode) {
        this.lfoNode.min = Math.max(0, 1.0 - depth);
        this.lfoNode.max = 1.0;

        if (this.currentLfoTarget !== 'amp') {
          this.lfoAmpNode.gain.cancelScheduledValues(0);
          this.lfoAmpNode.gain.value = 0;
          this.lfoNode.connect(this.lfoAmpNode.gain);
          this.currentLfoTarget = 'amp';
        }
      }
    } catch (e) {
      console.warn('Error aplicando modulación LFO:', e);
    }
  }

  public getSettings(): SynthSettings {
    return { ...this.settings };
  }

  /**
   * Disparo seguro y atómico de notas polifónicas con cero lag.
   */
  public triggerAttackRelease(
    notes: string | string[],
    duration: number | string,
    time?: number,
    velocity = 0.8
  ) {
    if (this.isDisposed) return;
    const noteArray = Array.isArray(notes) ? notes : [notes];
    const triggerTime = time !== undefined ? time : Tone.now();
    const durSec = typeof duration === 'number' ? duration : Tone.Time(duration).toSeconds();

    // 0. Si el AudioWorklet está listo, delegar directamente al motor DSP del SO (Zero CPU en JS thread)
    if (this.workletNode && this.isWorkletSupported && this.workletNode.ready) {
      this.workletNode.triggerAttackRelease(noteArray, durSec, triggerTime, velocity);
      return;
    }

    this.initFallbackSynths();

    // 1. OSC 1 (Fallback Tone.PolySynth)
    if (this.settings.osc1?.enabled && (this.settings.osc1.volume ?? 0) > 0 && this.osc1Synth) {
      const osc1Notes = noteArray.map((n) =>
        transposeNoteFast(n, this.settings.osc1?.octave ?? 0, this.settings.osc1?.semi ?? 0)
      );
      try {
        this.osc1Synth.triggerAttackRelease(osc1Notes, durSec, triggerTime, velocity);
      } catch (_) {}
    }

    // 2. OSC 2 (Fallback)
    if (this.osc2Synth && this.settings.osc2?.enabled && (this.settings.osc2.volume ?? 0) > 0) {
      const osc2Notes = noteArray.map((n) =>
        transposeNoteFast(n, this.settings.osc2?.octave ?? 0, this.settings.osc2?.semi ?? 0)
      );
      try {
        this.osc2Synth.triggerAttackRelease(osc2Notes, durSec, triggerTime, velocity);
      } catch (_) {}
    }

    // 3. Sub-oscilador (Fallback)
    if (this.subSynth && this.settings.subOsc?.enabled && (this.settings.subOsc.volume ?? 0) > 0) {
      const subNotes = noteArray.map((n) =>
        transposeNoteFast(n, this.settings.subOsc?.octave ?? -1, 0)
      );
      try {
        this.subSynth.triggerAttackRelease(subNotes, durSec, triggerTime, velocity);
      } catch (_) {}
    }

    // 4. Ruido Real (Fallback)
    if (this.noiseSynth && this.settings.noise?.enabled && (this.settings.noise.volume ?? 0) > 0) {
      try {
        this.noiseSynth.triggerAttackRelease(durSec, triggerTime, velocity * 0.4);
      } catch (_) {}
    }
  }

  public triggerAttack(notes: string | string[], time?: number, velocity = 0.8) {
    if (this.isDisposed) return;
    const noteArray = Array.isArray(notes) ? notes : [notes];
    const triggerTime = time !== undefined ? time : Tone.now();

    if (this.workletNode && this.isWorkletSupported && this.workletNode.ready) {
      this.workletNode.triggerAttack(noteArray, triggerTime, velocity);
      return;
    }

    this.initFallbackSynths();

    if (this.settings.osc1?.enabled && this.osc1Synth) {
      const osc1Notes = noteArray.map((n) =>
        transposeNoteFast(n, this.settings.osc1?.octave ?? 0, this.settings.osc1?.semi ?? 0)
      );
      try { this.osc1Synth.triggerAttack(osc1Notes, triggerTime, velocity); } catch (_) {}
    }

    if (this.osc2Synth && this.settings.osc2?.enabled && (this.settings.osc2.volume ?? 0) > 0) {
      const osc2Notes = noteArray.map((n) =>
        transposeNoteFast(n, this.settings.osc2?.octave ?? 0, this.settings.osc2?.semi ?? 0)
      );
      try { this.osc2Synth.triggerAttack(osc2Notes, triggerTime, velocity); } catch (_) {}
    }

    if (this.subSynth && this.settings.subOsc?.enabled && (this.settings.subOsc.volume ?? 0) > 0) {
      const subNotes = noteArray.map((n) =>
        transposeNoteFast(n, this.settings.subOsc?.octave ?? -1, 0)
      );
      try { this.subSynth.triggerAttack(subNotes, triggerTime, velocity); } catch (_) {}
    }

    if (this.noiseSynth && this.settings.noise?.enabled && (this.settings.noise.volume ?? 0) > 0) {
      try { this.noiseSynth.triggerAttack(triggerTime, velocity * 0.4); } catch (_) {}
    }
  }

  public triggerRelease(notes?: string | string[], time?: number) {
    if (this.isDisposed) return;
    const triggerTime = time !== undefined ? time : Tone.now();

    if (this.workletNode && this.isWorkletSupported && this.workletNode.ready) {
      this.workletNode.triggerRelease(notes, triggerTime);
      return;
    }

    if (notes) {
      const noteArray = Array.isArray(notes) ? notes : [notes];
      if (this.settings.osc1?.enabled && this.osc1Synth) {
        const osc1Notes = noteArray.map((n) =>
          transposeNoteFast(n, this.settings.osc1?.octave ?? 0, this.settings.osc1?.semi ?? 0)
        );
        try { this.osc1Synth.triggerRelease(osc1Notes, triggerTime); } catch (_) {}
      }

      if (this.osc2Synth && this.settings.osc2?.enabled) {
        const osc2Notes = noteArray.map((n) =>
          transposeNoteFast(n, this.settings.osc2?.octave ?? 0, this.settings.osc2?.semi ?? 0)
        );
        try { this.osc2Synth.triggerRelease(osc2Notes, triggerTime); } catch (_) {}
      }

      if (this.subSynth && this.settings.subOsc?.enabled) {
        const subNotes = noteArray.map((n) =>
          transposeNoteFast(n, this.settings.subOsc?.octave ?? -1, 0)
        );
        try { this.subSynth.triggerRelease(subNotes, triggerTime); } catch (_) {}
      }

      if (this.noiseSynth) {
        try { this.noiseSynth.triggerRelease(triggerTime); } catch (_) {}
      }
    } else {
      this.releaseAll(triggerTime);
    }
  }

  public releaseAll(time?: number) {
    if (this.isDisposed) return;
    const triggerTime = time !== undefined ? time : Tone.now();

    if (this.workletNode && this.isWorkletSupported && this.workletNode.ready) {
      this.workletNode.allNotesOff(triggerTime);
    }

    if (this.osc1Synth) try { this.osc1Synth.releaseAll(triggerTime); } catch (_) {}
    if (this.osc2Synth) try { this.osc2Synth.releaseAll(triggerTime); } catch (_) {}
    if (this.subSynth) try { this.subSynth.releaseAll(triggerTime); } catch (_) {}
    if (this.noiseSynth) try { this.noiseSynth.triggerRelease(triggerTime); } catch (_) {}
  }

  /**
   * Analizadores bajo demanda (Lazy-loaded): Se conectan solo al solicitar datos visuales
   */
  public getWaveformData(target?: Float32Array): Float32Array {
    if (this.isDisposed) return target || new Float32Array(512);
    try {
      if (!this.analyserNode) {
        this.analyserNode = new Tone.Analyser('waveform', 512);
        this.outputNode.connect(this.analyserNode);
        this.isAnalyserActive = true;
      }
      const raw = (this.analyserNode as any)?._analyser;
      if (raw && typeof raw.getFloatTimeDomainData === 'function') {
        const dest = target || new Float32Array(512);
        raw.getFloatTimeDomainData(dest);
        return dest;
      }
      const val = this.analyserNode.getValue() as Float32Array;
      if (target && target !== val) {
        target.set(val);
        return target;
      }
      return val;
    } catch (_) {
      return target || new Float32Array(512);
    }
  }

  public getFrequencyData(target?: Float32Array): Float32Array {
    if (this.isDisposed) return target || new Float32Array(64);
    try {
      if (!this.fftNode) {
        this.fftNode = new Tone.Analyser('fft', 64);
        this.outputNode.connect(this.fftNode);
        this.isAnalyserActive = true;
      }
      const raw = (this.fftNode as any)?._analyser;
      if (raw && typeof raw.getFloatFrequencyData === 'function') {
        const dest = target || new Float32Array(64);
        raw.getFloatFrequencyData(dest);
        return dest;
      }
      const val = this.fftNode.getValue() as Float32Array;
      if (target && target !== val) {
        target.set(val);
        return target;
      }
      return val;
    } catch (_) {
      return target || new Float32Array(64);
    }
  }

  /**
   * Desconecta analizadores para ahorrar ciclos de CPU cuando el modal visualizador se cierra
   */
  public disconnectAnalysers() {
    if (!this.isAnalyserActive) return;
    if (this.analyserNode) {
      try {
        this.outputNode.disconnect(this.analyserNode);
        this.analyserNode.dispose();
      } catch (_) {}
      this.analyserNode = null;
    }
    if (this.fftNode) {
      try {
        this.outputNode.disconnect(this.fftNode);
        this.fftNode.dispose();
      } catch (_) {}
      this.fftNode = null;
    }
    this.isAnalyserActive = false;
  }

  public dispose() {
    this.isDisposed = true;
    this.releaseAll();
    this.disconnectAnalysers();
    this.cleanupLfoConnections();

    if (this.workletNode) {
      try { this.workletNode.dispose(); } catch (_) {}
      this.workletNode = null;
    }

    if (this.vibratoNode) {
      try { this.vibratoNode.dispose(); } catch (_) {}
      this.vibratoNode = null;
    }

    if (this.osc1Synth) {
      try { this.osc1Synth.dispose(); } catch (_) {}
      this.osc1Synth = null;
    }
    if (this.osc1Gain) {
      try { this.osc1Gain.dispose(); } catch (_) {}
      this.osc1Gain = null;
    }

    if (this.osc2Synth) {
      try { this.osc2Synth.dispose(); } catch (_) {}
      this.osc2Synth = null;
    }
    if (this.osc2Gain) {
      try { this.osc2Gain.dispose(); } catch (_) {}
      this.osc2Gain = null;
    }

    if (this.subSynth) {
      try { this.subSynth.dispose(); } catch (_) {}
      this.subSynth = null;
    }
    if (this.subGain) {
      try { this.subGain.dispose(); } catch (_) {}
      this.subGain = null;
    }

    if (this.noiseSynth) {
      try { this.noiseSynth.dispose(); } catch (_) {}
      this.noiseSynth = null;
    }
    if (this.noiseGain) {
      try { this.noiseGain.dispose(); } catch (_) {}
      this.noiseGain = null;
    }

    if (this.mixerSumNode) try { this.mixerSumNode.dispose(); } catch (_) {}
    if (this.fxInputNode) try { this.fxInputNode.dispose(); } catch (_) {}
    if (this.driveNode) try { this.driveNode.dispose(); } catch (_) {}
    if (this.filterNode) try { this.filterNode.dispose(); } catch (_) {}
    if (this.shelfFilterNode) try { this.shelfFilterNode.dispose(); } catch (_) {}
    if (this.lfoAmpNode) try { this.lfoAmpNode.dispose(); } catch (_) {}
    if (this.eqLowNode) try { this.eqLowNode.dispose(); } catch (_) {}
    if (this.eqLowMidNode) try { this.eqLowMidNode.dispose(); } catch (_) {}
    if (this.eqHighMidNode) try { this.eqHighMidNode.dispose(); } catch (_) {}
    if (this.eqHighNode) try { this.eqHighNode.dispose(); } catch (_) {}

    if (this.chorusNode) try { this.chorusNode.stop(); this.chorusNode.dispose(); } catch (_) {}
    if (this.delayNode) try { this.delayNode.dispose(); } catch (_) {}
    if (this.reverbNode) try { this.reverbNode.dispose(); } catch (_) {}

    try { this.outputNode.dispose(); } catch (_) {}
  }
}
