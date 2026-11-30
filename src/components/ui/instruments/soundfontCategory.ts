/**
 * soundfontCategory.ts
 * Clasificación ligera de familia instrumental (GM + palabras clave del patch)
 * para mostrar arte contextual en Phosphor Sampler y elegir la octava de audición adecuada.
 */

export type SoundFontVisualCategory =
  | 'keys'
  | 'bass'
  | 'guitar'
  | 'drums'
  | 'strings'
  | 'brass'
  | 'sampler';

export const SOUNDFONT_CATEGORY_LABELS: Record<SoundFontVisualCategory, string> = {
  keys: 'KEYS',
  bass: 'BASS',
  guitar: 'GUITAR',
  drums: 'DRUMS',
  strings: 'STRINGS',
  brass: 'BRASS · WINDS',
  sampler: 'SAMPLER'
};

export function detectSoundFontCategory(
  patchName?: string,
  bank = 0,
  program = 0
): SoundFontVisualCategory {
  if (bank === 128) return 'drums';

  const name = (patchName || '').toLowerCase();

  if (/\b(drum|kit|perc|snare|kick|hihat|hat|cymbal|tom|timpani|taiko|bongo|conga|tabla|marimba|xylo|vibra|glock|kalimba|steel\s*dr|bell)\b/.test(name)) {
    return 'drums';
  }
  if (/\b(bass|sub|808|fretless|slap|contrabass|upright|double\s*b)\b/.test(name)) {
    return 'bass';
  }
  if (/\b(guitar|gtr|nylon|steel|strat|tele|les\s*paul|ukulele|banjo|mandolin|sitar|koto|shamisen|lute|acoustic\s*g|electric\s*g|clean\s*g|jazz\s*g|overdrive|distort|muted\s*g)\b/.test(name)) {
    return 'guitar';
  }
  if (/\b(piano|grand|upright|epiano|e\.?\s*p|rhodes|wurli|clav|harpsi|celesta|organ|hammond|b3|accordion|harmonica|keys|keyboard|synth\s*key)\b/.test(name)) {
    return 'keys';
  }
  if (/\b(string|violin|viola|cello|fiddle|pizz|tremolo|orch|ensemble|choir|voice|vox|aah|ooh|harp|pad)\b/.test(name)) {
    return 'strings';
  }
  if (/\b(brass|trumpet|trombone|tuba|horn|sax|flute|piccolo|clarinet|oboe|bassoon|recorder|ocarina|pan|whistle|shakuhachi|bagpipe|reed|wind)\b/.test(name)) {
    return 'brass';
  }

  // Fallback General MIDI estándar
  if (program >= 0 && program <= 7) return 'keys';
  if (program >= 8 && program <= 15) return 'drums';
  if (program >= 16 && program <= 23) return 'keys';
  if (program >= 24 && program <= 31) return 'guitar';
  if (program >= 32 && program <= 39) return 'bass';
  if (program >= 40 && program <= 55) return 'strings';
  if (program >= 56 && program <= 79) return 'brass';
  if (program >= 104 && program <= 111) return 'guitar';
  if (program >= 112 && program <= 119) return 'drums';

  return 'sampler';
}
