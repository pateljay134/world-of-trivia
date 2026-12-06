#!/usr/bin/env node
// Screenshots of every screen at TV, laptop, phone and landscape-phone sizes, for a quick visual check. Needs the
// preview server (npm run dev). Phone sizes load the page inside an iframe of the exact size, because headless Chrome
// will not make a window narrower than about 500 px.
//
//   node tools/shots.mjs [--theme classic|daylight|midnight] [route ...]
// Output: .build/shots/*.png and .build/shots/index.html

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ROOT } from './build.mjs';

const BASE = 'http://127.0.0.1:8787';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SIZES = [
  { name: 'tv', w: 1920, h: 1080 },
  { name: 'laptop', w: 1366, h: 768 },
  { name: 'phone', w: 390, h: 844 },
  { name: 'phone-wide', w: 844, h: 390 },
];
const DEFAULT_ROUTES = ['', 'new', 'new/india-mix', 'settings', 'how', 'saves', 'setup'];

const args = process.argv.slice(2);
const themeArg = args.indexOf('--theme');
const theme = themeArg > -1 ? args[themeArg + 1] : '';
// --pose <name> plays up to a game screen first (tools/selftest/driver.js), for example --pose pose-question.
const poses = args.filter((a, i) => i > 0 && args[i - 1] === '--pose');
const routes = args.filter((a, i) => !a.startsWith('--') && (themeArg === -1 || i !== themeArg + 1) && args[i - 1] !== '--pose');
const list = poses.length ? poses.map((p) => ({ pose: p, route: '' })) : (routes.length ? routes : DEFAULT_ROUTES).map((r) => ({ pose: '', route: r }));
const out = path.join(ROOT, '.build/shots');
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(path.join(tmpdir(), 'wot-shots-'));
const shots = [];

function shoot(file, size, url, windowSize) {
  const run = spawnSync('perl', ['-e', 'alarm 45; exec @ARGV', CHROME, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--hide-scrollbars', `--user-data-dir=${profile}`, `--window-size=${windowSize}`, '--virtual-time-budget=6000', `--screenshot=${file}`, url], { encoding: 'utf8' });
  if (run.status !== 0) console.error(`failed: ${url}`);
  if (size.w < 600) spawnSync('sips', ['--cropToHeightWidth', String(size.h), String(size.w), file], { encoding: 'utf8' });
}

try {
  for (const { pose, route } of list) {
    for (const size of SIZES) {
      const label = pose || (route || 'home').replace(/[^a-z0-9]+/gi, '-');
      const name = `${label}-${size.name}${theme ? '-' + theme : ''}.png`;
      const file = path.join(out, name);
      const query = pose ? `selftest=${encodeURIComponent(pose)}` : `shot${theme ? '&theme=' + encodeURIComponent(theme) : ''}`;
      if (size.w < 600) {
        shoot(file, size, `${BASE}/__frame?w=${size.w}&h=${size.h}&route=${encodeURIComponent(route)}${pose ? '&selftest=' + encodeURIComponent(pose) : ''}`, `600,${size.h}`);
      } else {
        shoot(file, size, `${BASE}/?${query}#/${route}`, `${size.w},${size.h}`);
      }
      shots.push({ name, route: label, size: size.name });
      console.log(name);
    }
  }
} finally {
  rmSync(profile, { recursive: true, force: true });
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
writeFileSync(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Screenshots</title>
<style>body{margin:0;padding:20px;background:#222;color:#eee;font:14px system-ui}figure{display:inline-block;margin:10px;vertical-align:top}
img{display:block;max-width:420px;max-height:420px;border:1px solid #555}figcaption{margin-top:4px}</style>
${shots.map((s) => `<figure><a href="${esc(s.name)}"><img src="${esc(s.name)}" loading="lazy"></a><figcaption>${esc(s.route)} · ${esc(s.size)}</figcaption></figure>`).join('\n')}`);
console.log(`${shots.length} screenshots in .build/shots (open .build/shots/index.html)`);
