import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import { checked } from '../src/core/possible.ts';
import meta from '../src/formats/nuke-chan/meta.ts';
import open from '../src/formats/nuke-chan/open.ts';

const example = name => readFileSync(new URL('../samples/nuke-chan/' + name + '.chan', import.meta.url));
const read = data => checked(open('nuke-chan', {
  name: 'shot.chan', ext: 'chan', bytes: Buffer.from(data),
  sibling: () => assert.fail('No media should be requested'),
}));
const other = (result, name) => result.also.find(a => a.name === name).view;

test('headerless numeric data needs the channel extension', () => {
  const all = [{ family: 'nuke-chan', meta: meta[0] }], bytes = example('arc');
  assert.equal(detect(all, 'Take.CHAN', bytes)[0].meta.id, 'nuke-chan');
  for (const name of ['Take', 'rows.txt', 'survey.csv', 'shot.chan.bak'])
    assert.deepEqual(detect(all, name, bytes), []);
});

test('camera samples retain the source axes, angle units and one break for three missing frames', () => {
  const result = read(example('arc')), { view, facts } = result;
  assert.equal(view.kind, 'chart');
  assert.equal(view.x, 'Frame');
  assert.deepEqual(view.series.map(s => s.name), ['X', 'Y', 'Z']);
  assert.equal(facts.Samples, 38);
  assert.equal(facts['Unsampled frames'], 3);
  const rotation = other(result, 'Rotation'), lens = other(result, 'FOV');
  assert.deepEqual(rotation.series.map(s => s.y[0]), [-5, 45, 0]);
  assert.equal(lens.series[0].y[0], 62);
  assert.equal(lens.series[0].y.at(-1), 38);
  for (const { x, y } of [...view.series, ...rotation.series, ...lens.series]) {
    assert.equal(x.length, 39);
    assert.deepEqual([...x.slice(16, 19)], [1017, 1018, 1021]);
    assert.ok(Number.isNaN(y[17]));
  }
  const [points, lines] = other(result, 'Path').meshes;
  assert.deepEqual([...points.positions.slice(-3)], [6, 0, 0]);
  assert.equal(lines.indices.length, 72);
  assert.deepEqual([...lines.indices.slice(30, 34)], [15, 16, 17, 18]);
  const rows = other(result, 'Frames').sheets[0].rows;
  assert.equal(rows.length, 39);
  assert.deepEqual(rows[18], [1021, -0, 1.25, 2.5, -1, 0, 0, 50]);
  assert.deepEqual(structuredClone(result), result);
});

test('a fixed pivot opens on its rotations without inventing a lens or moving path', () => {
  const { view, also } = read(example('pivot'));
  assert.equal(view.y, 'Euler rotation (°)');
  assert.deepEqual([...view.series[1].x], [-2, -1, 0, 1, 2]);
  assert.deepEqual([...view.series[1].y], [-20, -12, 0, 12, 20]);
  assert.deepEqual(also.map(a => a.name), ['Frames']);
  assert.equal(also[0].view.sheets[0].rows[0].length, 7);
});

test('static, zoom-only and large-offset shots retain actual values', () => {
  const row = '\ufeff# synthetic\r\n1\t1e9 0 .5 0 +1 -2 30\r\n';
  const still = read(row);
  assert.equal(still.view.kind, 'table');
  assert.equal(still.facts['Vertical FOV'], '30°');
  assert.deepEqual(still.view.sheets[0].rows[1], [1, 1e9, 0, .5, 0, 1, -2, 30]);
  const zoom = read(row + '2 1e9 0 .5 0 +1 -2 25');
  assert.equal(zoom.view.y, 'Vertical field of view (°)');
  assert.deepEqual([...zoom.view.series[0].y], [30, 25]);
  const move = read(row + '2 1000000000.25 0 .5 0 +1 -2 30');
  assert.equal(other(move, 'Path').meshes[0].positions[3], .25);
});

test('large frame gaps do not expand the timeline or join isolated poses', () => {
  const result = read('-1000000000 0 0 0 0 0 0\n1000000000 1 1 1 0 0 0');
  assert.equal(result.view.kind, 'table');
  assert.equal(other(result, 'Position').series[0].x.length, 3);
  assert.equal(other(result, 'Path').meshes.length, 1);
  assert.equal(result.facts['Unsampled frames'], 1999999999);
});

test('rejects bad numeric tokens, inconsistent rows, invalid frames and impossible lens angles', () => {
  const row = '1 1 2 3 4 5 6';
  for (const data of ['', '# blank', '1 2 3 4', row + ' 35 2', row + '\n2 1 2 3 4 5 6 30',
    row + '\n' + row, row + '\n0 0 0 0 0 0 0', '1.25 0 0 0 0 0 0', '1000000001 0 0 0 0 0 0',
    ...['0', '-1', '180', 'NaN', '1e999', '0x10', '45deg', 'Infinity', '1e-999', '1'.repeat(49)].map(v => row + ' ' + v),
    Buffer.from([0xff, 0x00])]) assert.throws(() => read(data));
});

test('bounds file size, line size, line count and sample count independently', () => {
  assert.throws(() => read(Buffer.alloc(16 * 1024 * 1024 + 1)), /16 MiB/);
  assert.throws(() => read(' '.repeat(1025)), /line too long/);
  assert.throws(() => read('\n'.repeat(120000)), /Too many channel lines/);
  assert.throws(() => read(Array.from({ length: 100001 }, (_, i) => i + ' 0 0 0 0 0 0').join('\n')), /Too many channel samples/);
});
