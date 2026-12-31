import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import formats from '../src/formats/witsml-mudlog/meta.ts';
import open from '../src/formats/witsml-mudlog/open.ts';

const [meta] = formats;
const sample = name => readFileSync(new URL('../samples/witsml-mudlog/' + name + '.xml', import.meta.url), 'utf8');
const delta = sample('delta'), core = sample('core');
const read = s => open(meta.id, { bytes: Buffer.from(s) });
const rows = o => o.also[0].view.sheets[0].rows.slice(1);
const bands = svg => [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="(#[\da-f]+)"/g)]
  .filter(m => +m[1] >= 130).map(m => m.slice(1, 5).map(Number));

test('recognizes the WITSML root with or without a prefix, declines unrelated XML', () => {
  for (const s of [core, delta]) assert.ok(meta.sniff(Buffer.from(s), 'untitled'));
  for (const s of [core.replace('xmlns:w', 'xmlns:f'), delta.replace('1series', '2series'),
    delta.replace('1.4.1.1', '2.0'), '<outer>' + delta + '</outer>', '<!--' + delta + '--><other/>']) {
    assert.equal(meta.sniff(Buffer.from(s), 'log.xml'), false);
    assert.throws(() => read(s));
  }
  assert.throws(() => read(delta.replace(/<geologyInterval[\s\S]*<\/geologyInterval>/, '')), /No usable/);
});

test('plots measured depth, a one-metre gap and unscaled mixtures, separating interpretation', () => {
  const o = read(delta);
  assert.equal(o.view.kind, 'pages');
  assert.equal(o.view.pages.length, 2);
  assert.equal(o.facts.Intervals, 6);
  const [cuttings, interpreted] = o.view.pages;
  const b = bands(cuttings.svg);
  assert.deepEqual(b.slice(0, 3), [[130, 124, 230, 72], [130, 124, 184, 72], [314, 124, 46, 72]]);
  assert.equal(b[9][1] - (b[5][1] + b[5][3]), 48);
  assert.match(cuttings.svg, /mudstone 25%/);
  assert.doesNotMatch(cuttings.svg, /Amber Beds/);
  assert.match(interpreted.svg, /formation Amber Beds/);
  assert.deepEqual(rows(o)[0].slice(2, 9), ['Cuttings & contacts', 'cuttings', 32, 33.5, 'm', '', 'sandstone 80% — Fine, rounded grains · siltstone 20%']);
});

test('sorts feet and leaves the unreported quarter unpainted', () => {
  const o = read(core);
  assert.deepEqual(rows(o).map(r => r.slice(4, 7)), [[99, 101, 'ft'], [101, 104, 'ft']]);
  assert.deepEqual(bands(o.view.pages[0].svg).at(-1), [130, 268, 172.5, 216]);
  assert.equal(rows(o)[1][10], 'Angular fractures');
});

test('separates overlapping intervals, log objects, units and datums', () => {
  for (const s of [core.replace('>101</w:mdTop>', '>100</w:mdTop>'),
    core.replace('uom="ft"', 'uom="m"').replace('uom="ft">104', 'uom="m">104'),
    core.replace(/uom="ft"(?=>(101<\/w:mdTop|104<))/g, 'uom="ft" datum="RT"')]) {
    assert.equal(read(s).view.pages.length, 2);
  }
  const another = core.match(/<w:mudLog [\s\S]*?<\/w:mudLog>/)[0].replace('Terrace', 'Crest');
  const o = read(core.replace('</w:mudLogs>', another + '</w:mudLogs>'));
  assert.equal(o.view.pages.length, 2);
  assert.equal(rows(o)[2][0], 'Crest');
});

test('omits invalid measured ranges and reports conflicting proportions', () => {
  for (const s of [core.replace('>104<', '>99<'), core.replace('>104<', '> <'), core.replace('>104<', '>1e999<'),
    core.replace('uom="ft"', 'uom="m"'), core.replace('uom="ft"', 'uom="ft" datum="KB"')]) {
    const o = read(s);
    assert.equal(o.facts['Intervals omitted'], 1);
    assert.equal(o.facts.Intervals, 1);
  }
  const o = read(core.replace('>75<', '>151<'));
  assert.equal(o.facts['Invalid rock proportions'], 1);
  assert.equal(bands(o.view.pages[0].svg).length, 3);
});

test('escapes labels and ignores foreign elements without executing or fetching anything', () => {
  const o = read(core.replace('Angular fractures', '&lt;script&gt;alert(1)&lt;/script&gt;')
    .replace('<w:mdTop', '<foreign:mdTop xmlns:foreign="urn:test" uom="ft">12</foreign:mdTop><w:mdTop'));
  assert.equal(rows(o)[1][4], 101);
  assert.match(o.view.pages[0].svg, /&lt;script&gt;/);
  assert.doesNotMatch(o.view.pages[0].svg, /<script/);
});

test('rejects DTDs, truncation, excess nesting, large trees and oversized files', () => {
  assert.throws(() => read('<!DOCTYPE mudLogs>' + core), /declaration/);
  assert.throws(() => read(core.slice(0, -12)), /incomplete/);
  assert.throws(() => read(core.replace('Terrace', '<w:a>'.repeat(50) + '</w:a>'.repeat(50))), /nesting/);
  assert.throws(() => read('<a/>'.repeat(180001)), /fields/);
  assert.throws(() => read(' '.repeat(8 * 1024 * 1024 + 1)), /too large/);
});

test('bounds output even for many overlapping intervals in a small file', () => {
  const interval = core.match(/<w:geologyInterval [\s\S]*?<\/w:geologyInterval>/)[0];
  assert.throws(() => read(core.replace(interval, interval.repeat(601))), /Too many mud log pages/);
});
