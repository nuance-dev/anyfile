import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/rew-measurements/meta.ts';
import open from '../src/formats/rew-measurements/open.ts';

const sample = name => readFileSync(new URL('../samples/rew-measurements/' + name + '.txt', import.meta.url), 'utf8');
const ir = sample('reflections'), sweep = sample('sweep');
const read = (id, text) => open(id, { bytes: Buffer.from(text) });
const pulse = `Impulse Response data saved by REW V5.19
1 // Peak index
4 // Response length
0.001 // Sample interval (seconds)
-0.001 // Start time (seconds)

0
-1
0.5
0`;

test('detect both REW exports by content, including legacy, BOM and extensionless data', () => {
  const all = meta.map(m => ({ meta: m, family: 'rew-measurements' }));
  const id = text => detect(all, 'unknown', Buffer.from(text))[0]?.meta.id;
  for (const text of [ir, pulse, '\ufeff' + ir, '\ufeff' + pulse]) assert.equal(id(text), 'rew-ir');
  assert.equal(id(sweep), 'rew-distortion');
  assert.equal(id('* Measurement data saved by REW V5.20'), undefined);
  assert.equal(id('ordinary text'), undefined);
  assert.throws(() => read('rew-ir', sweep));
  assert.throws(() => read('rew-distortion', ir));
});

test('preserve signed samples and time zero, integrate the entire response backwards', () => {
  const { view, facts } = read('rew-ir', ir);
  assert.equal(view.kind, 'signal');
  assert.equal(view.start, -0.01);
  const [wave, decay] = view.channels;
  assert.equal(wave.data.length, 1024);
  assert.equal(wave.rate, 8000);
  assert.equal(wave.data[80], 1);
  assert.equal(facts['Peak time (file)'], '0 ms');
  assert.equal(decay.unit, 'dB');
  assert.equal(decay.data[80], 0);
  assert.ok(decay.data.every((v, i, a) => Number.isFinite(v) && (!i || v <= a[i - 1])));
  const [signal, energy] = read('rew-ir', '\ufeff' + pulse.replaceAll('\n', '\r\n')).view.channels;
  assert.deepEqual([...signal.data], [0, -1, 0.5, 0]);
  assert.equal(energy.data.length, 3);
  assert.ok(Math.abs(energy.data[2] - 10 * Math.log10(0.25 / 1.25)) < 1e-5);
  assert.equal(read('rew-ir', pulse.replace('-1\n0.5', '0\n0')).view.channels.length, 1);
});

test('separate level from harmonic percentages, end each trace where the file stops reporting it', () => {
  const { view, also } = read('rew-distortion', sweep);
  assert.equal(view.kind, 'chart');
  assert.deepEqual(view.series.map(s => [s.name, s.x.length, s.y.length]), [
    ['THD', 55, 55], ['H2', 50, 50], ['H3', 47, 47], ['H4', 44, 44],
  ]);
  assert.equal(view.series[0].y[0], 1.0315);
  assert.equal(also[0].view.series[0].y[0], 69);
  const rows = also[1].view.sheets[0].rows;
  assert.deepEqual(rows.at(-1), [16000, 77.248, 0.5745, null, null, null]);
  assert.equal(rows[1][0], 31.25);
});

test('accept THD without the optional fundamental, plus decimal-point CSV and semicolon exports', () => {
  for (const sep of [',', ';', '\t']) {
    const text = '* Distortion data saved by REW V5.20\n* Freq(Hz),THD (%),H2 (%)\n100,0.1,0.05\n200,2e-2';
    const { view, also } = read('rew-distortion', text.replaceAll(',', sep));
    assert.deepEqual([...view.series[0].y], [0.1, 0.02]);
    assert.equal(also.length, 1);
    assert.equal(also[0].view.kind, 'table');
  }
});

test('reject truncated, oversized, ambiguous and non-finite impulse responses', () => {
  for (const bad of [pulse.slice(0, -1), pulse + '\n0', pulse.replace('4 //', '999999999 //'),
    pulse.replace('4 //', '4.5 //'), pulse.replace('1 //', '4 //'), pulse.replace('0.001', '0'),
    pulse.replace('0.001', '1e-20'), pulse.replace('-0.001', 'NaN'), pulse.replace('0.5', '1e39'),
    pulse.replace('0.5', '0x12'), pulse.replace('0.5', '0'.repeat(4097)), pulse.replace('4 //', '4 // Response length\n4 //'),
    ir.replace('* Data start', '* Data start\n* Data start')]) assert.throws(() => read('rew-ir', bad));
});

test('reject wrong units, mixed delimiters, repeated frequencies and broken harmonic columns', () => {
  for (const bad of [sweep.replace('THD (%)', 'THD (dB)'), sweep.replace('H3', 'H2'), sweep.replace('H2', 'H20'),
    sweep.replace('35.077', '31.250'), sweep.replace('1.0315', '-1'), sweep.replace('1.0315', '1,0315'),
    sweep.replace('1.0315', 'NaN'), sweep.replace('0.0800', ''), sweep.replace('0.0800', '0 1'),
    sweep.slice(0, sweep.indexOf('35.077')), sweep + '17000 78 1 0.1']) assert.throws(() => read('rew-distortion', bad));
});
