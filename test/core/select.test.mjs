import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBoards, pickSwap, availability, dayNumber } from '../../src/core/select.js';
import { newGame, derive } from '../../src/core/engine.js';
import { normalizeConfig, rowTier } from '../../src/core/rules.js';
import { norm, containsAnswer } from '../../src/core/text.js';
import { T0, TODAY, daysAgo, fakeQuestion, fakePack, fakePacks, findQuestion, play } from './fixtures.mjs';

// Two rounds of 5 rows (tiers 1-5): alpha, beta, gamma, then beta, gamma, delta; 3 doubles and an automatic final.
const TWO_ROUNDS = {
  seed: 42,
  rounds: [
    { cats: ['alpha', 'beta', 'gamma'], rows: 5, range: [1, 5], mult: 1, doubles: 1 },
    { cats: ['beta', 'gamma', 'delta'], rows: 5, range: [1, 5], mult: 2, doubles: 2 },
  ],
  final: { on: true, cat: 'auto' },
};
// One round of alpha, beta and gamma with tiers 1, 2 and 3, no doubles and no final. alpha tier 1 is cell [0][0].
const ONE_ROUND = {
  seed: 1,
  rounds: [{ cats: ['alpha', 'beta', 'gamma'], rows: 3, range: [1, 3], mult: 1, doubles: 0 }],
  final: { on: false },
};
const ALL = ['alpha', 'beta', 'gamma', 'delta'];

const build = (config, packs, history = {}) => buildBoards({ config, packs, history, today: TODAY });
const withSeed = (config, seed) => Object.assign({}, config, { seed });
const chosen = (result) => Object.keys(result.questions);
const onBoard = (result) => new Set([].concat(...result.boards.map((b) => [].concat(...b.cells))));

// A two-team game from a buildBoards result.
function gameFrom(config, built) {
  return newGame({
    id: 's-test-0001',
    name: 'Sample game',
    at: T0,
    config,
    teams: [{ name: 'Sample A' }, { name: 'Sample B' }],
    boards: built.boards,
    finalQ: built.finalQ,
    questions: built.questions,
  });
}

test('the same seed and data give the same boards, with every cell from its topic and tier', () => {
  const a = build(TWO_ROUNDS, fakePacks(ALL));
  assert.deepEqual(build(TWO_ROUNDS, fakePacks(ALL)), a);
  assert.notDeepEqual(build(withSeed(TWO_ROUNDS, 43), fakePacks(ALL)).boards, a.boards);
  assert.deepEqual(a.warnings, []);
  const cfg = normalizeConfig(TWO_ROUNDS);
  a.boards.forEach((board, r) => {
    assert.deepEqual(board.cats, cfg.rounds[r].cats);
    assert.deepEqual(board.fallback, []);
    board.cells.forEach((col, c) => {
      col.forEach((qid, row) => {
        const q = a.questions[qid];
        assert.ok(q, `cell ${r}:${c}:${row} is filled`);
        assert.equal(q.cat, board.cats[c]);
        assert.equal(q.tier, rowTier(cfg.rounds[r], row));
      });
    });
  });
  assert.equal(chosen(a).length, 31);
  assert.deepEqual(Object.keys(a.questions[a.finalQ]).sort(), ['a', 'alt', 'cat', 'format', 'hint', 'note', 'q', 'tier']);
});

test('no subject or answer repeats anywhere in the game', () => {
  // alpha and beta share subjects in pairs (spelled differently); gamma answers repeat as delta alternatives.
  const packs = {
    alpha: fakePack('alpha', 4, (tier, n) => ({ subjects: [`Shared subject ${tier}-${n}`] })),
    beta: fakePack('beta', 4, (tier, n) => ({ subjects: [`shared SUBJECT ${tier} ${n}`] })),
    gamma: fakePack('gamma', 4, (tier, n) => ({ a: `Shared answer ${tier} ${n}` })),
    delta: fakePack('delta', 4, (tier, n) => ({ alt: [`Shared answer ${tier} ${n}`] })),
  };
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const result = build(withSeed(TWO_ROUNDS, seed), packs);
    assert.deepEqual(result.warnings, [], `seed ${seed}`);
    const subjects = [];
    const answers = [];
    chosen(result).forEach((id) => {
      const q = findQuestion(packs, id);
      q.subjects.forEach((s) => subjects.push(norm(s)));
      [q.a].concat(q.alt).forEach((a) => answers.push(norm(a)));
    });
    assert.equal(new Set(subjects).size, subjects.length, `a subject repeats with seed ${seed}`);
    assert.equal(new Set(answers).size, answers.length, `an answer repeats with seed ${seed}`);
  }
});

