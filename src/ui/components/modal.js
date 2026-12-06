// One dialog at a time: focus moves into it, Tab stays inside, Esc or a click outside closes it, and focus returns
// to where it was.

import { h } from '../dom.js';

let current = null;

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function openModal(content, { label = '', onClose = null, wide = false } = {}) {
  closeModal({ silent: true });
  const dialog = h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': label }, content);
  const overlay = h('div', { class: 'overlay' }, dialog);
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) closeModal();
  });
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
    } else if (e.key === 'Tab') {
      keepFocusInside(e, dialog);
    }
  };
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
  document.body.classList.add('has-modal');
  current = { overlay, onKey, onClose, previous: document.activeElement };
  const first = dialog.querySelector('[autofocus]') || dialog.querySelector(FOCUSABLE);
  if (first) first.focus();
  return dialog;
}

export function closeModal({ silent = false } = {}) {
  if (!current) return;
  const { overlay, onKey, onClose, previous } = current;
  current = null;
  document.removeEventListener('keydown', onKey);
  if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
  document.body.classList.remove('has-modal');
  if (!silent && typeof onClose === 'function') onClose();
  if (previous && typeof previous.focus === 'function' && document.contains(previous)) previous.focus();
}

function keepFocusInside(e, root) {
  const items = Array.prototype.filter.call(root.querySelectorAll(FOCUSABLE), (el) => el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}
