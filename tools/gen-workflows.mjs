#!/usr/bin/env node
// Generates .claude/workflows/grow-bank.js, the Claude Code workflow that writes and checks questions, from
// tools/lib/grow-bank.template.js with tools/lib/checks.mjs and docs/content-guide.md copied in. A workflow script
// cannot import files, so this keeps one source for the checks and the rules.
//
//   node tools/gen-workflows.mjs           write the workflow
//   node tools/gen-workflows.mjs --check   fail if the written workflow is out of date

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '.claude/workflows/grow-bank.js');

function replaceOnce(text, marker, value) {
  const parts = text.split(marker);
  if (parts.length !== 2) throw new Error(`the template must contain ${marker} exactly once`);
  return parts[0] + value + parts[1];
}

export async function generate() {
  const template = await readFile(path.join(ROOT, 'tools/lib/grow-bank.template.js'), 'utf8');
  const checks = (await readFile(path.join(ROOT, 'tools/lib/checks.mjs'), 'utf8')).replace(/^export /gm, '');
  if (/^\s*import\s/m.test(checks)) throw new Error('tools/lib/checks.mjs must not import anything');
  const guide = await readFile(path.join(ROOT, 'docs/content-guide.md'), 'utf8');
  let out = replaceOnce(template, "/*@GUIDE@*/ ''", JSON.stringify(guide));
  out = replaceOnce(out, '/*@CHECKS@*/', checks.trim());
  if (!out.startsWith('export const meta = {')) throw new Error('the workflow must start with export const meta');
  return out;
}

// Parses the generated script without running it. The workflow runtime runs the body inside an async function (so it may
// use top-level await and return), so the check wraps it the same way.
async function syntaxCheck(text) {
  const dir = path.join(ROOT, '.build');
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, 'grow-bank.syntax-check.mjs');
  const wrapped = 'async function workflowBody(args, agent, parallel, pipeline, phase, log, budget) {\n' +
    text.replace(/^export const meta/, 'const meta') + '\n}\n';
  await writeFile(file, wrapped);
  execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
}

async function main() {
  const text = await generate();
  await syntaxCheck(text);
  if (process.argv.includes('--check')) {
    let current = '';
    try {
      current = await readFile(OUT, 'utf8');
    } catch (err) {
      current = '';
    }
    if (current !== text) {
      console.error('.claude/workflows/grow-bank.js is out of date: run `node tools/gen-workflows.mjs`.');
      process.exitCode = 1;
    } else {
      console.log('The grow-bank workflow is up to date.');
    }
    return;
  }
  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, text);
  console.log(`Wrote .claude/workflows/grow-bank.js (${(text.length / 1024).toFixed(1)} KB).`);
}

main().catch((err) => {
  console.error(err.stderr ? String(err.stderr) : err.message || err);
  process.exit(1);
});
