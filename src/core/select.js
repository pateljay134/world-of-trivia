// Picks the questions for a game. Every board cell gets a question of its category and tier, questions this device
// has not seen come first, no subject or answer repeats, and no answer turns up inside another chosen question.
// Everything random comes from the config's seed, so the same seed and data give the same boards.

import { normalizeConfig, rowTier, topicsOf } from './rules.js';
import { mulberry32, hashSeed, shuffle, pick, weightedPick } from './rng.js';
import { norm } from './text.js';

const DAY_MS = 86400000;
const NEW_DAYS = 60; // never shown and added in the last 60 days: class 1
const OLD_DAYS = 180; // last shown more than 180 days ago: class 3
const MIN_LEAK = 4; // the same length rule as text.containsAnswer
const TIERS = [1, 2, 3, 4, 5];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const byCell = (a, b) => a[0] - b[0] || a[1] - b[1];

export function dayNumber(epochMs) {
  return Math.floor(epochMs / DAY_MS);
}

// 'YYYY-MM-DD' to a day number, or NaN when the date is missing or malformed.
function dayOf(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof date === 'string' ? date : '');
  return m ? Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS) : NaN;
}

function usable(q, today) {
  if (!isObject(q) || typeof q.id !== 'string' || !q.id || TIERS.indexOf(q.tier) === -1) return false;
  if (typeof q.q !== 'string' || typeof q.a !== 'string') return false;
  return !(dayOf(q.recheckBy) < today); // a question without recheckBy (NaN) never expires
}

// The device history keeps [timesShown, lastShownDay] per question id.
function shownOf(history, id) {
  const h = isObject(history) && has(history, id) && Array.isArray(history[id]) ? history[id] : null;
  const times = h && Number(h[0]) > 0 ? Number(h[0]) : 0;
  return { times, last: times ? Number(h[1]) || 0 : 0 };
}

// Freshness class 1-4 from docs/engine.md; lower is better.
function classOf(q, shown, today) {
  if (!shown.times) return today - dayOf(q.added) <= NEW_DAYS ? 1 : 2;
  return today - shown.last > OLD_DAYS ? 3 : 4;
}

function unique(list) {
  const out = [];
  list.forEach((item) => {
    if (item && out.indexOf(item) === -1) out.push(item);
  });
  return out;
}

// The question, hint and note in normal form, padded so that a ' word ' search only matches whole words. The line
// breaks, which norm never produces, keep a match from running across two fields or two questions.
function textOf(q) {
  return ' ' + [q.q, q.hint, q.note].map(norm).join(' \n ') + ' \n';
}

function answersOf(q) {
  return unique([q.a].concat(Array.isArray(q.alt) ? q.alt : []).map(norm));
}

// What the picker needs to know about one question, worked out once.
function entryOf(q, cat, history, today, newest) {
  const shown = shownOf(history, q.id);
  const answers = answersOf(q);
  return {
    q,
    id: q.id,
    cat,
    tier: q.tier,
    subjects: unique((Array.isArray(q.subjects) ? q.subjects : []).map(norm)),
    answers,
    leaks: answers.filter((a) => a.length >= MIN_LEAK),
    text: textOf(q),
    cls: classOf(q, shown, today),
    // A batch is the questions added on one date; a category's newest batch weighs twice as much as older ones.
    weight: newest && q.added === newest ? 2 : 1,
    times: shown.times,
    last: shown.last,
  };
}

// Usable questions grouped as pool[cat][tier], in pack order. An id that appears twice keeps its first copy.
function poolOf(packs, history, today) {
  const pool = {};
  const ids = new Set();
  const source = isObject(packs) ? packs : {};
  Object.keys(source).forEach((cat) => {
    const list = (Array.isArray(source[cat]) ? source[cat] : []).filter((q) => {
      if (!usable(q, today) || ids.has(q.id)) return false;
      ids.add(q.id);
      return true;
    });
    const newest = list.reduce((max, q) => (typeof q.added === 'string' && q.added > max ? q.added : max), '');
    const tiers = { 1: [], 2: [], 3: [], 4: [], 5: [] };
    list.forEach((q) => tiers[q.tier].push(entryOf(q, cat, history, today, newest)));
    pool[cat] = tiers;
  });
  return pool;
}

