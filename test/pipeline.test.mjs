import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { precheck, judge, checksum, leaks, answersMatch, hostOf, normText } from '../tools/lib/checks.mjs';
import { readJournal, ingestRun, spreadTiers, seedHistory, pickSeeds, sameQuestion, nearDuplicate } from '../tools/lib/runs.mjs';
import { quoteIn, htmlToText } from '../tools/quotes.mjs';
import { passages, outline } from '../tools/snip.mjs';
import { fameLevel, yearlyViews, tooEasy } from '../tools/fame.mjs';
import { plainHook, hookSubject, routeSeed, routeByItem, SKIP_WORDS } from '../tools/harvest.mjs';
import { ROOT } from '../tools/bank.mjs';

// Test fixtures use made-up topics and answers; they are not trivia content.
function sample(overrides = {}) {
  return Object.assign(
    {
      key: 'tst-1-1', tier: 2, tierWhy: 'test', format: 'qa',
      q: 'Which made-up festival in this test is held beside the green lake?',
      a: 'Alpha Fair', alt: ['Alpha'], options: [],
      hint: 'Its name matches the Greek letter that comes before beta.',
      note: 'The test lake is green because of the test algae.',
      subjects: ['test:alpha-fair'], angle: 'name',
      time: { kind: 'stable', why: 'a test fact' },
      facts: [
        { field: 'a', claim: 'The fair is Alpha Fair', url: 'https://example.org/alpha', quote: 'Alpha Fair is held beside the green lake' },
        { field: 'hint', claim: 'Alpha is the first Greek letter', url: 'https://example.org/greek', quote: 'Alpha is the first letter' },
        { field: 'note', claim: 'The lake is green', url: 'https://example.org/alpha', quote: 'the lake is green' },
      ],
    },
    overrides
  );
}

const ctx = () => ({ formats: ['qa'], avoidAnswers: new Set(), avoidSubjects: new Set(), seenAnswers: new Set(), seed: null });

test('a complete, sourced item passes the prechecks', () => {
  assert.deepEqual(precheck(sample(), ctx()), []);
});

test('prechecks catch leaks, banned sources, missing sources, length and format', () => {
  const codes = (item, c = ctx()) => precheck(item, c).map((p) => p.code);
  assert.ok(codes(sample({ hint: 'It is called Alpha Fair by everyone.' })).includes('leak'));
  assert.ok(codes(sample({ q: 'Is Alpha Fair held beside the green lake in this test?' })).includes('leak'));
  assert.ok(codes(sample({ facts: sample().facts.map((f) => Object.assign({}, f, { url: 'https://www.imdb.com/title/tt1' })) })).includes('source'));
  assert.ok(codes(sample({ facts: sample().facts.filter((f) => f.field !== 'hint') })).includes('facts'));
  assert.ok(codes(sample({ format: 'emoji' })).includes('format'));
  assert.ok(codes(sample({ q: 'word '.repeat(30) + '?' })).includes('length'));
  assert.ok(codes(sample({ hint: 'Which made-up festival in this test is held beside the lake?' })).includes('hint'));
});

test('numbers, years and records need two sources, one outside Wikipedia', () => {
  const wikiOnly = sample({
    q: 'Which made-up fair in this test started in 1990?',
    facts: sample().facts.map((f) => Object.assign({}, f, { url: 'https://en.wikipedia.org/wiki/Test' })),
  });
  assert.ok(precheck(wikiOnly, ctx()).some((p) => p.code === 'two-sources'));
  const twoHosts = sample({ q: 'Which made-up fair in this test started in 1990?' });
  twoHosts.facts[0].url = 'https://en.wikipedia.org/wiki/Test';
  assert.ok(!precheck(twoHosts, ctx()).some((p) => p.code === 'two-sources'));
});

test('facts that can change need a year or asOf and recheckBy dates', () => {
  const dated = sample({ q: 'Which made-up fair is the current test favourite?', time: { kind: 'stable' } });
  assert.ok(precheck(dated, ctx()).some((p) => p.code === 'dated'));
  const anchored = sample({ q: 'Which made-up fair is the current test favourite?', time: { kind: 'asOf', asOf: '2026-12', recheckBy: '2027-06-01' } });
  assert.ok(!precheck(anchored, ctx()).some((p) => p.code === 'dated'));
});

