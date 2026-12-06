#!/usr/bin/env node
// Builds index.html, the page GitHub Pages serves: bundles src/ (JS and CSS) with esbuild and inlines both into
// src/index.template.html, with a Content-Security-Policy hash for the script.
//
//   node tools/build.mjs           write index.html
//   node tools/build.mjs --check   fail if index.html is out of date or over the size budget

import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import * as esbuild from 'esbuild';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'index.html');
export const BUDGET = { raw: 250 * 1024, gzip: 70 * 1024 };

const FAVICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#ffc845"/>' +
  '<path d="M23.5 24.5c0-5.2 4.1-8.5 9-8.5s9 3.1 9 8c0 6.5-8.5 7-8.5 13.5v1.5" fill="none" stroke="#07122b" ' +
  'stroke-width="6" stroke-linecap="round"/><circle cx="33" cy="48" r="3.8" fill="#07122b"/></svg>';

export async function buildPage() {
  const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
  const js = await esbuild.build({
    entryPoints: [path.join(ROOT, 'src/main.js')],
    bundle: true,
    format: 'iife',
    target: ['es2017'],
    minify: true,
    write: false,
    legalComments: 'none',
    charset: 'utf8',
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    logLevel: 'silent',
  });
  const css = await esbuild.build({
    entryPoints: [path.join(ROOT, 'src/styles/main.css')],
    bundle: true,
    minify: true,
    write: false,
    charset: 'utf8',
    target: ['chrome64', 'edge79', 'firefox68', 'safari12'],
    logLevel: 'silent',
  });
  const script = js.outputFiles[0].text.trim();
  const style = css.outputFiles[0].text.trim();
  if (/<\/script/i.test(script)) throw new Error('the bundled script contains "</script"');
  if (/<\/style/i.test(style)) throw new Error('the bundled CSS contains "</style"');
  const scriptHash = `'sha256-${createHash('sha256').update(script).digest('base64')}'`;
  const template = await readFile(path.join(ROOT, 'src/index.template.html'), 'utf8');
  // Small placeholders first; the bundles go in last so their text is never scanned for placeholders.
  const html = fill(template, [
    ['@@SCRIPT_HASH@@', scriptHash],
    ['@@FAVICON@@', 'data:image/svg+xml,' + encodeURIComponent(FAVICON)],
    ['<!--@CSS-->', style],
    ['<!--@JS-->', script],
  ]);
  return { html, scriptHash };
}

function fill(text, pairs) {
  let out = text;
  for (const [key, value] of pairs) {
    const parts = out.split(key);
    if (parts.length !== 2) throw new Error(`src/index.template.html must contain ${key} exactly once`);
    out = parts[0] + value + parts[1];
  }
  return out;
}

export function sizeOf(html) {
  const raw = Buffer.byteLength(html);
  const gzip = gzipSync(html).length;
  return { raw, gzip, ok: raw <= BUDGET.raw && gzip <= BUDGET.gzip };
}

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

async function main() {
  const check = process.argv.includes('--check');
  const { html } = await buildPage();
  const size = sizeOf(html);
  if (check) {
    let current = '';
    try {
      current = await readFile(OUT, 'utf8');
    } catch (err) {
      current = '';
    }
    if (current !== html) {
      console.error('index.html is out of date: run `npm run build` and commit the result.');
      process.exitCode = 1;
    } else {
      console.log('index.html is up to date.');
    }
  } else {
    await writeFile(OUT, html);
    console.log('Wrote index.html.');
  }
  console.log(`Size: ${kb(size.raw)} raw, ${kb(size.gzip)} gzipped (budget ${kb(BUDGET.raw)} and ${kb(BUDGET.gzip)}).`);
  if (!size.ok) {
    console.error('index.html is over the size budget.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