// A pooled column (config.columns, Jay's request #26) as one more key of the pool: the union of its topics' questions.
// The entries are the topics' own, so each keeps its topic (a question's snapshot names its real topic) and its
// newest-batch weight.
function withColumns(pool, cfg) {
  const out = Object.assign({}, pool);
  Object.keys(cfg.columns).forEach((id) => {
    const tiers = { 1: [], 2: [], 3: [], 4: [], 5: [] };
    cfg.columns[id].topics.forEach((topic) => {
      if (has(pool, topic)) TIERS.forEach((t) => {
        tiers[t] = tiers[t].concat(pool[topic][t]);
      });
    });
    out[id] = tiers;
  });
  return out;
}

function candidates(pool, cat, tier) {
  return (has(pool, cat) && pool[cat][tier]) || [];
}

// Everything chosen so far, kept in the shape the checks need.
function tracker() {
  return { ids: new Set(), subjects: new Set(), answers: new Set(), text: '', leaks: [] };
}

// How strict a fit is. STRICT keeps every rule; without it, a shared subject is allowed, then (LOOSEST) an answer
// that appears in another tile's text. The same question or the same answer twice in a game is never allowed.
const STRICT = 2;
const LOOSEST = 0;

function fits(tr, e, level = STRICT) {
  if (tr.ids.has(e.id)) return false;
  if (e.answers.some((a) => tr.answers.has(a))) return false;
  if (level >= STRICT && e.subjects.some((s) => tr.subjects.has(s))) return false;
  if (level <= LOOSEST) return true;
  if (e.leaks.some((a) => tr.text.indexOf(' ' + a + ' ') !== -1)) return false;
  return !tr.leaks.some((a) => e.text.indexOf(' ' + a + ' ') !== -1);
}

function take(tr, e) {
  tr.ids.add(e.id);
  e.subjects.forEach((s) => tr.subjects.add(s));
  e.answers.forEach((a) => tr.answers.add(a));
  tr.text += e.text;
  e.leaks.forEach((a) => tr.leaks.push(a));
}

const weightOf = (e) => e.weight;

