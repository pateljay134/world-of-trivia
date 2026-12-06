// Custom game: one topic picker for the whole game (whole sections or single topics), then rounds (board size,
// difficulty, points), the final, teams, rules and look. Every choice has a default, and the Start bar stays in reach at
// the bottom.

import { h, clear } from '../dom.js';
import { go } from '../router.js';
import { t, plural } from '../strings.js';
import { state, theme, themes, setTheme, questionCount, category, section } from '../state.js';
import { page, notReady } from '../components/chrome.js';
import { catBubble, catChip, groupTopics } from '../components/cats.js';
import { teamEditor, defaultTeams } from '../components/teams.js';
import { startGame } from '../game/session.js';
import { boardColumns, roundColumns, MIN_COLUMNS, MAX_COLUMNS } from '../../core/columns.js';

const LEVELS = { easy: [1, 3], medium: [2, 4], hard: [3, 5], full: [1, 5] };
const MAX_ROUNDS = 4;
const MINUTES_PER_TILE = 1.5;
// A new custom game starts with the sections India Mix opens with.
const STARTING_SECTIONS = ['indian-cinema', 'indian-sport', 'know-india', 'indian-culture-food', 'indian-tv-streaming'];

let draft = null;

function allTopicsOf(sectionIds) {
  return sectionIds.map(section).filter(Boolean).reduce((all, s) => all.concat(s.topics), []);
}

// Five whole sections that have verified questions, picked at random.
function shuffledPick() {
  const ready = state.data.sections.filter((s) => s.topics.some((id) => questionCount(id) > 0)).map((s) => s.id);
  const out = [];
  while (out.length < 5 && ready.length) out.push(ready.splice(Math.floor(Math.random() * ready.length), 1)[0]);
  return allTopicsOf(out);
}

function newRound(index) {
  return { rows: 5, level: 'full', mult: index + 1, doubles: index === 0 ? 1 : 2 };
}

function ensureDraft() {
  if (!draft) {
    const start = allTopicsOf(STARTING_SECTIONS);
    draft = {
      name: '',
      picked: start.length ? start : state.data.categories.slice(0, 5).map((c) => c.id),
      rounds: [newRound(0), newRound(1)],
      final: { on: true, cat: 'auto' },
      teams: defaultTeams(3),
      rules: { timer: 45, hint: 'half', swaps: 1, steal: 0, negative: false, turns: 'rotate' },
      open: {},
    };
  }
  return draft;
}

function columnsOf(d) {
  return boardColumns(d.picked, state.data.sections);
}

// How a column shows in the setup: its section (with only the picked topics counted) or its topic.
function columnChip(id, columns) {
  if (columns[id]) return catChip(Object.assign({ id }, columns[id]));
  const cat = category(id);
  return cat ? catChip(cat) : null;
}

function columnName(id, columns) {
  if (columns[id]) return columns[id].name;
  const cat = category(id);
  return cat ? cat.name : id;
}

function toConfig(d) {
  const { ids, columns } = columnsOf(d);
  return {
    theme: theme().id,
    screen: 'shared',
    rounds: d.rounds.map((r, i) => ({ name: `Round ${i + 1}`, cats: roundColumns(ids, i), rows: r.rows, range: LEVELS[r.level].slice(), mult: r.mult, doubles: r.doubles })),
    final: { on: d.final.on, cat: ids.indexOf(d.final.cat) !== -1 ? d.final.cat : 'auto' },
    columns,
    rules: {
      timer: { open: d.rules.timer },
      hintFactor: d.rules.hint === 'half' ? 0.5 : 1,
      swapsPerTile: d.rules.swaps,
      steal: d.rules.steal,
      stealPenalty: false,
      negative: d.rules.negative,
      turns: d.rules.turns,
    },
  };
}

function problems(d) {
  const out = [];
  if (columnsOf(d).ids.length < MIN_COLUMNS) out.push(t('custom.needColumns', { min: MIN_COLUMNS }));
  if (d.teams.filter((n) => String(n).trim()).length < 2) out.push(t('custom.needTeams'));
  return out;
}

