import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STORES, memoryStore, webStorageStore, idbStore, openStore } from '../../src/data/store.js';
import { fakeIndexedDB, fakeStorage } from './fakes.mjs';

// Every backend must pass the same checks.
async function checkRoundTrip(store) {
  assert.equal(await store.set('saves', 's-b', { n: 2 }), true);
  assert.equal(await store.set('saves', 's-a', { n: 1, list: [1, 'two'] }), true);
  assert.equal(await store.set('rosters', 's-a', 'another store'), true);
  assert.deepEqual(await store.get('saves', 's-a'), { n: 1, list: [1, 'two'] });
  assert.equal(await store.get('saves', 'missing'), undefined);
  assert.deepEqual(await store.keys('saves'), ['s-a', 's-b']);
  assert.deepEqual(await store.getAll('saves'), [{ n: 1, list: [1, 'two'] }, { n: 2 }]);
  const value = await store.get('saves', 's-a');
  value.n = 99;
  assert.equal((await store.get('saves', 's-a')).n, 1, 'callers get a copy');
  assert.equal(await store.set('saves', 's-a', { n: 3 }), true);
  assert.deepEqual(await store.get('saves', 's-a'), { n: 3 });
  assert.equal(await store.del('saves', 's-a'), true);
  assert.equal(await store.get('saves', 's-a'), undefined);
  assert.deepEqual(await store.keys('saves'), ['s-b']);
  assert.equal(await store.get('rosters', 's-a'), 'another store');
}

async function checkBadInput(store) {
  const loop = {};
  loop.self = loop;
  assert.equal(await store.set('nope', 'k', 1), false);
  assert.equal(await store.get('nope', 'k'), undefined);
  assert.equal(await store.del('nope', 'k'), false);
  assert.deepEqual(await store.keys('nope'), []);
  assert.deepEqual(await store.getAll('nope'), []);
  assert.equal(await store.set('saves', 7, 1), false);
  assert.equal(await store.set('saves', 'k', undefined), false);
  assert.equal(await store.set('saves', 'k', 10n), false);
  assert.equal(await store.set('saves', 'k', loop), false);
  assert.equal(await store.get('saves', 'k'), undefined);
}

async function withWindow(win, fn) {
  globalThis.window = win;
  try {
    await fn();
  } finally {
    delete globalThis.window;
  }
}

