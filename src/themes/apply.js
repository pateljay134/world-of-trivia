// Applies a theme by writing its tokens into CSS variables on <html>.

import { THEME_TOKENS } from '../core/theme.js';
import { patternImage } from './patterns.js';

export function applyTheme(theme) {
  const root = document.documentElement;
  for (const key of THEME_TOKENS) root.style.setProperty('--' + key, theme.tokens[key]);
  root.style.setProperty('--pattern', patternImage(theme.pattern));
  root.style.colorScheme = theme.mode;
  root.dataset.theme = theme.id;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme.tokens.bg);
}
