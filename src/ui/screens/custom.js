// Custom game: rounds, each with its own topics (Jay's request #30): a whole section as one column, a section with only
// some of its topics, or a single topic as its own column; then each round's board size, difficulty and points, the
// final, teams, rules and look. Every choice has a default, and the Start bar stays in reach at the bottom.

import { h, clear } from '../dom.js';
import { go } from '../router.js';
import { t, plural } from '../strings.js';
import { state, theme, themes, setTheme, questionCount, category, section } from '../state.js';
import { page, notReady } from '../components/chrome.js';
import { catBubble, groupTopics } from '../components/cats.js';
import { teamEditor, defaultTeams } from '../components/teams.js';
import { startGame } from '../game/session.js';
import { pickedColumns, MIN_COLUMNS, MAX_COLUMNS } from '../../core/columns.js';

const LEVELS = { easy: [1, 3], medium: [2, 4], hard: [3, 5], full: [1, 5] };
const MAX_ROUNDS = 4;
const MINUTES_PER_TILE = 1.5;
const ROUND_SIZE = 5;
// A new custom game starts with India Mix's two rounds of sections.
const STARTING_ROUNDS = [
  ['indian-cinema', 'indian-sport', 'know-india', 'indian-culture-food', 'indian-tv-streaming'],
  ['indian-cinema', 'indian-music', 'people-of-india', 'business-brands', 'indian-culture-food'],
];

let draft = null;

// A round's column is a section with all or some of its topics ({ section, topics }), or one topic on its own
// ({ section: null, topics: [id] }).
const sectionCol = (s) => ({ section: s.id, topics: s.topics.slice() });
const topicCol = (id) => ({ section: null, topics: [id] });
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
    if (r !== round) r.cols.forEach((c) => { if (c.section) used.add(c.section); });
  });
  return used;
}

function newRound(index, cols) {
  return { rows: 5, level: 'full', mult: index + 1, doubles: index === 0 ? 1 : 2, cols, adding: false, editing: -1 };
}

function ensureDraft() {
  if (!draft) {
    const rounds = STARTING_ROUNDS.map((ids, i) => {
      const cols = ids.map(section).filter(Boolean).map(sectionCol);
      return newRound(i, cols.length >= MIN_COLUMNS ? cols : randomSections(ROUND_SIZE, new Set()));
    });
    draft = {
      name: '',
      rounds,
      final: { on: true, cat: 'auto' },
      teams: defaultTeams(3),
      rules: { timer: 45, hint: 'half', swaps: 1, steal: 0, negative: false, turns: 'rotate' },
      open: {},
    };
  }
  return draft;
}

// How a column shows: one topic as that topic, otherwise its section, with "3 of 4" when only some topics are in.
function colLook(c) {
  return c.topics.length === 1 ? category(c.topics[0]) : section(c.section);
}

function colName(c) {
  const look = colLook(c);
  return look ? look.name : c.topics[0];
}

