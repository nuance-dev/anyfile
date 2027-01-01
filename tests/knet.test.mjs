import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detect } from '../src/core/detect.ts';
import biosignals from '../src/formats/biosignals/meta.ts';
import knet from '../src/formats/knet/meta.ts';
import open from '../src/formats/knet/open.ts';

const sample = readFileSync(new URL('../samples/knet/pulses.NS', import.meta.url), 'utf8');
const read = text => open('knet-ascii', { bytes: Buffer.from(text) });

test('recognize renamed traces without taking Blackrock files on shared extensions', () => {
  const registry = [...biosignals, ...knet].map(meta => ({ meta, family: meta.id }));
  const identify = (name, text) => detect(registry, name, Buffer.from(text))[0]?.meta.id;
  assert.equal(identify('unknown', sample), 'knet-ascii');
  assert.equal(identify('unknown', sample.replace('Scale Factor', 'Other Factor')), undefined);
  for (const name of ['a.ns1', 'a.ns2']) {
    assert.equal(identify(name, 'NEURALCD'), 'blackrock');
    assert.equal(identify(name, sample.replace('N-S', '1')), 'knet-ascii');
  }
});

test('preserve the offset and all signed acceleration samples on the trigger-relative clock', () => {
  const { view, facts } = read(sample);
  assert.equal(view.kind, 'signal');
  assert.equal(view.start, -15);
  const [c] = view.channels;
  assert.deepEqual([c.name, c.unit, c.rate, c.data.length], ['SYN000 N-S', 'gal', 100, 2400]);
  assert.equal(c.data[-view.start * c.rate], Math.fround(-3.03));
  const values = sample.split('\n').slice(17).join(' ').trim().split(/\s+/);
  assert.deepEqual(c.data, Float32Array.from(values, x => Number(x) / 1000));
  assert.equal(facts['Peak |acceleration − mean|'], '12.5562 gal');
});

test('use the header for KiK-net depth and orientation, even with CRLF', () => {
  const codes = ['N-S (borehole)', 'E-W (borehole)', 'U-D (borehole)', 'N-S (surface)', 'E-W (surface)', 'U-D (surface)'];
  for (const [i, name] of codes.entries()) {
    const text = sample.replace('N-S', String(i + 1)).replace('4000(gal)', '2000(gal)').replaceAll('\n', '\r\n');
    const [c] = read(text).view.channels;
    assert.equal(c.name, 'SYN000 ' + name);
    assert.equal(c.data[0], Math.fround(0.06));
  }
});

test('reject broken headers, unsafe sizes, invalid calibration and inconsistent data', () => {
  for (const [key, replacement] of [
    ['Station Lat.', 'Station Foo.'], ['00:00:15', '00:60:15'], ['SYN000', '---'], ['N-S', '7'], ['100Hz', '0Hz'], ['100Hz', 'InfinityHz'],
    ['Time(s)  24', 'Time(s)  9999999'], ['4000(gal)', '0(gal)'], ['/4000000', '/0'],
    ['     120', '     1e2'], ['     120', ' 10000000'], ['     120', '     NaN'],
  ]) {
    assert.ok(sample.includes(key));
    assert.throws(() => read(sample.replace(key, replacement)));
  }
  assert.throws(() => read(sample.slice(0, sample.indexOf('Memo.'))));
  assert.ok(read(sample.trimEnd().replace(/\s+\S+$/, '')).facts.Missing > 0, 'a cut recording shows what is there');
  assert.ok(read(sample + '1').view);
  assert.throws(() => read(' '.repeat(4096) + sample), /header/);
  assert.throws(() => read(' '.repeat(12 * 1024 * 1024) + sample), /MiB/);
});
