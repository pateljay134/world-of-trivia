#!/usr/bin/env node
// Last gate of the question pipeline: re-fetches every page cited by a run's accepted questions and confirms each quote
// is really on it. A question becomes "verified" only when every one of its quotes is found; otherwise it is held back.
//
//   node tools/quotes.mjs --run <id>

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { UA } from './lib/runs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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

async function cached(key, load) {
  const file = path.join(CACHE, createHash('sha1').update(key).digest('hex') + '.txt');
  try {
    return await readFile(file, 'utf8');
  } catch (err) {
    const text = await load();
    await mkdir(CACHE, { recursive: true });
    await writeFile(file, text);
    return text;
  }
}

async function get(url, accept) {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: accept || '*/*' }, redirect: 'follow', signal: AbortSignal.timeout(40000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// Returns the texts a quote may be found in: for Wikipedia, the cited revision and the current plain-text extract.
async function pageTexts(url, rev) {
  const wiki = /^https:\/\/([a-z-]+)\.(?:m\.)?wikipedia\.org\/wiki\/([^#?]+)/i.exec(url);
  if (wiki) {
    const [, lang, title] = wiki;
    const texts = [];
    if (rev) {
      texts.push(await cached(`parse:${lang}:${rev}`, async () => {
        const data = JSON.parse(await get(`https://${lang}.wikipedia.org/w/api.php?action=parse&oldid=${rev}&prop=text&format=json&formatversion=2`));
        return data.parse ? htmlToText(data.parse.text) : '';
      }));
    }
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

async function jinaText(url) {
  return cached(`jina:${url}`, () => get(`https://r.jina.ai/${url}`, 'text/plain'));
}

async function checkFact(fact) {
  try {
    const texts = await pageTexts(fact.url, fact.rev);
    for (const text of texts) {
      const how = quoteIn(fact.quote, text);
      if (how) return { found: true, how };
    }
    if (!/wikipedia\.org|wikidata\.org/i.test(fact.url)) {
      const how = quoteIn(fact.quote, await jinaText(fact.url));
      if (how) return { found: true, how: how + ' (via r.jina.ai)' };
    }
    return { found: false, why: 'quote not on the page' };
  } catch (err) {
    return { found: false, why: `could not fetch: ${err.message}` };
  }
}

async function main() {
  const i = process.argv.indexOf('--run');
  const runId = i > -1 ? process.argv[i + 1] : null;
  if (!runId) {
    console.error('Usage: node tools/quotes.mjs --run <id>');
    process.exit(2);
  }
  const file = path.join(ROOT, '.runs-raw', runId, 'accepted.json');
  const data = JSON.parse(await readFile(file, 'utf8'));
  let verified = 0;
  let held = 0;
  for (const rec of data.records) {
    const results = [];
    for (const fact of rec.facts) results.push(Object.assign({ url: fact.url, field: fact.field }, await checkFact(fact)));
    const misses = results.filter((r) => !r.found);
    rec.verify.checks.quotes = misses.length ? 'fail' : 'pass';
    rec.verify.status = misses.length ? 'quote-missing' : 'verified';
    rec.verify.quoteMisses = misses.length ? misses : undefined;
    if (misses.length) {
      held += 1;
      console.log(`HELD  ${rec.cat}: ${rec.q}`);
      for (const m of misses) console.log(`      ${m.field} ${m.url}: ${m.why}`);
    } else {
      verified += 1;
    }
  }
  await writeFile(file, JSON.stringify(data, null, 2) + '\n');
  console.log(`${verified} verified, ${held} held back for missing quotes.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.stack || err);
    process.exit(1);
  });
}
