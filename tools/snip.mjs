#!/usr/bin/env node
// Prints only the parts of a page a research agent asks for, so agents never load whole articles into their context.
// It reads pages the way tools/quotes.mjs does (same fetch, cache and text clean-up), so a quote found here is found
// there too. Pages are cached in .cache/pages.
//
//   node tools/snip.mjs <url> --find "words" [--find "other words"] [--around 300] [--max 3]
//   node tools/snip.mjs <url> --check "exact quote" [--check "another quote"]
//   node tools/snip.mjs <url> --outline        section headings and the opening of the page
//   node tools/snip.mjs <url> --rev <id> ...   read that Wikipedia revision instead of the current text
//
// The first line names the page and, for Wikipedia, the revision id to cite.

import { pathToFileURL } from 'node:url';
import { wikiParts, wikiCurrent, wikiRevision, pageTexts, jinaText, quoteIn } from './lib/pages.mjs';

const LIMIT = 6000; // most characters printed in one call

function parseArgs(argv) {
  const out = { url: null, find: [], check: [], outline: false, rev: null, around: 300, max: 3 };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--find') out.find.push(argv[++i] || '');
    else if (a === '--check') out.check.push(argv[++i] || '');
    else if (a === '--outline') out.outline = true;
    else if (a === '--rev') out.rev = Number(argv[++i]) || null;
    else if (a === '--around') out.around = Math.min(800, Math.max(50, Number(argv[++i]) || 300));
    else if (a === '--max') out.max = Math.min(8, Math.max(1, Number(argv[++i]) || 3));
    else if (!out.url) out.url = a;
  }
  return out;
}

// Lower case with typographic quotes and dashes made plain, keeping every position, so a match maps back to the text.
function fold(text) {
  let out = '';
  for (const c of text) {
    const f = c.toLowerCase().replace(/[‘’‚‛′`]/g, "'").replace(/[“”„″]/g, '"').replace(/[‐-―−]/g, '-');
    out += f.length === c.length ? f : c;
  }
  return out;
}

// Passages around each place the words appear, overlapping passages merged, at most max of them.
export function passages(text, words, around, max) {
  const flat = text.replace(/\s+/g, ' ');
  const hay = fold(flat);
  const needle = fold(words.replace(/\s+/g, ' ').trim());
  if (!needle) return { total: 0, list: [] };
  const spans = [];
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + needle.length)) {
    const from = Math.max(0, i - around);
    const to = Math.min(flat.length, i + needle.length + around);
    const last = spans[spans.length - 1];
    if (last && from <= last.to) last.to = to;
    else spans.push({ from, to });
  }
  return {
    total: spans.length,
    list: spans.slice(0, max).map((s) => (s.from > 0 ? '…' : '') + flat.slice(s.from, s.to).trim() + (s.to < flat.length ? '…' : '')),
  };
}

export function outline(text) {
  const heads = text.split('\n').filter((line) => /^={2,}\s*[^=].*?={2,}\s*$/.test(line.trim())).map((line) => line.trim());
  return { heads, opening: text.replace(/\s+/g, ' ').slice(0, 1200) };
}

async function load(url, rev) {
  const wiki = wikiParts(url);
  if (wiki) {
    if (rev) return { label: `${url} | rev ${rev}`, text: await wikiRevision(wiki.lang, rev) };
    const cur = await wikiCurrent(wiki.lang, wiki.title);
    const canonical = `https://${wiki.lang}.wikipedia.org/wiki/${encodeURIComponent(cur.title.replace(/ /g, '_')).replace(/%2F/g, '/')}`;
    return { label: `${canonical} | rev ${cur.rev}`, text: cur.text };
  }
  let text = (await pageTexts(url))[0] || '';
  let via = '';
  if (!/wikidata\.org/i.test(url) && text.replace(/\s+/g, ' ').length < 500) {
    text = await jinaText(url);
    via = ' | via r.jina.ai';
  }
  return { label: `${url}${via}`, text };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.url || !/^https:\/\//.test(opts.url) || (!opts.find.length && !opts.check.length && !opts.outline)) {
    console.error('Usage: node tools/snip.mjs <https url> (--find "words" | --check "exact quote" | --outline) [--rev <id>] [--around 300] [--max 3]');
    process.exit(2);
  }
  let page;
  try {
    page = await load(opts.url, opts.rev);
  } catch (err) {
    console.log(`ERROR could not fetch ${opts.url}: ${err.message}`);
    process.exit(1);
  }
  const lines = [`PAGE ${page.label} | ${page.text.length} characters`];
  if (opts.outline) {
    const o = outline(page.text);
    lines.push('--- sections: ' + (o.heads.length ? o.heads.join(' | ') : '(none found)'));
    lines.push('--- opening: ' + o.opening);
  }
  for (const words of opts.find) {
    const found = passages(page.text, words, opts.around, opts.max);
    lines.push(`--- find "${words}": ${found.total} match${found.total === 1 ? '' : 'es'}${found.total > found.list.length ? `, first ${found.list.length} shown` : ''}`);
    found.list.forEach((p) => lines.push(p));
  }
  for (const quote of opts.check) {
    // The same test as the final quote check: the cited revision and the current text, then r.jina.ai off Wikipedia.
    let how = null;
    try {
      for (const text of [page.text].concat(await pageTexts(opts.url, opts.rev))) {
        how = quoteIn(quote, text);
        if (how) break;
      }
      if (!how && !wikiParts(opts.url) && !/wikidata\.org/i.test(opts.url)) how = quoteIn(quote, await jinaText(opts.url));
    } catch (err) {
      how = null;
    }
    lines.push(`--- check: ${how ? `FOUND (${how})` : 'NOT FOUND'} "${quote}"`);
  }
  let out = lines.join('\n');
  if (out.length > LIMIT) out = out.slice(0, LIMIT) + `\n[cut at ${LIMIT} characters: ask for fewer or shorter passages]`;
  console.log(out);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.stack || err);
    process.exit(1);
  });
}
