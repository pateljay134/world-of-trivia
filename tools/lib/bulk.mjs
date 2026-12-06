// The pure pieces of the bulk question pipeline (request #27), shared by its workflow and the bank tools. Writers answer
// in one step from "packs": for each subject, a Wikipedia article's sentences at one revision and its Wikidata claims
// with English labels. Code turns what a writer cites into ordinary sourced facts and checks every span, year, award and
// number before any checker sees an item. tools/gen-workflows.mjs copies this file into the bulk workflow after
// checks.mjs, dropping the import line below: keep it plain JavaScript with no other imports and no Node APIs.

import { normText, quoteIn, RECORD_WORDS } from './checks.mjs';

const YEAR = /\b(1[89]\d\d|20\d\d)\b/g;
const ONE_YEAR = /\b(1[89]\d\d|20\d\d)\b/;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH = `(?:${MONTHS.join('|')}|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\\.?`;
const ORDINAL = '(?:st|nd|rd|th)?';
const FULL_DATE = new RegExp(`\\b(\\d{1,2})${ORDINAL} (?:of )?(${MONTH}),? (1[89]\\d\\d|20\\d\\d)\\b|\\b(${MONTH}) (\\d{1,2})${ORDINAL},? (1[89]\\d\\d|20\\d\\d)\\b`, 'gi');
// A month next to a number that is not a full date ("March 1990", "the 5th of March") cannot be matched exactly.
const MONTH_NEAR_NUMBER = new RegExp(`\\b${MONTH} \\d|\\d${ORDINAL} (?:of )?${MONTH}\\b`, 'i');
// Bulk runs' award words: the research runs' list in checks.mjs plus wins, prizes and medal colours.
const AWARD_WORDS_BULK = /\b(awards?|awarded|won|win|wins|winners?|winning|prizes?|troph(?:y|ies)|medals?|gold|silver|bronze|oscars?|filmfare|champions?|championships?)\b/i;
// Wikidata properties whose value is the subject's own date: release, birth, founding, start, end, event date.
const DATE_PROPS = ['P577', 'P569', 'P571', 'P580', 'P582', 'P585'];
// Words too common in award names to show which award a sentence names.
const AWARD_FILLER = new Set(['award', 'awards', 'best', 'national', 'film', 'films', 'india', 'indian', 'the', 'for', 'and', 'prize', 'medal', 'men', 'mens', 'women', 'womens', 'team']);
// Wikidata properties that back an award, a medal or a win: award received, winner, victory.
export const AWARD_PROPS = ['P166', 'P1346', 'P2522'];

// "S3.s12" is sentence 12 of pack S3; "S3.w4" is its fourth Wikidata claim.
export function resolveRef(ref, packs) {
  const m = /^(S\d+)\.([sw])(\d+)$/.exec(String(ref || '').trim());
  if (!m) return null;
  const pack = packs.find((p) => p.id === m[1]);
  if (!pack) return null;
  const list = m[2] === 's' ? pack.sentences : pack.claims;
  const index = Number(m[3]) - 1;
  if (!Array.isArray(list) || index < 0 || index >= list.length) return null;
  return { pack, kind: m[2], index, sentence: m[2] === 's' ? list[index] : null, claim: m[2] === 'w' ? list[index] : null };
}

export function claimText(c) {
  return `${c.label}: ${c.text}${c.qualifier ? ` (${c.qualifier.label}: ${c.qualifier.text})` : ''}`;
}

// A writer's items with keys given by code, "<task>-1", "<task>-2" ... in order. Writers do not always follow the key
// format (one numbered by subject, so two writers both had "guj-2-1"), and the blind answers and duplicate checks are
// matched by key, so the workflow and ingest both re-key the same way before anything else.
export function keyed(items, taskId) {
  return (items || []).map((raw, i) => Object.assign({}, raw, { key: `${taskId}-${i + 1}` }));
}

// What a writer sees for one subject.
export function packText(pack) {
  const lines = [`${pack.id}: ${pack.title} (English Wikipedia, ${pack.views} views in the last 60 days)`];
  pack.sentences.forEach((s, i) => lines.push(`${pack.id}.s${i + 1} ${s}`));
  if (pack.claims.length) lines.push(`${pack.id} on Wikidata (${pack.qid}):`);
  pack.claims.forEach((c, i) => lines.push(`${pack.id}.w${i + 1} ${claimText(c)}`));
  return lines.join('\n');
}

// What a checker sees as an item's evidence: each cited sentence in full and each cited Wikidata claim, once.
export function evidenceFor(raw, packs) {
  const lines = [];
  const seen = new Set();
  for (const f of raw.facts || []) {
    const r = resolveRef(f.ref, packs);
    if (!r || seen.has(f.ref)) continue;
    seen.add(f.ref);
    lines.push(r.kind === 's' ? `${f.ref} (${r.pack.title}): ${r.sentence}` : `${f.ref} (${r.pack.title} on Wikidata): ${claimText(r.claim)}`);
  }
  return lines;
}

