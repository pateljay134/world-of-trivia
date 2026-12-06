// Category icons come from data/art.json as SVG text with {{a}} {{b}} {{c}} colour slots. They are shown through
// <img src="data:..."> so an icon can never run code or load anything, whatever the data says.

import { h } from './dom.js';
import { isColor } from '../core/color.js';

let icons = {};

export function setIcons(map) {
  icons = map && typeof map === 'object' ? map : {};
}

export function iconSrc(id, colors) {
  const svg = icons[id] || icons.fallback || '';
  const filled = svg.replace(/\{\{([abc])\}\}/g, (_, slot) => (isColor(colors[slot]) ? colors[slot] : '#888888'));
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(filled);
}

export function icon(id, colors, { size = 48, label = '' } = {}) {
  return h('img', {
    class: 'icon',
    src: iconSrc(id, colors),
    width: size,
    height: size,
    alt: label,
    draggable: 'false',
  });
}