function oldestFirst(a, b) {
  return a.last - b.last || a.times - b.times || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

// Takes from the best class that has a question fitting the game: classes 1 and 2 draw by weight, class 3 draws
// evenly, class 4 takes the question shown longest ago.
function choose(list, tr, rnd, level = STRICT) {
  const classes = [[], [], [], []];
  list.forEach((e) => {
    if (fits(tr, e, level)) classes[e.cls - 1].push(e);
  });
  if (classes[0].length) return weightedPick(classes[0], weightOf, rnd);
  if (classes[1].length) return weightedPick(classes[1], weightOf, rnd);
  if (classes[2].length) return pick(classes[2], rnd);
  if (classes[3].length) return classes[3].slice().sort(oldestFirst)[0];
  return null;
}

// A cell's own tier first, then the next tier up, then down, moving outwards until every tier was tried.
function tierOrder(tier) {
  const out = [tier];
  for (let d = 1; d < 5; d++) {
    if (tier + d <= 5) out.push(tier + d);
    if (tier - d >= 1) out.push(tier - d);
  }
  return out;
}

// Every tier under the full rules first, then again with the rules relaxed one step at a time, so a tile is never
// left empty while some question could still go in it. In a pooled column, spread holds the topics already on it, and
// at each tier a topic not yet on the column is tried first. Returns { e, level } or null.
function fill(pool, cat, tier, tr, rnd, spread) {
  for (let level = STRICT; level >= LOOSEST; level--) {
    for (const t of tierOrder(tier)) {
      const list = candidates(pool, cat, t);
      const others = spread ? list.filter((e) => !spread.has(e.cat)) : [];
      const got = (others.length && choose(others, tr, rnd, level)) || choose(list, tr, rnd, level);
      if (got) return { e: got, level };
    }
  }
  return null;
}

// Doubles sit in row 2 or lower (never the top row), at most one per column, and only on a cell with a question.
function placeDoubles(board, round, rnd) {
  if (!round.doubles) return;
  let left = round.doubles;
  shuffle(board.cells.map((col, c) => c), rnd).forEach((c) => {
    if (!left) return;
    const rows = [];
    for (let row = 1; row < board.cells[c].length; row++) {
      if (board.cells[c][row]) rows.push(row);
    }
    if (!rows.length) return;
    board.doubles.push([c, pick(rows, rnd)]);
    left -= 1;
  });
  board.doubles.sort(byCell);
}

function gameCats(cfg) {
  const out = [];
  cfg.rounds.forEach((round) => {
    round.cats.forEach((cat) => {
      if (out.indexOf(cat) === -1) out.push(cat);
    });
  });
  return out;
}

// 'auto' takes the game's category with the most never-shown tier 4-5 questions that are not on a board. Ties go to
// the category that comes first in the rounds. Other packs are tried only when no game category has a question.
// Topics for the final, best first: the game's own topics by unused hard questions, then every other topic.
function finalCats(cfg, pool, tr) {
  const score = (cat) => {
    const all = TIERS.reduce((list, t) => list.concat(pool[cat][t]), []).filter((e) => !tr.ids.has(e.id));
    const hard = all.filter((e) => e.tier >= 4);
    return [hard.filter((e) => e.cls <= 2).length, hard.length, all.length];
  };
  const order = (a, b) => b.s[0] - a.s[0] || b.s[1] - a.s[1] || b.s[2] - a.s[2];
  const rank = (cats) => cats.filter((cat) => has(pool, cat)).map((cat) => ({ cat, s: score(cat) })).filter((x) => x.s[2] > 0).sort(order).map((x) => x.cat);
  const own = rank(gameCats(cfg));
  return own.concat(rank(Object.keys(pool).filter((cat) => own.indexOf(cat) === -1)));
}

// The final asks a tier 4-5 question when one fits, else the hardest tier that has one.
function chooseFinal(pool, cat, tr, rnd) {
  const tiers = has(pool, cat) ? pool[cat] : null;
  if (!tiers) return null;
  for (const list of [tiers[4].concat(tiers[5]), tiers[3], tiers[2], tiers[1]]) {
    const got = choose(list, tr, rnd);
    if (got) return got;
  }
  return null;
}

// When every question in the game's topics is already on a board (topics with fewer questions than tiles), the
// final matters more than one tile: the hardest real question on the boards, preferring the chosen final topic,
// becomes the final, and its tile gets a sample card from the reserve.
function finalFromBoard(cfg, boards, spare, tr, rnd, chosen, warnings) {
  const byId = new Map(chosen.map((e) => [e.id, e]));
  const spareIds = new Set();
  Object.keys(spare).forEach((cat) => TIERS.forEach((t) => spare[cat][t].forEach((e) => spareIds.add(e.id))));
  let best = null;
  boards.forEach((board, r) => board.cells.forEach((col, c) => col.forEach((id, row) => {
    const e = id ? byId.get(id) : null;
    if (!e || spareIds.has(id)) return;
    const score = (cfg.final.cat !== 'auto' && board.cats[c] === cfg.final.cat ? 10 : 0) + e.tier;
    if (!best || score > best.score) best = { e, r, c, row, score };
  })));
  if (!best) return null;
  const board = boards[best.r];
  const cat = board.cats[best.c];
  const where = { r: best.r, c: best.c, row: best.row, cat };
  const found = fill(spare, cat, rowTier(cfg.rounds[best.r], best.row), tr, rnd);
  board.cells[best.c][best.row] = found ? found.e.id : null;
  board.doubles = board.doubles.filter((d) => !(d[0] === best.c && d[1] === best.row) || found);
  if (found) {
    take(tr, found.e);
    chosen.push(found.e);
    warnings.push(Object.assign({ code: 'sample' }, where));
  } else {
    warnings.push(Object.assign({ code: 'empty' }, where));
  }
  warnings.push(Object.assign({ code: 'final-from-board' }, where));
  return best.e.id;
}

// The fields of a question a save keeps, so a game still plays after the bank changes.
function snapshot(q, cat) {
  const out = {
    cat,
    tier: q.tier,
    format: q.format,
    q: q.q,
    a: q.a,
    alt: Array.isArray(q.alt) ? q.alt.slice() : [],
    hint: typeof q.hint === 'string' ? q.hint : '',
    note: typeof q.note === 'string' ? q.note : '',
  };
  if (Array.isArray(q.options) && q.options.length) out.options = q.options.slice();
  if (q.asOf) out.asOf = q.asOf;
  return out;
}

export function availability({ catIds, packs, history, today } = {}) {
  const source = isObject(packs) ? packs : {};
  const ids = Array.isArray(catIds) ? catIds : Object.keys(source);
  const out = {};
  ids.forEach((cat) => {
    const entry = { total: 0, fresh: 0, tiers: {} };
    TIERS.forEach((t) => {
      entry.tiers[t] = { total: 0, fresh: 0 };
    });
    (has(source, cat) && Array.isArray(source[cat]) ? source[cat] : []).forEach((q) => {
      if (!usable(q, today)) return;
      const tier = entry.tiers[q.tier];
      entry.total += 1;
      tier.total += 1;
      if (!shownOf(history, q.id).times) {
        entry.fresh += 1;
        tier.fresh += 1;
      }
    });
    out[cat] = entry;
  });
  return out;
}

// Warnings are data for the screens to word: { code: 'no-pack' | 'empty' | 'borrowed' | 'no-final', ... }.
// reserve: optional sample cards by topic, used only for a tile that no real question can fill (a topic with fewer
// questions than tiles), so every tile can be played.
export function buildBoards({ config, packs, reserve, history, today } = {}) {
  const cfg = normalizeConfig(config);
  const rnd = mulberry32(cfg.seed);
  const pool = withColumns(poolOf(packs, history, today), cfg);
  const spare = withColumns(poolOf(reserve, {}, today), cfg);
  const tr = tracker();
  const chosen = [];
  const warnings = [];
  const boards = cfg.rounds.map((round) => ({
    cats: round.cats.slice(),
    cells: round.cats.map(() => {
      const col = [];
      for (let row = 0; row < round.rows; row++) col.push(null);
      return col;
    }),
    doubles: [],
    fallback: [],
  }));
  const missing = new Set();
  gameCats(cfg).forEach((cat) => topicsOf(cfg, cat).forEach((topic) => {
    if (!has(pool, topic) && !missing.has(topic)) {
      missing.add(topic);
      warnings.push({ code: 'no-pack', cat: topic });
    }
  }));
  // The topics already on each pooled column, so its tiles spread across its topics.
  const onColumn = boards.map((board) => board.cats.map((cat) => (has(cfg.columns, cat) ? new Set() : null)));

  const cells = [];
  cfg.rounds.forEach((round, r) => {
    round.cats.forEach((cat, c) => {
      for (let row = 0; row < round.rows; row++) cells.push({ r, c, row, cat, tier: rowTier(round, row) });
    });
  });
  // Fewest candidates first, so a thin cell is not starved by a well-stocked one. The seeded shuffle plus the index
  // tie-break give the same order in every browser, whether or not its sort is stable.
  const order = shuffle(cells, rnd).map((cell, i) => ({ cell, i, n: candidates(pool, cell.cat, cell.tier).length }));
  order.sort((a, b) => a.n - b.n || a.i - b.i);

  order.forEach(({ cell }) => {
    const where = { r: cell.r, c: cell.c, row: cell.row, cat: cell.cat, tier: cell.tier };
    const spread = onColumn[cell.r][cell.c];
    let found = fill(pool, cell.cat, cell.tier, tr, rnd, spread);
    if (found && found.level < STRICT) warnings.push(Object.assign({ code: 'relaxed', level: found.level }, where));
    if (!found) {
      found = fill(spare, cell.cat, cell.tier, tr, rnd, spread);
      if (found) warnings.push(Object.assign({ code: 'sample' }, where));
    }
    if (!found) {
      warnings.push(Object.assign({ code: 'empty' }, where));
      return;
    }
    const got = found.e;
    take(tr, got);
    chosen.push(got);
    if (spread) spread.add(got.cat);
    const board = boards[cell.r];
    board.cells[cell.c][cell.row] = got.id;
    if (got.tier !== cell.tier) {
      board.fallback.push([cell.c, cell.row]);
      warnings.push(Object.assign({ code: 'borrowed' }, where, { from: got.tier }));
    }
  });
  boards.forEach((board, r) => {
    board.fallback.sort(byCell);
    placeDoubles(board, cfg.rounds[r], rnd);
  });

  let finalQ = null;
  if (cfg.final.on) {
    // The chosen topic (or the best stocked one) first, then the next, until one has a question that clashes with
    // nothing on the boards: with few questions left in a topic, every one of them can share a subject or answer with
    // a tile, and a game should never lose its final for that.
    const ranked = finalCats(cfg, pool, tr);
    const order = cfg.final.cat === 'auto' ? ranked : [cfg.final.cat].concat(ranked.filter((c) => c !== cfg.final.cat));
    let got = null;
    let cat = order[0] || null;
    for (const c of order) {
      got = chooseFinal(pool, c, tr, rnd);
      if (got) {
        if (cfg.final.cat !== 'auto' && c !== cfg.final.cat) warnings.push({ code: 'final-moved', from: cfg.final.cat, cat: c });
        cat = c;
        break;
      }
    }
    if (got) {
      take(tr, got);
      chosen.push(got);
      finalQ = got.id;
    } else {
      finalQ = finalFromBoard(cfg, boards, spare, tr, rnd, chosen, warnings);
      if (!finalQ) warnings.push({ code: 'no-final', cat: cat || null });
    }
  }

  const questions = {};
  chosen.forEach((e) => {
    questions[e.id] = snapshot(e.q, e.cat);
  });
  return { boards, finalQ, questions, warnings };
}

// A replacement for the open tile, under the same rules as the board. Every question already in the game (boards,
// final, earlier swaps) and every question shown counts against it.
export function pickSwap({ save, state, packs, history, today } = {}) {
  const cur = state && state.current;
  if (!isObject(save) || !cur) return null;
  const cfg = normalizeConfig(save.config);
  const round = cfg.rounds[cur.r];
  const board = Array.isArray(save.boards) ? save.boards[cur.r] : null;
  if (!round || !isObject(board) || !Array.isArray(board.cats)) return null;
  const pool = withColumns(poolOf(packs, history, today), cfg);
  const subjects = {};
  Object.keys(pool).forEach((cat) => {
    TIERS.forEach((t) => {
      pool[cat][t].forEach((e) => {
        subjects[e.id] = e.subjects;
      });
    });
  });
  const tr = tracker();
  const inGame = isObject(save.questions) ? save.questions : {};
  Object.keys(inGame).forEach((id) => {
    const snap = isObject(inGame[id]) ? inGame[id] : {};
    const answers = answersOf(snap);
    const leaks = answers.filter((a) => a.length >= MIN_LEAK);
    take(tr, { id, subjects: subjects[id] || [], answers, leaks, text: textOf(snap) });
  });
  const shown = Array.isArray(state.shown) ? state.shown : [];
  shown.forEach((id) => tr.ids.add(id));
  const rnd = mulberry32(hashSeed(`${cfg.seed}:swap:${cur.r}:${cur.c}:${cur.row}:${shown.length}`));
  // In a pooled column, a topic not yet on that column first, as on the board.
  let spread = null;
  if (has(cfg.columns, board.cats[cur.c])) {
    spread = new Set();
    const col = Array.isArray(board.cells) && Array.isArray(board.cells[cur.c]) ? board.cells[cur.c] : [];
    col.forEach((id) => {
      if (id && isObject(inGame[id]) && typeof inGame[id].cat === 'string') spread.add(inGame[id].cat);
    });
  }
  const got = fill(pool, board.cats[cur.c], rowTier(round, cur.row), tr, rnd, spread);
  return got ? got.e.id : null;
}
