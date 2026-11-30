/**
 * Helpers centralizados para evitar disparar atajos mientras el usuario escribe
 * o cuando un modal bloqueante (Ajustes / Sintetizador) está abierto.
 */

const NON_TEXT_INPUT_TYPES = new Set([
  'range',
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'color',
  'file',
  'image',
  'hidden'
]);

/**
 * Devuelve true únicamente cuando el foco está en un campo de escritura real
 * (textarea, contenteditable o input de texto/número/búsqueda).
 * Ignora sliders (range), checkboxes, botones y selects cerrados para que
 * la barra espaciadora [Space] siempre controle Play/Pause sin hacer scroll.
 */
export function isTextInputTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement || target.isContentEditable) {
    return true;
  }
  if (target instanceof HTMLInputElement) {
    const type = (target.type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return Boolean(target.closest('[contenteditable="true"]'));
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (isTextInputTarget(target)) return true;
  if (target instanceof HTMLSelectElement) return true;
  return false;
}

export function isModalBlockingShortcuts(state: {
  isSynthModalOpen?: boolean;
  isSettingsOpen?: boolean;
  commandPaletteMode?: string;
}): boolean {
  return Boolean(
    state.isSynthModalOpen ||
      state.isSettingsOpen ||
      (state.commandPaletteMode && state.commandPaletteMode !== 'closed')
  );
}
