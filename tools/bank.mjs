#!/usr/bin/env node
// Question bank and data tool.
//
//   node tools/bank.mjs validate [--strict]   check data/ and bank/ (strict also checks generated files are fresh)
//   node tools/bank.mjs pack [--check]        write data/packs/*.json, data/art.json and data/catalog.json
//   node tools/bank.mjs stats                 verified questions per category and tier
//   node tools/bank.mjs plan --run <id> --task <category>:<new|rework>:<count> [--task ...] [--seeds <file> ...] [--concurrency 3]
//   node tools/bank.mjs ingest --run <id> --journal <journal.jsonl> --result <workflow result JSON>
//   node tools/bank.mjs merge --run <id>    (after node tools/quotes.mjs --run <id>)

import { readFile, writeFile, readdir, mkdir, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { checkTheme, CONTRAST_PAIRS } from '../src/core/theme.js';
import { contrast } from '../src/core/color.js';
import { GROUPS, DOMAINS } from '../src/core/groups.js';
import { MIN_COLUMNS, MAX_COLUMNS } from '../src/core/columns.js';
import { FORMATS, TIERS, isLive, packQuestion, verifyHash } from './lib/question.mjs';
import { normText } from './lib/checks.mjs';
import { planRun, ingestRun, mergeRun } from './lib/runs.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REGIONS = ['IN', 'US', 'UK', 'GLOBAL'];

const rel = (p) => path.join(ROOT, p);
const shortHash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);
const stableJSON = (value) => JSON.stringify(value, null, 2) + '\n';

async function readText(p) {
  return readFile(rel(p), 'utf8');
}

async function readJSON(p) {
  return JSON.parse(await readText(p));
}

