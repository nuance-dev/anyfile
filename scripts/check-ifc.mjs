// Run with node --test scripts/check-ifc.mjs. Exercise the worker reader and real web-ifc geometry.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import open from '../src/formats/buildings/open.ts';

async function model(name) {
  const bytes = new Uint8Array(readFileSync(new URL('../samples/buildings/' + name, import.meta.url)));
  const { view, facts, also } = await open('ifc', { name, ext: 'ifc', bytes });
  assert.equal(view.kind, 'mesh');
  assert.equal(view.up, 'y');
  // Compare referenced corners in metres, independent of material grouping and the chosen origin.
  const points = [];
  for (const { positions, indices } of view.meshes) {
    assert.equal(indices.length % 3, 0);
    for (const i of indices) {
      assert.ok(3 * i + 2 < positions.length);
      const p = Array.from(positions.subarray(3 * i, 3 * i + 3));
      assert.ok(p.every(Number.isFinite));
      points.push(p);
    }
  }
  const min = [0, 1, 2].map(axis => Math.min(...points.map(p => p[axis])));
  const corners = new Set(points.map(p => p.map((x, i) => (x - min[i]).toFixed(5)).join(',')));
  return { facts, root: also?.find(a => a.name === 'Contents')?.view.root, corners };
}

function prism(footprint, bottom, top) {
  return footprint.flatMap(([x, z]) => [bottom, top].map(y => [x, y, z].map(v => v.toFixed(5)).join(',')));
}

test('millimetre model keeps both panels but omits room and survey geometry', async () => {
  const { facts, root, corners } = await model('radiator.ifc');
  assert.equal(facts.Parts, 2);
  assert.equal(facts.Rooms, 1);
  assert.equal(facts['Left out'], '1 position mark');
  const floor = root['Building: Workshop']['Storey: Ground'];
  assert.equal(floor.Room, 'Test bay');
  assert.equal(floor['Space heater'], 'Twin panel');
  // IFC +Y maps to viewer -Z. Both 40 mm panels sit 150 mm above the plinth.
  const panel = z => prism([[.45, z], [1.65, z], [1.65, z + .04], [.45, z + .04]], .25, .85);
  assert.deepEqual(corners, new Set([
    ...prism([[0, 0], [1.8, 0], [1.8, .8], [0, .8]], 0, .1),
    ...panel(.36), ...panel(.48),
  ]));
});

test('a standalone convector retains its L profile and converts feet to metres once', async () => {
  const { facts, corners } = await model('convector.ifc');
  assert.equal(facts.Parts, 1);
  const foot = .3048;
  const outline = [[0, 2], [4, 2], [4, 1.5], [.5, 1.5], [.5, 0], [0, 0]];
  assert.deepEqual(corners, new Set(prism(outline.map(([x, z]) => [x * foot, z * foot]), 0, 1.5 * foot)));
});
