import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/audiowaveform/meta.ts';
import open from '../src/formats/audiowaveform/open.ts';

const sample = name => readFileSync(new URL('../samples/audiowaveform/' + name, import.meta.url));
const dat = sample('echoes.dat'), json = sample('bursts.json');
const binary = bytes => open('audiowaveform', { bytes });
const readJSON = obj => open('audiowaveform-json', { bytes: Buffer.from(JSON.stringify(obj)) });
const rows = result => result.also[0].view.sheets[0].rows;

test('recognises the samples by content among all families', async () => {
  const all = [];
  for (const dir of readdirSync(new URL('../src/formats/', import.meta.url), { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    for (const m of (await import('../src/formats/' + dir.name + '/meta.ts')).default) all.push({ family: dir.name, meta: m });
  }
  for (const [bytes, type] of [[dat, meta[0]], [json, meta[1]]]) {
    for (const name of ['untitled', 'peaks.' + type.ext[0]]) assert.equal(detect(all, name, bytes)[0].meta.id, type.id);
  }
  assert.equal(meta[0].sniff(Buffer.alloc(24)), false);
  assert.equal(meta[1].sniff(Buffer.from('{"bits":8,"data":[1,2]}')), false);
});

test('v2 little-endian stereo retains independent extrema and time offsets', () => {
  const result = binary(Buffer.concat([Buffer.alloc(3), dat]).subarray(3));
  assert.equal(result.view.kind, 'pages');
  assert.equal(result.also[0].view.kind, 'table');
  assert.equal(rows(result).length, 641);
  assert.deepEqual(rows(result)[65], [64, 1, 1, -32768, 30314, -1200, 1811]);
  const svg = result.view.pages[0].svg;
  assert.match(svg, /min -32768 · max 30314/);
  assert.match(svg, />10 s</);
  assert.match(svg, /M150.4 107H152v131/);
  assert.match(svg, /M150.4 362H152v6/);
});

test('v1 JSON mono matches the corresponding signed 8-bit binary file', () => {
  const obj = JSON.parse(json), b = Buffer.alloc(20 + obj.data.length);
  [1, 1, 8000, 125, 256].forEach((value, i) => b.writeInt32LE(value, 4 * i));
  b.set(obj.data, 20);
  assert.equal(meta[0].sniff(b), true);
  const result = readJSON(obj);
  assert.deepEqual(rows(result)[33], [32, 1, 0.5, -108, 127]);
  assert.deepEqual(result, binary(b));
});

test('a narrow transient and the last partial group survive aggregation', () => {
  const data = Array(2051 * 2).fill(0);
  data[0] = -32768;
  data[3] = 32767;
  data[data.length - 1] = 888;
  const result = readJSON({ version: 2, bits: 16, channels: 1, sample_rate: 44100, samples_per_pixel: 441, length: 2051, data });
  assert.equal(rows(result).length, 1025);
  assert.deepEqual(rows(result)[1], [0, 2, 0, -32768, 32767]);
  assert.deepEqual(rows(result).at(-1), [2048, 3, 20.48, 0, 888]);
  assert.ok(result.facts.Grouping);
});

test('short, oversized and invalid binary fields fail before reading beyond the payload', () => {
  for (let i = 0; i <= 25; i++) {
    assert.equal(meta[0].sniff(dat.subarray(0, i)), false);
    assert.throws(() => binary(dat.subarray(0, i)));
  }
  for (const [offset, value] of [[0, 3], [4, 2], [8, 0], [12, -1], [16, -1], [20, 33]]) {
    const b = Buffer.from(dat);
    b.writeInt32LE(value, offset);
    assert.equal(meta[0].sniff(b), false);
    assert.throws(() => binary(b));
  }
  assert.throws(() => binary(dat.subarray(0, -1)));
  assert.throws(() => binary(Buffer.concat([dat, Buffer.alloc(1)])));
  const reversed = Buffer.from(dat);
  reversed.writeInt16LE(-30000, dat.length - 2);
  assert.throws(() => binary(reversed), /pair/);
});

test('rejects illegal JSON dimensions, nesting, values and mismatched data', () => {
  const obj = { ...JSON.parse(json), length: 1, data: [0, 1] };
  for (const patch of [{ bits: 12 }, { version: 2 }, { channels: 2 }, { length: 1e15 }, { sample_rate: '1' },
    { samples_per_pixel: 0.5 }, { data: [] }, { data: [null, 1] }, { data: [[0], 1] },
    { data: [-129, 1] }, { data: [0, 128] }, { data: [2, 1] }, { data: [0, 1.2] }])
    assert.throws(() => readJSON({ ...obj, ...patch }));
  assert.throws(() => open('audiowaveform-json', { bytes: Buffer.alloc(8388609) }), /8 MiB/);
});

test('a 64 KiB prefix identifies a longer multichannel file without accepting a truncated payload', () => {
  const b = Buffer.alloc(24 + 5 * 7000 * 2);
  [2, 1, 48000, 256, 7000, 5].forEach((value, i) => b.writeInt32LE(value, 4 * i));
  b.writeInt8(-128, b.length - 2);
  b.writeInt8(127, b.length - 1);
  const head = b.subarray(0, 65536);
  assert.equal(meta[0].sniff(head), true);
  assert.throws(() => binary(head));
  const result = binary(b);
  assert.equal(result.view.pages.length, 2);
  assert.match(result.view.pages[1].svg, /Channel 5/);
  assert.deepEqual(rows(result).at(-1).slice(-2), [-128, 127]);
});