test('duplicates and copied seed wording are dropped', () => {
  const c = ctx();
  c.avoidAnswers = new Set([normText('Alpha Fair')]);
  assert.ok(precheck(sample(), c).some((p) => p.code === 'duplicate'));
  const s = ctx();
  s.seed = { q: 'Which made-up festival in this test is held beside the green lake?' };
  assert.ok(precheck(sample(), s).some((p) => p.code === 'seed-copy'));
});

test('judge accepts only clean verdicts and a matching blind answer', () => {
  const item = sample();
  const fact = { verdict: 'pass', answerUnique: true, blindRefuted: false, issues: [] };
  const quality = { verdict: 'pass', categoryFit: true, tier: 2, hint: { true: true, givesAway: false, redundant: false, helpful: true }, ambiguous: false, familySafe: true, issues: [] };
  assert.equal(judge(item, { answer: 'Alpha', confidence: 0.9 }, fact, quality).decision, 'accept');
  assert.equal(judge(item, { answer: 'Beta Fair', confidence: 0.9 }, fact, quality).decision, 'fixable');
  assert.equal(judge(item, { answer: 'Beta Fair', confidence: 0.9 }, Object.assign({}, fact, { blindRefuted: true }), quality).decision, 'accept');
  assert.equal(judge(item, { answer: 'Beta Fair', confidence: 0.3 }, fact, quality).decision, 'accept');
  assert.equal(judge(item, null, Object.assign({}, fact, { verdict: 'fail', issues: [{ text: 'wrong' }] }), quality).decision, 'reject');
  assert.equal(judge(item, null, fact, Object.assign({}, quality, { categoryFit: false })).decision, 'reject');
  assert.equal(judge(item, null, fact, Object.assign({}, quality, { tier: 5 })).decision, 'fixable');
  assert.equal(judge(item, null, null, quality).decision, 'reject');
});

test('checksums change when any signed field changes', () => {
  const a = checksum(sample());
  assert.equal(a, checksum(sample()));
  assert.notEqual(a, checksum(sample({ hint: 'Another hint.' })));
  assert.notEqual(a, checksum(sample({ facts: sample().facts.slice(1) })));
});

test('answer matching and leaks use normalised whole words', () => {
  assert.ok(answersMatch('alpha fair', sample()));
  assert.ok(answersMatch('The Alpha Fair', sample()));
  assert.ok(!answersMatch('Alphabet', sample()));
  assert.ok(leaks('We love the ALPHA-FAIR!', ['Alpha Fair']));
  assert.ok(!leaks('Alphabetical', ['Alpha']));
  assert.equal(hostOf('https://www.thehindu.com/x'), 'thehindu.com');
});

test('tiers are spread to the thinnest tier first', () => {
  assert.deepEqual(spreadTiers(10, {}), { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2 });
  assert.deepEqual(spreadTiers(3, { 1: 5, 2: 5, 3: 0, 4: 1, 5: 5 }), { 1: 0, 2: 0, 3: 2, 4: 1, 5: 0 });
});

test('quote matching ignores footnote marks, quote styles and spacing', () => {
  const page = htmlToText('<p>Alpha Fair is held beside the <b>green</b> lake.<sup class="reference">[1]</sup> It is &ldquo;old&rdquo;.</p>');
  assert.equal(quoteIn('Alpha Fair is held beside the green lake.', page), 'exact');
  assert.equal(quoteIn('Alpha Fair is held beside the green lake', 'Alpha  Fair is held beside the green lake[2]'), 'exact');
  assert.equal(quoteIn('alpha fair, held beside', 'Alpha Fair is held beside'), null);
  assert.equal(quoteIn('It is "old"', 'It is “old”'), 'exact');
});

