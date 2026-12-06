import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RULES,
  normalizeConfig,
  rowTier,
  rowPoints,
  round50,
  tileValue,
  stealValue,
  finalFloor,
  maxWager,
} from '../../src/core/rules.js';
import { hashSeed } from '../../src/core/rng.js';

test('normalizeConfig fills every default', () => {
  assert.deepEqual(normalizeConfig({}), {
    seed: 0,
    theme: 'classic',
    screen: 'shared',
    rounds: [],
    final: { on: true, cat: 'auto' },
    rules: {
      timer: { open: 30, swap: 30, hint: 15 },
      hintFactor: 0.5,
      swapsPerTile: 1,
      steal: 0,
      stealOnce: true,
      stealPenalty: false,
      negative: false,
      turns: 'rotate',
      doubleMode: 'x2',
      finalFloor: 'zero',
    },
    columns: {},
  });
  assert.deepEqual(normalizeConfig({}).rules, DEFAULT_RULES);
  assert.deepEqual(normalizeConfig(undefined), normalizeConfig({}));
  assert.deepEqual(normalizeConfig({ rounds: [{ cats: ['a', 'b', 'c'] }] }).rounds, [
    { name: '', cats: ['a', 'b', 'c'], rows: 5, range: [1, 5], mult: 1, doubles: 1 },
  ]);
  assert.ok(Object.isFrozen(DEFAULT_RULES) && Object.isFrozen(DEFAULT_RULES.timer));
});

const MESSY = {
  seed: 12.7,
  screen: 'tv',
  rounds: [
    { name: ' Opening ', cats: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'a', 7], rows: 9, range: [5, 5], mult: 0, doubles: 4 },
    { cats: ['a', 'b', 'c'], rows: 1, range: [3, 1], mult: 7.6, doubles: -1 },
    { cats: ['a', 'b', 'c'], rows: 4.4, range: [0, 9], mult: '2', doubles: 1.6 },
  ],
  final: { on: 'yes', cat: '' },
  rules: {
    timer: { open: 40, swap: 999, hint: -3 },
    hintFactor: 3,
    swapsPerTile: 9,
    steal: 2,
    stealPenalty: 'yes',
    negative: 1,
    turns: 'random',
    doubleMode: 'x3',
    finalFloor: 'bottom',
  },
};

test('normalizeConfig clamps every range in the contract', () => {
  const cfg = normalizeConfig(MESSY);
  assert.equal(cfg.seed, 12);
  assert.equal(cfg.screen, 'shared');
  const six = ['a', 'b', 'c', 'd', 'e', 'f'];
  assert.deepEqual(cfg.rounds[0], { name: 'Opening', cats: six, rows: 5, range: [4, 5], mult: 1, doubles: 2 });
  assert.deepEqual(cfg.rounds[1], { name: '', cats: ['a', 'b', 'c'], rows: 3, range: [1, 3], mult: 5, doubles: 0 });
  assert.deepEqual(cfg.rounds[2], { name: '', cats: ['a', 'b', 'c'], rows: 4, range: [1, 5], mult: 1, doubles: 2 });
  assert.deepEqual(cfg.final, { on: true, cat: 'auto' });
  assert.deepEqual(cfg.rules, {
    timer: { open: 45, swap: 120, hint: 0 },
    hintFactor: 1,
    swapsPerTile: 3,
    steal: 1,
    stealOnce: true,
    stealPenalty: false,
    negative: false,
    turns: 'rotate',
    doubleMode: 'x2',
    finalFloor: 'zero',
  });
  assert.deepEqual(normalizeConfig(cfg), cfg);
  const low = normalizeConfig({ rules: { swapsPerTile: -2, steal: -1, hintFactor: -1 } }).rules;
  assert.deepEqual([low.swapsPerTile, low.steal, low.hintFactor], [0, 0, 0]);
});

test('the open timer snaps to 0, 30, 45 or 60 seconds', () => {
  const open = (v) => normalizeConfig({ rules: { timer: { open: v } } }).rules.timer.open;
  assert.deepEqual([0, -5, 10, 30, 37, 50, 60, 100].map(open), [0, 0, 30, 30, 30, 45, 60, 60]);
  assert.equal(open(undefined), 30);
});

