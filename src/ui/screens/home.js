import { h } from '../dom.js';
import { href } from '../router.js';
import { t } from '../strings.js';
import { state } from '../state.js';
import { page, notReady, previewBanner, logoMark } from '../components/chrome.js';
import { catCard } from '../components/cats.js';

export function home() {
  const waiting = notReady();
  if (waiting) return waiting;
  return page(
    h(
      'section',
      { class: 'hero' },
      h('div', { class: 'hero-mark' }, logoMark()),
      h('h1', { class: 'hero-title', text: t('app.name') }),
      h('p', { class: 'hero-tag', text: t('app.tagline') }),
      h(
        'div',
        { class: 'hero-actions' },
        h('a', { class: 'btn primary big', href: href('new') }, t('home.new')),
        h('a', { class: 'btn big', href: href('how') }, t('home.how'))
      )
    ),
    previewBanner(),
    h(
      'section',
      { class: 'section' },
      h('div', { class: 'section-head' }, h('h2', { text: t('home.topics') }), h('p', { class: 'muted', text: t('home.topicsHelp') })),
      h('div', { class: 'cat-grid' }, state.data.categories.map(catCard))
    )
  );
}
