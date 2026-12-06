import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGame, derive, apply, undo, allowed, standings, currentQuestion } from '../../src/core/engine.js';
import { T0, makeGame, play, spare, deepFreeze } from './fixtures.mjs';

const open = (c, row, r = 0) => ({ t: 'open', r, c, row });
const REVEAL = { t: 'reveal' };
const NOBODY = { t: 'nobody' };
const NEXT = { t: 'round.next' };
const mark = (team, ok) => ({ t: 'mark', team, ok });
const sorted = (set) => Array.from(set).sort();
const LATER = T0 + 600000;

test('a new game starts on the first board with the first team picking', () => {
  const save = makeGame();
  assert.equal(save.kind, 'world-of-trivia-save');
  assert.equal(save.schema, 3);
  assert.equal(save.status, 'active');
  assert.equal(save.created, new Date(T0).toISOString());
  assert.equal(save.updated, save.created);
  assert.deepEqual(save.events, []);
  assert.deepEqual(save.teams.map((t) => t.id), ['t1', 't2', 't3']);
  const state = derive(save);
  assert.equal(state.phase, 'board');
  assert.equal(state.round, 0);
  assert.equal(state.turn, 't1');
  assert.equal(state.tilesLeft, 9);
  assert.equal(state.paused, false);
  assert.equal(state.current, null);
  assert.equal(state.final, null);
  assert.deepEqual(state.shown, []);
  assert.deepEqual(state.scores, { t1: 0, t2: 0, t3: 0 });
  assert.equal(Object.keys(state.tiles).length, 18);
  assert.deepEqual(state.tiles['0:1:2'], { done: false, qid: 'q012', winner: null });
  assert.deepEqual(sorted(allowed(save, state)), ['adjust', 'end', 'open', 'pause', 'round.next', 'team.rename']);
});

test('newGame numbers teams and players and keeps the ids it was given', () => {
  const save = newGame({
    id: 's-x-0000',
    name: ' Sample ',
    at: T0,
    config: {},
    teams: [
      { name: 'Sample A', players: ['Sample one', { name: 'Sample two' }] },
      { id: 'team-b', name: 'Sample B', players: [{ id: 'p1', name: 'Sample three' }] },
    ],
  });
  assert.equal(save.name, 'Sample');
  assert.deepEqual(save.teams, [
    { id: 't1', name: 'Sample A', color: '', players: [{ id: 'p2', name: 'Sample one' }, { id: 'p3', name: 'Sample two' }] },
    { id: 'team-b', name: 'Sample B', color: '', players: [{ id: 'p1', name: 'Sample three' }] },
  ]);
  assert.equal(save.finalQ, null);
  assert.throws(() => newGame({ id: 's-x-0000' }), /epoch milliseconds/);
});

test('the picking team gains the tile value when right and loses it when wrong only with negative on', () => {
  for (const [negative, wrong] of [[false, 0], [true, -300]]) {
    const save = makeGame({ rules: { negative } });
    assert.equal(play(save, open(0, 2), REVEAL, mark('t1', true)).state.scores.t1, 300);
    assert.equal(play(save, open(0, 2), REVEAL, mark('t1', false)).state.scores.t1, wrong, `negative ${negative}`);
  }
});

test('by default there are no steals: a wrong answer ends the tile and no other team can answer', () => {
  const save = makeGame({ rules: { steal: 0 } });
  const missed = play(save, open(0, 0), REVEAL, mark('t1', false));
  assert.deepEqual(missed.state.tiles['0:0:0'], { done: true, qid: 'q000', winner: null });
  assert.equal(missed.state.phase, 'board');
  assert.equal(missed.state.turn, 't2');
  const at = T0 + (missed.save.events.length + 1) * 1000;
  assert.ok(apply(missed.save, { at, t: 'mark', team: 't2', ok: true }).error);
});

test('steals pay round50(value x steal) and cost it only with stealPenalty on', () => {
  const cases = [
    { steal: 0.5, stealPenalty: false, right: 150, wrong: 0 },
    { steal: 0.5, stealPenalty: true, right: 150, wrong: -150 },
    { steal: 1, stealPenalty: false, right: 300, wrong: 0 },
    { steal: 1, stealPenalty: true, right: 300, wrong: -300 },
  ];
  for (const { steal, stealPenalty, right, wrong } of cases) {
    const save = makeGame({ rules: { steal, stealPenalty } });
    const won = play(save, open(0, 2), REVEAL, mark('t1', false), mark('t2', true)).state;
    assert.deepEqual(won.scores, { t1: 0, t2: right, t3: 0 }, `steal ${steal}, right`);
    const lost = play(save, open(0, 2), REVEAL, mark('t1', false), mark('t2', false)).state;
    assert.deepEqual(lost.scores, { t1: 0, t2: wrong, t3: 0 }, `steal ${steal}, penalty ${stealPenalty}, wrong`);
  }
});

