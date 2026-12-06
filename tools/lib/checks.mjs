// Deterministic question checks shared by the question workflows (grow-bank and bulk) and the bank tools. A workflow
// script cannot import files, so tools/gen-workflows.mjs copies this file into it (with `export` removed): keep it
// self-contained, plain JavaScript with no imports and no Node or browser APIs.

export const BANNED_HOSTS = [
  'imdb.com', 'espncricinfo.com', 'cricbuzz.com', 'howstat.com', 'olympics.com', 'britannica.com', 'fandom.com',
  'quora.com', 'reddit.com', 'facebook.com', 'instagram.com', 'x.com', 'twitter.com', 'youtube.com', 'youtu.be',
  'pinterest.com', 'tiktok.com', 'scoopwhoop.com', 'buzzfeed.com', 'medium.com', 'blogspot.com', 'wordpress.com',
];
export const WIKI_HOSTS = ['wikipedia.org', 'wikidata.org', 'wikimedia.org', 'wikisource.org'];
export const DATED_WORDS = /\b(still|current|currently|latest|now|recent|recently|record|records|highest|lowest|most|fewest|first|only|ever|so far|to date|youngest|oldest|reigning|longest|shortest|biggest|largest|smallest|fastest)\b/i;
// Years and numbers anywhere are claims that need two sources. Record and award words count only in the question and
// answer, where they carry the claim; in a hint or note they are usually ordinary English ("exists only in Kerala").
export const NUMBERS = /\b(1[89]\d\d|20\d\d|\d{2,})\b/;
export const RECORD_WORDS = /\b(record|records|highest|lowest|most|first|only|never|youngest|oldest|longest|biggest|largest|fastest)\b/i;
export const AWARD_WORDS = /\b(award|awards|won|wins|oscar|oscars|filmfare|medal|medals|champion|champions)\b/i;
export const CLAIM_WORDS = new RegExp(`${RECORD_WORDS.source}|${AWARD_WORDS.source}`, 'i');
export const FIELDS = ['q', 'a', 'hint', 'note'];

