#!/usr/bin/env node
// Token cost of a workflow run, read from its agents' transcripts. Each API call is counted once: a transcript writes
// one line per content block and repeats the call's usage on every line, so summing lines counts most calls two to
// seven times (wave 4: 309M by lines, 131M by call).
//
//   node tools/run-cost.mjs --dir <workflow transcript dir> [--result <result.json>] [--accepted <n>]
//
// The transcript dir is the one the workflow prints when it starts (.../subagents/workflows/<run id>/). An agent's role
// is the first word of its label (write, blind, check, fact, quality, repair). Start-up is the first call's input: the
// fixed system prompt, tools and instructions every agent pays before its own prompt.

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tokensIn = (u) => (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);

// One agent's calls in order, each counted once by message id.
export function agentCalls(jsonlText) {
  const seen = new Set();
  const calls = [];
  for (const line of jsonlText.split('\n')) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch (err) {
      continue;
    }
    const m = entry.type === 'assistant' && entry.message;
    if (!m || !m.usage || !m.id || m.model === '<synthetic>' || seen.has(m.id)) continue;
    seen.add(m.id);
    calls.push({
      input: m.usage.input_tokens || 0,
      cacheRead: m.usage.cache_read_input_tokens || 0,
      cacheWrite: m.usage.cache_creation_input_tokens || 0,
      output: m.usage.output_tokens || 0,
      startUp: tokensIn(m.usage),
    });
  }
  return calls;
}

// Raw sum over every assistant line, as a naive count would do; reported only to show the difference.
function rawSum(jsonlText) {
  let sum = 0;
  for (const line of jsonlText.split('\n')) {
    if (!line.includes('"usage"')) continue;
    try {
      const m = JSON.parse(line).message;
      if (m && m.usage) sum += tokensIn(m.usage) + (m.usage.output_tokens || 0);
    } catch (err) {
      // a torn last line while a run is still writing
    }
  }
  return sum;
}

export async function runCost(dir) {
  const names = (await readdir(dir)).filter((n) => /^agent-.*\.jsonl$/.test(n)).sort();
  const agents = [];
  let raw = 0;
  for (const name of names) {
    const text = await readFile(path.join(dir, name), 'utf8');
    let label = name;
    try {
      label = JSON.parse(await readFile(path.join(dir, name.replace(/\.jsonl$/, '.meta.json')), 'utf8')).description || name;
    } catch (err) {
      // an agent without a meta file keeps its file name as its label
    }
    const calls = agentCalls(text);
    raw += rawSum(text);
    const sum = (k) => calls.reduce((n, c) => n + c[k], 0);
    agents.push({
      label,
      role: label.split(' ')[0],
      calls: calls.length,
      startUp: calls.length ? calls[0].startUp : 0,
      input: sum('input'),
      cacheRead: sum('cacheRead'),
      cacheWrite: sum('cacheWrite'),
      output: sum('output'),
    });
  }
  for (const a of agents) a.total = a.input + a.cacheRead + a.cacheWrite + a.output;
  const roles = {};
  for (const a of agents) {
    const r = roles[a.role] || (roles[a.role] = { agents: 0, calls: 0, startUps: [], input: 0, cacheRead: 0, cacheWrite: 0, output: 0, total: 0 });
    r.agents += 1;
    r.calls += a.calls;
    if (a.calls) r.startUps.push(a.startUp);
    for (const k of ['input', 'cacheRead', 'cacheWrite', 'output', 'total']) r[k] += a[k];
  }
  const total = agents.reduce((n, a) => n + a.total, 0);
  const cacheRead = agents.reduce((n, a) => n + a.cacheRead, 0);
  return { agents, roles, total, cacheRead, raw, calls: agents.reduce((n, a) => n + a.calls, 0) };
}

export function fmt(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k';
  return String(Math.round(n));
}

function median(list) {
  if (!list.length) return 0;
  const s = list.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : null;
}

async function main() {
  const dir = arg('--dir');
  if (!dir) {
    console.error('Usage: node tools/run-cost.mjs --dir <workflow transcript dir> [--result <result.json>] [--accepted <n>]');
    process.exit(2);
  }
  const cost = await runCost(dir);
  const rows = [['role', 'agents', 'calls', 'calls/agent', 'start-up', 'cache read', 'cache write', 'input', 'output', 'total', 'per agent']];
  for (const [role, r] of Object.entries(cost.roles).sort((a, b) => b[1].total - a[1].total)) {
    rows.push([role, r.agents, r.calls, (r.calls / r.agents).toFixed(1), fmt(median(r.startUps)), fmt(r.cacheRead), fmt(r.cacheWrite), fmt(r.input), fmt(r.output), fmt(r.total), fmt(r.total / r.agents)]);
  }
  const widths = rows[0].map((_, i) => Math.max(...rows.map((row) => String(row[i]).length)));
  for (const row of rows) console.log(row.map((v, i) => String(v).padStart(i ? widths[i] : 0).padEnd(i ? 0 : widths[i])).join('  '));
  console.log(`\n${cost.agents.length} agents, ${cost.calls} API calls, ${fmt(cost.total)} tokens (cache reads ${fmt(cost.cacheRead)}). ` +
    `A sum over transcript lines would say ${fmt(cost.raw)} (${(cost.raw / Math.max(1, cost.total)).toFixed(2)}x).`);
  let accepted = arg('--accepted') ? Number(arg('--accepted')) : null;
  if (accepted === null && arg('--result')) {
    const result = JSON.parse(await readFile(arg('--result'), 'utf8'));
    accepted = result.tasks.reduce((n, t) => n + t.accepted.length, 0);
  }
  if (accepted) {
    console.log(`${accepted} accepted: ${fmt(cost.total / accepted)} tokens per accepted question ` +
      `(${fmt((cost.total - cost.cacheRead) / accepted)} without cache reads).`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.stack || err);
    process.exit(1);
  });
}
