// The game screen: board, question, round end, final and results, all drawn from the engine state. Sound, the timer and
// celebrations react to each event through the session's listeners.

import { h } from '../dom.js';
import { href, go, onRoute } from '../router.js';
import { t } from '../strings.js';
import { state as app, theme, category, rerender } from '../state.js';
import { logoMark, loadingView } from '../components/chrome.js';
import { icon } from '../art.js';
import { game, openGame, dispatch, undo, swapQuestion, subscribe, startGame } from '../game/session.js';
import { allowed, standings, currentQuestion } from '../../core/engine.js';
import { rowPoints, finalFloor, maxWager, MIN_WAGER, stealValue, normalizeConfig } from '../../core/rules.js';
import { isSample } from '../../core/samples.js';
import { splitEmojiClue } from '../../core/text.js';
import { createTimer } from '../components/timer.js';
import { createSfx } from '../../sound/sfx.js';
import { createCelebrate } from '../../fx/celebrate.js';
import { keepAwake, releaseAwake } from '../wake.js';
import { canFullscreen, toggleFullscreen } from '../fullscreen.js';
import { newIssueURL } from '../links.js';
import { openModal, closeModal, confirmDialog } from '../components/modal.js';
import { prefs, savePrefs } from '../../data/prefs.js';

const sfx = createSfx();
const celebrate = createCelebrate();
let timer = null;
let lastTick = null;
let openError = null;
// Which team the host says answered first after a miss, for the open tile only: { tile, team }.
let stealPick = null;
let wired = false;

function ensureTimer() {
  if (!timer) {
    timer = createTimer({
      label: t('play.timeLeft'),
      onDone: () => sfx.play('wrong'),
      onTick: (s) => {
        const secs = typeof s === 'number' ? s : s && s.seconds;
        if (typeof secs === 'number' && secs !== lastTick && secs > 0 && secs <= 5) sfx.play('tick');
        lastTick = secs;
      },
    });
  }
  return timer;
}

function startTimer(seconds) {
  if (!seconds) {
    if (timer) timer.stop();
    return;
  }
  lastTick = null;
  ensureTimer().start(seconds);
}

function stopTimer() {
  if (timer) timer.stop();
}

function onGameChange(before, after, event) {
  if (!game.save || !after) return;
  const rules = game.save.config.rules;
  switch (event.t) {
    case 'opened':
      keepAwake();
      if (after.phase === 'question' && after.current && !after.current.revealed && !after.paused) startTimer(rules.timer.open);
      break;
    case 'open':
      sfx.play(after.current && after.current.double ? 'double' : 'open');
      startTimer(rules.timer.open);
      break;
    case 'swap':
      startTimer(rules.timer.swap);
      break;
    case 'hint':
      startTimer(rules.timer.hint);
      break;
    case 'reveal':
      sfx.play('reveal');
      if (timer) timer.freeze();
      break;
    case 'mark':
      if (event.ok) {
        const stole = before && event.team !== before.turn;
        sfx.play(stole ? 'steal' : 'right');
        celebrate.burst(stole || (before && before.current && before.current.double) ? 'big' : 'small', theme().palette);
      } else {
        sfx.play('wrong');
      }
      break;
    case 'nobody':
      sfx.play('nobody');
      break;
    case 'pause':
      if (timer) timer.pause();
      sfx.stopMusic();
      break;
    case 'resume':
      if (timer) timer.resume();
      break;
    case 'round.next':
      sfx.play('round');
      break;
    case 'final.ask':
      startTimer(30);
      sfx.startMusic(30);
      break;
    case 'final.reveal':
      if (timer) timer.freeze();
      sfx.stopMusic();
      sfx.play('reveal');
      break;
    default:
      break;
  }
  const asking = after.phase === 'question' || (after.phase === 'final' && after.final && after.final.stage !== 'wagers');
  if (!asking) stopTimer();
  if (after.phase === 'results' && (!before || before.phase !== 'results')) {
    sfx.stopMusic();
    sfx.play('win');
    celebrate.burst('win', theme().palette);
    releaseAwake();
  }
}

