// node scripts/image-pixels.mjs [--fixtures=existing-directory]
// Original CC0 test images made below from numeric swatches. No external media.
import { deepStrictEqual as same, strictEqual as eq } from 'node:assert';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import jpeg from 'jpeg-js';
import { detect } from '../src/core/detect.ts';

const dir = process.argv.find(a => a.startsWith('--fixtures='))?.slice(11);
const all = [];
for (const family of ['web-image', 'image-film', 'image-modern']) {
  for (const meta of (await import(`../src/formats/${family}/meta.ts`)).default) all.push({ family, meta });
}
async function read(name, bytes, id) {
  if (dir) writeFileSync(join(dir, name), bytes);
  const { family, meta } = detect(all, name, bytes)[0];
  eq(meta.id, id);
  const open = (await import(`../src/formats/${family}/open.ts`)).default;
  const result = await open(id, { name, bytes, ext: name.split('.').pop(), sibling: async () => null });
  eq(result.view.kind, 'image');
  return result;
}

// Six 8x8 grey squares, each a JPEG block. Only IFD0 contains the orientation.
const grey = [20, 60, 100, 140, 180, 220];
function photo(turn, le, corrupt) {
  const data = Buffer.alloc(24 * 16 * 4), exifBuffer = Buffer.alloc(32);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 24; x++) {
    const v = grey[(y >> 3) * 3 + (x >> 3)];
    data.set([v, v, v, 255], (y * 24 + x) * 4);
  }
  exifBuffer.write(le ? 'Exif\0\0II' : 'Exif\0\0MM');
  const t = new DataView(exifBuffer.buffer, exifBuffer.byteOffset + 6, 26);
  t.setUint16(2, 42, le); t.setUint32(4, 8, le); t.setUint16(8, 1, le);
  t.setUint16(10, 274, le); t.setUint16(12, 3, le); t.setUint32(14, 1, le); t.setUint16(18, turn, le);
  corrupt?.(t);
  return jpeg.encode({ data, width: 24, height: 16, exifBuffer }, 100).data;
}

// One uncompressed RGBA strip. The two resolutions let us exercise non-square pixels.
function tiff(width, values, { turn = 1, bits = 8, alpha = 2, yres = 72 } = {}) {
  const height = values.length / (4 * width), size = values.length * bits / 8;
  const tags = [[256, 4, width], [257, 4, height], [258, 3, 200, 4], [259, 3, 1], [262, 3, 2],
    [273, 4, 232], [274, 3, turn], [277, 3, 4], [278, 4, height], [279, 4, size], [282, 5, 208],
    [283, 5, 216], [284, 3, 1], [338, 3, alpha], [339, 3, 224, 4]];
  const b = Buffer.alloc(232 + size);
  b.write('II'); b.writeUInt16LE(42, 2); b.writeUInt32LE(8, 4); b.writeUInt16LE(tags.length, 8);
  tags.forEach(([id, type, value, count = 1], i) => {
    const p = 10 + 12 * i;
    b.writeUInt16LE(id, p); b.writeUInt16LE(type, p + 2); b.writeUInt32LE(count, p + 4); b.writeUInt32LE(value, p + 8);
  });
  for (let i = 0; i < 4; i++) { b.writeUInt16LE(bits, 200 + 2 * i); b.writeUInt16LE(bits === 32 ? 3 : 1, 224 + 2 * i); }
  [72, 1, yres, 1].forEach((v, i) => b.writeUInt32LE(v, 208 + i * 4));
  values.forEach((v, i) => bits === 32 ? b.writeFloatLE(v, 232 + 4 * i) : b.writeUIntLE(v, 232 + i * bits / 8, bits / 8));
  return b;
}

