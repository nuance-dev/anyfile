import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/g2o/meta.ts';
import open from '../src/formats/g2o/open.ts';

const sample = name => readFileSync(new URL('../samples/g2o/' + name + '.g2o', import.meta.url), 'utf8');
const graph = text => open('g2o', { bytes: Buffer.from(text) });
const vertex = 'VERTEX_SE2 9 2 -3 .25';
const edge = 'EDGE_SE2 9 5 1 0 0 1 0 0 1 0 1';

test('detect both pose encodings through BOM and comments without an extension', () => {
  const all = [{ family: 'g2o', meta: meta[0] }];
  for (const name of ['loop', 'steps']) {
    const bytes = Buffer.from('\uFEFF# synthetic\r\n\n' + sample(name));
    assert.equal(detect(all, 'untitled', bytes)[0]?.meta.id, 'g2o');
  }
  for (const text of ['# ' + vertex, 'FIX 1', 'VERTEX_SE2X 1 0 0 0', 'ordinary text\n' + vertex])
    assert.equal(detect(all, 'untitled', Buffer.from(text)).length, 0);
});

test('preserve a cross-link, local measurements, fixed poses and matrix order', () => {
  const { view, facts, also } = graph(sample('loop'));
  assert.equal(view.kind, 'map');
  assert.ok(view.projected);
  assert.equal(facts.Poses, 6);
  assert.equal(facts.Constraints, 7);
  assert.equal(view.features.length, 13);
  assert.deepEqual(view.features[6].coords, [[[3, 0], [2, 3]]]);
  assert.equal(view.features[2].props['Local X (m)'], 2);
  assert.equal(view.features[7].props.Fixed, true);
  const [poses, edges] = also[0].view.sheets;
  assert.deepEqual(poses.rows[3], [30, 5, 1, 1.570796327, false]);
  assert.deepEqual(edges.rows[0].slice(-6), ['I11', 'I12', 'I13', 'I22', 'I23', 'I33']);
  assert.deepEqual(edges.rows[6].slice(-6), [50, 1, 0, 50, 0, 200]);
});

test('resolve by ID, including forward references and disconnected poses', () => {
  const { view } = graph([edge, vertex, 'VERTEX_SE2 2 0 0 0', 'VERTEX_SE2 5 1e1 3 0', 'FIX 2 5'].join('\r\n'));
  assert.deepEqual(view.features.map(f => f.type), ['line', 'point', 'point', 'point']);
  assert.deepEqual(view.features[0].coords, [[[2, -3], [10, 3]]]);
  assert.deepEqual(view.features.slice(1).map(f => f.props.Fixed), [false, true, true]);
});

test('draw explicit spatial links and rotate local X onto world Y after a quarter turn', () => {
  const { view, also } = graph(sample('steps'));
  assert.equal(view.kind, 'mesh');
  assert.equal(view.up, 'z');
  const [points, links, x, y, z] = view.meshes;
  assert.equal(points.positions.length, 18);
  assert.equal(links.positions.length, 30);
  assert.deepEqual([...links.positions.slice(-6)], [5, 0, 2, 5, 2, 2]);
  assert.equal(x.positions[27], 5);
  assert.ok(x.positions[28] > 0);
  assert.ok(y.positions[27] < 5);
  assert.ok(z.positions[29] > 2);
  const { rows } = also[0].view.sheets[1];
  assert.equal(rows[0].length, 30);
  assert.equal(rows[0][29], 'I66');
  assert.equal(rows[5][29], 20);
  assert.doesNotThrow(() => structuredClone(view));
});

test('subtract the spatial origin before rounding and never synthesize a link', () => {
  const { view } = graph('VERTEX_SE3:QUAT 1 100000000 0 0 0 0 0 1\nVERTEX_SE3:QUAT 2 100000000.25 0 0 0 0 0 1');
  assert.equal(view.meshes[0].positions[3], .25);
  assert.equal(view.meshes.length, 4);
});

test('reject malformed, ambiguous and unsupported records', () => {
  for (const bad of [
    '', '# empty', 'VERTEX_SE2', vertex + '\n' + vertex, vertex + '\n' + edge,
    vertex + '\nFIX 1', vertex + '\nFIX', vertex + '\nVERTEX_XY 2 1 3',
    'VERTEX_SE2 2147483648 0 0 0', 'VERTEX_SE2 1 1e999 0 0', 'VERTEX_SE2 1 NaN 0 0',
    'VERTEX_SE2 1 1e99 0 0', 'VERTEX_SE3:QUAT 3 1 0 1 0 0 0 0',
    sample('loop') + sample('steps'), sample('steps').trim().slice(0, -3),
    sample('steps').replace('1 2 1 0 1 0 0 0 1 ', '1 2 1 0 1 0 0 0 0 '),
    sample('loop').replace('100 0 400', '100 0 Infinity'),
  ]) assert.throws(() => graph(bad), /g2o|fixed pose/);
  assert.throws(() => open('g2o', { bytes: Uint8Array.of(255) }), TypeError);
});

test('bound memory before splitting lines, growing tables or decoding oversized files', () => {
  assert.throws(() => graph(' '.repeat(4097)), /line too long/);
  assert.throws(() => graph(vertex + '\n' + 'FIX 9\n'.repeat(100000)), /Too many g2o records/);
  assert.throws(() => open('g2o', { bytes: new Uint8Array(16 * 1024 * 1024 + 1) }), /16 MiB/);
});
