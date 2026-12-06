// Theme tokens and their checks. A theme is a set of colour tokens; every element of the page reads its colours
// from these CSS variables, so switching the theme restyles background, buttons, board and dialogs together.

import { isColor } from './color.js';

export const THEME_TOKENS = [
  'bg', 'bg-2', 'glow',
  'surface', 'surface-2', 'surface-hi', 'line',
  'text', 'muted',
  'accent', 'accent-ink', 'accent-2',
  'btn', 'btn-text', 'btn-line', 'btn-hover',
  'primary', 'primary-2', 'primary-text',
  'board', 'tile', 'tile-2', 'tile-text', 'tile-line', 'tile-used',
  'modal', 'overlay',
  'good', 'bad', 'warn', 'focus', 'shadow',
];

export const PATTERN_KITS = ['none', 'dots', 'grid'];

// Pairs of [text, background] that must reach WCAG AA (4.5:1) in every theme.
export const CONTRAST_PAIRS = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['muted', 'surface'],
  ['text', 'modal'],
  ['primary-text', 'primary'],
  ['accent-ink', 'accent'],
  ['tile-text', 'tile'],
  ['tile-text', 'tile-2'],
  ['btn-text', 'surface'],
];

// Returns a list of problems; an empty list means the theme can be used.
export function checkTheme(theme) {
  const errors = [];
  if (!theme || typeof theme !== 'object') return ['theme is not an object'];
  if (!/^[a-z][a-z0-9-]{1,30}$/.test(theme.id || '')) errors.push('id must be a short lowercase slug');
  if (typeof theme.name !== 'string' || !theme.name.trim()) errors.push('name is missing');
  if (theme.mode !== 'light' && theme.mode !== 'dark') errors.push('mode must be "light" or "dark"');
  const tokens = theme.tokens || {};
  for (const key of THEME_TOKENS) {
    if (!isColor(tokens[key])) errors.push(`token "${key}" is missing or not a colour`);
  }
  for (const key of Object.keys(tokens)) {
    if (!THEME_TOKENS.includes(key)) errors.push(`unknown token "${key}"`);
  }
  for (const slot of ['a', 'b', 'c']) {
    if (!theme.art || !isColor(theme.art[slot])) errors.push(`art colour "${slot}" is missing or not a colour`);
  }
  if (!Array.isArray(theme.palette) || theme.palette.length < 8 || !theme.palette.every(isColor)) {
    errors.push('palette needs at least 8 colours');
  }
  const pattern = theme.pattern || { kit: 'none' };
  if (!PATTERN_KITS.includes(pattern.kit)) errors.push(`pattern kit "${pattern.kit}" is not one of ${PATTERN_KITS.join(', ')}`);
  if (pattern.kit !== 'none') {
    if (!isColor(pattern.color)) errors.push('pattern colour is missing or not a colour');
    if (!(typeof pattern.opacity === 'number' && pattern.opacity > 0 && pattern.opacity <= 0.3)) {
      errors.push('pattern opacity must be a number above 0 and at most 0.3');
    }
  }
  return errors;
}
