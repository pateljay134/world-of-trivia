#!/usr/bin/env node
// Local preview server. Serves the repo the way GitHub Pages does, rebuilds index.html when src/ changes,
// regenerates data files when data/ changes, reloads open pages, and saves notes typed into the page's Note box
// to tracking/inbox.md. Listens on 127.0.0.1 only.
//
//   node tools/dev-server.mjs [--port 8787]

import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFile, stat, appendFile, mkdir, writeFile } from 'node:fs/promises';
import { watch } from 'node:fs';
import path from 'node:path';
import { buildPage, ROOT } from './build.mjs';
import { buildPack, writePack } from './bank.mjs';

const portArg = process.argv.indexOf('--port');
const PORT = portArg > -1 ? Number(process.argv[portArg + 1]) : 8787;
const HOST = '127.0.0.1';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

// Dev-only script: live reload plus the Note box. Never part of the built page.
const DEV_SNIPPET = `(function () {
  var es = new EventSource('/__events');
  es.onmessage = function (e) { if (e.data === 'reload') location.reload(); };
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'Note';
  btn.title = 'Send feedback about this page (saved to tracking/inbox.md)';
  btn.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99;padding:8px 16px;border-radius:999px;border:1px solid #888;background:#fff;color:#111;font:600 14px system-ui,sans-serif;cursor:pointer;opacity:.9';
  var panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;left:12px;bottom:58px;z-index:99;width:min(440px,calc(100vw - 24px));padding:12px;border-radius:12px;background:#fff;color:#111;box-shadow:0 10px 40px rgba(0,0,0,.35);font:14px system-ui,sans-serif;display:none';
  var ta = document.createElement('textarea');
  ta.rows = 4;
  ta.placeholder = 'Feedback about this page';
  ta.style.cssText = 'width:100%;box-sizing:border-box;padding:8px;font:14px system-ui,sans-serif;color:#111;background:#fff';
  var send = document.createElement('button');
  send.type = 'button';
  send.textContent = 'Save note';
  send.style.cssText = 'margin-top:8px;padding:6px 14px;border-radius:999px;border:0;background:#2457c5;color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer';
  var status = document.createElement('span');
  status.style.cssText = 'margin-left:10px;color:#444';
  panel.appendChild(ta); panel.appendChild(send); panel.appendChild(status);
  btn.onclick = function () {
    var open = panel.style.display === 'none';
    panel.style.display = open ? 'block' : 'none';
    if (open) ta.focus();
  };
  send.onclick = function () {
    var text = ta.value.trim();
    if (!text) return;
    fetch('/__inbox', { method: 'POST', headers: { 'content-type': 'application/json', 'x-wot-dev': '1' }, body: JSON.stringify({ text: text, route: location.hash || '#/' }) })
      .then(function (r) { status.textContent = r.ok ? 'Saved' : 'Not saved (' + r.status + ')'; if (r.ok) ta.value = ''; })
      .catch(function () { status.textContent = 'Not saved'; });
  };
  document.body.appendChild(btn);
  document.body.appendChild(panel);
})();`;

let page = null; // the built page plus the dev script
let plainPage = null; // the built page exactly as Pages serves it (used for screenshots: ?shot)
let buildError = null;
const clients = new Set();

async function rebuildPage() {
  try {
    const { html } = await buildPage();
    page = withScript(html, DEV_SNIPPET);
    plainPage = html;
    buildError = null;
  } catch (err) {
    buildError = err;
    console.error(`[build] ${err.message}`);
  }
}

async function repack() {
  try {
    await writePack(await buildPack());
  } catch (err) {
    console.error(`[pack] ${err.message}`);
  }
}

function broadcast() {
  for (const res of clients) res.write('data: reload\n\n');
}

function debounce(fn, ms) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

