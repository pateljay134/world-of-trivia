#!/usr/bin/env node
// Generates the Claude Code workflows that write and check questions: .claude/workflows/grow-bank.js (agents that
// research) and .claude/workflows/bulk.js (one-step agents working from Wikipedia and Wikidata packs). Each is its
// template in tools/lib/ with docs/content-guide.md and the shared checks copied in, because a workflow script cannot
// import files; that keeps one source for the checks and the rules.
//
//   node tools/gen-workflows.mjs           write the workflows
//   node tools/gen-workflows.mjs --check   fail if a written workflow is out of date

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKFLOWS = [
  { name: 'grow-bank', template: 'tools/lib/grow-bank.template.js' },
  { name: 'bulk', template: 'tools/lib/bulk.template.js' },
];

function replaceOnce(text, marker, value) {
  const parts = text.split(marker);
  if (parts.length !== 2) throw new Error(`the template must contain ${marker} exactly once`);
  return parts[0] + value + parts[1];
}

// A library file as plain script: `export` dropped, and only imports of the files copied in before it allowed.
async function library(file, allowedImports) {
  let text = await readFile(path.join(ROOT, file), 'utf8');
  for (const name of allowedImports) text = text.replace(new RegExp(`^import \\{[^}]*\\} from '\\./${name.replace('.', '\\.')}';\\n`, 'm'), '');
  if (/^\s*import\s/m.test(text)) throw new Error(`${file} must not import anything but ${allowedImports.join(', ') || 'nothing'}`);
  return text.replace(/^export /gm, '').trim();
}

export async function generate(name = 'grow-bank') {
  const spec = WORKFLOWS.find((w) => w.name === name);
  if (!spec) throw new Error(`unknown workflow "${name}"`);
  const template = await readFile(path.join(ROOT, spec.template), 'utf8');
  const guide = await readFile(path.join(ROOT, 'docs/content-guide.md'), 'utf8');
  let out = replaceOnce(template, "/*@GUIDE@*/ ''", JSON.stringify(guide));
  out = replaceOnce(out, '/*@CHECKS@*/', await library('tools/lib/checks.mjs', []));
  if (out.includes('/*@BULK@*/')) out = replaceOnce(out, '/*@BULK@*/', await library('tools/lib/bulk.mjs', ['checks.mjs']));
  if (!out.startsWith('export const meta = {')) throw new Error('the workflow must start with export const meta');
  return out;
}

// Parses a generated script without running it. The workflow runtime runs the body inside an async function (so it may
// use top-level await and return), so the check wraps it the same way.
async function syntaxCheck(name, text) {
  const dir = path.join(ROOT, '.build');
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${name}.syntax-check.mjs`);
  const wrapped = 'async function workflowBody(args, agent, parallel, pipeline, phase, log, budget) {\n' +
    text.replace(/^export const meta/, 'const meta') + '\n}\n';
  await writeFile(file, wrapped);
  execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
}

async function main() {
  const check = process.argv.includes('--check');
  for (const { name } of WORKFLOWS) {
    const out = path.join(ROOT, `.claude/workflows/${name}.js`);
    const text = await generate(name);
    await syntaxCheck(name, text);
    if (check) {
      let current = '';
      try {
        current = await readFile(out, 'utf8');
      } catch (err) {
        current = '';
      }
      if (current !== text) {
        console.error(`.claude/workflows/${name}.js is out of date: run \`node tools/gen-workflows.mjs\`.`);
        process.exitCode = 1;
      } else {
        console.log(`The ${name} workflow is up to date.`);
      }
      continue;
    }
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, text);
    console.log(`Wrote .claude/workflows/${name}.js (${(text.length / 1024).toFixed(1)} KB).`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((err) => {
    console.error(err.stderr ? String(err.stderr) : err.message || err);
    process.exit(1);
  });
}
