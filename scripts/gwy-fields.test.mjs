import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/gwy-fields/meta.ts';
import open from '../src/formats/gwy-fields/open.ts';
import sonar from '../src/formats/pointclouds/meta.ts';
import industry from '../src/formats/rare-industry/meta.ts';

function file(header, values, size = 4) {
  const text = Buffer.from(header + '\n'), padding = Buffer.alloc(size - text.length % size);
  const data = Buffer.alloc(values.length * size);
  values.forEach((v, i) => size === 4 ? data.writeFloatLE(v, i * size) : data.writeDoubleLE(v, i * size));
  // Give the reader a non-aligned slice, as can happen inside archives.
  return Buffer.concat([Buffer.alloc(1), text, padding, data]).subarray(1);
}
const simple = 'Gwyddion Simple Field 1.0\nXRes=2\nYRes=2';
const xyz = 'Gwyddion XYZ Field 1.0\nNChannels=2\nNPoints=4\nXRes=2\nYRes=2';
const grid = b => open('gwy-simple', { bytes: b });
const scan = b => open('gxyzf', { bytes: b });
const pixel = (image, i) => [...image.rgba.slice(i * 4, i * 4 + 4)];
const low = [68, 1, 84, 255], high = [253, 231, 37, 255];

test('field signatures survive renaming and leave other .gsf formats alone', () => {
  const all = [...meta, ...sonar, ...industry].map(meta => ({ meta }));
  const id = (bytes, name = 'unknown') => detect(all, name, bytes)[0]?.meta.id;
  assert.equal(id(file(simple, [0, 1, 2, 3])), 'gwy-simple');
  assert.equal(id(file(xyz, [], 8)), 'gxyzf');
  assert.equal(id(Buffer.from('12345678GSF-v03.00'), 'survey.gsf'), 'gsf');
  assert.equal(id(Buffer.from('#Profibus_DP\n'), 'device.gsf'), 'profibus-gsd');
});

test('GSF preserves row order, pixel centre coordinates, units and missing readings', () => {
  const out = grid(file(simple + '\nXReal=4\nYReal=2\nXOffset=-1\nXYUnits=m\nZUnits=V\nTitle=Δ', [-3, NaN, 7, 0]));
  assert.equal(out.view.aspect, 2);
  assert.deepEqual(pixel(out.view, 0), low);
  assert.equal(pixel(out.view, 1)[3], 0);
  assert.deepEqual(pixel(out.view, 2), high);
  assert.equal(out.facts.Masked, 1);
  assert.deepEqual(out.also[0].view.sheets[0].rows, [
    ['X (m)', 'Y (m)', 'Δ (V)'], [0, .5, -3], [2, .5, null], [0, 1.5, 7], [2, 1.5, 0],
  ]);
});

test('GXYZF groups out-of-order points by position and keeps all original readings', () => {
  const values = [1, 1, 4, 0, 0, 0, -1, 6, 1, 0, 1, 3, 0, 0, 1, 4];
  const out = scan(file(xyz + '\nTitle1=Height\nZUnits1=m\nTitle2=Potential\nZUnits2=V', values, 8));
  const [a, b] = out.view.pages;
  assert.deepEqual([a.name, b.name], ['Height (m)', 'Potential (V)']);
  assert.deepEqual(pixel(a.image, 0), low);
  assert.deepEqual(pixel(b.image, 0), high);
  assert.deepEqual(pixel(a.image, 3), high);
  assert.equal(pixel(a.image, 2)[3], 0);
  assert.equal(out.facts.Z1, 'Height (m) · 0 … 4');
  assert.equal(out.facts.Z2, 'Potential (V) · 0 … 5');
  assert.deepEqual(out.also[0].view.sheets[0].rows.slice(1).flat(), values);
});

test('flat fields and every legal padding length work', () => {
  for (let i = 0; i < 8; i++) {
    const extra = '\nComment=' + 'x'.repeat(i);
    const { view } = grid(file(simple + extra, [1, 1, 1, 1]));
    assert.deepEqual(pixel(view, 0), pixel(view, 3));
    assert.equal(pixel(view, 0)[3], 255);
    assert.equal(scan(file(xyz + extra, Array(16).fill(1), 8)).view.kind, 'table');
  }
});

test('reject corrupt headers, incorrect lengths and oversized counts before allocation', () => {
  const good = file(simple, [0, 1, 2, 3]);
  const badPad = Buffer.from(good);
  badPad[badPad.length - 17] = 1;
  for (const b of [good.subarray(1), good.subarray(0, -1), Buffer.concat([good, Buffer.alloc(4)]), badPad,
    file(simple + '\nXRes=3', [1]), file(simple + '\nXReal=0x20', [1, 2, 3, 4]),
    file(simple.replace('XRes=2', 'XRes=999999999'), [1]), Buffer.alloc(65537, 65)]) assert.throws(() => grid(b));
  for (const head of [xyz.replace('NChannels=2', 'NChannels=100'), xyz.replace('NPoints=4', 'NPoints=999999999'), xyz])
    assert.throws(() => scan(file(head, [1, 2], 8)));
});
