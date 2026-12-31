import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import open from '../src/formats/citifile/open.ts';

const sample = name => readFileSync(new URL('../samples/citifile/' + name + '.cti', import.meta.url), 'utf8');
const lowpass = sample('lowpass'), delay = sample('delay');
const read = s => open('citifile', { bytes: Buffer.from(s) });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' ≠ ' + b);

test('the full registry detects CITIfile without a filename and keeps Touchstone distinct', async () => {
  const dir = new URL('../src/formats/', import.meta.url), all = [];
  for (const family of readdirSync(dir)) {
    const path = new URL(family + '/meta.ts', dir);
    if (existsSync(path)) for (const meta of (await import(path)).default) all.push({ family, meta });
  }
  assert.equal(all.filter(f => f.meta.id === 'citifile').length, 1);
  for (const name of ['unknown', 'other.s2p', 'file.cti'])
    assert.equal(detect(all, name, Buffer.from(lowpass))[0].meta.id, 'citifile');
  const touchstone = readFileSync(new URL('../samples/chips-code/ring-slot.s2p', import.meta.url));
  assert.equal(detect(all, 'ring-slot.s2p', touchstone.subarray(0, 65536))[0].meta.id, 'touchstone');
  assert.throws(() => read(touchstone));
});

test('complex arrays stay in declaration order at every nonuniform frequency', () => {
  const { view, also, facts } = structuredClone(read(lowpass));
  assert.equal(view.kind, 'chart');
  assert.equal(view.x, 'Frequency (Hz)');
  assert.equal(view.y, 'Magnitude (dB)');
  assert.equal(facts.Points, 37);
  assert.deepEqual(view.series.map(s => s.name), ['S[1,1]', 'S[2,1]']);
  const [reflection, transmission] = view.series, phase = also[0].view;
  assert.equal(phase.y, 'Phase (°)');
  assert.deepEqual([reflection.x[0], reflection.x[14], reflection.x[36]], [5e5, 1e7, 5e7]);
  for (const [i, f] of reflection.x.entries()) {
    const x = f / 1e7, loss = 10 * Math.log10(1 + x * x), angle = Math.atan(x) * 180 / Math.PI;
    close(transmission.y[i], -loss);
    close(reflection.y[i], 20 * Math.log10(x) - loss);
    close(phase.series[0].y[i], 90 - angle);
    close(phase.series[1].y[i], -angle);
  }
  assert.deepEqual(also[1].view.sheets[0].rows[15], [1e7, .5, .5, .5, -.5]);
});

test('a linear segment includes both endpoints and preserves signed dB and degrees', () => {
  const { view, also } = read(delay.replaceAll('\n', '\r\n'));
  assert.deepEqual([...view.series[0].x], Array.from({ length: 9 }, (_, i) => (i + 1) * 1e6));
  assert.equal(view.series[0].y[4], -6.25);
  assert.equal(also[0].view.series[0].y[4], -90);
  assert.deepEqual(also[1].view.sheets[0].rows[9], [9e6, -6.81, -162]);
});

const minimal = 'CITIFILE A.01.00\nVAR FREQ MAG 2\nDATA S MAGANGLE\nBEGIN\n.5,90\n1,-180\nEND\n';
test('absent stimulus uses point numbers and packages keep separate labels and tables', () => {
  const { view, facts, also } = read(minimal + minimal.replace('.5,90', '.1,45'));
  assert.equal(view.x, 'Point');
  assert.deepEqual([...view.series[0].x], [1, 2]);
  assert.equal(facts.Sweeps, 2);
  assert.deepEqual(view.series.map(s => s.name), ['1 · S', '2 · S']);
  close(view.series[0].y[0], -6.020599913);
  assert.equal(view.series[1].y[0], -20);
  assert.equal(also[0].view.series[1].y[0], 45);
  assert.equal(also[1].view.sheets.length, 2);
});

test('zero response is a gap, single points and tiny frequency spans use original pairs', () => {
  const zero = read(minimal.replace('.5,90', '0,0'));
  for (const v of [zero.view, zero.also[0].view]) assert.ok(Number.isNaN(v.series[0].y[0]));
  assert.deepEqual(zero.also[1].view.sheets[0].rows[1], [1, 0, 0]);
  assert.equal(read(minimal.replace('MAG 2', 'MAG 1').replace('1,-180\n', '')).view.kind, 'table');
  const tiny = minimal.replace('\nBEGIN', '\nVAR_LIST_BEGIN\n1\n1.0000000000000002\nVAR_LIST_END\nBEGIN');
  assert.equal(read(tiny).view.kind, 'table');
});

test('reject malformed arrays, invalid declarations and excessive sizes before plotting', () => {
  for (const bad of ['CITIFILE A.01.01', delay.trim().slice(0, -3), delay + 'BEGIN\n1,2\nEND',
    delay.replace('9E6 9', '9E6 10'), lowpass.replace('500000\n', ''), delay + minimal,
    minimal.replace('FREQ', 'POWER'), minimal.replace('2\nDATA', '250001\nDATA'),
    minimal.replace('MAG 2', 'MAG 150000\nDATA S11 RI'), minimal.replace('DATA S MAGANGLE', 'DATA S RI\n'.repeat(65)),
    ...['-1,2', ',1', '1,', '1,2,3', 'Infinity,0', '0x10,2', '1e999,0', '1e-999,1', '3'.repeat(4097)].map(v => minimal.replace('.5,90', v))])
    assert.throws(() => read(bad));
  assert.throws(() => open('citifile', { bytes: new Uint8Array(16 * 1024 * 1024 + 1) }), /too large/);
});
