// Run with node --test scripts/spectra.test.mjs. The fixtures are original CC0 scans.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import open from '../src/formats/spectra/open.ts';

const source = name => readFileSync(new URL('../samples/spectra/' + name, import.meta.url), 'utf8');
const read = (id, name, text = source(name)) => open(id, { name, ext: name.split('.').pop(), bytes: new TextEncoder().encode(text) });

test('XDI uses column zero as a monitor and leaves missing readings in place', async () => {
  const { view, also } = await read('xdi', 'monitor-first.xdi');
  assert.equal(view.x, 'Energy (keV)');
  assert.equal(view.y, 'Absorption');
  assert.deepEqual([...view.series[0].x], [7.10, 7.11, 7.12, 7.13, 7.14]);
  assert.deepEqual([...view.series[0].y], [Math.log(2), NaN, NaN, Math.log(4), Math.log(8)]);
  const rows = also[0].view.sheets[0].rows;
  assert.deepEqual(rows[0], ['i0', 'energy keV', 'itrans', 'iref']);
  assert.deepEqual(rows[2], [80, 7.11, null, 15]);
  assert.deepEqual(rows[3], [80, 7.12, 0, 16]);
});

test('SPEC retains the last detector when the first row lacks its monitor', async () => {
  const name = 'detector-gaps.spec', { view } = await read('spec-scan', name, source(name).split('#S 3')[0]);
  assert.equal(view.x, 'angle');
  assert.equal(view.y, 'Net & dark');
  assert.deepEqual([...view.series[0].x], [4, 3, 2, 1, 0]);
  assert.deepEqual([...view.series[0].y], [12, 42, NaN, 15, 17]);
});

test('SPEC pages keep acquisition order, both axis labels and a break in the trace', async () => {
  const { view, page } = await read('spec-scan', 'detector-gaps.spec');
  assert.equal(view.count, 5);
  const pages = await Promise.all(Array.from({ length: 5 }, (_, i) => page(i)));
  assert.deepEqual(pages.map(p => p.name.split(' ')[0]), ['8', '3', '7', '4', '1']);
  const svg = pages[0].svg;
  assert.match(svg, />angle<\/text>/);
  assert.match(svg, />Net &amp; dark<\/text>/);
  assert.doesNotMatch(svg, /NaN|Infinity/);
  assert.match(svg, /<path d="M[\d. ]+L[\d. ]+M[\d. ]+L[\d. ]+"/);
});

test('AnIML preserves detector order and units around a descending independent series', async () => {
  const { view } = await read('animl', 'paired-detectors.animl');
  assert.equal(view.x, 'Wavelength (nm)');
  assert.equal(view.y, 'mV');
  assert.deepEqual(view.series.map(s => s.name), ['West', 'East']);
  for (const s of view.series) assert.deepEqual([...s.x], [620, 615, 610, 605, 600]);
  assert.deepEqual(view.series.map(s => [...s.y]), [[3, 1, NaN, 0, 4], [5, 0, 2, 9, 1]]);
});

test('XDI keeps a measured absorption in column zero and blanks in delimited rows', async () => {
  const text = '# XDI/1.0\n# Column.1: mutrans\n# Column.2: energy eV\n# Column.3: i0\n0,10,45\n,11,2\n0.4,12,67';
  const { view, also } = await read('xdi', 'direct.xdi', text);
  assert.deepEqual([...view.series[0].x], [10, 11, 12]);
  assert.deepEqual([...view.series[0].y], [0, NaN, 0.4]);
  assert.deepEqual(also[0].view.sheets[0].rows[2], [null, 11, 2]);
});

test('AnIML labels mixed units per detector without inventing zero for an empty value', async () => {
  const name = 'paired-detectors.animl';
  const text = source(name).replace('label="mV"', 'label="nA"').replace('<D>NaN</D>', '<D/>');
  const { view } = await read('animl', name, text);
  assert.equal(view.y, '');
  assert.deepEqual(view.series.map(s => s.name), ['West (nA)', 'East (mV)']);
  assert.deepEqual([...view.series[0].y], [3, 1, NaN, 0, 4]);
});

test('oversized scan dimensions fail without expanding the declared arrays', async () => {
  const spec = 'detector-gaps.spec', animl = 'paired-detectors.animl';
  await assert.rejects(read('spec-scan', spec, source(spec).replace('#N 3', '#N 999999999')), /damaged/);
  await assert.rejects(read('animl', animl, source(animl).replace('length="5"', 'length="999999999"')), /damaged/);
});

test('XDI fluorescence keeps a truncated row and a zero monitor as gaps', async () => {
  const text = '# XDI/1.0\n# Column.1: ifluor\n# Column.2: i0\n# Column.3: energy eV\n2 10 11\n5 0 12\n6\n0 10 14';
  const { view } = await read('xdi', 'fluorescence.xdi', text);
  assert.equal(view.y, 'Fluorescence');
  assert.deepEqual([...view.series[0].x], [11, 12, NaN, 14]);
  assert.deepEqual([...view.series[0].y], [0.2, NaN, NaN, 0]);
});
