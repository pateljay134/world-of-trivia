#!/usr/bin/env node
// Subject lists for bulk question runs (request #27): for one topic, English Wikipedia articles from the categories and
// Wikidata query in pipeline/subjects.json, ranked by page views over the last 60 days. Lists, disambiguation pages and
// articles without a Wikidata item are left out. Writes .runs-raw/subjects/<topic>.json.
//
//   node tools/subjects.mjs --topic <id> [--refresh]

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { api, cachedJSON, DAY } from './lib/packs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WP_API = 'https://en.wikipedia.org/w/api.php';
const SPARQL = 'https://query.wikidata.org/sparql';
const NOT_SUBJECTS = /^(List of|Lists of|Outline of|Index of|Timeline of|Glossary of|Bibliography of|Category:|Template:|Portal:)/;

export async function subjectSources() {
  return JSON.parse(await readFile(path.join(ROOT, 'pipeline/subjects.json'), 'utf8')).topics;
}

// Article titles in a category and, depth levels down, its subcategories.
async function categoryTitles(name, depth) {
  const titles = new Set();
  const seen = new Set();
  let level = [name];
  for (let d = 0; d <= depth && level.length; d += 1) {
    const next = [];
    for (const cat of level) {
      if (seen.has(cat)) continue;
      seen.add(cat);
      let cont = '';
      do {
        const data = await api(`${WP_API}?action=query&list=categorymembers&cmtitle=${encodeURIComponent('Category:' + cat)}&cmtype=page|subcat&cmlimit=500&format=json&formatversion=2${cont}`);
        for (const m of (data.query && data.query.categorymembers) || []) {
          if (m.ns === 0) titles.add(m.title);
          else if (m.ns === 14) next.push(m.title.replace(/^Category:/, ''));
        }
        cont = data.continue && data.continue.cmcontinue ? `&cmcontinue=${encodeURIComponent(data.continue.cmcontinue)}` : '';
      } while (cont);
    }
    level = next;
  }
  return Array.from(titles);
}

// Titles of English Wikipedia articles for the items a Wikidata pattern matches (the pattern binds ?item).
async function sparqlTitles(pattern, limit) {
  const query = `SELECT DISTINCT ?title WHERE { ${pattern} ?article schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title. } LIMIT ${limit}`;
  const data = await api(`${SPARQL}?format=json&query=${encodeURIComponent(query)}`);
  return ((data.results && data.results.bindings) || []).map((b) => b.title.value);
}

// Wikidata id, disambiguation flag and 60-day views for up to 50 titles a request.
async function describe(titles) {
  const out = new Map();
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    let cont = '';
    for (let guard = 0; guard < 20; guard += 1) {
      const data = await api(`${WP_API}?action=query&prop=pageprops|pageviews&ppprop=wikibase_item|disambiguation&pvipdays=60&redirects=1&format=json&formatversion=2&titles=${batch.map(encodeURIComponent).join('|')}${cont}`);
      for (const p of (data.query && data.query.pages) || []) {
        if (p.missing) continue;
        const prev = out.get(p.title) || { title: p.title, qid: null, views: 0, disambiguation: false };
        if (p.pageprops) {
          prev.qid = p.pageprops.wikibase_item || prev.qid;
          prev.disambiguation = prev.disambiguation || 'disambiguation' in p.pageprops;
        }
        if (p.pageviews) prev.views = Object.values(p.pageviews).reduce((n, v) => n + (v || 0), 0);
        out.set(p.title, prev);
      }
      if (!data.continue) break;
      cont = Object.entries(data.continue).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');
    }
  }
  return Array.from(out.values());
}

export async function buildSubjects(topic, { refresh = false } = {}) {
  const sources = (await subjectSources())[topic];
  if (!sources) throw new Error(`pipeline/subjects.json has no entry for "${topic}"`);
  const load = async () => {
    const titles = new Set();
    const counts = {};
    for (const c of sources.categories || []) {
      const found = await categoryTitles(c.name, c.depth || 0);
      counts[`Category:${c.name}`] = found.length;
      found.forEach((t) => titles.add(t));
    }
    if (sources.sparql) {
      const found = await sparqlTitles(sources.sparql, sources.sparqlLimit || 2000);
      counts.sparql = found.length;
      found.forEach((t) => titles.add(t));
    }
    const skip = sources.skip ? new RegExp(sources.skip, 'i') : null;
    const candidates = Array.from(titles).filter((t) => !NOT_SUBJECTS.test(t) && !(skip && skip.test(t)));
    const described = (await describe(candidates)).filter((s) => s.qid && !s.disambiguation && !NOT_SUBJECTS.test(s.title));
    described.sort((a, b) => b.views - a.views || a.title.localeCompare(b.title));
    return { topic, built: new Date().toISOString().slice(0, 10), counts, subjects: described.map(({ title, qid, views }) => ({ title, qid, views })) };
  };
  const list = refresh ? await load() : await cachedJSON(`subjects:${topic}:${JSON.stringify(sources)}`, load, 7 * DAY);
  // An event named for this year or a later one ("2026 Men's Asian Champions Trophy") may not be over yet, and questions
  // never cover events under 14 days old, so such subjects wait for a later list. Applied to cached lists too.
  const year = new Date().getUTCFullYear();
  list.subjects = list.subjects.filter((s) => !(/^\d{4} /.test(s.title) && Number(s.title.slice(0, 4)) >= year));
  await mkdir(path.join(ROOT, '.runs-raw/subjects'), { recursive: true });
  await writeFile(path.join(ROOT, '.runs-raw/subjects', `${topic}.json`), JSON.stringify(list, null, 2) + '\n');
  return list;
}

async function main() {
  const i = process.argv.indexOf('--topic');
  const topic = i > -1 ? process.argv[i + 1] : null;
  if (!topic) {
    console.error('Usage: node tools/subjects.mjs --topic <id> [--refresh]');
    process.exit(2);
  }
  const list = await buildSubjects(topic, { refresh: process.argv.includes('--refresh') });
  for (const [source, n] of Object.entries(list.counts)) console.log(`${source}: ${n} titles`);
  console.log(`${list.subjects.length} subjects for ${topic}. Top 15:`);
  for (const s of list.subjects.slice(0, 15)) console.log(`  ${String(s.views).padStart(8)}  ${s.title} (${s.qid})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.stack || err);
    process.exit(1);
  });
}