test('no chosen answer appears in the text, hint or note of another chosen question', () => {
  const packs = fakePacks(ALL);
  // alpha tiers 1 and 2 have one question each, so those cells are filled first.
  packs.alpha = packs.alpha
    .filter((q) => q.tier > 2)
    .concat([
      fakeQuestion('alpha', 1, 9, { a: 'Saffron Kite' }),
      fakeQuestion('alpha', 2, 9, { q: 'Sample question 9 about the violet harbor' }),
    ]);
  const change = {
    'beta-1-1': { q: 'Sample question 1 about the saffron kite' },
    'beta-2-1': { a: 'Violet Harbor' },
    'gamma-3-1': { hint: 'Sample hint: think of answer delta 3 1' },
    'delta-4-2': { note: 'Sample note on answer gamma 4 2' },
  };
  ['beta', 'gamma', 'delta'].forEach((cat) => {
    packs[cat] = packs[cat].map((q) => Object.assign({}, q, change[q.id] || {}));
  });
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const result = build(withSeed(TWO_ROUNDS, seed), packs);
    const ids = chosen(result);
    assert.ok(ids.includes('alpha-1-9') && ids.includes('alpha-2-9'), `seed ${seed}`);
    assert.ok(!ids.includes('beta-1-1'), 'beta-1-1 would give away the answer to alpha-1-9');
    assert.ok(!ids.includes('beta-2-1'), 'alpha-2-9 would give away the answer to beta-2-1');
    assert.ok(!(ids.includes('gamma-3-1') && ids.includes('delta-3-1')));
    assert.ok(!(ids.includes('delta-4-2') && ids.includes('gamma-4-2')));
    ids.forEach((x) => {
      const answers = [result.questions[x].a].concat(result.questions[x].alt);
      ids.forEach((y) => {
        if (x === y) return;
        const qy = result.questions[y];
        for (const field of [qy.q, qy.hint, qy.note]) assert.ok(!containsAnswer(field, answers), `${x} leaks into ${y}`);
      });
    });
  }
});

test('questions past their recheckBy date are never chosen', () => {
  const packs = fakePacks(['alpha', 'beta', 'gamma']);
  // The expired two would win if they could: they are the only new ones.
  packs.alpha = packs.alpha
    .filter((q) => q.tier !== 1)
    .concat([
      fakeQuestion('alpha', 1, 1, { added: daysAgo(5), recheckBy: daysAgo(1) }),
      fakeQuestion('alpha', 1, 2, { added: daysAgo(5), recheckBy: daysAgo(30) }),
      fakeQuestion('alpha', 1, 3, { recheckBy: daysAgo(0) }),
      fakeQuestion('alpha', 1, 4, { recheckBy: '2027-01-01' }),
    ]);
  const seen = new Set();
  for (let seed = 1; seed <= 20; seed++) {
    seen.add(build(withSeed(ONE_ROUND, seed), packs).boards[0].cells[0][0]);
  }
  assert.deepEqual(Array.from(seen).sort(), ['alpha-1-3', 'alpha-1-4']);
  const av = availability({ catIds: ['alpha'], packs, history: {}, today: TODAY });
  assert.deepEqual(av.alpha.tiers[1], { total: 2, fresh: 2 });
});

