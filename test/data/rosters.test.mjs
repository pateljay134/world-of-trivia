import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRosters } from '../../src/data/rosters.js';
import { memoryStore } from '../../src/data/store.js';

const at = (hour) => `2026-12-05T${String(hour).padStart(2, '0')}:00:00.000Z`;

function roster(id, updated) {
  const teams = [{ name: 'Tigers', color: '#ff8800', players: ['Asha', 'Ravi'] }];
  return { id, name: `Family ${id}`, updated, teams };
}

test('rosters are listed newest first', async () => {
  const rosters = createRosters(memoryStore());
  assert.equal(await rosters.save(roster('r-1', at(9))), true);
  assert.equal(await rosters.save(roster('r-2', at(12))), true);
  assert.equal(await rosters.save(roster('r-3', at(10))), true);
  assert.deepEqual((await rosters.list()).map((r) => r.id), ['r-2', 'r-3', 'r-1']);
  assert.equal(await rosters.save(roster('r-1', at(13))), true);
  const list = await rosters.list();
  assert.deepEqual(list.map((r) => r.id), ['r-1', 'r-2', 'r-3']);
  assert.deepEqual(list[0], roster('r-1', at(13)));
});

test('epoch stamps sort too, and a roster without a stamp goes last', async () => {
  const rosters = createRosters(memoryStore());
  await rosters.save({ ...roster('r-a', 0), updated: undefined });
  await rosters.save(roster('r-b', 1764900000000));
  await rosters.save(roster('r-c', 1764990000000));
  assert.deepEqual((await rosters.list()).map((r) => r.id), ['r-c', 'r-b', 'r-a']);
});

test('remove deletes a roster and bad rosters are not saved', async () => {
  const store = memoryStore();
  const rosters = createRosters(store);
  await rosters.save(roster('r-1', at(9)));
  await rosters.save(roster('r-2', at(10)));
  assert.equal(await rosters.remove('r-1'), true);
  assert.deepEqual((await rosters.list()).map((r) => r.id), ['r-2']);
  assert.equal(await rosters.save(null), false);
  assert.equal(await rosters.save({ name: 'No id', teams: [] }), false);
  assert.equal(await rosters.save({ id: 'r-3', name: 'No teams' }), false);
  assert.deepEqual(await store.keys('rosters'), ['r-2']);
});
