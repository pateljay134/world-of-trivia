#!/usr/bin/env node
// How well known is each answer? Reads a run's accepted questions, looks up a year of Wikipedia pageviews for each
// answer (English, plus Hindi when the article has a Hindi version), and turns them into the easiest level a question
// about that answer can fairly have. A question rated easier than that is flagged for a look before merging: an
// obscure answer cannot make an easy question. A famous answer can still make a hard question, so nothing is flagged
// for being rated harder. Brands, mascots and comics are better known than their pageviews suggest; treat their flags
// with care.
//
//   node tools/fame.mjs --run <id>
//
// Writes .runs-raw/<id>/fame.json and prints the flagged questions.

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { get, cached, wikiParts } from './lib/pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DAY = 24 * 3600 * 1000;

// Twelve-month English views at or above each figure give that level (1 is the best known). Fitted on 37 Indian
// answers from Virat Kohli (3.2 million) to Shyamchi Aai (10 thousand), December 2025 to November 2026.
const LEVELS = [
  [1000000, 1],
  [250000, 2],
  [100000, 3],
  [30000, 4],
  [10000, 5],
];

// The easiest fair level for an answer with these yearly views, or 6 when it is too obscure for family play. An
// answer read much more in Hindi than its English views suggest moves one level easier.
export function fameLevel(enViews, hiViews = 0) {
  const en = Number(enViews) || 0;
  const hi = Number(hiViews) || 0;
  const found = LEVELS.find(([floor]) => en >= floor);
  let level = found ? found[1] : 6;
  if (hi >= 10000 && en > 0 && hi / en >= 0.08) level = Math.max(1, level - 1);
  return level;
}

// Topics whose answers are better known than their pageviews: foods, festivals, myths, brands, ads and TV
// characters are household names few people look up. Their questions get one more level of room before a flag.
const UNDERREAD = new Set(['food', 'culture', 'business', 'tv']);

// True when a question is rated two or more levels easier than its answer's fame allows (three for UNDERREAD).
export function tooEasy(tier, fame, domain) {
  if (fame === null || fame === undefined) return false;
  return tier <= fame - (UNDERREAD.has(domain) ? 3 : 2);
}

// Twelve times the median month, which damps one-off news spikes.
export function yearlyViews(monthly) {
  const v = (monthly || []).map((m) => Number(m) || 0).sort((a, b) => a - b);
  if (!v.length) return 0;
  const mid = Math.floor(v.length / 2);
  const median = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  return Math.round(median * 12);
}

function lastTwelveMonths(today) {
  const d = new Date(today + 'T00:00:00Z');
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0)); // last day of the previous month
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 11, 1));
  const fmt = (x) => x.toISOString().slice(0, 10).replace(/-/g, '');
  return [fmt(start), fmt(end)];
}

async function json(url) {
  return JSON.parse(await get(url, 'application/json'));
}

// The English article for an answer: its own title when Wikipedia has one that is not a disambiguation page, else
// the article cited for the answer. Short forms in alt are never tried: "Imtiaz" for Imtiaz Ali finds a first-name
// page.
async function answerArticle(rec) {
  const title = encodeURIComponent(rec.a.replace(/ /g, '_'));
  const data = await json(`https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=pageprops%7Clanglinks&lllang=hi&titles=${title}`);
  const page = data.query && data.query.pages && data.query.pages[0];
  if (page && !page.missing && !(page.pageprops && 'disambiguation' in page.pageprops)) {
    return { title: page.title, hi: page.langlinks && page.langlinks[0] ? page.langlinks[0].title : null, from: 'answer' };
  }
  const fact = (rec.facts || []).find((f) => f.field === 'a' && wikiParts(f.url || ''));
  if (!fact) return null;
  const cited = decodeURIComponent(wikiParts(fact.url).title);
  const more = await json(`https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=langlinks&lllang=hi&titles=${encodeURIComponent(cited)}`);
  const found = more.query && more.query.pages && more.query.pages[0];
  return found && !found.missing ? { title: found.title, hi: found.langlinks && found.langlinks[0] ? found.langlinks[0].title : null, from: 'cited page' } : null;
}

async function views(project, title, range) {
  const key = `views:${project}:${title}:${range.join('-')}`;
  const text = await cached(key, async () => {
    try {
      const data = await json(`https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${project}/all-access/user/${encodeURIComponent(title.replace(/ /g, '_'))}/monthly/${range[0]}/${range[1]}`);
      return JSON.stringify((data.items || []).map((i) => i.views));
    } catch (err) {
      return '[]';
    }
  }, 30 * DAY);
  return yearlyViews(JSON.parse(text));
}

async function main() {
  const i = process.argv.indexOf('--run');
  const runId = i > -1 ? process.argv[i + 1] : null;
  if (!runId) {
    console.error('Usage: node tools/fame.mjs --run <id>');
    process.exit(2);
  }
  const dir = path.join(ROOT, '.runs-raw', runId);
  const { records } = JSON.parse(await readFile(path.join(dir, 'accepted.json'), 'utf8'));
  const domains = Object.fromEntries(JSON.parse(await readFile(path.join(ROOT, 'data/categories.json'), 'utf8')).categories.map((c) => [c.id, c.domain]));
  const range = lastTwelveMonths(new Date().toISOString().slice(0, 10));
  const rows = [];
  for (const rec of records) {
    let art = null;
    try {
      art = await answerArticle(rec);
    } catch (err) {
      art = null;
    }
    const en = art ? await views('en.wikipedia', art.title, range) : 0;
    const hi = art && art.hi ? await views('hi.wikipedia', art.hi, range) : 0;
    const fame = art ? fameLevel(en, hi) : null;
    const flag = tooEasy(rec.tier, fame, domains[rec.cat]);
    rows.push({ cat: rec.cat, tier: rec.tier, q: rec.q, a: rec.a, article: art ? art.title : null, from: art ? art.from : null, en, hi, fame, flag });
  }
  await writeFile(path.join(dir, 'fame.json'), JSON.stringify({ runId, range, rows }, null, 2) + '\n');
  const flagged = rows.filter((r) => r.flag);
  for (const r of flagged) console.log(`CHECK level ${r.tier}, answer fame ${r.fame} (${r.en} en, ${r.hi} hi views): ${r.cat}: ${r.q} -> ${r.a}`);
  const missing = rows.filter((r) => r.fame === null).length;
  console.log(`${rows.length} answers looked up, ${flagged.length} rated easier than their fame allows, ${missing} with no article found.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.stack || err);
    process.exit(1);
  });
}
