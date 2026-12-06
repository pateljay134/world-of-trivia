import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHistory } from '../../src/data/history.js';
import { memoryStore } from '../../src/data/store.js';

test('markShown counts each showing and keeps the latest day', async () => {
  const store = memoryStore();
  const history = createHistory(store);
  assert.deepEqual(await history.load(), {});
  assert.equal(await history.markShown(['tel-0001', 'tel-0002'], 20425), true);
  assert.equal(await history.markShown(['tel-0001', 'tel-0001'], 20431), true);
  const expected = { 'tel-0001': [2, 20431], 'tel-0002': [1, 20425] };
  assert.deepEqual(history.all(), expected);
  assert.deepEqual(await store.get('history', 'shown'), expected);
  assert.deepEqual(await createHistory(store).load(), expected, 'the next visit reads the same history');
});

test('a change made before load() keeps the stored history', async () => {
  const store = memoryStore();
  await store.set('history', 'shown', { 'bre-0001': [4, 20000] });
  const history = createHistory(store);
  assert.equal(await history.markShown(['bre-0002'], 20425), true);
  assert.deepEqual(history.all(), { 'bre-0001': [4, 20000], 'bre-0002': [1, 20425] });
});

test('resetCategory removes only the ids of that category', async () => {
  const store = memoryStore();
  const history = createHistory(store);
  await history.markShown(['tel-0001', 'tel-0002', 'tele-0001', 'bre-0001'], 20425);
  assert.equal(await history.resetCategory('tel'), true);
  assert.deepEqual(history.all(), { 'tele-0001': [1, 20425], 'bre-0001': [1, 20425] });
  assert.deepEqual(await store.get('history', 'shown'), history.all());
  assert.equal(await history.resetCategory(''), false);
});

test('resetAll clears every entry', async () => {
  const store = memoryStore();
  const history = createHistory(store);
  await history.markShown(['tel-0001', 'bre-0001'], 20425);
  assert.equal(await history.resetAll(), true);
  assert.deepEqual(history.all(), {});
  assert.equal(await store.get('history', 'shown'), undefined);
  assert.deepEqual(await createHistory(store).load(), {});
});

test('bad input changes nothing and malformed stored entries are dropped', async () => {
  const store = memoryStore();
  await store.set('history', 'shown', { 'tel-0001': [2, 20000], 'tel-0002': 'junk', 'tel-0003': [1] });
  const history = createHistory(store);
  assert.deepEqual(await history.load(), { 'tel-0001': [2, 20000] });
  assert.equal(await history.markShown('tel-0001', 20425), false);
  assert.equal(await history.markShown(['tel-0001'], NaN), false);
  assert.equal(await history.markShown(['tel-0001'], '20425'), false);
  const view = history.all();
  view['tel-0001'][0] = 99;
  assert.deepEqual(history.all(), { 'tel-0001': [2, 20000] }, 'all() returns a copy');
});
