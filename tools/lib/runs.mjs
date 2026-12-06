// Question pipeline runs: plan a run, ingest what the grow-bank workflow accepted, and merge verified questions into the
// bank. Everything about a run (its plan, the agents' raw text, which can include rejected, wrong statements and
// reference seeds, and its report) stays in .runs-raw/, which is never committed: the repo holds only what the game
// serves, the verified questions in bank/ and data/.

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { checksum, normText, cyrb53 } from './checks.mjs';
import { toItem, keyed, bulkChecks } from './bulk.mjs';
import { verifyHash, isLive, TIERS } from './question.mjs';
import { freshFor } from './fresh.mjs';

const UA = 'WorldOfTriviaBot/1.0 (+https://github.com/pateljay134/world-of-trivia)';
const stableJSON = (value) => JSON.stringify(value, null, 2) + '\n';

async function readJSON(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    if (fallback !== undefined && err.code === 'ENOENT') return fallback;
    throw err;
  }
}

export function rawDir(root, runId) {
  return path.join(root, '.runs-raw', runId);
}


async function loadCategories(root) {
  return (await readJSON(path.join(root, 'data/categories.json'))).categories;
}

async function loadBankFile(root, cat) {
  return readJSON(path.join(root, 'bank', `${cat.id}.json`), { category: cat.id, next: 1, questions: [] });
}

// Splits n new questions across tiers: each goes to the tier with the fewest questions so far (counting ones already
// planned), easier tier first on a tie.
export function spreadTiers(n, liveByTier) {
  const want = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (let i = 0; i < n; i++) {
    const count = (t) => (liveByTier[t] || 0) + want[t];
    const t = TIERS.slice().sort((x, y) => count(x) - count(y) || x - y)[0];
    want[t] += 1;
  }
  return want;
}

