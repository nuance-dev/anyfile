import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/hf2/meta.ts';
import open, { heights } from '../src/formats/hf2/open.ts';

const sample = file => readFileSync(new URL('../samples/hf2/' + file, import.meta.url));
const slope = sample('slope.hfz'), plain = gunzipSync(slope);

test('recognise a nameless HF2 and keep unrelated gzip files out', async () => {
  const all = [{ meta: meta[0], family: 'hf2' }];
  assert.equal(detect(all, 'unknown', plain)[0].meta.id, 'hf2');
  assert.equal(detect(all, 'other.gz', slope).length, 0);
  assert.equal(detect(all, 'other.HF2.GZ', slope)[0].meta.id, 'hf2');
  await assert.rejects(open('hf2', { bytes: gzipSync('other file') }));
});

test('recover each cell across partial tiles and reset the signed differences per row', async () => {
  const { w, h, dx, z } = heights(plain);
  assert.deepEqual([w, h, dx], [11, 10, 5]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    assert.equal(z[y * w + x], 20 - x + 10 * y);
  const result = await open('hf2', { bytes: slope });
  assert.deepEqual(result, await open('hf2', { bytes: plain }));
  assert.equal(result.facts.Heights, '10 to 110 m');
});

test('render a shaded map and a coloured surface with the same peaks', async () => {
  const bytes = sample('caldera.hf2');
  const { view, also, facts } = await open('hf2', { bytes });
  assert.equal(facts.Cells, '173 × 127');
  assert.equal(view.kind, 'image');
  assert.equal(view.rgba.length, view.w * view.h * 4);
  const surface = also[0].view;
  assert.equal(surface.kind, 'mesh');
  assert.equal(surface.up, 'z');
  const { positions, indices, colors } = surface.meshes[0];
  assert.ok(positions.every(Number.isFinite));
  assert.ok(indices.length > 0 && indices.every(i => i < positions.length / 3));
  let high = 0, low = 0;
  for (let i = 2; i < positions.length; i += 3) {
    if (positions[i] > positions[high + 2]) high = i - 2;
    if (positions[i] < positions[low + 2]) low = i - 2;
  }
  assert.ok(positions[high + 2] > positions[low + 2]);
  assert.ok(colors[high] > colors[low]);
  assert.ok(view.rgba.some((v, i) => i % 4 === 0 && v === Math.round(colors[high] * 255)));
  assert.ok(view.rgba.some((v, i) => i % 4 === 0 && v === Math.round(colors[low] * 255)));
});

// A single 3 × 3 tile, bottom row first. Each row uses a different signed delta width.
function mixed() {
  const b = Buffer.alloc(65);
  b.write('HF2'); b.writeUInt32LE(3, 6); b.writeUInt32LE(3, 10); b.writeUInt16LE(8, 14);
  b.writeFloatLE(0.5, 16); b.writeFloatLE(2, 20);
  b.writeFloatLE(0.5, 28); b.writeFloatLE(-10, 32);
  let at = 36;
  for (const [n, d] of [[1, 2], [2, 500], [4, 70000]]) {
    b[at++] = n;
    at = b.writeInt32LE(4, at);
    at = b.writeIntLE(d, at, n);
    at = b.writeIntLE(-d, at, n);
  }
  return b;
}

test('apply tile scale and offset to all three delta widths', () => {
  assert.deepEqual([...heights(mixed()).z], [-8, 34992, -8, -8, 242, -8, -8, -7, -8]);
});

test('reject incomplete rows, bad dimensions, corrupt headers and numeric overflow', () => {
  const bytes = mixed();
  for (let i = 0; i < bytes.length; i++) assert.throws(() => heights(bytes.subarray(0, i)));
  for (const change of [
    b => b[0] = 0, b => b[4] = 1, b => b.writeUInt32LE(0xffffffff, 6),
    b => b.writeUInt16LE(0, 14), b => b.writeFloatLE(NaN, 16), b => b.writeFloatLE(0, 20),
    b => b.writeUInt32LE(0xffffffff, 24), b => b.writeFloatLE(Infinity, 28),
    b => b.writeFloatLE(NaN, 32), b => b[36] = 3, b => b.writeInt32LE(2147483647, 37),
  ]) {
    const b = mixed();
    change(b);
    assert.throws(() => heights(b));
  }
  assert.throws(() => heights(Buffer.concat([bytes, Buffer.of(0)])));
});

test('reject truncated or corrupt gzip even if its decoded tiles are intact', async () => {
  await assert.rejects(open('hf2', { bytes: slope.subarray(0, -1) }));
  const oversized = Buffer.from(slope);
  oversized.writeUInt32LE(0xffffffff, oversized.length - 4);
  await assert.rejects(open('hf2', { bytes: oversized }), /oversized/);
  const corrupt = Buffer.from(slope);
  corrupt[corrupt.length - 8] ^= 1;
  await assert.rejects(open('hf2', { bytes: corrupt }));
});
