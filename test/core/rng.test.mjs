import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashSeed, mulberry32, shuffle, pick, weightedPick } from '../../src/core/rng.js';

test('hashSeed gives the same uint32 for the same text', () => {
  assert.equal(hashSeed(''), 2872998923);
  assert.equal(hashSeed('party'), 165016728);
  for (const text of ['', 'a', 'b', 'party', 'world-of-trivia', 'नमस्ते']) {
    const h = hashSeed(text);
    assert.ok(Number.isInteger(h) && h >= 0 && h < 2 ** 32, text);
    assert.equal(hashSeed(text), h);
  }
  assert.notEqual(hashSeed('a'), hashSeed('b'));
});

test('mulberry32 follows the reference sequence and stays in [0, 1)', () => {
  const r = mulberry32(1);
  assert.deepEqual([r(), r(), r()], [0.6270739405881613, 0.002735721180215478, 0.5274470399599522]);
  const s = mulberry32(12345);
  for (let i = 0; i < 10000; i++) {
    const x = s();
    assert.ok(x >= 0 && x < 1);
  }
  const a = mulberry32(99);
  const b = mulberry32(99);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});

test('shuffle returns a new array with the same items and leaves the input alone', () => {
  const list = [1, 2, 3, 4, 5, 6];
  const out = shuffle(list, mulberry32(7));
  assert.deepEqual(list, [1, 2, 3, 4, 5, 6]);
  assert.notEqual(out, list);
  assert.deepEqual(out, [5, 2, 3, 4, 6, 1]);
  assert.deepEqual(out.slice().sort(), list);
  assert.deepEqual(shuffle(list, mulberry32(7)), out);
  assert.deepEqual(shuffle([], mulberry32(1)), []);
});

test('pick takes any item and weightedPick follows the weights', () => {
  const rnd = mulberry32(3);
  assert.equal(pick([], rnd), undefined);
  assert.equal(pick(['only'], rnd), 'only');
  const counts = { a: 0, b: 0, c: 0 };
  const weights = { a: 1, b: 3, c: 0 };
  for (let i = 0; i < 4000; i++) counts[weightedPick(['a', 'b', 'c'], (x) => weights[x], rnd)] += 1;
  assert.equal(counts.c, 0);
  const ratio = counts.b / counts.a;
  assert.ok(ratio > 2.6 && ratio < 3.4, JSON.stringify(counts));
  assert.equal(weightedPick(['a', 'b'], () => 0, rnd), undefined);
  assert.equal(weightedPick(['x'], () => NaN, rnd), undefined);
  assert.equal(weightedPick([], () => 1, rnd), undefined);
});
