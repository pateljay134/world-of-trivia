#!/usr/bin/env node
// Collects question ideas (seeds) into the private seed pool, .runs-raw/seeds/<source>.json. Seeds are only starting
// points: writers rewrite each one from scratch, cite their own sources and pass every check, and seeds never reach
// the repo. Requests go one at a time, a second apart, with the project's User-Agent and Wikimedia's maxlag.
//
//   node tools/harvest.mjs dyk     India-tagged Wikipedia "Did you know" hooks (text CC BY-SA 4.0)
//
// Each seed gets a topic from the WikiProject tags on its article's talk page, or none when the tags do not decide
// it (films and music, which need their language or era); topicless seeds wait for a routing pass. Politics, crime,
// sexual content and other off-limits subjects are left out here, before any writer sees them.

import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { get } from './lib/pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Talk-page tags that rule a seed out, and words in a hook that do the same.
const SKIP_PROJECTS = /Indian politics|Politics|Elections|Crime|Terrorism|Law enforcement|Military conflict|Death|Disaster/i;
export const SKIP_WORDS = /\b(sex|sexual|rape|raped|murder\w*|killed|killing|suicide|terror\w*|riots?|massacre|caste|communal|porn\w*|election|elected|party|politician|minister|MLA|MP|death|deaths|died|dies|dead|executed|unrest|protests?|insurgen\w*|militan\w*|separatis\w*|war crimes?|bomb\w*|blasts?|disputed|Pakistan\w*|Kashmir\w*|infiltrat\w*|rebellion|insurrection)\b/i;
// A seed must be about India: its hook or its subject names India or an Indian place, people or thing.
export const INDIA_WORDS = /\b(India|Indian|Indians|Bharat|Hindi|Bengali|Tamil|Telugu|Kannada|Malayalam|Marathi|Gujarati|Punjabi|Odia|Assamese|Urdu|Sanskrit|Bollywood|Delhi|Mumbai|Bombay|Kolkata|Calcutta|Chennai|Madras|Bengaluru|Bangalore|Hyderabad|Kerala|Karnataka|Maharashtra|Gujarat|Rajasthan|Punjab|Bengal|Bihar|Odisha|Orissa|Assam|Goa|Kashmir|Ladakh|Sikkim|Mughal|Maratha|Rajput|Himalaya\w*|Ganges|Ganga|Raj)\b/i;

// The first rule whose pattern matches any of a page's project tags decides its topic. null means "route later".
const ROUTES = [
  [/Cricket/, 'cricket'],
  [/Association football|Football in India|WikiProject Football/, 'football'],
  [/Chess/, 'chess'],
  [/Tennis/, 'tennis'],
  [/Badminton/, 'badminton'],
  [/Table tennis/, 'table-tennis'],
  [/Field hockey|Hockey/, 'hockey'],
  [/Kabaddi|Kho kho/, 'kabaddi-kho-kho'],
  [/Athletics/, 'athletics'],
  [/Olympics|Commonwealth Games|Asian Games/, 'sports-india'],
  [/Spaceflight|Space/, 'space-isro'],
  [/Birds|Mammals|Reptiles|Amphibians|Fishes|Insects|Plants|Ecology|Protected areas|Rivers|Mountains|Volcanoes|Lakes/, 'nature-wildlife'],
  [/Food and drink/, 'indian-food'],
  [/Comics|Animation/, 'cartoons-comics'],
  [/Television/, 'indian-tv'],
  [/Marketing|Advertising/, 'ads-jingles'],
  [/Companies|Business|Brands/, 'business-india'],
  [/Languages|Linguistics|Writing systems/, 'languages-words'],
  [/Indian literature|Literature|Novels|Poetry|Books/, 'literature-books'],
  [/Visual arts|Textile|Fashion|Crafts|Painting/, 'art-crafts'],
  [/Dance/, 'classical-arts'],
  [/Indian music|Musicians|Music|Indian cinema|Film/, null],
  [/Festivals|Holidays/, 'festivals-india'],
  [/Hindu mythology|Mythology|Ramayana|Mahabharata/, 'myths-epics'],
  [/Architecture|Archaeology|Castles|Forts|Hindu temples|Monuments|World Heritage/, 'monuments-heritage'],
  [/Indian cities|Cities|Indian districts|Villages|States/, 'states-cities'],
  [/Indian history|Military history|History/, 'indian-history'],
  [/Indian railways|Trains|Rail transport/, 'india-gk'],
  [/Science and academia|Medicine|Physics|Chemistry|Mathematics|Biology|Astronomy|Engineering/, 'indian-scientists'],
  [/Sports and games|Sports/, 'sports-india'],
  [/Biography|Women/, 'famous-indians'],
  [/Indian geography|Geography/, 'states-cities'],
];

export function routeSeed(projects) {
  for (const [pattern, topic] of ROUTES) {
    if (projects.some((p) => pattern.test(p))) return { topic, routed: true };
  }
  return { topic: null, routed: false };
}

