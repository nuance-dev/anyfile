// node --test scripts/disks-fat.test.mjs
// Original, in-memory fixtures under the repository MIT license. The FAT12 floppy
// has two packed FATs. FAT32 and exFAT exercise the reader with just the needed
// sectors and metadata (no formatter, boot code, external files or media).
import assert from 'node:assert/strict';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import { far } from '../src/core/far.ts';
import meta from '../src/formats/disks/meta.ts';
import open from '../src/formats/disks/open.ts';

const formats = meta.map(meta => ({ meta, family: 'disks' }));
const sector = 512, payload = Uint8Array.from({ length: sector + 7 }, (_, i) => (i * 13 + (i >> 8)) & 255);
async function mount(b, id, pieces = false) {
  const bytes = new Uint8Array(b.buffer, b.byteOffset, b.length), head = bytes.subarray(0, 65536);
  const name = 'untitled';
  assert.equal(detect(formats, name, head)[0]?.meta.id, id);
  const o = await open(id, { name, ext: '', bytes: pieces ? head : bytes,
    far: pieces ? far(b.length, (at, n) => bytes.slice(at, at + n)) : undefined,
    sibling: async () => assert.fail('unexpected external file') });
  assert.equal(o.view.kind, 'files');
  return o;
}
const paths = o => o.view.entries.map(e => e.path);
function entry(b, p, name, c, size = 0, attr = 16) {
  b.write(name.padEnd(11), p, 'ascii'); b[p + 11] = attr;
  b.writeUInt16LE(c, p + 26); b.writeUInt32LE(size, p + 28);
}

function floppy({ next = 6, length = payload.length, folder = 0xfff } = {}) {
  const b = Buffer.alloc(320 * sector);
  b.set([0xeb, 0x3c, 0x90]); b.write('SYNTHETC', 3); b.writeUInt16LE(sector, 11);
  b[13] = 1; b[14] = 1; b[16] = 2; b[17] = 64; b.writeUInt16LE(320, 19);
  b[21] = 0xfe; b[22] = 1; b[24] = 8; b[26] = 1; b.writeUInt16LE(0xaa55, 510);
  for (const start of [sector, 2 * sector]) {
    const fat = [0xffe, 0xfff, folder, next, 0, 0, 0xfff, 0];
    for (let i = 0; i < fat.length; i += 2) b.writeUIntLE(fat[i] | fat[i + 1] << 12, start + i * 3 / 2, 3);
  }
  entry(b, 3 * sector, 'DOCS', 2);
  entry(b, 3 * sector + 32, 'EMPTY   TXT', 0, 0, 32);
  entry(b, 7 * sector, '.', 2); entry(b, 7 * sector + 32, '..', 0);
  entry(b, 7 * sector + 64, 'DATA    BIN', 3, length, 32);
  b.set(payload.subarray(0, sector), 8 * sector); b.fill(0xee, 9 * sector, 11 * sector);
  b.set(payload.subarray(sector), 11 * sector);
  return b;
}

test('FAT12 follows a fragmented chain, skips dot entries and trims the final sector', async () => {
  for (const pieces of [false, true]) {
    const disk = await mount(floppy(), 'fat12', pieces);
    assert.deepEqual(paths(disk), ['DOCS', 'EMPTY.TXT', 'DOCS/DATA.BIN']);
    assert.deepEqual(await disk.read('DOCS/DATA.BIN'), payload);
    assert.deepEqual(await disk.read('EMPTY.TXT'), new Uint8Array());
    await assert.rejects(disk.read('DOCS/../EMPTY.TXT'));
  }
});
test('FAT12 never repeats file bytes to satisfy a longer directory length', async () => {
  for (const b of [floppy({ next: 3 }), floppy({ next: 0xfff }), floppy().subarray(0, 11 * sector + 6)]) {
    const disk = await mount(b, 'fat12');
    await assert.rejects(disk.read('DOCS/DATA.BIN'), /missing/);
    assert.equal((await disk.read('EMPTY.TXT')).length, 0);
  }
});
test('FAT12 stops at the first repeated directory cluster and keeps its readable prefix', async () => {
  const disk = await mount(floppy({ folder: 2 }), 'fat12');
  assert.deepEqual(await disk.read('DOCS/DATA.BIN'), payload);
  assert.match(disk.facts.Warning, /loop/i);
});
test('FAT32 a directory pointing back at the root cannot duplicate the tree', async () => {
  const first = 32 + 512, b = Buffer.alloc((first + 2) * sector);
  b[0] = 0xeb; b.writeUInt16LE(sector, 11); b[13] = 1; b[14] = 32; b[16] = 1; b[21] = 0xf8;
  b.writeUInt32LE(first + 65525, 32); b.writeUInt32LE(512, 36); b[44] = 2;
  b.writeUInt32LE(0x0fffffff, 32 * sector + 8); b.writeUInt32LE(0x0fffffff, 32 * sector + 12);
  entry(b, first * sector, 'BACK', 2);
  entry(b, first * sector + 32, 'ONE     TXT', 3, 1, 32); b[(first + 1) * sector] = 42;
  const disk = await mount(b, 'fat32', true);
  assert.deepEqual(paths(disk), ['BACK', 'ONE.TXT']);
  assert.deepEqual(await disk.read('ONE.TXT'), Uint8Array.of(42));
});

