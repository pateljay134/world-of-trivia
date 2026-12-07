// Game rules: the defaults, the clamps that keep a config inside the ranges in docs/engine.md, and the point maths
// shared by the engine, the board builder and the screens.

import { hashSeed } from './rng.js';
import { isColor } from './color.js';

// Steals are off by default: on one shared screen the answer is already showing when a steal would start (Jay,
// feedback #8). Saved games keep the rules they were made with.
export const DEFAULT_RULES = Object.freeze({
  timer: Object.freeze({ open: 30, swap: 30, hint: 15 }),
  hintFactor: 0.5,
  swapsPerTile: 1,
  steal: 0,
  stealOnce: true,
  stealPenalty: false,
  negative: false,
  turns: 'rotate',
  doubleMode: 'x2',
  finalFloor: 'zero',
});

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

function clamp(value, lo, hi, fallback, whole) {
  if (!isNumber(value)) return fallback;
  const n = whole ? Math.round(value) : value;
  return Math.min(hi, Math.max(lo, n));
}

function oneOf(value, allowed, fallback) {
  return allowed.indexOf(value) !== -1 ? value : fallback;
}

// The open timer is 0 (off), 30, 45 or 60 seconds. Any other positive time moves to the nearest of those, so a
// stray number never turns the timer off.
function openTimer(value) {
  if (!isNumber(value)) return DEFAULT_RULES.timer.open;
  if (value <= 0) return 0;
  return [30, 45, 60].reduce((best, t) => (Math.abs(t - value) < Math.abs(best - value) ? t : best));
}

function normalizeRules(partial) {
  const p = isObject(partial) ? partial : {};
  const timer = isObject(p.timer) ? p.timer : {};
  const d = DEFAULT_RULES;
  return {
    timer: {
      open: openTimer(timer.open),
      swap: clamp(timer.swap, 0, 120, d.timer.swap, true),
      hint: clamp(timer.hint, 0, 120, d.timer.hint, true),
    },
    hintFactor: clamp(p.hintFactor, 0, 1, d.hintFactor),
    swapsPerTile: clamp(p.swapsPerTile, 0, 3, d.swapsPerTile, true),
    steal: clamp(p.steal, 0, 1, d.steal),
    stealOnce: typeof p.stealOnce === 'boolean' ? p.stealOnce : d.stealOnce,
    stealPenalty: typeof p.stealPenalty === 'boolean' ? p.stealPenalty : d.stealPenalty,
    negative: typeof p.negative === 'boolean' ? p.negative : d.negative,
    turns: oneOf(p.turns, ['rotate', 'winner'], d.turns),
    doubleMode: oneOf(p.doubleMode, ['x2'], d.doubleMode),
    finalFloor: oneOf(p.finalFloor, ['top', 'zero'], d.finalFloor),
  };
}

// Tiers run 1-5 with lo below hi; a range that collapses to one tier is widened by one.
function normalizeRange(range) {
  const pair = Array.isArray(range) ? range : [];
  let lo = clamp(pair[0], 1, 5, 1, true);
  let hi = clamp(pair[1], 1, 5, 5, true);
  if (lo > hi) {
    const held = lo;
    lo = hi;
    hi = held;
  }
  if (lo === hi) {
    if (hi < 5) hi += 1;
    else lo -= 1;
  }
  return [lo, hi];
}

function normalizeRound(round) {
  const p = isObject(round) ? round : {};
  const cats = [];
  (Array.isArray(p.cats) ? p.cats : []).forEach((id) => {
    if (typeof id === 'string' && id && cats.indexOf(id) === -1) cats.push(id);
  });
  return {
    name: typeof p.name === 'string' ? p.name.trim() : '',
    cats: cats.slice(0, 6),
    rows: clamp(p.rows, 3, 5, 5, true),
    range: normalizeRange(p.range),
    mult: clamp(p.mult, 1, 5, 1, true),
    doubles: clamp(p.doubles, 0, 2, 1, true),
  };
}

// A column pools several topics under one header: a section such as Indian Cinema, or the topics picked from one
// (Jay's request #26). Only the shape is checked here; whether its topics exist, and that its id is not a topic's,
// is checked where a config is made (custom setup, quick starts) and by tools/bank.mjs for the quick starts.
const COLUMN_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

