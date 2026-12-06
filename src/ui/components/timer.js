// The question timer: a ring that empties as the time runs out, the seconds in the middle and a Pause/Resume button.
// It runs on the pure countdown, ticks only while running, and tells screen readers at 10 seconds and at zero.

import { createCountdown } from '../../core/countdown.js';
import { h } from '../dom.js';
import { t } from '../strings.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const RADIUS = 44;
const LENGTH = 2 * Math.PI * RADIUS;
const TICK_MS = 100;

function svg(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const key of Object.keys(attrs)) node.setAttribute(key, String(attrs[key]));
  return node;
}

function clockNow() {
  const perf = window.performance;
  return perf && typeof perf.now === 'function' ? perf.now() : Date.now();
}

// onTick(seconds, stage) runs each time the whole seconds left change while running; zero is left to onDone.
// onState(state) runs when the state changes, including through the timer's own Pause/Resume button.
// Taking el off the page stops the timer without calling anything.
export function createTimer({ label, onDone, onTick, onState, now } = {}) {
  const countdown = createCountdown(typeof now === 'function' ? now : clockNow);
  const progress = svg('circle', {
    class: 'timer-progress',
    cx: 50,
    cy: 50,
    r: RADIUS,
    transform: 'rotate(-90 50 50)',
    'stroke-dasharray': LENGTH.toFixed(2),
  });
  const ring = svg('svg', { class: 'timer-svg', viewBox: '0 0 100 100', 'aria-hidden': 'true', focusable: 'false' });
  ring.appendChild(svg('circle', { class: 'timer-track', cx: 50, cy: 50, r: RADIUS }));
  ring.appendChild(progress);
  const num = h('span', { class: 'timer-num', role: 'timer' });
  const live = h('span', { class: 'timer-live', 'aria-live': 'polite' });
  const button = h('button', { class: 'btn small timer-toggle', type: 'button', onClick: toggle });
  const el = h(
    'div',
    { class: 'timer', role: 'group', 'aria-label': label || t('timer.label') },
    h('div', { class: 'timer-ring' }, ring, num),
    button,
    live
  );

  let interval = null;
  let total = 0;
  let shown = null; // whole seconds last passed to onTick
  let stage = 'calm';
  let reported = 'idle';
  let finished = false;
  let mounted = false;

  function paint() {
    const state = countdown.state();
    const fraction = total > 0 ? countdown.remainingMs() / total : 0;
    const current = countdown.stage();
    // A negative offset makes the ring empty clockwise from 12 o'clock, like a clock hand sweeping.
    progress.style.strokeDashoffset = (-LENGTH * (1 - fraction)).toFixed(2) + 'px';
    // A round line cap draws a dot even at zero length, so an empty ring hides the circle.
    progress.style.visibility = fraction > 0 ? 'visible' : 'hidden';
    num.textContent = state === 'idle' ? '' : String(countdown.seconds());
    el.classList.toggle('warn', current === 'warn');
    el.classList.toggle('hot', current === 'hot');
    el.setAttribute('data-state', state);
    button.textContent = state === 'paused' ? t('timer.resume') : t('timer.pause');
    button.disabled = state !== 'running' && state !== 'paused';
  }

  function say(text) {
    if (live.textContent !== text) live.textContent = text;
  }

  function report() {
    const state = countdown.state();
    if (state === reported) return;
    reported = state;
    if (onState) onState(state);
  }

  function startTick() {
    clearTick();
    interval = setInterval(tick, TICK_MS);
  }

  function clearTick() {
    if (interval !== null) clearInterval(interval);
    interval = null;
  }

  // A timer whose element left the page (the screen was redrawn) must not keep ticking or fire onDone later.
  function onPage() {
    const connected = typeof el.isConnected === 'boolean' ? el.isConnected : document.documentElement.contains(el);
    if (connected) mounted = true;
    return connected || !mounted;
  }

  function tick() {
    if (!onPage()) {
      clearTick();
      countdown.stop();
      reported = 'idle';
      return;
    }
    paint();
    const state = countdown.state();
    if (state === 'done') {
      finish();
      return;
    }
    if (state !== 'running') return;
    const next = countdown.stage();
    if (next === 'warn' && stage === 'calm') say(t('timer.warn'));
    stage = next;
    const secs = countdown.seconds();
    if (secs !== shown) {
      shown = secs;
      if (onTick) onTick(secs, next);
    }
  }

  function finish() {
    if (finished) return;
    finished = true;
    clearTick();
    paint();
    say(t('timer.done'));
    report();
    if (onDone) onDone();
  }

  // After a pause, resume or freeze: redraw, and finish if the time ran out between two ticks.
  function sync() {
    paint();
    if (countdown.state() === 'done') finish();
    else report();
  }

  // A length of 0 ends at the first tick, so onDone never runs inside start().
  function start(seconds) {
    countdown.start(seconds);
    total = countdown.remainingMs();
    shown = null;
    finished = false;
    stage = countdown.stage();
    say('');
    startTick();
    paint();
    if (countdown.state() === 'running') report();
  }

  function pause() {
    if (countdown.state() !== 'running') return;
    countdown.pause();
    if (countdown.state() === 'paused') clearTick();
    sync();
  }

  function resume() {
    if (countdown.state() !== 'paused') return;
    countdown.resume();
    startTick();
    sync();
  }

  function freeze() {
    countdown.freeze();
    if (countdown.state() !== 'running') clearTick();
    sync();
  }

  function stop() {
    clearTick();
    countdown.stop();
    total = 0;
    shown = null;
    finished = false;
    stage = 'calm';
    say('');
    paint();
    report();
  }

  function running() {
    return countdown.state() === 'running';
  }

  function toggle() {
    if (countdown.state() === 'running') pause();
    else resume();
  }

  paint();
  return { el, start, pause, resume, freeze, stop, running };
}