test('freshness classes are taken in order: new and unseen, unseen, seen long ago, then seen longest ago', () => {
  const packs = fakePacks(['alpha', 'beta', 'gamma']);
  packs.alpha = packs.alpha
    .filter((q) => q.tier !== 1)
    .concat([
      fakeQuestion('alpha', 1, 1, { added: '2024-01-01' }),
      fakeQuestion('alpha', 1, 2, { added: '2024-01-01' }),
      fakeQuestion('alpha', 1, 3, { added: '2024-01-01' }),
      fakeQuestion('alpha', 1, 4, { added: '2024-01-01' }),
      fakeQuestion('alpha', 1, 5, { added: daysAgo(10) }),
    ]);
  const top = (history) => build(ONE_ROUND, packs, history).boards[0].cells[0][0];
  // 1 and 2 were shown recently (class 4), 3 long ago (class 3), 4 never (class 2), 5 never and added 10 days ago.
  const h1 = { 'alpha-1-1': [1, TODAY - 5], 'alpha-1-2': [3, TODAY - 50], 'alpha-1-3': [2, TODAY - 200] };
  assert.equal(top(h1), 'alpha-1-5');
  const h2 = Object.assign({}, h1, { 'alpha-1-5': [1, TODAY - 1] });
  assert.equal(top(h2), 'alpha-1-4');
  const h3 = Object.assign({}, h2, { 'alpha-1-4': [1, TODAY - 2] });
  assert.equal(top(h3), 'alpha-1-3');
  const h4 = Object.assign({}, h3, { 'alpha-1-3': [2, TODAY - 3] });
  assert.equal(top(h4), 'alpha-1-2');
});

test('within a class, the newest batch of a topic is twice as likely to be picked', () => {
  const packs = fakePacks(['alpha', 'beta', 'gamma']);
  const latest = fakeQuestion('alpha', 1, 1, { added: '2025-03-01' }); // the newest batch in the alpha pack
  packs.alpha = packs.alpha.filter((q) => q.tier !== 1).concat([latest, fakeQuestion('alpha', 1, 2)]);
  const runs = 300;
  let newer = 0;
  for (let seed = 1; seed <= runs; seed++) {
    if (build(withSeed(ONE_ROUND, seed), packs).boards[0].cells[0][0] === 'alpha-1-1') newer += 1;
  }
  assert.ok(newer / runs > 0.58 && newer / runs < 0.75, `the newer batch won ${newer} of ${runs}`);
});

test('a cell with no candidate borrows from the next tier and is listed in fallback', () => {
  const packs = fakePacks(ALL);
  packs.alpha = packs.alpha.filter((q) => q.tier !== 2 && q.tier !== 5);
  const result = build(TWO_ROUNDS, packs);
  const board = result.boards[0]; // alpha is column 0, rows 0-4 ask tiers 1-5
  assert.deepEqual(board.fallback, [[0, 1], [0, 4]]);
  assert.equal(result.questions[board.cells[0][1]].tier, 3, 'tier 2 borrows the next tier up');
  assert.equal(result.questions[board.cells[0][4]].tier, 4, 'tier 5 has nothing above, so it borrows tier 4');
  const borrowed = result.warnings.filter((w) => w.code === 'borrowed').sort((a, b) => a.row - b.row);
  assert.deepEqual(borrowed, [
    { code: 'borrowed', r: 0, c: 0, row: 1, cat: 'alpha', tier: 2, from: 3 },
    { code: 'borrowed', r: 0, c: 0, row: 4, cat: 'alpha', tier: 5, from: 4 },
  ]);
});

test('a topic without a pack leaves its cells empty and unplayable', () => {
  const result = build(ONE_ROUND, fakePacks(['alpha', 'beta']));
  assert.deepEqual(result.boards[0].cells[2], [null, null, null]);
  assert.deepEqual(result.warnings.filter((w) => w.code === 'no-pack'), [{ code: 'no-pack', cat: 'gamma' }]);
  assert.equal(result.warnings.filter((w) => w.code === 'empty').length, 3);
  assert.equal(derive(gameFrom(ONE_ROUND, result)).tilesLeft, 6);
});

