import { h } from '../dom.js';
import { href } from '../router.js';
import { t } from '../strings.js';
import { state } from '../state.js';
import { page, notReady, previewBanner, logoMark } from '../components/chrome.js';
import { catCard, groupTopics } from '../components/cats.js';
import { services } from '../services.js';

export function home() {
  const waiting = notReady();
  if (waiting) return waiting;
  const resume = h('div', { class: 'home-continue' });
  const newGame = h('a', { class: 'btn primary big', href: href('new') }, t('home.new'));
  const node = page(
    h(
      'section',
      { class: 'hero' },
      h('div', { class: 'hero-mark' }, logoMark()),
      h('h1', { class: 'hero-title', text: t('app.name') }),
      h('p', { class: 'hero-tag', text: t('app.tagline') }),
      resume,
      h(
        'div',
        { class: 'hero-actions' },
        newGame,
        h('a', { class: 'btn big', href: href('saves') }, t('home.saves')),
        h('a', { class: 'btn big', href: href('how') }, t('home.how'))
      )
    ),
    previewBanner(),
    h(
      'section',
      { class: 'section' },
      h('div', { class: 'section-head' }, h('h2', { text: t('home.topics') }), h('p', { class: 'muted', text: t('home.topicsHelp') })),
      groupTopics(state.data.categories).map((g) => h('div', { class: 'cat-group' },
        h('h3', { class: 'cat-group-title', text: t('group.' + g.id) }),
        h('div', { class: 'cat-grid' }, g.cats.map(catCard))))
    )
  );
  // A game in progress becomes the main action.
  const afterMount = () =>
    services.saves.loadActive().then((save) => {
      if (!save || save.status === 'finished' || !resume.isConnected) return;
      resume.appendChild(h('a', { class: 'btn primary big', href: href(`play/${save.id}`) }, t('home.continue', { name: save.name })));
      newGame.className = 'btn big';
    });
  return { node, afterMount };
}
