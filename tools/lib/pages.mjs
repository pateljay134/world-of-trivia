// Fetching, caching and normalising the pages questions cite. Shared by tools/quotes.mjs (the last quote check) and
// tools/snip.mjs (what research agents use to read pages), so both see the same text. Pages are cached in .cache/pages.

import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UA } from './runs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CACHE = path.join(ROOT, '.cache/pages');

export function htmlToText(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<sup[^>]*class="[^"]*reference[^"]*"[^>]*>[\s\S]*?<\/sup>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|td|th|caption|dd|dt)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

export function normQuote(text) {
  return String(text)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\[\s*(\d+|[a-z]|citation needed|note \d+|nb \d+)\s*\]/g, ' ')
    .replace(/[‘’‚‛′`]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function loose(text) {
  return normQuote(text).replace(/[^a-z0-9ऀ-ॿ]+/g, ' ').trim();
}

export function quoteIn(quote, pageText) {
  const page = normQuote(pageText);
  if (page.includes(normQuote(quote))) return 'exact';
  if (loose(pageText).includes(loose(quote))) return 'loose';
  return null;
}

// A cached text, loaded once. maxAgeMs refreshes copies of pages that change (current Wikipedia text); entries for a
// fixed revision never expire.
export async function cached(key, load, maxAgeMs) {
  const file = path.join(CACHE, createHash('sha1').update(key).digest('hex') + '.txt');
  try {
    if (maxAgeMs && Date.now() - (await stat(file)).mtimeMs > maxAgeMs) throw new Error('stale');
    return await readFile(file, 'utf8');
  } catch (err) {
    const text = await load();
    await mkdir(CACHE, { recursive: true });
    await writeFile(file, text);
    return text;
  }
}

export async function get(url, accept) {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: accept || '*/*' }, redirect: 'follow', signal: AbortSignal.timeout(40000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

export function wikiParts(url) {
  const m = /^https:\/\/([a-z-]+)\.(?:m\.)?wikipedia\.org\/wiki\/([^#?]+)/i.exec(url);
  return m ? { lang: m[1], title: m[2] } : null;
}

// The current plain text of a Wikipedia article and its revision id, refreshed after a day.
export async function wikiCurrent(lang, title) {
  const raw = await cached(`extractrev:${lang}:${title}`, async () => {
    const data = JSON.parse(await get(`https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts%7Crevisions&rvprop=ids&explaintext=1&redirects=1&format=json&formatversion=2&titles=${title}`));
    const page = data.query && data.query.pages && data.query.pages[0];
    if (!page || page.missing) throw new Error('no such article');
    return JSON.stringify({ rev: page.revisions && page.revisions[0] ? page.revisions[0].revid : null, title: page.title, text: page.extract || '' });
  }, 24 * 3600 * 1000);
  return JSON.parse(raw);
}

// The text of one Wikipedia revision, as the parsed page (infoboxes and tables included).
export async function wikiRevision(lang, rev) {
  return cached(`parse:${lang}:${rev}`, async () => {
    const data = JSON.parse(await get(`https://${lang}.wikipedia.org/w/api.php?action=parse&oldid=${rev}&prop=text&format=json&formatversion=2`));
    return data.parse ? htmlToText(data.parse.text) : '';
  });
}

// Returns the texts a quote may be found in: for Wikipedia, the cited revision and the current plain-text extract.
export async function pageTexts(url, rev) {
  const wiki = wikiParts(url);
  if (wiki) {
    const { lang, title } = wiki;
    const texts = [];
    if (rev) texts.push(await wikiRevision(lang, rev));
    texts.push(await cached(`extract:${lang}:${title}`, async () => {
      const data = JSON.parse(await get(`https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&formatversion=2&titles=${title}`));
      const page = data.query && data.query.pages && data.query.pages[0];
      return page && page.extract ? page.extract : '';
    }));
    return texts;
  }
  const wd = /wikidata\.org\/(?:wiki|entity)\/(Q\d+)/i.exec(url);
  if (wd) {
    return [await cached(`wikidata:${wd[1]}`, () => get(`https://www.wikidata.org/wiki/Special:EntityData/${wd[1]}.json`, 'application/json'))];
  }
  const texts = [];
  try {
    texts.push(await cached(`page:${url}`, async () => htmlToText(await get(url, 'text/html'))));
  } catch (err) {
    texts.push('');
  }
  return texts;
}

export async function jinaText(url) {
  return cached(`jina:${url}`, () => get(`https://r.jina.ai/${url}`, 'text/plain'));
}
