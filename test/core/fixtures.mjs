// Fixtures for the core tests: fake packs and small hand-built games. Every question is made up.

import assert from 'node:assert/strict';
import { newGame, apply } from '../../src/core/engine.js';

export const DAY_MS = 86400000;
export const T0 = Date.UTC(2026, 0, 1, 12); // noon UTC on 1 January 2026
export const TODAY = Math.floor(T0 / DAY_MS);

// The 'YYYY-MM-DD' date `days` before TODAY.
export function daysAgo(days) {
  return new Date((TODAY - days) * DAY_MS).toISOString().slice(0, 10);
}

// One pack question. Answers and texts use their own words, so no answer leaks into another question by accident.
export function fakeQuestion(cat, tier, n, extra = {}) {
  const id = `${cat}-${tier}-${n}`;
  return Object.assign(
    {
      id,
      tier,
      format: 'qa',
      q: `Sample question ${n} about ${cat} at tier ${tier}`,
      a: `Answer ${cat} ${tier} ${n}`,
      alt: [],
      hint: `Sample hint ${n}`,
      note: '',
      subjects: [`subject ${id}`],
      added: '2025-01-01',
    },
    extra
  );
}

// `perTier` questions at each tier 1-5; `extra(tier, n)` overrides fields.
export function fakePack(cat, perTier = 4, extra = () => ({})) {
  const out = [];
  for (let tier = 1; tier <= 5; tier++) {
    for (let n = 1; n <= perTier; n++) out.push(fakeQuestion(cat, tier, n, extra(tier, n)));
  }
  return out;
}

export function fakePacks(cats, perTier = 4) {
  const packs = {};
  cats.forEach((cat) => {
    packs[cat] = fakePack(cat, perTier);
  });
  return packs;
}

export function findQuestion(packs, id) {
  for (const cat of Object.keys(packs)) {
    const q = packs[cat].find((x) => x.id === id);
    if (q) return q;
  }
  return null;
}

const CATS = ['alpha', 'beta', 'gamma'];
const TEAMS = [
  { name: 'Red', color: '#d62828' },
  { name: 'Green', color: '#2a9d8f' },
  { name: 'Blue', color: '#264653' },
  { name: 'Gold', color: '#e9c46a' },
];

function snap(cat, tier, label) {
  return {
    cat,
    tier,
    format: 'qa',
    q: `Sample question ${label}`,
    a: `Sample answer ${label}`,
    alt: [],
    hint: `Sample hint ${label}`,
    note: '',
  };
}

// A hand-built game: `rounds` rounds of alpha, beta and gamma with 3 rows (round r has mult r + 1, so its tiles are
// worth 100, 200, 300 times r + 1), tiles named q<r><c><row>, the final question 'qfinal', and the first `teams` of
// Red, Green, Blue and Gold as t1-t4. Round 0 has its doubles at `doubles`; with `players`, each team has one player.
export function makeGame({
  rules = {},
  rounds = 2,
  final = { on: true, cat: 'auto' },
  teams = 3,
  doubles = [[1, 2]],
  players = false,
} = {}) {
  // Steals are off by default since feedback #8, but games saved earlier still use them, so the engine tests play
  // with half-value steals unless a test says otherwise.
  const config = { seed: 7, rounds: [], final, rules: Object.assign({ steal: 0.5 }, rules) };
  const boards = [];
  const questions = {};
  for (let r = 0; r < rounds; r++) {
    const roundDoubles = r === 0 ? doubles : [];
    config.rounds.push({ cats: CATS.slice(), rows: 3, range: [1, 3], mult: r + 1, doubles: roundDoubles.length });
    const cells = CATS.map((cat, c) =>
      [0, 1, 2].map((row) => {
        const id = `q${r}${c}${row}`;
        questions[id] = snap(cat, row + 1, `${r}-${c}-${row}`);
        return id;
      })
    );
    boards.push({ cats: CATS.slice(), cells, doubles: roundDoubles, fallback: [] });
  }
  questions.qfinal = snap('gamma', 5, 'final');
  const teamList = TEAMS.slice(0, teams).map((t, i) =>
    Object.assign({ players: players ? [{ name: `Sample player ${i + 1}` }] : [] }, t)
  );
  return newGame({
    id: 's-abc-0000',
    name: 'Sample game',
    at: T0,
    app: 'test',
    dataVersion: 'v1',
    config,
    teams: teamList,
    boards,
    finalQ: 'qfinal',
    questions,
  });
}

// A pack question that is not in makeGame's game, for swaps.
export function spare(n, extra = {}) {
  return Object.assign(
    {
      id: `spare-${n}`,
      tier: 1,
      format: 'qa',
      q: `Sample spare question ${n}`,
      a: `Sample spare answer ${n}`,
      alt: [],
      hint: `Sample spare hint ${n}`,
      note: '',
      subjects: [],
      added: '2025-06-01',
    },
    extra
  );
}

// Applies the events in order, each one second after the one before, and fails the test if any is refused.
export function play(save, ...events) {
  let s = save;
  let state = null;
  for (const ev of events) {
    const res = apply(s, Object.assign({ at: T0 + (s.events.length + 1) * 1000 }, ev));
    assert.ok(!res.error, `${ev.t} was refused: ${res.error}`);
    s = res.save;
    state = res.state;
  }
  return { save: s, state };
}

export function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.keys(value).forEach((key) => deepFreeze(value[key]));
  }
  return value;
}