test('ingest copies accepted items from the journal, checks checksums and refuses planted errors', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'wot-ingest-'));
  await mkdir(path.join(root, 'data'), { recursive: true });
  await mkdir(path.join(root, 'pipeline'), { recursive: true });
  await copyFile(path.join(ROOT, 'data/categories.json'), path.join(root, 'data/categories.json'));
  await copyFile(path.join(ROOT, 'pipeline/canaries.json'), path.join(root, 'pipeline/canaries.json'));
  const canary = JSON.parse(await readFile(path.join(ROOT, 'pipeline/canaries.json'), 'utf8')).canaries[0];
  const good = sample({ key: 'fes-1-1' });
  const tampered = sample({ key: 'fes-1-2', a: 'Gamma Fair', alt: [] });
  const planted = Object.assign({}, canary.item, { key: 'fes-1-3' });
  const journal = [
    { type: 'started', agentId: 'w1', label: 'write fes-1' },
    { type: 'result', agentId: 'w1', result: { items: [good, tampered, planted], skipped: [] } },
  ].map((x) => JSON.stringify(x)).join('\n');
  const result = {
    runId: 'test-run',
    tasks: [{
      id: 'fes-1', cat: 'festivals-india',
      accepted: [
        { key: 'fes-1-1', stage: 'write', label: 'write fes-1', tier: 2, checksum: checksum(good) },
        { key: 'fes-1-2', stage: 'write', label: 'write fes-1', tier: 2, checksum: checksum(sample({ key: 'fes-1-2' })) },
        { key: 'fes-1-3', stage: 'write', label: 'write fes-1', tier: 2, checksum: checksum(planted) },
      ],
      rejected: [], dropped: [], skipped: [], canaries: { planted: 0, caught: 0, quarantined: false },
    }],
  };
  assert.deepEqual(Object.keys(readJournal(journal)), ['write fes-1']);
  const out = await ingestRun({ root, runId: 'test-run', result, journalText: journal, today: '2026-12-05' });
  assert.equal(out.accepted, 1);
  assert.equal(out.problems.length, 2);
  const saved = JSON.parse(await readFile(path.join(root, '.runs-raw/test-run/accepted.json'), 'utf8'));
  assert.equal(saved.records[0].a, 'Alpha Fair');
  assert.equal(saved.records[0].verify.status, 'checked');
  await writeFile(path.join(root, 'done'), '');
});

test('snip prints only the passages around a match, merged and capped', () => {
  const text = 'Alpha opens the test page. ' + 'filler words here. '.repeat(40) + 'The \u2018Green Lake\u2019 fair is held in spring. ' + 'more filler. '.repeat(40) + 'Green Lake again.';
  const one = passages(text, "'green lake'", 20, 3);
  assert.equal(one.total, 1);
  assert.match(one.list[0], /^….*Green Lake.*…$/);
  assert.ok(one.list[0].length < 80);
  const two = passages(text, 'green lake', 20, 1);
  assert.equal(two.total, 2);
  assert.equal(two.list.length, 1);
  assert.equal(passages(text, 'not on this page', 20, 3).total, 0);
  const near = passages('aa green lake bb green lake cc', 'green lake', 10, 3);
  assert.equal(near.total, 1);
});

test('snip outline lists section headings and the opening', () => {
  const o = outline('Opening line of the test page.\n\n== History ==\nOld days.\n=== Early years ===\nMore.\n');
  assert.deepEqual(o.heads, ['== History ==', '=== Early years ===']);
  assert.match(o.opening, /^Opening line/);
});

test('seeds: used ones and ones a topic turned down are not offered again, and no seed goes to two tasks', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'wot-seeds-'));
  await mkdir(path.join(root, '.runs-raw/r1'), { recursive: true });
  await writeFile(path.join(root, '.runs-raw/QUESTION_RUNS.md'), '# Question runs\n');
  await writeFile(path.join(root, '.runs-raw/r1/seed-outcomes.json'), JSON.stringify({
    used: ['c'],
    skipped: [
      { seedId: 'b', cat: 'x', why: 'Wrong topic for this task: a test slogan, not test sport.' },
      { seedId: 'e', cat: 'y', why: 'Cannot be sourced as written.' },
      { seedId: 'f', cat: 'x', why: 'The seed is sound but there was no slot for it.' },
    ],
  }));
  const history = await seedHistory(root);
  const seeds = [
    { seedId: 'a', topic: 'x' },
    { seedId: 'b', targets: ['x', 'y'] },
    { seedId: 'c', topic: 'x' },
    { seedId: 'd', topic: 'y' },
    { seedId: 'e', topic: 'x' },
    { seedId: 'f', topic: 'x' },
  ];
  const taken = new Set();
  assert.deepEqual(pickSeeds(seeds, 'x', history, taken, 10).map((s) => s.seedId), ['a', 'f']);
  assert.deepEqual(pickSeeds(seeds, 'y', history, taken, 10).map((s) => s.seedId), ['b', 'd']);
  assert.deepEqual(pickSeeds(seeds, 'x', history, taken, 10).map((s) => s.seedId), []);
  const twins = [{ seedId: 'p', topic: 'z', prompt: 'Did you know that A and B?' }, { seedId: 'q', topic: 'z', prompt: 'Did you know that A and B?' }, { seedId: 'r', topic: 'z', prompt: 'Did you know that C?' }];
  assert.deepEqual(pickSeeds(twins, 'z', history, new Set(), 10).map((s) => s.seedId), ['p', 'r'], 'one hook about two articles is offered once');
  assert.equal((await seedHistory(path.join(root, 'missing'))).used.size, 0);
});

