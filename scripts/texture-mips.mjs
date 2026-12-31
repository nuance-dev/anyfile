// Run with node --test scripts/texture-mips.mjs. Compare every displayed texel.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/texture/meta.ts';
import open from '../src/formats/texture/open.ts';

const formats = meta.map(meta => ({ family: 'texture', meta }));
const read = name => new Uint8Array(readFileSync(new URL('../samples/texture/' + name, import.meta.url)));
const load = async (name, bytes = read(name)) => {
  const ext = name.split('.').at(-1);
  assert.equal(detect(formats, 'unnamed', bytes)[0]?.meta.id, ext);
  return open(ext, { name, ext, bytes });
};
const colours = { R: 'ff0000', G: '00ff00', B: '0000ff', C: '00ffff', M: 'ff00ff', Y: 'ffff00' };
function pixels({ view, facts }, rows, dimensions = rows[0].length + ' × ' + rows.length) {
  assert.equal(view.kind, 'image');
  assert.equal(facts.Dimensions, dimensions);
  assert.deepEqual([view.w, view.h], [rows[0].length, rows.length]);
  const hex = [...rows.join('')].map(c => colours[c] + 'ff').join('');
  assert.equal(Buffer.from(view.rgba).toString('hex'), hex);
}

test('DDS array skips all three smaller BC1 levels between layer bases', async () => {
  const image = await load('array-mips.dds');
  assert.equal(image.facts.Layers, 2);
  pixels(image, [...Array(4).fill('RRRRGGGG'), ...Array(4).fill('BBBBYYYY')], '8 × 4');
});
for (const name of ['pitch-mips.dds', 'right-origin.ktx', 'lower-right.ktx2']) {
  test(name + ' displays the top level in logical row order', async () => {
    pixels(await load(name), ['RGB', 'CMY']);
  });
}
test('KTX ignores T=u in an unrelated value, including when no orientation is present', async () => {
  const b = read('right-origin.ktx');
  b[68] = 88; // Rename KTXorientation, leaving its value and the note intact.
  pixels(await load('right-origin.ktx', b), ['BGR', 'YMC']);
});
test('KTX reads big-endian key lengths and the upward T axis', async () => {
  const b = read('right-origin.ktx');
  b.set(Buffer.from('S=r,T=u'), 83);
  b.set(Buffer.from('T=d'), 101);
  for (const at of [...Array.from({ length: 14 }, (_, i) => 12 + i * 4), 92, 108, 136])
    b.subarray(at, at + 4).reverse();
  pixels(await load('right-origin.ktx', b), ['YMC', 'BGR']);
});
test('a short KTX base level cannot borrow bytes from a smaller mip', async () => {
  const b = read('right-origin.ktx');
  b[108] = 12;
  await assert.rejects(load('right-origin.ktx', b), /level|short/);
});
test('KTX rejects a key length extending into image data', async () => {
  const b = read('right-origin.ktx');
  b[64] = 80;
  await assert.rejects(load('right-origin.ktx', b), /end|metadata/);
});
test('oversized texture dimensions are rejected before unpacking', async () => {
  for (const [name, at] of [['pitch-mips.dds', 16], ['right-origin.ktx', 36], ['lower-right.ktx2', 20]]) {
    const b = read(name);
    new DataView(b.buffer).setUint32(at, 32769, true);
    await assert.rejects(load(name, b), /impossible size/);
  }
});
test('KTX cube array with one element stores all six faces in imageSize', async () => {
  const header = read('right-origin.ktx').slice(0, 64);
  const v = new DataView(header.buffer);
  for (const [at, value] of [[36, 1], [40, 1], [48, 1], [52, 6], [56, 1], [60, 0]]) v.setUint32(at, value, true);
  const faces = [...'RGBCMY'].flatMap(c => [...Buffer.from(colours[c] + '00', 'hex')]);
  const bytes = Uint8Array.of(...header, 24, 0, 0, 0, ...faces);
  const image = await load('right-origin.ktx', bytes);
  assert.equal(image.facts.Faces, 6);
  assert.equal(image.facts.Dimensions, '1 × 1');
  assert.deepEqual([image.view.w, image.view.h], [4, 3]);
  const rgba = Buffer.from(image.view.rgba);
  for (const [index, c] of [[1, 'B'], [4, 'G'], [5, 'M'], [6, 'R'], [7, 'Y'], [9, 'C']])
    assert.equal(rgba.toString('hex', index * 4, index * 4 + 4), colours[c] + 'ff');
});
test('KTX2 rejects overlapping levels and inconsistent lengths', async () => {
  for (const [at, value] of [[80, 104], [88, 12], [96, 12], [112, 8]]) {
    const b = read('lower-right.ktx2');
    new DataView(b.buffer).setBigUint64(at, BigInt(value), true);
    await assert.rejects(load('lower-right.ktx2', b), /level/);
  }
});
test('KTX2 1D texture has one logical row, mirrored when S increases to the left', async () => {
  const b = read('lower-right.ktx2').slice(0, -12);
  const v = new DataView(b.buffer);
  v.setUint32(24, 0, true);
  v.setBigUint64(88, 12n, true);
  v.setBigUint64(96, 12n, true);
  const kv = v.getUint32(56, true);
  v.setUint32(kv, 17, true);
  b[kv + 20] = 0;
  pixels(await load('lower-right.ktx2', b), ['CMY']);
});
test('KTX level counts must fit the declared dimensions', async () => {
  for (const [name, at] of [['right-origin.ktx', 56], ['lower-right.ktx2', 40]]) {
    const b = read(name);
    new DataView(b.buffer).setUint32(at, 3, true);
    await assert.rejects(load(name, b), /level count/);
  }
});
