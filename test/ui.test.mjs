import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from '../tools/bank.mjs';
import { samplePack, isSample } from '../src/core/samples.js';

async function sourceFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await sourceFiles(full)));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

test('every interface text key used in src/ exists in strings.js', async () => {
  const strings = await readFile(path.join(ROOT, 'src/ui/strings.js'), 'utf8');
  const defined = new Set(Array.from(strings.matchAll(/^\s*'([a-zA-Z0-9.]+)':/gm), (m) => m[1]));
  const missing = [];
  for (const file of await sourceFiles(path.join(ROOT, 'src'))) {
    const code = await readFile(file, 'utf8');
    // Only literal keys (followed by "," or ")"); keys built at runtime such as t('how.' + n) are skipped.
    for (const m of code.matchAll(/\bt\('([a-zA-Z0-9.]+)'\s*[,)]/g)) if (!defined.has(m[1])) missing.push(`${path.relative(ROOT, file)}: ${m[1]}`);
    for (const m of code.matchAll(/\bplural\('([a-zA-Z0-9.]+)'\s*[,)]/g)) {
      for (const form of ['one', 'other']) if (!defined.has(`${m[1]}.${form}`)) missing.push(`${path.relative(ROOT, file)}: ${m[1]}.${form}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('no file in the repo still holds merge conflict markers', async () => {
  const found = [];
  for (const dir of ['src', 'tools', 'test', 'data', 'docs', 'tracking', 'pipeline']) {
    const files = await allFiles(path.join(ROOT, dir));
    for (const file of files) {
      const text = await readFile(file, 'utf8');
      if (/^(<{7}|>{7}) /m.test(text) || /^={7}$/m.test(text)) found.push(path.relative(ROOT, file));
    }
  }
  assert.deepEqual(found, []);
});

async function allFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await allFiles(full)));
    else if (/\.(js|mjs|css|json|md|html|svg|yml)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('sample cards are labelled, fact-free and have unique answers', () => {
  const pack = samplePack({ code: 'tst', name: 'Test Topic' }, 4);
  assert.equal(pack.length, 20);
  assert.ok(pack.every((q) => isSample(q.id) && /^Sample card/.test(q.q) && /sample/i.test(q.note)));
  assert.equal(new Set(pack.map((q) => q.a)).size, pack.length);
  assert.deepEqual([1, 2, 3, 4, 5].map((t) => pack.filter((q) => q.tier === t).length), [4, 4, 4, 4, 4]);
  assert.ok(!isSample('tel-0042'));
});
