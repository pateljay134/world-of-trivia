// New game: region chips, quick-start cards, and the Ready sheet where teams are named before the board opens.

import { h } from '../dom.js';
import { href, go } from '../router.js';
import { t, plural } from '../strings.js';
import { state, theme, topicOrSection } from '../state.js';
import { page, notReady } from '../components/chrome.js';
import { catChip, catBubble, countOf } from '../components/cats.js';
import { openModal, closeModal } from '../components/modal.js';
import { teamEditor, defaultTeams } from '../components/teams.js';
import { startGame, configFromPreset } from '../game/session.js';

const MINUTES_PER_TILE = 1.5;

// The topics and sections a quick start's columns use, each once, in round order.
export function presetCats(p) {
  const seen = new Set();
  const out = [];
  for (const r of p.rounds) {
    for (const id of r.cats) {
      if (seen.has(id)) continue;
      seen.add(id);
      const cat = topicOrSection(id);
      if (cat) out.push(cat);
    }
  }
  return out;
}

// How many topics a quick start draws from: a section column counts all of its topics.
function topicCount(p) {
  return new Set(presetCats(p).reduce((all, c) => all.concat(c.topics || [c.id]), [])).size;
}

function presetMeta(p) {
  const tiles = p.rounds.reduce((sum, r) => sum + r.cats.length * r.rows, 0);
  const minutes = Math.round((tiles * MINUTES_PER_TILE + (p.final && p.final.on ? 5 : 0)) / 5) * 5;
  return [
    plural('quick.round', p.rounds.length),
    t('quick.topics', { n: topicCount(p) }),
    p.final && p.final.on ? t('quick.final') : null,
    t('quick.minutes', { n: minutes }),
  ]
    .filter(Boolean)
    .join(' · ');
}

function quickCard(p) {
  return h(
    'a',
    { class: 'quick card', href: href('new/' + p.id) },
    h('span', { class: 'quick-art' }, presetCats(p).slice(0, 3).map((cat) => catBubble(cat, 38))),
    h('b', { class: 'quick-name', text: p.name }),
    h('span', { class: 'quick-blurb', text: p.blurb }),
    h('span', { class: 'quick-meta', text: presetMeta(p) })
  );
}

function customCard() {
  return h(
    'a',
    { class: 'quick card custom', href: href('setup') },
    h('span', { class: 'quick-art' }, h('span', { class: 'bubble plus', 'aria-hidden': 'true' }, '+')),
    h('b', { class: 'quick-name', text: t('new.custom') }),
    h('span', { class: 'quick-blurb', text: t('new.customBlurb') })
  );
}

function regionChips() {
  return h(
    'div',
    { class: 'chips', role: 'group', 'aria-label': t('new.region') },
    h('span', { class: 'chips-label', text: t('new.region') }),
    state.data.editions.map((e) =>
      e.status === 'active'
        ? h('button', { class: 'chip', type: 'button', 'aria-pressed': 'true' }, e.name)
        : h('button', { class: 'chip', type: 'button', disabled: true, title: e.blurb }, e.name, h('span', { class: 'chip-note', text: t('new.soon') }))
    )
  );
}

export function newgame(args) {
  const waiting = notReady();
  if (waiting) return waiting;
  const edition = (state.data.editions.find((e) => e.default) || state.data.editions[0] || {}).id;
  const presets = state.data.presets.filter((p) => p.edition === edition);
  const node = page(
    h('h1', { text: t('new.title') }),
    regionChips(),
    h(
      'section',
      { class: 'section' },
      h('div', { class: 'section-head' }, h('h2', { text: t('new.quick') }), h('p', { class: 'muted', text: t('new.quickHelp') })),
      h('div', { class: 'quick-grid' }, presets.map(quickCard), customCard())
    )
  );
  const preset = args[0] && state.data.presetById[args[0]];
  return preset ? { node, afterMount: () => openReady(preset) } : node;
}

function ensureDraft(p) {
  if (!state.draft || state.draft.presetId !== p.id) state.draft = { presetId: p.id, teams: defaultTeams(p.teams) };
  return state.draft;
}

function openReady(p) {
  const draft = ensureDraft(p);
  const look = theme();
  const status = h('p', { class: 'bad small', role: 'status' });
  const start = h('button', { class: 'btn primary big', type: 'button', 'data-primary': '1' }, t('ready.start'));
  start.addEventListener('click', () => {
    start.disabled = true;
    const name = `${p.name}, ${new Date().toLocaleDateString()}`;
    startGame({ name, config: configFromPreset(p), teamNames: draft.teams.slice() })
      .then((id) => go(`play/${id}`))
      .catch((err) => {
        start.disabled = false;
        status.textContent = String(err.message || err);
      });
  });
  const samples = presetCats(p).some((cat) => countOf(cat) === 0);
  const content = h(
    'div',
    { class: 'ready' },
    h(
      'div',
      { class: 'ready-head' },
      h('span', { class: 'quick-art' }, presetCats(p).slice(0, 3).map((cat) => catBubble(cat, 40))),
      h('div', { class: 'ready-title' }, h('h2', { text: p.name }), h('p', { class: 'muted', text: p.blurb })),
      h('button', { class: 'btn icon-btn', type: 'button', 'aria-label': t('ready.close'), onClick: () => closeModal() }, '×')
    ),
    h(
      'section',
      { class: 'ready-sec' },
      h('h3', { text: t('ready.rounds') }),
      p.rounds.map((r, i) =>
        h(
          'div',
          { class: 'ready-round' },
          h(
            'div',
            { class: 'ready-round-head' },
            h('b', { text: t('ready.round', { n: i + 1 }) }),
            h('span', { class: 'muted', text: t('ready.roundSize', { cats: r.cats.length, rows: r.rows, low: 100 * r.mult, high: r.rows * 100 * r.mult }) })
          ),
          h('div', { class: 'chips wrap' }, r.cats.map(topicOrSection).filter(Boolean).map(catChip))
        )
      ),
      h('p', { class: 'muted', text: p.final && p.final.on ? t('ready.final') : t('ready.noFinal') })
    ),
    h('section', { class: 'ready-sec' }, h('h3', { text: t('ready.teams') }), teamEditor(draft)),
    h(
      'section',
      { class: 'ready-sec ready-look' },
      h('h3', { text: t('ready.look') }),
      h('span', { class: 'look-name', text: look.name }),
      h('a', { class: 'btn small', href: href('settings') }, t('ready.change'))
    ),
    h(
      'div',
      { class: 'ready-actions' },
      samples ? h('p', { class: 'muted small', text: t('ready.sampleNote') }) : null,
      status,
      start
    )
  );
  openModal(content, { label: p.name, onClose: () => go('new'), wide: true });
}
