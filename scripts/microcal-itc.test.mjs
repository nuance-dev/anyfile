import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/microcal-itc/meta.ts';
import open from '../src/formats/microcal-itc/open.ts';

const sample = readFileSync(new URL('../samples/microcal-itc/pulses.itc', import.meta.url), 'ascii');
const read = text => open(meta[0].id, { bytes: Buffer.from(text) });
const header = sample.slice(0, sample.indexOf('@0'));

test('recognizes an unnamed run and preserves measurements across injection boundaries', () => {
  assert.ok(meta[0].sniff(Buffer.from(sample), 'unknown'));
  assert.ok(!meta[0].sniff(Buffer.from('$ITC\n$4\n$OTHER'), 'other.itc'));
  const { view, also, facts } = read(sample);
  assert.deepEqual(facts, { Readings: 270, Injections: 4 });
  const power = view.series[0], temperature = also[0].view.series[0];
  assert.deepEqual([power.x[39], power.y[39], temperature.y[39]], [80, 0.86674, 24.99852]);
  const [readings, injections] = also[1].view.sheets;
  assert.deepEqual(readings.rows[30], [60, 4.99185, 24.99990, 0]);
  assert.deepEqual(readings.rows[31], [62, 3.61176, 24.99948, 1]);
  assert.deepEqual(injections.rows[4], [4, 10, 422, 10, 20, 120, 2]);
});

test('preserves extra channels, marker times and early termination in newer exports', () => {
  for (const tail of [',1,2,3,4', ',1,2,3,4,5,6']) {
    const text = header + `@0\n0,5,25${tail}\n@1,8,16,60\n62,-1.5e-2,25${tail}\n`;
    const { also, facts } = read(text.replaceAll('\n', '\r\n'));
    const [readings, injections] = also[1].view.sheets;
    assert.deepEqual(readings.rows[2], [62, -0.015, 25, ...tail.slice(1).split(',').map(Number), 1]);
    assert.deepEqual(injections.rows[1], [1, 8, 16, 60, 62, 10, 20, 120, 2]);
    assert.match(facts.Note, /4 injections/);
  }
});

test('rejects invalid numbers, inconsistent rows, broken markers and oversized runs', () => {
  for (const line of ['4,,25', '4,1e600,25', '4,1,2,3', '2,1,25', '@2,10', '@1,10', '@1,-10\n4,5,25'])
    assert.throws(() => read(header + '@0\n2,5,25\n' + line));
  assert.throws(() => read(sample.replace('$4', '$1001')), /Too many/);
  assert.throws(() => read(sample + '0'.repeat(4097)), /line limits/);
  assert.throws(() => read(sample + '\n'.repeat(110000)), /line limits/);
  assert.throws(() => open(meta[0].id, { bytes: new Uint8Array(12 * 1024 * 1024 + 1) }), /too large/);
});