const GENERATED = /^(catalog\.json|art\.json|packs[\\/])/;
watch(path.join(ROOT, 'src'), { recursive: true }, debounce(async () => {
  await rebuildPage();
  broadcast();
}, 80));
watch(path.join(ROOT, 'data'), { recursive: true }, debounce(async (event, file) => {
  if (file && GENERATED.test(file)) return;
  await repack();
  broadcast();
}, 120));

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

function allowedLocal(req) {
  const hostOk = req.headers.host === `${HOST}:${PORT}` || req.headers.host === `localhost:${PORT}`;
  const origin = req.headers.origin;
  const originOk = !origin || origin === `http://${HOST}:${PORT}` || origin === `http://localhost:${PORT}`;
  return hostOk && originOk;
}

async function saveNote(req, res) {
  if (!allowedLocal(req) || req.headers['x-wot-dev'] !== '1') return send(res, 403, 'forbidden');
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 8192) return send(res, 413, 'too large');
  }
  let note;
  try {
    note = JSON.parse(body);
  } catch (err) {
    return send(res, 400, 'bad json');
  }
  const text = String(note.text || '').trim();
  if (!text) return send(res, 400, 'empty');
  const route = String(note.route || '#/').slice(0, 120).replace(/[\r\n]/g, ' ');
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
  await appendFile(path.join(ROOT, 'tracking/inbox.md'), `\n- ${stamp} UTC, page ${route}:\n  ${text.replace(/\r?\n/g, '\n  ')}\n`);
  console.log(`[note] saved a note from ${route}`);
  send(res, 200, 'ok');
}

// Review page for a question run: everything accepted (with sources and the quote check) and everything rejected (with
// reasons), read from .runs-raw/<run>/. Local only, because rejected text can contain wrong statements.
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function readRaw(runId, file) {
  try {
    return JSON.parse(await readFile(path.join(ROOT, '.runs-raw', runId, file), 'utf8'));
  } catch (err) {
    return null;
  }
}

