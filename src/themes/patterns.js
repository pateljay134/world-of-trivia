// Background pattern kits. Patterns are drawn by code from a checked colour and opacity, never loaded from data.

import { isColor } from '../core/color.js';

const KITS = {
  dots: (c, o) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">` +
    `<circle cx="2" cy="2" r="1.4" fill="${c}" fill-opacity="${o}"/>` +
    `<circle cx="16" cy="16" r="1.4" fill="${c}" fill-opacity="${o}"/></svg>`,
  grid: (c, o) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">` +
    `<path d="M40 0H0v40" fill="none" stroke="${c}" stroke-opacity="${o}" stroke-width="1"/></svg>`,
};

// Returns a CSS background-image value, or "none".
export function patternImage(pattern) {
  if (!pattern || !KITS[pattern.kit] || !isColor(pattern.color)) return 'none';
  const opacity = Math.min(0.3, Math.max(0, Number(pattern.opacity) || 0));
  const svg = KITS[pattern.kit](pattern.color, opacity);
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
}
