// Fact packs for bulk question runs (request #27): for each subject, its English Wikipedia text at one revision, split
// into numbered sentences, and its Wikidata claims with English labels. Built by code before a run, so agents never
// browse. The text is the plain extract tools/quotes.mjs checks quotes against later, so every span can be found again.

import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { get, wikiCurrent } from './pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CACHE = path.join(ROOT, '.cache/packs');
const WD_API = 'https://www.wikidata.org/w/api.php';
const DAY = 24 * 3600 * 1000;
const PACK_CHARS = 5000;
const SKIP_SECTIONS = /^(see also|references|external links|further reading|notes|bibliography|sources|citations|footnotes|gallery|works cited|explanatory notes|notes and references)$/i;

// Claims every pack carries, then each topic's extras (pipeline/subjects.json). Dates of death are left out: deaths are
// never used as clues.
export const BASE_PROPS = ['P577', 'P569', 'P571', 'P580', 'P582', 'P585', 'P166', 'P1346', 'P2522', 'P57', 'P161', 'P86', 'P58', 'P162', 'P495', 'P364'];
const PROP_LABELS = {
  P577: 'publication date', P569: 'date of birth', P571: 'inception', P580: 'start time', P582: 'end time',
  P585: 'point in time', P166: 'award received', P1346: 'winner', P2522: 'victory', P57: 'director', P161: 'cast member',
  P86: 'composer', P58: 'screenwriter', P162: 'producer', P495: 'country of origin', P364: 'original language',
  P36: 'capital', P30: 'continent', P38: 'currency', P37: 'official language', P17: 'country', P131: 'located in',
  P27: 'country of citizenship', P54: 'member of sports team', P641: 'sport', P1532: 'country for sport',
  P140: 'religion', P1449: 'nickname', P885: 'origin of the watercourse', P403: 'mouth of the watercourse',
  P610: 'highest point', P206: 'located in or next to body of water', P1376: 'capital of', P47: 'shares border with',
  P2348: 'time period', P279: 'subclass of', P31: 'instance of', P136: 'genre', P175: 'performer', P50: 'author',
  P118: 'league', P286: 'head coach', P1344: 'participant in', P413: 'position played on team',
};
// At most this many values of one property, so a long cast list does not crowd out the rest.
const MAX_VALUES = { P161: 8, P166: 12, P1346: 6, P2522: 8, P47: 8, P1344: 6 };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A JSON cache with an age limit, under .cache/packs.
async function cachedJSON(key, load, maxAgeMs) {
  const file = path.join(CACHE, createHash('sha1').update(key).digest('hex') + '.json');
  try {
    if (maxAgeMs && Date.now() - (await stat(file)).mtimeMs > maxAgeMs) throw new Error('stale');
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    const value = await load();
    await mkdir(CACHE, { recursive: true });
    await writeFile(file, JSON.stringify(value));
    return value;
  }
}

// One Wikimedia API request, about one a second, retried on errors and "too busy" answers.
let last = 0;
export async function api(url) {
  for (let attempt = 1; ; attempt += 1) {
    const wait = last + 1000 - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    try {
      const data = JSON.parse(await get(url, 'application/json'));
      if (data.error && /maxlag|ratelimited|busy/i.test(JSON.stringify(data.error)) && attempt < 4) {
        await sleep(5000 * attempt);
        continue;
      }
      return data;
    } catch (err) {
      if (attempt >= 4) throw err;
      await sleep(3000 * attempt);
    }
  }
}

// The sentence splitter breaks after abbreviations and initials ("Hellaro (transl. The Outburst)", "S. S. Rajamouli");
// a piece that follows one of these is joined back to the one before.
const ABBREVIATION = /(?:\b(?:transl|lit|St|Dr|Mr|Mrs|Ms|Jr|Sr|No|Nos|vs|Rs|approx|c|ca|Lt|Col|Gen|Capt|Prof|Inc|Ltd|Co|Bros|Mt|Ft|Pvt|Smt|Shri|Sri|Sh|Hon|Govt|Dept|Univ|Vol|pp|ed|eds|est|fl|b|d|r)\.|\b[A-Z]\.|\b(?:i\.e|e\.g|a\.k\.a|U\.S|U\.K)\.)\s*$/;

function splitSentences(line) {
  const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
  const out = [];
  for (const { segment } of segmenter.segment(line)) {
    const s = segment.replace(/\s+/g, ' ').trim();
    if (!s) continue;
    if (out.length && (ABBREVIATION.test(out[out.length - 1]) || /^[a-z)\]]/.test(s))) out[out.length - 1] += ' ' + s;
    else out.push(s);
  }
  return out;
}

