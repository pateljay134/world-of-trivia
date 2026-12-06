// One normal form for question and answer text, so "Déjà Vu", "deja-vu" and "DEJA VU" compare equal, plus the
// whole-word check that stops one question from giving away the answer to another.

// Combining marks that NFKD splits off letters: accents, cedillas, tildes and the like.
const MARKS = /[̀-ͯ᪰-᫿᷀-᷿⃐-⃿︠-︯]/g;
const QUOTES = /[‘’‚‛′‵ʼ`]/g;
const DOUBLE_QUOTES = /[“”„‟″‶«»]/g;
const DASHES = /[‐-―−⸺⸻﹘﹣－]/g;
// ASCII and Latin-1 punctuation and symbols, the General Punctuation block, arrows, supplemental and CJK
// punctuation, and the Devanagari dandas. Letters and digits of every script are kept.
const PUNCT =
  /[\u0000-/:-@[-`{-¿×÷ -⁯←-⇿⸀-⹿　-〿।॥]/g;
const MIN_ANSWER = 4;

export function norm(text) {
  if (text === null || text === undefined) return '';
  return String(text)
    .normalize('NFKD')
    .replace(MARKS, '')
    .toLowerCase()
    .replace(QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"')
    .replace(DASHES, '-')
    .replace(/(\d),(?=\d)/g, '$1') // 1,00,000 and 100000 are the same number
    .replace(/'/g, '') // an apostrophe joins: "don't" and "dont" are the same word
    .replace(PUNCT, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokens(text) {
  const n = norm(text);
  return n ? n.split(' ') : [];
}

// Shared tokens over all tokens of the two texts; 0 when both are empty.
export function jaccard(a, b) {
  const left = new Set(tokens(a));
  const right = new Set(tokens(b));
  let shared = 0;
  left.forEach((t) => {
    if (right.has(t)) shared += 1;
  });
  const all = left.size + right.size - shared;
  return all ? shared / all : 0;
}

// True when one of the answers, 4 or more characters long once normalized, appears in the text as whole words.
// Shorter answers ("Om", "UK") turn up in too many sentences to count as giving anything away.
export function containsAnswer(text, answers) {
  const hay = ' ' + norm(text) + ' ';
  const list = Array.isArray(answers) ? answers : [answers];
  return list.some((answer) => {
    const needle = norm(answer);
    return needle.length >= MIN_ANSWER && hay.indexOf(' ' + needle + ' ') !== -1;
  });
}

// An emoji question is a sentence followed by a row of emoji ("Name the Hindi film: 👩 👻 2️⃣"). Splits off that row
// so only the emoji are shown large; a keycap such as 2️⃣ counts as emoji, a bare digit does not. When the text does
// not end in emoji, everything stays in `text`.
const PICTOGRAPH = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;

export function splitEmojiClue(q) {
  const graphemes = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(String(q || '')), (g) => g.segment);
  let i = graphemes.length;
  while (i > 0 && (/^\s+$/.test(graphemes[i - 1]) || PICTOGRAPH.test(graphemes[i - 1]))) i -= 1;
  const emoji = graphemes.slice(i).join('').trim();
  if (!emoji || !PICTOGRAPH.test(emoji)) return { text: String(q || ''), emoji: '' };
  return { text: graphemes.slice(0, i).join('').trim(), emoji };
}