function typing(target) {
  return target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
}

function onKey(e) {
  if (!game.save || !game.state || window.location.hash.indexOf('#/play/') !== 0 || typing(e.target) || e.altKey) return;
  if (document.body.classList.contains('has-modal')) return;
  const s = game.state;
  const ok = allowed(game.save, s);
  const key = e.key.toLowerCase();
  const digit = /^Digit([0-9])$/.exec(e.code);
  let handled = true;
  if ((key === 'z' && (e.metaKey || e.ctrlKey)) || (key === 'u' && !e.metaKey && !e.ctrlKey)) undo();
  else if (e.metaKey || e.ctrlKey) handled = false;
  else if (key === 'p') dispatch({ t: s.paused ? 'resume' : 'pause' });
  else if (key === 'f' && canFullscreen()) toggleFullscreen();
  else if (key === 'm') toggleSound();
  else if (s.paused || s.phase !== 'question') handled = false;
  else if (key === 'h' && ok.has('hint')) dispatch({ t: 'hint' });
  else if (key === 's' && ok.has('swap')) swapQuestion();
  else if ((key === ' ' || key === 'r') && ok.has('reveal') && !s.current.revealed) dispatch({ t: 'reveal' });
  else if (key === 'escape' && ok.has('close')) dispatch({ t: 'close' });
  else if (digit && digit[1] === '0' && ok.has('nobody')) dispatch({ t: 'nobody' });
  else if (digit && s.current.revealed && ok.has('mark')) {
    const team = game.save.teams[Number(digit[1]) - 1];
    if (team && canMark(s, team.id)) dispatch({ t: 'mark', team: team.id, ok: !e.shiftKey });
    else handled = false;
  } else handled = false;
  if (handled) e.preventDefault();
}

function wire() {
  if (wired) return;
  wired = true;
  sfx.setEnabled(prefs.sound !== false);
  // Browsers only allow sound after a user gesture, and some suspend it again later, so every tap and key unlocks it.
  document.addEventListener('pointerdown', () => sfx.unlock());
  document.addEventListener('keydown', () => sfx.unlock());
  document.addEventListener('keydown', onKey);
  subscribe(onGameChange);
  onRoute((route) => {
    if (route.name !== 'play') {
      stopTimer();
      sfx.stopMusic();
      releaseAwake();
    }
  });
}

function toggleSound() {
  prefs.sound = !(prefs.sound !== false);
  savePrefs();
  sfx.setEnabled(prefs.sound);
  rerender();
}

// The picking team is marked first; after that only teams not yet marked can steal, and only when steals are on.
function canMark(s, teamId) {
  const marks = s.current.marks;
  if (marks[teamId] !== undefined) return false;
  if (marks[s.turn] === undefined) return teamId === s.turn;
  return marks[s.turn] === false && game.save.config.rules.steal > 0;
}

function teamById(id) {
  return game.save.teams.find((tm) => tm.id === id);
}

// Team names can change during a game (team.rename events), so the engine's state holds the current ones.
function teamName(team) {
  const names = game.state && game.state.names;
  return (names && names[team.id]) || team.name;
}

function btn(label, onClick, opts = {}) {
  return h('button', {
    class: 'btn' + (opts.primary ? ' primary' : '') + (opts.big ? ' big' : '') + (opts.small ? ' small' : '') + (opts.cls ? ' ' + opts.cls : ''),
    type: 'button',
    disabled: opts.disabled,
    title: opts.title,
    'data-primary': opts.primary ? '1' : null,
    'aria-keyshortcuts': opts.keys,
    onClick,
  }, label);
}

function roundText(s) {
  const total = game.save.config.rounds.length;
  if (s.phase === 'final') return t('play.final');
  if (s.phase === 'results') return t('play.results');
  return t('board.round', { n: s.round + 1, total });
}