function blockedWindow() {
  const win = {};
  ['indexedDB', 'localStorage'].forEach((name) => {
    Object.defineProperty(win, name, {
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
  });
  return win;
}

test('there are five stores', () => {
  assert.deepEqual(STORES, ['packs', 'saves', 'rosters', 'history', 'prefs']);
});

test('memoryStore keeps JSON copies per store', async () => {
  const store = memoryStore();
  assert.equal(store.kind, 'mem');
  await checkRoundTrip(store);
  await checkBadInput(store);
});

test('webStorageStore keeps prefixed keys and leaves other entries alone', async () => {
  const storage = fakeStorage({ 'wot.active': '{"id":"x"}', 'wot.saves-old': '1', 'other.saves/s-z': '{}' });
  const store = webStorageStore(storage);
  assert.equal(store.kind, 'ls');
  await checkRoundTrip(store);
  await checkBadInput(store);
  assert.equal(storage.getItem('wot.saves/s-b'), '{"n":2}');
  assert.equal(storage.getItem('wot.active'), '{"id":"x"}');
  assert.equal(storage.getItem('other.saves/s-z'), '{}');
  const other = webStorageStore(storage, 'test:');
  assert.equal(await other.set('prefs', 'theme', 'midnight'), true);
  assert.equal(storage.getItem('test:prefs/theme'), '"midnight"');
  assert.deepEqual(await store.keys('prefs'), []);
});

test('webStorageStore reports false when the quota is exceeded and keeps the old value', async () => {
  const storage = fakeStorage();
  const store = webStorageStore(storage);
  assert.equal(await store.set('saves', 's-a', { v: 1 }), true);
  storage.failWrites = true;
  assert.equal(await store.set('saves', 's-a', { v: 2 }), false);
  assert.deepEqual(await store.get('saves', 's-a'), { v: 1 });
  storage.failWrites = false;
  assert.equal(await store.set('saves', 's-a', { v: 2 }), true);
  assert.deepEqual(await store.get('saves', 's-a'), { v: 2 });
});

test('webStorageStore never throws when the browser blocks storage', async () => {
  const storage = fakeStorage({ 'wot.saves/s-a': '{"v":1}' });
  storage.blocked = true;
  const store = webStorageStore(storage);
  const calls = [
    store.get('saves', 's-a'),
    store.set('saves', 's-b', 1),
    store.del('saves', 's-a'),
    store.keys('saves'),
    store.getAll('saves'),
  ];
  calls.forEach((call) => assert.ok(call instanceof Promise));
  assert.deepEqual(await Promise.all(calls), [undefined, false, false, [], []]);
});

test('an unreadable entry reads as undefined and is left out of getAll', async () => {
  const store = webStorageStore(fakeStorage({ 'wot.saves/s-a': '{"v":1}', 'wot.saves/s-b': '{broken' }));
  assert.equal(await store.get('saves', 's-b'), undefined);
  assert.deepEqual(await store.getAll('saves'), [{ v: 1 }]);
  assert.deepEqual(await store.keys('saves'), ['s-a', 's-b']);
});

test('idbStore opens version 1 with every store and behaves like the others', async () => {
  const idb = fakeIndexedDB();
  const store = await idbStore(idb);
  assert.equal(store.kind, 'idb');
  assert.deepEqual(idb.opened, { name: 'world-of-trivia', version: 1 });
  assert.deepEqual(idb.storeNames(), [...STORES].sort());
  await checkRoundTrip(store);
  await checkBadInput(store);
});

test('idbStore reports false or undefined when requests fail', async () => {
  const idb = fakeIndexedDB();
  const store = await idbStore(idb);
  assert.equal(await store.set('saves', 's-a', { v: 1 }), true);
  idb.failWrites = true;
  assert.equal(await store.set('saves', 's-a', { v: 2 }), false, 'an aborted transaction is not a saved write');
  assert.equal(await store.del('saves', 's-a'), false);
  idb.failWrites = false;
  idb.failReads = true;
  assert.equal(await store.get('saves', 's-a'), undefined);
  assert.deepEqual(await store.keys('saves'), []);
  assert.deepEqual(await store.getAll('saves'), []);
  idb.failReads = false;
  assert.deepEqual(await store.get('saves', 's-a'), { v: 1 });
  idb.db.onversionchange();
  assert.equal(idb.db.closed, true, 'another tab upgrading the database gets it');
  assert.equal(await store.set('saves', 's-a', { v: 3 }), false);
  assert.equal(await store.get('saves', 's-a'), undefined);
});

test('idbStore resolves undefined when the database cannot be opened', async () => {
  assert.equal(await idbStore(undefined), undefined);
  assert.equal(await idbStore(fakeIndexedDB({ open: 'throw' })), undefined);
  assert.equal(await idbStore(fakeIndexedDB({ open: 'error' })), undefined);
  assert.equal(await idbStore(fakeIndexedDB({ open: 'blocked' })), undefined);
  const late = fakeIndexedDB({ open: 'blocked-then-open' });
  assert.equal(await idbStore(late), undefined);
  assert.equal(late.db.closed, true, 'a connection that arrives after a blocked open is closed');
});

test('idbStore gives up on an open that never answers', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = idbStore(fakeIndexedDB({ open: 'hang' }));
  t.mock.timers.tick(4000);
  assert.equal(await pending, undefined);
});

test('openStore falls back from IndexedDB to localStorage to memory', async () => {
  assert.equal((await openStore()).kind, 'mem', 'no browser at all');
  await withWindow({ indexedDB: fakeIndexedDB(), localStorage: fakeStorage() }, async () => {
    assert.equal((await openStore()).kind, 'idb');
  });
  const storage = fakeStorage();
  await withWindow({ indexedDB: fakeIndexedDB({ open: 'error' }), localStorage: storage }, async () => {
    assert.equal((await openStore()).kind, 'ls');
  });
  assert.equal(storage.items.size, 0, 'the write probe is removed again');
  const readOnlyDb = fakeIndexedDB();
  readOnlyDb.failWrites = true;
  await withWindow({ indexedDB: readOnlyDb, localStorage: fakeStorage() }, async () => {
    assert.equal((await openStore()).kind, 'ls', 'an empty database that cannot write is skipped');
  });
  const privateMode = fakeStorage();
  privateMode.failWrites = true;
  await withWindow({ localStorage: privateMode }, async () => {
    assert.equal((await openStore()).kind, 'mem');
  });
  await withWindow(blockedWindow(), async () => {
    assert.equal((await openStore()).kind, 'mem');
  });
});

test('openStore keeps a full store that already holds saved games', async () => {
  const storage = fakeStorage({ 'wot.saves/s-a': '{"id":"s-a"}' });
  storage.failWrites = true;
  await withWindow({ localStorage: storage }, async () => {
    const store = await openStore();
    assert.equal(store.kind, 'ls');
    assert.deepEqual(await store.get('saves', 's-a'), { id: 's-a' });
    assert.equal(await store.set('saves', 's-b', { id: 's-b' }), false);
  });
});
