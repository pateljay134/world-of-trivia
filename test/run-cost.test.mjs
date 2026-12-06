import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { agentCalls, runCost, fmt } from '../tools/run-cost.mjs';

const usage = (input, read, write, output) => ({ input_tokens: input, cache_read_input_tokens: read, cache_creation_input_tokens: write, output_tokens: output });
const line = (id, u, model = 'claude-opus-5-5') => JSON.stringify({ type: 'assistant', message: { id, model, usage: u } });

// One call written as three content-block lines (thinking, text, tool use), a second call, and a synthetic error line.
const WRITER = [
  JSON.stringify({ type: 'user', message: { content: 'the task prompt' } }),
  line('m1', usage(2, 40000, 3000, 500)),
  line('m1', usage(2, 40000, 3000, 500)),
  line('m1', usage(2, 40000, 3000, 500)),
  line('m2', usage(1, 43000, 600, 200)),
  line('m3', usage(0, 0, 0, 0), '<synthetic>'),
].join('\n');

test('each API call counts once, whatever the number of lines it was written as', () => {
  const calls = agentCalls(WRITER);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], { input: 2, cacheRead: 40000, cacheWrite: 3000, output: 500, startUp: 43002 });
});

test('a run is summed per role, with start-up from each agent\'s first call', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'wot-cost-'));
  await writeFile(path.join(dir, 'agent-a1.jsonl'), WRITER);
  await writeFile(path.join(dir, 'agent-a1.meta.json'), JSON.stringify({ description: 'write t1' }));
  await writeFile(path.join(dir, 'agent-a2.jsonl'), line('m9', usage(5, 20000, 100, 300)));
  await writeFile(path.join(dir, 'agent-a2.meta.json'), JSON.stringify({ description: 'blind t1 a' }));
  const cost = await runCost(dir);
  assert.equal(cost.calls, 3);
  assert.equal(cost.roles.write.agents, 1);
  assert.equal(cost.roles.write.total, 43502 + 43801);
  assert.deepEqual(cost.roles.write.startUps, [43002]);
  assert.equal(cost.roles.blind.total, 20405);
  assert.equal(cost.total, 43502 + 43801 + 20405);
  assert.equal(cost.raw, 3 * 43502 + 43801 + 20405, 'the line sum repeats the first call three times');
});

test('token counts print as k and M', () => {
  assert.equal(fmt(950), '950');
  assert.equal(fmt(43502), '43.5k');
  assert.equal(fmt(1236000), '1.2M');
  assert.equal(fmt(131000000), '131M');
});