export function normText(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[‐-―]/g, '-')
    .replace(/[^a-z0-9ऀ-ॿ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function wordCount(text) {
  const t = String(text || '').trim();
  return t ? t.split(/\s+/).length : 0;
}

export function tokenSet(text) {
  return new Set(normText(text).split(' ').filter((w) => w.length > 2));
}

export function jaccardText(a, b) {
  const x = tokenSet(a);
  const y = tokenSet(b);
  if (!x.size && !y.size) return 1;
  let both = 0;
  x.forEach((w) => {
    if (y.has(w)) both += 1;
  });
  return both / (x.size + y.size - both);
}

// True when one of the answers (4+ characters once normalised) appears as whole words inside the text.
export function leaks(text, answers) {
  const hay = ' ' + normText(text) + ' ';
  return answers.some((ans) => {
    const n = normText(ans);
    return n.length >= 4 && hay.indexOf(' ' + n + ' ') !== -1;
  });
}

export function answersMatch(given, item) {
  const g = normText(given);
  if (!g) return false;
  return [item.a].concat(item.alt || []).some((x) => {
    const n = normText(x);
    if (!n) return false;
    if (g === n) return true;
    return (' ' + g + ' ').indexOf(' ' + n + ' ') !== -1 || (' ' + n + ' ').indexOf(' ' + g + ' ') !== -1;
  });
}

export function hostOf(url) {
  const m = /^https:\/\/([^/?#]+)/i.exec(String(url || ''));
  return m ? m[1].toLowerCase().replace(/^www\./, '').replace(/^m\./, '') : '';
}

function hostIn(host, list) {
  return list.some((h) => host === h || host.endsWith('.' + h));
}

// How a quote is matched against page text, here and in tools/quotes.mjs (the last quote check): case, footnote marks,
// curly quotes, dashes and spacing are ignored; 'loose' keeps only letters and digits.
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

function looseQuote(text) {
  return normQuote(text).replace(/[^a-z0-9ऀ-ॿ]+/g, ' ').trim();
}

export function quoteIn(quote, pageText) {
  const page = normQuote(pageText);
  if (page.includes(normQuote(quote))) return 'exact';
  if (looseQuote(pageText).includes(looseQuote(quote))) return 'loose';
  return null;
}

// A small stable hash (cyrb53) and a canonical form of the fields a verifier signs off on.
export function cyrb53(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

export function signedFields(item) {
  return {
    tier: item.tier,
    format: item.format,
    q: item.q,
    a: item.a,
    alt: item.alt || [],
    options: item.options || [],
    hint: item.hint || '',
    note: item.note || '',
    subjects: item.subjects || [],
    time: item.time || { kind: 'stable' },
    facts: (item.facts || []).map((f) => ({ field: f.field, claim: f.claim, url: f.url, rev: f.rev || null, quote: f.quote })),
  };
}

export function checksum(item) {
  return cyrb53(JSON.stringify(signedFields(item)));
}

// Plain-code checks run before any agent spends time on a candidate. Returns a list of problems (empty means pass).
// ctx: { formats: [...], avoidAnswers: Set, avoidSubjects: Set, seenAnswers: Set, seed: { q } | null, sources }
// sources: 'outside' (default) needs a source outside Wikipedia and Wikidata for numbers, dates, records and awards;
// 'wiki-pair' is for bulk runs, whose code has already matched every year and award to Wikipedia and Wikidata
// (bulkChecks in tools/lib/bulk.mjs) and left out other numbers and records.
export function precheck(item, ctx) {
  const problems = [];
  const say = (code, text) => problems.push({ code, text });
  if (!item || typeof item !== 'object') return [{ code: 'shape', text: 'not an object' }];
  if (![1, 2, 3, 4, 5].includes(item.tier)) say('shape', 'tier must be 1 to 5');
  if (!ctx.formats.includes(item.format)) say('format', `format "${item.format}" is not allowed in this topic`);
  for (const f of ['q', 'a', 'hint', 'note']) {
    if (typeof item[f] !== 'string' || !item[f].trim()) say('shape', `${f} is missing`);
  }
  if (problems.length) return problems;

  const qLimit = item.format === 'plot' ? 60 : item.format === 'quote' ? 45 : 25;
  if (wordCount(item.q) > qLimit) say('length', `question has ${wordCount(item.q)} words (limit ${qLimit})`);
  if (wordCount(item.a) > 8) say('length', 'answer is longer than 8 words');
  if (!Array.isArray(item.subjects) || !item.subjects.length) say('shape', 'subjects are missing');

  const answers = [item.a].concat(item.alt || []);
  if (leaks(item.q, answers)) say('leak', 'the answer appears in the question');
  if (leaks(item.hint, answers)) say('leak', 'the answer appears in the hint');
  if (jaccardText(item.hint, item.q) >= 0.5) say('hint', 'the hint mostly repeats the question');

  const facts = Array.isArray(item.facts) ? item.facts : [];
  for (const f of facts) {
    if (!FIELDS.includes(f.field)) say('facts', `fact field "${f.field}" must be one of q, a, hint, note`);
    if (!/^https:\/\//.test(f.url || '')) say('facts', 'every fact needs an https URL');
    else if (hostIn(hostOf(f.url), BANNED_HOSTS)) say('source', `${hostOf(f.url)} cannot be cited`);
    if (typeof f.quote !== 'string' || !f.quote.trim()) say('facts', 'every fact needs a quote');
    else if (f.quote.length > 200) say('facts', 'a quote is longer than 200 characters');
  }
  // The answer's source is a fact filed under a, or any fact whose quote names the answer: writers sometimes file
  // that quote under the question (in one run, 6 well-sourced chess questions were dropped for it).
  if (!facts.some((f) => f.field === 'a') && !facts.some((f) => leaks(f.quote, answers))) say('facts', 'no source for the answer');
  for (const field of ['hint', 'note']) {
    if (!facts.some((f) => f.field === field)) say('facts', `no source for the ${field}`);
  }

  const text = [item.q, item.a, item.hint, item.note].join(' ');
  if (ctx.sources !== 'wiki-pair' && (NUMBERS.test(text) || CLAIM_WORDS.test(item.q + ' ' + item.a))) {
    const hosts = Array.from(new Set(facts.map((f) => hostOf(f.url)).filter(Boolean)));
    const outside = hosts.filter((h) => !hostIn(h, WIKI_HOSTS));
    if (hosts.length < 2 || !outside.length) say('two-sources', 'numbers, dates, records and awards need two sources, one outside Wikipedia and Wikidata');
  }

  const sentences = text.split(/(?<=[.!?])\s+/);
  const datedWithoutYear = sentences.some((s) => DATED_WORDS.test(s) && !/\b(1[89]\d\d|20\d\d)\b/.test(s));
  const t = item.time || { kind: 'stable' };
  if (datedWithoutYear && t.kind !== 'stable' && !(t.asOf && t.recheckBy)) say('dated', 'a fact that can change needs a year in the sentence or time.asOf and time.recheckBy');
  if (datedWithoutYear && t.kind === 'stable' && !t.why) say('dated', 'mark why a "first/only/record" fact is stable (time.why) or give asOf and recheckBy');

  const ans = normText(item.a);
  if (ctx.avoidAnswers && ctx.avoidAnswers.has(ans)) say('duplicate', 'this answer is already in the bank for this topic');
  if (ctx.seenAnswers && ctx.seenAnswers.has(ans)) say('duplicate', 'this answer was already used in this run');
  if (ctx.avoidSubjects) {
    for (const s of item.subjects || []) {
      if (ctx.avoidSubjects.has(String(s) + '|' + String(item.angle || ''))) say('duplicate', `subject ${s} with angle "${item.angle}" is already in the bank`);
    }
  }
  if (ctx.seed && item.format !== 'quote' && jaccardText(item.q, ctx.seed.q) >= 0.6) say('seed-copy', 'the question reuses too much of the original wording');
  return problems;
}

// Combines the verdicts for one item. Returns { decision: 'accept' | 'fixable' | 'reject', reasons: [...], tier }.
export function judge(item, blind, fact, quality) {
  const reasons = [];
  let fixable = true;
  if (!fact || !quality) return { decision: 'reject', reasons: ['a checker returned no verdict'], tier: item.tier };
  if (fact.verdict === 'fail') {
    fixable = false;
    reasons.push('fact check failed: ' + (fact.issues || []).map((i) => i.text).join('; '));
  } else if (fact.verdict === 'fixable') {
    reasons.push('fact check: ' + (fact.issues || []).map((i) => i.text).join('; '));
  }
  if (fact.answerUnique === false) {
    reasons.push('the answer may not be the only correct one');
  }
  if (quality.verdict === 'fail') {
    fixable = false;
    reasons.push('quality check failed: ' + (quality.issues || []).map((i) => i.text).join('; '));
  } else if (quality.verdict === 'fixable') {
    reasons.push('quality check: ' + (quality.issues || []).map((i) => i.text).join('; '));
  }
  if (quality.categoryFit === false) {
    fixable = false;
    reasons.push('wrong topic');
  }
  if (quality.familySafe === false) {
    fixable = false;
    reasons.push('not family-safe');
  }
  if (quality.hint && (quality.hint.true === false || quality.hint.givesAway || quality.hint.redundant)) reasons.push('hint needs work');
  if (quality.ambiguous) reasons.push('ambiguous');
  const tierGap = Math.abs((quality.tier || item.tier) - item.tier);
  if (tierGap > 1) reasons.push(`tier ${item.tier} looks like tier ${quality.tier}`);
  if (blind && blind.answer && blind.confidence >= 0.6 && !answersMatch(blind.answer, item) && !fact.blindRefuted) {
    reasons.push(`a blind solver answered "${blind.answer}" with confidence ${blind.confidence}`);
  }
  if (!reasons.length) return { decision: 'accept', reasons, tier: quality.tier || item.tier };
  return { decision: fixable ? 'fixable' : 'reject', reasons, tier: quality.tier || item.tier };
}

// A planted wrong item counts as caught by a checker when that checker did not pass it.
export function caught(verdict) {
  return Boolean(verdict) && verdict.verdict !== 'pass';
}
