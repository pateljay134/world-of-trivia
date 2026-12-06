#!/usr/bin/env node
// Replays a question run's workflow script against the agent results saved in the workflow's journal, so a run that
// stopped partway keeps every question that finished all its checks. No agent runs again: each agent() call gets the
// result the journal holds for its label, released in the order the live run received them.
//
//   node tools/replay.mjs --run <id> --journal <journal.jsonl> [--expect <result.json>] [--out <result.json>] [--verbose]
//
// The run's script is .runs-raw/<id>/grow-bank.run.js, or bulk.run.js for a bulk run.
//
// A check batch (labels "<role> <task> <round> ...") with any agent that never returned replays as if none of its
// agents returned. The script then rejects the batch's items without counting its planted errors, and this tool moves
// those items to `replay.notRechecked`, so merge does not file them as rejected for a reason that never happened.

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const CHECK_ROLES = new Set(['blind', 'fact', 'quality']);
// What the scripts say when a batch's agents return nothing twice: grow-bank's blind solver
// (grow-bank.template.js:364), and bulk's blind solver or checker (bulk.template.js).
const NOTHING_TWICE = ['the blind solver returned nothing twice', 'the checker returned nothing twice'];

// Results by label, labels in the order their results arrived, and labels of agents that started but never returned.
export function parseJournal(text) {
  const started = [];
  const done = new Map();
  const arrival = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const entry = JSON.parse(line);
    const id = entry.agentId || entry.key;
    if (entry.type === 'started') started.push({ id, label: entry.label });
    if (entry.type === 'result') {
      done.set(id, entry.result);
      arrival.push(id);
    }
  }
  const labelById = new Map(started.map((s) => [s.id, s.label]));
  const results = new Map();
  for (const [id, result] of done) if (labelById.has(id)) results.set(labelById.get(id), result);
  const order = arrival.filter((id) => labelById.has(id)).map((id) => labelById.get(id));
  const missing = started.filter((s) => !done.has(s.id)).map((s) => s.label);
  return { results, order, missing };
}

// "fact fes-8 b 1 retry" -> "fes-8 b" (grow-bank); "check guj 2 retry" -> "check guj 2" (bulk); writer and repair
// labels belong to no batch.
export function batchOf(label) {
  const words = String(label || '').split(' ');
  if (CHECK_ROLES.has(words[0]) && words.length >= 3 && /^[a-z]$/.test(words[2])) return `${words[1]} ${words[2]}`;
  // bulk: "check fes 2", its halves "check fes 2.1" and "check fes 2.2", and their retries form one batch
  if ((words[0] === 'check' || words[0] === 'blind') && /^\d+(\.\d+)?$/.test(words[2] || '')) return `${words[0]} ${words[1]} ${words[2].split('.')[0]}`;
  return null;
}

// The workflow body without its `export const meta = {...}` block, which ends at the first line that is just "}".
export function scriptBody(text) {
  const lines = text.split('\n');
  if (!lines[0].startsWith('export const meta = {')) throw new Error('the script does not start with `export const meta = {`');
  const end = lines.findIndex((line, i) => i > 0 && line === '}');
  if (end < 0) throw new Error('the meta block never closes');
  return lines.slice(end + 1).join('\n');
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

export async function replay({ scriptText, journalText, verbose = false }) {
  const journal = parseJournal(journalText);
  const setAside = new Set(journal.missing.map(batchOf).filter(Boolean));
  const results = new Map(Array.from(journal.results).filter(([label]) => !setAside.has(batchOf(label))));
  const order = journal.order.filter((label) => results.has(label));
  const logs = [];
  const pending = new Map();
  const unused = [];

  const agent = (prompt, opts) => new Promise((resolve, reject) => {
    const label = opts && opts.label;
    if (pending.has(label)) reject(new Error(`two agents in flight with the label "${label}"`));
    else pending.set(label, resolve);
  });
  const release = (label, value) => {
    const resolve = pending.get(label);
    pending.delete(label);
    resolve(value === null ? null : structuredClone(value));
  };
  const pipeline = (items, ...stages) => Promise.all(items.map(async (item, index) => {
    let value = item;
    try {
      for (const stage of stages) value = await stage(value, item, index);
      return value;
    } catch (err) {
      logs.push(`stage threw: ${err.message}`);
      return null;
    }
  }));
  const parallel = (thunks) => Promise.all(thunks.map(async (thunk) => {
    try {
      return await thunk();
    } catch (err) {
      logs.push(`parallel task threw: ${err.message}`);
      return null;
    }
  }));
  const log = (message) => {
    logs.push(String(message));
    if (verbose) console.log(`  log: ${message}`);
  };
  const budget = { total: null, spent: () => 0, remaining: () => Infinity };

  const run = new AsyncFunction('agent', 'pipeline', 'parallel', 'phase', 'log', 'args', 'budget', scriptBody(scriptText));
  let settled = false;
  const outcome = run(agent, pipeline, parallel, () => {}, log, undefined, budget).finally(() => {
    settled = true;
  });

  // Hand out results in the order the live run received them. A label the script has not asked for within a few event
  // loop turns means the replay took another path, so that result is skipped and reported.
  for (const label of order) {
    for (let i = 0; i < 50 && !pending.has(label) && !settled; i += 1) await tick();
    if (!pending.has(label)) {
      unused.push(label);
      continue;
    }
    release(label, results.get(label));
    await tick();
  }
  // Every call still waiting never returned in the live run: answer them with nothing until the script finishes.
  const nothing = [];
  for (let idle = 0; !settled && idle < 50;) {
    await tick();
    const next = pending.keys().next();
    if (next.done) {
      idle += 1;
      continue;
    }
    idle = 0;
    nothing.push(next.value);
    release(next.value, null);
  }
  if (!settled) throw new Error('the script is still waiting on something other than an agent');
  const output = await outcome;

  const notRechecked = [];
  const stopped = (r) => (r.reasons || []).some((reason) => NOTHING_TWICE.includes(reason));
  for (const task of (output && output.tasks) || []) {
    for (const batch of setAside) {
      const words = batch.split(' ');
      if (words.length === 2) {
        // grow-bank: "<task> <round>"
        const [taskId, round] = words;
        if (taskId !== task.id) continue;
        const stage = round === 'a' ? 'check' : 'recheck';
        const reason = `the run stopped before this ${stage} finished`;
        task.rejected = task.rejected.filter((r) => {
          if (r.stage !== stage || !stopped(r)) return true;
          notRechecked.push({ task: task.id, key: r.key, reason });
          return false;
        });
      } else if (task.id.startsWith(`${words[1]}-`)) {
        // bulk: "<check|blind> <topic code> <n>"; its items were rejected as returned-nothing in that topic's tasks
        task.rejected = task.rejected.filter((r) => {
          if (!stopped(r)) return true;
          notRechecked.push({ task: task.id, key: r.key, reason: 'the run stopped before this check finished' });
          return false;
        });
      }
    }
  }
  if (journal.missing.length || notRechecked.length) {
    output.replay = {
      notReturned: journal.missing,
      setAside: Array.from(setAside),
      notRechecked,
    };
  }
  return { output, logs, unused, nothing };
}

// JSON with object keys sorted, for comparing two results whatever order their keys were written in.
export function canonical(value) {
  return JSON.stringify(value, (key, v) => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]]))
    : v));
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : null;
}

