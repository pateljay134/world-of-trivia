// One dialog at a time: focus moves into it, Tab stays inside, Esc or a click outside closes it, and focus returns
// to where it was.

import { h } from '../dom.js';
import { t } from '../strings.js';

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

// In-page stand-ins for the browser's confirm() and prompt(), styled like the rest of the game. Each resolves once:
// confirmDialog with true or false, promptDialog with the trimmed text or null. Esc or a click outside cancels.
export function confirmDialog({ title, message, confirmLabel, cancelLabel = t('dialog.cancel'), danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      closeModal({ silent: true });
      resolve(value);
    };
    // A risky choice starts on Cancel, so a stray Enter does no harm.
    const yes = h('button', { class: 'btn primary' + (danger ? ' danger' : ''), type: 'button', autofocus: !danger, onClick: () => done(true) }, confirmLabel);
    const no = h('button', { class: 'btn', type: 'button', autofocus: danger, onClick: () => done(false) }, cancelLabel);
    openModal(h('div', { class: 'dialog-card' }, h('h2', { text: title }), message ? h('p', { text: message }) : null, h('div', { class: 'row-actions' }, yes, no)),
      { label: title, onClose: () => done(false) });
  });
}

export function promptDialog({ title, label, value = '', confirmLabel, cancelLabel = t('dialog.cancel'), maxLength = 80 }) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (text) => {
      if (settled) return;
      settled = true;
      closeModal({ silent: true });
      resolve(text);
    };
    const input = h('input', { class: 'input', type: 'text', value, maxlength: String(maxLength), autofocus: true, 'aria-label': label });
    const form = h('form', { class: 'dialog-card' },
      h('h2', { text: title }),
      h('label', { class: 'dialog-field' }, h('span', { class: 'muted', text: label }), input),
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn primary', type: 'submit' }, confirmLabel),
        h('button', { class: 'btn', type: 'button', onClick: () => done(null) }, cancelLabel)));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      done(text ? text : null);
    });
    openModal(form, { label: title, onClose: () => done(null) });
    input.select();
  });
}