test('doubles land in row 2 or lower, at most one per column', () => {
  const cfg = normalizeConfig(TWO_ROUNDS);
  const places = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const result = build(withSeed(TWO_ROUNDS, seed), fakePacks(ALL));
    result.boards.forEach((board, r) => {
      assert.equal(board.doubles.length, cfg.rounds[r].doubles);
      const cols = board.doubles.map((d) => d[0]);
      assert.equal(new Set(cols).size, cols.length, 'at most one double per column');
      board.doubles.forEach(([c, row]) => {
        assert.ok(row >= 1 && row < cfg.rounds[r].rows, `double in row ${row}`);
        assert.ok(board.cells[c][row]);
        places.add(`${r}:${c}:${row}`);
      });
    });
  }
  assert.ok(places.size > 10, 'the seed moves the doubles around');
});

test('the final comes from the chosen topic, or with auto from the one with most unseen tier 4-5 questions', () => {
  const packs = fakePacks(ALL);
  const fixed = build(Object.assign({}, TWO_ROUNDS, { final: { on: true, cat: 'beta' } }), packs);
  assert.equal(fixed.questions[fixed.finalQ].cat, 'beta');
  assert.ok(fixed.questions[fixed.finalQ].tier >= 4);
  assert.ok(!onBoard(fixed).has(fixed.finalQ));

  // With 6 more tier 5 questions, delta has 12 unseen tier 4-5 questions off the boards; alpha has 6, beta and
  // gamma 4 each.
  const moreDelta = [1, 2, 3, 4, 5, 6].map((n) => fakeQuestion('delta', 5, 10 + n));
  const rich = Object.assign({}, packs, { delta: packs.delta.concat(moreDelta) });
  const auto = build(TWO_ROUNDS, rich);
  assert.equal(auto.questions[auto.finalQ].cat, 'delta');
  assert.ok(!onBoard(auto).has(auto.finalQ));

  // Once this device has seen every delta tier 4-5 question, alpha has the most unseen.
  const history = {};
  rich.delta.filter((q) => q.tier >= 4).forEach((q) => {
    history[q.id] = [1, TODAY - 3];
  });
  const seenDelta = build(TWO_ROUNDS, rich, history);
  assert.equal(seenDelta.questions[seenDelta.finalQ].cat, 'alpha');

  const off = build(Object.assign({}, TWO_ROUNDS, { final: { on: false } }), packs);
  assert.equal(off.finalQ, null);
  assert.ok(!off.warnings.some((w) => w.code === 'no-final'));
});

test('when the best topic for the final has nothing that fits, the next topic gives the final', () => {
  const packs = fakePacks(ALL);
  // Every delta question shares one subject, so once one is on a board no other delta question can be used, even
  // though delta has the most unseen tier 4-5 questions.
  const more = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => fakeQuestion('delta', 5, 10 + n));
  const clash = Object.assign({}, packs, { delta: packs.delta.concat(more).map((q) => Object.assign({}, q, { subjects: ['test:same'] })) });
  const auto = build(TWO_ROUNDS, clash);
  assert.ok(auto.finalQ, 'a final is still chosen');
  assert.notEqual(auto.questions[auto.finalQ].cat, 'delta');
  assert.ok(!auto.warnings.some((w) => w.code === 'no-final'));
  const fixed = build(Object.assign({}, TWO_ROUNDS, { final: { on: true, cat: 'delta' } }), clash);
  assert.ok(fixed.finalQ, 'a chosen topic with nothing left still gets a final from another topic');
  assert.ok(fixed.warnings.some((w) => w.code === 'final-moved' && w.from === 'delta'));
});

