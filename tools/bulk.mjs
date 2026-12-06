#!/usr/bin/env node
// Plans a bulk question run (request #27): for each topic, takes its next unused subjects (tools/subjects.mjs, ranked
// by page views), builds their packs, and writes the run's workflow with everything built in, ready to launch by path.
//
//   node tools/bulk.mjs plan --run <id> --topic <topic>:<n> [--topic ...] [--per-writer 16] [--subjects 5]
//     [--concurrency 5] [--check-size 20] [--blind-size 40] [--agent-type Explore] [--today YYYY-MM-DD]
// Writes .runs-raw/<id>/plan.json, packs.json (the packs by writer task, for ingest) and bulk.run.js. Launch with
// Workflow({ scriptPath: "<repo>/.runs-raw/<id>/bulk.run.js" }).

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSubjects, subjectSources } from './subjects.mjs';
import { packFor } from './lib/packs.mjs';
import { spreadTiers, rawDir } from './lib/runs.mjs';
import { isLive } from './lib/question.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The inline workflow script limit is 512 KB; a run file over this is split into smaller runs.
const MAX_RUN_BYTES = 500 * 1024;

async function readJSON(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    if (fallback !== undefined && err.code === 'ENOENT') return fallback;
    throw err;
  }
}

// Wikidata ids already used as subjects: by questions in the bank and by earlier bulk runs' packs.
async function usedSubjects() {
  const used = new Set();
  for (const name of await readdir(path.join(ROOT, 'bank'))) {
    if (!name.endsWith('.json') || name === 'rejected-index.json' || name === 'retired.json') continue;
    const bank = await readJSON(path.join(ROOT, 'bank', name));
    for (const q of bank.questions || []) for (const s of q.subjects || []) if (/^wd:Q\d+$/.test(s)) used.add(s.slice(3));
  }
  let runs = [];
  try {
    runs = (await readdir(path.join(ROOT, '.runs-raw'), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  for (const run of runs) {
    const packs = await readJSON(path.join(ROOT, '.runs-raw', run, 'packs.json'), null);
    if (!packs) continue;
    for (const list of Object.values(packs)) for (const p of list) if (p.qid) used.add(p.qid);
  }
  return used;
}

export async function planBulk({ runId, specs, perWriter = 16, subjectsPerWriter = 5, concurrency = 5, checkSize = 20, blindSize = 40, agentType = null, today }) {
  const categories = (await readJSON(path.join(ROOT, 'data/categories.json'))).categories;
  const sources = await subjectSources();
  const canaries = (await readJSON(path.join(ROOT, 'pipeline/canaries.json'))).canaries;
  const used = await usedSubjects();
  const topics = [];
  const packsByTask = {};
  for (const spec of specs) {
    const cat = categories.find((c) => c.id === spec.topic);
    if (!cat) throw new Error(`unknown topic "${spec.topic}"`);
    if (!sources[cat.id]) throw new Error(`pipeline/subjects.json has no entry for "${cat.id}"`);
    const bank = await readJSON(path.join(ROOT, 'bank', `${cat.id}.json`), { questions: [] });
    const live = bank.questions.filter(isLive);
    const byTier = {};
    for (const q of live) byTier[q.tier] = (byTier[q.tier] || 0) + 1;
    const list = await buildSubjects(cat.id);
    const queue = list.subjects.filter((s) => !used.has(s.qid));
    const writers = Math.max(1, Math.ceil(spec.n / perWriter));
    const tasks = [];
    let next = 1;
    for (let w = 0; w < writers; w += 1) {
      const n = Math.round(spec.n / writers);
      const packs = [];
      while (packs.length < subjectsPerWriter && queue.length) {
        const subject = queue.shift();
        const pack = await packFor(subject, { props: sources[cat.id].props || [], leadMatch: sources[cat.id].leadMatch || null });
        if (!pack) continue;
        used.add(subject.qid);
        packs.push(Object.assign({ id: `S${next}` }, pack));
        next += 1;
      }
      if (!packs.length) break;
      const want = spreadTiers(n, byTier);
      for (const t of Object.keys(want)) byTier[t] = (byTier[t] || 0) + want[t];
      const id = `${cat.code}-${w + 1}`;
      tasks.push({ id, n, want, packs });
      packsByTask[id] = packs;
    }
    if (!tasks.length) throw new Error(`${cat.id}: no unused subjects left with enough text`);
    topics.push({
      code: cat.code,
      cat: { id: cat.id, code: cat.code, name: cat.name, subtitle: cat.subtitle, blurb: cat.blurb, rules: cat.rules, formats: cat.formats, industry: cat.industry || null },
      avoidAnswers: live.map((q) => q.a),
      avoidSubjects: live.flatMap((q) => (q.subjects || []).map((s) => `${s}|${q.angle || ''}`)),
      tasks,
    });
  }
  const run = { runId, today, concurrency, effort: { write: 'high', blind: 'medium', check: 'max' }, agentType, checkSize, blindSize, canaries, topics };
  const workflow = await readFile(path.join(ROOT, '.claude/workflows/bulk.js'), 'utf8');
  const parts = workflow.split('const RUN = args;');
  if (parts.length !== 2) throw new Error('.claude/workflows/bulk.js must contain "const RUN = args;" exactly once');
  const script = parts[0] + `const RUN = ${JSON.stringify(run)};` + parts[1];
  if (Buffer.byteLength(script) > MAX_RUN_BYTES) {
    throw new Error(`the run file would be ${(Buffer.byteLength(script) / 1024).toFixed(0)} KB, over ${MAX_RUN_BYTES / 1024} KB: plan fewer questions per run`);
  }
  const dir = rawDir(ROOT, runId);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'packs.json'), JSON.stringify(packsByTask, null, 2) + '\n');
  await writeFile(path.join(dir, 'bulk.run.js'), script);
  const summary = {
    runId,
    planned: today,
    pipeline: 'bulk',
    sizeKB: Math.round(Buffer.byteLength(script) / 1024),
    topics: topics.map((t) => ({
      topic: t.cat.id,
      tasks: t.tasks.map((k) => ({ id: k.id, questions: k.n, tiers: k.want, subjects: k.packs.map((p) => p.title) })),
      alreadyInBank: t.avoidAnswers.length,
    })),
  };
  await writeFile(path.join(dir, 'plan.json'), JSON.stringify(summary, null, 2) + '\n');
  return summary;
}

function args() {
  const out = { specs: [] };
  const argv = process.argv.slice(3);
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === '--topic') {
      const [topic, n] = value.split(':');
      out.specs.push({ topic, n: Number(n) || 40 });
      i += 1;
    } else if (flag.startsWith('--')) {
      out[flag.slice(2).replace(/-([a-z])/g, (m, c) => c.toUpperCase())] = value;
      i += 1;
    }
  }
  return out;
}

