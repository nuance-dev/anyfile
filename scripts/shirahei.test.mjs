import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import boards from '../src/formats/boards-kicad/meta.ts';
import meta from '../src/formats/shirahei/meta.ts';
import open from '../src/formats/shirahei/open.ts';

const sample = readFileSync(new URL('../samples/shirahei/skip.sts', import.meta.url));
const read = bytes => open('shirahei', { bytes, sibling: () => assert.fail('External file requested') });

test('recognises renamed sheets and leaves Gerber .sts films to the board reader', () => {
  const all = [...boards, ...meta].map(meta => ({ meta, family: meta.id }));
  assert.equal(detect(all, 'unknown', sample)[0].meta.id, 'shirahei');
  const film = Buffer.from('%FSLAX24Y24*%\n%MOMM*%\nM02*');
  assert.equal(detect(all, 'board.sts', film)[0].meta.id, 'gerber');
  assert.throws(() => read(film));
});

test('renders both water contacts, holds and empty cells in frame order', () => {
  const { facts, page } = read(sample);
  assert.deepEqual(facts, { Frames: 24, Layers: 4 });
  const { html } = page(0);
  assert.match(html, /Stone.*Splash.*Ripples.*Glint/);
  const rows = html.split('<tbody>')[1].split('<tr>').slice(1).map(row =>
    Array.from(row.matchAll(/<td[^>]*>([^<]*)<\/td>/g), m => m[1]));
  assert.equal(rows.length, 24);
  assert.ok(rows.every(row => row.length === 4));
  assert.deepEqual(rows[5], ['4', '1', '1', '×']);
  assert.deepEqual(rows[14], ['11', '6', '4', '×']);
  assert.deepEqual(rows[23], ['×', '×', '│', '×']);
});

test('preserves high bytes, horizontal page order, cross-page holds and safe layer labels', () => {
  const names = [Buffer.from([0x89, 0x65]), Buffer.from('光'), Buffer.from('"><img>&'), ...Array(4).fill(Buffer.alloc(0))];
  const frames = 257, grid = Buffer.alloc(23 + frames * names.length * 2);
  sample.copy(grid, 0, 0, 18);
  grid[18] = names.length;
  grid.writeUInt16LE(frames, 19);
  grid.writeUInt16LE(65535, 23 + 2 * 23);
  grid.writeUInt16LE(65535, 23 + 2 * 24);
  grid.writeUInt16LE(300, grid.length - 2);
  const { view, page } = read(Buffer.concat([grid, ...names.flatMap(n => [Buffer.of(n.length), n])]));
  assert.equal(view.count, 22);
  assert.match(page(0).html, /影.*光.*&quot;&gt;&lt;img&gt;&amp;/);
  assert.doesNotMatch(page(0).html, /<img/);
  assert.match(page(1).html, /Layer 7/);
  assert.match(page(2).html, /Frames 25–48.*↑ 65535/s);
  assert.match(page(21).html, /Frames 241–257.*>300<.*Layers 7–7/s);
  for (const i of [-1, 0.5, 22, NaN]) assert.throws(() => page(i));
});

test('rejects truncations, corrupt dimensions, malformed labels and overlarge page counts', () => {
  for (let i = 0; i < sample.length; i++) assert.throws(() => read(sample.subarray(0, i)));
  for (const [at, value] of [[0, 0], [1, 0], [18, 0], [19, 0], [20, 255], [21, 1], [215, 255], [216, 255]]) {
    const bad = Buffer.from(sample);
    bad[at] = value;
    assert.throws(() => read(bad));
  }
  assert.throws(() => read(Buffer.concat([sample, Buffer.of(0)])));
  const huge = Buffer.alloc(23 + 7 * (65535 * 2 + 1));
  sample.copy(huge, 0, 0, 18);
  huge[18] = 7;
  huge.writeUInt16LE(65535, 19);
  assert.throws(() => read(huge), /Too many pages/);
});
