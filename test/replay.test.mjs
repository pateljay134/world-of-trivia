import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replay, batchOf, scriptBody, canonical } from '../tools/replay.mjs';

// A small stand-in for a grow-bank run script: one writer per task, then a blind solver and a fact checker per round,
// with the same rejection grow-bank makes when a batch's blind solver returns nothing. The content is made up.
const SCRIPT = [
  'export const meta = {',
  "  name: 'tiny-run',",
  '}',
  'const finished = [];',
  'const results = await pipeline(',
  "  ['t1', 't2'],",
  '  async (id) => {',
  "    const out = await agent('write', { label: `write ${id}` });",
  '    if (!out) throw new Error(`writer for ${id} returned nothing`);',
  '    finished.push(id);',
  '    return { id, items: out.items };',
  '  },',
  '  async (s) => {',
  "    const task = { id: s.id, cat: 'test', accepted: [], rejected: [], dropped: [], skipped: [], canaries: { planted: 0, caught: 0, quarantined: false } };",
  "    for (const round of ['a', 'b']) {",
  "      const blind = await agent('blind', { label: `blind ${s.id} ${round}` });",
  '      if (!blind) {',
  "        log(`${s.id} ${round}: the blind solver returned nothing twice; rejecting the batch`);",
  "        for (const key of s.items) task.rejected.push({ key: key + round, stage: round === 'a' ? 'check' : 'recheck', reasons: ['the blind solver returned nothing twice'] });",
  '        continue;',
  '      }',
  "      const fact = await agent('fact', { label: `fact ${s.id} ${round} 1` });",
  '      task.canaries.planted += 1;',
  '      if (fact && fact.caught) task.canaries.caught += 1;',
  "      if (round === 'a') for (const key of s.items) task.accepted.push({ key, stage: 'write' });",
  '    }',
  '    return task;',
  '  }',
  ');',
  "return { runId: 'tiny', tasks: results.filter(Boolean), finished };",
].join('\n');

const LABELS = (id) => [`write ${id}`, `blind ${id} a`, `fact ${id} a 1`, `blind ${id} b`, `fact ${id} b 1`];

function resultFor(label) {
  const [role, id] = label.split(' ');
  if (role === 'write') return { items: [`${id}-1`, `${id}-2`] };
  if (role === 'blind') return { answers: [] };
  return { caught: true };
}

// A journal like the workflow tool writes: every agent's "started" line, then "result" lines in the order they arrived.
// Labels listed in `never` started but never returned.
function journal(arrival, never = []) {
  const lines = [{ type: 'launched' }];
  const all = arrival.concat(never);
  all.forEach((label, i) => lines.push({ type: 'started', key: `k${i}`, agentId: `a${i}`, label, phase: 'test' }));
  arrival.forEach((label) => {
    const i = all.indexOf(label);
    lines.push({ type: 'result', key: `k${i}`, agentId: `a${i}`, result: resultFor(label), toolsUsed: 0 });
  });
  return lines.map((line) => JSON.stringify(line)).join('\n') + '\n';
}

test('a finished run replays exactly, in the order the journal received its results', async () => {
  const arrival = LABELS('t2').concat(LABELS('t1'));
  const { output } = await replay({ scriptText: SCRIPT, journalText: journal(arrival) });
  assert.deepEqual(output.finished, ['t2', 't1']);
  assert.deepEqual(output.tasks.map((t) => t.id), ['t1', 't2']);
  for (const t of output.tasks) {
    assert.equal(t.accepted.length, 2);
    assert.deepEqual(t.canaries, { planted: 2, caught: 2, quarantined: false });
  }
  assert.equal(output.replay, undefined);
});

test('a writer that never returned drops its task and is reported', async () => {
  const { output, logs } = await replay({ scriptText: SCRIPT, journalText: journal(LABELS('t1'), ['write t2']) });
  assert.deepEqual(output.tasks.map((t) => t.id), ['t1']);
  assert.deepEqual(output.replay.notReturned, ['write t2']);
  assert.ok(logs.some((line) => line.includes('writer for t2 returned nothing')));
});

test('a check batch with an agent that never returned is replayed as not returned', async () => {
  const arrival = LABELS('t2').concat(['write t1', 'blind t1 a', 'fact t1 a 1', 'blind t1 b']);
  const { output } = await replay({ scriptText: SCRIPT, journalText: journal(arrival, ['fact t1 b 1']) });
  const t1 = output.tasks.find((t) => t.id === 't1');
  assert.equal(t1.accepted.length, 2);
  assert.deepEqual(t1.rejected, []);
  assert.deepEqual(t1.canaries, { planted: 1, caught: 1, quarantined: false }, 'only the finished round counts');
  assert.deepEqual(output.replay.setAside, ['t1 b']);
  assert.deepEqual(output.replay.notRechecked, [
    { task: 't1', key: 't1-1b', reason: 'the run stopped before this recheck finished' },
    { task: 't1', key: 't1-2b', reason: 'the run stopped before this recheck finished' },
  ]);
});

test('labels map to their check batch, and the meta block is dropped', () => {
  assert.equal(batchOf('fact fes-8 b 1 retry'), 'fes-8 b');
  assert.equal(batchOf('quality fes-8 a'), 'fes-8 a');
  assert.equal(batchOf('write fes-8'), null);
  assert.equal(batchOf('repair fes-8'), null);
  assert.equal(batchOf('check fes 2'), 'check fes 2');
  assert.equal(batchOf('check fes 2.1 retry'), 'check fes 2', 'a half belongs to the batch it was split from');
  assert.equal(batchOf('blind hoc 1 retry'), 'blind hoc 1');
  assert.equal(scriptBody('export const meta = {\n  name: "x",\n}\nreturn 1;'), 'return 1;');
  assert.throws(() => scriptBody('return 1;'));
});

test('canonical JSON ignores the order keys were written in', () => {
  assert.equal(canonical({ b: 1, a: { d: 2, c: [3, { f: 4, e: 5 }] } }), canonical({ a: { c: [3, { e: 5, f: 4 }], d: 2 }, b: 1 }));
});
