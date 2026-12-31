// Run with node scripts/check-axivity.mjs alongside the family detection check.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import open from '../src/formats/axivity/open.ts';

const read = bytes => open('axivity-cwa', { bytes });
const swing = readFileSync(new URL('../samples/axivity/swing.cwa', import.meta.url));
const rotation = readFileSync(new URL('../samples/axivity/rotation.cwa', import.meta.url));
const accel = read(swing).view.channels;
assert.equal(accel.length, 3);
assert.ok(accel.every(c => c.rate === 100 && c.unit === 'g' && c.data.length === 960));
assert.deepEqual(accel.map(c => c.data[0]), [0, 0.625, 1]);

const motion = read(rotation).view.channels;
assert.equal(motion.length, 6);
assert.ok(motion.every(c => c.rate === 50 && c.data.length === 480));
assert.deepEqual(motion.map(c => c.data[0]), [0, -5000, 0, 3500 / 8192, 0, 1]);
assert.equal(motion[0].unit, 'counts');
assert.equal(motion[3].unit, 'g');

// Use a valid checksum when testing layout, boundaries and sequence changes.
function packet(change) {
  const bytes = Buffer.from(swing);
  const block = bytes.subarray(1024, 1536);
  change(block);
  let sum = 0;
  for (let i = 0; i < 510; i += 2) sum += block.readUInt16LE(i);
  block.writeUInt16LE(-sum & 65535, 510);
  return bytes;
}

const extremes = packet(b => b.writeUInt32LE(0xc00ffe00, 30));
assert.deepEqual(read(extremes).view.channels.map(c => c.data[0]), [-16, -1 / 32, 0]);
assert.throws(() => read(packet(b => b.writeUInt16LE(121, 28))), /invalid motion packet/);
assert.throws(() => read(packet(b => b[25] = 0x31)), /unsupported/);
assert.throws(() => read(swing.subarray(0, 1535)), /missing/);
const corrupt = Buffer.from(swing);
corrupt[1054] ^= 1;
assert.throws(() => read(corrupt), /checksum/);

const gap = read(packet(b => b.writeUInt32LE(5, 10)));
assert.equal(gap.view.channels[0].data.length, 120);
assert.match(gap.facts.Note, /uninterrupted/);
const cut = read(swing.subarray(0, -1));
assert.equal(cut.view.channels[0].data.length, 840);
assert.match(cut.facts.Note, /incomplete/);

for (const axes of [3, 9]) {
  const short = packet(b => {
    b[25] = axes * 16 + 2;
    b.writeUInt16LE(2, 28);
    b.writeUInt16LE(4 << 13, 18);
    for (let i = 0; i < axes * 2; i++) b.writeInt16LE(-4096 + i, 30 + 2 * i);
  });
  const lanes = read(short.subarray(0, 1536)).view.channels;
  assert.equal(lanes.length, axes);
  assert.equal(lanes[axes === 3 ? 0 : 3].data[1], (-4096 + axes + (axes === 3 ? 0 : 3)) / 4096);
  if (axes === 9) assert.equal(lanes[8].data[1], -4079);
}
