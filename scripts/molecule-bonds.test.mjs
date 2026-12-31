// Run with node --test scripts/molecule-bonds.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ket, molfile } from '../src/formats/molecules/chem.ts';
import open from '../src/formats/molecules/open.ts';

const sample = ext => readFileSync(new URL(`../samples/molecules/haloalkene.${ext}`, import.meta.url), 'utf8');
const drawing = () => JSON.parse(sample('ket'));
const read = (ext, text = sample(ext)) => open(ext, {
  name: 'haloalkene.' + ext, ext, bytes: new TextEncoder().encode(text)
});

test('Ketcher and V2000 preserve bond order, wedge direction and unspecified alkene geometry', () => {
  for (const g of [molfile(sample('mol').split('\n')).g, ket(sample('ket'))[0]]) {
    assert.deepEqual(g.atoms.map(a => a.el), ['Cl', 'C', 'C', 'C', 'Br', 'F', 'C', 'N']);
    assert.deepEqual(g.bonds.map(b => [b.a, b.b, b.o, b.s]), [
      [0, 1, 1, undefined], [1, 2, 2, 'either'], [2, 3, 1, undefined],
      [3, 4, 1, 'up'], [3, 5, 1, 'down'], [3, 6, 1, undefined], [6, 7, 3, undefined]
    ]);
  }
});

test('both readers draw a crossing, three parallel nitrile strokes and full atom labels', async () => {
  const mol = await read('mol'), canvas = await read('ket');
  assert.equal(canvas.facts.Formula, 'C₄H₂BrClFN');
  const svg = canvas.view.boards[0].svg;
  assert.equal(svg, mol.view.boards[0].svg);
  assert.deepEqual([...svg.matchAll(/<text [^>]+>([^<]+)<\/text>/g)].map(m => m[1]), ['Cl', 'Br', 'F', 'N']);
  const lines = [...svg.matchAll(/<path d="M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)"/g)]
    .map(m => m.slice(1).map(Number));
  // The alkene starts at the origin and points right. The nitrile is furthest right.
  const crossed = lines.filter(([x]) => x === 0);
  assert.equal(crossed.length, 2);
  assert.ok(crossed.every(([, y, , end]) => y * end < 0));
  assert.ok(crossed[0][1] * crossed[1][1] < 0);
  const right = Math.max(...lines.map(l => l[2]));
  const triple = lines.filter(l => l[2] === right);
  assert.equal(new Set(triple.map(l => l[1])).size, 3);
  assert.ok(triple.every(([, y, , end]) => y === end));
});

test('single bond uncertainty, isotopes and pseudoatom text survive a second molecule', async () => {
  const j = drawing();
  j.root.nodes.push({ $ref: 'mol1' });
  j.mol1 = { type: 'molecule', atoms: [
    { label: 'D', location: [0, -3, 0] }, { label: 'Ph', location: [1.5, -3, 0] }
  ], bonds: [{ type: 1, atoms: [1, 0], stereo: 4 }] };
  const [g] = ket(JSON.stringify(j));
  assert.deepEqual(g.bonds.at(-1), { a: 9, b: 8, o: 1, s: 'wavy' });
  assert.deepEqual(g.atoms.slice(-2).map(a => [a.el, a.label]), [['H', 'D'], ['X', 'Ph']]);
  j.mol1.atoms[1].label = 'R<&>';
  const result = await read('ket', JSON.stringify(j));
  assert.match(result.view.boards[0].svg, />R&lt;&amp;&gt;<\/text>/);
  assert.equal(result.facts.Formula, undefined);
});

test('a Ketcher bond cannot borrow an atom from another molecule', () => {
  for (const atoms of [[0, 8], [-1, 0], [0, 0], [0, 1.5], [0, '1'], [0], [0, 1, 2]]) {
    const j = drawing();
    j.root.nodes.push({ $ref: 'mol1' });
    j.mol1 = structuredClone(j.mol0);
    (atoms[0] < 0 ? j.mol1 : j.mol0).bonds[0].atoms = atoms;
    assert.throws(() => ket(JSON.stringify(j)), /bond/i);
  }
});

test('malformed orders and labels fail before drawing', () => {
  for (const type of [0, -2, 1.5, '2', null, 999]) {
    const j = drawing();
    j.mol0.bonds[0].type = type;
    assert.throws(() => ket(JSON.stringify(j)), /bond/i);
  }
  for (const label of ['', '   ', {}, 17, null, 'R'.repeat(257)]) {
    const j = drawing();
    j.mol0.atoms[0].label = label;
    assert.throws(() => ket(JSON.stringify(j)), /label/i);
  }
});

test('aromatic pyridine retains six dashed ring strokes and five implicit hydrogens', async () => {
  const j = drawing();
  const ring = [[1, 0], [0.5, 0.866], [-0.5, 0.866], [-1, 0], [-0.5, -0.866], [0.5, -0.866]];
  j.mol0.atoms = ring.map(([x, y], i) => ({ label: i ? 'C' : 'N', location: [x, y, 0] }));
  j.mol0.bonds = ring.map((_, i) => ({ type: 4, atoms: [i, (i + 1) % 6] }));
  const result = await read('ket', JSON.stringify(j));
  assert.equal(result.facts.Formula, 'C₅H₅N');
  assert.equal(result.view.boards[0].svg.match(/stroke-dasharray=/g)?.length, 6);
});

test('canvas references, numeric fields and wedge hatching stay bounded', async () => {
  const j = drawing();
  j.root.nodes = Array(626).fill({ $ref: 'mol0' });
  assert.throws(() => ket(JSON.stringify(j)), /too large/i);
  for (const fields of [{ charge: '1' }, { charge: 1e12 }, { location: [0, null] }, { isotope: [] }]) {
    const bad = drawing();
    Object.assign(bad.mol0.atoms[0], fields);
    assert.throws(() => ket(JSON.stringify(bad)), /atom/i);
  }
  const long = drawing();
  long.mol0.atoms[5].location = [300, 500, 0];
  const result = await read('ket', JSON.stringify(long));
  const count = result.view.boards[0].svg.match(/<path /g).length;
  assert.ok(count > 10 && count < 100, 'a long hashed wedge must have a bounded number of strokes');
});