test('answer fame: yearly views map to the easiest fair level, with a Hindi lift and room for household names', () => {
  assert.equal(fameLevel(3243416, 155269), 1);
  assert.equal(fameLevel(353373, 9756), 2);
  assert.equal(fameLevel(159017, 700), 3);
  assert.equal(fameLevel(58323, 16350), 3, 'read much more in Hindi: one level easier');
  assert.equal(fameLevel(18789, 512), 5);
  assert.equal(fameLevel(3720, 0), 6);
  assert.equal(yearlyViews([10, 1000, 20, 30]), 300, 'twelve times the median month, so one spike does not count');
  assert.equal(yearlyViews([]), 0);
  assert.equal(tooEasy(1, 4, 'sport'), true);
  assert.equal(tooEasy(2, 4, 'sport'), true);
  assert.equal(tooEasy(3, 4, 'sport'), false);
  assert.equal(tooEasy(2, 4, 'food'), false, 'household names get one more level of room');
  assert.equal(tooEasy(5, 1, 'sport'), false, 'a famous answer can still make a hard question');
  assert.equal(tooEasy(1, null, 'sport'), false);
});

test('harvest: hooks become plain text, keep their subject, and get a topic from their project tags', () => {
  const hook = "...that the [[India]]n national [[flag]] (''pictured'') is called '''''[[Tiranga]]'''''?";
  assert.equal(plainHook(hook), 'the Indian national flag is called Tiranga?');
  assert.equal(hookSubject(hook, 'Flag of India'), 'Tiranga');
  assert.equal(hookSubject('...that the test fair is held in spring?', 'Test fair'), 'Test fair');
  assert.deepEqual(routeSeed(['WikiProject Cricket articles', 'WikiProject Biography articles']), { topic: 'cricket', routed: true });
  assert.deepEqual(routeSeed(['Indian cinema task force articles']), { topic: null, routed: true });
  assert.deepEqual(routeSeed(['WikiProject Somewhere articles']), { topic: null, routed: false });
  assert.ok(SKIP_WORDS.test('a song that became a protest anthem'));
  assert.ok(!SKIP_WORDS.test('the national flag is called Tiranga'));
});