async function listFiles(dir, ext) {
  try {
    return (await readdir(rel(dir))).filter((f) => f.endsWith(ext)).sort();
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

export async function readArt() {
  const icons = {};
  for (const file of await listFiles('data/art', '.svg')) {
    icons[file.slice(0, -4)] = (await readText(`data/art/${file}`)).trim();
  }
  return icons;
}

export async function readThemes() {
  const themes = [];
  for (const file of await listFiles('data/themes', '.json')) themes.push(await readJSON(`data/themes/${file}`));
  return themes;
}

export async function readBank() {
  const bank = {};
  for (const file of await listFiles('bank', '.json')) {
    if (file === 'retired.json' || file === 'rejected-index.json') continue;
    bank[file.slice(0, -5)] = await readJSON(`bank/${file}`);
  }
  return bank;
}

// Everything the page downloads, as { relative path under data/: file text }.
export async function buildPack() {
  const categories = (await readJSON('data/categories.json')).categories;
  const bank = await readBank();
  const art = await readArt();
  const themes = await readThemes();
  const files = {};
  const cats = {};
  let total = 0;
  for (const cat of categories) {
    const questions = (bank[cat.id] && bank[cat.id].questions) || [];
    const live = questions.filter(isLive).sort((x, y) => (x.id < y.id ? -1 : 1));
    const tiers = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const q of live) tiers[q.tier] += 1;
    const entry = { count: live.length, tiers, files: [], hash: null, newest: null };
    if (live.length) {
      const text = stableJSON({ schema: 1, cat: cat.id, count: live.length, questions: live.map(packQuestion) });
      const file = `packs/${cat.id}.json`;
      files[file] = text;
      entry.files = [file];
      entry.hash = shortHash(text);
      entry.newest = live.reduce((max, q) => (q.added > max ? q.added : max), '');
    }
    cats[cat.id] = entry;
    total += live.length;
  }
  files['art.json'] = stableJSON({ schema: 1, icons: art });
  const shared = {
    categories: shortHash(await readText('data/categories.json')),
    editions: shortHash(await readText('data/editions.json')),
    art: shortHash(files['art.json']),
    themes: shortHash(stableJSON(themes)),
  };
  files['catalog.json'] = stableJSON({ schema: 1, preview: total === 0, total, cats, shared });
  return files;
}

// Compares generated files with what is on disk. Returns a list of stale or missing paths.
export async function staleGenerated(files) {
  const stale = [];
  for (const [file, text] of Object.entries(files)) {
    let current = null;
    try {
      current = await readText(`data/${file}`);
    } catch (err) {
      current = null;
    }
    if (current !== text) stale.push(`data/${file}`);
  }
  for (const file of await listFiles('data/packs', '.json')) {
    if (!files[`packs/${file}`]) stale.push(`data/packs/${file} (no longer has live questions)`);
  }
  return stale;
}

export async function writePack(files) {
  await mkdir(rel('data/packs'), { recursive: true });
  for (const [file, text] of Object.entries(files)) await writeFile(rel(`data/${file}`), text);
  for (const file of await listFiles('data/packs', '.json')) {
    if (!files[`packs/${file}`]) await unlink(rel(`data/packs/${file}`));
  }
}

function checkCategories(list, icons) {
  const errors = [];
  const ids = new Set();
  const codes = new Set();
  for (const c of list) {
    const where = `category "${c.id}"`;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.id || '')) errors.push(`${where}: id must be a lowercase slug`);
    if (ids.has(c.id)) errors.push(`${where}: duplicate id`);
    ids.add(c.id);
    if (!/^[a-z0-9]{3}$/.test(c.code || '')) errors.push(`${where}: code must be 3 lowercase letters or digits`);
    if (codes.has(c.code)) errors.push(`${where}: duplicate code "${c.code}"`);
    codes.add(c.code);
    for (const key of ['name', 'subtitle', 'blurb']) {
      if (typeof c[key] !== 'string' || !c[key].trim()) errors.push(`${where}: ${key} is missing`);
    }
    if (![1, 2, 3, 4, 5].includes(c.wave)) errors.push(`${where}: wave must be 1 to 5`);
    if (!DOMAINS.includes(c.domain)) errors.push(`${where}: domain must be one of ${DOMAINS.join(', ')}`);
    if (!Array.isArray(c.regions) || !c.regions.length || !c.regions.every((r) => REGIONS.includes(r))) {
      errors.push(`${where}: regions must use ${REGIONS.join(', ')}`);
    }
    if (!Array.isArray(c.formats) || !c.formats.length || !c.formats.every((f) => FORMATS.includes(f))) {
      errors.push(`${where}: formats must use ${FORMATS.join(', ')}`);
    }
    if (!icons[c.art]) errors.push(`${where}: art "${c.art}" has no file in data/art`);
    if (!/^#[0-9a-f]{6}$/i.test(c.color || '')) errors.push(`${where}: color must be #rrggbb`);
    if (!/^#[0-9a-f]{6}$/i.test(c.ink || '')) errors.push(`${where}: ink must be #rrggbb`);
    else if (contrast(c.ink, c.color) < 4.5) errors.push(`${where}: ink on color contrast is ${contrast(c.ink, c.color).toFixed(2)}, needs 4.5`);
    if (!Array.isArray(c.rules) || !c.rules.length || !c.rules.every((r) => typeof r === 'string' && r.trim())) {
      errors.push(`${where}: rules must be a non-empty list of sentences`);
    }
  }
  return errors;
}

// Sections (Jay's request #26) group topics under one picker entry and one board column: each has a slug id that is
// no topic's id, a known primary group, art, readable ink on its colour, and known topics of that group; every topic
// is in exactly one section.
function checkSections(sections, categories, icons) {
  const errors = [];
  const byId = new Map(categories.map((c) => [c.id, c]));
  const inSection = new Map();
  const ids = new Set();
  for (const s of sections) {
    const where = `section "${s.id}"`;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s.id || '')) errors.push(`${where}: id must be a lowercase slug`);
    if (ids.has(s.id)) errors.push(`${where}: duplicate id`);
    if (byId.has(s.id)) errors.push(`${where}: id is also a topic's id`);
    ids.add(s.id);
    if (typeof s.name !== 'string' || !s.name.trim()) errors.push(`${where}: name is missing`);
    if (!GROUPS.some((g) => g.id === s.group)) errors.push(`${where}: group must be one of ${GROUPS.map((g) => g.id).join(', ')}`);
    if (!icons[s.art]) errors.push(`${where}: art "${s.art}" has no file in data/art`);
    if (!/^#[0-9a-f]{6}$/i.test(s.color || '') || !/^#[0-9a-f]{6}$/i.test(s.ink || '')) errors.push(`${where}: color and ink must be #rrggbb`);
    else if (contrast(s.ink, s.color) < 4.5) errors.push(`${where}: ink on color contrast is ${contrast(s.ink, s.color).toFixed(2)}, needs 4.5`);
    if (!Array.isArray(s.topics) || !s.topics.length) errors.push(`${where}: topics must be a non-empty list`);
    for (const t of s.topics || []) {
      const cat = byId.get(t);
      if (!cat) errors.push(`${where}: unknown topic "${t}"`);
      else if (!GROUPS.some((g) => g.id === s.group && g.domains.includes(cat.domain))) errors.push(`${where}: topic "${t}" is not in group "${s.group}"`);
      if (inSection.has(t)) errors.push(`topic "${t}" is in sections "${inSection.get(t)}" and "${s.id}"`);
      inSection.set(t, s.id);
    }
  }
  for (const c of categories) if (!inSection.has(c.id)) errors.push(`topic "${c.id}" is in no section`);
  return errors;
}