test('with steal 0 only the picking team is marked, and its miss ends the tile', () => {
  const save = makeGame({ rules: { steal: 0, stealPenalty: true } });
  const { save: s, state } = play(save, open(0, 2), REVEAL, mark('t1', false));
  assert.equal(state.phase, 'board');
  assert.deepEqual(state.tiles['0:0:2'], { done: true, qid: 'q002', winner: null });
  assert.deepEqual(state.scores, { t1: 0, t2: 0, t3: 0 });
  assert.ok(!allowed(s, state).has('mark'));
  assert.ok(apply(s, Object.assign({ at: LATER }, mark('t2', true))).error);
  assert.equal(play(save, open(0, 2), REVEAL, mark('t1', true)).state.scores.t1, 300);
});

test('a hint multiplies the tile value by hintFactor, steals included, rounded to 50', () => {
  const save = makeGame();
  const hinted = play(save, open(0, 2), { t: 'hint' });
  assert.equal(hinted.state.current.hinted, true);
  assert.equal(hinted.state.current.value, 150);
  assert.equal(play(hinted.save, REVEAL, mark('t1', true)).state.scores.t1, 150);
  // A steal of the hinted 300 tile: 150 x 0.5 = 75, which rounds to 100.
  assert.equal(play(hinted.save, REVEAL, mark('t1', false), mark('t2', true)).state.scores.t2, 100);
  // 100 x 0.3 = 30, raised to the least award of 50.
  assert.equal(play(makeGame({ rules: { hintFactor: 0.3 } }), open(0, 0), { t: 'hint' }).state.current.value, 50);
  assert.match(apply(hinted.save, { t: 'hint', at: LATER }).error, /not allowed/);
  assert.match(apply(play(save, open(0, 2), REVEAL).save, { t: 'hint', at: LATER }).error, /not allowed/);
});

test('a double tile is worth twice its row points before the hint and steal maths', () => {
  const save = makeGame(); // round 0 has its double at column 1, row 2
  const opened = play(save, open(1, 2));
  assert.equal(opened.state.current.double, true);
  assert.equal(opened.state.current.value, 600);
  assert.equal(play(opened.save, REVEAL, mark('t1', true)).state.scores.t1, 600);
  const hinted = play(opened.save, { t: 'hint' });
  assert.equal(hinted.state.current.value, 300);
  assert.equal(play(hinted.save, REVEAL, mark('t1', false), mark('t3', true)).state.scores.t3, 150);
  assert.equal(play(save, open(1, 1)).state.current.double, false);
});

test('a tile is done on the first right mark, on nobody, or when every team is wrong', () => {
  // Every team may try to steal here (stealOnce off, as in games saved before format 2).
  const save = makeGame({ rules: { stealOnce: false } });
  const right = play(save, open(0, 0), REVEAL, mark('t1', true)).state;
  assert.deepEqual(right.tiles['0:0:0'], { done: true, qid: 'q000', winner: 't1' });
  assert.equal(right.phase, 'board');
  assert.equal(right.current, null);
  assert.equal(right.tilesLeft, 8);

  const nobody = play(save, open(0, 0), REVEAL, mark('t1', false), NOBODY).state;
  assert.deepEqual(nobody.tiles['0:0:0'], { done: true, qid: 'q000', winner: null });
  assert.equal(nobody.tilesLeft, 8);

  const twoWrong = play(save, open(0, 0), REVEAL, mark('t1', false), mark('t2', false));
  assert.equal(twoWrong.state.phase, 'question');
  assert.equal(twoWrong.state.tiles['0:0:0'].done, false);
  const allWrong = play(twoWrong.save, mark('t3', false)).state;
  assert.deepEqual(allWrong.tiles['0:0:0'], { done: true, qid: 'q000', winner: null });
  assert.equal(allWrong.phase, 'board');

  assert.equal(play(save, open(0, 0), REVEAL, mark('t1', false), mark('t2', true)).state.tiles['0:0:0'].winner, 't2');
});

