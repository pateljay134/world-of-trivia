// Colour helpers shared by the page, the data validator and the tests. Pure functions, no DOM.

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(0|1|0?\.\d+)\s*)?\)$/i;

// Returns { r, g, b, a } with r, g, b in 0-255 and a in 0-1, or null when the string is not a colour we accept.
export function parseColor(value) {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  let m = HEX.exec(s);
  if (m) {
    let hex = m[1];
    if (hex.length <= 4) hex = hex.split('').map((c) => c + c).join('');
    const n = (i) => parseInt(hex.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: hex.length === 8 ? n(6) / 255 : 1 };
  }
  m = RGB.exec(s);
  if (m) {
    const [r, g, b] = [m[1], m[2], m[3]].map(Number);
    if (r > 255 || g > 255 || b > 255) return null;
    return { r, g, b, a: m[4] === undefined ? 1 : Number(m[4]) };
  }
  return null;
}

export function isColor(value) {
  return parseColor(value) !== null;
}

// WCAG 2.x relative luminance of an opaque colour.
export function luminance({ r, g, b }) {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

// Draws a possibly transparent colour over an opaque background.
export function over(top, bottom) {
  const a = top.a;
  return {
    r: Math.round(top.r * a + bottom.r * (1 - a)),
    g: Math.round(top.g * a + bottom.g * (1 - a)),
    b: Math.round(top.b * a + bottom.b * (1 - a)),
    a: 1,
  };
}

// WCAG contrast ratio between two colour strings. A transparent foreground is drawn over the background first.
export function contrast(fg, bg) {
  const b = parseColor(bg);
  let f = parseColor(fg);
  if (!f || !b) return NaN;
  if (f.a < 1) f = over(f, b);
  const l1 = luminance(f);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