// How this game scores, worded from its own rules, so the host can show the room.
function openRules() {
  const cfg = game.save.config;
  const r = cfg.rules;
  const lines = [t('rules.judge')];
  cfg.rounds.forEach((round, i) => lines.push(t('rules.round', { n: i + 1, low: rowPoints(round, 0), high: rowPoints(round, round.rows - 1) })));
  lines.push(t('rules.right'));
  lines.push(r.negative ? t('rules.wrongCosts') : t('rules.wrongFree'));
  if (r.steal > 0) {
    const once = r.stealOnce ? 'Once' : '';
    lines.push(r.steal >= 1 ? t('rules.stealFull' + once) : t('rules.stealHalf' + once));
    lines.push(r.stealPenalty ? t('rules.stealWrongCosts') : t('rules.stealWrongFree'));
  } else lines.push(t('rules.noSteal'));
  lines.push(r.hintFactor < 1 ? t('rules.hintHalf') : t('rules.hintFree'));
  if (cfg.rounds.some((round) => round.doubles > 0)) lines.push(t('rules.doubles'));
  lines.push(r.timer.open > 0 ? t('rules.timer', { n: r.timer.open }) : t('rules.noTimer'));
  lines.push(r.turns === 'winner' ? t('rules.turnsWinner') : t('rules.turnsRotate'));
  if (cfg.final && cfg.final.on && game.save.finalQ) {
    const floor = finalFloor(cfg);
    lines.push(floor > 0 ? t('rules.finalTop', { n: floor }) : t('rules.final'));
  }
  lines.push(t('rules.undo'));
  openModal(h('div', { class: 'rules-card' }, h('h2', { text: t('rules.title') }), h('ul', { class: 'rules-list' }, lines.map((line) => h('li', { text: line }))),
    h('div', { class: 'row-actions' }, btn(t('ready.close'), () => closeModal(), { primary: true }))), { label: t('rules.title') });
}

function gameBar(s) {
  const ok = allowed(game.save, s);
  return h(
    'header',
    { class: 'game-bar' },
    h('a', { class: 'logo small', href: href(''), 'aria-label': t('nav.home') }, logoMark()),
    h('div', { class: 'game-title' }, h('b', { text: game.save.name }), h('span', { class: 'muted', text: roundText(s) + (s.phase === 'board' ? ' · ' + t('play.tilesLeft', { n: s.tilesLeft }) : '') })),
    h(
      'div',
      { class: 'game-actions' },
      s.phase !== 'results' ? btn(s.paused ? t('play.resume') : t('play.pause'), () => dispatch({ t: s.paused ? 'resume' : 'pause' }), { small: true, keys: 'P' }) : null,
      btn(t('play.undo'), () => undo(), { small: true, keys: 'U', disabled: !game.save.events.length }),
      btn(t('rules.button'), () => openRules(), { small: true }),
      btn(prefs.sound !== false ? t('play.soundOn') : t('play.soundOff'), toggleSound, { small: true, keys: 'M' }),
      canFullscreen() ? btn(t('play.fullscreen'), () => toggleFullscreen(), { small: true, keys: 'F' }) : null,
      s.phase === 'board' && ok.has('round.next') ? btn(t('play.endRound'), () => {
        confirmDialog({ title: t('play.endRoundTitle'), message: t('play.endRoundConfirm'), confirmLabel: t('play.endRound'), cancelLabel: t('dialog.keepPlaying') })
          .then((ok) => { if (ok) dispatch({ t: 'round.next' }); });
      }, { small: true }) : null,
      h('a', { class: 'btn small', href: href('saves') }, t('play.savedGames'))
    )
  );
}

function scorebar(s) {
  const palette = theme().palette;
  return h(
    'div',
    { class: 'scorebar' },
    game.save.teams.map((team, i) =>
      h(
        'div',
        { class: 'score' + (s.turn === team.id && s.phase === 'board' ? ' turn' : ''), style: { '--team': team.color || palette[i % palette.length] } },
        h('span', { class: 'score-key', text: String(i + 1), 'aria-hidden': 'true' }),
        h('span', { class: 'score-name' }, teamName(team), s.turn === team.id && s.phase === 'board' ? h('small', { class: 'turn-note', text: t('play.picks') }) : null),
        h('span', { class: 'score-pts' + ((s.scores[team.id] || 0) < 0 ? ' neg' : ''), text: formatScore(s.scores[team.id] || 0) })
      )
    )
  );
}

