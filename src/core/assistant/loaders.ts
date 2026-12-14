/**
 * src/core/assistant/loaders.ts
 * Cargadores dinámicos (lazy chunks) para mantener el bundle inicial de Phosphor intacto.
 */

type HarmonyEngineModule = typeof import('./harmonyEngine');
type PulseEngineModule = typeof import('./pulseEngine');
type PrismEarEngineModule = typeof import('./prismEarEngine');

let harmonyEnginePromise: Promise<HarmonyEngineModule> | null = null;
let pulseEnginePromise: Promise<PulseEngineModule> | null = null;
let prismEarEnginePromise: Promise<PrismEarEngineModule> | null = null;

export function loadHarmonyEngine(): Promise<HarmonyEngineModule> {
  if (!harmonyEnginePromise) {
    harmonyEnginePromise = import('./harmonyEngine');
  }
  return harmonyEnginePromise;
}

export function loadPulseEngine(): Promise<PulseEngineModule> {
  if (!pulseEnginePromise) {
    pulseEnginePromise = import('./pulseEngine');
  }
  return pulseEnginePromise;
}

export function loadPrismEarEngine(): Promise<PrismEarEngineModule> {
  if (!prismEarEnginePromise) {
    prismEarEnginePromise = import('./prismEarEngine');
  }
  return prismEarEnginePromise;
}
