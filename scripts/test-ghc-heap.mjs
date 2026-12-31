import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/ghc-heap/meta.ts';
import open from '../src/formats/ghc-heap/open.ts';

const fixture = readFileSync(new URL('../samples/ghc-heap/pipeline.hp', import.meta.url), 'utf8');
const header = fixture.slice(0, fixture.indexOf('BEGIN_SAMPLE'));
const read = text => open('ghc-heap', { bytes: Buffer.from(text) });

test('detects the capture without its extension and plots each census', () => {
  assert.equal(meta[0].sniff(Buffer.from(fixture), 'capture'), true);
  assert.equal(meta[0].sniff(Buffer.from(header), 'capture'), false);
  const { view, facts, also } = read(fixture.replaceAll('\n', '\r\n'));
  assert.equal(view.kind, 'chart');
  assert.equal(facts.Peak, '163840 bytes');
  assert.deepEqual([...view.series[0].x], [0, .1, .2, .31, .41, .52, .64, .74, .84, .92]);
  assert.deepEqual([...view.series[0].y], [0, 43008, 86016, 143360, 163840, 151552, 122880, 73728, 16384, 0]);
  assert.equal(view.series.find(s => s.name === 'THUNK').y[6], 0);
  assert.deepEqual(also[0].view.sheets[0].rows[5], [5, .41, 163840]);
});

test('groups small categories only in the chart and drops an incomplete final census', () => {
  const entries = Array.from({ length: 9 }, (_, i) => 'stack ' + i + '\t' + (i + 1)).join('\n');
  const { view, facts, also } = read(header + 'BEGIN_SAMPLE 1\n' + entries +
    '\nEND_SAMPLE 1\nMARK 1.5\nBEGIN_SAMPLE 2\nunfinished 80');
  assert.equal(facts.Categories, 9);
  assert.match(facts.Note, /Incomplete/);
  assert.equal(view.series.length, 8);
  assert.deepEqual([...view.series.at(-1).y], [6]);
  const [, breakdown, marks] = also[0].view.sheets;
  assert.equal(breakdown.rows.length, 10);
  assert.deepEqual(breakdown.rows[1], [1, 1, 'stack 0', 1]);
  assert.deepEqual(marks.rows[1], [1.5]);
});

test('rejects malformed, unordered and over-limit profiles', () => {
  assert.throws(() => read(header + 'BEGIN_SAMPLE 1\nEND_SAMPLE 1'), /No complete heap data/);
  for (const bad of ['A 1\nEND_SAMPLE 2', 'BEGIN_SAMPLE 2', 'A -1', 'A 1e9',
    'A 9007199254740992', 'A'.repeat(4097) + ' 1', 'A 1\nEND_SAMPLE 1\nBEGIN_SAMPLE 0']) {
    assert.throws(() => read(fixture + 'BEGIN_SAMPLE 1\n' + bad));
  }
  assert.throws(() => read(header + 'BEGIN_SAMPLE 1\nA 1\nEND_SAMPLE 1\n'.repeat(50001)), /sequence/);
  assert.throws(() => open('ghc-heap', { bytes: Buffer.alloc(16 * 1024 * 1024 + 1) }), /too large/);
});
