import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/dssat/meta.ts';
import open from '../src/formats/dssat/open.ts';

const sample = readFileSync(new URL('../samples/dssat/TEST2401.WTH', import.meta.url), 'utf8');
const header = '*WEATHER : Test\n@ INSI LAT LONG ELEV\nAB01 10 -55 11\n@DATE SRAD TMAX TMIN RAIN\n';
const read = text => open(meta[0].id, { name: 'data', ext: '', bytes: Buffer.from(text),
  sibling: () => assert.fail('Unexpected sibling access') });
const table = result => result.also.at(-1).view.sheets;

test('signature identifies station and daily fields without relying on the filename', () => {
  const sniff = s => meta[0].sniff(Buffer.from(s), 'data');
  assert.ok(sniff(sample));
  assert.ok(sniff('\ufeff' + header + '23001 12 9 2 0'));
  assert.ok(!sniff(header.replace('INSI', 'CODE')));
  assert.ok(!sniff(header.replace('TMIN', 'TAVG')));
  assert.ok(!sniff('*WEATHER DATA : A note'));
});

test('fixture links temperatures, rain and solar to daily values and the station', () => {
  const result = read(sample), { view, also, facts } = result;
  assert.equal(view.kind, 'chart');
  assert.equal(facts.Station, 'TEST');
  assert.equal(facts.Records, 14);
  assert.deepEqual(also.map(a => a.name), ['Rain', 'Solar', 'Readings']);
  const [low, high] = view.series;
  assert.deepEqual([low.x[5], low.y[5], high.y[5]], [59, 0.5, 10.2]);
  assert.equal(also[0].view.bars, true);
  assert.deepEqual([...also[0].view.series[0].y].slice(2, 6), [0, 7.2, 12.4, 1.2]);
  assert.equal(also[1].view.series[0].y[6], 13.7);
  const [daily, station] = table(result);
  assert.deepEqual(daily.rows[7], ['24-02-29', '24060', 13.7, 12.4, -1.7, 0, -2.3]);
  assert.deepEqual(station.rows[1], ['TEST', 30, 30, 400, 14.2, 12.6, 2, 10]);
});

test('short-year rollover, omitted days and explicit missing values remain distinct', () => {
  const result = read('\ufeff' + (header + '! Note\n99365 9 10 1 0\n00001 12 -99.0 0 0\n00004 8 4 -2 -99').replaceAll('\n', '\r\n'));
  assert.deepEqual([...result.view.series[1].x], [0, 1, 2, 4]);
  assert.deepEqual([...result.view.series[1].y], [10, NaN, NaN, 4]);
  assert.deepEqual([...result.also[0].view.series[0].y], [0, 0, NaN, NaN]);
  assert.equal(result.facts['Missing values'], 2);
  assert.equal(result.facts['Absent days'], 2);
  assert.deepEqual(table(result)[0].rows[2], ['00-01-01', '00001', 12, null, 0, 0]);
});

test('four-digit Gregorian years, sparse dates, extra fields and missing channels', () => {
  const result = read(header.trimEnd() + ' RHUM\n2000366 -99 -99 -99 5 71\n2100060 -99 -99 -99 0 45');
  assert.equal(result.view.bars, true);
  assert.equal(result.view.series[0].x.length, 3);
  assert.deepEqual(table(result)[0].rows[2], ['2100-03-01', '2100060', null, null, null, 0, 45]);
  assert.equal(table(result)[0].rows[0].at(-1), 'RHUM');
  assert.deepEqual(result.also.map(a => a.name), ['Readings']);
});

test('reject incomplete, ambiguous and inconsistent records', () => {
  const row = '24060 15 11 0 4';
  for (const bad of ['', '24000', '23366', '2100366', '24367', '2406X', '024060', '0000000'])
    assert.throws(() => read(header + bad + ' 10 8 1 0'));
  for (const bad of ['', '24060 9 2 0', '24060 1 2 0 0 5', '24060 -99 -99 -99 -99',
    '24060 NaN 2 0 0', '24060 -2 5 0 0', '24060 9 2 5 0', '24060 9 5 2 -1',
    '24060 1e300 2 0 0', '24060 E12 2 0 0', row + '\n' + row, row + '\n24059 12 4 1 0',
    row + '\n2024061 6 2 1 0', row + '\0']) assert.throws(() => read(header + bad));
  for (const bad of [header.replace('-55', '181'), header.replace('10', '-91'),
    header.replace('RAIN', 'RAIN RAIN'), header.replace('TMIN', 'TEMP'), header.replace('AB01', 'AB')])
    assert.throws(() => read(bad + row));
});

test('bound bytes, lines, fields, record count and table expansion before charting', () => {
  assert.throws(() => read(Buffer.alloc(8 * 1024 * 1024 + 1)), /too large/);
  assert.throws(() => read(header + '!'.repeat(1025)), /record size/);
  assert.throws(() => read(header + '\n'.repeat(60001)), /record size/);
  const extra = Array.from({ length: 28 }, (_, i) => ' C' + i);
  assert.throws(() => read(header.trimEnd() + extra.join('') + '\n24060 1 2 3 4'), /columns/);
  assert.throws(() => read(header + '24060 9 5 0 0\n'.repeat(50001)), /Too many/);
  assert.throws(() => read(header.trimEnd() + extra.slice(0, 27).join('') + '\n' + 'x\n'.repeat(19000)), /Too many/);
});
