/**
 * trackHeaderSwipe.ts
 * Motor de gestos Pro-DAW para Mute / Solo en las cabeceras de pistas:
 * - Swipe-to-Solo / Swipe-to-Mute: sostén M o S y arrastra verticalmente sobre múltiples pistas
 *   (Armonía, Piano Roll, Batería y Audio) para activarlas o desactivarlas en un solo trazo.
 * - Alt+Clic (o Ctrl+Clic) en S: Solo exclusivo (aísla solo esa pista; repetir limpia todos).
 * - Alt+Clic en M: Si hay pistas muteadas desmutea todas; si no, mutea todas las demás.
 * - Limpieza global en 1 clic (`clearAllTrackSolos`, `clearAllTrackMutes`).
 */

import type React from 'react';
import { useSongStore } from '../../store/songStore';

export type TrackMSTarget =
  | { kind: 'channel'; channelId: string }
  | { kind: 'drum-lane'; laneIndex: number }
  | { kind: 'audio'; trackId: string };

export function getTargetKey(target: TrackMSTarget): string {
  if (target.kind === 'channel') return `channel:${target.channelId}`;
  if (target.kind === 'drum-lane') return `drum-lane:${target.laneIndex}`;
  return `audio:${target.trackId}`;
}

function parseTargetFromElement(el: Element | null): TrackMSTarget | null {
  const row = el?.closest?.('[data-ms-kind][data-ms-id]') as HTMLElement | null;
  if (!row) return null;
  const kind = row.dataset.msKind;
  const id = row.dataset.msId;
  if (!kind || id == null) return null;
  if (kind === 'channel') return { kind: 'channel', channelId: id };
  if (kind === 'drum-lane') {
    const laneIndex = Number(id);
    if (!Number.isNaN(laneIndex)) return { kind: 'drum-lane', laneIndex };
  }
  if (kind === 'audio') return { kind: 'audio', trackId: id };
  return null;
}

/** Aplica directamente un valor de Mute o Solo a cualquier pista/capa en el store */
export function setTrackMuteOrSolo(
  target: TrackMSTarget,
  mode: 'mute' | 'solo',
  value: boolean
): void {
  const state = useSongStore.getState();

  if (mode === 'mute') {
    if (target.kind === 'channel') {
      const ch = state.channels?.[target.channelId];
      if (ch && Boolean(ch.muted) !== value) {
        state.updateChannel(target.channelId, { muted: value });
      }
      return;
    }
    if (target.kind === 'drum-lane') {
      const current = Boolean(state.drumLaneMuted?.[target.laneIndex]);
      if (current !== value) {
        state.toggleMuteDrumLane(target.laneIndex);
      }
      return;
    }
    if (target.kind === 'audio') {
      const tr = state.audioTracks.find((t) => t.id === target.trackId);
      if (tr && Boolean(tr.muted) !== value) {
        state.updateAudioTrack(target.trackId, { muted: value });
      }
    }
    return;
  }

  // mode === 'solo'
  if (target.kind === 'channel') {
    const ch = state.channels?.[target.channelId];
    if (ch && Boolean(ch.solo) !== value) {
      state.updateChannel(target.channelId, { solo: value });
    }
    return;
  }
  if (target.kind === 'drum-lane') {
    const ch = state.channels?.drums;
    if (ch && Boolean(ch.solo) !== value) {
      state.updateChannel('drums', { solo: value });
    }
    return;
  }
  if (target.kind === 'audio') {
    const tr = state.audioTracks.find((t) => t.id === target.trackId);
    if (tr && Boolean(tr.solo) !== value) {
      state.updateAudioTrack(target.trackId, { solo: value });
    }
  }
}

/** Limpia todos los Solos activos en las 4 capas */
export function clearAllTrackSolos(): void {
  const state = useSongStore.getState();
  Object.values(state.channels || {}).forEach((ch) => {
    if (ch && ch.id !== 'master' && ch.solo) {
      state.updateChannel(ch.id, { solo: false });
    }
  });
  state.audioTracks.forEach((tr) => {
    if (tr.solo) {
      state.updateAudioTrack(tr.id, { solo: false });
    }
  });
}

/** Limpia todos los Mutes activos en las 4 capas (incluyendo capas paralelas de batería) */
export function clearAllTrackMutes(): void {
  const state = useSongStore.getState();
  Object.values(state.channels || {}).forEach((ch) => {
    if (ch && ch.id !== 'master' && ch.muted) {
      state.updateChannel(ch.id, { muted: false });
    }
  });
  (state.drumLaneMuted || []).forEach((muted, idx) => {
    if (muted) state.toggleMuteDrumLane(idx);
  });
  state.audioTracks.forEach((tr) => {
    if (tr.muted) {
      state.updateAudioTrack(tr.id, { muted: false });
    }
  });
}

