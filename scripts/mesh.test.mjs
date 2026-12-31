// Run with node --test scripts/mesh.test.mjs. All inline geometry is original (CC0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import open from '../src/formats/mesh-print/open.ts';
import { build } from '../src/views/mesh-build.ts';

const card = ext => readFileSync(new URL('../samples/mesh-print/fold.' + ext, import.meta.url), 'utf8');
const xml = card('x3d'), classic = card('wrl');
const A = [0, 0, 0], B = [3, 0, 0], C = [3, 2, 0], D = [0, 2, 0], E = [0, 0, 1];
const up = [0, 1, 0], front = [0, 0, 1], vectors = (...v) => Float32Array.from(v.flat());

async function read(id, source) {
  const ext = id === 'vrml' ? 'wrl' : id;
  const { view, facts } = await open(id, { name: 'fold.' + ext, ext, bytes: new TextEncoder().encode(source), sibling: async () => null });
  assert.equal(view.kind, 'mesh');
  assert.equal(view.meshes.length, 1);
  return { mesh: view.meshes[0], facts, built: build(view.meshes, view.up ?? 'y', [1, 1, 1]) };
}

test('X3D clockwise faces keep independent corner normals, material and transform', async () => {
  const { mesh, built } = await read('x3d', xml);
  assert.equal(built.triangles, 3);
  assert.deepEqual(built.lo, [1, -2, 3]);
  assert.deepEqual(built.hi, [7, 0, 7]);
  assert.deepEqual(mesh.color, [.25, .5, .75]);
  assert.equal(mesh.opacity, .75);
  assert.deepEqual(mesh.positions, vectors(A, C, D, A, B, C, A, E, B));
  const right = [.6, 0, .8];
  assert.deepEqual(mesh.normals, vectors(front, right, [0, .6, .8], front, [-.6, 0, .8], right, up, up, up));
  assert.deepEqual(built.parts[0].nor, mesh.normals);
});

test('VRML uses one colour and one normal per polygon, including both halves of a quad', async () => {
  const { mesh } = await read('vrml', classic);
  const orange = [1, .5, 0], blue = [0, .5, 1];
  assert.deepEqual(mesh.positions, vectors(A, B, C, A, C, D, A, E, B));
  assert.deepEqual(mesh.colors, vectors(orange, orange, orange, orange, orange, orange, blue, blue, blue));
  assert.deepEqual(mesh.normals, vectors(front, front, front, front, front, front, up, up, up));
});

test('omitting normalIndex selects by coordinate or face according to normalPerVertex', async () => {
  const corner = await read('x3d', xml.replace(/ normalIndex="[^"]+"/, ''));
  const a = [0, .6, .8], c = [.6, 0, .8], d = [-.6, 0, .8];
  assert.deepEqual(corner.mesh.normals, vectors(a, c, d, a, front, c, a, up, front));
  const face = await read('vrml', classic.replace('normalIndex [ 1 0 ]', '').replace('0 1 0, 0 0 1', '0 0 1, 0 1 0'));
  assert.deepEqual(face.mesh.normals, vectors(front, front, front, front, front, front, up, up, up));
});

test('X3D classic triangulates a concave YZ face without moving its corner normals', async () => {
  const { mesh, built } = await read('x3dv', `#X3D V3.3 utf8
PROFILE Interchange
Shape {
  geometry IndexedFaceSet {
    convex FALSE
    coord Coordinate { point [ 1 0 0, 1 3 0, 1 3 1, 1 1 1, 1 1 2, 1 0 2 ] }
    coordIndex [ 0 1 2 3 4 5 -1 ]
    normal Normal { vector [ 1 0 0, 0.8 0.6 0 ] }
    normalIndex [ 0 0 0 1 0 0 -1 ]
  }
}`);
  assert.equal(built.triangles, 4);
  const p = mesh.positions;
  let area = 0;
  for (let i = 0; i < p.length; i += 9) {
    const twice = (p[i + 4] - p[i + 1]) * (p[i + 8] - p[i + 2]) - (p[i + 5] - p[i + 2]) * (p[i + 7] - p[i + 1]);
    assert.ok(twice > 0);
    area += twice / 2;
  }
  assert.equal(area, 4);
  for (let i = 0; i < p.length; i += 3) {
    const corner = p[i + 1] === 1 && p[i + 2] === 1;
    assert.deepEqual(mesh.normals.slice(i, i + 3), vectors(corner ? [.8, .6, 0] : [1, 0, 0]));
  }
});

test('a bad coordinate drops its face without shifting the next face attributes', async () => {
  const { mesh, built, facts } = await read('vrml', classic.replace('0 1 2 3 -1', '0 999999999 2 3 -1'));
  assert.equal(built.triangles, 1);
  assert.deepEqual(mesh.positions, vectors(A, E, B));
  assert.deepEqual(mesh.normals, vectors(up, up, up));
  assert.deepEqual(mesh.colors, vectors([0, .5, 1], [0, .5, 1], [0, .5, 1]));
  assert.ok(facts.Note);
});

test('invalid normal data falls back to generated normals for the whole shape', async () => {
  for (const source of [xml.replace('4 4 4"', '4 4"'), xml.replace('3 -1 4', '3 0 4'), xml.replace('4 4 4"', '4 1.5 4"'),
    xml.replace('4 4 4"', '4 999999999 4"'), xml.replace('0 1 0"/>', '0 0 0"/>'), xml.replace('0 1 0"/>', '0 1e999 0"/>')]) {
    const { mesh, built, facts } = await read('x3d', source);
    assert.equal(mesh.normals, undefined);
    assert.deepEqual(built.parts[0].nor, vectors(front, front, front, front, front, front, up, up, up));
    assert.ok(facts.Note);
  }
});

test('OBJ negative indices produce a front-facing quad with generated normals', async () => {
  const { mesh, built } = await read('obj', 'v 0 0 0\nv 3 0 0\nv 3 2 0\nv 0 2 0\nf -4 -3 -2 -1\n');
  assert.deepEqual(mesh.indices, Uint32Array.of(0, 1, 2, 0, 2, 3));
  assert.deepEqual(built.parts[0].pos, vectors(A, B, C, A, C, D));
  assert.deepEqual(built.parts[0].nor, vectors(front, front, front, front, front, front));
});

test('STL maps +Z up and -Y forward to the same viewer axes as OBJ', async () => {
  const { built } = await read('stl', `solid flag
facet normal 0 -1 0
outer loop
vertex 0 0 0
vertex 3 0 0
vertex 0 0 2
endloop
endfacet
endsolid flag`);
  assert.deepEqual(built.lo, [0, 0, 0]);
  assert.deepEqual(built.hi, [3, 2, 0]);
  assert.deepEqual(built.parts[0].nor, vectors([0, -1, 0], [0, -1, 0], [0, -1, 0]));
  assert.deepEqual(built.parts[0].matrix.slice(4, 7), [0, 0, -1]);
});
