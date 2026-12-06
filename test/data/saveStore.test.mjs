import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSaveStore } from '../../src/data/saveStore.js';
import { memoryStore } from '../../src/data/store.js';
import { fakeStorage } from './fakes.mjs';

const at = (hour) => `2026-12-05T${String(hour).padStart(2, '0')}:00:00.000Z`;

function save(id, updated, status = 'active', extra = {}) {
  return {
    kind: 'world-of-trivia-save',
    schema: 1,
    id,
    name: `Game ${id}`,
    created: at(8),
    updated,
    status,
    events: [],
    ...extra,
  };
}

const mirrored = (mirror) => JSON.parse(mirror.getItem('wot.active'));

test('put, list, load and remove', async () => {
  const mirror = fakeStorage();
  const saves = createSaveStore(memoryStore(), mirror);
  assert.equal(await saves.put(save('s-a', at(9), 'finished')), true);
  assert.equal(await saves.put(save('s-b', at(11))), true);
  assert.equal(await saves.put(save('s-c', at(10))), true);
  const seen = [];
  const list = await saves.list((s) => {
    seen.push(s.id);
    return { id: s.id, name: s.name };
  });
  assert.deepEqual(seen, ['s-b', 's-c', 's-a']);
  assert.deepEqual(list, [
    { id: 's-b', name: 'Game s-b' },
    { id: 's-c', name: 'Game s-c' },
    { id: 's-a', name: 'Game s-a' },
  ]);
  assert.deepEqual(await saves.load('s-c'), save('s-c', at(10)));
  assert.equal(await saves.load('s-x'), undefined);
  assert.equal(await saves.remove('s-c'), true);
  assert.equal(await saves.load('s-c'), undefined);
  assert.equal(mirror.getItem('wot.active'), null, 'removing the mirrored game clears the mirror');
  assert.deepEqual((await saves.list()).map((s) => s.id), ['s-b', 's-a']);
});

test('put copies the latest active save to the mirror', async () => {
  const mirror = fakeStorage();
  const saves = createSaveStore(memoryStore(), mirror);
  await saves.put(save('s-a', at(9)));
  assert.equal(mirrored(mirror).id, 's-a');
  await saves.put(save('s-b', at(10)));
  assert.equal(mirrored(mirror).id, 's-b');
  await saves.put(save('s-a', at(11), 'finished'));
  assert.equal(mirrored(mirror).id, 's-b', 'finishing another game leaves the mirror alone');
  await saves.put(save('s-b', at(12), 'finished'));
  assert.equal(mirror.getItem('wot.active'), null, 'a finished game is not offered for resuming');
  assert.equal(await saves.loadActive(), undefined);
});

test('a save over 100 KB is not copied to the mirror', async () => {
  const mirror = fakeStorage();
  const saves = createSaveStore(memoryStore(), mirror);
  await saves.put(save('s-a', at(9)));
  const big = save('s-a', at(10), 'active', { note: 'x'.repeat(110 * 1024) });
  assert.equal(await saves.put(big), true);
  assert.equal(mirrored(mirror).updated, at(9));
  assert.equal((await saves.loadActive()).updated, at(10), 'the newer copy in the store wins');
});

test('loadActive recovers a game whose store write was lost', async () => {
  const store = memoryStore();
  const mirror = fakeStorage();
  await createSaveStore(store, mirror).put(save('s-a', at(9)));
  // Stands for an IndexedDB write that never finished because the tab closed.
  const lossy = { ...store, set: async () => false };
  const saves = createSaveStore(lossy, mirror);
  const later = save('s-a', at(10), 'active', { events: [{ t: 'open', r: 0, c: 1, row: 2, at: 1 }] });
  assert.equal(await saves.put(later), false);
  assert.equal((await store.get('saves', 's-a')).updated, at(9));
  assert.deepEqual(await saves.loadActive(), later);
  assert.deepEqual(await saves.load('s-a'), later);
  assert.deepEqual(await saves.list((s) => s.updated), [at(10)]);
});

test('loadActive returns the newer of the store and the mirror', async () => {
  const store = memoryStore();
  const mirror = fakeStorage();
  const saves = createSaveStore(store, mirror);
  await saves.put(save('s-a', at(9)));
  await store.set('saves', 's-a', save('s-a', at(10)));
  assert.equal((await saves.loadActive()).updated, at(10), 'an older mirror copy is ignored');
  await store.set('saves', 's-b', save('s-b', at(11)));
  await store.set('saves', 's-c', save('s-c', at(12), 'finished'));
  assert.equal((await saves.loadActive()).id, 's-b');
  mirror.setItem('wot.active', JSON.stringify(save('s-d', at(13))));
  assert.equal((await saves.loadActive()).id, 's-d', 'a game only the mirror has is still found');
  mirror.setItem('wot.active', JSON.stringify(save('s-c', at(11))));
  assert.equal((await saves.loadActive()).id, 's-b', 'the store finished s-c after the mirror copy was made');
});

test('works without a mirror and with a blocked one', async () => {
  const plain = createSaveStore(memoryStore(), null);
  assert.equal(await plain.put(save('s-a', at(9))), true);
  assert.equal((await plain.loadActive()).id, 's-a');
  assert.equal(await plain.remove('s-a'), true);
  assert.deepEqual(await plain.list(), []);
  const blocked = fakeStorage();
  blocked.blocked = true;
  const saves = createSaveStore(memoryStore(), blocked);
  assert.equal(await saves.put(save('s-a', at(9))), true);
  assert.equal((await saves.load('s-a')).id, 's-a');
  assert.equal((await saves.loadActive()).id, 's-a');
  assert.equal(await saves.remove('s-a'), true);
});

test('bad saves are refused and a save that cannot be summarised is skipped', async () => {
  const saves = createSaveStore(memoryStore(), fakeStorage());
  assert.equal(await saves.put(null), false);
  assert.equal(await saves.put({ name: 'no id' }), false);
  assert.equal(await saves.put({ id: '' }), false);
  await saves.put(save('s-a', at(9)));
  await saves.put(save('s-b', at(10)));
  const list = await saves.list((s) => {
    if (s.id === 's-b') throw new Error('made by a newer version');
    return s.id;
  });
  assert.deepEqual(list, ['s-a']);
});