/**
 * Solo Exclusivo (Alt+Clic / Ctrl+Clic en S):
 * Si esta pista ya es la única soleada, limpia todos los solos;
 * si no, deja únicamente esta pista en Solo y limpia las demás.
 */
export function triggerExclusiveSolo(target: TrackMSTarget): void {
  const state = useSongStore.getState();
  const targetChannelId =
    target.kind === 'channel'
      ? target.channelId
      : target.kind === 'drum-lane'
      ? 'drums'
      : null;

  const soloedChannels = Object.values(state.channels || {}).filter(
    (ch) => ch && ch.id !== 'master' && ch.solo
  );
  const soloedAudio = state.audioTracks.filter((t) => t.solo);
  const totalSolo = soloedChannels.length + soloedAudio.length;

  const isAlreadySoleSolo =
    totalSolo === 1 &&
    ((targetChannelId !== null && soloedChannels[0]?.id === targetChannelId) ||
      (target.kind === 'audio' && soloedAudio[0]?.id === target.trackId));

  clearAllTrackSolos();
  if (!isAlreadySoleSolo) {
    setTrackMuteOrSolo(target, 'solo', true);
  }
}

/**
 * Alt+Clic en M:
 * Si ya hay alguna pista muteada, desmutea todas;
 * si no hay ninguna muteada, mutea todas excepto la pista pulsada.
 */
export function triggerExclusiveMute(target: TrackMSTarget): void {
  const state = useSongStore.getState();
  const anyMuted =
    Object.values(state.channels || {}).some((ch) => ch && ch.id !== 'master' && ch.muted) ||
    (state.drumLaneMuted || []).some(Boolean) ||
    state.audioTracks.some((t) => t.muted);

  if (anyMuted) {
    clearAllTrackMutes();
    return;
  }

  const activeChannelIds = new Set<string>(['chords', 'drums']);
  state.tracks.forEach((t) => activeChannelIds.add(t.channelId));

  activeChannelIds.forEach((chId) => {
    const isSameChannel =
      (target.kind === 'channel' && target.channelId === chId) ||
      (target.kind === 'drum-lane' && chId === 'drums');
    if (!isSameChannel && state.channels?.[chId]) {
      state.updateChannel(chId, { muted: true });
    }
  });

  state.audioTracks.forEach((tr) => {
    if (!(target.kind === 'audio' && target.trackId === tr.id)) {
      state.updateAudioTrack(tr.id, { muted: true });
    }
  });
}

/**
 * Inicia un gesto de "pintado" vertical sobre botones M o S.
 * Soporta clic normal, arrastre continuo sobre múltiples cabeceras (incluso cruzando secciones)
 * y Alt/Ctrl+Clic para Solo/Mute exclusivo.
 */
export function startTrackMSSwipe(
  e: React.PointerEvent<HTMLButtonElement>,
  target: TrackMSTarget,
  mode: 'mute' | 'solo',
  currentValue: boolean
): void {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();

  if (e.altKey || e.ctrlKey || e.metaKey) {
    if (mode === 'solo') {
      triggerExclusiveSolo(target);
    } else {
      triggerExclusiveMute(target);
    }
    return;
  }

  const nextValue = !currentValue;
  const visited = new Set<string>([getTargetKey(target)]);
  setTrackMuteOrSolo(target, mode, nextValue);

  document.body.classList.add('is-ms-swiping');

  const onMove = (ev: PointerEvent) => {
    const under = document.elementFromPoint(ev.clientX, ev.clientY);
    const hoveredTarget = parseTargetFromElement(under);
    if (!hoveredTarget) return;
    const dedupeKey =
      mode === 'solo' && hoveredTarget.kind === 'drum-lane'
        ? 'channel:drums'
        : getTargetKey(hoveredTarget);
    if (visited.has(dedupeKey)) return;
    visited.add(dedupeKey);
    setTrackMuteOrSolo(hoveredTarget, mode, nextValue);
  };

  const cleanup = () => {
    document.body.classList.remove('is-ms-swiping');
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', cleanup);
    window.removeEventListener('pointercancel', cleanup);
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', cleanup);
  window.addEventListener('pointercancel', cleanup);
}

/**
 * Selector reactivo para saber si existe al menos una pista en Solo global
 * (en canales MIDI/Armonía/Batería o en pistas de Audio).
 */
export function useAnyGlobalSolo(): boolean {
  return useSongStore((state) => {
    const channels = state.channels;
    if (channels) {
      for (const key in channels) {
        if (key !== 'master' && channels[key]?.solo) return true;
      }
    }
    for (let i = 0; i < state.audioTracks.length; i++) {
      if (state.audioTracks[i]?.solo) return true;
    }
    return false;
  });
}
