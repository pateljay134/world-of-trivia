#!/usr/bin/env node
// Collects question ideas (seeds) into the private seed pool, .runs-raw/seeds/<source>.json. Seeds are only starting
// points: writers rewrite each one from scratch, cite their own sources and pass every check, and seeds never reach
// the repo. Requests go one at a time, a second apart, with the project's User-Agent and, on Wikipedia, maxlag.
//
//   node tools/harvest.mjs dyk     India-tagged Wikipedia "Did you know" hooks (text CC BY-SA 4.0)
//   node tools/harvest.mjs route   give film and music hooks a topic from their article's Wikidata item
//
// Each seed gets a topic from the WikiProject tags on its article's talk page, or none when the tags do not decide
// it (films and music, which need their language or era); `route` then settles those. Politics, crime, sexual
// content and other off-limits subjects are left out here, before any writer sees them.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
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

// Cinema topics by a film's original language. Hindi films are split by era instead.
const CINEMA = { Telugu: 'telugu-cinema', Tamil: 'tamil-cinema', Malayalam: 'malayalam-cinema', Kannada: 'kannada-cinema', Bengali: 'bengali-cinema', Marathi: 'marathi-cinema' };
const CLASSICAL = /Carnatic|Hindustani|classical|Bharatanatyam|Kathak|Odissi|Kuchipudi|Mohiniyattam|Kathakali|Manipuri dance|Sattriya/i;
// A hook that names a raga, a gharana or a classical instrument is about classical music whatever Wikidata says.
const CLASSICAL_HOOK = new RegExp(CLASSICAL.source + '|\\bragas?\\b|gharana|dhrupad|khayal|thumri|veena|sitar|sarod|sarangi|shehnai|santoor|mridangam|ghatam|kanjira|nadaswaram|pakhavaj|harmonium|tabla', 'i');

function hindiEra(year) {
  if (!year || year < 1950) return null;
  return year < 1990 ? 'bollywood-retro' : year < 2010 ? 'bollywood-90s-00s' : 'bollywood-new';
}

// The first film language a hook names: a cinema topic, 'hindi', or null.
function hookCinema(hook) {
  const m = /\b(Telugu|Tamil|Malayalam|Kannada|Bengali|Marathi|Hindi|Bollywood)\b/.exec(hook);
  if (!m) return null;
  return CINEMA[m[1]] || 'hindi';
}

// A topic for a film or music seed from its article's Wikidata item, or null when it does not fit one. item: labels of
// what it is (P31), its original languages (P364), countries of origin (P495), occupations (P106) and genres (P136),
// and its first release year.
export function routeByItem(item, hook) {
  const any = (list, re) => (list || []).some((x) => re.test(x));
  const cinema = hookCinema(hook);
  const filmMusic = cinema && cinema !== 'hindi' ? cinema : 'filmi-music';
  if (any(item.kinds, /\bfilm\b/i)) {
    if (item.countries && item.countries.length && !item.countries.includes('India')) return null;
    if (any(item.kinds, /animated/i)) return 'cartoons-comics';
    // Wikidata's language first. Older films often have none there; then the language the hook names counts.
    const lang = (item.languages || []).find((l) => CINEMA[l] || l === 'Hindi' || l === 'Hindustani');
    if (lang) return CINEMA[lang] || hindiEra(item.year);
    return cinema === 'hindi' ? hindiEra(item.year) : cinema;
  }
  if (any(item.kinds, /web series/i)) return 'indian-web-series';
  if (any(item.kinds, /television (series|program)|soap opera|reality (television|show)/i)) return 'indian-tv';
  if (any(item.kinds, /^human$/)) {
    // A classical genre next to pop, film or folk ones is a singer who trained classically, not a classical artist.
    const classicalGenre = any(item.genres, CLASSICAL) && !any(item.genres, /pop|rock|film|folk|fusion|ghazal/i);
    if (CLASSICAL_HOOK.test(hook) || any(item.jobs, CLASSICAL) || classicalGenre) return 'classical-arts';
    if (any(item.jobs, /playback singer|film score composer|music director|lyricist/i)) return filmMusic;
    if (any(item.jobs, /singer|musician|composer|rapper|guitarist|drummer|percussionist|instrumentalist|songwriter/i)) {
      return /\bfilms?\b|Bollywood/i.test(hook) ? filmMusic : 'indie-pop-folk';
    }
    if (any(item.jobs, /actor|actress|film director|filmmaker|screenwriter|film producer|cinematographer|film editor/i)) return cinema && cinema !== 'hindi' ? cinema : null;
    return null;
  }
  if (any(item.kinds, /song|single|album|soundtrack/i)) {
    if (CLASSICAL_HOOK.test(hook)) return 'classical-arts';
    if (!/\bfilms?\b/i.test(hook)) return 'indie-pop-folk';
    return filmMusic;
  }
  if (any(item.kinds, /band|musical group|musical ensemble/i)) return 'indie-pop-folk';
  return null;
}