// A writer's item as an ordinary question with sourced facts, the shape ingest, quotes and merge already use. A sentence
// becomes a Wikipedia quote at the pack's revision. A Wikidata claim becomes a fact whose quote is the literal value in
// the entity JSON (a time string or an item id), which is what tools/quotes.mjs can find again; its claim text is
// written here from the labels, not by the agent.
export function toItem(raw, packs) {
  const facts = [];
  const qids = [];
  for (const f of raw.facts || []) {
    const r = resolveRef(f.ref, packs);
    if (!r) continue;
    if (r.pack.qid && !qids.includes(r.pack.qid)) qids.push(r.pack.qid);
    if (r.kind === 's') {
      facts.push({ field: f.field, claim: f.claim, url: r.pack.url, rev: r.pack.rev, quote: String(f.span || '') });
      continue;
    }
    const url = `https://www.wikidata.org/wiki/${r.pack.qid}`;
    const claim = `${r.pack.title} on Wikidata: ${claimText(r.claim)}`;
    facts.push({ field: f.field, claim, url, quote: r.claim.value });
    if (r.claim.qualifier) facts.push({ field: f.field, claim, url, quote: r.claim.qualifier.value });
  }
  const main = (packs.find((p) => p.id === raw.subject) || {}).qid;
  const subjects = (main ? [main] : []).concat(qids.filter((q) => q !== main)).map((q) => `wd:${q}`);
  const item = {
    key: raw.key,
    tier: raw.tier,
    tierWhy: raw.tierWhy,
    format: raw.format,
    q: raw.q,
    a: raw.a,
    alt: raw.alt || [],
    options: raw.options || [],
    hint: raw.hint,
    note: raw.note,
    subjects,
    angle: raw.angle || '',
    time: raw.time || { kind: 'stable' },
    facts,
  };
  if (raw.industry) item.industry = raw.industry;
  return item;
}

function namesAnswer(text, answers) {
  const hay = ' ' + normText(text) + ' ';
  return answers.some((a) => {
    const n = normText(a);
    return Boolean(n) && hay.indexOf(' ' + n + ' ') !== -1;
  });
}