// Lead and key sections of an article's plain extract, as sentences, up to about PACK_CHARS characters.
export function sentencesOf(extract, maxChars = PACK_CHARS) {
  const parts = String(extract || '').split(/\n(={2,}) *(.+?) *\1 *\n/);
  // parts: [lead, '==', 'Heading', body, '==', 'Heading', body, ...]
  const blocks = [parts[0]];
  for (let i = 1; i + 2 < parts.length; i += 3) if (!SKIP_SECTIONS.test(parts[i + 1].trim())) blocks.push(parts[i + 2]);
  const out = [];
  let used = 0;
  for (const block of blocks) {
    for (const line of block.split('\n')) {
      for (const s of splitSentences(line)) {
        if (s.length < 25 || s.length > 500) continue;
        if (used + s.length > maxChars) return out;
        out.push(s);
        used += s.length;
      }
    }
  }
  return out;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// A Wikidata time value as text, with its year (and its date at day precision). Years before 1000 and decades or
// centuries carry no year, so they never back a year in a question.
export function timeOf(value) {
  const m = /^\+(\d{4})-(\d{2})-(\d{2})T/.exec(value.time || '');
  if (!m || value.precision < 9 || Number(m[1]) < 1000) return null;
  const year = Number(m[1]);
  if (value.precision === 9) return { text: String(year), year, date: null };
  if (value.precision === 10) return { text: `${MONTH_NAMES[Number(m[2]) - 1]} ${year}`, year, date: null };
  return { text: `${Number(m[3])} ${MONTH_NAMES[Number(m[2]) - 1]} ${year}`, year, date: `${m[1]}-${m[2]}-${m[3]}` };
}

async function entities(ids, props) {
  const out = {};
  const missing = [];
  for (const id of ids) {
    try {
      out[id] = JSON.parse(await readFile(path.join(CACHE, createHash('sha1').update(`entity:${props}:${id}`).digest('hex') + '.json'), 'utf8'));
    } catch (err) {
      missing.push(id);
    }
  }
  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50);
    const data = await api(`${WD_API}?action=wbgetentities&ids=${batch.join('|')}&props=${props}&languages=en&format=json`);
    for (const [id, entity] of Object.entries(data.entities || {})) {
      out[id] = entity;
      await mkdir(CACHE, { recursive: true });
      await writeFile(path.join(CACHE, createHash('sha1').update(`entity:${props}:${id}`).digest('hex') + '.json'), JSON.stringify(entity));
    }
  }
  return out;
}

// English labels for item and property ids, cached.
export async function labelsFor(ids) {
  const want = Array.from(new Set(ids)).filter(Boolean);
  const found = await entities(want, 'labels');
  const out = {};
  for (const id of want) {
    const e = found[id];
    if (e && e.labels && e.labels.en) out[id] = e.labels.en.value;
  }
  return out;
}

// The claims of a Wikidata entity, labelled, for the given properties.
export async function claimsFor(qid, props) {
  const entity = (await entities([qid], 'claims'))[qid];
  if (!entity || !entity.claims) return [];
  const picked = [];
  for (const prop of props) {
    const statements = (entity.claims[prop] || []).filter((s) => s.rank !== 'deprecated' && s.mainsnak && s.mainsnak.snaktype === 'value');
    const preferred = statements.filter((s) => s.rank === 'preferred');
    const list = (preferred.length && !['P166', 'P161', 'P1346', 'P2522'].includes(prop) ? preferred : statements).slice(0, MAX_VALUES[prop] || 4);
    for (const s of list) picked.push({ prop, s });
  }
  const itemIds = [];
  for (const { s } of picked) {
    const v = s.mainsnak.datavalue && s.mainsnak.datavalue.value;
    if (v && v.id) itemIds.push(v.id);
  }
  const labels = await labelsFor(itemIds.concat(picked.map((p) => p.prop).filter((p) => !PROP_LABELS[p])));
  const claims = [];
  for (const { prop, s } of picked) {
    const dv = s.mainsnak.datavalue;
    if (!dv) continue;
    let claim = null;
    if (dv.type === 'time') {
      const t = timeOf(dv.value);
      if (t) claim = { value: dv.value.time, text: t.text, year: t.year, date: t.date };
    } else if (dv.type === 'wikibase-entityid') {
      if (labels[dv.value.id]) claim = { value: dv.value.id, text: labels[dv.value.id], year: null, date: null };
    } else if (dv.type === 'string') {
      claim = { value: dv.value, text: dv.value, year: null, date: null };
    } else if (dv.type === 'monolingualtext' && dv.value.language === 'en') {
      claim = { value: dv.value.text, text: dv.value.text, year: null, date: null };
    }
    if (!claim) continue;
    const when = s.qualifiers && (s.qualifiers.P585 || s.qualifiers.P580);
    const q = when && when[0] && when[0].datavalue && when[0].datavalue.type === 'time' ? when[0] : null;
    const qt = q ? timeOf(q.datavalue.value) : null;
    claims.push(Object.assign({ prop, label: PROP_LABELS[prop] || labels[prop] || prop }, claim, {
      qualifier: qt ? { prop: q.property, label: PROP_LABELS[q.property] || q.property, value: q.datavalue.value.time, text: qt.text, year: qt.year, date: qt.date } : null,
    }));
  }
  return claims;
}

// One subject's pack, or null when the article has too little text or its first sentence fails the topic's lead test
// (a Hindi remake of a Gujarati film sits in Gujarati categories, but its first sentence calls it a Hindi-language film).
export async function packFor(subject, { props = [], leadMatch = null, maxChars = PACK_CHARS } = {}) {
  const page = await wikiCurrent('en', encodeURIComponent(subject.title.replace(/ /g, '_')));
  const sentences = sentencesOf(page.text, maxChars || PACK_CHARS);
  if (sentences.length < 4 || !page.rev) return null;
  if (leadMatch && !new RegExp(leadMatch, 'i').test(sentences[0])) return null;
  const claims = subject.qid ? await claimsFor(subject.qid, BASE_PROPS.concat(props.filter((p) => !BASE_PROPS.includes(p)))) : [];
  return {
    title: page.title,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_')).replace(/%2C/g, ',').replace(/%28/g, '(').replace(/%29/g, ')')}`,
    rev: page.rev,
    qid: subject.qid || null,
    views: subject.views || 0,
    sentences,
    claims,
  };
}

export { DAY, cachedJSON };
