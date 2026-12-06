// Category art and cards.

import { h } from '../dom.js';
import { icon } from '../art.js';
import { t } from '../strings.js';
import { theme, questionCount } from '../state.js';

export function catBubble(cat, size = 44) {
  return h('span', { class: 'bubble', style: { '--c': cat.color } }, icon(cat.art, theme().art, { size }));
}

// Topic groups for long lists, in display order; a topic's domain decides its group.
const TOPIC_GROUPS = [
  { id: 'film', domains: ['film'] },
  { id: 'tv', domains: ['tv'] },
  { id: 'music', domains: ['music'] },
  { id: 'sport', domains: ['sport'] },
  { id: 'people', domains: ['people'] },
  { id: 'knowledge', domains: ['knowledge'] },
  { id: 'culture', domains: ['culture', 'food'] },
  { id: 'business', domains: ['business'] },
];

// [{ id, cats }] in group order, topics in file order; a topic with a domain no group lists goes under "other".
export function groupTopics(cats) {
  const known = TOPIC_GROUPS.reduce((all, g) => all.concat(g.domains), []);
  return TOPIC_GROUPS.map((g) => ({ id: g.id, cats: cats.filter((c) => g.domains.indexOf(c.domain) !== -1) }))
    .concat([{ id: 'other', cats: cats.filter((c) => known.indexOf(c.domain) === -1) }])
    .filter((g) => g.cats.length);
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
