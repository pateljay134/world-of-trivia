// Saved games on this device: continue, rename, export to a file, import from a file, delete.

import { h, clear } from '../dom.js';
import { href } from '../router.js';
import { t } from '../strings.js';
import { page, notReady, loadingView } from '../components/chrome.js';
import { confirmDialog, promptDialog } from '../components/modal.js';
import { services } from '../services.js';
import { derive } from '../../core/engine.js';
import { summarize, toFile, fromFile } from '../../core/saves.js';

function slug(text) {
  return String(text || 'game').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'game';
}

function download(name, text) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportGame(id) {
  const save = await services.saves.load(id);
  if (save) download(`${slug(save.name)}.wot.json`, toFile(save));
}

async function renameGame(id, box) {
  const save = await services.saves.load(id);
  if (!save) return;
  const name = await promptDialog({ title: t('saves.renameTitle'), label: t('saves.renamePrompt'), value: save.name, confirmLabel: t('saves.rename') });
  if (!name) return;
  await services.saves.put(Object.assign({}, save, { name: name.slice(0, 80) }));
  fill(box);
}

async function deleteGame(id, name, box) {
  const ok = await confirmDialog({ title: t('saves.deleteTitle'), message: t('saves.deleteConfirm', { name }), confirmLabel: t('saves.delete'), danger: true });
  if (!ok) return;
  await services.saves.remove(id);
  fill(box);
}

function importButton(box, status) {
  const input = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    try {
      const save = fromFile(await file.text());
      const existing = await services.saves.load(save.id);
      if (existing && !(await confirmDialog({ title: t('saves.replaceTitle'), message: t('saves.replaceConfirm', { name: existing.name }), confirmLabel: t('saves.replace') }))) return;
      await services.saves.put(save);
      status.textContent = t('saves.imported', { name: save.name });
      fill(box);
    } catch (err) {
      status.textContent = t('saves.importFailed', { reason: err.message || String(err) });
    }
  });
  return h('span', null, input, h('button', { class: 'btn', type: 'button', onClick: () => input.click() }, t('saves.import')));
}

function card(sum, box) {
  const when = new Date(sum.updated);
  const finished = sum.status === 'finished';
  return h(
    'article',
    { class: 'save-card card' },
    h(
      'div',
      { class: 'save-main' },
      h('b', { class: 'save-name', text: sum.name }),
      h('span', { class: 'muted small', text: `${when.toLocaleDateString()} ${when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` }),
      h('span', { class: 'tag' + (finished ? '' : ' accent'), text: finished ? t('saves.finished') : t('saves.inProgress') }),
      !finished ? h('span', { class: 'muted small', text: t('saves.progress', { round: sum.round, rounds: sum.rounds, tiles: sum.tilesLeft }) }) : null
    ),
    h('ul', { class: 'save-teams' }, sum.teams.map((tm) => h('li', { style: { '--team': tm.color } }, h('span', { text: tm.name }), h('b', { text: String(tm.score) })))),
    h(
      'div',
      { class: 'row-actions' },
      h('a', { class: 'btn primary', href: href(`play/${sum.id}`) }, finished ? t('saves.view') : t('saves.continue')),
      h('button', { class: 'btn small', type: 'button', onClick: () => renameGame(sum.id, box) }, t('saves.rename')),
      h('button', { class: 'btn small', type: 'button', onClick: () => exportGame(sum.id) }, t('saves.export')),
      h('button', { class: 'btn small', type: 'button', onClick: () => deleteGame(sum.id, sum.name, box) }, t('saves.delete'))
    )
  );
}

async function fill(box) {
  const list = await services.saves.list((save) => summarize(save, derive(save)));
  clear(box);
  if (!list.length) {
    box.appendChild(h('div', { class: 'banner' }, h('p', { text: t('saves.none') }), h('a', { class: 'btn primary small', href: href('new') }, t('home.new'))));
    return;
  }
  list.forEach((sum) => box.appendChild(card(sum, box)));
}

export function saves() {
  const waiting = notReady();
  if (waiting) return waiting;
  const box = h('div', { class: 'saves-list' }, loadingView());
  const status = h('p', { class: 'muted small', role: 'status' });
  const node = page(
    h('div', { class: 'title-row' }, h('h1', { text: t('saves.title') }), importButton(box, status)),
    h('p', { class: 'muted', text: t('saves.help') }),
    status,
    box
  );
  return { node, afterMount: () => fill(box).catch((err) => { status.textContent = String(err.message || err); }) };
}