function formatScore(n) {
  return (n < 0 ? '−' : '') + Math.abs(n);
}

function boardView(s) {
  const r = s.round;
  const board = game.save.boards[r];
  const round = game.save.config.rounds[r];
  const art = theme().art;
  const cats = board.cats.map(columnLook);
  return h(
    'div',
    { class: 'play' },
    scorebar(s),
    h(
      'div',
      { class: 'board', style: { '--cols': String(cats.length), '--rows': String(round.rows) } },
      cats.map((cat, c) =>
        h(
          'div',
          { class: 'board-col' },
          h('div', { class: 'col-head', style: { '--c': cat.color, '--ink': cat.ink || '#ffffff' } }, icon(cat.art, art, { size: 56 }), h('b', { text: cat.name })),
          Array.from({ length: round.rows }, (_, row) => {
            const tile = s.tiles[`${r}:${c}:${row}`] || {};
            const points = rowPoints(round, row);
            if (tile.done) {
              const winner = tile.winner ? teamById(tile.winner) : null;
              return h('div', { class: 'tile used', 'aria-label': `${cat.name}, ${points}: ${winner ? teamName(winner) : t('play.nobody')}` },
                winner ? h('span', { class: 'won-by', style: { '--team': winner.color }, text: teamName(winner) }) : null);
            }
            return h('button', {
              class: 'tile',
              type: 'button',
              'aria-label': `${cat.name}, ${t('board.points', { n: points })}`,
              disabled: s.paused,
              onClick: () => dispatch({ t: 'open', r, c, row }),
            }, String(points));
          })
        )
      )
    ),
    h('p', { class: 'board-note muted', text: t('play.keysBoard') })
  );
}

// How a board column looks: a pooled column's own name, icon and colours (a section), else its topic's. An id the data
// no longer knows (a topic renamed after a game was saved) gets a neutral look instead of breaking the board.
function columnLook(id) {
  // Normalized, so a column's colours from an imported file pass the colour check before they reach a style.
  const columns = game.save ? normalizeConfig(game.save.config).columns : {};
  const col = Object.prototype.hasOwnProperty.call(columns, id) ? columns[id] : null;
  if (col) return { name: col.name, art: col.art || 'fallback', color: col.color || '#3f3f46', ink: col.ink || '#ffffff', pooled: true };
  const cat = category(id);
  if (cat) return { name: cat.name, art: cat.art, color: cat.color, ink: cat.ink, pooled: false };
  return { name: id, art: 'fallback', color: '#3f3f46', ink: '#ffffff', pooled: false };
}

function clueClass(text) {
  const len = (text || '').length;
  if (len > 220) return 'clue xlong';
  if (len > 120) return 'clue long';
  return 'clue';
}

// The question text. An emoji question keeps its sentence at the normal size and shows only its emoji row large.
function clueNodes(q) {
  const text = q ? q.q : '';
  if (q && q.format === 'emoji') {
    const parts = splitEmojiClue(text);
    if (parts.emoji) {
      return [parts.text ? h('p', { class: clueClass(parts.text), text: parts.text }) : null, h('p', { class: 'clue-emoji', text: parts.emoji })].filter(Boolean);
    }
  }
  return [h('p', { class: clueClass(text), text })];
}

