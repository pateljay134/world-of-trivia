import { test } from 'node:test';
import assert from 'node:assert/strict';
import { norm, tokens, jaccard, containsAnswer, splitEmojiClue } from '../../src/core/text.js';

test('norm folds accents, case, quotes, dashes, punctuation and spaces', () => {
  const cases = [
    ['Café Déjà Vu', 'cafe deja vu'],
    ['Señor  São-Paulo', 'senor sao paulo'],
    ['Don’t Stop', 'dont stop'],
    ["Don't Stop", 'dont stop'],
    ['Spider–Man', 'spider man'],
    ['Spider-Man', 'spider man'],
    ['x − y', 'x y'],
    ['“Quoted” text!', 'quoted text'],
    ['1,00,000 rupees', '100000 rupees'],
    ['ﬁve Ｆｕｌｌ', 'five full'],
    ['  Hello,\n  World!  ', 'hello world'],
    ['नमस्ते दुनिया।', 'नमस्ते दुनिया'],
  ];
  for (const [input, want] of cases) assert.equal(norm(input), want, input);
  assert.equal(norm(null), '');
  assert.equal(norm(undefined), '');
  assert.equal(norm(42), '42');
});

test('tokens splits normalized text into words', () => {
  assert.deepEqual(tokens('The  Quick, brown fox!'), ['the', 'quick', 'brown', 'fox']);
  assert.deepEqual(tokens('   '), []);
});

test('jaccard compares the two token sets', () => {
  assert.equal(jaccard('a b c', 'C, B, A'), 1);
  assert.equal(jaccard('a b c', 'x y'), 0);
  assert.equal(jaccard('a b c', 'b c d'), 0.5);
  assert.equal(jaccard('a a b', 'a b b'), 1);
  assert.equal(jaccard('', ''), 0);
});

test('containsAnswer finds answers of 4 or more characters as whole words', () => {
  assert.equal(containsAnswer('Sample question about the Saffron Kite festival', ['saffron kite']), true);
  assert.equal(containsAnswer('Sample question about SAFFRON-KITE', 'Saffron Kite'), true);
  assert.equal(containsAnswer('Sample question about Déjà Vu', ['Other', 'deja vu']), true);
  assert.equal(containsAnswer('Sample question about saffron kites', ['Saffron Kite']), false);
  assert.equal(containsAnswer('Sample question about Kolkata', ['Kolkat']), false);
  assert.equal(containsAnswer('Sample question about the sea', ['sea']), false);
  assert.equal(containsAnswer('Sample question about Om', ['Om']), false);
  assert.equal(containsAnswer('', ['anything']), false);
});

test('an emoji question splits into its sentence and the emoji row that ends it', () => {
  assert.deepEqual(splitEmojiClue('Name the Hindi film: 👩 👻 2️⃣'), { text: 'Name the Hindi film:', emoji: '👩 👻 2️⃣' });
  assert.deepEqual(splitEmojiClue('Name the 2015 Hindi thriller these emoji describe: 📺 🎬 🗓️ 🚔'), { text: 'Name the 2015 Hindi thriller these emoji describe:', emoji: '📺 🎬 🗓️ 🚔' });
  assert.deepEqual(splitEmojiClue('Which Hindi film do these emoji spell out? 👨‍🎓 👨‍🎓 🤪 ⚙️'), { text: 'Which Hindi film do these emoji spell out?', emoji: '👨‍🎓 👨‍🎓 🤪 ⚙️' });
  assert.deepEqual(splitEmojiClue('🎸 💍 ✈️ 🇨🇿'), { text: '', emoji: '🎸 💍 ✈️ 🇨🇿' });
  assert.deepEqual(splitEmojiClue('A film of 2015 🎬'), { text: 'A film of 2015', emoji: '🎬' }, 'a bare year stays in the sentence');
  assert.deepEqual(splitEmojiClue('🎬 Name this film'), { text: '🎬 Name this film', emoji: '' });
});
