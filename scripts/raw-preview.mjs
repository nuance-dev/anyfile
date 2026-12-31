// node --test scripts/raw-preview.mjs
// Original synthetic fixtures, MIT. The sensor bars, JPEG quadrants and RD-175 scanlines
// are generated in memory. No camera files, downloads or decoder mocks.
import assert from 'node:assert/strict';
import test from 'node:test';
import jpeg from 'jpeg-js';
import { detect } from '../src/core/detect.ts';
import { dng } from '../src/formats/raw-a/dng.ts';
import metaA from '../src/formats/raw-a/meta.ts';
import metaB from '../src/formats/raw-b/meta.ts';
import openA from '../src/formats/raw-a/open.ts';
import openB from '../src/formats/raw-b/open.ts';

const formats = [...metaA.map(meta => ({ meta, family: 'raw-a' })), ...metaB.map(meta => ({ meta, family: 'raw-b' }))];
async function render(ext, bytes) {
  const name = 'bars.' + ext, [found] = detect(formats, name, bytes.subarray(0, 65536));
  assert.equal(found.meta.id, ext);
  const opened = await (found.family === 'raw-a' ? openA : openB)(ext, { name, ext, bytes });
  const { view, facts } = opened;
  assert.equal(view.kind, 'image');
  assert.equal(view.rgba.length, view.w * view.h * 4);
  assert.equal(facts.Dimensions, `${view.w} × ${view.h}`);
  return opened;
}

const colours = { R: [255, 0, 0], G: [0, 255, 0], B: [0, 0, 255], Y: [255, 255, 0] };
function picture(width, damaged = false) {
  const height = width / 2, data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = 4 * (y * width + x);
    data.set(colours[y < height / 2 ? x < width / 2 ? 'R' : 'G' : x < width / 2 ? 'B' : 'Y'], i);
    data[i + 3] = 255;
  }
  const jpg = jpeg.encode({ width, height, data }, 90).data;
  if (damaged) jpg.fill(0, 200); // keep dimensions, damage the Huffman tables
  return { width, height, jpg };
}
const small = picture(320), large = picture(400), broken = picture(448, true);

// Insert reduced-image TIFF directories and their JPEG strips just before the
// one sensor strip. A cut at that boundary leaves all the previews intact.
function negative({ orientation = 1, previews = [small], rows = 256, black = false } = {}) {
  const w = 512, h = 256, data = new Uint16Array(w * h);
  if (!black) for (let i = 0; i < data.length; i++) data[i] = i % w < w / 2 ? 600 : 3600;
  const raw = dng({ w, h, data, cfa: 'RGGB', white: 4095, orientation });
  const start = raw.length - data.byteLength, head = Buffer.from(raw.subarray(0, start));
  const end = 10 + head.readUInt16LE(8) * 12;
  let next = end, at = start;
  const parts = [head];
  for (const { width, height, jpg } of previews) {
    parts.at(-1).writeUInt32LE(at, next);
    const bits = 2 + 12 * 12 + 4, strip = bits + 6; // 12 tags, next IFD, then three SHORTs
    const tags = [
      [254, 4, 1], [256, 4, width], [257, 4, height], [258, 3, at + bits, 3],
      [259, 3, 7], [262, 3, 6], [273, 4, at + strip], [274, 3, orientation],
      [277, 3, 3], [278, 4, height], [279, 4, jpg.length], [284, 3, 1],
    ];
    const part = Buffer.alloc(strip + jpg.length + (jpg.length & 1));
    part.writeUInt16LE(tags.length);
    next = 2;
    for (const [tag, type, value, count = 1] of tags) {
      part.writeUInt16LE(tag, next); part.writeUInt16LE(type, next + 2);
      part.writeUInt32LE(count, next + 4); part.writeUInt32LE(value, next + 8);
      next += 12;
    }
    part.set([8, 0, 8, 0, 8, 0], bits); part.set(jpg, strip);
    parts.push(part); at += part.length;
  }
  for (let p = 10; p < end; p += 12) {
    if (head.readUInt16LE(p) === 273) { head.writeUInt32LE(at, p + 8); break; }
  }
  return new Uint8Array(Buffer.concat([...parts, raw.subarray(start, start + rows * w * 2)]));
}