function questionOverlay(s) {
  const cur = s.current;
  const q = currentQuestion(game.save, s);
  const board = game.save.boards[cur.r];
  // Under a pooled column the card names the question's own topic (Telugu Cinema under Indian Cinema).
  const col = columnLook(board.cats[cur.c]);
  const own = col.pooled && q && q.cat ? category(q.cat) : null;
  const cat = own || col;
  const rules = game.save.config.rules;
  const ok = allowed(game.save, s);
  const sample = isSample(cur.qid);
  const picking = teamById(s.turn);
  const showTimer = rules.timer.open > 0 && !cur.revealed;

  const head = h(
    'div',
    { class: 'clue-head' },
    h('span', { class: 'bubble', style: { '--c': cat.color } }, icon(cat.art, theme().art, { size: 40 })),
    h('span', { class: 'clue-cat', text: cat.name }),
    h('span', { class: 'tag accent', text: t('board.points', { n: cur.value }) }),
    cur.double ? h('span', { class: 'tag double', text: t('play.double') }) : null,
    cur.hinted ? h('span', { class: 'tag', text: t('play.hintUsed') }) : null,
    sample ? h('span', { class: 'tag', text: t('board.sample') }) : null
  );

  const body = clueNodes(q);
  if (cur.hinted && q.hint) body.push(h('p', { class: 'hint-box' }, h('b', { text: t('play.hint') + ': ' }), q.hint));

  let actions;
  if (!cur.revealed) {
    actions = h(
      'div',
      { class: 'clue-actions' },
      btn(t('play.reveal'), () => dispatch({ t: 'reveal' }), { primary: true, big: true, keys: 'Space' }),
      btn(t('play.takeHint'), () => dispatch({ t: 'hint' }), { big: true, disabled: !ok.has('hint'), keys: 'H', title: t('play.hintCost') }),
      btn(t('play.swap'), () => swapQuestion(), { big: true, disabled: !ok.has('swap') || !game.packs, keys: 'S', title: t('play.swapHelp') }),
      btn(t('play.backToBoard'), () => dispatch({ t: 'close' }), { small: true, cls: 'ghost', disabled: !ok.has('close'), keys: 'Escape' })
    );
  } else {
    body.push(
      h(
        'div',
        { class: 'answer' },
        h('span', { class: 'answer-text', text: q.a }),
        q.alt && q.alt.length ? h('p', { class: 'muted small', text: t('play.alsoAccept', { list: q.alt.join(', ') }) }) : null,
        q.note ? h('p', { class: 'answer-note', text: q.note }) : null,
        q.asOf ? h('span', { class: 'tag', text: t('play.asOf', { when: q.asOf }) }) : null
      )
    );
    const rows = [];
    if (cur.marks[s.turn] === undefined) {
      rows.push(markRow(picking, t('play.pickingAnswered', { name: teamName(picking) }), true));
    } else if (cur.marks[s.turn] === false && rules.steal > 0 && rules.stealOnce) {
      // One steal try: the host picks the team that answered first, and only that team is marked.
      const tile = `${s.round}:${cur.c}:${cur.row}`;
      const chosen = stealPick && stealPick.tile === tile ? game.save.teams.find((tm) => tm.id === stealPick.team) : null;
      rows.push(h('p', { class: 'mark-help', text: t('play.stealWho') }));
      rows.push(h('div', { class: 'steal-pick' }, game.save.teams.filter((tm) => tm.id !== s.turn).map((tm) => h('button', {
        class: 'chip steal-team',
        type: 'button',
        style: { '--team': tm.color },
        'aria-pressed': String(!!chosen && chosen.id === tm.id),
        onClick: () => { stealPick = { tile, team: tm.id }; rerender(); },
      }, teamName(tm)))));
      if (chosen) rows.push(markRow(chosen, t('play.stealAnswer', { name: teamName(chosen), n: stealValue(cur.value, rules) }), true));
    } else if (cur.marks[s.turn] === false && rules.steal > 0) {
      rows.push(h('p', { class: 'mark-help', text: t('play.stealHelp') }));
      game.save.teams.filter((tm) => cur.marks[tm.id] === undefined).forEach((tm) => rows.push(markRow(tm, teamName(tm), false)));
    }
    // With steals off and no penalty, "Nobody got it" would do the same as Wrong, so it is shown only when it differs.
    if (rules.steal > 0 || rules.negative) {
      rows.push(h('div', { class: 'mark-row' }, btn(cur.marks[s.turn] === false && rules.steal === 0 ? t('play.next') : t('play.nobody'), () => dispatch({ t: 'nobody' }), { keys: '0', primary: cur.marks[s.turn] === false && rules.steal === 0 })));
    }
    actions = h('div', { class: 'marks' }, rows);
  }

  const report = sample ? null : h('a', {
    class: 'report-link',
    href: newIssueURL({ template: 'question-problem.yml', title: `Question problem: ${cur.qid}`, fields: { 'question-id': cur.qid, question: q.q } }),
    target: '_blank',
    rel: 'noopener',
  }, t('play.report'));

  return h(
    'div',
    { class: 'overlay game-overlay' },
    h(
      'div',
      { class: 'modal wide clue-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': `${cat.name}, ${t('board.points', { n: cur.value })}` },
      h('div', { class: 'clue-top' }, head, showTimer && timer ? timer.el : null),
      body,
      actions,
      report
    )
  );
}

