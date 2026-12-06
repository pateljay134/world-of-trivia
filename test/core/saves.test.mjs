import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSaveId, summarize, validateSave, toFile, fromFile } from '../../src/core/saves.js';
import { migrate, CURRENT_SCHEMA } from '../../src/core/migrate.js';
import { derive } from '../../src/core/engine.js';
import { mulberry32 } from '../../src/core/rng.js';
import { T0, makeGame, play, spare } from './fixtures.mjs';

function playedGame() {
  return play(
    makeGame({ players: true }),
    { t: 'team.rename', team: 't1', name: 'Sample renamed' },
    { t: 'open', r: 0, c: 0, row: 0 },
    { t: 'swap', q: 'spare-1', question: spare(1) },
    { t: 'reveal' },
    { t: 'mark', team: 't1', ok: true },
    { t: 'credit', team: 't1', player: 'p1' },
    { t: 'pause' },
    { t: 'resume' }
  ).save;
}

test('newSaveId is s-<base 36 time>-<4 characters> and repeats for the same random stream', () => {
  const id = newSaveId(T0, mulberry32(1));
  assert.match(id, /^s-[0-9a-z]+-[0-9a-z]{4}$/);
  assert.ok(id.startsWith(`s-${T0.toString(36)}-`));
  assert.equal(newSaveId(T0, mulberry32(1)), id);
  assert.notEqual(newSaveId(T0, mulberry32(2)), id);
});

test('a save comes back unchanged through toFile and fromFile', () => {
  const save = playedGame();
  const text = toFile(save);
  assert.ok(text.startsWith('{\n  "kind": "world-of-trivia-save",'));
  assert.ok(text.endsWith('}\n'));
  const back = fromFile(text);
  assert.deepEqual(back, save);
  assert.deepEqual(derive(back), derive(save));
  assert.deepEqual(validateSave(save), []);
  assert.deepEqual(fromFile('﻿' + text), save);
});

test('summarize gives the line for the saves list', () => {
  const save = playedGame();
  assert.deepEqual(summarize(save, derive(save)), {
    id: 's-abc-0000',
    name: 'Sample game',
    status: 'active',
    updated: new Date(T0 + 8000).toISOString(),
    round: 1,
    rounds: 2,
    tilesLeft: 8,
    teams: [
      { name: 'Sample renamed', color: '#d62828', score: 100 },
      { name: 'Green', color: '#2a9d8f', score: 0 },
      { name: 'Blue', color: '#264653', score: 0 },
    ],
  });
  assert.deepEqual(summarize(save), summarize(save, derive(save)));
});

test('fromFile explains in plain words why a file cannot be used', () => {
  const good = JSON.parse(toFile(playedGame()));
  const variant = (change) => {
    const obj = JSON.parse(JSON.stringify(good));
    change(obj);
    return JSON.stringify(obj);
  };
  const cases = [
    ['{ not json', /not valid JSON/],
    ['[1, 2]', /not a World of Trivia saved game/],
    [JSON.stringify({ kind: 'something-else' }), /not a World of Trivia saved game/],
    [variant((o) => { o.schema = 4; }), /newer version of World of Trivia/],
    [variant((o) => { delete o.schema; }), /no format version/],
    [variant((o) => { o.id = 'save 1'; }), /its id is missing or has the wrong form/],
    [variant((o) => { o.teams = o.teams.slice(0, 1); }), /2 to 8 teams/],
    [variant((o) => { delete o.questions.q001; }), /uses question "q001", which is missing/],
    [variant((o) => { o.boards = []; }), /one board for each of its 2 rounds/],
    [
      variant((o) => { o.events.splice(1, 0, { t: 'mark', team: 't1', ok: true, at: T0 }); }),
      /move 2 \("mark"\) cannot be replayed/,
    ],
  ];
  for (const [text, pattern] of cases) {
    assert.throws(
      () => fromFile(text),
      (err) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, pattern);
        assert.match(err.message, /^This /);
        assert.ok(!/undefined|TypeError|\[object/.test(err.message), err.message);
        return true;
      }
    );
  }
});

test('validateSave lists the problems it finds', () => {
  assert.deepEqual(validateSave(makeGame()), []);
  assert.deepEqual(validateSave(null), ['it does not hold a saved game']);
  const problems = validateSave(Object.assign({}, makeGame(), { status: 'paused', finalQ: 'nope', events: 'none' }));
  assert.ok(problems.includes('its status is neither active nor finished'));
  assert.ok(problems.includes('its final question is missing'));
  assert.ok(problems.includes('its list of moves is missing'));
});

test('migrate returns current saves as they are, upgrades older ones and refuses newer ones', () => {
  assert.equal(CURRENT_SCHEMA, 3);
  const save = makeGame();
  assert.equal(migrate(save), save);
  // Format 1 games keep every team's steal try; nothing else changes.
  const rules = Object.assign({}, save.config.rules);
  delete rules.stealOnce;
  const old = Object.assign({}, save, { schema: 1, config: Object.assign({}, save.config, { rules }) });
  const up = migrate(old);
  assert.equal(up.schema, 3);
  assert.equal(up.config.rules.stealOnce, false);
  assert.deepEqual(up.config.columns, {});
  assert.deepEqual(Object.assign({}, up.config.rules, { stealOnce: true }), save.config.rules);
  assert.deepEqual(up.events, save.events);
  assert.equal(old.schema, 1, 'the old object is not changed');
  // Format 2 games get an empty set of pooled columns.
  const config2 = Object.assign({}, save.config);
  delete config2.columns;
  const up2 = migrate(Object.assign({}, save, { schema: 2, config: config2 }));
  assert.equal(up2.schema, 3);
  assert.deepEqual(up2.config, save.config);
  assert.throws(() => migrate(Object.assign({}, save, { schema: 4 })), /newer version/);
  assert.throws(() => migrate(null), /not a game/);
  assert.throws(() => migrate({ schema: '1' }), /no format version/);
});