test('harvest route: a film or music seed gets its topic from its Wikidata item', () => {
  const film = (languages, year, more) => Object.assign({ kinds: ['film'], languages, countries: ['India'], year }, more);
  assert.equal(routeByItem(film(['Telugu'], 2015), ''), 'telugu-cinema');
  assert.equal(routeByItem(film(['Tamil', 'Telugu'], 2015), ''), 'tamil-cinema', 'a bilingual film takes its first language');
  assert.equal(routeByItem(film(['Hindi'], 1975), ''), 'bollywood-retro');
  assert.equal(routeByItem(film(['Hindi'], 1995), ''), 'bollywood-90s-00s');
  assert.equal(routeByItem(film(['Hindi'], 2015), ''), 'bollywood-new');
  assert.equal(routeByItem(film(['Hindi'], 1940), ''), null, 'Hindi films before 1950 have no topic');
  assert.equal(routeByItem(film(['Bengali'], 2010, { countries: ['Bangladesh'] }), ''), null, 'only films made in India');
  assert.equal(routeByItem(film(['Hindi'], 2010, { kinds: ['animated feature film'] }), ''), 'cartoons-comics');
  assert.equal(routeByItem(film([], 1939), 'that the Tamil film was banned'), 'tamil-cinema', 'no language on Wikidata: the hook decides');
  assert.equal(routeByItem(film([], 1968), 'that the Bollywood film'), 'bollywood-retro');
  assert.equal(routeByItem(film([], 1964), 'that the silent film'), null);
  const person = (jobs, genres) => ({ kinds: ['human'], jobs, genres: genres || [] });
  assert.equal(routeByItem(person(['singer'], ['Carnatic music']), ''), 'classical-arts');
  assert.equal(routeByItem(person(['musician']), 'that the rudra veena player'), 'classical-arts', 'the hook can say classical when Wikidata does not');
  assert.equal(routeByItem(person(['singer'], ['Indian classical music', 'pop music']), 'that the singer won'), 'indie-pop-folk', 'a classically trained pop singer');
  assert.equal(routeByItem({ kinds: ['album'] }, "that a raga in the musician's album"), 'classical-arts');
  assert.equal(routeByItem(person(['playback singer']), 'that the Hindi singer recorded'), 'filmi-music');
  assert.equal(routeByItem(person(['playback singer']), 'that the Tamil singer recorded'), 'tamil-cinema');
  assert.equal(routeByItem(person(['singer']), 'that the band toured'), 'indie-pop-folk');
  assert.equal(routeByItem(person(['composer']), 'that the composer scored the 1964 film'), 'filmi-music');
  assert.equal(routeByItem(person(['singer']), 'that the singer sang 300 Tamil film songs'), 'tamil-cinema');
  assert.equal(routeByItem(person(['film actor']), 'that the Malayalam actor'), 'malayalam-cinema');
  assert.equal(routeByItem(person(['film actor']), 'that the Bollywood actor'), null, "a Hindi film actor's era is not known");
  assert.equal(routeByItem({ kinds: ['song'] }, 'that the song from the 1970 film'), 'filmi-music');
  assert.equal(routeByItem({ kinds: ['song'] }, 'that the folk song'), 'indie-pop-folk');
  assert.equal(routeByItem({ kinds: ['television series'] }, ''), 'indian-tv');
  assert.equal(routeByItem({ kinds: ['award'] }, ''), null);
});

test('merge tells emoji puzzles apart: the emoji and the answer count, not just the words', () => {
  const a = sameQuestion({ q: 'Name the test film: 🐯 🏏', a: 'Test Film One' });
  const b = sameQuestion({ q: 'Name the test film: 👻 2️⃣', a: 'Test Film Two' });
  assert.notEqual(a, b);
  assert.equal(sameQuestion({ q: 'Name the  test film: 🐯 🏏 ', a: 'test film one' }), a);
});

test('precheck: a quote that names the answer sources it, even when filed under the question', () => {
  const base = sample();
  const noA = base.facts.filter((f) => f.field !== 'a');
  const named = Object.assign({}, base, { facts: noA.concat([{ field: 'q', claim: 'the fair', url: 'https://en.wikipedia.org/wiki/Test_fair', rev: 1, quote: 'The Alpha Fair is held beside the green lake.' }]) });
  assert.ok(!precheck(named, ctx()).some((p) => /no source for the answer/.test(p.text)));
  const unnamed = Object.assign({}, base, { facts: noA.map((f) => Object.assign({}, f, { quote: 'A test quote that names nothing in particular.' })) });
  assert.ok(precheck(unnamed, ctx()).some((p) => /no source for the answer/.test(p.text)));
});

test('merge holds back a question that repeats one in another topic', () => {
  const live = [{ cat: 'topic-a', q: 'What was the name of the first test satellite, launched in 1975?', a: 'Alpha Sat' }];
  assert.ok(nearDuplicate({ cat: 'topic-b', q: 'What was the name of the first test satellite, launched on a borrowed rocket in 1975?', a: 'Alpha Sat' }, live));
  assert.ok(!nearDuplicate({ cat: 'topic-b', q: 'Which test scientist gave the first test satellite its name?', a: 'Alpha Sat' }, live), 'a different question with the same answer is fine');
  assert.ok(!nearDuplicate({ cat: 'topic-a', q: 'What was the name of the first test satellite, launched in 1975?', a: 'Alpha Sat' }, live), 'the same topic is handled by the exact check');
});