function normalizeColumns(columns) {
  const out = {};
  if (!isObject(columns)) return out;
  Object.keys(columns).forEach((id) => {
    const c = columns[id];
    if (!COLUMN_ID.test(id) || !isObject(c)) return;
    const topics = [];
    (Array.isArray(c.topics) ? c.topics : []).forEach((t) => {
      if (typeof t === 'string' && t && topics.indexOf(t) === -1) topics.push(t);
    });
    if (!topics.length) return;
    out[id] = {
      name: typeof c.name === 'string' ? c.name.trim() : '',
      art: typeof c.art === 'string' ? c.art : '',
      color: isColor(c.color) ? c.color : '',
      ink: isColor(c.ink) ? c.ink : '',
      section: typeof c.section === 'string' ? c.section : '',
      topics,
    };
  });
  return out;
}

function normalizeSeed(seed) {
  if (isNumber(seed)) return Math.floor(seed) >>> 0;
  if (typeof seed === 'string' && seed) return hashSeed(seed);
  return 0;
}

// Fills every missing field with its default and pulls every number back inside its range. A round keeps at most 6
// topics; fewer than 2 cannot be made up here, so validateSave reports that instead.
export function normalizeConfig(partial) {
  const p = isObject(partial) ? partial : {};
  const final = isObject(p.final) ? p.final : {};
  return {
    seed: normalizeSeed(p.seed),
    theme: typeof p.theme === 'string' && p.theme ? p.theme : 'classic',
    screen: oneOf(p.screen, ['shared', 'host'], 'shared'),
    rounds: (Array.isArray(p.rounds) ? p.rounds : []).map(normalizeRound),
    final: {
      on: typeof final.on === 'boolean' ? final.on : true,
      cat: typeof final.cat === 'string' && final.cat ? final.cat : 'auto',
    },
    rules: normalizeRules(p.rules),
    columns: normalizeColumns(p.columns),
  };
}

// The topics behind a round's column id: a pooled column's topics, or the id itself when it is a topic.
export function topicsOf(config, id) {
  const columns = isObject(config) && isObject(config.columns) ? config.columns : {};
  return Object.prototype.hasOwnProperty.call(columns, id) ? columns[id].topics.slice() : [id];
}

// Row i of a round asks a question of tier round(lo + i * (hi - lo) / (rows - 1)).
export function rowTier(round, row) {
  const lo = round.range[0];
  const hi = round.range[1];
  if (round.rows <= 1) return lo;
  return Math.round(lo + (row * (hi - lo)) / (round.rows - 1));
}

export function rowPoints(round, row) {
  return (row + 1) * 100 * round.mult;
}

// Every awarded value is a multiple of 50, and never less than 50 when there is anything to award.
export function round50(n) {
  if (!(n > 0)) return 0;
  return Math.max(50, Math.round(n / 50) * 50);
}

export function tileValue({ round, row, double, hinted, rules }) {
  const r = rules || DEFAULT_RULES;
  let v = rowPoints(round, row);
  if (double) v *= 2;
  if (hinted) v *= r.hintFactor;
  return round50(v);
}

export function stealValue(value, rules) {
  return round50(value * (rules || DEFAULT_RULES).steal);
}

// A wager is a whole number from MIN_WAGER up to maxWager(score, floor). With finalFloor 'zero' (the default) the
// limit is the team's score, so a team on 0 or less sits the final out. Games saved before 2026-12-06 may use 'top',
// where a team at 0 or below may still wager up to the face value of the last round's top tile.
export function finalFloor(config) {
  const cfg = normalizeConfig(config);
  if (cfg.rules.finalFloor !== 'top' || !cfg.rounds.length) return 0;
  const last = cfg.rounds[cfg.rounds.length - 1];
  return tileValue({ round: last, row: last.rows - 1, double: false, hinted: false, rules: cfg.rules });
}

export const MIN_WAGER = 1;

export function maxWager(score, floor) {
  return Math.max(Number(score) || 0, Number(floor) || 0, 0);
}