// Plain text from a hook's wiki markup: links show their label, bold and italics go, templates go.
export function plainHook(markup) {
  return String(markup)
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/'{2,}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s*\([^()]*\b(?:pictured|shown)\b[^()]*\)/gi, '')
    .replace(/^\s*\.{3}\s*that\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// The hook's bold link is its subject (the article it was written for).
export function hookSubject(markup, fallback) {
  const m = /'''\s*''?\s*\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/.exec(markup) || /'''\s*([^']+?)\s*'''/.exec(markup);
  return m ? m[1].trim() : fallback;
}

async function api(params) {
  const url = 'https://en.wikipedia.org/w/api.php?' + new URLSearchParams(Object.assign({ action: 'query', format: 'json', formatversion: '2', maxlag: '5' }, params));
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const data = JSON.parse(await get(url, 'application/json'));
    if (!data.error) return data;
    // Wikipedia asks clients to back off when it is lagged or its search is busy.
    const busy = data.error.code === 'maxlag' || /too busy/i.test(data.error.info || '');
    if (!busy) throw new Error(data.error.info || data.error.code);
    await sleep(data.error.code === 'maxlag' ? 5000 : 60000);
  }
  throw new Error('Wikipedia stayed lagged; try again later');
}

async function harvestDyk() {
  const seeds = [];
  const counts = { pages: 0, noHook: 0, skipped: 0 };
  // A batch's long category lists can arrive over several responses; pages are merged by id until the batch is
  // complete, then read.
  let pending = new Map();
  let cont = {};
  for (;;) {
    const data = await api(Object.assign({
      generator: 'search',
      gsrnamespace: '1',
      gsrlimit: '50',
      gsrsearch: 'incategory:"Wikipedia_Did_you_know_articles" incategory:"WikiProject_India_articles"',
      prop: 'revisions|categories',
      rvprop: 'content',
      rvslots: 'main',
      cllimit: 'max',
    }, cont));
    for (const page of (data.query && data.query.pages) || []) {
      const seen = pending.get(page.pageid) || { pageid: page.pageid, title: page.title, content: '', categories: [] };
      if (page.revisions && page.revisions[0]) seen.content = page.revisions[0].slots.main.content;
      seen.categories = seen.categories.concat((page.categories || []).map((c) => c.title));
      pending.set(page.pageid, seen);
    }
    if (data.batchcomplete) {
      for (const page of pending.values()) readPage(page, seeds, counts);
      pending = new Map();
      process.stdout.write(`\r${counts.pages} pages read, ${seeds.length} seeds`);
    }
    if (!data.continue) break;
    cont = Object.fromEntries(Object.entries(data.continue).map(([k, v]) => [k, String(v)]));
    await sleep(1000);
  }
  for (const page of pending.values()) readPage(page, seeds, counts);
  process.stdout.write('\n');
  return { seeds, counts };
}

function readPage(page, seeds, counts) {
  counts.pages += 1;
  const hook = /(?:dyk)?entry\s*=\s*([\s\S]*?\?)\s*(?:\||\}\})/i.exec(page.content);
  if (!hook) {
    counts.noHook += 1;
    return;
  }
  const projects = page.categories.map((c) => c.replace(/^Category:/, '')).filter((c) => /WikiProject|task force|work group/i.test(c));
  const article = page.title.replace(/^Talk:/, '');
  const prompt = plainHook(hook[1]);
  if (projects.some((p) => SKIP_PROJECTS.test(p)) || SKIP_WORDS.test(prompt) || !INDIA_WORDS.test(prompt + ' ' + article)) {
    counts.skipped += 1;
    return;
  }
  const { topic } = routeSeed(projects);
  seeds.push({
    seedId: `dyk-${page.pageid}`,
    topic,
    prompt: 'Did you know that ' + prompt,
    answer: plainHook(hookSubject(hook[1], article)),
    note: '',
    hint: '',
    level: null,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(article.replace(/ /g, '_'))}`,
    projects: projects.filter((p) => !/^WikiProject India articles$|Did you know/i.test(p)).slice(0, 8),
  });
}

async function main() {
  const what = process.argv[2];
  if (what !== 'dyk') {
    console.error('Usage: node tools/harvest.mjs dyk');
    process.exit(2);
  }
  const { seeds, counts } = await harvestDyk();
  const dir = path.join(ROOT, '.runs-raw', 'seeds');
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, 'dyk-india.json');
  await writeFile(file, JSON.stringify({ source: 'Wikipedia "Did you know" hooks on India-tagged articles (CC BY-SA 4.0); ideas only', harvested: new Date().toISOString().slice(0, 10), count: seeds.length, seeds }, null, 2) + '\n');
  const byTopic = {};
  for (const s of seeds) byTopic[s.topic || '(route later)'] = (byTopic[s.topic || '(route later)'] || 0) + 1;
  console.log(`${counts.pages} talk pages, ${counts.noHook} without a hook, ${counts.skipped} left out as off limits, ${seeds.length} seeds in ${path.relative(ROOT, file)}`);
  console.log(Object.entries(byTopic).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`).join(', '));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.stack || err);
    process.exit(1);
  });
}