// catIds: the ids a round or a final may name, topics and sections (a section becomes one pooled column).
function checkEditions(data, catIds) {
  const errors = [];
  const editionIds = new Set((data.editions || []).map((e) => e.id));
  const presetIds = new Set();
  for (const p of data.presets || []) {
    const where = `preset "${p.id}"`;
    if (presetIds.has(p.id)) errors.push(`${where}: duplicate id`);
    presetIds.add(p.id);
    if (!editionIds.has(p.edition)) errors.push(`${where}: unknown edition "${p.edition}"`);
    if (!Array.isArray(p.rounds) || p.rounds.length < 1 || p.rounds.length > 4) errors.push(`${where}: needs 1 to 4 rounds`);
    (p.rounds || []).forEach((r, i) => {
      const rw = `${where} round ${i + 1}`;
      if (!Array.isArray(r.cats) || r.cats.length < MIN_COLUMNS || r.cats.length > MAX_COLUMNS) errors.push(`${rw}: needs ${MIN_COLUMNS} to ${MAX_COLUMNS} categories`);
      else if (new Set(r.cats).size !== r.cats.length) errors.push(`${rw}: a category appears twice`);
      for (const id of r.cats || []) if (!catIds.has(id)) errors.push(`${rw}: unknown category "${id}"`);
      if (![3, 4, 5].includes(r.rows)) errors.push(`${rw}: rows must be 3, 4 or 5`);
      const [lo, hi] = r.range || [];
      if (!(TIERS.includes(lo) && TIERS.includes(hi) && lo < hi)) errors.push(`${rw}: range must be two tiers, low then high`);
      if (!(Number.isInteger(r.mult) && r.mult >= 1 && r.mult <= 5)) errors.push(`${rw}: mult must be a whole number from 1 to 5`);
      if (!(Number.isInteger(r.doubles) && r.doubles >= 0 && r.doubles <= 2)) errors.push(`${rw}: doubles must be 0, 1 or 2`);
    });
    if (!(Number.isInteger(p.teams) && p.teams >= 2 && p.teams <= 8)) errors.push(`${where}: teams must be 2 to 8`);
    if (p.final && p.final.on && p.final.cat !== 'auto' && !catIds.has(p.final.cat)) errors.push(`${where}: unknown final category "${p.final.cat}"`);
  }
  return errors;
}

function checkThemes(themes) {
  const errors = [];
  const ids = new Set();
  for (const th of themes) {
    for (const e of checkTheme(th)) errors.push(`theme "${th.id}": ${e}`);
    if (ids.has(th.id)) errors.push(`theme "${th.id}": duplicate id`);
    ids.add(th.id);
    for (const [fg, bg] of CONTRAST_PAIRS) {
      const ratio = contrast(th.tokens[fg], th.tokens[bg]);
      if (!(ratio >= 4.5)) errors.push(`theme "${th.id}": ${fg} on ${bg} contrast is ${ratio.toFixed(2)}, needs 4.5`);
    }
  }
  return errors;
}

