import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, copyFile, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { toItem, bulkChecks, plantErrors, evidenceFor, packText, resolveRef } from '../tools/lib/bulk.mjs';
import { precheck, checksum } from '../tools/lib/checks.mjs';
import { ingestRun } from '../tools/lib/runs.mjs';
import { ROOT } from '../tools/bank.mjs';

// Made-up packs and items: test fixtures, not trivia content.
const claim = (prop, label, value, text, year = null, date = null, qualifier = null) => ({ prop, label, value, text, year, date, qualifier });
const PACKS = [
  {
    id: 'S1', title: 'Alpha Fair', url: 'https://en.wikipedia.org/wiki/Alpha_Fair', rev: 111, qid: 'Q901', views: 5000,
    sentences: [
      'Alpha Fair is a made-up festival held since 1990 beside the green lake.',
      'The fair is known for its kite contest on the second day.',
      'Its mascot is a blue heron named Beta.',
      'Visitors eat test sweets called gamma cakes.',
      'In 2001 the fair won the Test Prize for Fairs.',
    ],
    claims: [
      claim('P571', 'inception', '+1990-00-00T00:00:00Z', '1990', 1990),
      claim('P166', 'award received', 'Q77', 'Test Prize for Fairs', null, null,
        { prop: 'P585', label: 'point in time', value: '+2001-00-00T00:00:00Z', text: '2001', year: 2001, date: null }),
    ],
  },
  {
    id: 'S2', title: 'Delta Hills', url: 'https://en.wikipedia.org/wiki/Delta_Hills', rev: 222, qid: 'Q902', views: 900,
    sentences: [
      'Delta Hills is a made-up range of test hills with a red summit.',
      'The hills were mapped on 4 March 1950 by the test survey.',
      'Their tallest peak is called Epsilon Top.',
      'Shepherds graze test goats on the lower slopes.',
    ],
    claims: [claim('P571', 'inception', '+1950-03-04T00:00:00Z', '4 March 1950', 1950, '1950-03-04')],
  },
];

function raw(overrides = {}) {
  return Object.assign({
    key: 'tst-1-1', subject: 'S1', tier: 2, tierWhy: 'test', format: 'qa',
    q: 'Which made-up festival has been held beside the green lake since 1990?',
    a: 'Alpha Fair', alt: ['Alpha'], hint: 'Its mascot is a blue heron.', note: 'Visitors eat gamma cakes there.',
    angle: 'name', time: { kind: 'stable', why: 'a test fact' },
    facts: [
      { field: 'q', claim: 'It has been held since 1990', ref: 'S1.s1', span: 'held since 1990 beside the green lake' },
      { field: 'q', claim: 'Wikidata gives 1990', ref: 'S1.w1' },
      { field: 'a', claim: 'The festival is Alpha Fair', ref: 'S1.s1', span: 'Alpha Fair is a made-up festival' },
      { field: 'hint', claim: 'The mascot is a heron', ref: 'S1.s3', span: 'Its mascot is a blue heron named Beta.' },
      { field: 'note', claim: 'Visitors eat gamma cakes', ref: 'S1.s4', span: 'Visitors eat test sweets called gamma cakes.' },
    ],
  }, overrides);
}

const codes = (r) => bulkChecks(r, PACKS).map((p) => p.code);