async function main() {
  if (process.argv[2] !== 'plan') {
    console.error('Usage: node tools/bulk.mjs plan --run <id> --topic <topic>:<n> [--topic ...] [--per-writer 16] [--subjects 5] [--concurrency 5] [--check-size 20] [--blind-size 40] [--agent-type Explore]');
    process.exit(2);
  }
  const a = args();
  if (!a.run || !a.specs.length) {
    console.error('plan needs --run <id> and at least one --topic <topic>:<n>');
    process.exit(2);
  }
  const summary = await planBulk({
    runId: a.run,
    specs: a.specs,
    perWriter: Number(a.perWriter) || 16,
    subjectsPerWriter: Number(a.subjects) || 5,
    concurrency: Number(a.concurrency) || 5,
    checkSize: Number(a.checkSize) || 20,
    blindSize: Number(a.blindSize) || 40,
    agentType: a.agentType || null,
    today: a.today || new Date().toISOString().slice(0, 10),
  });
  for (const t of summary.topics) {
    console.log(`${t.topic}: ${t.tasks.length} writer(s), ${t.tasks.reduce((n, k) => n + k.questions, 0)} questions, ${t.tasks.reduce((n, k) => n + k.subjects.length, 0)} subjects`);
    for (const k of t.tasks) console.log(`  ${k.id}: ${k.subjects.join('; ')}`);
  }
  console.log(`Wrote .runs-raw/${summary.runId}/bulk.run.js (${summary.sizeKB} KB). Launch it by path with the Workflow tool.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.stack || err);
    process.exit(1);
  });
}