test('with steals on, only one team may steal: its try ends the tile, right or wrong', () => {
  const save = makeGame();
  const missed = play(save, open(0, 0), REVEAL, mark('t1', false), mark('t3', false));
  assert.deepEqual(missed.state.tiles['0:0:0'], { done: true, qid: 'q000', winner: null });
  assert.equal(missed.state.phase, 'board');
  assert.deepEqual(missed.state.scores, { t1: 0, t2: 0, t3: 0 });
  const stolen = play(save, open(0, 0), REVEAL, mark('t1', false), mark('t3', true));
  assert.equal(stolen.state.tiles['0:0:0'].winner, 't3');
  assert.deepEqual(stolen.state.scores, { t1: 0, t2: 0, t3: 50 });
  const late = apply(missed.save, { at: T0 + (missed.save.events.length + 1) * 1000, t: 'mark', team: 't2', ok: true });
  assert.ok(late.error, 'a second team cannot answer after the one steal try');
});

test('with rotate turns the next team in order picks, whoever won the tile', () => {
  let { save, state } = play(makeGame(), open(0, 0), REVEAL, mark('t1', false), mark('t3', true));
  assert.equal(state.turn, 't2');
  ({ save, state } = play(save, open(0, 1), REVEAL, NOBODY));
  assert.equal(state.turn, 't3');
  ({ save, state } = play(save, open(0, 2), REVEAL, mark('t3', true)));
  assert.equal(state.turn, 't1');
});

test('with winner turns the team that got it right picks next, and nobody keeps the turn', () => {
  const winnerTurns = makeGame({ rules: { turns: 'winner' } });
  let { save, state } = play(winnerTurns, open(0, 0), REVEAL, mark('t1', false), mark('t3', true));
  assert.equal(state.turn, 't3');
  ({ save, state } = play(save, open(0, 1), REVEAL, NOBODY));
  assert.equal(state.turn, 't3');
  ({ save, state } = play(save, open(0, 2), REVEAL, mark('t3', false), mark('t2', true)));
  assert.equal(state.turn, 't2');
});

test('round.next goes to the next round, then to the final', () => {
  const save = makeGame();
  const next = play(save, NEXT);
  assert.equal(next.state.round, 1);
  assert.equal(next.state.phase, 'board');
  assert.equal(next.state.tilesLeft, 9);
  assert.equal(play(next.save, open(0, 1, 1)).state.current.value, 400);
  assert.match(apply(next.save, Object.assign({ at: LATER }, open(0, 1, 0))).error, /round/);

  const final = play(next.save, NEXT);
  assert.equal(final.state.phase, 'final');
  assert.deepEqual(final.state.final, { stage: 'wagers', qid: 'qfinal', wagers: { t1: 0, t2: 0, t3: 0 }, marks: {} });
  assert.equal(final.state.tilesLeft, 0);
  assert.equal(final.save.status, 'active');
});

test('the last tile ends the round, and round.next with the final off goes to results', () => {
  const save = makeGame({ rounds: 1, final: { on: false, cat: 'auto' } });
  const events = [];
  for (let c = 0; c < 3; c++) {
    for (let row = 0; row < 3; row++) events.push(open(c, row), REVEAL, NOBODY);
  }
  const { save: s, state } = play(save, ...events);
  assert.equal(state.phase, 'roundEnd');
  assert.equal(state.tilesLeft, 0);
  assert.ok(allowed(s, state).has('round.next'));
  assert.ok(!allowed(s, state).has('open'));
  const done = play(s, NEXT);
  assert.equal(done.state.phase, 'results');
  assert.equal(done.state.final, null);
  assert.equal(done.save.status, 'finished');
  assert.equal(play(makeGame({ final: { on: false } }), NEXT, NEXT).state.phase, 'results');
});