const orders = ['012345', '210543', '543210', '345012', '031425', '304152', '524130', '251403'];
for (const [index, order] of orders.entries()) {
  const turn = index + 1, [w, h] = turn > 4 ? [2, 3] : [3, 2];
  test(`JPEG EXIF ${turn} reports the browser's dimensions and keeps the complete image`, async () => {
    const bytes = photo(turn, !!(turn & 1)), original = Buffer.from(bytes);
    const { view, facts } = await read(`grey-${turn}.jpg`, bytes, 'jpeg');
    same(view.blob.data, original); eq(view.blob.type, 'image/jpeg');
    same([view.w, view.h], [8 * w, 8 * h]); eq(facts.Dimensions, `${8 * w} × ${8 * h}`);
  });
  test(`TIFF orientation ${turn} places every RGBA pixel`, async () => {
    const pixels = grey.map((g, i) => [g, g, g, i * 51]);
    const { view, facts } = await read(`grey-${turn}.tif`, tiff(3, pixels.flat(), { turn }), 'tiff');
    same([view.w, view.h], [w, h]); same([...view.rgba], [...order].flatMap(i => pixels[i]));
    eq(facts.Dimensions, `${w} × ${h}`);
  });
}

test('An EXIF segment after the frame header still precedes the first scan', async () => {
  const b = photo(6, true);
  const app = b.indexOf(Buffer.from([255, 225])), end = app + 2 + b.readUInt16BE(app + 2);
  const scan = b.indexOf(Buffer.from([255, 218]), end);
  const moved = Buffer.concat([b.subarray(0, app), b.subarray(end, scan), b.subarray(app, end), b.subarray(scan)]);
  const { view } = await read('late-exif.jpg', moved, 'jpeg');
  same([view.w, view.h], [16, 24]);
});

test('Invalid EXIF markers, directory bounds, tag types, counts and values do not turn a JPEG', async () => {
  const damage = [t => t.setUint8(0, 0), t => t.setUint16(2, 0), t => t.setUint32(4, 0xffffffff),
    t => t.setUint16(8, 65535), t => t.setUint16(12, 4), t => t.setUint32(14, 2), t => t.setUint16(18, 9)];
  for (const [i, corrupt] of damage.entries()) {
    const { view } = await read(`bad-exif-${i}.jpg`, photo(6, false, corrupt), 'jpeg');
    same([view.w, view.h], [24, 16]);
  }
});

async function rgba(name, width, values, opts) {
  return (await read(name + '.tif', tiff(width, values, opts), 'tiff')).view;
}
test('Associated RGB is unpremultiplied once, before reducing 16-bit samples to bytes', async () => {
  const p = await rgba('associated', 2, [85, 34, 17, 85, 0, 0, 0, 0], { alpha: 1 });
  same([...p.rgba], [255, 102, 51, 85, 0, 0, 0, 0]);
  const faint = await rgba('faint', 1, [200, 100, 50, 200], { alpha: 1, bits: 16 });
  same([...faint.rgba], [255, 128, 64, 1]);
});
test('Hidden colour cannot bleed into a visible edge when correcting pixel shape', async () => {
  const values = [200, 100, 20, 255, 0, 0, 255, 0];
  for (const turn of [1, 6]) {
    const p = await rgba('edge-' + turn, 2, values, { turn, yres: 144 });
    same([p.w, p.h], turn === 1 ? [4, 1] : [1, 4]);
    same([...p.rgba.slice(0, 12)], [200, 100, 20, 255, 200, 100, 20, 191, 200, 100, 20, 64]);
    eq(p.rgba[15], 0);
  }
});
test('An entirely transparent float TIFF stays transparent', async () => {
  const p = await rgba('clear', 1, [1, 0, 0, 0], { bits: 32 });
  eq(p.rgba[3], 0);
});

test('Partly transparent neighbours contribute in proportion to coverage', async () => {
  const p = await rgba('mixed', 2, [240, 0, 0, 192, 0, 120, 0, 64], { yres: 144 });
  same([...p.rgba], [240, 0, 0, 192, 216, 12, 0, 160, 120, 60, 0, 96, 0, 120, 0, 64]);
});

test('Hidden highlights cannot alter exposure, and associated floats match straight RGB', async () => {
  const visible = [.5, .25, .125, .5], hidden = [100, 100, 100, 0];
  const a = await rgba('straight', 1, visible, { bits: 32 });
  const b = await rgba('bright-hidden', 2, [...visible, ...hidden], { bits: 32 });
  const c = await rgba('float-associated', 1, [.25, .125, .0625, .5], { bits: 32, alpha: 1 });
  same([...a.rgba], [188, 137, 99, 128]); same([...b.rgba.slice(0, 4)], [...a.rgba]);
  eq(b.rgba[7], 0); same([...c.rgba], [...a.rgba]);
});
