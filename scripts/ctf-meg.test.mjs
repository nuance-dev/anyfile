import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import meta from '../src/formats/ctf-meg/meta.ts';
import open from '../src/formats/ctf-meg/open.ts';

const sample = name => readFileSync(new URL('../samples/ctf-meg/' + name, import.meta.url), 'utf8');
const markers = sample('MarkerFile.mrk'), classes = sample('ClassFile.cls');
const read = (text, id = 'ctf-markers') => open(id, { bytes: Buffer.from(text) }).view.sheets;

test('recognises both headers without names and leaves unrelated classes alone', () => {
  const matches = text => meta.filter(m => m.sniff(Buffer.from(text), '')).map(m => m.id);
  assert.deepEqual(matches(markers), ['ctf-markers']);
  assert.deepEqual(matches(classes), ['ctf-classes']);
  assert.deepEqual(matches('\\ProvidesClass{example}'), []);
});

test('interleaves marker sets, preserving pre-sync and coincident samples', () => {
  const [events, sets] = read(markers.replaceAll('\n', '\r\n'));
  assert.equal(events.rows.length, 21);
  assert.deepEqual(events.rows.slice(4, 8), [
    [1, -0.25, 'Fixation', 3], [1, 0, 'Cue', 1], [1, 0, 'Flash', 4], [1, 0.415, 'Key press', 2],
  ]);
  assert.deepEqual(sets.rows[3], [3, 'Fixation', 6, 'Manual', 'orange', 'Yes', '']);
});

test('keeps overlapping memberships and empty classes', () => {
  const [trials, sets] = read(classes, 'ctf-classes');
  assert.deepEqual(trials.rows.slice(1, 3), [[0, 'Standard', 1], [0, 'Response', 3]]);
  assert.equal(trials.rows.length, 12);
  assert.deepEqual(sets.rows[4].slice(0, 3), [4, 'Repeat', 0]);
});

test('rejects invalid counts, non-finite times, extra and incomplete records', () => {
  for (const bad of [
    markers.replace('MARKERS:\n4', 'MARKERS:\n99999999'),
    markers.replace('SAMPLES:\n6', 'SAMPLES:\n100001'),
    markers.replace('+0.324', '1e999'), markers.replace('+0.324', 'NaN'),
    markers.slice(0, markers.lastIndexOf('+5')), markers + '+6 +1.2',
  ]) assert.throws(() => read(bad), /Invalid/);
});
