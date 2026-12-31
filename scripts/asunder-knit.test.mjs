import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { zipSync } from 'fflate';
import formats from '../src/formats/asunder-knit/meta.ts';
import open from '../src/formats/asunder-knit/open.ts';

const [meta] = formats;
const sample = readFileSync(new URL('../samples/asunder-knit/first-light.knit', import.meta.url));
const data = JSON.parse(sample);
const encode = value => Buffer.from(JSON.stringify(value));
const read = bytes => open(meta.id, { bytes });
const chart = changes => read(encode({ ...data, ...changes }));
const zip = (value, level = 6) => zipSync({
  'manifest.json': encode({ version: '1.0.0', plugins: ['KNIT_CHART_STATE'] }),
  'document.json': encode({ KNIT_CHART_STATE: { pluginName: 'KNIT_CHART_STATE', version: '1.0.0', data: value } }),
}, { level });

test('counts the original motif from cells, with separate stitch and yarn keys', async () => {
  assert.equal(meta.sniff(sample, 'untitled'), true);
  const { view, facts, also } = await read(sample);
  assert.equal(view.kind, 'pages');
  assert.equal(facts.Stitches, 414);
  assert.deepEqual(also[0].view.sheets[0].rows.slice(1), [['∨', 'knit', 345], ['−', 'purl', 69]]);
  assert.deepEqual(also[0].view.sheets[1].rows.slice(1).map(row => row[2]), [155, 64, 179, 16]);
  assert.equal(view.pages[0].svg.match(/fill="#ffb74b"/g).length, 17); // sun and one key swatch
});

test('puts row zero at the bottom, trims trailing blanks and spans a cable once', async () => {
  const { facts, view } = await chart({ rows: [
    [{ s: '1/1 LC' }, { c: [0, 0] }, {}, {}],
    [{}, { s: 'purl', y: 'g' }],
  ] });
  assert.equal(facts.Columns, 2);
  assert.equal(facts.Stitches, 2);
  const { svg } = view.pages[0];
  assert.match(svg, /x="48" y="118" width="52" height="26" fill="#193558"/);
  assert.match(svg, /x="74" y="92" width="26" height="26" fill="#ffb74b"/);
  assert.match(svg, />1\/1 LC</);
});

test('reads stored and compressed plugin charts without claiming unrelated archives', async () => {
  const plain = await read(sample);
  assert.equal(meta.sniff(zip(data, 0), 'untitled'), true);
  for (const level of [0, 6]) assert.deepEqual(await read(zip(data, level)), plain);
  const other = zipSync({ 'manifest.json': encode({}), 'document.json': encode(data) });
  assert.equal(meta.sniff(other, 'untitled'), false);
  assert.equal(meta.sniff(encode({ rows: [[{}]] }), 'untitled'), false);
  await assert.rejects(read(other));
  await assert.rejects(read(zip(data).slice(0, -12)));
});

test('escapes labels, leaves repeat groups unexpanded and ignores embedded thumbnails', async () => {
  const { view, facts } = await chart({ meta: { title: 'A & <B>' }, rows: [[{ s: '<script>' }]],
    repeatGroups: [{ repeatCount: 1e10 }], thumbnail: '<image/>' });
  assert.match(view.pages[0].svg, /A &amp; &lt;B&gt;/);
  assert.match(view.pages[0].svg, /&lt;script&gt;/);
  assert.doesNotMatch(view.pages[0].svg, /<script|<image/);
  assert.match(facts.Repeats, /not shown/);
  assert.equal(facts.Stitches, 1);
});

test('rejects broken references, invalid modes, unsafe colours and oversized grids', async () => {
  for (const changes of [
    { version: 6 }, { knittingMode: 'round' }, { roundForm: 'tube' }, { castOnWidth: 0 },
    { rows: [[{}, {}]] }, { rows: [[{ s: 'knit', y: 'missing' }]] },
    { rows: [[{ c: [1, 0] }]] }, { rows: [[{ s: '1/1 LC' }, { c: [0, 1] }]] },
    { rows: [[{ s: '1/1 LC' }, {}, { c: [0, 0] }]] },
    { yarns: [{ id: 'a', color: 'url(external)' }] }, { rows: [Array(513).fill({})] },
    { rows: Array(201).fill(Array(200).fill({})) },
  ]) await assert.rejects(chart(changes));
  await assert.rejects(read(zip({ ...data, thumbnail: 'x'.repeat(4 << 20) })));
  await assert.rejects(read(Buffer.alloc((8 << 20) + 1)));
});
