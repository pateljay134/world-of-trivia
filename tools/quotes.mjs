#!/usr/bin/env node
// Last gate of the question pipeline: re-fetches every page cited by a run's accepted questions and confirms each quote
// is really on it. A question becomes "verified" only when every one of its quotes is found; otherwise it is held back.
//
//   node tools/quotes.mjs --run <id>

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { quoteIn, pageTexts, jinaText } from './lib/pages.mjs';

export { htmlToText, normQuote, quoteIn } from './lib/pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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
