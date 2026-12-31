// node --test scripts/check-collada.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import open from '../src/formats/scenes-dcc/open.ts';

const source = readFileSync(new URL('../samples/scenes-dcc/camera-rig.dae', import.meta.url), 'utf8');
const read = (xml = source) => open('dae', {
  name: 'camera-rig.dae', ext: 'dae', bytes: new TextEncoder().encode(xml),
  sibling: async () => assert.fail('the scene is self-contained'),
});
const close = (actual, expected) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-6, `got ${actual}, expected ${expected}`));
};
function vertices({ positions, matrix: m, indices }) {
  return Array.from(indices).flatMap(i => [0, 1, 2].map(j =>
    m[j] * positions[3*i] + m[j+4] * positions[3*i+1] + m[j+8] * positions[3*i+2] + m[j+12]));
}

test('the two flag instances retain their own bindings and world vertices', async () => {
  const { view } = await read();
  assert.equal(view.kind, 'mesh');
  assert.equal(view.meshes.length, 2);
  const left = view.meshes.find(m => m.name === 'Left'), right = view.meshes.find(m => m.name === 'Right');
  assert.deepEqual(left.color, [1, 0, 0]);
  assert.deepEqual(right.color, [0, 0, 1]);
  close(vertices(left), [7, 0, 6, 7, 0, 4, 6, 0, 6]);
  close(vertices(right), [7, 0, 4, 7, 0, 3, 6, 0, 4]);
});

test('only the selected camera appears, with its world pose and authored lens', async () => {
  const { also } = await read(), cameras = also?.find(v => v.name === 'Cameras')?.view;
  assert.equal(cameras?.kind, 'table');
  const rows = cameras.sheets[0].rows;
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[1].slice(0, 2), ['Eyepiece', 'Perspective']);
  close(rows[1].slice(2, 11), [7, 2, 5, 0, -1, 0, -1, 0, 0]);
  assert.deepEqual(rows[1].slice(11), [null, 45, null, null, 1.5, 0.1, 100]);
});

test('a camera-only scene never draws unreferenced library geometry', async () => {
  const { view } = await read(source.replace('#rig', '#overview'));
  assert.equal(view.kind, 'table');
  const rows = view.sheets[0].rows;
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[1].slice(0, 2), ['Overhead', 'Orthographic']);
  close(rows[1].slice(2, 11), [0, 10, 0, 0, -1, 0, 0, 0, -1]);
  assert.deepEqual(rows[1].slice(11), [null, null, 8, 6, null, 1, 50]);
});

test('instances can share a node, while a back edge is skipped', async () => {
  const xml = source.replace('<node id="marker" name="Right">', '$&<instance_node url="#marker"/>')
    .replace('<visual_scene id="rig">', '$&<node><translate>1 2 3</translate><instance_node url="#marker"/></node>');
  const { view, facts } = await read(xml);
  assert.ok(facts['Not shown']);
  const flags = view.meshes.filter(m => m.name === 'Right');
  assert.equal(flags.length, 2);
  close(vertices(flags[0]), [2, 2, 1, 3, 2, 1, 2, 3, 1]);
  close(vertices(flags[1]), [7, 0, 4, 7, 0, 3, 6, 0, 4]);
});

test('camera and flags use the same X-up conversion', async () => {
  const { view, also } = await read(source.replace('Y_UP', 'X_UP'));
  close(also[0].view.sheets[0].rows[1].slice(2, 11), [-2, 7, 5, 1, 0, 0, 0, -1, 0]);
  close(vertices(view.meshes.find(m => m.name === 'Left')), [0, 7, 6, 0, 7, 4, 0, 6, 6]);
});

test('bad poses and external cameras leave valid siblings intact', async () => {
  const bad = ['0 0 0 0 0 0 0 1 0', '0 0 0 0 0 1 0 0 2', 'NaN 1 2', '1e999 0 1 0 0 0 0 1 0'];
  const extra = bad.map(p => `<node><lookat>${p}</lookat><instance_node url="#marker"/></node>`).join('');
  const { view, facts } = await read(source.replace('<visual_scene id="rig">',
    `$&${extra}<node><instance_camera url="https://example.invalid/file.dae#lens"/></node>`));
  assert.equal(view.meshes.length, 2);
  assert.equal(facts.Cameras, 1);
  assert.ok(facts['Not shown']);
});

test('missing scene references never select another scene by accident', async () => {
  await assert.rejects(read(source.replace('#rig', '#absent')), /selected scene is missing/);
});

test('repeated camera references stop at the instance limit and report omissions', async () => {
  const xml = source.replace('#rig', '#overview').replace('<instance_camera url="#plan"/>', '<instance_camera url="#plan"/>'.repeat(20001));
  const { view, facts } = await read(xml);
  assert.equal(facts.Cameras, 20000);
  assert.equal(view.sheets[0].rows.length, 20001);
  assert.ok(facts['Not shown']);
});
