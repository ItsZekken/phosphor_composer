/**
 * src/core/assistant/loaders.ts
 * Cargadores dinámicos (lazy chunks) para mantener el bundle inicial de Phosphor intacto.
 */

type HarmonyEngineModule = typeof import('./harmonyEngine');
type PulseEngineModule = typeof import('./pulseEngine');

let harmonyEnginePromise: Promise<HarmonyEngineModule> | null = null;
let pulseEnginePromise: Promise<PulseEngineModule> | null = null;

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
