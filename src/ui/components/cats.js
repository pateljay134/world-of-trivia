// Category art and cards.

import { h } from '../dom.js';
import { icon } from '../art.js';
import { t } from '../strings.js';
import { theme, questionCount } from '../state.js';

export function catBubble(cat, size = 44) {
  return h('span', { class: 'bubble', style: { '--c': cat.color } }, icon(cat.art, theme().art, { size }));
}

export function catChip(cat) {
  const n = questionCount(cat.id);
  return h('span', { class: 'cat-chip' + (n ? '' : ' soon') }, catBubble(cat, 26), h('span', { class: 'cat-chip-name', text: cat.name }));
}

export function catCard(cat) {
  const n = questionCount(cat.id);
  return h(
    'div',
    { class: 'cat-card' + (n ? '' : ' soon') },
    catBubble(cat, 46),
    h(
      'div',
      { class: 'cat-text' },
      h('b', { text: cat.name }),
      h('small', { text: cat.subtitle }),
      h('span', { class: 'tag' + (n ? ' good' : ''), text: n ? t('cat.count', { n }) : t('cat.soon') })
    )
  );
}