async function main() {
  const runId = arg('--run');
  const journalPath = arg('--journal');
  if (!runId || !journalPath) {
    console.error('Usage: node tools/replay.mjs --run <id> --journal <journal.jsonl> [--expect <result.json>] [--out <result.json>] [--verbose]');
    process.exit(2);
  }
  const dir = path.join(ROOT, '.runs-raw', runId);
  const scriptText = await readFile(path.join(dir, 'grow-bank.run.js'), 'utf8').catch(() => readFile(path.join(dir, 'bulk.run.js'), 'utf8'));
  const journalText = await readFile(journalPath, 'utf8');
  const { output, logs, unused, nothing } = await replay({ scriptText, journalText, verbose: process.argv.includes('--verbose') });

  let planted = 0;
  let caught = 0;
  for (const t of output.tasks) {
    planted += t.canaries.planted;
    caught += t.canaries.caught;
    console.log(`${t.id} ${t.cat}: ${t.accepted.length} accepted, ${t.rejected.length} rejected, ${t.dropped.length} dropped, planted errors caught ${t.canaries.caught} of ${t.canaries.planted}`);
  }
  console.log(`${output.tasks.length} tasks, ${output.tasks.reduce((n, t) => n + t.accepted.length, 0)} accepted, planted errors caught ${caught} of ${planted}`);
  if (output.replay) {
    console.log(`never returned: ${output.replay.notReturned.join(', ') || 'none'}`);
    console.log(`batches replayed as not returned: ${output.replay.setAside.join(', ') || 'none'}`);
    for (const r of output.replay.notRechecked) console.log(`not rechecked: ${r.key} (${r.reason})`);
  }
  if (unused.length) console.log(`journal results the replay never asked for: ${unused.join(', ')}`);
  if (nothing.length) console.log(`answered with nothing: ${nothing.join(', ')}`);
  for (const line of logs.filter((l) => /threw|set aside|nothing twice|without a result/.test(l))) console.log(`script: ${line}`);

  const expectPath = arg('--expect');
  if (expectPath) {
    const expected = JSON.parse(await readFile(expectPath, 'utf8'));
    const got = { runId: output.runId, tasks: output.tasks };
    const want = { runId: expected.runId, tasks: expected.tasks };
    if (canonical(got) !== canonical(want)) {
      const ids = new Set(want.tasks.map((t) => t.id).concat(got.tasks.map((t) => t.id)));
      for (const id of ids) {
        const a = got.tasks.find((t) => t.id === id);
        const b = want.tasks.find((t) => t.id === id);
        if (canonical(a) !== canonical(b)) {
          console.error(`DIFFERS: task ${id} does not match ${expectPath}`);
          break;
        }
      }
      process.exit(1);
    }
    console.log(`MATCHES ${expectPath}`);
  }
  const outPath = arg('--out');
  if (outPath) {
    await writeFile(outPath, JSON.stringify(output, null, 2) + '\n');
    console.log(`wrote ${outPath}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.stack || err);
    process.exit(1);
  });
}
