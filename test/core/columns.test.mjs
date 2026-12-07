import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickedColumns, sectionColumn } from '../../src/core/columns.js';

// Made-up sections and topics.
const SECTIONS = [
  { id: 'cinema', name: 'Cinema', art: 'reel', color: '#7f1d1d', ink: '#ffffff', topics: ['f1', 'f2', 'f3', 'f4'] },
  { id: 'sport', name: 'Sport', art: 'trophy', color: '#064e3b', ink: '#ffffff', topics: ['s1', 's2', 's3'] },
];
const TOPICS = new Set(['f1', 'f2', 'f3', 'f4', 's1', 's2', 's3', 'cinema-2']);
const isTopic = (id) => TOPICS.has(id);
const whole = (s) => ({ section: s.id, topics: s.topics.slice() });

test('a whole section is one pooled column with the section id, and one topic is its own column', () => {
  const { rounds, columns } = pickedColumns([[whole(SECTIONS[0]), whole(SECTIONS[1]), { section: null, topics: ['f2'] }]], SECTIONS, isTopic);
  assert.deepEqual(rounds, [['cinema', 'sport', 'f2']]);
  assert.deepEqual(columns.cinema, sectionColumn(SECTIONS[0]));
  assert.equal(columns.f2, undefined);
  assert.deepEqual(pickedColumns([[{ section: 'sport', topics: ['s2'] }]], SECTIONS, isTopic).rounds, [['s2']], 'a section cut to one topic is that topic');
});

test('a different choice of the same section in another round gets its own id, and the same choice reuses it', () => {
  const some = { section: 'cinema', topics: ['f1', 'f3'] };
  const { rounds, columns } = pickedColumns([[whole(SECTIONS[0])], [some], [{ section: 'cinema', topics: ['f3', 'f1'] }]], SECTIONS, isTopic);
  assert.deepEqual(rounds, [['cinema'], ['cinema-3'], ['cinema-3']], 'cinema-2 is a topic id here, so it is skipped');
  assert.deepEqual(columns['cinema-3'].topics, ['f1', 'f3']);
  assert.equal(columns['cinema-3'].section, 'cinema');
});