function markRow(team, label, first) {
  const index = game.save.teams.indexOf(team) + 1;
  return h(
    'div',
    { class: 'mark-row', style: { '--team': team.color } },
    h('span', { class: 'mark-name', text: label }),
    btn(t('play.right'), () => dispatch({ t: 'mark', team: team.id, ok: true }), { primary: first, keys: String(index), cls: 'right' }),
    btn(t('play.wrong'), () => dispatch({ t: 'mark', team: team.id, ok: false }), { keys: 'Shift+' + index, cls: 'wrong' })
  );
}

function standingsList(s, { big } = {}) {
  return h(
    'ol',
    { class: 'standings' + (big ? ' big' : '') },
    standings(game.save, s).map((row) =>
      h('li', { class: 'standing', style: { '--team': row.color } }, h('span', { class: 'rank', text: String(row.rank) }), h('span', { class: 'standing-name', text: row.name }), h('span', { class: 'standing-pts', text: formatScore(row.score) }))
    )
  );
}

function roundEndView(s) {
  const total = game.save.config.rounds.length;
  const last = s.round >= total - 1;
  const finalOn = game.save.config.final && game.save.config.final.on && game.save.finalQ;
  const label = !last ? t('play.startRound', { n: s.round + 2 }) : finalOn ? t('play.toFinal') : t('play.seeResults');
  return h('section', { class: 'round-end' }, h('h1', { text: t('play.roundOver', { n: s.round + 1 }) }), standingsList(s, { big: true }), h('div', { class: 'row-actions center' }, btn(label, () => dispatch({ t: 'round.next' }), { primary: true, big: true })));
}

