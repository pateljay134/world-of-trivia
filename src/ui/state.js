// Shared app state and the accessors screens use. Screens never import app.js; they ask for a re-render here.

import { BUILTIN_THEMES, findTheme } from '../themes/builtin.js';
import { applyTheme } from '../themes/apply.js';
import { prefs, savePrefs } from '../data/prefs.js';

export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

export const state = {
  status: 'loading', // loading | ready | error
  error: null,
  data: null, // { catalog, categories, catById, editions, presets, presetById }
  draft: null, // { presetId, teams: [names] } while a quick start is being set up
  previewUsed: new Set(), // tiles opened on the sample board, for this visit only
};

let renderer = () => {};

export function setRenderer(fn) {
  renderer = fn;
}

export function rerender() {
  renderer();
}

export function themes() {
  return BUILTIN_THEMES;
}

let themeOverride = null;

// A theme shown for this visit only (?theme=<id>), when it names a built-in theme.
export function setThemeOverride(id) {
  themeOverride = id && BUILTIN_THEMES.some((t) => t.id === id) ? id : null;
}

export function theme() {
  return findTheme(themeOverride || prefs.theme);
}

export function setTheme(id) {
  themeOverride = null;
  prefs.theme = findTheme(id).id;
  savePrefs();
  applyTheme(theme());
  rerender();
}

export function category(id) {
  return state.data ? state.data.catById[id] : undefined;
}

// A section (a group of topics shown as one picker entry and one pooled column), or undefined.
export function section(id) {
  return state.data ? state.data.sectionById[id] : undefined;
}

// A round's column id as something to show: the topic, or the section whose topics it pools.
export function topicOrSection(id) {
  return category(id) || section(id);
}

// The section a topic belongs to, or undefined.
export function sectionOf(topicId) {
  return state.data ? state.data.sectionOfTopic[topicId] : undefined;
}

export function questionCount(catId) {
  const entry = state.data && state.data.catalog.cats && state.data.catalog.cats[catId];
  return entry ? entry.count : 0;
}

export function totalQuestions() {
  return state.data ? state.data.catalog.total || 0 : 0;
}

export function indexData(boot) {
  const catById = {};
  for (const c of boot.categories) catById[c.id] = c;
  const presets = (boot.editions && boot.editions.presets) || [];
  const presetById = {};
  for (const p of presets) presetById[p.id] = p;
  const sections = Array.isArray(boot.sections) ? boot.sections : [];
  const sectionById = {};
  const sectionOfTopic = {};
  for (const s of sections) {
    sectionById[s.id] = s;
    for (const t of s.topics) sectionOfTopic[t] = s;
  }
  return {
    catalog: boot.catalog,
    categories: boot.categories,
    catById,
    sections,
    sectionById,
    sectionOfTopic,
    editions: (boot.editions && boot.editions.editions) || [],
    presets,
    presetById,
  };
}
