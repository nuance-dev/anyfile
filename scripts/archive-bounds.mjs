// node --test scripts/archive-bounds.mjs
// Original, in-memory MIT fixtures. Only the length fields and header bytes are
// altered for negative cases. No external files, media or large allocations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync, deflateSync, gzipSync } from 'node:zlib';
import { zipSync } from 'fflate';
import { inflate, Zip } from '../src/core/bytes.ts';
import { near } from '../src/core/far.ts';
import { zip } from '../src/formats/archives/zip.ts';

const name = 'notes.txt', notes = new TextEncoder().encode('Rain, 3 mm at dawn.\n'.repeat(1800));
const sibling = new TextEncoder().encode('Clear at noon.\n');
function fixture(level = 6) {
  const bytes = zipSync({ [name]: [notes, { level }], 'later.txt': sibling }, { mtime: new Date(2020, 0, 1) });
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const directory = view.getUint32(bytes.length - 6, true);
  assert.equal(view.getUint32(directory, true), 0x02014b50);
  assert.equal(view.getUint16(directory + 10, true), level ? 8 : 0);
  return { bytes, view, directory };
}

for (const [kind, compress] of [['deflate', deflateSync], ['gzip', gzipSync], ['deflate-raw', deflateRawSync]]) {
  test(`${kind} honours the limit even inside an output chunk`, async () => {
    const packed = compress(notes);
    assert.deepEqual(await inflate(packed, kind, notes.length), notes);
    for (const limit of [0, 7, 16385, notes.length - 1]) await assert.rejects(inflate(packed, kind, limit), /too big/);
  });
}

for (const level of [0, 6]) {
  const method = level ? 'deflated' : 'stored';
  test(`${method} ZIP checks the budget before reading the member`, async () => {
    const { bytes } = fixture(level), src = near(bytes);
    let reads = 0;
    const z = new Zip({ size: src.size, get(at, n) { reads++; return src.get(at, n); } });
    reads = 0;
    await assert.rejects(z.read(name, notes.length - 1), /too big/);
    assert.equal(reads, 0);
    assert.deepEqual(await z.read(name, notes.length), notes);
  });

  for (const [reader, open] of [['package', b => new Zip(b)], ['archive', zip]]) {
    test(`${reader} reads real ${method} content and isolates damaged entries`, async () => {
      for (const input of [b => b, near]) {
        assert.deepEqual(await open(input(fixture(level).bytes)).read(name), notes);
        for (const damage of ['short', 'long', 'zero', 'overlap', 'bad signature']) {
          const { bytes, view, directory } = fixture(level);
          if (damage === 'bad signature') bytes[0] = 0;
          else if (damage === 'overlap') view.setUint32(directory + 20, directory, true);
          else view.setUint32(directory + 24, damage === 'zero' ? 0 : notes.length + (damage === 'long' ? 1 : -1), true);
          const z = open(input(bytes));
          await assert.rejects(z.read(name), /damaged|too big/, damage);
          assert.deepEqual(await z.read('later.txt'), sibling);
        }
      }
    });
  }
}

test('ZIP recovery still reads local entries if the table is missing', async () => {
  const { bytes, directory } = fixture();
  const z = zip(bytes.subarray(0, directory));
  assert.equal(z.cut, true);
  assert.deepEqual(await z.read(name), notes);
  assert.deepEqual(await z.read('later.txt'), sibling);
});

test('recovery respects a known local size even without the directory', async () => {
  for (const level of [0, 6]) {
    const { bytes, directory, view } = fixture(level);
    view.setUint32(22, 12, true);
    const z = zip(bytes.subarray(0, directory));
    await assert.rejects(z.read(name), /too big/);
    assert.deepEqual(await z.read('later.txt'), sibling);
  }
});

test('disk-backed deflate reads the packed payload in bounded pieces', async () => {
  // A deterministic byte pattern long enough to require more than one input chunk.
  let seed = 1;
  const data = Uint8Array.from({ length: 40000 }, () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) >>> 24);
  const bytes = zipSync({ [name]: data }, { mtime: new Date(2020, 0, 1) });
  const src = near(bytes);
  for (const open of [b => new Zip(b), zip]) {
    let largest = 0;
    const z = open({ size: src.size, get(at, n) { largest = Math.max(largest, n); return src.get(at, n); } });
    largest = 0;
    assert.deepEqual(await z.read(name), data);
    assert.ok(largest > 0 && largest <= 16384);
  }
});