function checkArt(icons) {
  const errors = [];
  for (const [id, svg] of Object.entries(icons)) {
    if (!/^<svg [^>]*viewBox="0 0 96 96"/.test(svg)) errors.push(`art "${id}": must start with <svg ... viewBox="0 0 96 96">`);
    if (/<script|<foreignObject|\son[a-z]+=|href=|url\(/i.test(svg)) errors.push(`art "${id}": scripts, event handlers, links and url() are not allowed`);
    const slots = svg.match(/\{\{[^}]*\}\}/g) || [];
    if (slots.some((s) => !['{{a}}', '{{b}}', '{{c}}'].includes(s))) errors.push(`art "${id}": only {{a}}, {{b}} and {{c}} colour slots are allowed`);
    if (/#[0-9a-f]{3,8}\b/i.test(svg)) errors.push(`art "${id}": use colour slots, not fixed colours, so themes can recolour it`);
  }
  if (!icons.fallback) errors.push('art: data/art/fallback.svg is required');
  return errors;
}

function checkQuestion(q, catId, strict) {
  const errors = [];
  const where = `question "${q.id}"`;
  if (q.cat !== catId) errors.push(`${where}: cat is "${q.cat}" but it sits in bank/${catId}.json`);
  if (!TIERS.includes(q.tier)) errors.push(`${where}: tier must be 1 to 5`);
  if (!FORMATS.includes(q.format)) errors.push(`${where}: unknown format "${q.format}"`);
  for (const key of ['q', 'a', 'added']) if (typeof q[key] !== 'string' || !q[key].trim()) errors.push(`${where}: ${key} is missing`);
  if (!Array.isArray(q.facts) || !q.facts.length) errors.push(`${where}: facts are missing`);
  if (strict && !q.retired) {
    if (!q.verify || q.verify.status !== 'verified') errors.push(`${where}: not verified, so it cannot be in the bank`);
    else if (q.verify.hash !== verifyHash(q)) errors.push(`${where}: text changed after verification; re-verify it`);
  }
  return errors;
}

export async function validateAll({ strict = false } = {}) {
  const errors = [];
  const categories = (await readJSON('data/categories.json')).categories || [];
  const icons = await readArt();
  errors.push(...checkArt(icons));
  errors.push(...checkCategories(categories, icons));
  const catIds = new Set(categories.map((c) => c.id));
  const sections = (await readJSON('data/categories.json')).sections || [];
  errors.push(...checkSections(sections, categories, icons));
  errors.push(...checkEditions(await readJSON('data/editions.json'), new Set([...catIds, ...sections.map((s) => s.id)])));
  errors.push(...checkThemes(await readThemes()));
  const bank = await readBank();
  const seenIds = new Set();
  const canaries = JSON.parse(await readText('pipeline/canaries.json')).canaries;
  const planted = new Set(canaries.map((c) => normText(c.item.q)));
  for (const [catId, file] of Object.entries(bank)) {
    if (!catIds.has(catId)) errors.push(`bank/${catId}.json: no such category`);
    for (const q of file.questions || []) {
      if (seenIds.has(q.id)) errors.push(`question "${q.id}": duplicate id`);
      seenIds.add(q.id);
      if (planted.has(normText(q.q))) errors.push(`question "${q.id}": is one of the planted errors in pipeline/canaries.json and must never be in the bank`);
      errors.push(...checkQuestion(q, catId, strict));
    }
  }
  if (strict) {
    for (const file of await staleGenerated(await buildPack())) errors.push(`${file} is out of date: run \`npm run pack\``);
  }
  return errors;
}

async function stats() {
  const files = await buildPack();
  const catalog = JSON.parse(files['catalog.json']);
  const rows = Object.entries(catalog.cats).map(([id, e]) => `${id.padEnd(22)} ${String(e.count).padStart(4)}   ${TIERS.map((t) => e.tiers[t]).join(' / ')}`);
  console.log(`${'category'.padEnd(22)} live   tiers 1 / 2 / 3 / 4 / 5`);
  console.log(rows.join('\n'));
  console.log(`total ${catalog.total}`);
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'validate') {
    const errors = await validateAll({ strict: rest.includes('--strict') });
    if (errors.length) {
      console.error(errors.map((e) => `- ${e}`).join('\n'));
      console.error(`${errors.length} problem(s).`);
      process.exitCode = 1;
    } else {
      console.log('Data is valid.');
    }
  } else if (command === 'pack') {
    const files = await buildPack();
    if (rest.includes('--check')) {
      const stale = await staleGenerated(files);
      if (stale.length) {
        console.error(`Out of date: ${stale.join(', ')}. Run \`npm run pack\`.`);
        process.exitCode = 1;
      } else {
        console.log('Generated data is up to date.');
      }
    } else {
      await writePack(files);
      console.log(`Wrote ${Object.keys(files).length} file(s) in data/.`);
    }
  } else if (command === 'stats') {
    await stats();
  } else if (command === 'plan' || command === 'ingest' || command === 'merge') {
    await runCommand(command, rest);
  } else {
    console.error('Usage: node tools/bank.mjs <validate [--strict] | pack [--check] | stats | plan | ingest | merge>');
    process.exitCode = 2;
  }
}

