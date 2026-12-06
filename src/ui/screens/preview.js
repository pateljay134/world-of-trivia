// Board preview with fact-free sample cards. The real game engine replaces this once verified questions exist.

import { h } from '../dom.js';
import { href, go } from '../router.js';
import { t, TEAM_NAMES } from '../strings.js';
import { state, category, theme } from '../state.js';
import { page, notReady } from '../components/chrome.js';
import { icon } from '../art.js';
import { openModal, closeModal } from '../components/modal.js';

function clampRound(value, total) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return 1;
  return Math.min(total, Math.max(1, n));
}

function scorebar(teams) {
  const palette = theme().palette;
  return h(
    'div',
    { class: 'scorebar' },
    teams.map((name, i) =>
      h(
        'div',
        { class: 'score', style: { '--team': palette[i % palette.length] } },
        h('span', { class: 'score-name', text: name || `Team ${i + 1}` }),
        h('span', { class: 'score-pts', text: '0' })
      )
    )
  );
}

function openSample(cat, points, onDone) {
  const answer = h('div', { class: 'answer', hidden: true }, h('span', { class: 'answer-text', text: t('board.sampleAnswer') }));
  const doneBtn = h('button', { class: 'btn big', type: 'button' }, t('board.back'));
  const revealBtn = h('button', { class: 'btn primary big', type: 'button', autofocus: true }, t('board.reveal'));
  revealBtn.addEventListener('click', () => {
    answer.hidden = false;
    revealBtn.hidden = true;
    doneBtn.focus();
  });
  doneBtn.addEventListener('click', () => closeModal());
  const card = h(
    'div',
    { class: 'clue-card' },
    h(
      'div',
      { class: 'clue-head' },
      h('span', { class: 'bubble', style: { '--c': cat.color } }, icon(cat.art, theme().art, { size: 40 })),
      h('span', { class: 'clue-cat', text: cat.name }),
      h('span', { class: 'tag accent', text: t('board.points', { n: points }) }),
      h('span', { class: 'tag', text: t('board.sample') })
    ),
    h('p', { class: 'clue', text: t('board.sampleText', { cat: cat.name }) }),
    answer,
    h('div', { class: 'clue-actions' }, revealBtn, doneBtn)
  );
  openModal(card, { label: cat.name, onClose: onDone, wide: true });
}

function tile(key, cat, points) {
  const used = state.previewUsed.has(key);
  const btn = h(
    'button',
    {
      class: 'tile' + (used ? ' used' : ''),
      type: 'button',
      disabled: used,
      'aria-label': `${cat.name}, ${t('board.points', { n: points })}`,
    },
    used ? '' : String(points)
  );
  btn.addEventListener('click', () =>
    openSample(cat, points, () => {
      state.previewUsed.add(key);
      btn.classList.add('used');
      btn.textContent = '';
      btn.disabled = true;
    })
  );
  return btn;
}

export function preview(args) {
  const waiting = notReady();
  if (waiting) return waiting;
  const p = state.data.presetById[args[0]];
  if (!p) return { node: page(), afterMount: () => go('new') };
  const total = p.rounds.length;
  const roundNo = clampRound(args[1], total);
  const round = p.rounds[roundNo - 1];
  const cats = round.cats.map(category).filter(Boolean);
  const teams = state.draft && state.draft.presetId === p.id ? state.draft.teams : TEAM_NAMES.slice(0, p.teams || 3);
  const art = theme().art;

  const board = h(
    'div',
    { class: 'board', style: { '--cols': String(cats.length), '--rows': String(round.rows) } },
    cats.map((cat, c) =>
      h(
        'div',
        { class: 'board-col' },
        h(
          'div',
          { class: 'col-head', style: { '--c': cat.color, '--ink': cat.ink || '#ffffff' } },
          icon(cat.art, art, { size: 56 }),
          h('b', { text: cat.name })
        ),
        Array.from({ length: round.rows }, (_, r) => tile(`${p.id}:${roundNo}:${c}:${r}`, cat, (r + 1) * 100 * round.mult))
      )
    )
  );

  return page(
    h(
      'div',
      { class: 'board-top' },
      h('div', { class: 'board-heading' }, h('h1', { class: 'board-title', text: p.name }), h('p', { class: 'muted', text: t('board.round', { n: roundNo, total }) })),
      h(
        'div',
        { class: 'board-nav' },
        roundNo > 1 ? h('a', { class: 'btn', href: href(`preview/${p.id}/${roundNo - 1}`) }, t('board.prev')) : null,
        roundNo < total ? h('a', { class: 'btn primary', href: href(`preview/${p.id}/${roundNo + 1}`) }, t('board.next')) : null
      )
    ),
    scorebar(teams),
    board,
    h('p', { class: 'board-note muted', text: t('board.note') })
  );
}