function finalView(s) {
  const f = s.final;
  const q = currentQuestion(game.save, s);
  const cat = q ? category(q.cat) : null;
  const floor = finalFloor(game.save.config);
  const head = h('div', { class: 'final-head' }, cat ? h('span', { class: 'bubble', style: { '--c': cat.color } }, icon(cat.art, theme().art, { size: 48 })) : null, h('div', null, h('h1', { text: t('play.final') }), cat ? h('p', { class: 'muted', text: t('play.finalTopic', { cat: cat.name }) }) : null));
  if (f.stage === 'wagers') {
    // A team with points bets a whole number from MIN_WAGER up to its limit; a team on 0 or less sits the final out.
    // The question stays hidden until every team that can bet has a valid bet typed in.
    const bettors = [];
    const missing = h('p', { class: 'muted wager-missing' });
    const ask = btn(t('play.showFinal'), () => {
      if (!bettors.every((b) => b.read().ok)) return;
      // A bet typed but not yet saved (its box still has focus) is saved first.
      bettors.forEach((b) => {
        const v = b.read();
        if (v.n !== (game.state.final.wagers[b.team.id] || 0)) dispatch({ t: 'final.wager', team: b.team.id, amount: v.n });
      });
      dispatch({ t: 'final.ask' });
    }, { primary: true, big: true });
    const refreshAsk = () => {
      ask.disabled = !bettors.every((b) => b.read().ok);
      missing.textContent = ask.disabled ? t('play.wagerMissing') : '';
    };
    const cards = game.save.teams.map((team) => {
      const max = maxWager(s.scores[team.id] || 0, floor);
      if (max < MIN_WAGER) {
        return h('div', { class: 'wager sitout', style: { '--team': team.color } }, h('span', { class: 'wager-name', text: teamName(team) }), h('small', { class: 'muted', text: t('play.wagerSitOut') }));
      }
      const saved = f.wagers[team.id] || 0;
      const input = h('input', { class: 'input', type: 'number', inputmode: 'numeric', min: String(MIN_WAGER), max: String(max), step: '1', value: saved ? String(saved) : '', placeholder: t('play.wagerRange', { min: MIN_WAGER, max }), 'aria-label': t('play.wagerFor', { name: teamName(team) }) });
      const error = h('small', { class: 'wager-error', role: 'alert' });
      const read = () => {
        const text = input.value.trim();
        const n = Number(text);
        return { ok: text !== '' && Number.isInteger(n) && n >= MIN_WAGER && n <= max, n, empty: text === '' };
      };
      const show = () => {
        const v = read();
        const bad = !v.ok && !v.empty;
        error.textContent = bad ? t('play.wagerError', { min: MIN_WAGER, max }) : '';
        input.setAttribute('aria-invalid', String(bad));
        refreshAsk();
        return v;
      };
      input.addEventListener('input', show);
      input.addEventListener('change', () => {
        const v = show();
        if (v.ok && v.n !== (game.state.final.wagers[team.id] || 0)) dispatch({ t: 'final.wager', team: team.id, amount: v.n });
      });
      bettors.push({ team, read });
      return h('label', { class: 'wager', style: { '--team': team.color } }, h('span', { class: 'wager-name', text: teamName(team) }), input, h('small', { class: 'muted', text: t('play.wagerMax', { min: MIN_WAGER, n: max }) }), error);
    });
    refreshAsk();
    return h(
      'section',
      { class: 'final' },
      head,
      h('p', { text: t('play.wagerHelp') }),
      h('div', { class: 'wagers' }, cards),
      h('div', { class: 'row-actions' }, ask),
      missing
    );
  }
  const answer = f.stage === 'revealed' ? h('div', { class: 'answer' }, h('span', { class: 'answer-text', text: q.a }), q.note ? h('p', { class: 'answer-note', text: q.note }) : null) : null;
  const judging = f.stage === 'revealed'
    ? h('div', { class: 'marks' },
      game.save.teams.map((team) => maxWager(s.scores[team.id] || 0, floor) < MIN_WAGER
        ? h('div', { class: 'mark-row sitout', style: { '--team': team.color } }, h('span', { class: 'mark-name', text: t('play.sitsOut', { name: teamName(team) }) }))
        : h('div', { class: 'mark-row', style: { '--team': team.color } },
          h('span', { class: 'mark-name', text: t('play.wagered', { name: teamName(team), n: f.wagers[team.id] || 0 }) }),
          btn(t('play.right'), () => dispatch({ t: 'final.mark', team: team.id, ok: true }), { cls: 'right' + (f.marks[team.id] === true ? ' on' : '') }),
          btn(t('play.wrong'), () => dispatch({ t: 'final.mark', team: team.id, ok: false }), { cls: 'wrong' + (f.marks[team.id] === false ? ' on' : '') }))),
      h('div', { class: 'row-actions' }, btn(t('play.finish'), () => dispatch({ t: 'final.apply' }), { primary: true, big: true, disabled: !allowed(game.save, s).has('final.apply') })),
      allowed(game.save, s).has('final.apply') ? null : h('p', { class: 'muted', text: t('play.finishMissing') }))
    : h('div', { class: 'row-actions' }, btn(t('play.reveal'), () => dispatch({ t: 'final.reveal' }), { primary: true, big: true }));
  return h('section', { class: 'final' }, h('div', { class: 'clue-top' }, head, f.stage === 'question' && timer ? timer.el : null), ...clueNodes(q), answer, judging);
}

