// Sound effects and the final-question music, made with the Web Audio API (no audio files). Every call is a safe
// no-op when the browser has no Web Audio or sound is off. Browsers keep audio silent until the first tap or key
// press, so the page calls unlock() from those events; it is cheap to call every time.

const MASTER_LEVEL = 0.7;
const MUSIC_LEVEL = 0.3;
const LONGEST_MUSIC = 600; // seconds, for startMusic() without a length

function hz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function envelope(param, start, len, level) {
  const attack = Math.min(0.012, len / 3);
  param.setValueAtTime(0.0001, start);
  param.exponentialRampToValueAtTime(level, start + attack);
  param.exponentialRampToValueAtTime(0.0001, start + len);
}

function disconnect(node) {
  try {
    node.disconnect();
  } catch (err) {
    // Already disconnected.
  }
}

// Schedules notes and noise from one start time on the audio clock.
// note(offset s, MIDI note, length s, wave, level, MIDI note to slide to or 0, low-pass cutoff in Hz or 0)
// hiss(offset s, length s, level, filter type, filter Hz, Hz to sweep to or 0, filter Q)
function voice(ctx, dest, at, noise) {
  return {
    note(offset, midi, len, wave, level, slideTo, cutoff) {
      const start = at + offset;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(hz(midi), start);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(hz(slideTo), start + len);
      envelope(amp.gain, start, len, level);
      if (cutoff) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = cutoff;
        osc.connect(filter);
        filter.connect(amp);
      } else {
        osc.connect(amp);
      }
      amp.connect(dest);
      osc.start(start);
      osc.stop(start + len + 0.05);
      osc.onended = () => disconnect(amp);
    },
    hiss(offset, len, level, type, freq, sweepTo, q) {
      const start = at + offset;
      const src = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const amp = ctx.createGain();
      src.buffer = noise;
      src.loop = true;
      filter.type = type;
      filter.frequency.setValueAtTime(freq, start);
      if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, start + len);
      filter.Q.value = q || 0.8;
      envelope(amp.gain, start, len, level);
      src.connect(filter);
      filter.connect(amp);
      amp.connect(dest);
      src.start(start, Math.random() * 0.5);
      src.stop(start + len + 0.05);
      src.onended = () => disconnect(amp);
    },
  };
}

