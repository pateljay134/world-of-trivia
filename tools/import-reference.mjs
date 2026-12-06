#!/usr/bin/env node
// One-time import of the earlier Diwali quiz's questions as rework seeds. The output goes to the scratch folder outside
// the repo and is never committed: the seeds are only starting points that the pipeline rewrites, re-sources and verifies.
//
//   node tools/import-reference.mjs <path to the reference HTML> <output JSON path>

import { readFile, writeFile } from 'node:fs/promises';
import vm from 'node:vm';

// Where each of the reference quiz's categories most likely belongs here. The rework agent makes the final call.
const TARGETS = {
  translate: ['film-titles-english'],
  lyrics: ['filmi-music'],
  emoji: ['emoji-movies'],
  dialogue: ['film-lines'],
  ott: ['indian-web-series'],
  filmi: ['bollywood-new', 'bollywood-90s-00s', 'filmi-music'],
  pop: ['cricket', 'sports-india', 'indian-brands'],
  myth: ['myths-epics', 'festivals-india'],
  tirth: ['india-gk', 'indian-history'],
  beyond: ['telugu-cinema', 'tamil-cinema', 'malayalam-cinema', 'kannada-cinema'],
  plate: ['indian-food'],
  twist: ['bollywood-new', 'bollywood-90s-00s', 'bollywood-retro'],
};

function sliceLiteral(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  if (start === -1 || end === -1) throw new Error(`could not find ${startMarker}`);
  // From the opening "[" of startMarker to the "]" of endMarker (both markers end with the bracket plus at most ";").
  return source.slice(start + startMarker.length - 1, end + endMarker.length - 1);
}

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error('Usage: node tools/import-reference.mjs <reference.html> <seeds.json>');
  process.exit(2);
}
const html = await readFile(input, 'utf8');
// The bank is a JavaScript literal of strings and arrays; evaluate only that literal, in an empty context.
const bank = vm.runInNewContext('(' + sliceLiteral(html, 'const BANK = [', '\n];') + ')', Object.create(null), { timeout: 1000 });
const seeds = [];
for (const cat of bank) {
  for (const [level, clues] of Object.entries(cat.clues)) {
    clues.forEach((clue, i) => {
      seeds.push({
        seedId: `ref-${cat.id}-${level}-${i}`,
        origCategory: cat.name,
        origKind: cat.kind,
        level: Number(level),
        prompt: clue[0],
        answer: clue[1],
        note: clue[2] || '',
        hint: clue[3] || '',
        targets: TARGETS[cat.id] || [],
      });
    });
  }
}
await writeFile(output, JSON.stringify({ source: 'earlier Diwali quiz (reference only)', count: seeds.length, seeds }, null, 2) + '\n');
const byTarget = {};
for (const s of seeds) byTarget[s.targets[0] || 'none'] = (byTarget[s.targets[0] || 'none'] || 0) + 1;
console.log(`${seeds.length} seeds written to ${output}`);
console.log(byTarget);
