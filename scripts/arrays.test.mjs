// node --test scripts/arrays.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import open from '../src/formats/arrays/open.ts';
import { npy, npz, toNpy } from '../src/formats/arrays/npy.ts';

const sample = name => new Uint8Array(readFileSync(new URL('../samples/arrays/' + name, import.meta.url)));
async function sheets(bytes) {
  const { view } = await open('npy', { name: 'test.npy', bytes });
  assert.equal(view.kind, 'table');
  return view.sheets.map(s => s.rows);
}

test('Fortran-order uint64 slices retain axis order and exact integers', async () => {
  const bytes = sample('ids-fortran.npy');
  assert.deepEqual(await sheets(bytes), [
    [[1, '9007199254740993', '18446744073709551615'], [4, 5, 6]],
    [[7, 8, 9], [10, 11, 12]]
  ]);
  assert.deepEqual([...npy(bytes, '').load(1, 2).a], [9007199254740993n, 8n, 5n, 11n]);
});

test('padded x87 floats in both byte orders, including a subnormal double', async () => {
  const bytes = sample('readings-x87.npy'), expected = [[1 + Number.EPSILON, -3.125, 0], [1e-310, 123456789, 2 ** -100]];
  assert.deepEqual(await sheets(bytes), [expected]);
  // Reverse whole elements, including padding, as NumPy byteswap does.
  bytes[bytes.indexOf('>'.charCodeAt(0))] = '<'.charCodeAt(0);
  for (let i = bytes.length - 6 * 16; i < bytes.length; i += 16) bytes.subarray(i, i + 16).reverse();
  assert.deepEqual(await sheets(bytes), [expected]);
});

test('x87 rounds directly to binary64 subnormals, with ties to even', () => {
  const bytes = header('2,', "'>f16'"), v = new DataView(bytes.buffer);
  for (const i of [0, 1]) {
    v.setUint16(128 + i * 16 + 6, 16383 - 1023);
    v.setBigUint64(128 + i * 16 + 8, (1n << 63n) + 2048n + BigInt(i));
  }
  assert.deepEqual([...npy(bytes, '').load(0, 2).a], [2 ** -1023, 2 ** -1023 + Number.MIN_VALUE]);
});

test('ordinary doubles and int32 cells keep more than seven significant digits', async () => {
  for (const a of [Float64Array.of(1 + Number.EPSILON, 0, -Math.PI, 4), Int32Array.of(2147483647, 0, -2147483648, 4)]) {
    const bytes = toNpy({ k: 'num', a }, [2, 2], false, { label: 'Readings' });
    assert.equal(npy(bytes, '').label, 'Readings');
    assert.deepEqual(await sheets(bytes), [[[a[0], 0], [a[2], 4]]]);
  }
});

// Original small NPY v1 headers with a fixed amount of available data.
function header(shape, descr = "'<f8'") {
  const b = new Uint8Array(128 + 32);
  b.set([0x93, 78, 85, 77, 80, 89, 1, 0, 118, 0]);
  const literal = `{'descr': ${descr}, 'fortran_order': False, 'shape': (${shape}), }`;
  assert.ok(literal.length <= 117);
  b.set(new TextEncoder().encode(literal.padEnd(117) + '\n'), 10);
  return b;
}
test('dimensions are checked individually and in aggregate, including nested fields', () => {
  for (const shape of ['-2, -2', '0.5, 8', '0, 9007199254740992', '0, 4294967296, 4294967296', '4294967296, 4294967296', '1125899906842624,', "'2', 2"]) {
    assert.throws(() => npy(header(shape), ''), /shape|missing/, shape);
  }
  assert.throws(() => npy(header('1,', "[('x', '<i2', (-2, -2))]"), ''), /shape/);
  assert.throws(() => npy(header('1,', "[('x', '<i2', (9007199254740991,))]"), ''), /size|shape/);
  assert.throws(() => npy(header('1000000000,', "'|S0'"), ''), /size|width/);
});
test('incomplete payloads are rejected while scalar and empty shapes remain valid', () => {
  assert.throws(() => npy(sample('ids-fortran.npy').subarray(0, -1), ''), /missing/);
  assert.equal(npy(header('').subarray(0, 136), '').size, 8);
  assert.equal(npy(header('2, 0, 3').subarray(0, 128), '').size, 0);
});

test('structured fields use their own byte orders and shapes', () => {
  const bytes = header('2,', "[('id', '>u4'), ('pair', '<i2', (2,))]").subarray(0, 144);
  bytes.set([1, 2, 3, 4, 255, 255, 4, 0, 0, 0, 0, 1, 1, 0, 0, 128], 128);
  const arr = npy(bytes, ''), data = arr.load(0, 2);
  assert.deepEqual(data.cols.map(c => [...c.data.a]), [[0x01020304, 1], [-1, 4, 1, -32768]]);
  assert.throws(() => arr.load(-1, 2), /slice/);
});

test('a damaged NPZ member does not hide valid siblings', async () => {
  const { zipSync } = await import('fflate');
  const bytes = sample('ids-fortran.npy');
  const tree = await npz(zipSync({ 'ids.npy': bytes, 'short.npy': bytes.subarray(0, -1), 'objects.npy': header('1,', "'|O'") }));
  assert.deepEqual(tree.arrays.map(a => a.path), ['ids']);
  assert.equal(tree.facts['Not shown'], '2 unreadable arrays');
});
