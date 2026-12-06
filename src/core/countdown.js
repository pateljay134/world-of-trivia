// The question countdown as a small state machine. Time comes from the now() function the caller passes in
// (milliseconds), so the page and the Node tests (with a fake clock) run the same code.

const WARN_MS = 10000;
const HOT_MS = 5000;

export function createCountdown(now) {
  let status = 'idle';
  let total = 0; // length of the current run in ms
  let endAt = 0; // clock time at which a running countdown reaches zero
  let left = 0; // ms left while paused, frozen or done

  // Reading the clock is also how a running countdown notices that it has reached zero.
  function remainingMs() {
    if (status !== 'running') return left;
    const ms = endAt - now();
    if (ms <= 0) {
      status = 'done';
      left = 0;
      return 0;
    }
    // A clock that steps backwards never shows more than the full time.
    return Math.min(ms, total);
  }

  function hold(next) {
    const ms = remainingMs();
    if (status === 'running') {
      left = ms;
      status = next;
    }
  }

  return {
    // A length of 0 or less (or not a number) ends the countdown at once.
    start(seconds) {
      const ms = Math.round(Number(seconds) * 1000);
      total = Number.isFinite(ms) && ms > 0 ? ms : 0;
      left = total;
      endAt = now() + total;
      status = total > 0 ? 'running' : 'done';
    },
    pause() {
      if (status === 'running') hold('paused');
    },
    resume() {
      if (status !== 'paused') return;
      endAt = now() + left;
      status = 'running';
    },
    // Holds the time left for good, for example once the answer is shown. Only start() or stop() leave this state.
    freeze() {
      if (status === 'running') hold('frozen');
      else if (status === 'paused') status = 'frozen';
    },
    stop() {
      status = 'idle';
      total = 0;
      left = 0;
      endAt = 0;
    },
    remainingMs,
    seconds() {
      return Math.ceil(remainingMs() / 1000);
    },
    state() {
      remainingMs();
      return status;
    },
    // An idle countdown has no time to run out, so it stays calm.
    stage() {
      const ms = remainingMs();
      if (status === 'idle' || ms > WARN_MS) return 'calm';
      return ms > HOT_MS ? 'warn' : 'hot';
    },
  };
}
