import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/arta/meta.ts';
import code from '../src/formats/code-b/meta.ts';
import open from '../src/formats/arta/open.ts';

const pir = readFileSync(new URL('../samples/arta/reflections.pir', import.meta.url));
const dpf = readFileSync(new URL('../samples/arta/dispersion.dpf', import.meta.url));
const read = (id, bytes) => open(id, { bytes });
const patch = (bytes, offset, value) => {
  const copy = Buffer.from(bytes);
  copy.writeInt32LE(value, offset);
  return copy;
};

test('signatures work without extensions and ignore text PIR files', () => {
  const formats = meta.map(meta => ({ family: 'arta', meta }));
  assert.equal(detect(formats, 'unnamed', pir)[0].meta.id, 'arta-pir');
  assert.equal(detect(formats, 'unnamed', dpf)[0].meta.id, 'arta-dpf');
  const text = readFileSync(new URL('../samples/code-b/factorial.pir', import.meta.url));
  const candidates = formats.concat(code.map(meta => ({ family: 'code-b', meta })));
  assert.equal(detect(candidates, 'factorial.pir', text)[0].meta.id, 'parrot-ir');
  assert.throws(() => read('arta-pir', text));
});

test('PIR preserves signed samples, timing, cursor and marker', () => {
  const { view, facts } = read('arta-pir', pir);
  assert.equal(view.kind, 'signal');
  const { data, rate } = view.channels[0];
  assert.equal(rate, 48000);
  assert.equal(data.length, 2048);
  assert.deepEqual([data[120], data[576], data[1164]], [0.75, Math.fround(-0.42), Math.fround(0.21)]);
  assert.equal(facts['Peak time'], '2.500 ms');
  assert.equal(facts.Cursor, '2.500 ms');
  assert.equal(facts.Marker, '24.250 ms');
  const old = read('arta-pir', patch(pir, 4, 0x100));
  assert.equal(old.facts.Marker, undefined);
  assert.deepEqual(old.view, view);
});

test('DPF plots rows by angle and indexed columns by octave', () => {
  const { view, also } = read('arta-dpf', dpf);
  assert.equal(view.kind, 'chart');
  assert.equal(view.series.length, 7);
  assert.equal(view.series[6].name, '90°');
  assert.equal(view.series[6].x[36], 2000);
  assert.ok(Math.abs(view.series[6].y[36] - (90 - 10 * Math.log10(2))) < 1e-5);
  const bands = also[0].view.series;
  assert.equal(bands[3].name, '2000 Hz');
  assert.deepEqual([...bands[3].x], [0, 15, 30, 45, 60, 75, 90]);
  for (const [i, band] of bands.entries()) assert.deepEqual([...band.y], view.series.map(row => row.y[12 * i]));
  const normalized = Buffer.concat([dpf.subarray(0, 24), Buffer.alloc(12), dpf.subarray(24)]);
  normalized.writeInt32LE(0x101, 4);
  normalized.writeFloatLE(90, 24);
  normalized.writeInt32LE(1, 28);
  const newer = read('arta-dpf', normalized);
  assert.equal(newer.facts.Reference, '90 dB at 0°');
  assert.deepEqual(newer.view, view);
});

test('reject corrupt signatures, versions, sizes, indices and non-finite values', () => {
  for (const [id, bytes] of [['arta-pir', pir], ['arta-dpf', dpf]]) {
    for (const n of [0, 7, 25, 79, bytes.length - 1]) assert.throws(() => read(id, bytes.subarray(0, n)));
    for (const offset of [0, 4, 8]) assert.throws(() => read(id, patch(bytes, offset, -1)));
  }
  for (const [offset, value] of [[24, 0], [28, 0x7fffffff], [80, 0x7fc00000]]) {
    assert.throws(() => read('arta-pir', patch(pir, offset, value)));
  }
  const firstOctave = 36 + 4 * (7 + 73 + 19);
  for (const [offset, value] of [[20, 0x7fffffff], [28, -1], [64, 0], [firstOctave, 73], [firstOctave + 28, 0x7f800000]]) {
    assert.throws(() => read('arta-dpf', patch(dpf, offset, value)));
  }
});