async function api(params, host = 'en.wikipedia.org') {
  // maxlag makes Wikipedia refuse requests while its servers lag. Wikidata's also counts its query service's lag, which
  // only matters to edits (and often runs for hours), so plain reads there leave it out.
  const base = { action: 'query', format: 'json', formatversion: '2' };
  if (host !== 'www.wikidata.org') base.maxlag = '5';
  const url = `https://${host}/w/api.php?` + new URLSearchParams(Object.assign(base, params));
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

// Wikipedia titles -> { kinds, languages, countries, year, jobs, genres } from each article's Wikidata item, 50 titles
// or items to a request.
async function wikidataItems(titles) {
  const idOf = {};
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const data = await api({ prop: 'pageprops', ppprop: 'wikibase_item', redirects: '1', titles: batch.join('|') });
    const renamed = {};
    for (const n of (data.query.normalized || []).concat(data.query.redirects || [])) renamed[n.from] = n.to;
    const found = {};
    for (const page of data.query.pages || []) if (page.pageprops && page.pageprops.wikibase_item) found[page.title] = page.pageprops.wikibase_item;
    for (const title of batch) {
      let t = title;
      for (let hop = 0; hop < 3 && renamed[t]; hop += 1) t = renamed[t];
      if (found[t]) idOf[title] = found[t];
    }
    await sleep(1000);
  }
  const entities = {};
  const ids = Array.from(new Set(Object.values(idOf)));
  for (let i = 0; i < ids.length; i += 50) {
    Object.assign(entities, (await api({ action: 'wbgetentities', ids: ids.slice(i, i + 50).join('|'), props: 'claims' }, 'www.wikidata.org')).entities);
    await sleep(1000);
  }
  const values = (e, prop) => ((e.claims && e.claims[prop]) || []).map((c) => c.mainsnak.datavalue && c.mainsnak.datavalue.value).filter(Boolean);
  const wanted = new Set();
  for (const e of Object.values(entities)) {
    for (const prop of ['P31', 'P364', 'P495', 'P106', 'P136']) values(e, prop).forEach((v) => v.id && wanted.add(v.id));
  }
  const label = {};
  const valueIds = Array.from(wanted);
  for (let i = 0; i < valueIds.length; i += 50) {
    const data = await api({ action: 'wbgetentities', ids: valueIds.slice(i, i + 50).join('|'), props: 'labels', languages: 'en' }, 'www.wikidata.org');
    for (const [id, e] of Object.entries(data.entities)) label[id] = e.labels && e.labels.en ? e.labels.en.value : id;
    await sleep(1000);
  }
  const items = {};
  for (const [title, id] of Object.entries(idOf)) {
    const e = entities[id];
    if (!e || !e.claims) continue;
    const labels = (prop) => values(e, prop).map((v) => label[v.id] || v.id);
    const years = values(e, 'P577').map((v) => Number((/^[+-](\d{4})/.exec(v.time) || [])[1])).filter(Boolean);
    items[title] = { kinds: labels('P31'), languages: labels('P364'), countries: labels('P495'), year: years.length ? Math.min(...years) : null, jobs: labels('P106'), genres: labels('P136') };
  }
  return items;
}

const DYK_FILE = path.join(ROOT, '.runs-raw', 'seeds', 'dyk-india.json');

// Film and music seeds (the ones their project tags left for later) get a topic from Wikidata; the rest of the pool is
// untouched. Seeds that still fit no topic keep none.
async function routeDyk() {
  const pool = JSON.parse(await readFile(DYK_FILE, 'utf8'));
  const waiting = pool.seeds.filter((s) => !s.topic && routeSeed(s.projects).routed);
  const titleOf = (s) => decodeURIComponent(s.url.split('/wiki/')[1]).replace(/_/g, ' ');
  const items = await wikidataItems(Array.from(new Set(waiting.map(titleOf))));
  const byTopic = {};
  for (const s of waiting) {
    const item = items[titleOf(s)];
    const topic = item ? routeByItem(item, s.prompt) : null;
    if (topic) {
      s.topic = topic;
      s.routedBy = 'wikidata';
    }
    byTopic[topic || '(no topic)'] = (byTopic[topic || '(no topic)'] || 0) + 1;
  }
  await writeFile(DYK_FILE, JSON.stringify(pool, null, 2) + '\n');
  console.log(`${waiting.length} film and music seeds, ${Object.keys(items).length} with a Wikidata item`);
  console.log(Object.entries(byTopic).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`).join(', '));
}

async function main() {
  const what = process.argv[2];
  if (what === 'route') return routeDyk();
  if (what !== 'dyk') {
    console.error('Usage: node tools/harvest.mjs dyk | route');
    process.exit(2);
  }
  const { seeds, counts } = await harvestDyk();
  const dir = path.join(ROOT, '.runs-raw', 'seeds');
  await mkdir(dir, { recursive: true });
  const file = DYK_FILE;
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
