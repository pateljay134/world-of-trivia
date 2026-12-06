// Confetti on one full-window canvas above the page: 'small' for a right answer, 'big' for a double or a steal and
// 'win' for the results. Nothing is drawn when the device asks for reduced motion, slow devices get half the
// pieces, and the animation loop stops as soon as the last piece is gone.

const LEVELS = {
  small: { count: 70, from: 'middle', power: 1, life: 2.2, rain: 0 },
  big: { count: 150, from: 'sides', power: 1.35, life: 3, rain: 0 },
  win: { count: 170, from: 'sides', power: 1.45, life: 4, rain: 3.5 },
};
const RAIN_PER_SECOND = 60;
const FALLBACK_COLORS = ['#ff7b7b', '#4fd1c5', '#ffc845', '#b39dff', '#6cb6ff', '#ff8fc7', '#5fe0a0', '#ffa257'];
const MAX_PIECES = 700;
const SLOW_FRAME_MS = 33;
const MAX_PIXELS = 2500000; // canvas pixels, so a 4K TV does not allocate a huge backing store

export function createCelebrate() {
  let canvas = null;
  let g = null;
  let pieces = [];
  let rains = [];
  let raf = 0;
  let last = 0;
  let width = 0;
  let height = 0;
  let scale = 1;
  let quality = 1; // share of pieces to spawn; halves while frames are slow, recovers when they are fast again
  let frameMs = 16; // smoothed frame time
  let settle = 0; // frames to wait before judging the frame time again

  function reducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function mount() {
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'fx-confetti';
      canvas.setAttribute('aria-hidden', 'true');
      const s = canvas.style;
      s.position = 'fixed';
      s.left = '0';
      s.top = '0';
      s.width = '100%';
      s.height = '100%';
      s.pointerEvents = 'none';
      s.zIndex = '90';
      g = canvas.getContext('2d');
    }
    if (!g) return false;
    if (!canvas.parentNode) {
      document.body.appendChild(canvas);
      window.addEventListener('resize', resize);
      resize();
    }
    return true;
  }

  function resize() {
    width = window.innerWidth || document.documentElement.clientWidth;
    height = window.innerHeight || document.documentElement.clientHeight;
    scale = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / Math.max(1, width * height)));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
  }

  function add(x, y, angle, speed, colors, life) {
    if (pieces.length >= MAX_PIECES) return;
    const unit = Math.min(width, height);
    const size = Math.max(6, unit * 0.012) * (0.7 + Math.random() * 0.6);
    const strip = Math.random() < 0.3;
    pieces.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      w: strip ? size * 0.35 : size,
      h: strip ? size * 1.6 : size * 0.6,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 12,
      tilt: Math.random() * Math.PI * 2,
      flip: 4 + Math.random() * 6,
      sway: unit * (0.02 + Math.random() * 0.05),
      phase: Math.random() * Math.PI * 2,
      fall: unit * (0.14 + Math.random() * 0.1),
      age: 0,
      life: life * (0.8 + Math.random() * 0.4),
      alpha: 1,
    });
  }

  // 'middle' pops upward from below the centre; 'sides' fires from both bottom corners toward the middle.
  function shoot(spec, colors) {
    const unit = Math.min(width, height);
    const count = Math.round(spec.count * quality);
    for (let i = 0; i < count; i++) {
      const speed = unit * spec.power * (0.65 + Math.random() * 0.55);
      if (spec.from === 'middle') {
        const x = width / 2 + (Math.random() - 0.5) * unit * 0.08;
        add(x, height * 0.7, -Math.PI / 2 + (Math.random() - 0.5) * 1.7, speed, colors, spec.life);
      } else {
        const up = (0.22 + Math.random() * 0.17) * Math.PI;
        const left = i % 2 === 0;
        add(left ? 0 : width, height * 0.92, left ? -up : up - Math.PI, speed, colors, spec.life);
      }
    }
  }

  function drizzle(dt) {
    const unit = Math.min(width, height);
    for (const r of rains) {
      r.left -= dt;
      r.carry += RAIN_PER_SECOND * quality * dt;
      while (r.carry >= 1) {
        r.carry -= 1;
        const angle = Math.PI / 2 + (Math.random() - 0.5) * 0.6;
        add(Math.random() * width, -20, angle, unit * (0.1 + Math.random() * 0.15), r.colors, r.life);
      }
    }
    rains = rains.filter((r) => r.left > 0);
  }

  function move(dt) {
    const unit = Math.min(width, height);
    const gravity = unit * 1.8;
    const dragX = Math.exp(-1.3 * dt);
    const dragY = Math.exp(-0.6 * dt);
    const kept = [];
    for (const p of pieces) {
      p.age += dt;
      p.vx *= dragX;
      p.vy = Math.min(p.vy * dragY + gravity * dt, p.fall);
      p.phase += 3 * dt;
      p.x += (p.vx + Math.sin(p.phase) * p.sway) * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
      p.tilt += p.flip * dt;
      const left = p.life - p.age;
      p.alpha = left < 0.6 ? Math.max(0, left / 0.6) : 1;
      if (left > 0 && p.y < height + 40) kept.push(p);
    }
    pieces = kept;
  }

  function draw() {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of pieces) {
      const cos = Math.cos(p.rot);
      const sin = Math.sin(p.rot);
      // Squashing one axis by the tilt makes each piece look like paper turning over.
      const flat = Math.cos(p.tilt);
      g.globalAlpha = p.alpha;
      g.fillStyle = p.color;
      g.setTransform(scale * cos, scale * sin, -scale * sin * flat, scale * cos * flat, scale * p.x, scale * p.y);
      g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
  }

  // While frames take longer than 33 ms, drop half the pieces and spawn half as many; recover when frames are fast.
  // At 40 pieces or fewer the confetti is not what slows the device, so halving stops there and the next burst still
  // gets at least a quarter of its pieces.
  function judge(ms) {
    if (ms > 250) return; // a long gap means the tab was hidden, not that the device is slow
    frameMs = frameMs * 0.85 + ms * 0.15;
    if (settle > 0) {
      settle -= 1;
    } else if (frameMs > SLOW_FRAME_MS && pieces.length > 40) {
      pieces = pieces.filter((p, i) => i % 2 === 0);
      quality = Math.max(0.25, quality / 2);
      settle = 15;
    } else if (frameMs < 20 && quality < 1) {
      quality = Math.min(1, quality * 2);
      settle = 30;
    }
  }

  function frame(now) {
    raf = 0;
    try {
      const ms = last ? now - last : 16;
      last = now;
      judge(ms);
      const dt = Math.min(ms, 50) / 1000;
      drizzle(dt);
      move(dt);
      draw();
    } catch (err) {
      stop();
      return;
    }
    if (pieces.length || rains.length) raf = window.requestAnimationFrame(frame);
    else stop();
  }

  function burst(level, palette) {
    try {
      if (reducedMotion()) return;
      const spec = Object.prototype.hasOwnProperty.call(LEVELS, level) ? LEVELS[level] : LEVELS.small;
      const given = Array.isArray(palette) ? palette.filter((c) => typeof c === 'string' && c) : [];
      const colors = given.length ? given : FALLBACK_COLORS;
      if (!mount()) return;
      shoot(spec, colors);
      if (spec.rain) rains.push({ left: spec.rain, carry: 0, colors, life: spec.life });
      if (!raf) {
        last = 0;
        raf = window.requestAnimationFrame(frame);
      }
    } catch (err) {
      // Confetti is decoration; a failure must never stop the game.
    }
  }

  function stop() {
    if (raf) window.cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
    pieces = [];
    rains = [];
    window.removeEventListener('resize', resize);
    if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
    // A zero-size canvas lets the browser free its pixels between celebrations.
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  return { burst, stop };
}