test('with the older top floor, a wager runs from 1 to the larger of score and floor; right adds, wrong takes away', () => {
  // The last round has 3 rows at mult 2, so its top tile is worth 600.
  let { save, state } = play(
    makeGame({ rules: { finalFloor: 'top' } }),
    { t: 'adjust', team: 't1', delta: 1000, note: 'Sample bonus' },
    { t: 'adjust', team: 't3', delta: -200, note: 'Sample fine' },
    NEXT,
    NEXT,
    { t: 'final.wager', team: 't1', amount: 1000 },
    { t: 'final.wager', team: 't2', amount: 600 },
    { t: 'final.wager', team: 't3', amount: 600 }
  );
  assert.deepEqual(state.final.wagers, { t1: 1000, t2: 600, t3: 600 });
  const at = T0 + (save.events.length + 1) * 1000;
  assert.match(apply(save, { at, t: 'final.wager', team: 't1', amount: 5000 }).error, /from 1 to 1000/);
  assert.match(apply(save, { at, t: 'final.wager', team: 't1', amount: 0 }).error, /from 1 to 1000/);
  assert.match(apply(save, { at, t: 'final.wager', team: 't1', amount: -50 }).error, /from 1 to 1000/);
  ({ save, state } = play(
    save,
    { t: 'final.ask' },
    { t: 'final.reveal' },
    { t: 'final.mark', team: 't1', ok: true },
    { t: 'final.mark', team: 't2', ok: false }
  ));
  assert.deepEqual(state.final.marks, { t1: true, t2: false });
  assert.match(apply(save, { at: T0 + (save.events.length + 1) * 1000, t: 'final.apply' }).error, /right or wrong/, 'the final waits for every mark');
  assert.ok(!allowed(save, state).has('final.apply'));
  ({ save, state } = play(save, { t: 'final.mark', team: 't3', ok: false }, { t: 'final.apply' }));
  assert.deepEqual(state.scores, { t1: 2000, t2: -600, t3: -800 });
  assert.equal(state.phase, 'results');
  assert.equal(save.status, 'finished');
  assert.ok(state.shown.includes('qfinal'));
});

test('by default a team bets from 1 to its own score, and a team on 0 or less sits the final out', () => {
  let { save, state } = play(
    makeGame(),
    { t: 'adjust', team: 't1', delta: 1700 },
    { t: 'adjust', team: 't2', delta: 1700 },
    { t: 'adjust', team: 't3', delta: -200 },
    NEXT,
    NEXT,
    { t: 'final.wager', team: 't1', amount: 300 },
    { t: 'final.wager', team: 't2', amount: 300 }
  );
  assert.deepEqual(state.final.wagers, { t1: 300, t2: 300, t3: 0 });
  const at = T0 + (save.events.length + 1) * 1000;
  assert.match(apply(save, { at, t: 'final.wager', team: 't1', amount: 1701 }).error, /from 1 to 1700/);
  assert.match(apply(save, { at, t: 'final.wager', team: 't1', amount: 0 }).error, /from 1 to 1700/);
  assert.equal(apply(save, { at, t: 'final.wager', team: 't1', amount: 1 }).state.final.wagers.t1, 1);
  assert.equal(apply(save, { at, t: 'final.wager', team: 't1', amount: 1700 }).state.final.wagers.t1, 1700);
  assert.match(apply(save, { at, t: 'final.wager', team: 't3', amount: 100 }).error, /needs points/);
  ({ state } = play(
    save,
    { t: 'final.ask' },
    { t: 'final.reveal' },
    { t: 'final.mark', team: 't1', ok: true },
    { t: 'final.mark', team: 't2', ok: false },
    { t: 'final.apply' }
  ));
  assert.deepEqual(state.scores, { t1: 2000, t2: 1400, t3: -200 });
});

test('undo removes the last event of every kind, and replaying the log gives the same state', () => {
  const script = [
    { t: 'team.rename', team: 't2', name: 'Sample renamed' },
    open(0, 0),
    { t: 'hint' },
    { t: 'swap', q: 'spare-1', question: spare(1) },
    { t: 'close' },
    open(0, 0),
    REVEAL,
    mark('t1', false),
    mark('t2', true),
    { t: 'credit', team: 't2', player: 'p2' },
    { t: 'adjust', team: 't3', delta: 250, note: 'Sample bonus' },
    open(1, 0),
    REVEAL,
    NOBODY,
    NEXT,
    NEXT,
    { t: 'final.wager', team: 't3', amount: 100 },
    { t: 'final.ask' },
    { t: 'final.reveal' },
    { t: 'final.mark', team: 't3', ok: true },
    { t: 'final.mark', team: 't2', ok: false },
    { t: 'final.apply' },
  ];
  let save = makeGame({ players: true });
  const kinds = new Set();
  for (const ev of script) {
    const before = save;
    const res = apply(before, Object.assign({ at: T0 + (before.events.length + 1) * 1000 }, ev));
    assert.ok(!res.error, `${ev.t}: ${res.error}`);
    assert.deepEqual(derive(res.save), res.state, `replaying through ${ev.t}`);
    const back = undo(res.save);
    assert.deepEqual(back.save.events, before.events, `undo after ${ev.t}`);
    assert.deepEqual(back.state, derive(before), `state after undoing ${ev.t}`);
    assert.equal(back.save.status, before.status);
    kinds.add(ev.t);
    save = res.save;
  }
  assert.deepEqual(derive(save).scores, { t1: 0, t2: 50, t3: 350 });

  const mid = play(makeGame(), open(0, 0), REVEAL);
  const ended = play(mid.save, { t: 'end' });
  assert.equal(ended.state.phase, 'results');
  assert.equal(ended.save.status, 'finished');
  assert.ok(!allowed(ended.save, ended.state).has('end'));
  const back = undo(ended.save);
  assert.deepEqual(back.state, mid.state);
  assert.equal(back.save.status, 'active');
  kinds.add('end');
  assert.equal(kinds.size, 17);
});

