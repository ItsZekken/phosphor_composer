/**
 * AudioTrackEngine.ts
 * Motor de reproducción multitrack de pistas de audio sincronizado con LookaheadScheduler y MixerGraph.
 * Soporta Warp BPM en vivo, Time-Stretch / Pitch-Shift WSOLA, Reverse no destructivo, Gain y Fades.
 * Comparte resolveClipPlaybackBuffer() con offlineRenderer para paridad 1:1 en vivo y en exportación.
 */

import * as Tone from 'tone';
import type { MixerGraph } from './MixerGraph';
import type { TempoMap } from '../../music';
import { audioBufferRegistry } from '../audioBufferRegistry';
import { resolveClipPlaybackBuffer } from '../audioClipDsp';
import { useSongStore } from '../../../store/songStore';
import type { AudioTrack } from '../../../utils/typeDefinitions';
import { getNativeAudioContext } from '../worklet/PhosphorWorkletNode';

export class AudioTrackEngine {
  private mixerGraph: MixerGraph;
  private activeSources = new Set<Tone.ToneBufferSource>();
  private scheduledClipEvents = new Set<string>(); // Evita double-trigger dentro de la ventana de lookahead
  private cachedTracksRef: AudioTrack[] | null = null;
  private cachedTrackMap = new Map<string, AudioTrack>();
  private cachedHasAnySolo = false;

  constructor(mixerGraph: MixerGraph) {
    this.mixerGraph = mixerGraph;
  }

  /**
   * Programa los clips de audio que caen dentro de la ventana [startSec, endSec).
   * Llamado en cada ciclo (25 ms) por LookaheadScheduler.
   */
  public scheduleWindow(startSec: number, endSec: number, currentAudioSeconds: number, tempoMap: TempoMap): void {
    const state = useSongStore.getState();
    const clips = state.audioClips;
    if (!clips || clips.length === 0) return;

    const projectBpm = state.bpm || 120;
    const tracks = state.audioTracks || [];
    if (tracks !== this.cachedTracksRef) {
      this.cachedTracksRef = tracks;
      this.cachedTrackMap.clear();
      let anySolo = false;
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        this.cachedTrackMap.set(t.id, t);
        if (t.solo) anySolo = true;
      }
      this.cachedHasAnySolo = anySolo;
    }

    const trackMap = this.cachedTrackMap;
    const hasAnySolo = this.cachedHasAnySolo;
    const now = Tone.now();

    for (const clip of clips) {
      if (clip.isMuted) continue;

      const track = trackMap.get(clip.trackId);
      if (track?.muted) continue;
      if (hasAnySolo && !track?.solo) continue;

      const rawBuffer = audioBufferRegistry.getBuffer(clip.bufferId);
      if (!rawBuffer) {
        const nativeCtx = getNativeAudioContext();
        if (nativeCtx) {
          audioBufferRegistry.loadBufferFromIndexedDB(clip.bufferId, nativeCtx).catch(() => {});
        }
        continue;
      }

      // Resolver buffer efectivo (directo, invertido o WSOLA stretch/pitch) + tasa y duración en reloj real
      const resolved = resolveClipPlaybackBuffer(clip, rawBuffer, projectBpm);
      const clipStartSec = tempoMap.beatToSeconds(clip.startBeat);
      const clipEndSec = clipStartSec + resolved.timelineDurationSeconds;

      // Comprobar si el clip intersecta el horizonte de programación
      const overlaps = clipStartSec < endSec && clipEndSec > startSec;
      if (!overlaps) continue;

      // Clave única (incluye propiedades DSP clave para reflejar ediciones tras seek)
      const eventKey = `${clip.id}_${Math.floor(clipStartSec * 100)}_${resolved.effectiveRate.toFixed(3)}_${clip.reversed ? 1 : 0}`;
      if (this.scheduledClipEvents.has(eventKey)) continue;

      // Calcular tiempo de disparo y offsets en el buffer resuelto
      const timeOffset = clipStartSec - currentAudioSeconds;
      let when: number;
      let sourceOffset: number;
      let playDuration: number;
      let startedMidClip = false;

      if (timeOffset >= 0) {
        when = Math.max(now, now + timeOffset);
        sourceOffset = resolved.bufferOffsetSeconds;
        playDuration = resolved.timelineDurationSeconds;
      } else {
        // Reproducción comenzada en medio del clip
        startedMidClip = true;
        when = now;
        const elapsedTimeline = -timeOffset;
        sourceOffset = resolved.bufferOffsetSeconds + elapsedTimeline * resolved.sourcePlaybackRate;
        playDuration = Math.max(0, resolved.timelineDurationSeconds - elapsedTimeline);
      }

      if (playDuration <= 0.005) continue;
      if (sourceOffset >= resolved.buffer.duration - 0.002) continue;

      try {
        const source = new Tone.ToneBufferSource({
          url: resolved.buffer,
          playbackRate: resolved.sourcePlaybackRate
        });
        const channelNode = this.mixerGraph.getChannelNode(clip.trackId);

        const maxFade = Math.max(0.003, playDuration * 0.48);
        source.fadeIn = startedMidClip
          ? 0.004
          : Math.min(maxFade, Math.max(0.003, clip.fadeInSeconds || 0.003));
        source.fadeOut = Math.min(maxFade, Math.max(0.003, clip.fadeOutSeconds || 0.003));

        source.connect(channelNode.volumeNode);
        source.start(when, sourceOffset, playDuration, clip.gain ?? 1.0);

        this.activeSources.add(source);
        this.scheduledClipEvents.add(eventKey);

        source.onended = () => {
          this.activeSources.delete(source);
          try {
            source.dispose();
          } catch {}
        };
      } catch (err) {
        console.warn(`[AudioTrackEngine] Error programando clip ${clip.name}:`, err);
      }
    }
  }

  /**
   * Resetea el registro de eventos programados al reiniciar o saltar de bucle (Loop Wrap).
   */
  public onLoopWrap(): void {
    this.scheduledClipEvents.clear();
  }

  /**
   * Detiene inmediatamente todos los nodos activos de audio y limpia referencias.
   */
  public stop(): void {
    const now = Tone.now();
    for (const source of this.activeSources) {
      try {
        source.stop(now);
        source.dispose();
      } catch {}
    }
    this.activeSources.clear();
    this.scheduledClipEvents.clear();
  }

  /**
   * Limpia eventos al realizar un salto de compás (Seek).
   */
  public seek(): void {
    this.stop();
  }
}
