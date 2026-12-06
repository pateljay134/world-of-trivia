#!/usr/bin/env node
// End-to-end checks: opens the page in headless Chrome (fresh temporary profile, no debugging port) with
// ?selftest=<scenario>; the preview server injects tools/selftest/driver.js, which plays the game through the page's
// own buttons and posts a report. Needs the preview server running (npm run dev). Run one scenario at a time.
//
//   node tools/e2e.mjs [scenario ...]      default: play-basic

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ROOT } from './build.mjs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const scenarios = process.argv.slice(2).length ? process.argv.slice(2) : ['play-basic'];
let failed = 0;

for (const name of scenarios) {
  const report = path.join(ROOT, '.build/selftest', `${name}.json`);
  if (existsSync(report)) unlinkSync(report);
  const profile = mkdtempSync(path.join(tmpdir(), 'wot-e2e-'));
  try {
    spawnSync('perl', ['-e', 'alarm 180; exec @ARGV', CHROME, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      `--user-data-dir=${profile}`, '--window-size=1366,900', '--virtual-time-budget=150000', '--dump-dom',
      `http://127.0.0.1:8787/?selftest=${encodeURIComponent(name)}#/`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
  if (!existsSync(report)) {
    failed += 1;
    console.log(`FAIL ${name}: no report (did the page load? is npm run dev running?)`);
    continue;
  }
  const result = JSON.parse(readFileSync(report, 'utf8'));
  console.log(`${result.ok ? 'PASS' : 'FAIL'} ${name}`);
  for (const s of result.log) console.log(`  ${s.ok ? 'ok  ' : 'FAIL'} ${s.step}${s.detail ? `  (${s.detail})` : ''}`);
  if (!result.ok) failed += 1;
}
process.exitCode = failed ? 1 : 0;