function pixel({ w, h, rgba }, x, y) {
  const i = 4 * (Math.floor(h * y) * w + Math.floor(w * x));
  assert.equal(rgba[i + 3], 255);
  return Array.from(rgba.subarray(i, i + 3));
}
function bars(view) {
  const left = pixel(view, .25, .25), right = pixel(view, .75, .25);
  assert.ok(left.every((v, i) => v > 0 && right[i] > v + 50), `expected dark and light bars, got ${left} and ${right}`);
}

test('intact DNG prefers sensor pixels, including a genuinely black exposure', async () => {
  const { view, facts } = await render('dng', negative());
  assert.equal(facts.Note, undefined);
  assert.deepEqual([view.w, view.h], [512, 256]); bars(view);
  const dark = await render('dng', negative({ black: true }));
  assert.equal(dark.facts.Note, undefined);
  assert.deepEqual(pixel(dark.view, .25, .25), [0, 0, 0]);
});
test('a partial strip keeps the readable sensor rows and a warning', async () => {
  const { view, facts } = await render('dng', negative({ rows: 128 }));
  assert.match(facts.Note, /missing/); bars(view);
  assert.deepEqual(pixel(view, .75, .75), [0, 0, 0]);
});
test('a missing strip uses the largest readable JPEG, skipping a damaged larger one', async () => {
  const { view, facts } = await render('dng', negative({ previews: [small, broken, large], rows: 0 }));
  assert.deepEqual([view.w, view.h], [400, 200]);
  assert.match(facts.Note, /preview/);
  assert.ok(pixel(view, .75, .25)[1] > 245);
});
test('a cut inside the last JPEG leaves the earlier preview usable', async () => {
  const bytes = negative({ previews: [small, large], rows: 0 });
  const { view, facts } = await render('dng', bytes.slice(0, -500));
  assert.deepEqual([view.w, view.h], [320, 160]);
  assert.match(facts.Note, /preview/);
  assert.ok(pixel(view, .25, .75)[2] > 245);
});
test('JPEG fallback puts the four colours in the right corners for every EXIF orientation', async () => {
  const corners = ['RGBY', 'GRYB', 'YBGR', 'BYRG', 'RBGY', 'BRYG', 'YGBR', 'GYRB'];
  for (const [i, order] of corners.entries()) {
    const { view, facts } = await render('dng', negative({ orientation: i + 1, rows: 0 }));
    assert.deepEqual([view.w, view.h], i < 4 ? [320, 160] : [160, 320]);
    assert.match(facts.Note, /preview/);
    for (const [j, key] of [...order].entries()) {
      const rgb = pixel(view, j % 2 ? .75 : .25, j < 2 ? .25 : .75);
      assert.ok(rgb.every((v, c) => Math.abs(v - colours[key][c]) < 10), `orientation ${i + 1}, expected ${key}, got ${rgb}`);
    }
  }
});
test('no sensor samples and no usable preview must not produce a blank photo', async () => {
  for (const previews of [[], [broken], [picture(160)]]) {
    await assert.rejects(render('dng', negative({ rows: 0, previews })), /no readable sensor/i);
  }
});
test('RD-175 interleaved scanlines develop into two bars and reject a short last line', async () => {
  const bytes = new Uint8Array(513 + 768 * 1481);
  for (let p = 513; p < bytes.length; p += 768) {
    bytes.fill(65, p, p + 384); bytes.fill(180, p + 384, p + 768);
  }
  const { view } = await render('mdc', bytes);
  assert.deepEqual([view.w, view.h], [1534, 986]); bars(view);
  await assert.rejects(render('mdc', bytes.slice(0, -1)), /cut short/);
});