test('a well-cited item passes the bulk checks and converts to sourced facts', () => {
  assert.deepEqual(bulkChecks(raw(), PACKS), []);
  const item = toItem(raw(), PACKS);
  assert.deepEqual(item.subjects, ['wd:Q901']);
  assert.deepEqual(item.facts[0], { field: 'q', claim: 'It has been held since 1990', url: 'https://en.wikipedia.org/wiki/Alpha_Fair', rev: 111, quote: 'held since 1990 beside the green lake' });
  assert.equal(item.facts[1].url, 'https://www.wikidata.org/wiki/Q901');
  assert.equal(item.facts[1].quote, '+1990-00-00T00:00:00Z', 'a Wikidata fact quotes the literal value in the entity JSON');
  assert.match(item.facts[1].claim, /^Alpha Fair on Wikidata: inception: 1990$/);
  const ctx = { formats: ['qa'], avoidAnswers: new Set(), avoidSubjects: new Set(), seenAnswers: new Set(), seed: null, sources: 'wiki-pair' };
  assert.deepEqual(precheck(item, ctx), []);
  assert.ok(precheck(item, Object.assign({}, ctx, { sources: undefined })).some((p) => p.code === 'two-sources'), 'research runs still need an outside source');
});

test('refs and spans must come from the packs', () => {
  assert.ok(codes(raw({ facts: raw().facts.concat([{ field: 'note', claim: 'x', ref: 'S9.s1', span: 'x' }]) })).includes('ref'));
  assert.ok(codes(raw({ facts: raw().facts.concat([{ field: 'note', claim: 'x', ref: 'S1.s2', span: 'a span that is not there' }]) })).includes('span'));
  assert.ok(codes(raw({ facts: raw().facts.concat([{ field: 'note', claim: 'x', ref: 'S1.s2' }]) })).includes('span'));
  assert.equal(resolveRef('S1.w2', PACKS).claim.prop, 'P166');
  assert.equal(resolveRef('S1.s6', PACKS), null);
});

test('a cited sentence or claim must name the answer', () => {
  const facts = raw().facts.filter((f) => f.field !== 'a');
  assert.ok(codes(raw({ facts })).includes('facts'));
});

test('a year needs both a cited sentence and a matching Wikidata date', () => {
  const noClaim = raw().facts.filter((f) => f.ref !== 'S1.w1');
  assert.ok(codes(raw({ facts: noClaim })).includes('source'));
  const noSentence = raw().facts.filter((f) => !(f.ref === 'S1.s1' && f.field === 'q'));
  assert.ok(codes(raw({ facts: noSentence })).includes('source'));
  assert.ok(codes(raw({ q: 'Which made-up festival has been held beside the green lake since 1991?' })).includes('source'), 'a mismatched year drops the item');
  const prize = [{ field: 'note', claim: 'prize', ref: 'S1.w2' }, { field: 'note', claim: 'prize', ref: 'S1.s5', span: 'In 2001 the fair won the Test Prize for Fairs.' }];
  assert.ok(codes(raw({ note: 'It won the Test Prize for Fairs in 2001.', facts: raw().facts.concat(prize) })).includes('source'), "an award's point in time never confirms a year");
  const moved = [{ field: 'a', claim: 'moved', ref: 'S1.s1', span: 'held since 1990 beside the green lake' }];
  assert.ok(codes(raw({ q: 'Since which year has Alpha Fair been held beside the green lake?', a: '1991', alt: [], facts: moved.concat(raw().facts.slice(3)) })).includes('source'), 'a year answer is checked like any year');
});

test('a full date must equal a Wikidata date', () => {
  const base = {
    key: 'tst-1-2', subject: 'S2', q: 'Which made-up test range was mapped on 4 March 1950?', a: 'Delta Hills', alt: [],
    hint: 'Its tallest peak is Epsilon Top.', note: 'Shepherds graze test goats there.',
    facts: [
      { field: 'q', claim: 'mapped then', ref: 'S2.s2', span: 'mapped on 4 March 1950' },
      { field: 'q', claim: 'Wikidata date', ref: 'S2.w1' },
      { field: 'a', claim: 'name', ref: 'S2.s1', span: 'Delta Hills is a made-up range' },
      { field: 'hint', claim: 'peak', ref: 'S2.s3', span: 'Their tallest peak is called Epsilon Top.' },
      { field: 'note', claim: 'goats', ref: 'S2.s4', span: 'Shepherds graze test goats' },
    ],
  };
  assert.deepEqual(codes(raw(base)), []);
  assert.ok(codes(raw(Object.assign({}, base, { q: 'Which made-up test range was mapped on 5 March 1950?' }))).includes('source'));
});

