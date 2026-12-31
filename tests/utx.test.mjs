import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import meta from '../src/formats/utx/meta.ts';
import open from '../src/formats/utx/open.ts';

const sample = name => readFileSync(new URL('../samples/utx/' + name, import.meta.url));
const read = input => open('utx', { bytes: typeof input === 'string' ? Buffer.from(input) : input });
const sniff = text => meta[0].sniff(Buffer.from(text), 'untitled');

test('identify both UTX layouts without a file name and reject unrelated inputs', () => {
  assert.ok(sniff(sample('print.utx')));
  assert.ok(sniff(sample('optics.utx')));
  for (const input of ['#term:en\tterm:fr\na\tb', '#UTX 1.20\n#note\nabc', '<tmx version="1.4"/>', [0xc1, 0x83, 0x2a, 0x9e]]) {
    assert.equal(sniff(input), false);
    assert.throws(() => read(Buffer.from(input)));
  }
});

test('1.20 keeps each translation, part of speech and usage on the same row', () => {
  const { view, facts } = read(sample('print.utx'));
  assert.equal(view.kind, 'table');
  assert.equal(view.sheets[0].header, true);
  const { rows } = view.sheets[0];
  assert.deepEqual(rows[0], ['English', 'French', 'Spanish', 'Part of speech (en)', 'Usage (en)']);
  assert.deepEqual(rows[4], ['proof', 'épreuve', 'prueba', 'noun', 'Check the layout before printing']);
  assert.equal(facts.Languages, 'en, fr, es');
  assert.equal(facts.Entries, 5);
});

test('1.11 maps source and target in header order and preserves distinct synonym records', () => {
  const { view, facts } = read(sample('optics.utx'));
  const { rows } = view.sheets[0];
  assert.equal(facts.Languages, 'en-US, ja-JP');
  assert.match(rows[0][0], /English/);
  assert.match(rows[0][1], /Japanese/);
  assert.deepEqual(rows.slice(-2), [
    ['depth of field', '被写界深度', 'noun', 'approved', '003'],
    ['DOF', '被写界深度', 'noun', 'provisional', '003'],
  ]);
});

test('nonadjacent language fields, blank translations, literal markup and damaged rows', () => {
  const { view, facts } = read('#UTX 1.20\n#term:es\tx-note\tterm:en\nluz\t<b>text</b>\tlight\n# comment\nsol\t1\t\nshort\n\t2\t\ntoo\tmany\tcells\there');
  assert.deepEqual(view.sheets[0].rows, [
    ['Spanish', 'English', 'x-note'], ['luz', 'light', '<b>text</b>'], ['sol', '', '1'],
  ]);
  assert.equal(facts['Skipped rows'], 3);
  assert.deepEqual(read('#UTX 1.20\n#term:fr\nœil').view.sheets[0].rows, [['French'], ['œil']]);
});

test('reject missing terms, invalid tags, corrupt UTF-8 and excessive input', () => {
  const header = '#UTX 1.20\n#term:en\tterm:de\n';
  for (const value of [header, header + '\t', header + 'a\t\0', '#UTX 1.20\n#term:!\nx',
    '#UTX 1.11; en/de/fr\n#src\ttgt\tsrc:pos\na\tb\tc', Buffer.concat([Buffer.from(header), Buffer.of(0xff)])]) {
    assert.throws(() => read(value));
  }
  assert.throws(() => read(Buffer.alloc(16 * 1024 * 1024 + 1)), /too large/);
  assert.throws(() => read(header + 'x'.repeat(65_537)), /record limit/);
  assert.throws(() => read('#UTX 1.20\n#term:en' + '\tx'.repeat(64)), /fields/);
  assert.throws(() => read(header + '#\n'.repeat(200_001)), /record limit/);
  assert.throws(() => read('#UTX 1.20\n#term:en' + '\tx'.repeat(63) + '\n' + ('a' + '\tb'.repeat(63) + '\n').repeat(15_626)), /cells/);
});