test('undo steps over pause and resume, and says when there is nothing to undo', () => {
  const { save } = play(makeGame(), open(0, 0), REVEAL, { t: 'pause' });
  const back = undo(save);
  assert.deepEqual(back.save.events.map((e) => e.t), ['open', 'pause']);
  assert.equal(back.state.paused, true);
  assert.equal(back.state.current.revealed, false);
  assert.match(undo(makeGame()).error, /nothing to undo/);
  assert.match(undo(play(makeGame(), { t: 'pause' }, { t: 'resume' }).save).error, /nothing to undo/);
});

test('a paused game refuses every event but resume', () => {
  const { save, state } = play(makeGame(), open(0, 0), { t: 'pause' });
  assert.equal(state.paused, true);
  assert.deepEqual(sorted(allowed(save, state)), ['resume']);
  const blocked = [
    REVEAL,
    { t: 'adjust', team: 't1', delta: 100 },
    { t: 'team.rename', team: 't1', name: 'Sample' },
    { t: 'end' },
    { t: 'pause' },
  ];
  for (const ev of blocked) assert.match(apply(save, Object.assign({ at: LATER }, ev)).error, /paused/, ev.t);
  const resumed = play(save, { t: 'resume' }, REVEAL);
  assert.equal(resumed.state.paused, false);
  assert.equal(resumed.state.current.revealed, true);
});

test('apply never changes the save or event it is given, and stamps updated from the event', () => {
  const save = deepFreeze(makeGame());
  const res = apply(save, deepFreeze({ t: 'open', r: 0, c: 0, row: 0, at: T0 + 5000 }));
  assert.ok(!res.error, res.error);
  assert.equal(save.events.length, 0);
  assert.notEqual(res.save, save);
  assert.equal(res.save.updated, new Date(T0 + 5000).toISOString());
  assert.equal(res.save.created, save.created);
  const opened = deepFreeze(res.save);
  const swapped = apply(opened, deepFreeze({ t: 'swap', q: 'spare-1', question: spare(1), at: T0 + 6000 }));
  assert.ok(!swapped.error, swapped.error);
  assert.equal(opened.questions['spare-1'], undefined);
  assert.equal(swapped.save.questions['spare-1'].cat, 'alpha');
  assert.ok(!('question' in swapped.save.events[1]));
});

test('apply refuses events that are not allowed and says why', () => {
  const save = makeGame();
  const refuse = (s, ev, pattern) =>
    assert.match(apply(s, Object.assign({ at: LATER }, ev)).error, pattern, JSON.stringify(ev));
  refuse(save, REVEAL, /not allowed/);
  refuse(save, { t: 'final.ask' }, /not allowed/);
  refuse(save, { t: 'jump' }, /unknown event/);
  refuse(save, open(0, 0, 1), /round/);
  refuse(save, open(5, 0), /no such tile/);
  refuse(save, { t: 'open', r: 0, c: '0', row: 0 }, /no such tile/);
  refuse(save, { t: 'adjust', team: 't9', delta: 5 }, /no such team/);
  refuse(save, { t: 'adjust', team: 't1', delta: 'five' }, /number/);
  refuse(save, { t: 'team.rename', team: 't1', name: '  ' }, /name/);
  assert.match(apply(save, open(0, 0)).error, /time/);
  assert.match(apply(save, null).error, /object/);
  const revealed = play(save, open(0, 0), REVEAL).save;
  refuse(revealed, mark('t2', true), /picking team/);
  refuse(revealed, mark('t1', 'yes'), /true or false/);
  const marked = play(revealed, mark('t1', false)).save;
  refuse(marked, mark('t1', true), /already/);
  refuse(play(marked, mark('t2', true)).save, open(0, 0), /played/);
});