test('other numbers, records and uncited awards are left out; numbers in titles are names', () => {
  assert.ok(codes(raw({ note: 'About 40 stalls sell gamma cakes.' })).includes('bulk-excluded'));
  assert.ok(codes(raw({ note: 'It dates back to the 1970s.' })).includes('bulk-excluded'), 'decades');
  assert.ok(codes(raw({ note: 'Its 25th edition was the biggest.' })).includes('bulk-excluded'), 'ordinals');
  assert.ok(codes(raw({ note: 'It opened on 5th March 1990.' })).includes('source'), 'an ordinal date is compared exactly');
  assert.ok(codes(raw({ note: 'It opened in March 1990.' })).includes('bulk-excluded'), 'a month without a day');
  assert.ok(codes(raw({ q: 'Which made-up festival beside the green lake was a prize winner?' })).includes('source'), 'win words need an award claim');
  assert.ok(codes(raw({ q: 'Which was the first made-up festival held beside the green lake since 1990?' })).includes('bulk-excluded'));
  assert.ok(codes(raw({ q: 'Which made-up festival beside the green lake won a test award?', facts: raw().facts.filter((f) => f.ref !== 'S1.w1') })).includes('source'));
  assert.ok(codes(raw({ q: 'Which made-up festival beside the green lake won a test award?', facts: raw().facts.filter((f) => f.ref !== 'S1.w1').concat([{ field: 'q', claim: 'prize', ref: 'S1.w2' }]) })).includes('source'), 'an award needs a sentence that names it');
  assert.ok(!codes(raw({ q: 'Which made-up festival beside the green lake won a test award?', facts: raw().facts.filter((f) => f.ref !== 'S1.w1').concat([{ field: 'q', claim: 'prize', ref: 'S1.w2' }, { field: 'q', claim: 'prize', ref: 'S1.s5', span: 'the fair won the Test Prize for Fairs' }]) })).includes('source'));
  const titled = [Object.assign({}, PACKS[0], { title: 'Alpha Fair 25' })];
  assert.ok(!bulkChecks(raw({ q: 'Which made-up festival, Alpha Fair 25 for short, is held beside the green lake?', a: 'Alpha Fair', facts: raw().facts.filter((f) => f.ref !== 'S1.w1' && !(f.field === 'q')) }), titled).some((p) => p.code === 'bulk-excluded'));
});

test('planted errors move a year, swap an answer or move the level', () => {
  const entry = (r) => ({ key: r.key, task: 'tst-1', item: toItem(r, PACKS), facts: r.facts, evidence: evidenceFor(r, PACKS), blind: { answer: r.a, confidence: 0.9 } });
  const withYear = entry(raw());
  const planted = plantErrors([withYear, entry(raw({ key: 'tst-1-3', q: 'Which made-up festival has a heron mascot?', a: 'Delta Hills', tier: 4 }))]);
  assert.equal(planted[0].mustCatch[0], 'fact');
  assert.match(planted[0].entry.item.q, /since 1986/);
  assert.equal(planted[1].mustCatch[0], 'quality');
  assert.equal(planted[1].entry.item.tier, 1);
  const noYear = plantErrors([entry(raw({ q: 'Which made-up festival is held beside the green lake?' })), entry(raw({ key: 'tst-1-3', a: 'Delta Hills', q: 'Which made-up range has a red summit?' }))]);
  assert.equal(noYear[0].entry.item.a, 'Delta Hills');
  assert.match(packText(PACKS[0]), /S1\.w2 award received: Test Prize for Fairs \(point in time: 2001\)/);
});

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function between(text, start, end) {
  const i = text.indexOf(start);
  return text.slice(i + start.length, text.indexOf(end, i + start.length));
}

