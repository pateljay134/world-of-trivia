// Category art and cards.

import { h } from '../dom.js';
import { icon } from '../art.js';
import { t } from '../strings.js';
import { theme, questionCount } from '../state.js';
import { GROUPS } from '../../core/groups.js';

export function catBubble(cat, size = 44) {
  return h('span', { class: 'bubble', style: { '--c': cat.color } }, icon(cat.art, theme().art, { size }));
}

// How each primary group shows on the home page: its icon and colour.
const GROUP_LOOK = {
  film: { art: 'clapper', color: '#7f1d1d' },
  tv: { art: 'tv', color: '#4c1d95' },
  music: { art: 'note', color: '#831843' },
  sport: { art: 'trophy', color: '#064e3b' },
  people: { art: 'bust', color: '#6b3a1e' },
  knowledge: { art: 'compass', color: '#1e3a5f' },
  culture: { art: 'lantern', color: '#7a2e5a' },
  business: { art: 'tag', color: '#334155' },
};

export function groupLook(id) {
  return GROUP_LOOK[id] || { art: 'fallback', color: '#3f3f46' };
}

// [{ id, cats }] in group order, topics in file order; a topic with a domain no group lists goes under "other".
export function groupTopics(cats) {
  const known = GROUPS.reduce((all, g) => all.concat(g.domains), []);
  return GROUPS.map((g) => ({ id: g.id, cats: cats.filter((c) => g.domains.indexOf(c.domain) !== -1) }))
    .concat([{ id: 'other', cats: cats.filter((c) => known.indexOf(c.domain) === -1) }])
    .filter((g) => g.cats.length);
}

// Verified questions for a topic, or for all of a section's topics.
export function countOf(item) {
  return item && Array.isArray(item.topics) ? item.topics.reduce((n, id) => n + questionCount(id), 0) : questionCount(item.id);
}

export function catChip(cat) {
  const n = countOf(cat);
  return h('span', { class: 'cat-chip' + (n ? '' : ' soon') }, catBubble(cat, 26), h('span', { class: 'cat-chip-name', text: cat.name }));
}

export function catCard(cat) {
  const n = countOf(cat);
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