// A row of mutually exclusive buttons. options: [{ value, label }].
function segmented(label, options, current, onPick) {
  return h(
    'div',
    { class: 'seg-row' },
    h('span', { class: 'seg-label', text: label }),
    h('div', { class: 'seg', role: 'group', 'aria-label': label },
      options.map((o) => h('button', {
        class: 'chip',
        type: 'button',
        'aria-pressed': String(o.value === current),
        onClick: () => onPick(o.value),
      }, o.label)))
  );
}

function topicToggle(d, cat, changed) {
  const on = d.picked.indexOf(cat.id) !== -1;
  const n = questionCount(cat.id);
  return h('button', {
    class: 'cat-toggle' + (on ? ' on' : ''),
    type: 'button',
    'aria-pressed': String(on),
    onClick: () => {
      if (on) d.picked.splice(d.picked.indexOf(cat.id), 1);
      else d.picked.push(cat.id);
      changed();
    },
  }, catBubble(cat, 28), h('span', { class: 'cat-toggle-name', text: cat.name }), h('small', { class: 'muted', text: n ? t('cat.count', { n }) : t('custom.samples') }));
}

// A section's switch picks or drops all of its topics; its topics can also be picked one by one.
function sectionPick(d, s, changed) {
  const on = s.topics.filter((id) => d.picked.indexOf(id) !== -1).length;
  const all = on === s.topics.length;
  const label = all ? t('custom.sectionAll', { n: s.topics.length }) : on ? t('custom.sectionSome', { n: on, all: s.topics.length }) : t('custom.sectionNone', { all: s.topics.length });
  return h('div', { class: 'section-pick' },
    h('button', {
      class: 'cat-toggle section-toggle' + (all ? ' on' : on ? ' some' : ''),
      type: 'button',
      'aria-pressed': all ? 'true' : on ? 'mixed' : 'false',
      onClick: () => {
        if (all) d.picked = d.picked.filter((id) => s.topics.indexOf(id) === -1);
        else s.topics.forEach((id) => { if (d.picked.indexOf(id) === -1) d.picked.push(id); });
        changed();
      },
    }, catBubble(s, 28), h('span', { class: 'cat-toggle-name', text: s.name }), h('small', { class: 'muted', text: label })),
    h('div', { class: 'cat-toggles' }, s.topics.map(category).filter(Boolean).map((cat) => topicToggle(d, cat, changed))));
}

// One picker for the whole game: primary groups folded, each with its sections and their topics inside.
function topicPicker(d, refresh) {
  const box = h('section', { class: 'setup-pick card' });
  function draw() {
    clear(box);
    const changed = () => { draw(); refresh(); };
    const { ids } = columnsOf(d);
    box.appendChild(h('div', { class: 'setup-round-head' },
      h('b', { text: t('custom.pickedCount', { n: d.picked.length, cols: ids.length }) }),
      h('button', { class: 'btn small', type: 'button', onClick: () => { d.picked = shuffledPick(); changed(); } }, t('custom.shuffle'))));
    const inSections = new Set(state.data.sections.reduce((all, s) => all.concat(s.topics), []));
    box.appendChild(h('div', { class: 'cat-groups' }, groupTopics(state.data.categories).map((g) => {
      const picked = g.cats.filter((cat) => d.picked.indexOf(cat.id) !== -1).length;
      const group = h('details', { class: 'cat-group', open: Boolean(d.open[g.id]) },
        h('summary', null, h('span', { class: 'cat-group-name', text: t('group.' + g.id) }),
          h('small', { class: 'muted', text: picked ? t('custom.groupPicked', { n: picked }) : t('custom.groupCount', { n: g.cats.length }) })),
        state.data.sections.filter((s) => s.group === g.id).map((s) => sectionPick(d, s, changed)),
        h('div', { class: 'cat-toggles' }, g.cats.filter((cat) => !inSections.has(cat.id)).map((cat) => topicToggle(d, cat, changed))));
      group.addEventListener('toggle', () => { d.open[g.id] = group.open; });
      return group;
    })));
  }
  draw();
  return box;
}

