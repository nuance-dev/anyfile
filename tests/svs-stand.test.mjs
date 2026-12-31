import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detect } from '../src/core/detect.ts';
import slides from '../src/formats/microscopy/meta.ts';
import meta from '../src/formats/svs-stand/meta.ts';
import open from '../src/formats/svs-stand/open.ts';

const sample = name => readFileSync(new URL('../samples/' + name, import.meta.url));
const meadow = sample('svs-stand/meadow.svs').toString();
const grove = sample('svs-stand/grove.svs').toString();
const read = text => open('svs-stand', { bytes: Buffer.from(text), sibling: () => assert.fail('External read') });
const first = meadow.split('\n').find(line => line.startsWith('ACMA'));

test('distinguish tree lists from whole slides, generic plots and indices', () => {
  const all = [...slides, ...meta].map(meta => ({ meta, family: meta.id }));
  for (const text of [meadow, grove]) {
    assert.equal(detect(all, 'unknown', Buffer.from(text))[0].meta.id, 'svs-stand');
  }
  const slide = sample('microscopy/tissue.svs').subarray(0, 65536);
  assert.equal(detect(all, 'tissue.svs', slide)[0].meta.id, 'svs');
  assert.equal(meta[0].sniff(slide), false);
  for (const header of ['#PLOTSIZE 10 10\n#UNITS METRIC', '#TREELISTINDEX\n"Trial" "plot.svs"']) {
    assert.equal(meta[0].sniff(Buffer.from(header)), false);
    assert.throws(() => read(header));
  }
});

test('plot fixed-width species codes, coordinates and all four crown radii', () => {
  const { view, facts, also } = read(meadow.replaceAll('\n', '\r\n'));
  assert.equal(view.kind, 'map');
  assert.equal(view.projected, true);
  assert.deepEqual([facts.Plants, facts.Species, facts.Crowns], [13, 3, 11]);
  const stem = view.features.find(f => f.name === 'ACMA · 001');
  assert.deepEqual(stem.coords, [[[3, 32]]]);
  const ring = view.features.find(f => f.type === 'polygon').coords[0];
  assert.deepEqual(ring.filter((_, i) => i % 12 === 0), [[3, 36], [9, 32], [3, 29], [-2, 32], [3, 36]]);
  assert.equal(view.features.filter(f => f.type === 'point').length, 13);
  assert.equal(view.features.filter(f => f.type === 'polygon').length, 11);
  assert.deepEqual(view.features.at(-1).coords[0], [[-5, 10], [43, 10], [43, 40], [-5, 40], [-5, 10]]);
  const { rows } = also[0].view.sheets[0];
  assert.equal(rows.length, 14);
  assert.deepEqual(rows[1], ['ACMA', '001', 'Standing', 3, 32, 0, 16, 32, 4, 6, 3, 5, .65, .6, .5, .55, 0, 0, 0, 0, 0, 1, 1, 3]);
  assert.deepEqual(rows[0].slice(6, 8), ['Height (m)', 'DBH (cm)']);
});

test('draw ground features, stumps and down material on the same axes', () => {
  const { features } = read(meadow).view;
  assert.deepEqual(features[0].coords[0], [[12, 10], [23, 40]]);
  assert.deepEqual(features[2].coords[0][12], [36, 24]);
  assert.deepEqual(features[3].coords[0][2], [9, 16]);
  assert.deepEqual(features.filter(f => f.props?.ID === '012').map(f => f.type), ['point']);
  assert.deepEqual(features.find(f => f.type === 'line' && f.props?.ID === '013').coords[0], [[32, 12], [32, 17]]);
});

test('original records keep numeric species codes as text and use English dimensions', () => {
  const { also, view } = read(grove);
  const { rows } = also[0].view.sheets[0];
  assert.deepEqual(rows[0].slice(6, 8), ['Height (ft)', 'DBH (in)']);
  assert.deepEqual(rows[1].slice(0, 8), ['202', null, 'Standing', 118, 223, 1.5, 58, 14]);
  assert.equal(rows[1][16], null);
  assert.equal(view.features[0].color, view.features[2].color);
  assert.notEqual(view.features[0].color, view.features[4].color);
});

test('report omissions without guessing crown placement or opening linked files', () => {
  const { facts, view } = read('#GROUNDFILE unused.grd\n#TREEFORM unused.def\n' + meadow.replace('32 16 0 0', '32 16 4 0'));
  assert.match(facts.Omitted, /external resources/);
  assert.match(facts.Omitted, /leaning/);
  assert.deepEqual(view.features.filter(f => f.props?.ID === '001').map(f => f.type), ['point']);
});

test('reject malformed rows, invalid dimensions, misplaced directives and oversized inputs', () => {
  for (const bad of [first.slice(0, -2), first.replace('32 16', 'NaN 16'), first.replace('32 16', '32 1e999'),
    first.replace('4 0.65', '-4 0.65'), first.replace('4 0.65', '4 1.1'), first.replace('ACMA', '<img>')]) {
    assert.throws(() => read(meadow.replace(first, bad)));
  }
  for (const bad of ['#FORMAT 3\n' + meadow, meadow + '#UNITS ENGLISH', '#CIRCLE 1 1 -1\n' + meadow,
    ';'.repeat(2049), ' '.repeat(4194305), '#LINE 0 0 1 1\n'.repeat(513) + meadow,
    '#FORMAT 2\n' + (first.replace(' 0 0 1 ', ' 0 0 2 ') + '\n').repeat(12001)]) assert.throws(() => read(bad));
});