// Runs the generated bulk workflow with fake agents. Checkers fail planted errors and pass real items; a checker whose
// label matches `nothingFor` returns nothing, as one that ran out of time does.
async function fakeRun({ checkSize, nothingFor = null }) {
  const body = (await readFile(path.join(ROOT, '.claude/workflows/bulk.js'), 'utf8')).replace(/^export const meta/, 'const meta');
  const run = new AsyncFunction('args', 'agent', 'parallel', 'pipeline', 'phase', 'log', 'budget', body);
  const canaries = JSON.parse(await readFile(path.join(ROOT, 'pipeline/canaries.json'), 'utf8')).canaries;
  const items = [
    raw(),
    raw({ key: 'tst-1-2', subject: 'S2', q: 'Which made-up range of test hills has a red summit?', a: 'Delta Hills', alt: [], tier: 4,
      hint: 'Its tallest peak is Epsilon Top.', note: 'Shepherds graze test goats there.',
      facts: [
        { field: 'a', claim: 'name', ref: 'S2.s1', span: 'Delta Hills is a made-up range of test hills with a red summit' },
        { field: 'hint', claim: 'peak', ref: 'S2.s3', span: 'Their tallest peak is called Epsilon Top.' },
        { field: 'note', claim: 'goats', ref: 'S2.s4', span: 'Shepherds graze test goats' },
      ] }),
    raw({ key: 'tst-1-3', q: 'What is the name of the blue heron that is the mascot of Alpha Fair?', a: 'Beta', alt: [], tier: 1, angle: 'mascot',
      hint: 'The fair is known for its kite contest.', note: 'Visitors eat gamma cakes there.',
      facts: [
        { field: 'a', claim: 'the mascot is Beta', ref: 'S1.s3', span: 'Its mascot is a blue heron named Beta.' },
        { field: 'hint', claim: 'kites', ref: 'S1.s2', span: 'known for its kite contest on the second day' },
        { field: 'note', claim: 'cakes', ref: 'S1.s4', span: 'Visitors eat test sweets called gamma cakes.' },
      ] }),
    raw({ key: 'tst-1-4', q: 'Which made-up range is mapped in a 40 page test atlas?', a: 'Delta Hills', alt: [] }),
  ];
  const real = new Map(items.slice(0, 3).map((r) => [r.q + '|' + r.a + '|' + r.tier, r]));
  const labels = [];
  const agent = async (prompt, opts) => {
    labels.push(opts.label);
    assert.equal(opts.model, 'opus');
    if (opts.label.startsWith('write ')) return { items, skipped: [] };
    if (opts.label.startsWith('blind ')) {
      const qs = JSON.parse(between(prompt, 'Questions:\n', '\n]') + '\n]');
      return { answers: qs.map((q) => ({ key: q.key, answer: 'Alpha Fair', confidence: 0.2, alternatives: [] })) };
    }
    if (nothingFor && nothingFor.test(opts.label)) return null;
    const list = JSON.parse(between(prompt, 'Items:\n', '\n\nCONTENT GUIDE') );
    return {
      verdicts: list.map((x) => {
        const ok = real.has(x.q + '|' + x.a + '|' + x.tier);
        const v = ok ? 'pass' : 'fail';
        return {
          key: x.key,
          fact: { verdict: v, answerUnique: true, blindRefuted: true, issues: ok ? [] : [{ field: 'a', text: 'not supported' }] },
          quality: { verdict: v, categoryFit: true, tier: x.tier, hint: { true: true, givesAway: false, redundant: false, helpful: true }, ambiguous: false, familySafe: true, timeSensitive: false, issues: [] },
        };
      }),
    };
  };
  const pipeline = (list, ...stages) => Promise.all(list.map(async (item, i) => {
    let v = item;
    for (const s of stages) v = await s(v, item, i);
    return v;
  }));
  const args = {
    runId: 'fake-bulk', today: '2026-12-06', concurrency: 2, checkSize, blindSize: 40, canaries,
    topics: [{
      code: 'tst',
      cat: { id: 'festivals-india', code: 'tst', name: 'Test Topic', subtitle: 'made up', blurb: 'made up', rules: ['Test rule.'], formats: ['qa'], industry: null },
      avoidAnswers: [], avoidSubjects: [],
      tasks: [{ id: 'tst-1', n: 4, want: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 0 }, packs: PACKS }],
    }],
  };
  const out = await run(args, agent, null, pipeline, () => {}, () => {}, null);
  return { out, labels, items };
}