function exfat({ valid = payload.length, size = payload.length + 3, flat = false, start = 4, next = 7 } = {}) {
  const heap = 25, count = 12, b = Buffer.alloc((heap + count + 1) * sector);
  b.write('EXFAT   ', 3); b.writeUInt32LE(heap + count, 72);
  b[80] = 24; b[84] = 1; b[88] = heap; b[92] = count; b[96] = 2; b[108] = 9; b[110] = 1;
  b.writeUInt16LE(0xaa55, 510);
  for (const c of [2, 3, 7]) b.writeUInt32LE(0xffffffff, 24 * sector + c * 4);
  b.writeUInt32LE(next, 24 * sector + 4 * 4);
  function stream(dir, name, flags, cluster, len, used, attr) {
    const p = (heap + dir - 2) * sector, s = p + 32;
    b.set([0x85, 2, 0, 0, attr], p); b.set([0xc0, flags, 0, name.length], s);
    b.writeBigUInt64LE(BigInt(used), s + 8); b.writeUInt32LE(cluster, s + 20);
    b.writeBigUInt64LE(BigInt(len), s + 24); b[s + 32] = 0xc1; b.write(name, s + 34, 'utf16le');
  }
  stream(2, 'Notes', 1, 3, sector, sector, 16);
  stream(3, 'pages.bin', flat ? 3 : 1, start, size, valid, 32);
  b.fill(0xdd, (heap + 2) * sector); b.set(payload.subarray(0, sector), (heap + 2) * sector);
  b.set(payload.subarray(sector), (heap + (flat ? 3 : 5)) * sector);
  return b;
}
test('exFAT reads both allocation modes and zeroes bytes beyond the valid data', async () => {
  for (const flat of [false, true]) {
    const disk = await mount(exfat({ flat }), 'exfat', true);
    assert.deepEqual(paths(disk), ['Notes', 'Notes/pages.bin']);
    assert.deepEqual(await disk.read('Notes/pages.bin'), Uint8Array.from([...payload, 0, 0, 0]));
  }
});
test('exFAT cannot fill a file from a cyclic chain', async () => {
  const disk = await mount(exfat({ next: 4 }), 'exfat');
  await assert.rejects(disk.read('Notes/pages.bin'), /missing/);
});
test('exFAT omits impossible streams, including contiguous reads into trailing sectors', async () => {
  for (const opts of [{ valid: 523 }, { flat: true, start: 1 }, { flat: true, start: 13 }]) {
    const disk = await mount(exfat(opts), 'exfat');
    assert.deepEqual(paths(disk), ['Notes']);
    await assert.rejects(disk.read('Notes/pages.bin'));
  }
});
test('FAT12 rejects an impossible file length without losing siblings', async () => {
  const disk = await mount(floppy({ length: 0xffffffff }), 'fat12');
  assert.deepEqual(paths(disk), ['DOCS', 'EMPTY.TXT']);
  assert.match(disk.facts.Warning, /lengths/);
});
test('exFAT rejects a two-cluster loop before returning the first byte twice', async () => {
  const b = exfat({ valid: 1025, size: 1025 });
  b.writeUInt32LE(4, 24 * sector + 7 * 4);
  const disk = await mount(b, 'exfat', true);
  await assert.rejects(disk.read('Notes/pages.bin'), /missing/);
});
test('exFAT rejects impossible sector sizes, short allocation tables and heaps outside the volume', async () => {
  for (const [offset, value] of [[108, 8], [109, 17], [92, 128], [72, 36]]) {
    const b = exfat(); b[offset] = value;
    await assert.rejects(mount(b, 'exfat'), /missing/);
  }
});
test('exFAT avoids directory slack and truncated name records', async () => {
  const b = exfat(); b[26 * sector + 32 + 3] = 16; // only one 15-code-unit name entry
  assert.deepEqual(paths(await mount(b, 'exfat')), ['Notes']);
  const short = exfat();
  for (const field of [8, 24]) short.writeBigUInt64LE(1n, 25 * sector + 32 + field);
  assert.deepEqual(paths(await mount(short, 'exfat')), []);
});
test('a large sparse exFAT image needs only the FAT sectors it touches', async () => {
  const b = exfat(), count = 2 ** 26, table = Math.ceil((count + 2) * 4 / sector), heap = 24 + table;
  b.writeUInt32LE(heap + count, 72); b.writeUInt32LE(table, 84);
  b.writeUInt32LE(heap, 88); b.writeUInt32LE(count, 92);
  const pulls = [], size = (heap + count) * sector;
  const disk = await open('exfat', { name: 'sparse.img', ext: 'img', bytes: b.subarray(0, 25 * sector),
    far: { size, get(at, n) {
      pulls.push(n);
      assert.ok(n <= 65536 && at >= 0 && at + n <= size);
      const out = new Uint8Array(n);
      for (const [pos, data] of [[0, b.subarray(0, 25 * sector)], [heap * sector, b.subarray(25 * sector)]]) {
        const start = Math.max(at, pos), end = Math.min(at + n, pos + data.length);
        if (end > start) out.set(data.subarray(start - pos, end - pos), start - at);
      }
      return out;
    } } });
  assert.deepEqual(await disk.read('Notes/pages.bin'), Uint8Array.from([...payload, 0, 0, 0]));
  assert.ok(pulls.length < 200 && pulls.every(n => n <= 65536));
});
