import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCountdown } from '../../src/core/countdown.js';

// A clock the test moves by hand. It starts far from 0 so no code can get away with assuming time starts at 0.
function fakeClock(start = 5000000) {
  let t = start;
  return {
    now: () => t,
    advance: (ms) => {
      t += ms;
    },
    set: (ms) => {
      t = ms;
    },
  };
}

test('a new countdown is idle, shows nothing left and is calm', () => {
  const cd = createCountdown(fakeClock().now);
  assert.equal(cd.state(), 'idle');
  assert.equal(cd.remainingMs(), 0);
  assert.equal(cd.seconds(), 0);
  assert.equal(cd.stage(), 'calm');
});

test('start runs the full time down with the clock', () => {
  const clock = fakeClock();
  const cd = createCountdown(clock.now);
  cd.start(30);
  assert.equal(cd.state(), 'running');
  assert.equal(cd.remainingMs(), 30000);
  assert.equal(cd.seconds(), 30);
  clock.advance(12500);
  assert.equal(cd.remainingMs(), 17500);
  assert.equal(cd.seconds(), 18);
  assert.equal(cd.state(), 'running');
});

test('seconds round up to whole seconds', () => {
  const clock = fakeClock();
  const cd = createCountdown(clock.now);
  cd.start(10);
  clock.advance(1);
  assert.equal(cd.remainingMs(), 9999);
  assert.equal(cd.seconds(), 10);
  clock.advance(998);
  assert.equal(cd.seconds(), 10, '9001 ms left still shows 10');
  clock.advance(1);
  assert.equal(cd.seconds(), 9, '9000 ms left shows 9');
  clock.advance(8999);
  assert.equal(cd.remainingMs(), 1);
  assert.equal(cd.seconds(), 1, 'the last millisecond still shows 1');
  clock.advance(1);
  assert.equal(cd.seconds(), 0);
});

test('stages: calm above 10 s, warn at 10 s or less, hot at 5 s or less', () => {
  const clock = fakeClock();
  const cd = createCountdown(clock.now);
  cd.start(30);
  assert.equal(cd.stage(), 'calm');
  clock.advance(19999);
  assert.equal(cd.stage(), 'calm', '10.001 s left');
  clock.advance(1);
  assert.equal(cd.stage(), 'warn', '10 s left');
  assert.equal(cd.seconds(), 10);
  clock.advance(4999);
  assert.equal(cd.stage(), 'warn', '5.001 s left');
  clock.advance(1);
  assert.equal(cd.stage(), 'hot', '5 s left');
  assert.equal(cd.seconds(), 5);
  clock.advance(5000);
  assert.equal(cd.state(), 'done');
  assert.equal(cd.stage(), 'hot', 'time up stays hot');
});

test('a countdown that starts under 10 s begins in its stage', () => {
  const clock = fakeClock();
  const cd = createCountdown(clock.now);
  cd.start(8);
  assert.equal(cd.stage(), 'warn');
  cd.start(4);
  assert.equal(cd.stage(), 'hot');
});

test('pause holds the time while the clock moves on, and resume carries on from there', () => {
  const clock = fakeClock();
  const cd = createCountdown(clock.now);
  cd.start(30);
  clock.advance(4200);
  cd.pause();
  assert.equal(cd.state(), 'paused');
  assert.equal(cd.remainingMs(), 25800);
  clock.advance(60000);
  assert.equal(cd.remainingMs(), 25800, 'no time passes while paused');
  assert.equal(cd.seconds(), 26);
  assert.equal(cd.state(), 'paused');
  cd.resume();
  assert.equal(cd.state(), 'running');
  assert.equal(cd.remainingMs(), 25800);
  clock.advance(800);
  assert.equal(cd.remainingMs(), 25000);
  assert.equal(cd.seconds(), 25);
});

