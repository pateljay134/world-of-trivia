// Seeded randomness. Boards, doubles, swaps and save ids all draw from a mulberry32 stream, so the same seed builds
// the same game on every device. Nothing here calls Math.random().

// FNV-1a over the UTF-16 code units, finished with the murmur3 mixer so that similar strings get unrelated seeds.
export function hashSeed(text) {
  const s = String(text);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

// Returns a function that gives a new float in [0, 1) on every call.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fisher-Yates shuffle of a copy; the list passed in is left as it was.
export function shuffle(list, rnd) {
  const out = Array.from(list || []);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const held = out[i];
    out[i] = out[j];
    out[j] = held;
  }
  return out;
}

// One item at random, or undefined from an empty list.
export function pick(list, rnd) {
  if (!list || !list.length) return undefined;
  return list[Math.floor(rnd() * list.length)];
}

// One item, with odds in proportion to weightFn(item). An item weighing 0 or less, or not a number, is never picked;
// undefined comes back when nothing can be.
export function weightedPick(items, weightFn, rnd) {
  const list = items || [];
  const weights = list.map((item) => {
    const w = Number(weightFn(item));
    return Number.isFinite(w) && w > 0 ? w : 0;
  });
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (!(total > 0)) return undefined;
  let r = rnd() * total;
  let last;
  for (let i = 0; i < list.length; i++) {
    if (!weights[i]) continue;
    if (r < weights[i]) return list[i];
    r -= weights[i];
    last = list[i];
  }
  return last; // floating-point rounding can leave r a hair above the final weight
}
