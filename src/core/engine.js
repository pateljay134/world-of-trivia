// The game engine. A save holds the setup and a log of events; the state is rebuilt by replaying the log, so undo
// drops the last event and a saved game picks up exactly where it stopped. Rules and shapes: docs/engine.md.

import { normalizeConfig, tileValue, stealValue, finalFloor, maxWager, MIN_WAGER } from './rules.js';
import { CURRENT_SCHEMA } from './migrate.js';

const KIND = 'world-of-trivia-save';
const QUIET = ['pause', 'resume']; // undo steps over these

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const isIndex = (n) => Number.isInteger(n) && n >= 0;
const isTime = (at) => typeof at === 'number' && Number.isFinite(at) && Math.abs(at) <= 8.64e15;
const keyOf = (r, c, row) => `${r}:${c}:${row}`;
const iso = (at) => new Date(at).toISOString();
const copy = (value) => JSON.parse(JSON.stringify(value));

export function newGame({ id, name, at, app, dataVersion, config, teams, boards, finalQ, questions } = {}) {
  if (!isTime(at)) throw new Error('newGame needs the time in epoch milliseconds as "at"');
  const time = iso(at);
  return {
    kind: KIND,
    schema: CURRENT_SCHEMA,
    id: typeof id === 'string' ? id : '',
    name: typeof name === 'string' ? name.trim() : '',
    created: time,
    updated: time,
    app: typeof app === 'string' ? app : '',
    dataVersion: typeof dataVersion === 'string' ? dataVersion : '',
    status: 'active',
    config: normalizeConfig(config),
    teams: normalizeTeams(teams),
    boards: Array.isArray(boards) ? copy(boards) : [],
    finalQ: typeof finalQ === 'string' && finalQ ? finalQ : null,
    questions: isObject(questions) ? copy(questions) : {},
    events: [],
  };
}