async function serveReview(runId, res) {
  if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(runId)) return send(res, 404, 'no such run');
  const accepted = await readRaw(runId, 'accepted.json');
  const outcome = await readRaw(runId, 'outcome.json');
  if (!accepted && !outcome) return send(res, 404, 'This run has not been ingested yet.');
  const link = (u) => (/^https:\/\//.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u.replace(/^https:\/\//, '').slice(0, 70))}</a>` : esc(u));
  const records = (accepted && accepted.records) || [];
  const card = (r) => `<article class="q ${r.verify.status === 'verified' ? 'ok' : 'held'}">
    <div class="meta">${esc(r.cat)} · tier ${esc(r.tier)} · ${esc(r.format)} · ${esc(r.origin)} · ${esc(r.verify.stage)} · quotes: <b>${esc(r.verify.checks.quotes)}</b></div>
    <p class="qq">${esc(r.q)}</p>
    <p><b>Answer:</b> ${esc(r.a)}${r.alt && r.alt.length ? ` <span class="dim">(also ${esc(r.alt.join(', '))})</span>` : ''}</p>
    <p><b>Hint:</b> ${esc(r.hint)}</p><p><b>Note:</b> ${esc(r.note)}</p>
    <p class="dim">Time: ${esc(JSON.stringify(r.time))}</p>
    <details><summary>${r.facts.length} sources</summary><ul>${r.facts.map((f) => `<li><b>${esc(f.field)}</b> ${esc(f.claim)}<br>${link(f.url)}${f.rev ? ` rev ${esc(f.rev)}` : ''}<br><q>${esc(f.quote)}</q></li>`).join('')}</ul></details>
    ${r.verify.quoteMisses ? `<p class="bad">Missing quotes: ${r.verify.quoteMisses.map((m) => `${esc(m.field)} ${esc(m.url)}: ${esc(m.why)}`).join('; ')}</p>` : ''}
  </article>`;
  const tasks = (outcome && outcome.tasks) || [];
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Run ${esc(runId)}</title><style>
body{margin:0;padding:24px max(16px,4vw);font:15px/1.5 system-ui,sans-serif;background:#f6f7fb;color:#14213d}
h1{margin:0 0 6px}h2{margin:28px 0 10px}table{border-collapse:collapse;background:#fff}td,th{border:1px solid #d5dbe8;padding:6px 10px;text-align:left}
.q{background:#fff;border:1px solid #d5dbe8;border-left:6px solid #157347;border-radius:10px;padding:12px 16px;margin:10px 0}
.q.held{border-left-color:#c92a2a}.qq{font-size:1.15rem;font-weight:700;margin:6px 0}.meta,.dim{color:#55617f;font-size:.9rem}
.bad{color:#c92a2a}.rej{background:#fff;border:1px solid #d5dbe8;border-radius:10px;padding:10px 14px;margin:8px 0}
q{color:#333}li{margin:6px 0}
</style></head><body>
<h1>Run ${esc(runId)}</h1>
<p class="dim">Local review page. Green = every quote found on its page; red = held back.</p>
<table><tr><th>Task</th><th>Topic</th><th>Accepted</th><th>Rejected</th><th>Dropped by prechecks</th><th>Skipped</th><th>Planted errors caught</th></tr>
${tasks.map((t) => `<tr><td>${esc(t.id)}</td><td>${esc(t.cat)}</td><td>${t.accepted.length}</td><td>${t.rejected.length}</td><td>${t.dropped.length}</td><td>${t.skipped.length}</td><td>${t.canaries ? `${t.canaries.caught} of ${t.canaries.planted}` : ''}</td></tr>`).join('')}
</table>
<h2>Accepted (${records.length})</h2>${records.map(card).join('')}
<h2>Rejected after checks</h2>${tasks.flatMap((t) => t.rejected.map((r) => `<div class="rej"><b>${esc(r.key)}</b> ${esc(r.q)} <b>${esc(r.a)}</b><br><span class="bad">${esc(r.reasons.join(' | '))}</span></div>`)).join('') || '<p>None.</p>'}
<h2>Dropped by prechecks</h2>${tasks.flatMap((t) => t.dropped.map((d) => `<div class="rej"><b>${esc(d.key)}</b> (${esc(d.stage)}) <span class="bad">${esc(d.reasons.join(' | '))}</span></div>`)).join('') || '<p>None.</p>'}
<h2>Skipped by the writers</h2>${tasks.flatMap((t) => t.skipped.map((s) => `<div class="rej"><b>${esc(s.ref)}</b> ${esc(s.why)}</div>`)).join('') || '<p>None.</p>'}
</body></html>`;
  send(res, 200, html, TYPES['.html']);
}

// Headless Chrome will not make a window narrower than about 500 px, so phone-size screenshots load the page in
// an iframe of the exact phone size: /__frame?w=390&h=844&route=new
function serveFrame(url, res) {
  const w = Math.min(4000, Math.max(200, Number(url.searchParams.get('w')) || 390));
  const h = Math.min(4000, Math.max(200, Number(url.searchParams.get('h')) || 844));
  const route = (url.searchParams.get('route') || '').replace(/[^a-zA-Z0-9/_-]/g, '');
  const pose = (url.searchParams.get('selftest') || '').replace(/[^a-z0-9-]/g, '');
  const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#000}iframe{border:0;display:block;margin:0 auto}</style>` +
    `<iframe width="${w}" height="${h}" src="/?${pose ? 'selftest=' + pose : 'shot'}#/${route}"></iframe>`;
  send(res, 200, html, TYPES['.html']);
}

// The built page with one extra script (and its CSP hash).
function withScript(html, code) {
  const hash = `'sha256-${createHash('sha256').update(code).digest('base64')}'`;
  const withPolicy = html.replace('script-src ', () => `script-src ${hash} `);
  const end = withPolicy.lastIndexOf('</body>');
  return `${withPolicy.slice(0, end)}<script>${code}</script>\n${withPolicy.slice(end)}`;
}

async function serveFile(req, res, urlPath, mode = {}) {
  let filePath = decodeURIComponent(urlPath);
  if (filePath.endsWith('/')) filePath += 'index.html';
  const segments = filePath.split('/').filter(Boolean);
  // Same as Pages: hidden files are not published, and node_modules is never committed.
  if (segments.some((s) => s.startsWith('.') || s === 'node_modules')) return send(res, 404, 'not found');
  const abs = path.resolve(ROOT, '.' + path.sep + segments.join(path.sep));
  if (!abs.startsWith(ROOT + path.sep)) return send(res, 404, 'not found');
  if (abs === path.join(ROOT, 'index.html')) {
    if (buildError) return send(res, 500, `Build failed:\n\n${buildError.message}`);
    if (mode.selftest) {
      const driver = await readFile(path.join(ROOT, 'tools/selftest/driver.js'), 'utf8');
      return send(res, 200, withScript(plainPage, driver), TYPES['.html']);
    }
    return send(res, 200, mode.plain ? plainPage : page, TYPES['.html']);
  }
  try {
    const info = await stat(abs);
    if (info.isDirectory()) return serveFile(req, res, urlPath.replace(/\/?$/, '/'), mode);
    const type = TYPES[path.extname(abs).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
    res.end(await readFile(abs));
  } catch (err) {
    send(res, 404, 'not found');
  }
}

async function saveSelftest(req, res) {
  if (!allowedLocal(req) || req.headers['x-wot-dev'] !== '1') return send(res, 403, 'forbidden');
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 200000) return send(res, 413, 'too large');
  }
  const report = JSON.parse(body);
  const name = String(report.name || 'unnamed').replace(/[^a-z0-9-]/gi, '');
  await mkdir(path.join(ROOT, '.build/selftest'), { recursive: true });
  await writeFile(path.join(ROOT, '.build/selftest', `${name}.json`), JSON.stringify(report, null, 2));
  console.log(`[selftest] ${name}: ${report.ok ? 'PASS' : 'FAIL'}`);
  send(res, 200, 'ok');
}

// The screenshot gallery written by tools/shots.mjs.
async function serveShots(urlPath, res) {
  const name = decodeURIComponent(urlPath.slice('/__shots/'.length)) || 'index.html';
  if (!/^[a-z0-9-]+\.(png|html)$/i.test(name)) return send(res, 404, 'not found');
  try {
    res.writeHead(200, { 'content-type': name.endsWith('.png') ? 'image/png' : TYPES['.html'], 'cache-control': 'no-store' });
    res.end(await readFile(path.join(ROOT, '.build/shots', name)));
  } catch (err) {
    send(res, 404, 'Run node tools/shots.mjs first.');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  if (url.pathname === '/__events') {
    if (!allowedLocal(req)) return send(res, 403, 'forbidden');
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write(': connected\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (url.pathname === '/__inbox' && req.method === 'POST') return saveNote(req, res);
  if (url.pathname === '/__selftest' && req.method === 'POST') return saveSelftest(req, res);
  if (url.pathname === '/__frame') return serveFrame(url, res);
  if (url.pathname.startsWith('/__shots/')) return serveShots(url.pathname, res);
  if (url.pathname.startsWith('/__review/')) {
    if (!allowedLocal(req)) return send(res, 403, 'forbidden');
    return serveReview(decodeURIComponent(url.pathname.slice('/__review/'.length)), res);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed');
  return serveFile(req, res, url.pathname, { plain: url.searchParams.has('shot'), selftest: url.searchParams.has('selftest') });
});

setInterval(() => {
  for (const res of clients) res.write(': ping\n\n');
}, 20000).unref();

await repack();
await rebuildPage();
server.listen(PORT, HOST, () => {
  console.log(`World of Trivia preview: http://${HOST}:${PORT}/`);
});