// What earlier runs did with seeds, from each run's private seed-outcomes.json: seeds already turned into questions,
// and for each seed the topics that turned it down ('*' for every topic). A seed turned down as the wrong topic may
// suit another one; one that cannot be sourced, is off limits or quotes lyrics is out everywhere; any other reason
// (no slot left, too close to another item) leaves it free for a later run.
export async function seedHistory(root) {
  const used = new Set();
  const refused = new Map();
  let runs = [];
  try {
    // Run folders only: .runs-raw also holds the run log and the seed pool.
    runs = (await readdir(path.join(root, '.runs-raw'), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  for (const run of runs) {
    const out = await readJSON(path.join(root, '.runs-raw', run, 'seed-outcomes.json'), null);
    if (!out) continue;
    (out.used || []).forEach((id) => used.add(id));
    for (const s of out.skipped || []) {
      const scope = /wrong topic/i.test(s.why) ? s.cat : /cannot be sourced|can't be sourced|off.limits|lyric/i.test(s.why) ? '*' : null;
      if (!scope) continue;
      if (!refused.has(s.seedId)) refused.set(s.seedId, new Set());
      refused.get(s.seedId).add(scope);
    }
  }
  return { used, refused };
}

// The seeds offered to one task: a seed's own topic decides (older seed files list several possible targets instead);
// used seeds, seeds this topic turned down and seeds already given to another task in this run are left out, and so is
// a second seed with the same text (a "Did you know" hook about several articles gives one seed per article).
export function pickSeeds(seeds, catId, history, taken, limit) {
  const fits = (s) => (s.topic ? s.topic === catId : (s.targets || []).includes(catId));
  const open = (s) => {
    const no = history.refused.get(s.seedId);
    return !history.used.has(s.seedId) && !taken.has(s.seedId) && !(no && (no.has('*') || no.has(catId)));
  };
  const prompts = new Set();
  const picked = [];
  for (const s of seeds) {
    if (picked.length >= limit) break;
    if (!fits(s) || !open(s) || (s.prompt && prompts.has(s.prompt))) continue;
    if (s.prompt) prompts.add(s.prompt);
    picked.push(s);
  }
  picked.forEach((s) => taken.add(s.seedId));
  return picked;
}

// taskSpecs: [{ cat: 'cricket', mode: 'new' | 'rework', n: 10 }]. fresh: add pointers to recent films and trending pages.
export async function planRun({ root, runId, taskSpecs, concurrency = 3, today, seedsPaths = [], fresh = false }) {
  const categories = await loadCategories(root);
  const byId = Object.fromEntries(categories.map((c) => [c.id, c]));
  // Seeds from every file given, in order: earlier files are offered first.
  const seeds = [];
  for (const file of seedsPaths) seeds.push(...(await readJSON(file)).seeds);
  const history = await seedHistory(root);
  const taken = new Set();
  const canaries = (await readJSON(path.join(root, 'pipeline/canaries.json'))).canaries;
  const sources = await readJSON(path.join(root, 'pipeline/sources.json'), { general: [], avoid: [], byTopic: {} });
  const tasks = [];
  for (const [index, spec] of taskSpecs.entries()) {
    const cat = byId[spec.cat];
    if (!cat) throw new Error(`unknown category "${spec.cat}"`);
    const bank = await loadBankFile(root, cat);
    const live = bank.questions.filter(isLive);
    const liveByTier = {};
    for (const q of live) liveByTier[q.tier] = (liveByTier[q.tier] || 0) + 1;
    const taskSeeds = spec.mode === 'rework'
      ? pickSeeds(seeds, cat.id, history, taken, spec.n + 4)
          .map((s) => ({ seedId: s.seedId, prompt: s.prompt, answer: s.answer, note: s.note, hint: s.hint, level: s.level }))
      : [];
    tasks.push({
      id: `${cat.code}-${index + 1}`,
      index,
      mode: spec.mode,
      n: spec.n,
      want: spreadTiers(spec.n, liveByTier),
      cat: { id: cat.id, code: cat.code, name: cat.name, subtitle: cat.subtitle, blurb: cat.blurb, rules: cat.rules, formats: cat.formats },
      avoidAnswers: live.map((q) => q.a),
      avoidSubjects: live.flatMap((q) => (q.subjects || []).map((s) => `${s}|${q.angle || ''}`)),
      fresh: fresh ? await freshFor(cat, today) : [],
      seeds: taskSeeds,
      sources: { good: (sources.byTopic[cat.id] || []).concat(sources.general || []), avoid: sources.avoid || [] },
    });
  }
  const args = { runId, today, ua: UA, root, concurrency, tasks, canaries };
  await mkdir(rawDir(root, runId), { recursive: true });
  await writeFile(path.join(rawDir(root, runId), 'workflow-args.json'), stableJSON(args));
  // A copy of the workflow with this run's arguments built in, so it can be launched by path (scriptPath) without
  // pasting the arguments.
  const workflow = await readFile(path.join(root, '.claude/workflows/grow-bank.js'), 'utf8');
  const parts = workflow.split('const RUN = args;');
  if (parts.length !== 2) throw new Error('.claude/workflows/grow-bank.js must contain "const RUN = args;" exactly once');
  await writeFile(path.join(rawDir(root, runId), 'grow-bank.run.js'), parts[0] + `const RUN = ${JSON.stringify(args)};` + parts[1]);
  const summary = {
    runId,
    planned: today,
    tasks: tasks.map((t) => ({ id: t.id, category: t.cat.id, mode: t.mode, questions: t.n, tiers: t.want, seeds: t.seeds.length, alreadyInBank: t.avoidAnswers.length })),
  };
  await writeFile(path.join(rawDir(root, runId), 'plan.json'), stableJSON(summary));
  return { args, summary };
}

// Reads a workflow journal: label -> agent result.
export function readJournal(text) {
  const labelOf = {};
  const results = {};
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch (err) {
      continue;
    }
    if (entry.type === 'started' && entry.agentId) labelOf[entry.agentId] = entry.label;
    if (entry.type === 'result' && entry.agentId) results[entry.agentId] = entry.result;
  }
  const byLabel = {};
  for (const [agentId, result] of Object.entries(results)) {
    const label = labelOf[agentId];
    if (!label) continue;
    byLabel[label] = typeof result === 'string' ? safeParse(result) : result;
  }
  return byLabel;
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch (err) {
    return null;
  }
}

function findItem(byLabel, label, key) {
  const out = byLabel[label];
  return out && Array.isArray(out.items) ? out.items.find((x) => x.key === key) : undefined;
}

// A bank record from a checked item. pipeline: 'grow-bank' (agents that research) or 'bulk' (one-step agents working
// from code-built packs), so each record says which pipeline checked it.
export function toRecord(item, { cat, tier, runId, today, stage, pipeline = 'grow-bank' }) {
  return {
    cat,
    tier,
    format: item.format,
    q: item.q,
    a: item.a,
    alt: item.alt || [],
    options: item.options || [],
    hint: item.hint,
    note: item.note,
    subjects: item.subjects || [],
    angle: item.angle || '',
    industry: item.industry || undefined,
    time: item.time || { kind: 'stable' },
    origin: item.seedId ? 'reworked' : 'new',
    facts: (item.facts || []).map((f) => ({ field: f.field, claim: f.claim, url: f.url, rev: f.rev || undefined, quote: f.quote })),
    verify: {
      status: 'checked',
      run: runId,
      date: today,
      pipeline,
      checks: { pre: 'pass', blind: 'pass', fact: 'pass', quality: 'pass', quotes: 'pending' },
      stage,
      checksum: checksum(item),
    },
  };
}

// result: the workflow's return value. journalText: the run's journal.jsonl. A bulk run's writers cite their packs
// (.runs-raw/<run>/packs.json, by task id), so their items are converted with the workflow's own toItem first, and the
// current code checks run again on each one: an item that fails them (a run made before a check was tightened) is
// filed as rejected, never ingested.
export async function ingestRun({ root, runId, result, journalText, today }) {
  const byLabel = readJournal(journalText);
  const packs = await readJSON(path.join(rawDir(root, runId), 'packs.json'), null);
  const codeProblems = new Map();
  if (packs) {
    for (const [label, out] of Object.entries(byLabel)) {
      const taskId = label.startsWith('write ') ? label.slice(6) : null;
      if (!taskId || !packs[taskId] || !out || !Array.isArray(out.items)) continue;
      const items = keyed(out.items, taskId);
      for (const raw of items) {
        const found = bulkChecks(raw, packs[taskId]);
        if (found.length) codeProblems.set(`${label}|${raw.key}`, found.map((p) => `${p.code}: ${p.text}`));
      }
      out.items = items.map((raw) => toItem(raw, packs[taskId]));
    }
  }
  const pipeline = packs ? 'bulk' : 'grow-bank';
  const canaries = (await readJSON(path.join(root, 'pipeline/canaries.json'))).canaries;
  const canaryQuestions = new Set(canaries.map((c) => normText(c.item.q)));
  const accepted = [];
  const problems = [];
  const outcome = { runId, tasks: [] };
  const seedOutcomes = { runId, used: [], skipped: [] };
  for (const task of result.tasks || []) {
    const taskOut = { id: task.id, cat: task.cat, accepted: [], rejected: [], dropped: task.dropped || [], skipped: task.skipped || [], canaries: task.canaries };
    for (const a of task.accepted || []) {
      const item = findItem(byLabel, a.label, a.key);
      if (!item) {
        problems.push(`${a.key}: not found in the journal output of "${a.label}"`);
        continue;
      }
      if (checksum(item) !== a.checksum) {
        problems.push(`${a.key}: the journal text does not match what the checkers accepted`);
        continue;
      }
      if (/^canary-/.test(item.key) || canaryQuestions.has(normText(item.q))) {
        problems.push(`${a.key}: matches a planted error and is never ingested`);
        continue;
      }
      const failed = codeProblems.get(`${a.label}|${a.key}`);
      if (failed) {
        problems.push(`${a.key}: fails the current bulk code checks (${failed.join('; ')})`);
        taskOut.rejected.push({ key: a.key, reasons: failed, q: item.q, a: item.a });
        continue;
      }
      const record = toRecord(item, { cat: task.cat, tier: a.tier, runId, today, stage: a.stage, pipeline });
      accepted.push(record);
      if (item.seedId) seedOutcomes.used.push(item.seedId);
      taskOut.accepted.push({ key: a.key, q: item.q, a: item.a });
    }
    for (const r of task.rejected || []) {
      const label = r.stage === 'recheck' ? `repair ${task.id}` : `write ${task.id}`;
      const item = findItem(byLabel, label, r.key) || findItem(byLabel, `write ${task.id}`, r.key);
      taskOut.rejected.push({ key: r.key, reasons: r.reasons, q: item ? item.q : '', a: item ? item.a : '' });
    }
    for (const s of task.skipped || []) {
      if (s.ref || s.seedId) seedOutcomes.skipped.push({ seedId: s.ref || s.seedId, cat: task.cat, why: s.why || '' });
    }
    outcome.tasks.push(taskOut);
  }
  const dir = rawDir(root, runId);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'accepted.json'), stableJSON({ runId, records: accepted }));
  await writeFile(path.join(dir, 'outcome.json'), stableJSON(outcome));
  await writeFile(path.join(dir, 'seed-outcomes.json'), stableJSON(seedOutcomes));
  return { accepted: accepted.length, problems };
}