// Short cues written for this game.
const CUES = {
  // A tile opens: a soft whoosh under a rising pair of notes.
  open(v) {
    v.hiss(0, 0.2, 0.05, 'bandpass', 700, 4200, 1.2);
    v.note(0.02, 79, 0.1, 'triangle', 0.2);
    v.note(0.1, 84, 0.22, 'triangle', 0.2);
  },
  // One second passing near the end: a light wooden click.
  tick(v) {
    v.note(0, 91, 0.05, 'sine', 0.14);
    v.hiss(0, 0.03, 0.03, 'highpass', 5000);
  },
  // The answer shows: a bright broken chord with a little sparkle.
  reveal(v) {
    v.note(0, 76, 0.32, 'sine', 0.16);
    v.note(0.06, 81, 0.32, 'sine', 0.16);
    v.note(0.12, 85, 0.45, 'sine', 0.16);
    v.hiss(0.1, 0.3, 0.025, 'highpass', 7000);
  },
  // Right: an upward run that lands on a held top note.
  right(v) {
    v.note(0, 72, 0.12, 'triangle', 0.2);
    v.note(0.07, 76, 0.12, 'triangle', 0.2);
    v.note(0.14, 79, 0.12, 'triangle', 0.2);
    v.note(0.21, 84, 0.42, 'triangle', 0.22);
    v.note(0.21, 96, 0.3, 'sine', 0.05);
  },
  // Wrong: two low notes stepping down, muffled so they never sound harsh.
  wrong(v) {
    v.note(0, 57, 0.2, 'sawtooth', 0.14, 0, 900);
    v.note(0.2, 53, 0.36, 'sawtooth', 0.14, 52, 900);
  },
  // A steal: a quick upward slide, then two bright pings.
  steal(v) {
    v.note(0, 67, 0.16, 'square', 0.08, 79, 1600);
    v.note(0.16, 86, 0.22, 'sine', 0.17);
    v.note(0.24, 93, 0.3, 'sine', 0.13);
  },
  // Nobody got it: a gentle shrug of two falling notes.
  nobody(v) {
    v.note(0, 74, 0.24, 'sine', 0.16);
    v.note(0.24, 69, 0.42, 'sine', 0.16, 68);
  },
  // A double tile: a rising sweep that opens into a chord with sparkles on top.
  double(v) {
    v.hiss(0, 0.36, 0.05, 'bandpass', 500, 5000, 1.5);
    v.note(0, 60, 0.36, 'sawtooth', 0.07, 84, 2200);
    for (const m of [72, 76, 79, 84]) v.note(0.36, m, 0.65, 'triangle', 0.1);
    v.note(0.44, 88, 0.22, 'sine', 0.07);
    v.note(0.52, 91, 0.22, 'sine', 0.07);
    v.note(0.6, 96, 0.3, 'sine', 0.07);
  },
  // A new round: three notes over a warm open chord.
  round(v) {
    v.note(0, 76, 0.12, 'triangle', 0.18);
    v.note(0.1, 74, 0.12, 'triangle', 0.18);
    v.note(0.2, 79, 0.5, 'triangle', 0.2);
    v.note(0.2, 60, 0.55, 'triangle', 0.1);
    v.note(0.2, 67, 0.55, 'triangle', 0.1);
  },
  // The winners: a zigzag climb to a held chord with sparkles.
  win(v) {
    v.note(0, 72, 0.14, 'triangle', 0.2);
    v.note(0.12, 79, 0.14, 'triangle', 0.2);
    v.note(0.24, 76, 0.14, 'triangle', 0.2);
    v.note(0.36, 84, 1.1, 'triangle', 0.22);
    for (const m of [60, 67, 76]) v.note(0.36, m, 1.2, 'triangle', 0.09);
    v.note(0.5, 88, 0.3, 'sine', 0.07);
    v.note(0.62, 91, 0.3, 'sine', 0.07);
    v.note(0.74, 96, 0.5, 'sine', 0.07);
    v.hiss(0.36, 0.8, 0.02, 'highpass', 7000);
  },
};

// The final-question music: an original 8-bar loop at 108 beats a minute in D dorian. A marimba-like broken chord
// runs over a plucked bass and a soft shaker; bars 5 to 8 add a few high bell notes.
const STEP = 60 / 108 / 2; // one eighth note, in seconds
const LOOP_STEPS = 64;
const CHORDS = [
  [62, 65, 69, 72, 76], // Dm9
  [65, 69, 71, 74, 76], // G13
  [64, 67, 71, 74, 79], // Em7
  [64, 67, 69, 73, 76], // A7
];
const ARP = [0, 2, 3, 4, -1, 3, 2, 1]; // chord tone for each eighth note, -1 for a rest
const BASS = [
  [50, 45, 48, 45],
  [55, 50, 53, 50],
  [52, 47, 50, 47],
  [45, 52, 55, 49],
];
const BELLS = [
  [76, 0, 0, 0, 0, 0, 77, 0],
  [76, 0, 0, 0, 0, 0, 74, 0],
  [71, 0, 0, 0, 0, 0, 74, 0],
  [73, 0, 0, 0, 76, 0, 79, 0],
];

function musicStep(v, step) {
  const bar = Math.floor(step / 8) % 8;
  const i = step % 8;
  const chord = CHORDS[bar % 4];
  if (ARP[i] >= 0) {
    v.note(0, chord[ARP[i]], 0.3, 'sine', 0.11);
    v.note(0, chord[ARP[i]] + 24, 0.07, 'sine', 0.02);
  }
  if (i % 2 === 0) v.note(0, BASS[bar % 4][i / 2], 0.45, 'sawtooth', 0.08, 0, 520);
  v.hiss(0, 0.035, i % 2 ? 0.03 : 0.015, 'highpass', 7000);
  if (i === 2 || i === 6) v.hiss(0, 0.05, 0.04, 'bandpass', 1800, 0, 3);
  const bell = bar >= 4 ? BELLS[bar - 4][i] : 0;
  if (bell) v.note(0, bell + 12, 1.3, 'sine', 0.05);
}

