import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/dssat-filet/meta.ts';
import open from '../src/formats/dssat-filet/open.ts';
import retro from '../src/formats/disks-retro/meta.ts';

const fixture = file => readFileSync(new URL('../samples/' + file, import.meta.url));
const wheat = fixture('dssat-filet/DEMO2401.WHT'), maize = fixture('dssat-filet/DEMO2302.MZT');
const title = '*EXP.DATA (T): DEMO2401WH Test\n', header = '@TRNO  DATE  SW1D  LAID\n';
const read = bytes => open(meta[0].id, { name: 'data', ext: '', bytes: Buffer.from(bytes), sibling: assert.fail });

test('FileT survives a rename without claiming Sharp tapes, summary or management files', () => {
  const entries = [...retro, ...meta].map(meta => ({ family: 'test', meta }));
  const top = (name, bytes) => detect(entries, name, bytes)[0]?.meta.id;
  assert.equal(top('untitled', wheat), 'dssat-filet');
  assert.equal(top('field.mzt', maize), 'dssat-filet');
  const tape = fixture('disks-retro/hello-mz.mzf');
  assert.equal(top('binary.mzt', tape), 'mzf');
  assert.throws(() => read(tape));
  for (const bad of [title, header, title.replace('(T)', '(A)') + header, '*EXP.DETAILS: TEST\n' + header]) {
    assert.equal(meta[0].sniff(Buffer.from(bad), 'bad.wht'), false);
    assert.throws(() => read(bad));
  }
});

test('wheat comparisons share the time origin and keep missing layer measurements as gaps', () => {
  const { view, also, facts } = read(wheat);
  assert.equal(view.kind, 'chart');
  assert.match(view.y, /SW1D.*cm³\/cm³/);
  assert.deepEqual(view.series.map(s => s.name), ['Treatment 1', 'Treatment 2']);
  assert.deepEqual([...view.series[1].x], [0, 7, 15, 28, 34, 43, 50, 62, 68]);
  assert.deepEqual(view.series.map(s => s.y[3]), [.186, .304]);
  assert.equal(facts.Measurements, 53);
  assert.equal(facts.Missing, 1);
  const [table, layer, leaf] = also;
  assert.deepEqual(table.view.sheets[0].rows[5], [1, '24146', '2024-05-25', 34, .24, null, 2.26]);
  assert.ok(Number.isNaN(layer.view.series[0].y[4]));
  assert.equal(leaf.view.series[1].y[6], 4.63);
});

test('maize biomass crosses New Year in elapsed days and uses dry mass units', () => {
  const { view, also } = read(maize);
  assert.match(view.y, /CWAD.*kg\/ha/);
  assert.equal(view.series[0].y[7], 12310);
  assert.deepEqual([...view.series[0].x], [0, 14, 29, 42, 60, 79, 93, 111]);
  assert.equal(also[0].view.sheets[0].rows[4][2], '2024-01-05');
});

test('fixed fields preserve blanks and adjoining full values, including zero', () => {
  const source = title + header + '    2 24366.12345  1.25\n    2 24001          0.\n    2 24002  .200   -99';
  const { view, also } = read('\uFEFF' + source.replaceAll('\n', '\r\n'));
  assert.deepEqual([...view.series[0].y], [NaN, .2, .12345]);
  const rows = also[0].view.sheets[0].rows;
  assert.deepEqual(rows[1].slice(-2), [null, 0]);
  assert.equal(rows[3][2], '2024-12-31');
});

test('single dates and repeated treatment dates remain individual rows', () => {
  const record = title + header + '1 00001 .2 0\n';
  assert.equal(read(record).view.kind, 'table');
  const { view, facts } = read(record + '1 00001 .3 1\n1 00002 .4 2');
  assert.equal(view.sheets[0].rows.length, 4);
  assert.equal(view.sheets[0].rows[1][2], '2000-01-01');
  assert.match(facts.Charts, /repeated/);
});

test('rejects missing content, malformed columns, invalid days, non-decimals and oversized input', () => {
  for (const bad of ['', '1 23000 1 2', '1 23366 1 2', '0 24001 1 2', '1 24001 -99 -99',
    '1 24001 .2', '1 24001 2 3 4', '1 24001 NaN 1', '1 24001 0x10 1', '1 24001 1e999 1',
    '1 24001 1 2\n@TRNO DATE LAID SW1D\n1 24002 3 4', '1 24001 1 2\n' + '!'.repeat(1025),
    '1 24001 1 2\n'.repeat(12001), Array.from({ length: 129 }, (_, i) => (i + 1) + ' 24001 .1 1').join('\n')])
    assert.throws(() => read(title + header + bad));
  assert.throws(() => read(title + '@TRNO DATE LAID LAID\n1 24001 1 2'));
  assert.throws(() => read(Buffer.alloc(2 * 1024 * 1024 + 1)));
});
