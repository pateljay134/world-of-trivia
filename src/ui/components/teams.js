// Team list editor shared by the quick-start sheet and the custom setup: rename, add and remove teams (2 to 8).
// draft.teams is an array of names that the editor changes in place.

import { h, clear } from '../dom.js';
import { t, TEAM_NAMES } from '../strings.js';
import { theme } from '../state.js';

export const MIN_TEAMS = 2;
export const MAX_TEAMS = 8;

export function nextTeamName(taken) {
  const free = TEAM_NAMES.find((n) => taken.indexOf(n) === -1);
  return free || `Team ${taken.length + 1}`;
}

export function defaultTeams(n) {
  return TEAM_NAMES.slice(0, Math.min(MAX_TEAMS, Math.max(MIN_TEAMS, n || 3)));
}

export function teamEditor(draft) {
  const list = h('ol', { class: 'team-list' });
  const addBtn = h('button', { class: 'btn small', type: 'button' }, t('ready.addTeam'));
  const palette = theme().palette;

  function row(i) {
    const input = h('input', {
      class: 'input',
      type: 'text',
      value: draft.teams[i],
      maxlength: '24',
      autocomplete: 'off',
      'aria-label': t('ready.teamName', { n: i + 1 }),
    });
    input.addEventListener('input', () => {
      draft.teams[i] = input.value;
    });
    const remove = h('button', {
      class: 'btn icon-btn',
      type: 'button',
      'aria-label': t('ready.removeTeam', { name: draft.teams[i] || i + 1 }),
      disabled: draft.teams.length <= MIN_TEAMS,
    }, '×');
    remove.addEventListener('click', () => {
      if (draft.teams.length <= MIN_TEAMS) return;
      draft.teams.splice(i, 1);
      rebuild(false);
    });
    return h('li', { class: 'team-row' }, h('span', { class: 'team-dot', style: { '--team': palette[i % palette.length] }, 'aria-hidden': 'true' }), input, remove);
  }

  function rebuild(focusLast) {
    clear(list);
    draft.teams.forEach((_, i) => list.appendChild(row(i)));
    addBtn.disabled = draft.teams.length >= MAX_TEAMS;
    if (focusLast) {
      const inputs = list.querySelectorAll('input');
      if (inputs.length) inputs[inputs.length - 1].focus();
    }
  }

  addBtn.addEventListener('click', () => {
    if (draft.teams.length >= MAX_TEAMS) return;
    draft.teams.push(nextTeamName(draft.teams));
    rebuild(true);
  });
  rebuild(false);
  return h('div', { class: 'team-editor' }, list, addBtn);
}