function roundSection(d, i, refresh) {
  const r = d.rounds[i];
  const box = h('section', { class: 'setup-round card' });
  function draw() {
    clear(box);
    const { ids, columns } = columnsOf(d);
    box.appendChild(h('div', { class: 'setup-round-head' },
      h('h3', { text: t('ready.round', { n: i + 1 }) }),
      d.rounds.length > 1 ? h('button', { class: 'btn small', type: 'button', onClick: () => { d.rounds.splice(i, 1); refresh(true); } }, t('custom.removeRound')) : null));
    box.appendChild(h('div', { class: 'chips wrap round-columns', 'aria-label': t('custom.roundColumns') }, roundColumns(ids, i).map((id) => columnChip(id, columns)).filter(Boolean)));
    box.appendChild(segmented(t('custom.rows'), [3, 4, 5].map((v) => ({ value: v, label: String(v) })), r.rows, (v) => { r.rows = v; draw(); refresh(); }));
    box.appendChild(segmented(t('custom.level'), [
      { value: 'easy', label: t('custom.easy') },
      { value: 'medium', label: t('custom.medium') },
      { value: 'hard', label: t('custom.hard') },
      { value: 'full', label: t('custom.full') },
    ], r.level, (v) => { r.level = v; draw(); refresh(); }));
    box.appendChild(segmented(t('custom.points'), [1, 2, 3].map((v) => ({ value: v, label: t('custom.pointsValue', { low: 100 * v, high: r.rows * 100 * v }) })), r.mult, (v) => { r.mult = v; draw(); refresh(); }));
    box.appendChild(segmented(t('custom.doubles'), [0, 1, 2].map((v) => ({ value: v, label: String(v) })), r.doubles, (v) => { r.doubles = v; draw(); refresh(); }));
  }
  draw();
  return box;
}

function summary(d) {
  const { ids } = columnsOf(d);
  const tiles = d.rounds.reduce((sum, r, i) => sum + roundColumns(ids, i).length * r.rows, 0);
  const minutes = Math.round((tiles * MINUTES_PER_TILE + (d.final.on ? 5 : 0)) / 5) * 5;
  return [plural('quick.round', d.rounds.length), t('quick.topics', { n: d.picked.length }), d.final.on ? t('quick.final') : null, t('quick.minutes', { n: minutes })].filter(Boolean).join(' · ');
}