test('pause and resume ignore the wrong states', () => {
  const clock = fakeClock();
  const cd = createCountdown(clock.now);
  cd.pause();
  cd.resume();
  assert.equal(cd.state(), 'idle', 'nothing to pause or resume yet');
  cd.start(20);
  cd.resume();
  assert.equal(cd.state(), 'running', 'resume while running changes nothing');
  clock.advance(1000);
  assert.equal(cd.remainingMs(), 19000);
  cd.pause();
  cd.pause();
  clock.advance(5000);
  assert.equal(cd.remainingMs(), 19000, 'a second pause does not move the time');
});

test('freeze holds the time for good: resume and pause do not move it', () => {
  const clock = fakeClock();
  const cd = createCountdown(clock.now);
  cd.start(45);
  clock.advance(7300);
  cd.freeze();
  assert.equal(cd.state(), 'frozen');
  assert.equal(cd.remainingMs(), 37700);
  assert.equal(cd.seconds(), 38);
  clock.advance(100000);
  cd.resume();
  cd.pause();
  assert.equal(cd.state(), 'frozen');
  assert.equal(cd.remainingMs(), 37700);
  assert.equal(cd.stage(), 'calm');
});

test('freeze works from paused, and is ignored when idle or done', () => {
  const clock = fakeClock();
  const cd = createCountdown(clock.now);
  cd.freeze();
  assert.equal(cd.state(), 'idle');
  cd.start(15);
  clock.advance(6000);
  cd.pause();
  clock.advance(3000);
  cd.freeze();
  assert.equal(cd.state(), 'frozen');
  assert.equal(cd.remainingMs(), 9000);
  assert.equal(cd.stage(), 'warn');
  cd.start(1);
  clock.advance(1000);
  cd.freeze();
  assert.equal(cd.state(), 'done', 'a countdown that already ran out stays done');
});

test('reaching zero ends the countdown and time never goes below zero', () => {
  const clock = fakeClock();
  const cd = createCountdown(clock.now);
  cd.start(3);
  clock.advance(2999);
  assert.equal(cd.state(), 'running');
  clock.advance(1);
  assert.equal(cd.state(), 'done');
  assert.equal(cd.remainingMs(), 0);
  clock.advance(10000);
  assert.equal(cd.remainingMs(), 0);
  assert.equal(cd.seconds(), 0);
  cd.pause();
  cd.resume();
  assert.equal(cd.state(), 'done');
});

test('a countdown that runs out unseen is done when it is next asked, even through pause', () => {
  const clock = fakeClock();
  const cd = createCountdown(clock.now);
  cd.start(5);
  clock.advance(9000);
  cd.pause();
  assert.equal(cd.state(), 'done');
  assert.equal(cd.remainingMs(), 0);
});

test('start again restarts with the new length, and a length of 0 or less is done at once', () => {
  const clock = fakeClock();
  const cd = createCountdown(clock.now);
  cd.start(30);
  clock.advance(20000);
  cd.start(15);
  assert.equal(cd.state(), 'running');
  assert.equal(cd.remainingMs(), 15000);
  for (const bad of [0, -5, NaN, 'soon', Infinity]) {
    cd.start(bad);
    assert.equal(cd.state(), 'done', `start(${String(bad)})`);
    assert.equal(cd.remainingMs(), 0);
  }
  cd.start(0.25);
  assert.equal(cd.remainingMs(), 250);
  assert.equal(cd.seconds(), 1);
});

test('stop goes back to idle from any state', () => {
  const clock = fakeClock();
  const cd = createCountdown(clock.now);
  for (const setup of [() => {}, () => cd.pause(), () => cd.freeze(), () => clock.advance(60000)]) {
    cd.start(20);
    clock.advance(2000);
    setup();
    cd.stop();
    assert.equal(cd.state(), 'idle');
    assert.equal(cd.remainingMs(), 0);
    assert.equal(cd.stage(), 'calm');
    cd.resume();
    assert.equal(cd.state(), 'idle', 'resume after stop does nothing');
  }
});

test('a clock that steps backwards never adds time beyond the full length', () => {
  const clock = fakeClock(100000);
  const cd = createCountdown(clock.now);
  cd.start(10);
  clock.set(40000);
  assert.equal(cd.remainingMs(), 10000);
  assert.equal(cd.state(), 'running');
});
