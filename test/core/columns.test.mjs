import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardColumns, roundColumns, sectionColumn, MAX_COLUMNS } from '../../src/core/columns.js';

// Made-up sections and topics.
const SECTIONS = [
  { id: 'cinema', name: 'Cinema', art: 'reel', color: '#7f1d1d', ink: '#ffffff', topics: ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'] },
  { id: 'sport', name: 'Sport', art: 'trophy', color: '#064e3b', ink: '#ffffff', topics: ['s1', 's2', 's3'] },
  { id: 'music', name: 'Music', art: 'note', color: '#831843', ink: '#ffffff', topics: ['m1', 'm2'] },
  { id: 'food', name: 'Food', art: 'bowl', color: '#7a2e5a', ink: '#ffffff', topics: ['d1'] },
];

test('three or more sections become pooled columns; a section with one picked topic shows that topic', () => {
  const { ids, columns } = boardColumns(['f1', 'f2', 's1', 's2', 's3', 'm2', 'd1'], SECTIONS);
  assert.deepEqual(ids, ['cinema', 'sport', 'm2', 'd1']);
  assert.deepEqual(columns.cinema, sectionColumn(SECTIONS[0], ['f1', 'f2']));
  assert.deepEqual(columns.sport.topics, ['s1', 's2', 's3']);
  assert.equal(columns.m2, undefined);
});

test('fewer than three sections make one column per picked topic', () => {
  assert.deepEqual(boardColumns(['f7', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6'], SECTIONS), { ids: ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'], columns: {} });
  assert.deepEqual(boardColumns(['s1', 'm1'], SECTIONS).ids, ['s1', 'm1']);
  assert.deepEqual(boardColumns(['x9', 'f1'], SECTIONS).ids, ['f1', 'x9'], 'a topic in no section stays its own column');
});

test('rounds share up to six columns and take turns through more', () => {
  assert.deepEqual(roundColumns(['a', 'b', 'c'], 0), ['a', 'b', 'c']);
  assert.deepEqual(roundColumns(['a', 'b', 'c'], 1), ['b', 'c', 'a']);
  const eight = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  assert.deepEqual(roundColumns(eight, 0), ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(roundColumns(eight, 1), ['g', 'h', 'a', 'b', 'c', 'd']);
  for (let i = 0; i < 4; i++) {
    const cols = roundColumns(eight, i);
    assert.equal(cols.length, MAX_COLUMNS);
    assert.equal(new Set(cols).size, cols.length, 'no column twice in a round');
  }
  assert.deepEqual(roundColumns([], 0), []);
});
