// node --test scripts/test-mxnet-params.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/mxnet-params/meta.ts';
import open from '../src/formats/mxnet-params/open.ts';

const sample = name => readFileSync(new URL('../samples/mxnet-params/' + name + '.params', import.meta.url));
const named = sample('classifier-0001'), unnamed = sample('unnamed');
const read = bytes => open('mxnet-params', { bytes });

test('detects a renamed list and decodes weights in row-major order', () => {
  const found = detect([{ meta: meta[0], family: 'mxnet-params' }], 'unknown', named);
  assert.equal(found[0].meta.id, 'mxnet-params');
  const { view, facts, also } = read(named);
  assert.equal(facts.Elements, 30);
  assert.deepEqual(view.sheets[0].rows[3], ['arg:hidden_weight', '4 × 4', 'float32', 8, -0.375, 0.125, 1.25, 0]);
  assert.deepEqual(view.sheets[0].rows.at(-1), ['arg:output_bias', '2', 'float32', 0, 0.0625, -0.125]);
  const image = also[0].view.boards[0].image;
  assert.deepEqual([image.w, image.h], [4, 4]);
  assert.ok(image.rgba[0] > image.rgba[2] && image.rgba[4] < image.rgba[6]);
});

test('keeps scalar precision and signs in unnamed NumPy-shape arrays', () => {
  assert.deepEqual(read(unnamed).view.sheets[0].rows.slice(1), [
    ['#0', '2 × 2', 'float16', 0, 0.125, -0.25],
    ['#0', '2 × 2', 'float16', 2, 1.5, -1],
    ['#1', 'single value', 'int64', 0, '9007199254740993'],
    ['#2', '2', 'int8', 0, -128, 127],
  ]);
});

test('rejects truncation, unsupported storage and invalid lengths', () => {
  for (let i = 0; i < named.length; i++) assert.throws(() => read(named.subarray(0, i)));
  // Count, storage, rank, dimension, dtype, key count and first key length.
  for (const offset of [16, 28, 32, 36, 60, 288, 296]) {
    const bad = Buffer.from(named);
    bad.writeUInt32LE(0xffffffff, offset);
    assert.throws(() => read(bad));
  }
});

test('reads a bounded preview and skips to the names of a large file', () => {
  const header = Buffer.from(named.subarray(0, 64));
  header.writeBigUInt64LE(1n, 16);
  header.writeBigUInt64LE(65536n, 36);
  header.writeBigUInt64LE(4096n, 44);
  const size = header.length + 2 ** 30 + 8;
  let requested = 0;
  const far = { size, get(at, n) {
    requested += n;
    assert.ok(requested < 65536);
    const bytes = Buffer.alloc(n);
    if (at < header.length) header.copy(bytes, 0, at);
    return bytes;
  } };
  const { facts, view } = open('mxnet-params', { far, bytes: header });
  assert.equal(facts.Elements, 2 ** 28);
  assert.match(facts.Note, /first values/);
  assert.equal(view.sheets[0].rows.length, 1025);
});