test('the bulk workflow runs end to end with fake agents, and ingest takes its result', async () => {
  const { out, labels, items } = await fakeRun({ checkSize: 2 });
  const task = out.tasks[0];
  assert.deepEqual(task.dropped.map((d) => d.key), ['tst-1-4'], 'the 40-page number is dropped by code');
  assert.deepEqual(task.accepted.map((a) => a.key).sort(), ['tst-1-1', 'tst-1-2', 'tst-1-3']);
  assert.ok(task.canaries.planted >= 2 && task.canaries.caught === task.canaries.planted, 'every planted error was caught');
  assert.ok(labels.includes('write tst-1') && labels.some((l) => l.startsWith('check tst ')));

  // Ingest converts the writer's items with the run's packs, so checksums match and records carry pipeline "bulk".
  const root = await mkdtemp(path.join(tmpdir(), 'wot-bulk-'));
  await mkdir(path.join(root, 'pipeline'), { recursive: true });
  await mkdir(path.join(root, '.runs-raw', 'fake-bulk'), { recursive: true });
  await copyFile(path.join(ROOT, 'pipeline/canaries.json'), path.join(root, 'pipeline/canaries.json'));
  await writeFile(path.join(root, '.runs-raw', 'fake-bulk', 'packs.json'), JSON.stringify({ 'tst-1': PACKS }));
  const journal = [
    { type: 'started', agentId: 'w1', label: 'write tst-1' },
    { type: 'result', agentId: 'w1', result: { items, skipped: [] } },
  ].map((l) => JSON.stringify(l)).join('\n');
  const res = await ingestRun({ root, runId: 'fake-bulk', result: out, journalText: journal, today: '2026-12-06' });
  assert.equal(res.accepted, 3);
  const records = JSON.parse(await readFile(path.join(root, '.runs-raw', 'fake-bulk', 'accepted.json'), 'utf8')).records;
  assert.ok(records.every((r) => r.verify.pipeline === 'bulk' && r.facts.every((f) => /^https:\/\//.test(f.url))));
  assert.equal(checksum(toItem(items[0], PACKS)), task.accepted.find((a) => a.key === 'tst-1-1').checksum);
});

test('a batch whose checker returns nothing is checked again as two halves', async () => {
  const { out, labels } = await fakeRun({ checkSize: 3, nothingFor: /^check tst 1$/ });
  const task = out.tasks[0];
  assert.deepEqual(labels.filter((l) => l.startsWith('check ')).sort(), ['check tst 1', 'check tst 1.1', 'check tst 1.2']);
  assert.deepEqual(task.accepted.map((a) => a.key).sort(), ['tst-1-1', 'tst-1-2', 'tst-1-3']);
  assert.equal(task.canaries.planted, 4, 'each half gets its own planted errors');
  assert.equal(task.canaries.caught, 4);

  const twice = await fakeRun({ checkSize: 3, nothingFor: /^check tst 1(\.2)?( retry)?$/ });
  const t = twice.out.tasks[0];
  assert.deepEqual(t.accepted.map((a) => a.key).sort(), ['tst-1-1', 'tst-1-2'], 'the first half passes');
  assert.deepEqual(t.rejected.map((r) => [r.key, r.reasons[0]]), [['tst-1-3', 'the checker returned nothing twice']]);
});
