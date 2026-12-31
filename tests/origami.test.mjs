import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checked } from '../src/core/possible.ts';
import meta from '../src/formats/origami/meta.ts';
import open from '../src/formats/origami/open.ts';

const sample = name => readFileSync(new URL('../samples/origami/' + name + '.fold', import.meta.url));
const read = async data => checked(await open('fold', { bytes: Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data)) }));
const triangle = { vertices_coords: [[0,0],[2,0],[0,1]], edges_vertices: [[0,1],[1,2],[2,0]] };

test('recognizes a pattern without its extension and rejects unrelated JSON', async () => {
  const sniff = meta[0].sniff;
  assert.ok(sniff(sample('waterbomb'), 'unknown'));
  assert.ok(!sniff(Buffer.from('{"vertices_coords":[],"text":"edges_vertices"}'), 'unknown'));
  await assert.rejects(read({ file_spec: 1.2, vertices_coords: [[1,2]] }), /edges or faces/);
});

test('fits a square, flips the vertical axis and distinguishes mountain and valley strokes', async () => {
  const { view, facts } = await read(sample('waterbomb'));
  assert.equal(view.kind, 'boards');
  assert.deepEqual(facts, { Vertices: 7, Edges: 12, Faces: 6 });
  const { svg } = view.boards[0];
  assert.match(svg, /M50,940 950,940 500,490Z/);
  assert.match(svg, /stroke-dasharray="10 7"[^>]*d="M50,940L500,490M950,940L500,490M950,40L500,490M50,40L500,490"/);
  assert.match(svg, /stroke-dasharray="16 5 3 5"[^>]*d="M50,490L500,490M500,490L950,490"/);
});

test('keeps panel geometry and both fold directions in the model and its inherited flat pattern', async () => {
  const { view, also } = await read(sample('pleat'));
  assert.equal(view.kind, 'mesh');
  const [paper, boundary, mountain, valley] = view.meshes;
  assert.equal(paper.positions.length, 3 * 2 * 9);
  assert.equal(boundary.positions.length, 8 * 6);
  assert.equal(mountain.name, 'Mountain');
  assert.deepEqual(mountain.positions, Float32Array.from([3,0,4,3,6,4], v => v / 9));
  assert.equal(valley.name, 'Valley');
  assert.deepEqual(valley.positions, Float32Array.from([6,0,0,6,6,0], v => v / 9));
  const flat = also[0].view.boards[0].svg;
  assert.match(flat, /M350,400L350,40/);
  assert.match(flat, /M650,400L650,40/);
});

test('triangulates a concave vertical panel without introducing visible diagonals', async () => {
  const { view } = await read({ vertices_coords: [[2,0,0],[2,4,0],[2,4,4],[2,2,1],[2,0,4]], faces_vertices: [[0,1,2,3,4]] });
  assert.equal(view.meshes[0].positions.length, 27);
  assert.equal(view.meshes[1].positions.length, 30);
});

test('uses signed angles when assignments are absent and keeps zero ambiguous', async () => {
  const { view } = await read({ ...triangle, edges_foldAngle: [-90,90,0], file_title: '<script>alert(1)</script>' });
  const svg = view.boards[0].svg;
  assert.match(svg, /Mountain.*Valley.*Unassigned/);
  assert.doesNotMatch(svg, /script|NaN|Infinity/);
});

test('reports omitted frames without following cyclic parents or losing the key frame', async () => {
  const { facts, also } = await read({ ...triangle, file_frames: [
    { frame_parent: 1, frame_inherit: true }, { frame_parent: 0, frame_inherit: true, edges_assignment: ['C','F','J'] },
    { frame_parent: 2, frame_inherit: true }, triangle,
  ] });
  assert.equal(facts['Frames omitted'], 2);
  assert.deepEqual(also.map(v => v.name), ['Frame 2', 'Frame 3']);
  assert.match(also[1].view.boards[0].svg, /Cut.*Flat.*Join/);
});

test('rejects malformed indices, unsafe numbers, untrusted labels and oversized input', async () => {
  for (const patch of [
    { edges_vertices: [[0,-1]] }, { edges_vertices: [[0,1.1]] }, { edges_vertices: [[0,1,2]] },
    { faces_vertices: [[0,1,3]] }, { vertices_coords: [[0,0],[null,1],[0,1]] },
    { edges_assignment: ['__proto__'] }, { edges_assignment: ['<image/>'] }, { edges_foldAngle: [181] },
    { edges_vertices: Array(50001).fill([0,1]) }, { faces_vertices: [Array(513).fill(0)] },
  ]) await assert.rejects(read({ ...triangle, ...patch }));
  await assert.rejects(read(Buffer.from('{"vertices_coords":[[1e999,0]]}')), /coordinate/);
  await assert.rejects(read(Buffer.alloc(4 * 1024 * 1024 + 1)), /too large/);
});

test('preserves face winding when a panel is folded back', async () => {
  const { view } = await read({ vertices_coords: [[0,0,0],[0,0,1],[0,1,0]], faces_vertices: [[0,1,2]] });
  const [,a,b,,c,d,,e,f] = view.meshes[0].positions;
  assert.ok((c-a)*(f-b) - (d-b)*(e-a) < 0);
});
