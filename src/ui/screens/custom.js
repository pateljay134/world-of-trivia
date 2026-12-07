// Custom game: rounds, each with 2 to 5 categories (Jay's feedback #21 and #23). A category is a section such as Indian Cinema
// with the topics picked inside it, and it is one column on the board. The picker shows the sections as tiles; a tile
// adds its section with all of its topics and opens them below it, where each topic goes out or comes back with a click
// (feedback #22). Then each round's board size, difficulty and points, the final, teams, rules and look. Every choice
// has a default, and the Start bar stays in reach at the bottom.

import { h, clear } from '../dom.js';
import { go } from '../router.js';
import { t, plural } from '../strings.js';
import { state, theme, themes, setTheme, questionCount, category, section } from '../state.js';
import { page, notReady } from '../components/chrome.js';
import { catBubble } from '../components/cats.js';
import { teamEditor, defaultTeams } from '../components/teams.js';
import { startGame } from '../game/session.js';
import { pickedColumns, MIN_COLUMNS } from '../../core/columns.js';

const LEVELS = { easy: [1, 3], medium: [2, 4], hard: [3, 5], full: [1, 5] };
const MAX_ROUNDS = 4;
const MAX_CATEGORIES = 5;
const MINUTES_PER_TILE = 1.5;
// A new custom game starts with four of India Mix's sections in each round.
const STARTING_ROUNDS = [
  ['indian-cinema', 'indian-sport', 'know-india', 'indian-culture-food'],
  ['indian-cinema', 'indian-music', 'people-of-india', 'business-brands'],
];

let draft = null;

// A round's category: a section and the topics picked inside it, { section, topics }.
const sectionCol = (s) => ({ section: s.id, topics: s.topics.slice() });
const hasQuestions = (s) => s.topics.some((id) => questionCount(id) > 0);

// n whole sections with verified questions, at random, preferring sections that no other round uses.
function randomSections(n, avoid) {
  const ready = state.data.sections.filter(hasQuestions);
  const fresh = ready.filter((s) => !avoid.has(s.id));
  const left = (fresh.length >= n ? fresh : ready).slice();
  const out = [];
  while (out.length < n && left.length) out.push(sectionCol(left.splice(Math.floor(Math.random() * left.length), 1)[0]));
  return out;
}

function sectionsElsewhere(d, round) {
  const used = new Set();
  d.rounds.forEach((r) => {
    if (r !== round) r.cols.forEach((c) => used.add(c.section));
  });
  return used;
}

function newRound(index, cols) {
  return { rows: 5, level: 'full', mult: index + 1, doubles: index === 0 ? 1 : 2, cols, picking: false, open: null };
}

function ensureDraft() {
  if (!draft) {
    const rounds = STARTING_ROUNDS.map((ids, i) => {
      const cols = ids.map(section).filter(Boolean).map(sectionCol);
      return newRound(i, cols.length >= MIN_COLUMNS ? cols : randomSections(MAX_CATEGORIES, new Set()));
    });
    draft = {
      name: '',
      rounds,
      final: { on: true, cat: 'auto' },
      teams: defaultTeams(3),
      rules: { timer: 45, hint: 'half', swaps: 1, steal: 0, negative: false, turns: 'rotate' },
    };
  }
  return draft;
}

// How a category shows: with one topic picked, as that topic; otherwise as its section, with "5 of 13" when only some
// of its topics are in.
function colLook(c) {
  return c.topics.length === 1 ? category(c.topics[0]) : section(c.section);
}

function colName(c) {
  const look = colLook(c);
  return look ? look.name : c.topics[0];
}

function colPart(c) {
  const s = section(c.section);
  return s && c.topics.length > 1 && c.topics.length < s.topics.length ? t('custom.partial', { n: c.topics.length, all: s.topics.length }) : '';
}

