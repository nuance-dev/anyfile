// Run with node scripts/check-brainvoyager-series.mjs from the project root.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import open from '../src/formats/brainvoyager-series/open.ts';
import meta from '../src/formats/brainvoyager-series/meta.ts';

const sample = name => new Uint8Array(readFileSync('samples/brainvoyager-series/' + name));
const vtc = sample('pulse.vtc'), vdw = sample('directions.vdw');
const read = (id, bytes) => open(id, { bytes });
for (const [id, bytes] of [['vtc', vtc], ['vdw', vdw]]) {
  assert.deepEqual(meta.filter(m => m.sniff(bytes, '')).map(m => m.id), [id]);
  assert.throws(() => read(id, bytes.subarray(0, -1)));
  assert.throws(() => read(id, bytes.subarray(0, 13)));
  const bad = bytes.slice();
  bad.fill(255, 14, 16); // protocol count
  assert.throws(() => read(id, bad), /protocols/);
  const oversized = bytes.slice();
  new DataView(oversized.buffer).setUint16(21, 16000, true);
  assert.throws(() => read(id, oversized), /unlikely size/);
  const fractional = bytes.slice();
  fractional[27]++;
  assert.throws(() => read(id, fractional), /extent/);
}

const pulse = read('vtc', vtc), [film, chart] = pulse.also.map(a => a.view);
assert.deepEqual([pulse.view.w, pulse.view.h, pulse.view.d, film.d], [24, 28, 18, 8]);
const series = (v, x, y) => Array.from({ length: v.d }, (_, i) => v.data[(i * v.h + y) * v.w + x]);
// This off-centre sphere is stored on the opposite side of a neurological grid.
assert.equal(pulse.view.data[(9 * 28 + 12) * 24 + 15], 168);
assert.deepEqual(series(film, 15, 12).filter((_, i) => i % 2 === 0), [168, 246, 168, 90]);
assert.deepEqual([...chart.series[0].x], [0, 1.25, 2.5, 3.75, 5, 6.25, 7.5, 8.75]);
const means = chart.series[0].y;
assert.equal(means[2], Math.max(...means));
assert.equal(means[6], Math.min(...means));

const diffusion = read('vdw', vdw), [weighted, gradients] = diffusion.also.map(a => a.view);
assert.deepEqual(series(weighted, 12, 8), [2400, 350, 1570, 1570]);
assert.deepEqual(series(weighted, 8, 17), [2400, 1570, 350, 1570]);
assert.deepEqual(series(weighted, 15, 17), [2400, 1570, 1570, 350]);
assert.deepEqual(gradients.sheets[0].rows.slice(1), [
  [1, 0, 0, 0, 0], [2, 1, 0, 0, 1000], [3, 0, 1, 0, 1000], [4, 0, 0, 1, 1000],
]);

const invalid = vtc.slice();
new DataView(invalid.buffer).setFloat32(invalid.length - 4, NaN, true);
assert.throws(() => read('vtc', invalid), /intensity/);
const transformed = vdw.slice();
transformed[transformed.length - 24 * 28 * 18 * 4 * 2 - 1] = 1;
assert.throws(() => read('vdw', transformed), /transformations/);
