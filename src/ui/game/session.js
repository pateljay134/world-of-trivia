// The game being played: its save, the derived state, the question packs it draws from, and the glue to storage.
// Every change goes through dispatch(), which applies an engine event, records shown questions in the device history,
// saves the game and tells listeners (sound, timer, effects) what changed.

import { newGame, apply, undo as undoLast, derive } from '../../core/engine.js';
import { buildBoards, pickSwap, dayNumber } from '../../core/select.js';
import { normalizeConfig } from '../../core/rules.js';
import { newSaveId } from '../../core/saves.js';
import { mulberry32 } from '../../core/rng.js';
import { samplePack, isSample } from '../../core/samples.js';
import { loadPacks } from '../../data/loader.js';
import { services } from '../services.js';
import { state as app, theme, category, APP_VERSION, rerender } from '../state.js';

export const game = { save: null, state: null, packs: null, loading: null };

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function randomSeed() {
  try {
    return window.crypto.getRandomValues(new Uint32Array(1))[0];
  } catch (err) {
    return (Date.now() ^ Math.floor(Math.random() * 4294967296)) >>> 0;
  }
}

const unique = (list) => Array.from(new Set(list));

function gameCats(config) {
  const cats = unique(config.rounds.reduce((all, r) => all.concat(r.cats), []));
  if (config.final && config.final.on && config.final.cat !== 'auto' && cats.indexOf(config.final.cat) === -1) cats.push(config.final.cat);
  return cats;
}

// Verified packs where they exist, fact-free sample cards for topics still waiting for questions. Every topic also
// gets sample cards in reserve, used only for a tile its real questions cannot fill.
async function packsFor(catIds) {
  const loaded = await loadPacks(catIds, app.data.catalog, { store: services.store });
  const packs = {};
  const reserve = {};
  for (const id of catIds) {
    const verified = loaded.packs && loaded.packs[id];
    reserve[id] = samplePack(category(id));
    packs[id] = verified && verified.length ? verified : reserve[id];
  }
  return { packs, reserve };
}

// Turns a quick start into a game config.
export function configFromPreset(preset) {
  const rules = Object.assign({}, preset.rules || {});
  if (typeof rules.timer === 'number') rules.timer = { open: rules.timer };
  return {
    theme: theme().id,
    screen: 'shared',
    rounds: preset.rounds.map((r, i) => Object.assign({ name: `Round ${i + 1}` }, r)),
    final: preset.final || { on: false, cat: 'auto' },
    rules,
  };
}

export async function startGame({ name, config, teamNames }) {
  const seed = randomSeed();
  const full = normalizeConfig(Object.assign({}, config, { seed }));
  const { packs, reserve } = await packsFor(gameCats(full));
  const built = buildBoards({ config: full, packs, reserve, history: services.history.all(), today: dayNumber(Date.now()) });
  const palette = theme().palette;
  const teams = teamNames.map((teamName, i) => ({
    id: `t${i + 1}`,
    name: String(teamName || '').trim() || `Team ${i + 1}`,
    color: palette[i % palette.length],
    players: [],
  }));
  const at = Date.now();
  const save = newGame({
    id: newSaveId(at, mulberry32(seed)),
    name,
    at,
    app: APP_VERSION,
    dataVersion: app.data.catalog.version || '',
    config: full,
    teams,
    boards: built.boards,
    finalQ: built.finalQ,
    questions: built.questions,
  });
  await services.saves.put(save);
  game.save = save;
  game.state = derive(save);
  game.packs = packs;
  return save.id;
}

export async function openGame(id) {
  if (game.save && game.save.id === id) return game.save;
  const save = await services.saves.load(id);
  if (!save) throw new Error('This game is not saved on this device.');
  game.save = save;
  game.state = derive(save);
  game.packs = null;
  packsFor(gameCats(save.config)).then(({ packs }) => {
    if (game.save && game.save.id === id) game.packs = packs;
  });
  listeners.forEach((fn) => fn(null, game.state, { t: 'opened' }));
  return save;
}

export function closeGame() {
  game.save = null;
  game.state = null;
  game.packs = null;
}

let saveTimer = null;
function persistSoon() {
  clearTimeout(saveTimer);
  const save = game.save;
  saveTimer = setTimeout(() => {
    if (save) services.saves.put(save);
  }, 250);
}

function recordShown(before, after) {
  const fresh = after.shown.slice(before ? before.shown.length : 0).filter((id) => !isSample(id));
  if (fresh.length) services.history.markShown(fresh, dayNumber(Date.now()));
}

export function dispatch(event) {
  if (!game.save) return false;
  const before = game.state;
  const result = apply(game.save, Object.assign({ at: Date.now() }, event));
  if (result.error) {
    console.warn(`World of Trivia: ${event.t} ignored: ${result.error}`);
    return false;
  }
  game.save = result.save;
  game.state = result.state;
  recordShown(before, result.state);
  persistSoon();
  listeners.forEach((fn) => fn(before, result.state, event));
  rerender();
  return true;
}

export function undo() {
  if (!game.save) return false;
  const before = game.state;
  const result = undoLast(game.save);
  if (result.error) return false;
  game.save = result.save;
  game.state = result.state;
  persistSoon();
  listeners.forEach((fn) => fn(before, result.state, { t: 'undo' }));
  rerender();
  return true;
}

function packQuestion(id) {
  const lists = game.packs ? Object.keys(game.packs).map((k) => game.packs[k]) : [];
  for (const list of lists) {
    const hit = list.find((q) => q.id === id);
    if (hit) return hit;
  }
  return undefined;
}

// The engine needs the replacement question itself, so the save keeps a snapshot of everything shown.
export function swapQuestion() {
  if (!game.save || !game.packs) return false;
  const q = pickSwap({ save: game.save, state: game.state, packs: game.packs, history: services.history.all(), today: dayNumber(Date.now()) });
  const question = q ? packQuestion(q) : undefined;
  return question ? dispatch({ t: 'swap', q, question }) : false;
}

export function renameGame(name) {
  if (!game.save) return;
  game.save = Object.assign({}, game.save, { name: String(name).trim() || game.save.name });
  persistSoon();
}
