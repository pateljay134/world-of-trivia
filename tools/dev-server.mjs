#!/usr/bin/env node
// Local preview server. Serves the repo the way GitHub Pages does, rebuilds index.html when src/ changes,
// regenerates data files when data/ changes, reloads open pages, and saves notes typed into the page's Note box
// to tracking/inbox.md. Listens on 127.0.0.1 only.
//
//   node tools/dev-server.mjs [--port 8787]

import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFile, stat, appendFile } from 'node:fs/promises';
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
const DEV_HASH = `'sha256-${createHash('sha256').update(DEV_SNIPPET).digest('base64')}'`;

let page = null; // the built page plus the dev script
let plainPage = null; // the built page exactly as Pages serves it (used for screenshots: ?shot)
let buildError = null;
const clients = new Set();

async function rebuildPage() {
  try {
    const { html } = await buildPage();
    const withPolicy = html.replace('script-src ', () => `script-src ${DEV_HASH} `);
    const end = withPolicy.lastIndexOf('</body>');
    page = `${withPolicy.slice(0, end)}<script>${DEV_SNIPPET}</script>\n${withPolicy.slice(end)}`;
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

// Headless Chrome will not make a window narrower than about 500 px, so phone-size screenshots load the page in
// an iframe of the exact phone size: /__frame?w=390&h=844&route=new
function serveFrame(url, res) {
  const w = Math.min(4000, Math.max(200, Number(url.searchParams.get('w')) || 390));
  const h = Math.min(4000, Math.max(200, Number(url.searchParams.get('h')) || 844));
  const route = (url.searchParams.get('route') || '').replace(/[^a-zA-Z0-9/_-]/g, '');
  const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#000}iframe{border:0;display:block;margin:0 auto}</style>` +
    `<iframe width="${w}" height="${h}" src="/?shot#/${route}"></iframe>`;
  send(res, 200, html, TYPES['.html']);
}

async function serveFile(req, res, urlPath, plain = false) {
  let filePath = decodeURIComponent(urlPath);
  if (filePath.endsWith('/')) filePath += 'index.html';
  const segments = filePath.split('/').filter(Boolean);
  // Same as Pages: hidden files are not published, and node_modules is never committed.
  if (segments.some((s) => s.startsWith('.') || s === 'node_modules')) return send(res, 404, 'not found');
  const abs = path.resolve(ROOT, '.' + path.sep + segments.join(path.sep));
  if (!abs.startsWith(ROOT + path.sep)) return send(res, 404, 'not found');
  if (abs === path.join(ROOT, 'index.html')) {
    if (buildError) return send(res, 500, `Build failed:\n\n${buildError.message}`);
    return send(res, 200, plain ? plainPage : page, TYPES['.html']);
  }
  try {
    const info = await stat(abs);
    if (info.isDirectory()) return serveFile(req, res, urlPath.replace(/\/?$/, '/'), plain);
    const type = TYPES[path.extname(abs).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
    res.end(await readFile(abs));
  } catch (err) {
    send(res, 404, 'not found');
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
  if (url.pathname === '/__frame') return serveFrame(url, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed');
  return serveFile(req, res, url.pathname, url.searchParams.has('shot'));
});

setInterval(() => {
  for (const res of clients) res.write(': ping\n\n');
}, 20000).unref();

await repack();
await rebuildPage();
server.listen(PORT, HOST, () => {
  console.log(`World of Trivia preview: http://${HOST}:${PORT}/`);
});
