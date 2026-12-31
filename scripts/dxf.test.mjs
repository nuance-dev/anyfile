// Run with node --test scripts/dxf.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import open from '../src/formats/dxf/open.ts';

const sample = ext => new Uint8Array(readFileSync(new URL(`../samples/dxf/canopy.${ext}`, import.meta.url)));
const plan = (ext, bytes = sample(ext)) => open(ext, { name: `canopy.${ext}`, ext, bytes });
const edit = (from, to) => {
  const src = new TextDecoder().decode(sample('dxf')).replaceAll('\r\n', '\n');
  assert.ok(src.includes(from));
  return plan('dxf', new TextEncoder().encode(src.replace(from, to)));
};

test('the DXF top view matches the independently scaled integer DXB plan', async () => {
  const { also } = await plan('dxf'), { view, facts } = await plan('dxb');
  assert.equal(facts.Entities, 28); // Perimeter plus four edges per panel.
  const svg = view.boards[0].svg;
  assert.equal(svg.match(/M/g).length, 28);
  assert.equal(also.find(a => a.name === 'Drawing').view.boards[0].svg, svg);
});

test('all six tilted panels survive the rotated INSERT in the 3D view', async () => {
  const { view } = await plan('dxf');
  assert.equal(view.kind, 'mesh');
  assert.equal(view.meshes.length, 1);
  // Mesh coordinates are relative to the first corner (2, 2, 1).
  const p = view.meshes[0].positions;
  assert.equal(p.length, 6 * 2 * 3 * 3);
  let i = 0;
  for (const x of [0, 5, 10]) for (const y of [0, 6]) {
    const a = [x, y, 0], b = [x, y + 4, 0], c = [x + 3, y + 4, 1.5], d = [x + 3, y, 1.5];
    for (const expected of [...a, ...b, ...c, ...a, ...c, ...d]) {
      assert.ok(Math.abs(p[i] - expected) < 1e-5, `coordinate ${i}: ${p[i]} vs ${expected}`);
      i++;
    }
  }
});

test('insertion units label the drawing without rescaling authored coordinates', async () => {
  const { facts, view } = await plan('dxf');
  assert.equal(facts.Units, 'US survey yards');
  for (const [code, label] of [[0, undefined], [4, 'millimetres'], [9, 'mils'], [13, 'microns'], [21, 'US survey feet'], [25, undefined]]) {
    const other = await edit('$INSUNITS\n 70\n23', `$INSUNITS\n 70\n${code}`);
    assert.equal(other.facts.Units, label);
    assert.deepEqual(other.view.meshes, view.meshes);
  }
});

test('oversized INSERT arrays are rejected before expansion', async () => {
  for (const counts of ['5001\n 71\n1', '1\n 71\n5001', '2000\n 71\n2000']) {
    await assert.rejects(edit(' 70\n2\n 71\n3', ' 70\n' + counts), /too big/);
  }
});
