import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import metadata from '../src/formats/marcedit/meta.ts';
import open from '../src/formats/marcedit/open.ts';

const source = readFileSync(new URL('../samples/marcedit/catalogue.mrk', import.meta.url), 'utf8');
const leader = source.split('\n')[0] + '\n';
const read = text => open('marcedit', { bytes: Buffer.from(text) });

test('recognises a renamed catalogue and separates records, indicators and subfields', () => {
  const text = '\ufeff' + source.replaceAll('\n', '\r\n');
  assert.ok(metadata[0].sniff(Buffer.from(text), 'catalogue'));
  assert.equal(metadata[0].sniff(Buffer.from(leader), 'empty.mrk'), false);
  const { view, also, facts } = read(text);
  assert.equal(facts.Records, 2);
  assert.equal(view.cards[0].title, 'Fold by fold : a handbook of paper structures');
  assert.equal(view.cards[1].title, 'Café colours : printing with kitchen scraps');
  const lines = Object.fromEntries(view.cards[0].lines);
  assert.equal(lines.Language, 'eng');
  assert.equal(lines.Subjects, 'Paper folding; Structural engineering, Handbooks, manuals, etc');
  const rows = also[0].view.sheets[0].rows;
  assert.deepEqual(rows.find(r => r[2] === '264'), [1, 5, '264', '\\', '1', '$b', 'Crease Press,']);
  assert.equal(rows.find(r => r[2] === '500')[6], 'Cover price: $5.');
  assert.equal(also[1].view.text, text.slice(1));
});

test('preserves repeated local subfields and flags unknown mnemonics', () => {
  const { also, facts } = read(leader + '=245  00$aTest\n=999  \\\\$a{bsol}$a{unknown}');
  assert.deepEqual(also[0].view.sheets[0].rows.slice(-2).map(r => r.slice(5)), [['$a', '\\'], ['$a', '{unknown}']]);
  assert.ok(facts['Character codes']);
});

test('rejects incomplete records and bounds input, lines, records and subfields', () => {
  for (const bad of ['', leader, '=245  00$aTest', leader + '=245  00Test', leader + '=245  00$aTest$']) {
    assert.throws(() => read(bad), /MarcEdit/);
  }
  assert.throws(() => read(' '.repeat(8 * 1024 * 1024 + 1)), /8 MiB/);
  assert.throws(() => read(leader + '=245  00$a' + 'x'.repeat(65536)), /too long/);
  assert.throws(() => read((leader + '=245  00$aTest\n').repeat(5001)), /Too many MarcEdit records/);
  assert.throws(() => read(leader + ('=999  00' + '$ax'.repeat(1000) + '\n').repeat(100)), /subfields/);
});
