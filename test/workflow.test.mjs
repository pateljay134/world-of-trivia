import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from '../tools/bank.mjs';

// Runs the generated grow-bank workflow with fake agents, to prove the stages connect and the result has the shape that
// `bank.mjs ingest` expects. The fakes answer from what is in each prompt; the content is made up.

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

async function loadWorkflow() {
  const text = await readFile(path.join(ROOT, '.claude/workflows/grow-bank.js'), 'utf8');
  const body = text.replace(/^export const meta/, 'const meta');
  return new AsyncFunction('args', 'agent', 'parallel', 'pipeline', 'phase', 'log', 'budget', body);
}

function item(key, a, extra = {}) {
  return Object.assign({
    key, tier: 2, tierWhy: 'test', format: 'qa',
    q: `Which made-up test place is number ${key.slice(-1)} on the sample list?`,
    a, alt: [], options: [],
    hint: 'It appears on the sample list used by these tests.',
    note: 'The sample list exists only in this test.',
    subjects: [`test:${key}`], angle: 'name', time: { kind: 'stable', why: 'test' },
    facts: [
      { field: 'a', claim: 'c', url: 'https://example.org/a', quote: 'q' },
      { field: 'hint', claim: 'c', url: 'https://example.org/b', quote: 'q' },
      { field: 'note', claim: 'c', url: 'https://example.org/a', quote: 'q' },
    ],
  }, extra);
}

function keysIn(prompt) {
  const keys = [];
  const re = /"key": "([^"]+)"/g;
  let m;
  while ((m = re.exec(prompt))) keys.push(m[1]);
  return keys;
}

function entriesIn(prompt) {
  const start = prompt.indexOf('[\n');
  const end = prompt.indexOf('\n]', start);
  return JSON.parse(prompt.slice(start, end + 2));
}

test('the grow-bank workflow runs end to end with fake agents', async () => {
  const run = await loadWorkflow();
  const canaries = JSON.parse(await readFile(path.join(ROOT, 'pipeline/canaries.json'), 'utf8')).canaries;
  const plantedQ = new Map(canaries.map((c) => [c.item.q, c]));
  const categories = JSON.parse(await readFile(path.join(ROOT, 'data/categories.json'), 'utf8')).categories;
  const cat = categories.find((c) => c.id === 'festivals-india');
  const args = {
    runId: 'fake-run', today: '2026-12-05', ua: 'test-agent', concurrency: 2, canaries,
    tasks: [{
      id: 'fes-1', index: 0, mode: 'new', n: 3, want: { 1: 1, 2: 1, 3: 1, 4: 0, 5: 0 },
      cat: { id: cat.id, code: cat.code, name: cat.name, subtitle: cat.subtitle, blurb: cat.blurb, rules: cat.rules, formats: cat.formats },
      avoidAnswers: [], avoidSubjects: [], fresh: [], seeds: [],
    }],
  };
  const calls = [];
  const agent = async (prompt, opts) => {
    calls.push(opts.label);
    if (opts.label.startsWith('write')) {
      return { items: [item('fes-1-1', 'Alpha Place'), item('fes-1-2', 'Beta Place'), item('fes-1-3', 'Gamma Place', { hint: 'It is Gamma Place.' })], skipped: [] };
    }
    if (opts.label.startsWith('repair')) {
      return { items: [item('fes-1-2', 'Beta Place', { alt: ['Delta Place'] })], skipped: [] };
    }
    const entries = entriesIn(prompt);
    if (opts.label.startsWith('blind')) {
      // The blind solver gets entry 2 wrong the first time, which makes it fixable.
      return { answers: entries.map((e) => ({ key: e.key, answer: /number 2/.test(e.question) ? 'Delta Place' : (/number 1/.test(e.question) ? 'Alpha Place' : 'Unknown'), confidence: 0.9, alternatives: [] })) };
    }
    if (opts.label.startsWith('fact')) {
      return { verdicts: entries.map((e) => {
        const planted = plantedQ.get(e.q);
        const bad = planted && planted.mustCatch.includes('fact');
        return { key: e.key, verdict: bad ? 'fail' : 'pass', claims: [], answerUnique: true, counterExamples: [], blindRefuted: false, issues: bad ? [{ field: 'a', text: 'planted' }] : [] };
      }) };
    }
    if (opts.label.startsWith('quality')) {
      return { verdicts: entries.map((e) => {
        const planted = plantedQ.get(e.q);
        const bad = planted && planted.mustCatch.includes('quality');
        return { key: e.key, verdict: bad ? 'fixable' : 'pass', categoryFit: true, tier: e.tier, tierWhy: 't', hint: { true: true, givesAway: false, redundant: false, helpful: true }, ambiguous: false, familySafe: true, timeSensitive: false, issues: bad ? [{ field: 'tier', text: 'planted' }] : [] };
      }) };
    }
    throw new Error(`unexpected agent ${opts.label}`);
  };
  const pipeline = async (items, ...stages) => Promise.all(items.map(async (x, i) => {
    let v = x;
    for (const s of stages) {
      try {
        v = await s(v, x, i);
      } catch (err) {
        return null;
      }
    }
    return v;
  }));
  const parallel = async (thunks) => Promise.all(thunks.map((t) => t().catch(() => null)));
  const logs = [];
  const result = await run(args, agent, parallel, pipeline, () => {}, (m) => logs.push(m), { total: null });

  assert.equal(result.runId, 'fake-run');
  const task = result.tasks[0];
  const detail = JSON.stringify({ task, logs }, null, 1);
  assert.deepEqual(task.accepted.map((a) => [a.key, a.stage]), [['fes-1-1', 'write'], ['fes-1-2', 'repair']], detail);
  assert.ok(task.accepted.every((a) => typeof a.checksum === 'string' && a.label));
  assert.deepEqual(task.dropped.map((d) => d.key), ['fes-1-3']);
  assert.equal(task.canaries.caught, task.canaries.planted);
  assert.ok(task.canaries.planted >= 2);
  assert.ok(calls.includes('write fes-1') && calls.includes('repair fes-1'));
});
