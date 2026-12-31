import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detect } from '../src/core/detect.ts';
import { checked } from '../src/core/possible.ts';
import meta from '../src/formats/hdre/meta.ts';
import open from '../src/formats/hdre/open.ts';

const fixture = readFileSync(new URL('../samples/hdre/afterglow.hdre', import.meta.url));
const load = bytes => checked(open('hdre', { bytes }));
function pixel({ w, rgba }, x, y) {
  const p = 4 * (y * w + x);
  return [...rgba.subarray(p, p + 4)];
}

test('recognise HDRE without a suffix and keep Radiance distinct', () => {
  const types = [{ meta: meta[0], family: 'hdre' }];
  assert.equal(detect(types, 'unknown', fixture.subarray(0, 65536))[0].meta.id, 'hdre');
  assert.deepEqual(detect(types, 'lake.hdr', Buffer.from('#?RADIANCE\n')), []);
});

test('the sun is above the water and the signed RGB harmonic triplets survive', () => {
  const { view, also } = load(Buffer.concat([Buffer.alloc(3), fixture]).subarray(3));
  assert.equal(view.w, 2 * view.h);
  const x = Math.floor(.423 * view.w);
  const sun = pixel(view, x, Math.floor(.414 * view.h)), water = pixel(view, x, Math.floor(.75 * view.h));
  assert.ok(sun[0] > 245 && sun[1] > 200 && water[2] > water[0]);
  const { rows } = also.find(a => a.name === 'Harmonics').view.sheets[0];
  assert.equal(rows.length, 10);
  assert.deepEqual(rows[4], [3, ...[72, 76, 80].map(p => fixture.readFloatLE(p))]);
  assert.ok(rows[4][1] < 0);
});

// Deliberately unrelated adjacent faces and levels expose offset or ordering errors.
// RGBA16F primaries with zero alpha: alpha must not extinguish the light.
function axes() {
  const file = Buffer.alloc(256 + 6 * (1024 + 256 + 64 + 16 + 4 + 1) * 8);
  file.write('HDRE');
  file.writeFloatLE(3, 4);
  file.writeFloatLE(60e6, 12);
  file.writeFloatLE(1, 24);
  for (const [p, v] of [[8, 32], [10, 32], [16, 4], [18, 16], [20, 256], [22, 1], [28, 2]]) file.writeUInt16LE(v, p);
  let p = 256;
  for (let level = 0; level < 6; level++) {
    const n = 32 >> level;
    for (let face = 0; face < 6; face++) {
      // A 1x1 face always interpolates with neighbours off centre.
      const color = n === 1 ? 4 : (face + level) % 6 + 1;
      for (let i = 0; i < n * n; i++, p += 8)
        for (let c = 0; c < 3; c++) if (color & (1 << c)) file.writeUInt16LE(0x3c00, p + c * 2);
    }
  }
  return file;
}

test('all six directions, edge interpolation and every stored reflection level', () => {
  const { view, also } = load(axes()), { w, h } = view;
  const colors = [[255,0,0], [0,255,0], [255,255,0], [0,0,255], [255,0,255], [0,255,255]];
  const points = [[3*w/4,h/2], [w/4,h/2], [w/2,0], [w/2,h-1], [w/2,h/2], [0,h/2]];
  points.forEach(([x,y], i) => assert.deepEqual(pixel(view, x, y), [...colors[i], 255]));
  const edge = pixel(view, w * 5 / 8, h / 2);
  assert.ok(edge[0] === 255 && edge[2] > 100 && edge[2] < 200);
  assert.equal(also.length, 1);
  const balls = also[0].view, tile = balls.w / 3;
  assert.equal(pixel(balls, 0, 0)[3], 0);
  for (let i = 0; i < 6; i++) {
    const center = pixel(balls, tile * (i % 3 + .5), tile * (Math.floor(i / 3) + .5));
    assert.deepEqual(center, [...colors[(4 + i) % 6], 255]);
  }
});

test('reject malformed headers, partial or surplus payloads and non-finite values', () => {
  for (const n of [0, 255, 256, fixture.length - 1]) assert.throws(() => load(fixture.subarray(0, n)), /HDRE/);
  assert.throws(() => load(Buffer.concat([fixture, Buffer.alloc(1)])), /length/);
  for (const [offset, value] of [[0,0], [8,65535], [10,32], [16,1], [18,16], [20,144], [22,0], [28,4], [30,2]]) {
    const b = Buffer.from(fixture);
    b.writeUInt16LE(value, offset);
    assert.throws(() => load(b), /HDRE/);
  }
  for (const offset of [4, 12, 32, 36, 256, fixture.length - 4]) {
    const b = Buffer.from(fixture);
    b.writeFloatLE(NaN, offset);
    assert.throws(() => load(b), /HDRE/);
  }
  const b = axes();
  b.writeUInt16LE(0x7c00, b.length - 2);
  assert.throws(() => load(b), /Non-finite/);
});

test('v3 stores original and filtered rows in opposite directions', () => {
  const file = axes();
  // +Z is the fifth face. Set its physical upper half red and lower half blue.
  for (const [level, start, n] of [[0, 256, 32], [1, 256 + 6 * 32 * 32 * 8, 16]]) {
    for (let i = 0; i < n*n; i++) {
      const offset = start + 8 * (4*n*n + i);
      const top = level ? i < n*n/2 : i >= n*n/2;
      file.fill(0, offset, offset + 8);
      file.writeUInt16LE(0x3c00, offset + (top ? 0 : 4));
    }
  }
  const balls = load(file).also[0].view, size = balls.w / 3;
  for (const x of [size/2, 3*size/2]) {
    assert.deepEqual(pixel(balls, x, size/2 - 16), [255,0,0,255]);
    assert.deepEqual(pixel(balls, x, size/2 + 16), [0,0,255,255]);
  }
});
