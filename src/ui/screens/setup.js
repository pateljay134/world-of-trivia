import { h } from '../dom.js';
import { href } from '../router.js';
import { t } from '../strings.js';
import { state } from '../state.js';
import { page, notReady } from '../components/chrome.js';
import { catCard } from '../components/cats.js';

export function setup() {
  const waiting = notReady();
  if (waiting) return waiting;
  return page(
    h('h1', { text: t('setup.title') }),
    h('div', { class: 'banner', role: 'note' }, h('p', { text: t('setup.soon') }), h('a', { class: 'btn small', href: href('new') }, t('new.quick'))),
    h('section', { class: 'section' }, h('h2', { text: t('setup.topics') }), h('div', { class: 'cat-grid' }, state.data.categories.map(catCard)))
  );
}