test('a tile is never left empty while a question could go in it: rules relax first, then sample cards fill in', () => {
  // gamma has only 3 questions, all about one subject, for 5 rows in each of two rounds.
  const packs = fakePacks(ALL);
  packs.gamma = [1, 2, 3].map((n) => fakeQuestion('gamma', n, 1, { subjects: ['test:one-subject'] }));
  const strict = build(TWO_ROUNDS, packs);
  const gammaCells = (b) => [].concat(...b.boards.map((board) => board.cells[board.cats.indexOf('gamma')]));
  assert.equal(gammaCells(strict).filter(Boolean).length, 3, 'all 3 used once the shared-subject rule relaxes');
  assert.ok(strict.warnings.some((w) => w.code === 'relaxed'));
  assert.ok(strict.warnings.some((w) => w.code === 'empty'), 'without a reserve the rest stay empty');
  const reserve = { gamma: [].concat(...[1, 2, 3, 4, 5].map((t) => [8, 9].map((n) => fakeQuestion('gamma-sample', t, n)))).map((q) => Object.assign(q, { id: 'sample:' + q.id })) };
  const filled = buildBoards({ config: TWO_ROUNDS, packs, reserve, history: {}, today: TODAY });
  assert.equal(gammaCells(filled).filter(Boolean).length, 10, 'sample cards fill the tiles real questions cannot');
  assert.ok(!filled.warnings.some((w) => w.code === 'empty'));
  assert.ok(filled.warnings.some((w) => w.code === 'sample'));
  // Never the same answer twice.
  const answers = Object.values(filled.questions).map((q) => q.a);
  assert.equal(new Set(answers).size, answers.length);
});

test('pickSwap never returns a question already shown or already in the game', () => {
  const packs = fakePacks(['alpha', 'beta', 'gamma'], 6);
  const config = Object.assign({}, ONE_ROUND, { rules: { swapsPerTile: 3 } });
  const built = build(config, packs);
  let { save, state } = play(gameFrom(config, built), { t: 'open', r: 0, c: 0, row: 0 });
  const inGame = new Set(Object.keys(built.questions));
  const picked = [];
  for (let i = 0; i < 3; i++) {
    const args = { save, state, packs, history: {}, today: TODAY };
    const id = pickSwap(args);
    assert.equal(pickSwap(args), id, 'the same state gives the same pick');
    assert.ok(id && id.startsWith('alpha-1-'), `swap ${i + 1} gave ${id}`);
    assert.ok(!state.shown.includes(id) && !inGame.has(id) && !picked.includes(id), id);
    picked.push(id);
    ({ save, state } = play(save, { t: 'swap', q: id, question: findQuestion(packs, id) }));
  }
  // Only questions already used are left at tier 1, so the swap borrows from tier 2; with none left at all, null.
  const used = new Set(state.shown.concat(Object.keys(save.questions)));
  const thin = Object.assign({}, packs, { alpha: packs.alpha.filter((q) => q.tier !== 1 || used.has(q.id)) });
  const borrowed = pickSwap({ save, state, packs: thin, history: {}, today: TODAY });
  assert.ok(borrowed && borrowed.startsWith('alpha-2-') && !used.has(borrowed), `borrowed ${borrowed}`);
  const none = Object.assign({}, packs, { alpha: packs.alpha.filter((q) => used.has(q.id)) });
  assert.equal(pickSwap({ save, state, packs: none, history: {}, today: TODAY }), null);
  const closed = Object.assign({}, state, { current: null });
  assert.equal(pickSwap({ save, state: closed, packs, history: {}, today: TODAY }), null);
});

test('availability counts usable and never-shown questions per tier', () => {
  const packs = { alpha: fakePack('alpha', 2).concat([fakeQuestion('alpha', 3, 9, { recheckBy: daysAgo(1) })]) };
  const history = { 'alpha-1-1': [2, TODAY - 3], 'alpha-5-2': [1, TODAY - 400] };
  const av = availability({ catIds: ['alpha', 'zeta'], packs, history, today: TODAY });
  assert.equal(av.alpha.total, 10);
  assert.equal(av.alpha.fresh, 8);
  assert.deepEqual(av.alpha.tiers[1], { total: 2, fresh: 1 });
  assert.deepEqual(av.alpha.tiers[3], { total: 2, fresh: 2 });
  assert.deepEqual(av.alpha.tiers[5], { total: 2, fresh: 1 });
  const zero = { total: 0, fresh: 0 };
  assert.deepEqual(av.zeta, { total: 0, fresh: 0, tiers: { 1: zero, 2: zero, 3: zero, 4: zero, 5: zero } });
});