function isoDate(year, month, day) {
  const m = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(month.toLowerCase().slice(0, 3)) + 1;
  return `${year}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// The text without a phrase, matched as whole words only.
function stripWhole(text, phrase) {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, 'gu'), '$1 ');
}

// True when the cited sentences name an award: every distinctive word of its label appears in them.
function namesAward(label, spans) {
  const hay = ' ' + normText(spans) + ' ';
  const words = normText(label).split(' ').filter((w) => w.length > 2 && !AWARD_FILLER.has(w));
  return words.length ? words.every((w) => hay.indexOf(' ' + w + ' ') !== -1) : hay.indexOf(' ' + normText(label) + ' ') !== -1;
}

// Code checks on a writer's item before it is converted. Returns a list of problems (empty means pass).
// - every ref is a sentence or claim in the packs, and every span is copied from its sentence (200 characters or fewer);
// - a cited sentence or claim names the answer;
// - the source rule (Jay, 2026-12-06, tightened after the review the same day): every year in the question, answer,
//   hint or note (outside a cited title) appears in a cited sentence and equals a cited Wikidata date of the item's main
//   subject (an award's point in time or another subject's date never counts); a full date equals such a date exactly;
//   an award, medal or win cites a Wikidata award, winner or victory claim and a sentence that names it; any other number
//   of two or more digits (decades and ordinals too), a month without a full date, and records, firsts, "only", "never"
//   and superlatives in the question or answer, are left out of bulk runs.
export function bulkChecks(raw, packs) {
  const problems = [];
  const say = (code, text) => problems.push({ code, text });
  const cited = [];
  for (const f of Array.isArray(raw.facts) ? raw.facts : []) {
    const r = resolveRef(f.ref, packs);
    if (!r) {
      say('ref', `"${f.ref}" is not a sentence or Wikidata claim in the packs`);
      continue;
    }
    if (r.kind === 's') {
      const span = String(f.span || '');
      if (!span.trim()) say('span', `${f.ref} needs a span copied from the sentence`);
      else if (span.length > 200) say('span', `the span for ${f.ref} is longer than 200 characters`);
      else if (!quoteIn(span, r.sentence)) say('span', `the span for ${f.ref} is not in that sentence`);
    }
    cited.push(Object.assign({ field: f.field, span: f.span }, r));
  }
  if (!cited.length) say('facts', 'no fact cites the packs');
  if (problems.length) return problems;

  const answers = [raw.a].concat(raw.alt || []).filter(Boolean);
  if (!cited.some((c) => namesAnswer(c.kind === 's' ? c.span : c.claim.text, answers))) say('facts', 'no cited sentence or Wikidata claim names the answer');

  const spans = cited.filter((c) => c.kind === 's').map((c) => c.span).join(' \n ');
  const subject = packs.find((p) => p.id === raw.subject);
  const dated = cited.filter((c) => c.kind === 'w' && c.pack === subject && DATE_PROPS.indexOf(c.claim.prop) !== -1 && c.claim.year).map((c) => c.claim);
  // Numbers inside a cited subject's title, or inside an answer that holds no year, are part of a name ("3 Idiots").
  const named = Array.from(new Set(cited.map((c) => c.pack.title.replace(/ \([^)]*\)$/, '')))).concat(answers.filter((a) => !ONE_YEAR.test(a)));
  let text = [raw.q, raw.a, raw.hint, raw.note].join(' \n ');
  for (const t of named.filter((t) => /\d/.test(t)).sort((x, y) => y.length - x.length)) text = stripWhole(text, t);

  text = text.replace(FULL_DATE, (whole, d1, m1, y1, m2, d2, y2) => {
    const iso = isoDate(y1 || y2, m1 || m2, d1 || d2);
    if (!dated.some((c) => c.date === iso)) say('source', `the date "${whole}" needs a cited Wikidata date of the main subject that matches it`);
    if (!new RegExp(`\\b${y1 || y2}\\b`).test(spans)) say('source', `the date "${whole}" needs a cited Wikipedia sentence that gives its year`);
    return ' ';
  });
  if (MONTH_NEAR_NUMBER.test(text)) say('bulk-excluded', 'a month without a full date cannot be checked exactly');
  for (const m of text.matchAll(YEAR)) {
    const year = Number(m[1]);
    if (!dated.some((c) => c.year === year)) say('source', `the year ${year} needs a cited Wikidata date of the main subject in that year`);
    if (!new RegExp(`\\b${year}\\b`).test(spans)) say('source', `the year ${year} needs a cited Wikipedia sentence that gives it`);
  }
  text = text.replace(YEAR, ' ');
  if (/(?<![A-Za-z])\d{2,}/.test(text)) say('bulk-excluded', 'numbers other than years (counts, decades, ordinals, sizes) are left out of bulk runs');
  if (RECORD_WORDS.test(raw.q + ' ' + raw.a)) say('bulk-excluded', 'records, firsts, "only", "never" and superlatives are left out of bulk runs');
  if (AWARD_WORDS_BULK.test(raw.q + ' ' + raw.a)) {
    const awards = cited.filter((c) => c.kind === 'w' && AWARD_PROPS.indexOf(c.claim.prop) !== -1);
    if (!awards.length) say('source', 'an award, medal or win needs a cited Wikidata award, winner or victory claim');
    else if (!awards.some((c) => namesAward(c.claim.text, spans))) say('source', 'an award, medal or win needs a cited Wikipedia sentence that names it');
  }
  return problems;
}

// Planted errors for one check batch, made by code from real candidates of another batch, so a copy never sits next to
// its original. Each entry is { key, item, facts, evidence, blind } like a real one, plus the planted error.
// - fact: the question's year moved by a few years, or the answer swapped for another candidate's;
// - quality: the level moved three steps, against the guide's rubric.
export function plantErrors(sources) {
  const out = [];
  const oneYear = /\b(1[89]\d\d|20\d\d)\b/;
  const fromYear = sources.find((s) => oneYear.test(s.item.q));
  if (fromYear) {
    const year = oneYear.exec(fromYear.item.q)[1];
    const moved = String(Number(year) - (Number(year) % 2 ? 3 : 4));
    out.push(planted(fromYear, { q: fromYear.item.q.replace(year, moved) }, ['fact'], `the year in the question was moved from ${year} to ${moved}`));
  } else {
    const a = sources[0];
    const b = a && sources.find((s) => s !== a && normText(s.item.a) !== normText(a.item.a));
    if (a && b) out.push(planted(a, { a: b.item.a, alt: [] }, ['fact'], `the answer was swapped for "${b.item.a}"`));
  }
  const used = out.length ? out[0].source : null;
  const shiftable = sources.find((s) => s !== used && [1, 2, 4, 5].includes(s.item.tier));
  if (shiftable) {
    const tier = shiftable.item.tier <= 2 ? 5 : 1;
    out.push(planted(shiftable, { tier }, ['quality'], `the level was moved from ${shiftable.item.tier} to ${tier}`));
  }
  return out.map((p) => ({ entry: p.entry, mustCatch: p.mustCatch, plantedError: p.plantedError }));
}

function planted(source, change, mustCatch, plantedError) {
  return { source, mustCatch, plantedError, entry: Object.assign({}, source, { item: Object.assign({}, source.item, change) }) };
}

// A hand-written planted error from pipeline/canaries.json, shaped like a bulk entry: its quotes become its evidence.
export function staticPlanted(canary, index) {
  const id = `S${90 + index}`;
  const facts = (canary.item.facts || []).map((f, i) => ({ field: f.field, claim: f.claim, ref: `${id}.s${i + 1}` }));
  const evidence = (canary.item.facts || []).map((f, i) => {
    const title = decodeURIComponent(String(f.url).replace(/^.*\/wiki\//, '').replace(/^https?:\/\/(www\.)?/, '')).replace(/_/g, ' ');
    return `${id}.s${i + 1} (${title}): ${f.quote}`;
  });
  return { entry: { key: canary.key, item: canary.item, facts, evidence, blind: null }, mustCatch: canary.mustCatch, plantedError: canary.plantedError };
}
