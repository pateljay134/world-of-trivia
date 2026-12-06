// Custom game: rounds, topics per round, board size, difficulty, points, final, teams, rules and look. Every choice has a
// default, and the Start bar stays in reach at the bottom.

import { h, clear } from '../dom.js';
import { go } from '../router.js';
import { t, plural } from '../strings.js';
import { state, category, theme, themes, setTheme, questionCount } from '../state.js';
import { page, notReady } from '../components/chrome.js';
import { catBubble, groupTopics } from '../components/cats.js';
import { teamEditor, defaultTeams } from '../components/teams.js';
import { startGame } from '../game/session.js';

const LEVELS = { easy: [1, 3], medium: [2, 4], hard: [3, 5], full: [1, 5] };
const MIN_CATS = 3;
const MAX_CATS = 6;
const MAX_ROUNDS = 4;
const MINUTES_PER_TILE = 1.5;

let draft = null;

// Topics with verified questions come first, then wave 1, then the rest.
function startingCats(skip) {
  const all = state.data.categories.filter((c) => skip.indexOf(c.id) === -1);
  const ready = all.filter((c) => questionCount(c.id) > 0);
  const rest = all.filter((c) => ready.indexOf(c) === -1);
  const pool = ready.concat(rest.filter((c) => c.wave === 1), rest.filter((c) => c.wave !== 1));
  return pool.slice(0, 5).map((c) => c.id);
}

function newRound(index, cats) {
  return { cats, rows: 5, level: 'full', mult: index + 1, doubles: index === 0 ? 1 : 2 };
}

function ensureDraft() {
  if (!draft) {
    const first = startingCats([]);
    draft = {
      name: '',
      rounds: [newRound(0, first), newRound(1, startingCats(first))],
      final: { on: true, cat: 'auto' },
      teams: defaultTeams(3),
      rules: { timer: 45, hint: 'half', swaps: 1, steal: 0.5, negative: false, turns: 'rotate' },
    };
  }
  return draft;
}

function toConfig(d) {
  return {
    theme: theme().id,
    screen: 'shared',
    rounds: d.rounds.map((r, i) => ({ name: `Round ${i + 1}`, cats: r.cats.slice(), rows: r.rows, range: LEVELS[r.level].slice(), mult: r.mult, doubles: r.doubles })),
    final: { on: d.final.on, cat: d.final.cat },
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
    if (r.cats.length < MIN_CATS || r.cats.length > MAX_CATS) out.push(t('custom.needTopics', { n: i + 1, min: MIN_CATS, max: MAX_CATS }));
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

function roundSection(d, i, refresh) {
  const r = d.rounds[i];
  const box = h('section', { class: 'setup-round card' });
  function draw() {
    clear(box);
    const picked = r.cats.length;
    box.appendChild(h('div', { class: 'setup-round-head' },
      h('h3', { text: t('ready.round', { n: i + 1 }) }),
      h('span', { class: 'muted small', text: t('custom.topicCount', { n: picked, min: MIN_CATS, max: MAX_CATS }) }),
      h('button', { class: 'btn small', type: 'button', onClick: () => { r.cats = shuffleCats(d, i); draw(); refresh(); } }, t('custom.shuffle')),
      d.rounds.length > 1 ? h('button', { class: 'btn small', type: 'button', onClick: () => { d.rounds.splice(i, 1); refresh(true); } }, t('custom.removeRound')) : null));
    box.appendChild(h('div', { class: 'cat-groups' }, groupTopics(state.data.categories).map((g) => {
      const inGroup = g.cats.filter((cat) => r.cats.indexOf(cat.id) !== -1).length;
      // Groups with a picked topic start open; after that each group stays as the host left it.
      if (!r.open) r.open = {};
      if (!(g.id in r.open)) r.open[g.id] = inGroup > 0;
      const group = h('details', { class: 'cat-group', open: r.open[g.id] },
        h('summary', null, h('span', { class: 'cat-group-name', text: t('group.' + g.id) }),
          h('small', { class: 'muted', text: inGroup ? t('custom.groupPicked', { n: inGroup }) : t('custom.groupCount', { n: g.cats.length }) })),
        h('div', { class: 'cat-toggles' }, g.cats.map((cat) => {
          const on = r.cats.indexOf(cat.id) !== -1;
          const n = questionCount(cat.id);
          return h('button', {
            class: 'cat-toggle' + (on ? ' on' : ''),
            type: 'button',
            'aria-pressed': String(on),
            disabled: !on && picked >= MAX_CATS,
            onClick: () => {
              if (on) r.cats.splice(r.cats.indexOf(cat.id), 1);
              else r.cats.push(cat.id);
              draw();
              refresh();
            },
          }, catBubble(cat, 28), h('span', { class: 'cat-toggle-name', text: cat.name }), h('small', { class: 'muted', text: n ? t('cat.count', { n }) : t('custom.samples') }));
        })));
      group.addEventListener('toggle', () => { r.open[g.id] = group.open; });
      return group;
    })));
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

function shuffleCats(d, i) {
  const others = d.rounds.filter((_, j) => j !== i).reduce((all, r) => all.concat(r.cats), []);
  const pool = state.data.categories.map((c) => c.id).filter((id) => others.indexOf(id) === -1);
  const ready = pool.filter((id) => questionCount(id) > 0);
  const from = (ready.length >= 5 ? ready : pool).slice();
  const out = [];
  while (out.length < 5 && from.length) out.push(from.splice(Math.floor(Math.random() * from.length), 1)[0]);
  return out;
}

function summary(d) {
  const tiles = d.rounds.reduce((sum, r) => sum + r.cats.length * r.rows, 0);
  const minutes = Math.round((tiles * MINUTES_PER_TILE + (d.final.on ? 5 : 0)) / 5) * 5;
  const topics = new Set(d.rounds.reduce((all, r) => all.concat(r.cats), [])).size;
  return [plural('quick.round', d.rounds.length), t('quick.topics', { n: topics }), d.final.on ? t('quick.final') : null, t('quick.minutes', { n: minutes })].filter(Boolean).join(' · ');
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

  function drawFinal() {
    clear(finalBox);
    const inGame = Array.from(new Set(d.rounds.reduce((all, r) => all.concat(r.cats), [])));
    if (d.final.cat !== 'auto' && inGame.indexOf(d.final.cat) === -1) d.final.cat = 'auto';
    finalBox.appendChild(segmented(t('custom.final'), [{ value: true, label: t('custom.on') }, { value: false, label: t('custom.off') }], d.final.on, (v) => { d.final.on = v; drawFinal(); drawBar(); }));
    if (d.final.on) {
      const select = h('select', { class: 'input', 'aria-label': t('custom.finalTopic') },
        h('option', { value: 'auto', text: t('custom.finalAuto') }),
        inGame.map((id) => h('option', { value: id, text: category(id).name })));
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
        const used = d.rounds.reduce((all, r) => all.concat(r.cats), []);
        d.rounds.push(newRound(d.rounds.length, startingCats(used)));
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
    rules.appendChild(segmented(t('custom.steals'), [{ value: 0, label: t('custom.off') }, { value: 0.5, label: t('custom.half') }, { value: 1, label: t('custom.fullValue') }], r.steal, set('steal')));
    rules.appendChild(segmented(t('custom.wrong'), [{ value: false, label: t('custom.noPenalty') }, { value: true, label: t('custom.losePoints') }], r.negative, set('negative')));
    rules.appendChild(segmented(t('custom.turns'), [{ value: 'rotate', label: t('custom.rotate') }, { value: 'winner', label: t('custom.winnerPicks') }], r.turns, set('turns')));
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
