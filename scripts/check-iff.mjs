// Exact pixels beyond the detection and opening checks in scripts/check.mjs.
// Run with node --test scripts/check-iff.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import amiga from '../src/formats/image-amiga-atari/open.ts';
import classic from '../src/formats/image-classic/open.ts';

const sample = name => new Uint8Array(readFileSync(new URL('../samples/' + name, import.meta.url)));
const key = () => sample('image-amiga-atari/colour-key.iff');
const corners = () => sample('image-amiga-atari/corners.acbm');
const stripes = () => sample('image-classic/stripes.lbm');
const blue = [13, 49, 89, 255], red = [215, 37, 51, 255], gold = [250, 196, 23, 255];
const clear = c => [...c.slice(0, 3), 0];
function pixels(view, rows) {
  assert.equal(view.kind, 'image');
  assert.deepEqual([view.w, view.h], [rows[0].length, rows.length]);
  assert.deepEqual(view.rgba, Uint8Array.from(rows.flat(2)));
}
const repeat = (n, c) => Array(n).fill(c);

test('ILBM uses the two-bit index, even when two colours match', async () => {
  const { view } = await amiga('ilbm', { bytes: key() });
  pixels(view, [[blue, red, clear(red), gold, red], [clear(red), gold, blue, red, clear(red)]]);
});
test('ILBM keeps the same holes as the colours rotate', async () => {
  const { also } = await amiga('ilbm', { bytes: key() });
  const { frames } = also[0].view;
  assert.equal(frames.length, 4);
  pixels({ ...also[0].view, rgba: frames[1].rgba }, [[gold, blue, clear(red), red, blue], [clear(red), red, gold, blue, clear(red)]]);
});
test('an opaque ILBM ignores the transparent colour field', async () => {
  const bytes = key();
  bytes[29] = 0; // BMHD.masking
  const { view } = await amiga('ilbm', { bytes });
  pixels(view, [[blue, red, red, gold, red], [red, gold, blue, red, red]]);
});
test('ACBM stores complete planes with 16-bit row alignment, including the mask', async () => {
  const { view } = await amiga('acbm', { bytes: corners() });
  pixels(view, [[gold, ...repeat(15, blue), clear(gold)], [clear(blue), ...repeat(15, gold), blue]]);
});
test('a completely clear mask is still a mask', async () => {
  const bytes = corners();
  bytes.fill(0, bytes.length - 8);
  const { view } = await amiga('acbm', { bytes });
  pixels(view, [[clear(gold), ...repeat(15, clear(blue)), clear(gold)], [clear(blue), ...repeat(15, clear(gold)), clear(blue)]]);
});
test('PBM decodes index 255 and skips the pad byte on wide odd rows', async () => {
  const { view } = await classic('lbm', { bytes: stripes() });
  pixels(view, [[...repeat(128, clear(red)), ...repeat(128, red), ...repeat(65, gold)],
    [...repeat(128, gold), ...repeat(128, clear(red)), ...repeat(65, red)]]);
});
test('a short BMHD cannot borrow fields from the next chunk', async () => {
  for (const [open, id, bytes] of [[amiga, 'ilbm', key()], [classic, 'lbm', stripes()]]) {
    bytes[19] = 10; // declared BMHD length
    await assert.rejects(open(id, { bytes }), /short BMHD/);
  }
});
test('a missing mask row cannot masquerade as a clear row', async () => {
  await assert.rejects(amiga('acbm', { bytes: corners().slice(0, -4) }));
});
test('ANIM keeps the transparent index on complete ILBM frames', async () => {
  const first = key(), second = key();
  second[second.length - 11] = 0xff; // first row, low plane, all ones
  const bytes = new Uint8Array(12 + first.length + second.length);
  bytes.set(Buffer.from('FORM')); bytes.set(Buffer.from('ANIM'), 8);
  new DataView(bytes.buffer).setUint32(4, bytes.length - 8);
  bytes.set(first, 12); bytes.set(second, 12 + first.length);
  const { view } = await amiga('iff-anim', { bytes });
  assert.equal(view.frames.length, 2);
  pixels({ ...view, rgba: view.frames[1].rgba }, [[red, red, gold, gold, red], [clear(red), gold, blue, red, clear(red)]]);
});
test('unsupported plane counts are rejected before unpacking', async () => {
  const bytes = key();
  bytes[28] = 255;
  await assert.rejects(amiga('ilbm', { bytes }), /planes/);
});
test('truncated ByteRun1 data cannot supply the last row', async () => {
  const bytes = key().slice(0, -2);
  bytes[bytes.length - 1] = 255; // final two-byte run lacks its value
  await assert.rejects(amiga('ilbm', { bytes }));
  await assert.rejects(classic('lbm', { bytes: stripes().slice(0, -1) }));
});