function colPart(c) {
  const s = c.section ? section(c.section) : null;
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

// A column in a round: a section's name opens the choice of its topics, and the x takes the column out.
function columnChip(r, c, k, changed) {
  const look = colLook(c);
  const part = colPart(c);
  const label = [h('span', { class: 'cat-chip-name', text: colName(c) }), part ? h('small', { class: 'muted', text: part }) : null];
  return h('span', { class: 'cat-chip col-chip' + (r.editing === k ? ' editing' : '') },
    look ? catBubble(look, 26) : null,
    c.section
      ? h('button', {
        class: 'col-chip-name',
        type: 'button',
        'aria-expanded': String(r.editing === k),
        title: t('custom.editColumn', { name: colName(c) }),
        onClick: () => { r.editing = r.editing === k ? -1 : k; r.adding = false; changed(); },
      }, label)
      : h('span', { class: 'col-chip-name' }, label),
    h('button', {
      class: 'col-chip-x',
      type: 'button',
      'aria-label': t('custom.removeColumn', { name: colName(c) }),
      title: t('custom.removeColumn', { name: colName(c) }),
      onClick: () => { r.cols.splice(k, 1); r.editing = -1; changed(); },
    }, '×'));
}

// Topics that other columns of the round already cover.
function coveredElsewhere(r, except) {
  const used = new Set();
  r.cols.forEach((c) => { if (c !== except) c.topics.forEach((id) => used.add(id)); });
  return used;
}

// Which of a section's topics its column uses; at least one stays in.
function columnEditor(r, c, changed) {
  const s = section(c.section);
  const elsewhere = coveredElsewhere(r, c);
  return h('div', { class: 'setup-pick col-editor' },
    h('div', { class: 'setup-round-head' },
      h('b', { text: t('custom.editColumn', { name: s.name }) }),
      h('button', { class: 'btn small', type: 'button', onClick: () => { r.editing = -1; changed(); } }, t('custom.done'))),
    h('p', { class: 'muted small', text: t('custom.editHelp') }),
    h('div', { class: 'cat-toggles' }, s.topics.map(category).filter(Boolean).map((cat) => {
      const on = c.topics.indexOf(cat.id) !== -1;
      const taken = !on && elsewhere.has(cat.id);
      return h('button', {
        class: 'cat-toggle' + (on ? ' on' : ''),
        type: 'button',
        'aria-pressed': String(on),
        disabled: (on && c.topics.length === 1) || taken,
        onClick: () => {
          c.topics = on ? c.topics.filter((id) => id !== cat.id) : s.topics.filter((id) => id === cat.id || c.topics.indexOf(id) !== -1);
          changed();
        },
      }, catBubble(cat, 28), h('span', { class: 'cat-toggle-name', text: cat.name }), h('small', { class: 'muted', text: taken ? t('custom.inRound') : topicCount(cat.id) }));
    })));
}

// Adds whole sections or single topics to a round, group by group.
function addPanel(d, r, i, changed) {
  const full = r.cols.length >= MAX_COLUMNS;
  const used = coveredElsewhere(r, null);
  const add = (col) => { r.cols.push(col); changed(); };
  const topicButton = (cat) => h('button', {
    class: 'cat-toggle',
    type: 'button',
    disabled: full || used.has(cat.id),
    onClick: () => add(topicCol(cat.id)),
  }, catBubble(cat, 28), h('span', { class: 'cat-toggle-name', text: cat.name }), h('small', { class: 'muted', text: used.has(cat.id) ? t('custom.inRound') : topicCount(cat.id) }));
  const inSections = new Set(state.data.sections.reduce((all, s) => all.concat(s.topics), []));
  return h('div', { class: 'setup-pick add-panel' },
    h('div', { class: 'setup-round-head' },
      h('b', { text: t('custom.addTitle', { n: i + 1 }) }),
      h('button', { class: 'btn small', type: 'button', onClick: () => { r.adding = false; changed(); } }, t('custom.done'))),
    h('p', { class: full ? 'bad small' : 'muted small', text: full ? t('custom.roundFull', { max: MAX_COLUMNS }) : t('custom.addHelp') }),
    h('div', { class: 'cat-groups' }, groupTopics(state.data.categories).map((g) => {
      const group = h('details', { class: 'cat-group', open: Boolean(d.open[g.id]) },
        h('summary', null, h('span', { class: 'cat-group-name', text: t('group.' + g.id) }), h('small', { class: 'muted', text: t('custom.groupCount', { n: g.cats.length }) })),
        state.data.sections.filter((s) => s.group === g.id).map((s) => {
          const inRound = s.topics.some((id) => used.has(id));
          return h('div', { class: 'section-pick' },
            h('button', {
              class: 'cat-toggle section-toggle',
              type: 'button',
              disabled: full || inRound,
              onClick: () => add(sectionCol(s)),
            }, catBubble(s, 28), h('span', { class: 'cat-toggle-name', text: s.name }), h('small', { class: 'muted', text: inRound ? t('custom.inRound') : t('custom.sectionAll', { n: s.topics.length }) })),
            h('div', { class: 'cat-toggles' }, s.topics.map(category).filter(Boolean).map(topicButton)));
        }),
        h('div', { class: 'cat-toggles' }, g.cats.filter((cat) => !inSections.has(cat.id)).map(topicButton)));
      group.addEventListener('toggle', () => { d.open[g.id] = group.open; });
      return group;
    })));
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
          r.cols = randomSections(Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, r.cols.length || ROUND_SIZE)), sectionsElsewhere(d, r));
          r.editing = -1;
          changed();
        },
      }, t('custom.shuffle')),
      d.rounds.length > 1 ? h('button', { class: 'btn small', type: 'button', onClick: () => { d.rounds.splice(i, 1); refresh(true); } }, t('custom.removeRound')) : null));
    box.appendChild(h('div', { class: 'chips wrap round-columns', 'aria-label': t('custom.roundColumns') },
      r.cols.map((c, k) => columnChip(r, c, k, changed)),
      h('button', {
        class: 'chip add-column',
        type: 'button',
        'aria-expanded': String(Boolean(r.adding)),
        onClick: () => { r.adding = !r.adding; r.editing = -1; changed(); },
      }, t('custom.addColumn'))));
    if (r.editing >= 0 && r.cols[r.editing] && r.cols[r.editing].section) box.appendChild(columnEditor(r, r.cols[r.editing], changed));
    if (r.adding) box.appendChild(addPanel(d, r, i, changed));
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
  d.rounds.forEach((r) => { r.adding = false; r.editing = -1; });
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
        const avoid = sectionsElsewhere(d, null);
        d.rounds.push(newRound(d.rounds.length, randomSections(ROUND_SIZE, avoid)));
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
