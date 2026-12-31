import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/epanetout/meta.ts';
import programs from '../src/formats/programs/meta.ts';
import open from '../src/formats/epanetout/open.ts';

const sample = name => readFileSync(new URL('../samples/epanetout/' + name, import.meta.url));
const loop = sample('loop.out'), mean = sample('mean.out');
const read = bytes => open('epanet-out', { bytes });
const change = (offset, word) => {
  const b = Buffer.from(loop);
  b.writeUInt32LE(word, offset);
  return b;
};

test('recognises unnamed results but not the related hydraulic scratch signature', () => {
  const formats = meta.map(meta => ({ meta, family: 'epanetout' }));
  assert.equal(detect(formats, 'unnamed', loop)[0].meta.id, 'epanet-out');
  assert.deepEqual(detect(formats, 'unnamed', change(4, 201)), []);
  const unix = sample('../programs/lander.out');
  const candidates = formats.concat(programs.map(meta => ({ meta, family: 'programs' })));
  assert.equal(detect(candidates, 'lander.out', unix)[0].meta.id, 'aout');
  assert.throws(() => read(unix));
});

test('endpoints stay fixed across a reversal and the chart follows signed flows', () => {
  const { view, also } = read(loop);
  assert.equal(view.kind, 'table');
  const [links, nodes] = view.sheets.map(s => s.rows);
  assert.equal(links.length, 13);
  assert.equal(nodes.length, 13);
  assert.equal(links[0][4], 'Flow (L/s)');
  assert.equal(nodes[0][5], 'Pressure (m)');
  assert.deepEqual(nodes[3].slice(0, 3), [0, 'R', 'Reservoir']);
  assert.ok(Math.abs(nodes[1][5] - 29.6787) < 0.0001);
  const bridge = links.filter(row => row[1] === 'Bridge');
  assert.deepEqual(bridge.map(r => r.slice(2, 4)), Array(4).fill(['A', 'B']));
  assert.deepEqual(bridge.map(r => r[5]), ['Forward', 'Reverse', 'Reverse', 'Forward']);
  assert.deepEqual(bridge.map(r => +r[4].toFixed(4)), [0.7994, -0.7994, -0.4216, 0.4216]);
  const line = also[0].view.series.find(s => s.name === 'Bridge');
  assert.deepEqual([...line.x], [0, 3600, 7200, 10800]);
  assert.deepEqual([...line.y], bridge.map(r => r[4]));
});

test('pump energy records precede the aggregate results, which have no direction', () => {
  const { view, also } = read(mean);
  const [links, nodes] = view.sheets.map(s => s.rows);
  assert.equal(also, undefined);
  assert.equal(links[0][4], 'Flow magnitude (US gal/min)');
  assert.deepEqual(links[3], ['Average', 'P', 'R', 'C', 3.5, 'Pump', null]);
  assert.equal(nodes[0][5], 'Pressure (psi)');
  assert.deepEqual(nodes[4], ['Average', 'R', 'Reservoir', -3.5, 40, 0]);
});

test('rejects corrupt counts, identifiers, endpoints, sample values and trailers', () => {
  const edges = 884 + 6 * 32, results = loop.length - 28 - 4 * 144;
  for (const [offset, value] of [
    [0, 0], [4, 201], [8, 0xffffffff], [12, 4], [16, 0], [36, 12], [44, 8], [52, 0],
    [884, 0], [916, 65], [edges, 0], [edges + 12, 4], [edges + 24, 2], [edges + 36, 5],
    [results + 48, 0x7fc00000], [loop.length - 12, 0xffffffff], [loop.length - 4, 0],
  ]) assert.throws(() => read(change(offset, value)), /EPANET/, 'offset ' + offset);
  for (let length = 0; length < loop.length; length++) assert.throws(() => read(loop.subarray(0, length)), /EPANET/);
});

test('bounds previews by whole periods and reports the omitted tail', () => {
  const count = 17000, stride = 16 * 3 + 32 * 3, tail = loop.subarray(-28);
  const row = loop.subarray(-28 - stride, -28);
  const bytes = Buffer.concat([loop.subarray(0, -28 - 4 * stride), Buffer.alloc(count * row.length, row), tail]);
  bytes.writeUInt32LE(count, bytes.length - 12);
  bytes.writeUInt32LE(3600 * (count - 1), 56);
  const { view, facts } = read(bytes);
  assert.equal(facts.Preview, 'First 16666 reports');
  for (const sheet of view.sheets) assert.equal(sheet.rows.length, 1 + 16666 * 3);
});