test('a swap replaces the question, resets the hint and uses up the swaps for the tile', () => {
  const save = makeGame({ rules: { swapsPerTile: 1 } });
  const hinted = play(save, open(0, 0), { t: 'hint' });
  const { save: s, state } = play(hinted.save, { t: 'swap', q: 'spare-1', question: spare(1) });
  assert.equal(state.current.qid, 'spare-1');
  assert.equal(state.current.hinted, false);
  assert.equal(state.current.value, 100);
  assert.equal(state.current.swaps, 1);
  assert.equal(state.tiles['0:0:0'].qid, 'spare-1');
  assert.deepEqual(state.shown, ['q000', 'spare-1']);
  assert.equal(s.questions['spare-1'].cat, 'alpha');
  assert.ok(!allowed(s, state).has('swap'));
  assert.match(apply(s, { t: 'swap', q: 'spare-2', question: spare(2), at: LATER }).error, /not allowed/);

  const opened = play(makeGame({ rules: { swapsPerTile: 2 } }), open(0, 0)).save;
  const swap = (q, question) => apply(opened, { t: 'swap', q, question, at: LATER });
  assert.match(swap('q011').error, /already on the board/);
  assert.match(swap('qfinal').error, /already on the board/);
  assert.match(swap('spare-9').error, /not in this game/);
  assert.match(swap('spare-9', spare(8)).error, /does not match/);
  const once = play(opened, { t: 'swap', q: 'spare-3', question: spare(3, { hint: '' }) });
  assert.ok(!allowed(once.save, once.state).has('hint'));
  assert.match(apply(once.save, { t: 'swap', q: 'q000', at: LATER }).error, /shown already/);
});

test('credit adds to the tally of a player on that team only', () => {
  const credit = { t: 'credit', team: 't1', player: 'p1' };
  const { save, state } = play(makeGame({ players: true }), credit, credit);
  assert.deepEqual(state.players, { p1: 2, p2: 0, p3: 0 });
  assert.match(apply(save, { t: 'credit', team: 't1', player: 'p2', at: LATER }).error, /not on that team/);
  const bare = makeGame();
  assert.ok(!allowed(bare, derive(bare)).has('credit'));
});

test('standings sort by score, ties share a rank, and renamed teams show their new names', () => {
  const { save, state } = play(
    makeGame(),
    { t: 'adjust', team: 't2', delta: 300 },
    { t: 'adjust', team: 't3', delta: 300 },
    { t: 'adjust', team: 't1', delta: 100 },
    { t: 'team.rename', team: 't3', name: 'Sample renamed' }
  );
  assert.deepEqual(standings(save, state), [
    { id: 't2', name: 'Green', color: '#2a9d8f', score: 300, rank: 1 },
    { id: 't3', name: 'Sample renamed', color: '#264653', score: 300, rank: 1 },
    { id: 't1', name: 'Red', color: '#d62828', score: 100, rank: 3 },
  ]);
  assert.equal(save.teams[2].name, 'Blue');
});

test('currentQuestion gives the open tile, then the final question, else null', () => {
  const save = makeGame();
  assert.equal(currentQuestion(save, derive(save)), null);
  const opened = play(save, open(2, 1));
  assert.deepEqual(currentQuestion(opened.save, opened.state), Object.assign({ id: 'q021' }, save.questions.q021));
  const final = play(save, NEXT, NEXT);
  assert.equal(currentQuestion(final.save, final.state).id, 'qfinal');
});

test('a game saved before the final needed every mark still replays to its end', () => {
  // Stored logs skip the mark check that apply() makes for new events, so an old finish stays finished.
  let { save } = play(
    makeGame(),
    { t: 'adjust', team: 't1', delta: 500 },
    { t: 'adjust', team: 't2', delta: 300 },
    NEXT,
    NEXT,
    { t: 'final.wager', team: 't1', amount: 200 },
    { t: 'final.wager', team: 't2', amount: 100 },
    { t: 'final.ask' },
    { t: 'final.reveal' },
    { t: 'final.mark', team: 't1', ok: true }
  );
  assert.match(apply(save, { at: T0 + (save.events.length + 1) * 1000, t: 'final.apply' }).error, /right or wrong/);
  const old = Object.assign({}, save, { events: save.events.concat([{ at: T0 + (save.events.length + 1) * 1000, t: 'final.apply' }]) });
  const st = derive(old);
  assert.equal(st.phase, 'results');
  assert.deepEqual([st.scores.t1, st.scores.t2], [700, 300]);
});
