import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/dftb-gen/meta.ts';
import open from '../src/formats/dftb-gen/open.ts';

const read = text => open('dftb-gen', { bytes: Buffer.from(text) });
const sample = name => readFileSync(new URL('../samples/dftb-gen/' + name + '.gen', import.meta.url));

test('distinguishes GEN geometry from other .gen content without a filename', () => {
  const sniff = bytes => meta[0].sniff(bytes, '');
  for (const name of ['methane', 'magnesium', 'sodium-chloride']) assert.ok(sniff(sample(name)));
  assert.equal(sniff(Buffer.from('1\n2,3\n4,5\nEND\nEND\n')), false);
  assert.equal(sniff(Buffer.from('1 C\nSi\n1 2 0 0 0')), false);
});

test('reads a cluster and preserves Cartesian coordinates in a skew cell', () => {
  const cluster = read(sample('methane'));
  assert.equal(cluster.view.kind, 'molecule');
  assert.equal(cluster.view.atoms.length, 5);
  assert.deepEqual(cluster.view.atoms[2], { el: 'H', x: 0.63, y: -0.63, z: -0.63 });
  const mg = read(sample('magnesium'));
  assert.deepEqual(mg.also[0].view.sheets[0].rows[2], [2, 'Mg', 1.6, 0.92376, 2.6]);
  assert.deepEqual(mg.also[0].view.sheets[1].rows[2], ['b', -1.6, 2.771281, 0]);
});

test('projects fractional sites through all three vectors and draws twelve cell edges', () => {
  const geom = read('# skew\r\n1 F # cell\r\nSi O\n1 2 .5 2.5D-1 .25\n0 0 0\n4 0 0\n2 6 0\n1 2 8');
  assert.equal(geom.view.kind, 'mesh');
  assert.deepEqual(geom.also[0].view.sheets[0].rows[1], [1, 'O', .5, .25, .25, 2.75, 2, 2]);
  const [atoms, cell] = geom.view.meshes;
  assert.equal(cell.mode, 'lines');
  assert.equal(cell.positions.length, 12 * 2 * 3);
  for (const [k, expected] of [2.75, 2, 2].entries()) {
    const axis = atoms.positions.filter((_, i) => i % 3 === k);
    assert.ok(Math.abs((Math.min(...axis) + Math.max(...axis)) / 2 - expected) < 1e-5);
  }
});

test('rejects unsupported, truncated, malformed and excessive input', () => {
  for (const text of ['1 H', '4097 C', '1 C\nXx\n1 1 0 0 0', '2 C\nO\n1 1 0 0 0',
    '1 C\nO\n1 2 0 0 0', '1 C\nO\n1 1 1e999 0 0', '1 S\nC\n1 1 0 0 0\n0 0 0\n1 0 0\n2 0 0\n0 0 1',
    ' '.repeat(4097), Buffer.alloc(2 * 1024 * 1024 + 1)]) assert.throws(() => read(text), /GEN|cell/);
});
