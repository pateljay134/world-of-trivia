import { h, clear } from '../dom.js';
import { href } from '../router.js';
import { t } from '../strings.js';
import { state, category, questionCount } from '../state.js';
import { page, notReady, logoMark } from '../components/chrome.js';
import { catCard, catBubble, groupTopics, groupLook } from '../components/cats.js';
import { services } from '../services.js';

// The primary group whose tree is open (one at a time) and the sections folded inside it (Jay's feedback #16).
let openGroup = null;
const folded = {};

function counted(topics) {
  return t('home.groupCount', { topics: topics.length, n: topics.reduce((n, id) => n + questionCount(id), 0) });
}

// A primary group as a card with its icon and counts; a click opens its tree and a second click closes it.
function groupCard(g, isOpen, toggle) {
  const look = groupLook(g.id);
  return h('button', {
    class: 'cat-card group-card' + (isOpen ? ' open' : ''),
    type: 'button',
    'aria-expanded': String(isOpen),
    dataset: { group: g.id },
    onClick: toggle,
  },
  catBubble(look, 46),
  h('div', { class: 'cat-text' }, h('b', { text: t('group.' + g.id) }), h('small', { text: counted(g.cats.map((c) => c.id)) })),
  h('span', { class: 'group-caret', 'aria-hidden': 'true', text: isOpen ? '\u25BE' : '\u25B8' }));
}

// The open group's tree: each section folds on its own and holds its topic cards.
function groupTree(g) {
  const sections = state.data.sections.filter((s) => s.group === g.id);
  const inSections = new Set(sections.reduce((all, s) => all.concat(s.topics), []));
  const loose = g.cats.filter((c) => !inSections.has(c.id));
  return h('div', { class: 'home-tree', role: 'region', 'aria-label': t('group.' + g.id) },
    sections.map((s) => {
      const node = h('details', { class: 'home-section', open: !folded[s.id] },
        h('summary', null, catBubble(s, 32), h('b', { class: 'home-section-name', text: s.name }), h('small', { class: 'muted', text: counted(s.topics) })),
        h('div', { class: 'cat-grid' }, s.topics.map(category).filter(Boolean).map(catCard)));
      node.addEventListener('toggle', () => { folded[s.id] = !node.open; });
      return node;
    }),
    loose.length ? h('div', { class: 'cat-grid' }, loose.map(catCard)) : null);
}

function topicGroups() {
  const box = h('div', { class: 'home-groups' });
  function draw(focus) {
    clear(box);
    for (const g of groupTopics(state.data.categories)) {
      const isOpen = openGroup === g.id;
      box.appendChild(groupCard(g, isOpen, () => {
        openGroup = isOpen ? null : g.id;
        draw(g.id);
      }));
      if (isOpen) box.appendChild(groupTree(g));
    }
    if (focus) {
      const card = box.querySelector(`[data-group="${focus}"]`);
      if (card) card.focus();
    }
  }
  draw(null);
  return box;
}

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
    h(
      'section',
      { class: 'section' },
      h('div', { class: 'section-head' }, h('h2', { text: t('home.topics') }), h('p', { class: 'muted', text: t('home.topicsHelp') })),
      topicGroups()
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