export function createSfx() {
  let ctx = null;
  let master = null;
  let noise = null;
  let on = true;
  let primed = false;
  let music = null; // { out, interval, cleanup } while the music plays

  // Creates the audio context on first use. Where the browser can tell, it waits for the first tap or key press,
  // because a context made before that starts silenced.
  function context() {
    if (ctx) return ctx;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    const activation = navigator.userActivation;
    if (activation && !activation.hasBeenActive) return null;
    const created = new Ctor();
    master = created.createGain();
    master.gain.value = on ? MASTER_LEVEL : 0;
    const limiter = created.createDynamicsCompressor();
    master.connect(limiter);
    limiter.connect(created.destination);
    noise = created.createBuffer(1, created.sampleRate, created.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    ctx = created;
    return ctx;
  }

  function wake() {
    if (ctx.state === 'running' || ctx.state === 'closed' || typeof ctx.resume !== 'function') return;
    const p = ctx.resume();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  }

  function unlock() {
    if (!on) return;
    try {
      if (!context()) return;
      wake();
      // iOS before version 13 also wants a sound started inside the gesture before it plays anything.
      if (!primed) {
        primed = true;
        const src = ctx.createBufferSource();
        src.buffer = ctx.createBuffer(1, 1, 22050);
        src.connect(ctx.destination);
        src.start(0);
      }
    } catch (err) {
      // No audio on this device: the game carries on silently.
    }
  }

  function setEnabled(value) {
    on = Boolean(value);
    if (!on) stopMusic();
    if (!ctx) return;
    try {
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(on ? MASTER_LEVEL : 0, ctx.currentTime, 0.02);
      if (on) wake();
    } catch (err) {
      // See unlock().
    }
  }

  function play(name) {
    if (!on || !Object.prototype.hasOwnProperty.call(CUES, name)) return;
    try {
      if (!context()) return;
      wake();
      CUES[name](voice(ctx, master, ctx.currentTime + 0.01, noise));
    } catch (err) {
      // See unlock().
    }
  }

  // Plays the loop for `seconds` (until stopMusic() when no length is given) and fades it out at the end.
  function startMusic(seconds) {
    stopMusic();
    if (!on) return;
    try {
      if (!context()) return;
      wake();
      const c = ctx;
      const out = c.createGain();
      const begin = c.currentTime + 0.05;
      const end = begin + (Number(seconds) > 0 ? Math.max(1, Number(seconds)) : LONGEST_MUSIC);
      out.gain.setValueAtTime(0.0001, begin);
      out.gain.exponentialRampToValueAtTime(MUSIC_LEVEL, begin + 0.4);
      out.gain.setValueAtTime(MUSIC_LEVEL, Math.max(begin + 0.4, end - 0.8));
      out.gain.linearRampToValueAtTime(0, end);
      out.connect(master);
      const m = { out, interval: null, cleanup: null };
      let step = 0;
      let at = begin;
      const pump = () => {
        if (music !== m) return;
        // Hidden tabs run timers about once a second, so the notes are scheduled further ahead there.
        const horizon = c.currentTime + (document.hidden ? 1.6 : 0.4);
        while (at < horizon && at < end) {
          musicStep(voice(c, out, at, noise), step);
          step = (step + 1) % LOOP_STEPS;
          at += STEP;
        }
        if (at >= end && m.interval !== null) {
          clearInterval(m.interval);
          m.interval = null;
          m.cleanup = setTimeout(() => {
            if (music === m) music = null;
            disconnect(out);
          }, (end - c.currentTime + 1.5) * 1000);
        }
      };
      music = m;
      m.interval = setInterval(pump, 100);
      pump();
    } catch (err) {
      // See unlock().
    }
  }

  function stopMusic() {
    const m = music;
    music = null;
    if (!m) return;
    clearInterval(m.interval);
    clearTimeout(m.cleanup);
    try {
      m.out.gain.cancelScheduledValues(ctx.currentTime);
      m.out.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
    } catch (err) {
      // See unlock().
    }
    setTimeout(() => disconnect(m.out), 500);
  }

  return {
    unlock,
    setEnabled,
    enabled: () => on,
    play,
    startMusic,
    stopMusic,
  };
}