function reasonCode(reason) {
  const r = reason.toLowerCase();
  if (r.includes('topic')) return 'wrong-topic';
  if (r.includes('tier')) return 'tier';
  if (r.includes('hint')) return 'hint';
  if (r.includes('ambiguous') || r.includes('only correct') || r.includes('blind solver')) return 'ambiguous-or-wrong';
  if (r.includes('fact check failed')) return 'fact-wrong';
  if (r.includes('fact check')) return 'fact-unsupported';
  if (r.includes('family')) return 'family-safety';
  if (r.includes('set aside')) return 'batch-set-aside';
  if (r.includes('quote')) return 'quote-missing';
  return 'other';
}

// Two records are the same question when their full text (emoji and symbols included) and answer match. normText
// alone drops emoji, which made every emoji puzzle look like "name the hindi film".
export function sameQuestion(rec) {
  return String(rec.q || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim() + '|' + normText(rec.a);
}

// True when a question repeats one already in the bank under another topic: the same answer, and at least half of
// the words of the two questions shared. The game never shows both in one game, but a regular player would meet the
// same question twice under different topics.
export function nearDuplicate(rec, others) {
  const words = (s) => new Set(normText(s).split(' ').filter((w) => w.length > 2));
  const mine = words(rec.q);
  const ans = normText(rec.a);
  return others.some((o) => {
    if (o.cat === rec.cat || normText(o.a) !== ans) return false;
    const theirs = words(o.q);
    let shared = 0;
    for (const w of mine) if (theirs.has(w)) shared += 1;
    return shared / Math.max(1, mine.size + theirs.size - shared) >= 0.5;
  });
}

// Moves verified records into bank/, writes the run report and the run log row.
export async function mergeRun({ root, runId, today }) {
  const dir = rawDir(root, runId);
  const { records } = await readJSON(path.join(dir, 'accepted.json'));
  const outcome = await readJSON(path.join(dir, 'outcome.json'));
  const categories = await loadCategories(root);
  const byId = Object.fromEntries(categories.map((c) => [c.id, c]));
  const banks = {};
  const added = [];
  const quoteFailures = [];
  const nearDuplicates = [];
  // Every question already in the bank, in any topic, for the cross-topic duplicate check.
  const everyone = [];
  for (const cat of categories) everyone.push(...(await loadBankFile(root, cat)).questions);
  for (const rec of records) {
    if (rec.verify.status !== 'verified') {
      quoteFailures.push(rec);
      continue;
    }
    const cat = byId[rec.cat];
    if (!banks[cat.id]) banks[cat.id] = await loadBankFile(root, cat);
    const bank = banks[cat.id];
    const known = new Set(bank.questions.map(sameQuestion));
    if (known.has(sameQuestion(rec))) continue;
    if (nearDuplicate(rec, everyone.concat(added))) {
      nearDuplicates.push(rec);
      continue;
    }
    const id = `${cat.code}-${String(bank.next).padStart(4, '0')}`;
    bank.next += 1;
    const question = Object.assign({ id }, rec, { added: today, batch: runId });
    delete question.verify.checksum;
    question.verify.hash = verifyHash(question);
    bank.questions.push(question);
    added.push(question);
  }
  await mkdir(path.join(root, 'bank'), { recursive: true });
  for (const [catId, bank] of Object.entries(banks)) await writeFile(path.join(root, 'bank', `${catId}.json`), stableJSON(bank));

  // Rejected questions are recorded only as fingerprints and reason codes: no unverified text reaches the public repo.
  const indexFile = path.join(root, 'bank/rejected-index.json');
  const index = await readJSON(indexFile, { about: 'Fingerprints of rejected candidates (no text), so later runs do not retry them.', entries: [] });
  const rejectedRows = [];
  for (const t of outcome.tasks) {
    for (const r of t.rejected) {
      const codes = Array.from(new Set(r.reasons.map(reasonCode)));
      index.entries.push({ fp: cyrb53(normText(r.q) + '|' + normText(r.a)), cat: t.cat, run: runId, codes });
      rejectedRows.push({ task: t.id, codes });
    }
  }
  for (const rec of quoteFailures) {
    index.entries.push({ fp: cyrb53(normText(rec.q) + '|' + normText(rec.a)), cat: rec.cat, run: runId, codes: ['quote-missing'] });
  }
  await writeFile(indexFile, stableJSON(index));

  const totals = { written: 0, dropped: 0, accepted: added.length, rejected: rejectedRows.length + quoteFailures.length, repaired: records.filter((r) => r.verify.stage === 'repair' && r.verify.status === 'verified').length, planted: 0, caught: 0 };
  const lines = [`# Run ${runId}`, '', `Merged ${today}. Accepted questions are in \`bank/\`; rejected candidates are listed by reason only.`, ''];
  lines.push('| Task | Topic | Accepted | Rejected | Dropped by prechecks | Skipped | Planted errors caught |', '|---|---|---|---|---|---|---|');
  for (const t of outcome.tasks) {
    const acc = added.filter((q) => q.cat === t.cat).length;
    totals.dropped += t.dropped.length;
    totals.planted += (t.canaries && t.canaries.planted) || 0;
    totals.caught += (t.canaries && t.canaries.caught) || 0;
    lines.push(`| ${t.id} | ${t.cat} | ${acc} | ${t.rejected.length} | ${t.dropped.length} | ${t.skipped.length} | ${t.canaries ? `${t.canaries.caught} of ${t.canaries.planted}` : 'n/a'} |`);
  }
  totals.written = totals.accepted + totals.rejected + totals.dropped;
  const codeCounts = {};
  for (const row of rejectedRows) for (const c of row.codes) codeCounts[c] = (codeCounts[c] || 0) + 1;
  if (quoteFailures.length) codeCounts['quote-missing'] = (codeCounts['quote-missing'] || 0) + quoteFailures.length;
  lines.push('', '## Rejection reasons', '');
  if (Object.keys(codeCounts).length) for (const [c, n] of Object.entries(codeCounts).sort((x, y) => y[1] - x[1])) lines.push(`- ${c}: ${n}`);
  else lines.push('- none');
  lines.push('', '## Added', '');
  for (const q of added) lines.push(`- \`${q.id}\` (tier ${q.tier}) ${q.q} **${q.a}**`);
  if (!added.length) lines.push('- none');
  await writeFile(path.join(dir, 'report.md'), lines.join('\n') + '\n');
  const topics = Array.from(new Set(outcome.tasks.map((t) => t.cat))).join(', ');
  const log = path.join(root, '.runs-raw', 'QUESTION_RUNS.md');
  const header = '# Question runs\n\nOne row per run. The full report for each run is in `<run-id>/report.md` next to this file.\n\n' +
    '| Run | Date | Categories | Candidates | Accepted | Repaired | Rejected | Planted errors caught | Report |\n|---|---|---|---|---|---|---|---|---|\n';
  const existing = await readFile(log, 'utf8').catch(() => '');
  await writeFile(log, (existing || header) +
    `| ${runId} | ${today} | ${topics} | ${totals.written} | ${totals.accepted} | ${totals.repaired} | ${totals.rejected} | ${totals.caught} of ${totals.planted} | [report](${runId}/report.md) |\n`);
  return { added: added.length, quoteFailures: quoteFailures.length, nearDuplicates: nearDuplicates.map((r) => `${r.cat}: ${r.q}`), totals };
}

export { UA };
