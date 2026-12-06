import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateAll, readThemes } from '../tools/bank.mjs';
import { checkTheme, CONTRAST_PAIRS } from '../src/core/theme.js';
import { contrast, parseColor } from '../src/core/color.js';

test('data files, themes, icons and presets pass validation', async () => {
  const errors = await validateAll({ strict: true });
  assert.deepEqual(errors, []);
});

test('every theme has every token and reaches WCAG AA on its text pairs', async () => {
  for (const theme of await readThemes()) {
    assert.deepEqual(checkTheme(theme), [], `theme ${theme.id}`);
    for (const [fg, bg] of CONTRAST_PAIRS) {
      assert.ok(contrast(theme.tokens[fg], theme.tokens[bg]) >= 4.5, `${theme.id}: ${fg} on ${bg}`);
    }
  }
});

test('colour parsing and contrast match known values', () => {
  assert.deepEqual(parseColor('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(parseColor('rgba(0, 0, 0, 0.5)'), { r: 0, g: 0, b: 0, a: 0.5 });
  assert.equal(parseColor('url(x)'), null);
  assert.equal(parseColor('red'), null);
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  assert.equal(contrast('#777777', '#777777'), 1);
});
