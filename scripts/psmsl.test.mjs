import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/psmsl/meta.ts';
import open from '../src/formats/psmsl/open.ts';

function read(name, bytes = readFileSync(new URL('../samples/psmsl/' + name, import.meta.url))) {
  const ext = name.split('.').pop();
  return open(ext === 'metdata' ? 'psmsl-metric' : 'psmsl-rlr', { name, ext, bytes, sibling: async () => null });
}

test('only annual layout identifies the reference without a filename', () => {
  const sniff = name => meta[0].sniff(readFileSync(new URL('../samples/psmsl/' + name, import.meta.url)), 'untitled');
  assert.equal(sniff('annual.rlrdata'), true);
  assert.equal(sniff('monthly.rlrdata'), false);
  assert.equal(sniff('monthly.metdata'), false);
});

test('monthly RLR preserves calendar months, missing levels and interpolation', () => {
  const { view, also, facts } = read('monthly.rlrdata');
  assert.equal(view.kind, 'chart');
  const { x, y } = view.series[0];
  assert.equal(x.length, 24);
  assert.equal(x[12], 2001.0417);
  assert.equal(y[0], 6920);
  assert.ok(Number.isNaN(y[16]));
  const rows = also[0].view.sheets[0].rows;
  assert.deepEqual(rows[8], ['2000-08', 6907, null, '000', 'Interpolated']);
  assert.deepEqual(rows[17], ['2001-05', null, null, '000', 'Missing']);
  assert.equal(facts.Missing, 1);
  assert.equal(facts.Interpolated, 1);
});

test('annual RLR distinguishes an incomplete average from a missing year', () => {
  const { view, also } = read('annual.rlrdata');
  assert.equal(view.series[0].x[4], 1984);
  assert.deepEqual(also[0].view.sheets[0].rows[5], ['1984', 7004, 'Y', '000', 'Incomplete coverage']);
  assert.ok(Number.isNaN(view.series[0].y[7]));
});

test('Metric records keep signed heights and decode combined octal flags', () => {
  const { view, also } = read('monthly.metdata');
  assert.equal(view.series[0].y[0], -50);
  assert.deepEqual(also[0].view.sheets[0].rows[2], ['2010-02', -22, 0, '011', 'Use with caution · Mean tide level']);
});

test('sparse data falls back to a table, malformed and excessive records fail', () => {
  const parse = s => read('series.rlrdata', Buffer.from(s));
  assert.equal(parse('2000;-99999;N;000\r\n2001;42;Y;000').view.kind, 'table');
  assert.throws(() => read('series.metdata', Buffer.from('2000;42;Y;000')));
  for (const bad of ['', '2000;NaN;N;000', '2000;20;N;008', '2000.5000;20;0;000',
    '2001.1250;20;29;000', '2000;20;N;000\n2002;42;N;000', '2000;42;N;000\n'.repeat(12001)])
    assert.throws(() => parse(bad));
  assert.throws(() => read('large.rlrdata', Buffer.alloc(512 * 1024 + 1)));
});
