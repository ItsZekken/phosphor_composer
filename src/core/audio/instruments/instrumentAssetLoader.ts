/**
 * instrumentAssetLoader.ts
 * Cargador perezoso (on-demand) y deduplicado para paquetes de muestras de instrumentos.
 * Garantiza que un pack (como /piano/) NUNCA se descargue al arrancar si ningún canal lo usa,
 * y que al primer uso (UI o carga de proyecto) se descargue una sola vez con estado observable.
 */

import { useSyncExternalStore } from 'react';
import type { ChannelConfig, InstrumentId } from '../../../utils/typeDefinitions';
import { getSharedPianoBuffers, preloadPianoBuffers } from '../pianoSampler';
import { getInstrumentDefinition, getRequiredPackIdsForChannels } from './instrumentRegistry';

export type PackLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface PackState {
  status: PackLoadStatus;
  error?: string;
}

const DEFAULT_IDLE_STATE: PackState = { status: 'idle' };
const DEFAULT_READY_STATE: PackState = { status: 'ready' };

type PackLoaderFn = () => Promise<boolean>;

const PACK_LOADERS: Record<string, PackLoaderFn> = {
  'piano-acoustic-v1': async () => {
    const buffers = await preloadPianoBuffers();
    return Boolean(buffers && (buffers as unknown as { loaded?: boolean }).loaded);
  }
};

class InstrumentAssetLoader {
  private states = new Map<string, PackState>();
  private inflight = new Map<string, Promise<boolean>>();
  private listeners = new Set<() => void>();

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getPackState(packId: string | null): PackState {
    if (!packId) return DEFAULT_READY_STATE;
    if (packId === 'piano-acoustic-v1' && getSharedPianoBuffers()) {
      const existing = this.states.get(packId);
      if (existing?.status !== 'ready') {
        this.states.set(packId, DEFAULT_READY_STATE);
      }
      return DEFAULT_READY_STATE;
    }
    return this.states.get(packId) ?? DEFAULT_IDLE_STATE;
  }

  public async ensurePackLoaded(packId: string | null): Promise<boolean> {
    if (!packId) return true;
    const current = this.getPackState(packId);
    if (current.status === 'ready') return true;

    const existingPromise = this.inflight.get(packId);
    if (existingPromise) return existingPromise;

    const loaderFn = PACK_LOADERS[packId];
    if (!loaderFn) {
      this.states.set(packId, DEFAULT_READY_STATE);
      this.emit();
      return true;
    }

    this.states.set(packId, { status: 'loading' });
    this.emit();

    const promise = loaderFn()
      .then((ok) => {
        if (ok) {
          this.states.set(packId, DEFAULT_READY_STATE);
        } else {
          this.states.set(packId, {
            status: 'error',
            error: `No se pudo cargar el paquete ${packId}`
          });
        }
        this.inflight.delete(packId);
        this.emit();
        return ok;
      })
      .catch((err) => {
        this.states.set(packId, {
          status: 'error',
          error: err instanceof Error ? err.message : String(err)
        });
        this.inflight.delete(packId);
        this.emit();
        return false;
      });

    this.inflight.set(packId, promise);
    return promise;
  }

  public async ensureInstrumentLoaded(instrumentId: InstrumentId): Promise<boolean> {
    const def = getInstrumentDefinition(instrumentId);
    return this.ensurePackLoaded(def.packId);
  }

  public async ensurePacksForChannels(
    channels?: Record<string, Partial<ChannelConfig>> | null
  ): Promise<void> {
    const required = getRequiredPackIdsForChannels(channels);
    if (required.length === 0) return;
    await Promise.allSettled(required.map((packId) => this.ensurePackLoaded(packId)));
  }
}

export const instrumentAssetLoader = new InstrumentAssetLoader();

/**
 * Hook reactivo (cero re-renders si no cambia) para observar el estado de descarga de un pack.
 */
export function useInstrumentPackState(packId: string | null): PackState {
  return useSyncExternalStore(
    instrumentAssetLoader.subscribe,
    () => instrumentAssetLoader.getPackState(packId),
    () => (packId ? DEFAULT_IDLE_STATE : DEFAULT_READY_STATE)
  );
}
