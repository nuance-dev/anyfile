import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/minefield/meta.ts';
import open from '../src/formats/minefield/open.ts';

const read = bytes => open('mbf', { bytes: Uint8Array.from(bytes) });

test('an unnamed rectangular board preserves the mine layout and every clue', () => {
  const b = readFileSync(new URL('../samples/minefield/terraces.mbf', import.meta.url));
  assert.equal(detect([{ family: 'minefield', meta: meta[0] }], 'board', b)[0].meta.id, 'mbf');
  const { view, facts } = read(b);
  assert.deepEqual(facts, { Size: '11 × 8', Mines: 14, Openings: 5, '3BV': 28 });
  const grid = Array.from({ length: 8 }, () => Array(11).fill('.'));
  const { svg } = view.pages[0];
  for (const [, x, y] of svg.matchAll(/<use href="#mine" x="(\d+)" y="(\d+)"/g))
    grid[Math.floor(y / 32)][Math.floor(x / 32)] = '*';
  for (const [, x, y, n] of svg.matchAll(/<text x="(\d+)" y="(\d+)"[^>]*>(\d)<\/text>/g))
    grid[Math.floor(y / 32)][Math.floor(x / 32)] = n;
  assert.deepEqual(grid.map(row => row.join('')), [
    '*2221.1*1..', '23**2.111..', '1*4*2.111..', '11211.1*111',
    '...1233211*', '1111***1122', '1*1134311*1', '111.1*1.111',
  ]);
});

test('a large opening is iterative and a 16-bit mine count is big endian', () => {
  assert.equal(read([255, 255, 0, 0]).facts['3BV'], 1);
  const b = [17, 17, 1, 32];
  for (let i = 0; i < 289; i++) if (i !== 144) b.push(i % 17, Math.floor(i / 17));
  const { view, facts } = read(b);
  assert.equal(facts.Mines, 288);
  assert.equal(facts['3BV'], 1);
  assert.match(view.pages[0].svg, />8<\/text>/);
});

test('rejects damaged headers, size mismatches, repeated and out-of-range coordinates', () => {
  for (const b of [[], [1, 2, 0], [0, 2, 0, 0], [1, 1, 0, 1, 0, 0],
    [5, 4, 0, 1, 0], [5, 4, 0, 0, 0], [5, 4, 0, 2, 3, 2, 3, 2],
    [5, 4, 0, 1, 5, 0], [5, 4, 0, 1, 0, 4], [255, 255, 255, 255]]) {
    assert.throws(() => read(b), /Invalid MBF/);
  }
});