// Podium layout: the first team in the middle, then the rest alternately to its left and right, so a winner stays
// in the centre even when the teams behind it are tied.
function podiumOrder(rows) {
  const out = rows.length ? [rows[0]] : [];
  rows.slice(1).forEach((row, i) => (i % 2 === 0 ? out.unshift(row) : out.push(row)));
  return out;
}

function resultsView(s) {
  const rows = standings(game.save, s);
  // Every team ranked 1 to 3 stands on the podium, and a team's step follows its rank, so tied teams stand level.
  const podium = rows.filter((row) => row.rank <= 3);
  return h(
    'section',
    { class: 'results' },
    h('h1', { class: 'results-title', text: rows.length && rows[0].rank === 1 && (rows.length < 2 || rows[1].rank !== 1) ? t('play.winner', { name: rows[0].name }) : t('play.tie') }),
    h('div', { class: 'podium' }, podiumOrder(podium).map((row) => h('div', { class: 'step step-' + row.rank, style: { '--team': row.color } }, h('span', { class: 'step-rank', text: String(row.rank) }), h('b', { text: row.name }), h('span', { class: 'step-pts', text: formatScore(row.score) })))),
    standingsList(s),
    h(
      'div',
      { class: 'row-actions center' },
      btn(t('play.again'), () => {
        const cfg = Object.assign({}, game.save.config);
        delete cfg.seed;
        startGame({ name: game.save.name, config: cfg, teamNames: game.save.teams.map((tm) => teamName(tm)) }).then((id) => go(`play/${id}`));
      }, { primary: true, big: true }),
      h('a', { class: 'btn big', href: href('') }, t('nav.home'))
    )
  );
}

function pauseOverlay() {
  return h(
    'div',
    { class: 'overlay pause-overlay' },
    h('div', { class: 'modal pause-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('play.paused') },
      h('h1', { text: t('play.paused') }),
      h('p', { class: 'muted', text: t('play.pausedHelp') }),
      h('div', { class: 'row-actions center' },
        btn(t('play.resume'), () => dispatch({ t: 'resume' }), { primary: true, big: true, keys: 'P' }),
        h('a', { class: 'btn big', href: href('') }, t('play.saveExit'))))
  );
}

function frame(s, body, overlay) {
  return h('div', { class: 'game' }, gameBar(s), h('main', { id: 'main', class: 'game-main' }, body), overlay);
}

export function play(args) {
  const id = args[0];
  if (app.status === 'error') return h('div', { class: 'page' }, h('p', { text: String(app.error && app.error.message) }));
  if (app.status !== 'ready' || !game.save || game.save.id !== id) {
    if (openError) {
      const err = openError;
      openError = null;
      return h('div', { class: 'page' }, h('div', { class: 'status-view' }, h('h1', { text: t('play.notFound') }), h('p', { class: 'muted', text: String(err.message || err) }), h('a', { class: 'btn primary', href: href('saves') }, t('play.savedGames'))));
    }
    const node = h('div', { class: 'page' }, loadingView());
    if (app.status !== 'ready') return node;
    return { node, afterMount: () => openGame(id).then(() => rerender(), (err) => { openError = err; rerender(); }) };
  }
  wire();
  const s = game.state;
  let body;
  if (s.phase === 'roundEnd') body = roundEndView(s);
  else if (s.phase === 'final') body = finalView(s);
  else if (s.phase === 'results') body = resultsView(s);
  else body = boardView(s);
  const overlay = s.paused ? pauseOverlay() : s.phase === 'question' ? questionOverlay(s) : null;
  const node = frame(s, body, overlay);
  return {
    node,
    afterMount: () => {
      const target = node.querySelector('.overlay [data-primary]') || (overlay ? null : node.querySelector('.tile:not([disabled])'));
      if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
    },
  };
}