test('seeds become uint32 numbers', () => {
  assert.equal(normalizeConfig({ seed: -1 }).seed, 4294967295);
  assert.equal(normalizeConfig({ seed: 'party' }).seed, hashSeed('party'));
  assert.equal(normalizeConfig({ seed: null }).seed, 0);
});

test('rowTier spreads the tier range over the rows', () => {
  const tiers = (range, rows) => Array.from({ length: rows }, (_, i) => rowTier({ range, rows }, i));
  assert.deepEqual(tiers([1, 5], 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(tiers([1, 5], 3), [1, 3, 5]);
  assert.deepEqual(tiers([1, 3], 5), [1, 2, 2, 3, 3]);
  assert.deepEqual(tiers([2, 4], 4), [2, 3, 3, 4]);
  assert.deepEqual(tiers([1, 2], 4), [1, 1, 2, 2]);
});

test('rowPoints is (row + 1) x 100 x mult', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => rowPoints({ mult: 1 }, i)), [100, 200, 300, 400, 500]);
  assert.deepEqual([0, 1, 2].map((i) => rowPoints({ mult: 3 }, i)), [300, 600, 900]);
});

test('round50 rounds to the nearest 50, with 50 as the least award above 0', () => {
  const cases = [
    [-100, 0], [0, 0], [NaN, 0], [1, 50], [24, 50], [74, 50],
    [75, 100], [124, 100], [125, 150], [160, 150], [175, 200], [600, 600],
  ];
  for (const [n, want] of cases) assert.equal(round50(n), want, `round50(${n})`);
});

test('tileValue doubles, then applies the hint factor, then rounds', () => {
  const round = { rows: 5, range: [1, 5], mult: 1 };
  const rules = normalizeConfig({}).rules;
  const rulesWith = (change) => Object.assign({}, rules, change);
  const v = (row, double, hinted, r = rules) => tileValue({ round, row, double, hinted, rules: r });
  assert.equal(v(2, false, false), 300);
  assert.equal(v(2, true, false), 600);
  assert.equal(v(2, false, true), 150);
  assert.equal(v(2, true, true), 300);
  assert.equal(v(0, false, true, rulesWith({ hintFactor: 0.3 })), 50);
  assert.equal(v(2, false, true, rulesWith({ hintFactor: 0.3 })), 100);
  assert.equal(v(0, false, true, rulesWith({ hintFactor: 0 })), 0);
  assert.equal(tileValue({ round, row: 1, double: false, hinted: true }), 100);
});

test('stealValue is the tile value times steal, rounded to 50', () => {
  assert.equal(stealValue(300, { steal: 0.5 }), 150);
  assert.equal(stealValue(150, { steal: 0.5 }), 100);
  assert.equal(stealValue(300, { steal: 1 }), 300);
  assert.equal(stealValue(300, { steal: 0 }), 0);
  assert.equal(stealValue(100, DEFAULT_RULES), 0);
});

test('finalFloor is the top tile of the last round with the top floor, else 0 (the default)', () => {
  const rounds = [
    { cats: ['a', 'b', 'c'], rows: 3, mult: 1 },
    { cats: ['a', 'b', 'c'], rows: 4, mult: 3 },
  ];
  assert.equal(finalFloor({ rounds, rules: { finalFloor: 'top' } }), 1200);
  assert.equal(finalFloor({ rounds }), 0);
  assert.equal(finalFloor({ rounds, rules: { finalFloor: 'zero' } }), 0);
  assert.equal(finalFloor({ rounds: [], rules: { finalFloor: 'top' } }), 0);
});

test('maxWager is the larger of the score and the floor, never below 0', () => {
  assert.equal(maxWager(500, 300), 500);
  assert.equal(maxWager(100, 300), 300);
  assert.equal(maxWager(-200, 300), 300);
  assert.equal(maxWager(-200, 0), 0);
  assert.equal(maxWager(0, 0), 0);
});
