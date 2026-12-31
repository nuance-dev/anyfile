import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/saocolor/meta.ts';
import open from '../src/formats/saocolor/open.ts';

const fixture = name => readFileSync(new URL(`../samples/saocolor/${name}.sao`, import.meta.url), 'utf8');
const channels = fixture('channels');
const read = text => open('sao-colours', { bytes: Buffer.from(text) });

test('detects a renamed table with comments, but not a generic RGB listing', () => {
  const find = text => detect([{ family: 'saocolor', meta: meta[0] }], 'untitled', Buffer.from(text));
  assert.equal(find(channels)[0].meta.id, 'sao-colours');
  assert.equal(find(channels.slice(channels.indexOf('RED:'))).length, 0);
  assert.equal(find('# SAOimage color table\nPSEUDOCOLOR\n').length, 0);
});

test('the rendered ramp and colour table interpolate each channel on its own grid', () => {
  const { view, also, facts } = read(channels);
  assert.equal(view.kind, 'boards');
  const svg = view.boards[0].svg;
  const rows = [
    [0, '#0000ff', 0, 0, 255], [.25, '#40ff80', 64, 255, 128], [.5, '#80ff00', 128, 255, 0],
    [.75, '#bfff80', 191, 255, 128], [1, '#ff00ff', 255, 0, 255],
  ];
  assert.match(svg, /fill="url\(#ramp\)"/);
  assert.deepEqual([...svg.matchAll(/<stop offset="([^"]+)" stop-color="([^"]+)"/g)].map(m => [+m[1], m[2]]),
    rows.map(row => row.slice(0, 2)));
  assert.equal(svg.match(/<polyline /g).length, 3);
  assert.equal(facts['Control points'], 9);
  assert.deepEqual(also[0].view.sheets[0].rows.slice(1), rows);
  assert.deepEqual(also[0].view.sheets[1].rows.slice(-3), [['Blue', 0, 1], ['Blue', .5, 0], ['Blue', 1, 1]]);
});

test('preserves uneven and wrapped points, ignores comments and never embeds their text', () => {
  const original = read(fixture('estuary'));
  const { view, also } = read('\ufeff# <script>\r\n' + fixture('estuary').replace('0.28', '2.8e-1').replaceAll('\n', '\r\n'));
  assert.deepEqual(view, original.view);
  assert.doesNotMatch(view.boards[0].svg, /script/);
  const [colours, points] = also[0].view.sheets;
  assert.deepEqual(colours.rows[5], [.5, '#29a1a8', 41, 161, 168]);
  assert.deepEqual(points.rows.at(-2), ['Blue', .8, .31]);
  assert.equal(points.rows.length, 15);
});

test('rejects incomplete, non-monotone, non-finite and out-of-range channels', () => {
  for (const bad of ['(0,1)', '(0,0)(1,0)', '(0.9,0)(0.7,0)', '(0.2,NaN)', '(.5,1e999)', '(.5,-.1)', '(1.01,0)', '(.5,1.2)'])
    assert.throws(() => read(channels.replace('(0.5,0)', bad)));
  for (const bad of ['PSEUDOCOLOR', channels.replace('GREEN:', 'RED:'), channels.split('BLUE:')[0],
    channels.replace('(0,0)', '(.1,0)'), channels.trim().slice(0, -1), channels + 'extra'])
    assert.throws(() => read(bad));
});

test('bounds the input and the number of control points per channel', () => {
  assert.throws(() => read('#'.repeat(1024 * 1024 + 1)), /1 MiB/);
  const dense = Array.from({ length: 4097 }, (_, i) => `(${i / 4096},0)`).join('');
  assert.throws(() => read(channels.replace('(0,0) (1,1)', dense)), /Too many/);
});
