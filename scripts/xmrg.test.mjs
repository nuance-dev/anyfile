import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import meta from '../src/formats/xmrg/meta.ts';
import open from '../src/formats/xmrg/open.ts';

const front = readFileSync(new URL('../samples/xmrg/front.xmrg', import.meta.url));
const sniff = (b, name = 'unknown') => meta[0].sniff(b.subarray(0, 65536), name);
const read = bytes => open('xmrg', { bytes });

// Independent big-endian packer. The first line in the file is the south edge.
function pack(rows, size = 0) {
  const word = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
  const record = b => Buffer.concat([word(b.length), b, word(b.length)]);
  const parts = [record(Buffer.concat([10, 20, rows[0].length, rows.length].map(word)))];
  if (size) {
    const b = Buffer.alloc(size, 32);
    b.write('S3M06', 30); parts.push(record(b));
  }
  for (const row of rows) {
    const b = Buffer.alloc(row.length * 2);
    row.forEach((v, i) => b.writeInt16BE(v, 2 * i));
    parts.push(record(b));
  }
  return Buffer.concat(parts);
}

test('little-endian fixture, duration, missing cells and covered-only mean', async () => {
  assert.ok(sniff(front));
  const { view, facts } = await read(front);
  assert.deepEqual([view.w, view.h, facts.Duration], [120, 84, '1 h']);
  assert.equal(facts['Valid (UTC)'], '2000-01-01 01:00:00');
  assert.equal(facts['No coverage'], 684);
  assert.equal(facts['Covered cells'], 9396);
  assert.equal(facts.Mean, '2.171 mm');
  assert.equal(facts.Maximum, '41.28 mm');
  const masked = Buffer.from(front);
  masked.write('TESTUSER', 30);
  assert.deepEqual(await read(masked), await read(front));
  masked.write('2000-02-31', 66);
  assert.equal((await read(masked)).facts['Valid (UTC)'], undefined);
});

test('northern edge first, signed missing values, dry cells, mm and HRAP axes', async () => {
  for (const size of [0, 37, 38, 66]) {
    const bytes = pack([[0, 32767], [-1, 125]], size);
    assert.ok(sniff(bytes));
    const { view, facts, also } = await read(bytes);
    assert.deepEqual(also[0].view.sheets[0].rows, [['HRAP Y / X', 10, 11], [21, null, 1.25], [20, 0, 327.67]]);
    assert.deepEqual([...view.rgba], [0,0,0,0, 36,189,209,255, 38,51,69,255, 206,111,235,255]);
    assert.equal(facts.Duration, size ? '6 h' : undefined);
  }
});

test('legacy row lengths can coincide with the second header size', async () => {
  for (const w of [19, 33]) {
    const b = pack([Array(w).fill(50), Array(w).fill(2500)]);
    assert.ok(sniff(b));
    assert.equal((await read(b)).facts.Mean, '12.750 mm');
  }
});

test('bounded large grid detects on a prefix, without allocating a table', async () => {
  const b = pack(Array(513).fill(Array(512).fill(123)), 66);
  assert.ok(sniff(b));
  const { view, also, facts } = await read(b);
  assert.equal(also, undefined);
  assert.equal(view.rgba.length, 513 * 512 * 4);
  assert.equal(facts.Maximum, '1.23 mm');
});

test('reject truncated, misframed, empty, non-rainfall and oversized grids', async () => {
  for (const b of [front.subarray(0, 15), front.subarray(0, -1), Buffer.concat([front, Buffer.alloc(1)]), pack([[-1]])]) {
    await assert.rejects(read(b));
  }
  for (const [at, value] of [[0,0], [12,2147483647], [16,-1], [20,8], [24,64], [86,-999], [94,65], [98,4], [346,8], [front.length-4,0]]) {
    const b = Buffer.from(front);
    b.writeInt32LE(value, at);
    await assert.rejects(read(b));
  }
});

test('recognize only named gzip candidates and validate the compressed stream', async () => {
  const gz = gzipSync(front);
  assert.ok(sniff(gz, 'xmrg0101200001z.gz'));
  assert.ok(sniff(gz, 'front.xmrg.gz'));
  assert.ok(!sniff(gz, 'unrelated.gz'));
  assert.deepEqual(await read(gz), await read(front));
  for (const n of [34, 0xffffffff]) {
    const b = Buffer.from(gz);
    b.writeUInt32LE(n, b.length - 4);
    await assert.rejects(read(b));
  }
  gz[gz.length - 8] ^= 1;
  await assert.rejects(read(gz));
});
