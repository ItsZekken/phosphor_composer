/**
 * arrangementResolver.ts
 * Utilidades compartidas de compás y paleta de patrones de batería para la vista 1:1 de Tracks.
 */

import type { TimeSignature } from '../../utils/typeDefinitions';

export const DRUM_PATTERN_PALETTE = [
  '#2dd4bf', // P1 Turquesa Phosphor
  '#e5a93c', // P2 Ámbar
  '#60a5fa', // P3 Azul
  '#c45d9c', // P4 Magenta
  '#a78bfa', // P5 Violeta
  '#5a9e7a', // P6 Esmeralda
  '#f87171', // P7 Coral
  '#7d98b3', // P8 Acero
  '#eab308', // P9 Oro
  '#a270b5', // P10 Orquídea
  '#38bdf8', // P11 Cyan
  '#fb923c'  // P12 Naranja
];

export function getBeatsPerMeasure(timeSignature?: TimeSignature | string): number {
  if (timeSignature === '3/4') return 3;
  if (timeSignature === '6/8') return 6;
  return 4;
}

export function getDrumPatternColor(patternIndex: number): string {
  const safe = Math.max(0, Math.floor(patternIndex || 0));
  return DRUM_PATTERN_PALETTE[safe % DRUM_PATTERN_PALETTE.length];
}

export function getDrumPatternName(patternIndex: number, drumPatternNames?: string[]): string {
  const safe = Math.max(0, Math.floor(patternIndex || 0));
  const custom = drumPatternNames?.[safe]?.trim();
  return custom || `Drums P${safe + 1}`;
}