test('dayNumber counts whole UTC days since 1970', () => {
  assert.equal(dayNumber(Date.UTC(2026, 0, 1)), 20454);
  assert.equal(dayNumber(Date.UTC(2026, 0, 1, 23, 59, 59, 999)), 20454);
  assert.equal(dayNumber(Date.UTC(2026, 0, 2)), 20455);
  assert.equal(dayNumber(T0), TODAY);
});

// Pooled columns (Jay's request #26): one board column whose questions come from several topics.
const POOLED = {
  seed: 7,
  rounds: [{ cats: ['pool', 'delta', 'epsilon'], rows: 3, range: [1, 3], mult: 1, doubles: 0 }],
  final: { on: true, cat: 'pool' },
  columns: { pool: { name: 'Sample section', art: 'reel', color: '#7f1d1d', ink: '#ffffff', section: 'sample', topics: ['alpha', 'beta', 'gamma'] } },
};
const POOL_TOPICS = ['alpha', 'beta', 'gamma'];

test('a pooled column draws from all of its topics, and each question keeps its own topic', () => {
  const result = build(POOLED, fakePacks(['alpha', 'beta', 'gamma', 'delta', 'epsilon']));
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.boards[0].cats, ['pool', 'delta', 'epsilon']);
  const topics = result.boards[0].cells[0].map((id) => result.questions[id].cat);
  assert.ok(topics.every((cat) => POOL_TOPICS.includes(cat)), topics.join(', '));
  assert.equal(new Set(topics).size, 3, 'three tiles come from three different topics');
  assert.ok(POOL_TOPICS.includes(result.questions[result.finalQ].cat), 'the final comes from the pooled column');
});

test('a pooled column reports a missing topic by name and fills from the others', () => {
  const packs = fakePacks(['alpha', 'beta', 'delta', 'epsilon']);
  const result = build(POOLED, packs);
  assert.deepEqual(result.warnings.filter((w) => w.code === 'no-pack'), [{ code: 'no-pack', cat: 'gamma' }]);
  assert.ok(result.boards[0].cells[0].every((id) => id && ['alpha', 'beta'].includes(result.questions[id].cat)));
});

test('a swap in a pooled column stays within its topics, a topic not yet on it first', () => {
  const packs = fakePacks(['alpha', 'beta', 'gamma', 'delta', 'epsilon']);
  const built = build(POOLED, packs);
  const save = gameFrom(normalizeConfig(POOLED), built);
  const current = { r: 0, c: 0, row: 1, qid: built.boards[0].cells[0][1] };
  const id = pickSwap({ save, state: { current, shown: [current.qid] }, packs, history: {}, today: TODAY });
  assert.ok(id && id !== current.qid);
  const q = findQuestion(packs, id);
  assert.ok(POOL_TOPICS.includes(q.id.split('-')[0]), q.id);
});

test('normalizeConfig keeps well-formed pooled columns and drops the rest', () => {
  const cfg = normalizeConfig({
    columns: {
      ok: { name: ' Films ', art: 'reel', color: '#7f1d1d', ink: '#ffffff', section: 'films', topics: ['a', 'b', 'a', 7] },
      empty: { name: 'None', topics: [] },
      'Bad Id': { name: 'x', topics: ['a'] },
      'bad-colour': { name: 'x', color: 'red;}', topics: ['a'] },
    },
  });
  assert.deepEqual(Object.keys(cfg.columns), ['ok', 'bad-colour']);
  assert.deepEqual(cfg.columns.ok, { name: 'Films', art: 'reel', color: '#7f1d1d', ink: '#ffffff', section: 'films', topics: ['a', 'b'] });
  assert.equal(cfg.columns['bad-colour'].color, '', 'a colour that is not a colour is dropped');
});