function option(rest, name) {
  const i = rest.indexOf(name);
  return i > -1 ? rest[i + 1] : undefined;
}

function options(rest, name) {
  const out = [];
  rest.forEach((x, i) => {
    if (x === name && rest[i + 1]) out.push(rest[i + 1]);
  });
  return out;
}

const localToday = () => new Date().toLocaleDateString('en-CA');

async function runCommand(command, rest) {
  const runId = option(rest, '--run');
  if (!runId || !/^[a-z0-9][a-z0-9-]{2,40}$/.test(runId)) throw new Error('give --run <id> (lowercase letters, digits and dashes)');
  const today = option(rest, '--today') || localToday();
  if (command === 'plan') {
    const taskSpecs = options(rest, '--task').map((spec) => {
      const [cat, mode, n] = spec.split(':');
      if (!cat || !['new', 'rework'].includes(mode) || !(Number(n) >= 1 && Number(n) <= 12)) throw new Error(`bad --task "${spec}" (use category:new|rework:1-12)`);
      return { cat, mode, n: Number(n) };
    });
    if (!taskSpecs.length) throw new Error('give at least one --task');
    const { summary } = await planRun({
      root: ROOT, runId, taskSpecs, today,
      concurrency: Number(option(rest, '--concurrency') || 3),
      seedsPaths: options(rest, '--seeds'),
      fresh: rest.includes('--fresh'),
    });
    console.log(JSON.stringify(summary, null, 2));
    console.log(`Workflow args: .runs-raw/${runId}/workflow-args.json`);
  } else if (command === 'ingest') {
    const journal = option(rest, '--journal');
    const resultFile = option(rest, '--result');
    if (!journal || !resultFile) throw new Error('give --journal <journal.jsonl> and --result <workflow result JSON>');
    const result = JSON.parse(await readFile(resultFile, 'utf8'));
    const out = await ingestRun({ root: ROOT, runId, result, journalText: await readFile(journal, 'utf8'), today });
    console.log(`${out.accepted} question(s) ingested to .runs-raw/${runId}/accepted.json. Next: node tools/quotes.mjs --run ${runId}`);
    for (const p of out.problems) console.error(`- ${p}`);
  } else if (command === 'merge') {
    const out = await mergeRun({ root: ROOT, runId, today });
    for (const d of out.nearDuplicates) console.log(`HELD  near-duplicate of a question in another topic: ${d}`);
    console.log(`${out.added} question(s) added to bank/, ${out.quoteFailures} held back for missing quotes, ${out.nearDuplicates.length} held back as near-duplicates. Next: npm run pack`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.stack || err);
    process.exit(1);
  });
}