// Keeps the ids the caller gave when they are unique and numbers the rest t1, t2... and p1, p2... Player ids are
// unique across the whole game because the tally in the state is keyed by player.
function normalizeTeams(teams) {
  const list = (Array.isArray(teams) ? teams : []).filter(isObject);
  const usedTeams = new Set();
  const usedPlayers = new Set();
  const counters = { t: 0, p: 0 };
  const claim = (id, used) => {
    if (typeof id !== 'string' || !id || used.has(id)) return '';
    used.add(id);
    return id;
  };
  const fresh = (prefix, used) => {
    let id;
    do {
      counters[prefix] += 1;
      id = prefix + counters[prefix];
    } while (used.has(id));
    used.add(id);
    return id;
  };
  const playersOf = (team) =>
    (Array.isArray(team.players) ? team.players : [])
      .map((p) => (typeof p === 'string' ? { name: p } : p))
      .filter(isObject);
  const teamIds = list.map((team) => claim(team.id, usedTeams));
  const playerIds = list.map((team) => playersOf(team).map((p) => claim(p.id, usedPlayers)));
  return list.map((team, i) => ({
    id: teamIds[i] || fresh('t', usedTeams),
    name: typeof team.name === 'string' ? team.name.trim() : '',
    color: typeof team.color === 'string' ? team.color : '',
    players: playersOf(team).map((p, j) => ({
      id: playerIds[i][j] || fresh('p', usedPlayers),
      name: typeof p.name === 'string' ? p.name.trim() : '',
    })),
  }));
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

function context(save) {
  const cfg = normalizeConfig(save.config);
  const teams = (Array.isArray(save.teams) ? save.teams : []).filter(isObject);
  const playerTeam = {};
  teams.forEach((team) => {
    (Array.isArray(team.players) ? team.players : []).forEach((p) => {
      if (isObject(p) && typeof p.id === 'string') playerTeam[p.id] = team.id;
    });
  });
  const boards = Array.isArray(save.boards) ? save.boards : [];
  return {
    save,
    cfg,
    rules: cfg.rules,
    teams,
    teamIds: teams.map((team) => team.id),
    playerTeam,
    boards,
    grid: boards.map((board) =>
      isObject(board) && Array.isArray(board.cells) ? board.cells.map((col) => (Array.isArray(col) ? col : [])) : []
    ),
    questions: isObject(save.questions) ? save.questions : {},
    floor: finalFloor(cfg),
  };
}

function initial(ctx) {
  const st = {
    phase: 'board',
    paused: false,
    round: 0,
    scores: {},
    turn: ctx.teamIds.length ? ctx.teamIds[0] : null,
    tiles: {},
    current: null,
    final: null,
    shown: [],
    players: {},
    tilesLeft: 0,
    names: {}, // team names after any team.rename events
  };
  ctx.teams.forEach((team) => {
    st.scores[team.id] = 0;
    st.names[team.id] = team.name;
  });
  Object.keys(ctx.playerTeam).forEach((id) => {
    st.players[id] = 0;
  });
  ctx.grid.forEach((cols, r) => {
    cols.forEach((col, c) => {
      col.forEach((qid, row) => {
        const ok = typeof qid === 'string' && qid !== '';
        // A cell the board builder could not fill is never playable.
        st.tiles[keyOf(r, c, row)] = { done: !ok, qid: ok ? qid : null, winner: null };
      });
    });
  });
  enterRound(ctx, st, 0);
  return st;
}

function enterRound(ctx, st, r) {
  st.round = r;
  st.current = null;
  st.tilesLeft = tilesLeftIn(ctx, st, r);
  st.phase = st.tilesLeft > 0 ? 'board' : 'roundEnd';
}

function tilesLeftIn(ctx, st, r) {
  let left = 0;
  (ctx.grid[r] || []).forEach((col, c) => {
    col.forEach((qid, row) => {
      if (!st.tiles[keyOf(r, c, row)].done) left += 1;
    });
  });
  return left;
}

function isDouble(ctx, r, c, row) {
  const board = ctx.boards[r];
  const doubles = isObject(board) && Array.isArray(board.doubles) ? board.doubles : [];
  return doubles.some((d) => Array.isArray(d) && d[0] === c && d[1] === row);
}

function valueOf(ctx, cur) {
  const round = ctx.cfg.rounds[cur.r];
  return tileValue({ round, row: cur.row, double: cur.double, hinted: cur.hinted, rules: ctx.rules });
}

function see(st, qid) {
  if (qid && st.shown.indexOf(qid) === -1) st.shown.push(qid);
}

function hasHint(ctx, qid) {
  const q = ctx.questions[qid];
  return isObject(q) && typeof q.hint === 'string' && q.hint.trim() !== '';
}

// True when a tile of any round, or the final, already uses the question.
function inUse(ctx, st, qid) {
  if (qid === ctx.save.finalQ) return true;
  return Object.keys(st.tiles).some((key) => st.tiles[key].qid === qid);
}

// Teams that may still be marked on the open tile: the picking team first, then, with steals on, every team not
// marked yet.
function markable(ctx, st) {
  const marks = st.current.marks;
  if (!Object.keys(marks).length) return [st.turn];
  if (!(ctx.rules.steal > 0)) return [];
  return ctx.teamIds.filter((id) => !has(marks, id));
}

function finish(ctx, st, winner) {
  const cur = st.current;
  const tile = st.tiles[keyOf(cur.r, cur.c, cur.row)];
  tile.done = true;
  tile.winner = winner;
  if (ctx.rules.turns === 'winner') {
    if (winner) st.turn = winner;
  } else if (ctx.teamIds.length) {
    st.turn = ctx.teamIds[(ctx.teamIds.indexOf(st.turn) + 1) % ctx.teamIds.length];
  }
  st.current = null;
  st.tilesLeft = tilesLeftIn(ctx, st, st.round);
  st.phase = st.tilesLeft > 0 ? 'board' : 'roundEnd';
}

const asking = (st) => st.phase === 'question' && !!st.current && !st.current.revealed;
const answered = (st) => st.phase === 'question' && !!st.current && st.current.revealed;
const stage = (st) => (st.phase === 'final' && st.final ? st.final.stage : '');

// When each event type may happen at all; the handlers below check the event's own fields.
const GATES = {
  open: (ctx, st) => st.phase === 'board' && st.tilesLeft > 0,
  hint: (ctx, st) => asking(st) && !st.current.hinted && hasHint(ctx, st.current.qid),
  swap: (ctx, st) => asking(st) && st.current.swaps < ctx.rules.swapsPerTile,
  close: (ctx, st) => asking(st),
  reveal: (ctx, st) => asking(st),
  mark: (ctx, st) => answered(st) && markable(ctx, st).length > 0,
  nobody: (ctx, st) => answered(st),
  credit: (ctx) => Object.keys(ctx.playerTeam).length > 0,
  adjust: (ctx) => ctx.teamIds.length > 0,
  'team.rename': (ctx) => ctx.teamIds.length > 0,
  'round.next': (ctx, st) => st.phase === 'board' || st.phase === 'roundEnd',
  'final.wager': (ctx, st) => stage(st) === 'wagers',
  'final.ask': (ctx, st) => stage(st) === 'wagers',
  'final.reveal': (ctx, st) => stage(st) === 'question',
  'final.mark': (ctx, st) => stage(st) === 'revealed',
  'final.apply': (ctx, st) => stage(st) === 'revealed',
  end: (ctx, st) => st.phase !== 'results',
  pause: (ctx, st) => !st.paused,
  resume: (ctx, st) => st.paused,
};

const noTeam = (ctx, team) => ctx.teamIds.indexOf(team) === -1;

// Teams in the final (every team with points to wager; the others sit out) that have no right or wrong mark yet.
function unmarkedFinalists(ctx, st) {
  const f = st.final;
  if (!f) return [];
  return ctx.teamIds.filter((id) => maxWager(st.scores[id], ctx.floor) >= MIN_WAGER && !has(f.marks, id));
}

// Each handler checks the event's fields before it changes anything, then updates `st` in place. A returned string
// is the reason the event was refused.
const HANDLERS = {
  open(ctx, st, ev) {
    if (ev.r !== st.round) return "that tile is not on this round's board";
    if (!isIndex(ev.c) || !isIndex(ev.row) || !has(st.tiles, keyOf(ev.r, ev.c, ev.row))) return 'there is no such tile';
    const tile = st.tiles[keyOf(ev.r, ev.c, ev.row)];
    if (tile.done) return 'that tile has been played';
    const round = ctx.cfg.rounds[ev.r];
    if (!round) return 'this round is missing from the settings';
    const cur = { r: ev.r, c: ev.c, row: ev.row, qid: tile.qid, double: isDouble(ctx, ev.r, ev.c, ev.row) };
    cur.hinted = false;
    cur.swaps = 0;
    cur.revealed = false;
    cur.marks = {};
    cur.value = valueOf(ctx, cur);
    st.current = cur;
    st.phase = 'question';
    see(st, tile.qid);
  },
  hint(ctx, st) {
    st.current.hinted = true;
    st.current.value = valueOf(ctx, st.current);
  },
  swap(ctx, st, ev) {
    const q = ev.q;
    if (typeof q !== 'string' || !q) return 'a swap needs the id of the new question';
    if (!has(ctx.questions, q)) return 'the new question is not in this game';
    if (st.shown.indexOf(q) !== -1) return 'that question has been shown already';
    if (inUse(ctx, st, q)) return 'that question is already on the board';
    const cur = st.current;
    cur.qid = q;
    cur.swaps += 1;
    cur.hinted = false; // the hint belonged to the question that was swapped out
    cur.value = valueOf(ctx, cur);
    st.tiles[keyOf(cur.r, cur.c, cur.row)].qid = q;
    see(st, q);
  },
  close(ctx, st) {
    st.current = null;
    st.phase = 'board';
  },
  reveal(ctx, st) {
    st.current.revealed = true;
  },
  mark(ctx, st, ev) {
    if (noTeam(ctx, ev.team)) return 'there is no such team';
    if (typeof ev.ok !== 'boolean') return 'a mark needs ok set to true or false';
    const cur = st.current;
    if (has(cur.marks, ev.team)) return 'that team has been marked already';
    const first = !Object.keys(cur.marks).length;
    if (first && ev.team !== st.turn) return 'the picking team is marked first';
    if (!first && !(ctx.rules.steal > 0)) return 'steals are off';
    const points = first ? cur.value : stealValue(cur.value, ctx.rules);
    const penalty = first ? ctx.rules.negative : ctx.rules.stealPenalty;
    if (ev.ok) st.scores[ev.team] += points;
    else if (penalty) st.scores[ev.team] -= points;
    cur.marks[ev.team] = ev.ok;
    // Done on the first right answer; after the one steal try when stealOnce is on (only the team that answered first
    // may steal, so nobody can copy a rival's answer); or once no team is left to mark (with steals off, that is the
    // picking team).
    if (ev.ok) finish(ctx, st, ev.team);
    else if (!first && ctx.rules.stealOnce) finish(ctx, st, null);
    else if (!markable(ctx, st).length) finish(ctx, st, null);
  },
  nobody(ctx, st) {
    finish(ctx, st, null);
  },
  credit(ctx, st, ev) {
    if (noTeam(ctx, ev.team)) return 'there is no such team';
    if (typeof ev.player !== 'string' || ctx.playerTeam[ev.player] !== ev.team) return 'that player is not on that team';
    st.players[ev.player] += 1;
  },
  adjust(ctx, st, ev) {
    if (noTeam(ctx, ev.team)) return 'there is no such team';
    if (typeof ev.delta !== 'number' || !Number.isFinite(ev.delta)) return 'an adjustment needs a number';
    st.scores[ev.team] += ev.delta;
  },
  'team.rename'(ctx, st, ev) {
    if (noTeam(ctx, ev.team)) return 'there is no such team';
    const name = typeof ev.name === 'string' ? ev.name.trim() : '';
    if (!name) return 'a team needs a name';
    st.names[ev.team] = name;
  },
  'round.next'(ctx, st) {
    if (st.round + 1 < ctx.cfg.rounds.length) {
      enterRound(ctx, st, st.round + 1);
      return;
    }
    st.current = null;
    st.tilesLeft = 0;
    const qid = ctx.save.finalQ;
    if (ctx.cfg.final.on && typeof qid === 'string' && has(ctx.questions, qid)) {
      const wagers = {};
      ctx.teamIds.forEach((id) => {
        wagers[id] = 0;
      });
      st.phase = 'final';
      st.final = { stage: 'wagers', qid, wagers, marks: {} };
    } else {
      st.phase = 'results';
    }
  },
  'final.wager'(ctx, st, ev) {
    if (noTeam(ctx, ev.team)) return 'there is no such team';
    if (typeof ev.amount !== 'number' || !Number.isFinite(ev.amount)) return 'a wager needs a number';
    const top = maxWager(st.scores[ev.team], ctx.floor);
    if (top < MIN_WAGER) return 'a team needs points to wager';
    const amount = Math.round(ev.amount);
    if (amount < MIN_WAGER || amount > top) return `a wager must be from ${MIN_WAGER} to ${top}`;
    st.final.wagers[ev.team] = amount;
  },
  'final.ask'(ctx, st) {
    st.final.stage = 'question';
    see(st, st.final.qid);
  },
  'final.reveal'(ctx, st) {
    st.final.stage = 'revealed';
  },
  'final.mark'(ctx, st, ev) {
    if (noTeam(ctx, ev.team)) return 'there is no such team';
    if (typeof ev.ok !== 'boolean') return 'a mark needs ok set to true or false';
    st.final.marks[ev.team] = ev.ok;
  },
  'final.apply'(ctx, st) {
    const f = st.final;
    ctx.teamIds.forEach((id) => {
      if (!has(f.marks, id)) return;
      const wager = f.wagers[id] || 0;
      st.scores[id] += f.marks[id] ? wager : -wager;
    });
    st.phase = 'results';
  },
  end(ctx, st) {
    st.current = null;
    st.tilesLeft = 0;
    st.phase = 'results';
  },
  pause(ctx, st) {
    st.paused = true;
  },
  resume(ctx, st) {
    st.paused = false;
  },
};

// Checks one event and applies it to `st` in place. Returns '' when it was applied, or the reason it was refused; a
// refused event leaves `st` as it was.
function step(ctx, st, ev) {
  const type = ev.t;
  if (typeof type !== 'string' || !has(GATES, type)) return `unknown event "${String(type)}"`;
  if (st.paused && type !== 'resume') return 'the game is paused';
  if (!GATES[type](ctx, st)) return `"${type}" is not allowed now`;
  return HANDLERS[type](ctx, st, ev) || '';
}

function replay(save) {
  const ctx = context(save);
  const st = initial(ctx);
  // apply() stores only events that were allowed, so a refused one here comes from an edited file. It is skipped,
  // and validateSave reports it.
  (Array.isArray(save.events) ? save.events : []).forEach((ev) => {
    if (isObject(ev)) step(ctx, st, ev);
  });
  return { ctx, st };
}

const statusOf = (st) => (st.phase === 'results' ? 'finished' : 'active');

export function derive(save) {
  return replay(save).st;
}

// A swap may carry the new question as `question` (a pack question or a snapshot); its snapshot is stored with the
// game's other snapshots and the stored event keeps only the id.
export function apply(save, event) {
  if (!isObject(event)) return { error: 'an event must be an object' };
  if (!isTime(event.at)) return { error: 'an event needs its time in epoch milliseconds as "at"' };
  const { ctx, st } = replay(save);
  const ev = Object.assign({}, event);
  delete ev.question;
  let questions = ctx.questions;
  const extra = event.question;
  if (ev.t === 'swap' && isObject(extra) && typeof ev.q === 'string' && !has(questions, ev.q)) {
    if (has(extra, 'id') && extra.id !== ev.q) return { error: 'the new question does not match the id in "q"' };
    const cur = st.current;
    const board = cur ? ctx.boards[cur.r] : null;
    const cat = typeof extra.cat === 'string' ? extra.cat : board && Array.isArray(board.cats) ? board.cats[cur.c] : '';
    questions = Object.assign({}, questions);
    questions[ev.q] = snapshot(extra, cat);
    ctx.questions = questions;
  }
  // Checked here rather than in GATES, so games saved before this rule still replay to the same end.
  if (ev.t === 'final.apply' && unmarkedFinalists(ctx, st).length) return { error: 'mark every team in the final right or wrong first' };
  const error = step(ctx, st, ev);
  if (error) return { error };
  const next = Object.assign({}, save, {
    questions,
    events: (Array.isArray(save.events) ? save.events : []).concat([ev]),
    updated: iso(ev.at),
    status: statusOf(st),
  });
  return { save: next, state: st };
}

export function undo(save) {
  const events = Array.isArray(save.events) ? save.events : [];
  let i = events.length - 1;
  while (i >= 0 && isObject(events[i]) && QUIET.indexOf(events[i].t) !== -1) i -= 1;
  if (i < 0) return { error: 'there is nothing to undo' };
  const next = Object.assign({}, save, { events: events.slice(0, i).concat(events.slice(i + 1)) });
  const state = derive(next);
  next.status = statusOf(state);
  return { save: next, state };
}

export function allowed(save, state) {
  const ctx = context(save);
  const st = state || derive(save);
  if (st.paused) return new Set(['resume']);
  const ok = new Set(Object.keys(GATES).filter((type) => GATES[type](ctx, st)));
  if (ok.has('final.apply') && unmarkedFinalists(ctx, st).length) ok.delete('final.apply');
  return ok;
}

// Highest score first; teams on the same score share a rank (1, 1, 3) and keep their setup order.
export function standings(save, state) {
  const st = state || derive(save);
  const rows = (Array.isArray(save.teams) ? save.teams : []).map((team, i) => ({
    id: team.id,
    name: (st.names && st.names[team.id]) || team.name,
    color: team.color,
    score: st.scores[team.id] || 0,
    order: i,
  }));
  rows.sort((a, b) => b.score - a.score || a.order - b.order);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    color: row.color,
    score: row.score,
    rank: 1 + rows.filter((other) => other.score > row.score).length,
  }));
}

export function currentQuestion(save, state) {
  const st = state || derive(save);
  let qid = null;
  if (st.current) qid = st.current.qid;
  else if (st.phase === 'final' && st.final) qid = st.final.qid;
  const questions = isObject(save.questions) ? save.questions : {};
  if (!qid || !has(questions, qid)) return null;
  return Object.assign({ id: qid }, questions[qid]);
}
