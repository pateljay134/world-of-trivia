// Built-in themes are bundled into the page so the first screen is styled before any data arrives.
// They are the same files as data/themes/*.json; add a theme by adding a file there and listing it here.

import classic from '../../data/themes/classic.json';
import daylight from '../../data/themes/daylight.json';
import midnight from '../../data/themes/midnight.json';

export const BUILTIN_THEMES = [classic, daylight, midnight];
export const DEFAULT_THEME_ID = 'classic';

export function findTheme(id) {
  return BUILTIN_THEMES.find((t) => t.id === id) || BUILTIN_THEMES.find((t) => t.id === DEFAULT_THEME_ID);
}