export function custom() {
  const waiting = notReady();
  if (waiting) return waiting;
  const d = ensureDraft();
  const rounds = h('div', { class: 'setup-rounds' });
  const bar = h('div', { class: 'start-bar' });
  const finalBox = h('div');

  function drawBar() {
    clear(bar);
    const issues = problems(d);
    bar.appendChild(h('div', { class: 'start-summary' }, h('b', { text: summary(d) }), issues.length ? h('span', { class: 'bad small', text: issues[0] }) : null));
    const start = h('button', { class: 'btn primary big', type: 'button', disabled: issues.length > 0 }, t('ready.start'));
    start.addEventListener('click', () => {
      start.disabled = true;
      const name = d.name.trim() || t('custom.defaultName', { date: new Date().toLocaleDateString() });
      startGame({ name, config: toConfig(d), teamNames: d.teams.slice() })
        .then((id) => go(`play/${id}`))
        .catch((err) => {
          start.disabled = false;
          bar.appendChild(h('span', { class: 'bad small', text: String(err.message || err) }));
        });
    });
    bar.appendChild(start);
  }

  // The final's topic choices are the game's columns; a choice that is no longer a column goes back to "pick for me".
  function drawFinal() {
    clear(finalBox);
    const { ids, columns } = columnsOf(d);
    if (d.final.cat !== 'auto' && ids.indexOf(d.final.cat) === -1) d.final.cat = 'auto';
    finalBox.appendChild(segmented(t('custom.final'), [{ value: true, label: t('custom.on') }, { value: false, label: t('custom.off') }], d.final.on, (v) => { d.final.on = v; drawFinal(); drawBar(); }));
    if (d.final.on) {
      const select = h('select', { class: 'input', 'aria-label': t('custom.finalTopic') },
        h('option', { value: 'auto', text: t('custom.finalAuto') }),
        ids.map((id) => h('option', { value: id, text: columnName(id, columns) })));
      select.value = d.final.cat;
      select.addEventListener('change', () => { d.final.cat = select.value; });
      finalBox.appendChild(h('label', { class: 'seg-row' }, h('span', { class: 'seg-label', text: t('custom.finalTopic') }), select));
    }
  }

  function drawRounds(scrollToEnd) {
    clear(rounds);
    const { ids } = columnsOf(d);
    if (ids.length > MAX_COLUMNS) rounds.appendChild(h('p', { class: 'muted small', text: t('custom.rotate', { n: ids.length, max: MAX_COLUMNS }) }));
    d.rounds.forEach((_, i) => rounds.appendChild(roundSection(d, i, (structural) => { if (structural) drawRounds(); drawFinal(); drawBar(); })));
    if (d.rounds.length < MAX_ROUNDS) {
      rounds.appendChild(h('button', { class: 'btn', type: 'button', onClick: () => {
        d.rounds.push(newRound(d.rounds.length));
        drawRounds(true);
        drawFinal();
        drawBar();
      } }, t('custom.addRound')));
    }
    if (scrollToEnd) rounds.lastChild.scrollIntoView({ block: 'nearest' });
  }

  const name = h('input', { class: 'input', type: 'text', maxlength: '60', value: d.name, placeholder: t('custom.namePlaceholder'), 'aria-label': t('custom.name') });
  name.addEventListener('input', () => { d.name = name.value; });

  const rules = h('div', { class: 'setup-rules' });
  function drawRules() {
    clear(rules);
    const r = d.rules;
    const set = (key) => (v) => { r[key] = v; drawRules(); };
    rules.appendChild(segmented(t('custom.timer'), [0, 30, 45, 60].map((v) => ({ value: v, label: v ? t('custom.seconds', { n: v }) : t('custom.off') })), r.timer, set('timer')));
    rules.appendChild(segmented(t('custom.hints'), [{ value: 'half', label: t('custom.hintHalf') }, { value: 'free', label: t('custom.hintFree') }], r.hint, set('hint')));
    rules.appendChild(segmented(t('custom.swaps'), [0, 1, 2].map((v) => ({ value: v, label: String(v) })), r.swaps, set('swaps')));
    rules.appendChild(segmented(t('custom.wrong'), [{ value: false, label: t('custom.noPenalty') }, { value: true, label: t('custom.losePoints') }], r.negative, set('negative')));
  }

  const picker = topicPicker(d, () => { drawRounds(false); drawFinal(); drawBar(); });
  drawRounds(false);
  drawFinal();
  drawRules();
  drawBar();

  return page(
    h('h1', { text: t('setup.title') }),
    h('section', { class: 'section' }, h('h2', { text: t('custom.name') }), name),
    h('section', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', { text: t('custom.topics') }), h('p', { class: 'muted', text: t('custom.topicsHelp') })), picker),
    h('section', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', { text: t('ready.rounds') }), h('p', { class: 'muted', text: t('custom.roundsHelp') })), rounds, finalBox),
    h('section', { class: 'section' }, h('h2', { text: t('ready.teams') }), teamEditor(d)),
    h('section', { class: 'section' }, h('h2', { text: t('custom.rules') }), rules),
    h('section', { class: 'section' }, h('h2', { text: t('ready.look') }),
      h('div', { class: 'seg' }, themes().map((th) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(th.id === theme().id), onClick: () => setTheme(th.id) }, th.name)))),
    bar
  );
}
