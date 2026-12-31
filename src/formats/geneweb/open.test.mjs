import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from './meta.ts';
import open from './open.ts';

const sample = readFileSync(new URL('../../../samples/geneweb/loom.gw', import.meta.url));
const read = bytes => open('geneweb', { bytes, name: 'tree.gw', ext: 'gw' });
const people = result => result.also[0].view.sheets[0].rows;

test('links generations by surname, given name and occurrence', () => {
  assert.ok(meta[0].sniff(sample, 'untitled'));
  const result = read(sample);
  assert.equal(result.facts.People, 9);
  assert.equal(result.facts.Families, 3);
  assert.equal(result.view.boards.length, 1);
  assert.match(result.view.boards[0].svg, /Velvet/);
  const rows = people(result);
  assert.deepEqual(rows.find(r => r[0] === 'Spindle.1 Loom'),
    ['Spindle.1 Loom', '1817', '1888', 'Spindle Loom and Weft Reed', 'Satín Warp', '1841', null]);
  assert.equal(rows.find(r => r[0] === 'Velvet Loom')[3], 'Spindle.1 Loom and Satín Warp');
  assert.equal(rows.find(r => r[0] === 'Weft Reed')[6], 'Pattern maker');
});

test('resolves forward references, preserves Latin-1 and keeps unknown partners separate', () => {
  const tree = read(Buffer.from('fam Loom Silk + ? ?\nfam Loom Thread 0 + ? ?\nbeg\n- h Silk 1789\n- f Tissé 1790\nend', 'latin1'));
  assert.equal(tree.facts.People, 5);
  assert.equal(people(tree).find(r => r[0] === 'Silk Loom')[1], '1789');
  assert.ok(people(tree).some(r => r[0] === 'Tissé Loom'));
});

test('ignores record-like notes and escapes markup in names', () => {
  const tree = read(Buffer.from('fam A <script> 0 + #nm B Thread 0\nnotes A <script>\nbeg\nfam C Fake + D Fake\nend notes'));
  assert.equal(tree.facts.Families, 1);
  assert.match(tree.facts['Not shown'], /notes/);
  assert.doesNotMatch(tree.view.boards[0].svg, /<script>/);
  assert.match(tree.view.boards[0].svg, /&lt;script&gt;/);
  assert.ok(!people(tree)[0].includes('Married'));
});

test('rejects unrelated text, truncation and excessive input before drawing', () => {
  assert.equal(meta[0].sniff(Buffer.from('encoding: utf-8\nHello'), 'untitled'), false);
  assert.equal(meta[0].sniff(Buffer.from('fam A B +other C D'), 'untitled'), false);
  for (const text of ['fam A B + C', 'fam A B + C D\nbeg\n- h E', 'notes A B\nbeg\nfam A B + C D'])
    assert.throws(() => read(Buffer.from(text)), /Invalid/);
  assert.throws(() => read(Buffer.from('fam A B + C D\nbeg\n' + '- h E\n'.repeat(8000) + 'end')), /too large/);
  assert.throws(() => read(Buffer.alloc(4 * 1024 * 1024 + 1)), /too large/);
});