// The game's columns (core/columns.js pickedColumns), every id in play order, and each id's name for the final's list.
function configColumns(d) {
  const { rounds, columns } = pickedColumns(d.rounds.map((r) => r.cols), state.data.sections, (id) => Boolean(category(id)));
  const ids = [];
  const names = {};
  rounds.forEach((cats, i) => cats.forEach((id, k) => {
    if (ids.indexOf(id) !== -1) return;
    ids.push(id);
    const c = d.rounds[i].cols[k];
    names[id] = colPart(c) ? `${colName(c)} (${colPart(c)})` : colName(c);
  }));
  return { rounds, columns, ids, names };
}

function toConfig(d) {
  const { rounds, columns, ids } = configColumns(d);
  return {
    theme: theme().id,
    screen: 'shared',
    rounds: d.rounds.map((r, i) => ({ name: `Round ${i + 1}`, cats: rounds[i], rows: r.rows, range: LEVELS[r.level].slice(), mult: r.mult, doubles: r.doubles })),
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
  d.rounds.forEach((r, i) => {
    if (r.cols.length < MIN_COLUMNS) out.push(t('custom.roundNeedsColumns', { n: i + 1, min: MIN_COLUMNS }));
  });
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

function topicCount(id) {
  const n = questionCount(id);
  return n ? t('cat.count', { n }) : t('custom.samples');
}

// A category in a round: its name opens the picker at its topics, and the x takes it out of the round.
function columnChip(r, c, k, changed) {
  const look = colLook(c);
  const part = colPart(c);
  return h('span', { class: 'cat-chip col-chip' + (r.picking && r.open === c.section ? ' editing' : '') },
    look ? catBubble(look, 26) : null,
    h('button', {
      class: 'col-chip-name',
      type: 'button',
      title: t('custom.editColumn', { name: colName(c) }),
      onClick: () => { r.picking = true; r.open = c.section; changed(); },
    }, h('span', { class: 'cat-chip-name', text: colName(c) }), part ? h('small', { class: 'muted', text: part }) : null),
    h('button', {
      class: 'col-chip-x',
      type: 'button',
      'aria-label': t('custom.removeColumn', { name: colName(c) }),
      title: t('custom.removeColumn', { name: colName(c) }),
      onClick: () => {
        r.cols.splice(k, 1);
        if (r.open === c.section) r.open = null;
        changed();
      },
    }, '×'));
}

// The open section's topics, below its tile. A picked topic goes out with a click and comes back with another; with no
// topic left the section leaves the round, and a click on a topic brings it back if the round has room.
function sectionTopics(r, s, changed) {
  const col = r.cols.find((c) => c.section === s.id) || null;
  const room = Boolean(col) || r.cols.length < MAX_CATEGORIES;
  const setTopics = (ids) => {
    if (col && ids.length) col.topics = ids;
    else if (col) r.cols.splice(r.cols.indexOf(col), 1);
    else if (ids.length) r.cols.push({ section: s.id, topics: ids });
    changed();
  };
  return h('div', { class: 'pick-tree', role: 'region', 'aria-label': s.name },
    h('div', { class: 'pick-tree-head' },
      h('button', { class: 'btn small', type: 'button', disabled: !room || Boolean(col && col.topics.length === s.topics.length), onClick: () => setTopics(s.topics.slice()) }, t('custom.all')),
      h('button', { class: 'btn small', type: 'button', disabled: !col, onClick: () => setTopics([]) }, t('custom.none')),
      h('button', { class: 'btn small pick-fold', type: 'button', onClick: () => { r.open = null; changed(); } }, t('custom.fold', { name: s.name }))),
    h('div', { class: 'cat-toggles' }, s.topics.map(category).filter(Boolean).map((cat) => {
      const on = Boolean(col && col.topics.indexOf(cat.id) !== -1);
      return h('button', {
        class: 'cat-toggle' + (on ? ' on' : ''),
        type: 'button',
        'aria-pressed': String(on),
        disabled: !on && !room,
        onClick: () => {
          const now = col ? col.topics : [];
          setTopics(on ? now.filter((id) => id !== cat.id) : s.topics.filter((id) => id === cat.id || now.indexOf(id) !== -1));
        },
      }, catBubble(cat, 28), h('span', { class: 'cat-toggle-name', text: cat.name }), h('small', { class: 'muted', text: topicCount(cat.id) }));
    })));
}

// Every section as a tile. A tile not in the round adds its section with all of its topics and opens them below it,
// folding the one that was open; the open tile folds with a second click.
function categoryPicker(r, i, changed) {
  const full = r.cols.length >= MAX_CATEGORIES;
  const grid = h('div', { class: 'pick-grid' });
  state.data.sections.forEach((s) => {
    const col = r.cols.find((c) => c.section === s.id) || null;
    const isOpen = r.open === s.id;
    grid.appendChild(h('button', {
      class: 'cat-card group-card pick-card' + (col ? ' in' : '') + (isOpen ? ' open' : ''),
      type: 'button',
      'aria-expanded': String(isOpen),
      'aria-pressed': String(Boolean(col)),
      disabled: !col && !isOpen && full,
      dataset: { section: s.id },
      onClick: () => {
        if (isOpen) r.open = null;
        else {
          if (!col && !full) r.cols.push(sectionCol(s));
          r.open = s.id;
        }
        changed();
      },
    },
    catBubble(s, 40),
    h('div', { class: 'cat-text' },
      h('b', { text: s.name }),
      h('small', { text: !col ? t('custom.pickTopics', { n: s.topics.length }) : col.topics.length === s.topics.length ? t('custom.pickAll', { n: s.topics.length }) : t('custom.pickIn', { n: col.topics.length, all: s.topics.length }) })),
    h('span', { class: 'group-caret', 'aria-hidden': 'true', text: isOpen ? '▾' : '▸' })));
    if (isOpen) grid.appendChild(sectionTopics(r, s, changed));
  });
  return h('div', { class: 'setup-pick add-panel' },
    h('div', { class: 'setup-round-head' },
      h('b', { text: t('custom.addTitle', { n: i + 1, k: r.cols.length, max: MAX_CATEGORIES }) }),
      h('button', { class: 'btn small', type: 'button', onClick: () => { r.picking = false; r.open = null; changed(); } }, t('custom.done'))),
    h('p', { class: 'muted small', text: t('custom.addHelp') }),
    full ? h('p', { class: 'muted small', text: t('custom.roundFull', { max: MAX_CATEGORIES }) }) : null,
    grid);
}

function roundSection(d, i, refresh) {
  const r = d.rounds[i];
  const box = h('section', { class: 'setup-round card' });
  function draw() {
    clear(box);
    const changed = () => { draw(); refresh(); };
    box.appendChild(h('div', { class: 'setup-round-head' },
      h('h3', { text: t('ready.round', { n: i + 1 }) }),
      h('button', {
        class: 'btn small',
        type: 'button',
        onClick: () => {
          r.cols = randomSections(Math.max(MIN_COLUMNS, Math.min(MAX_CATEGORIES, r.cols.length || MAX_CATEGORIES)), sectionsElsewhere(d, r));
          r.open = null;
          changed();
        },
      }, t('custom.shuffle')),
      d.rounds.length > 1 ? h('button', { class: 'btn small', type: 'button', onClick: () => { d.rounds.splice(i, 1); refresh(true); } }, t('custom.removeRound')) : null));
    box.appendChild(h('div', { class: 'chips wrap round-columns', 'aria-label': t('custom.roundColumns') },
      r.cols.map((c, k) => columnChip(r, c, k, changed)),
      h('button', {
        class: 'chip add-column',
        type: 'button',
        'aria-expanded': String(Boolean(r.picking)),
        onClick: () => { r.picking = !r.picking; r.open = null; changed(); },
      }, t('custom.addColumn'))));
    if (r.picking) box.appendChild(categoryPicker(r, i, changed));
    box.appendChild(segmented(t('custom.rows'), [3, 4, 5].map((v) => ({ value: v, label: String(v) })), r.rows, (v) => { r.rows = v; changed(); }));
    box.appendChild(segmented(t('custom.level'), [
      { value: 'easy', label: t('custom.easy') },
      { value: 'medium', label: t('custom.medium') },
      { value: 'hard', label: t('custom.hard') },
      { value: 'full', label: t('custom.full') },
    ], r.level, (v) => { r.level = v; changed(); }));
    box.appendChild(segmented(t('custom.points'), [1, 2, 3].map((v) => ({ value: v, label: t('custom.pointsValue', { low: 100 * v, high: r.rows * 100 * v }) })), r.mult, (v) => { r.mult = v; changed(); }));
    box.appendChild(segmented(t('custom.doubles'), [0, 1, 2].map((v) => ({ value: v, label: String(v) })), r.doubles, (v) => { r.doubles = v; changed(); }));
  }
  draw();
  return box;
}

function summary(d) {
  const tiles = d.rounds.reduce((sum, r) => sum + r.cols.length * r.rows, 0);
  const topics = new Set(d.rounds.reduce((all, r) => all.concat(...r.cols.map((c) => c.topics)), [])).size;
  const minutes = Math.round((tiles * MINUTES_PER_TILE + (d.final.on ? 5 : 0)) / 5) * 5;
  return [plural('quick.round', d.rounds.length), t('quick.topics', { n: topics }), d.final.on ? t('quick.final') : null, t('quick.minutes', { n: minutes })].filter(Boolean).join(' · ');
}

export function custom() {
  const waiting = notReady();
  if (waiting) return waiting;
  const d = ensureDraft();
  d.rounds.forEach((r) => { r.picking = false; r.open = null; });
  const rounds = h('div', { class: 'setup-rounds' });
  const bar = h('div', { class: 'start-bar' });
  const finalBox = h('div', { class: 'setup-final' });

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
    const { ids, names } = configColumns(d);
    if (d.final.cat !== 'auto' && ids.indexOf(d.final.cat) === -1) d.final.cat = 'auto';
    finalBox.appendChild(segmented(t('custom.final'), [{ value: true, label: t('custom.on') }, { value: false, label: t('custom.off') }], d.final.on, (v) => { d.final.on = v; drawFinal(); drawBar(); }));
    if (d.final.on) {
      const select = h('select', { class: 'input', 'aria-label': t('custom.finalTopic') },
        h('option', { value: 'auto', text: t('custom.finalAuto') }),
        ids.map((id) => h('option', { value: id, text: names[id] || id })));
      select.value = d.final.cat;
      select.addEventListener('change', () => { d.final.cat = select.value; });
      finalBox.appendChild(h('label', { class: 'seg-row' }, h('span', { class: 'seg-label', text: t('custom.finalTopic') }), select));
    }
  }

  function drawRounds(scrollToEnd) {
    clear(rounds);
    d.rounds.forEach((_, i) => rounds.appendChild(roundSection(d, i, (structural) => { if (structural) drawRounds(); drawFinal(); drawBar(); })));
    if (d.rounds.length < MAX_ROUNDS) {
      rounds.appendChild(h('button', { class: 'btn', type: 'button', onClick: () => {
        d.rounds.push(newRound(d.rounds.length, randomSections(MAX_CATEGORIES, sectionsElsewhere(d, null))));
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

  drawRounds(false);
  drawFinal();
  drawRules();
  drawBar();

  return page(
    h('h1', { text: t('setup.title') }),
    h('section', { class: 'section' }, h('h2', { text: t('custom.name') }), name),
    h('section', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', { text: t('ready.rounds') }), h('p', { class: 'muted', text: t('custom.roundsHelp') })), rounds, finalBox),
    h('section', { class: 'section' }, h('h2', { text: t('ready.teams') }), teamEditor(d)),
    h('section', { class: 'section' }, h('h2', { text: t('custom.rules') }), rules),
    h('section', { class: 'section' }, h('h2', { text: t('ready.look') }),
      h('div', { class: 'seg' }, themes().map((th) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(th.id === theme().id), onClick: () => setTheme(th.id) }, th.name)))),
    bar
  );
}
