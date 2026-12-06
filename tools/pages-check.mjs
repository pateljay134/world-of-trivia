#!/usr/bin/env node
// Checks the live GitHub Pages site after a deploy: the page and data files must match this commit byte for byte,
// and a headless Chrome load must finish with the data rendered.
//
//   node tools/pages-check.mjs [base URL]

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ROOT } from './build.mjs';

const BASE = process.argv[2] || 'https://pateljay134.github.io/world-of-trivia/';
const UA = 'WorldOfTriviaBot/1.0 (+https://github.com/pateljay134/world-of-trivia)';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FILES = ['index.html', 'data/catalog.json', 'data/categories.json', 'data/editions.json', 'data/art.json'];

function committed(file) {
  return execFileSync('git', ['-C', ROOT, 'show', `HEAD:${file}`], { maxBuffer: 32 * 1024 * 1024 });
}

let failures = 0;
for (const file of FILES) {
  const url = new URL(file, BASE);
  url.searchParams.set('check', String(process.hrtime.bigint()));
  const res = await fetch(url, { headers: { 'user-agent': UA }, cache: 'no-store' });
  const body = Buffer.from(await res.arrayBuffer());
  const same = res.ok && body.equals(committed(file));
  if (!same) failures += 1;
  console.log(`${same ? 'ok  ' : 'FAIL'} ${file}  HTTP ${res.status}  ${res.headers.get('content-type')}  cors=${res.headers.get('access-control-allow-origin')}`);
}

const profile = mkdtempSync(path.join(tmpdir(), 'wot-check-'));
try {
  const run = spawnSync(
    'perl',
    ['-e', 'alarm 60; exec @ARGV', CHROME, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      `--user-data-dir=${profile}`, '--virtual-time-budget=15000', '--dump-dom', BASE],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }
  );
  const dom = run.stdout || '';
  const ready = /id="app"[^>]*data-ready="1"/.test(dom);
  if (!ready) failures += 1;
  console.log(`${ready ? 'ok  ' : 'FAIL'} headless Chrome rendered the page with data loaded`);
} finally {
  rmSync(profile, { recursive: true, force: true });
}

if (failures) {
  console.error(`${failures} check(s) failed.`);
  process.exitCode = 1;
} else {
  console.log('Live site matches this commit.');
}
