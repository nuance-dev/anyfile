import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/nauty/meta.ts';
import open from '../src/formats/nauty/open.ts';

const read = (id, data) => open(id, { bytes: Buffer.from(data) });
const sample = (id, file) => read(id, readFileSync(new URL('../samples/nauty/' + file, import.meta.url)));
const rows = (result, page = 1) => result.also[0].view.sheets[0].rows.slice(1)
  .filter(([i]) => i === page).map(([, ...edge]) => edge);

test('recognises the three signatures without a filename and does not claim plain text', () => {
  const all = meta.map(meta => ({ meta, family: 'nauty' }));
  for (const [id, body] of [['graph6', 'A_'], ['digraph6', '&@_'], ['sparse6', ':C']]) {
    const bytes = Buffer.from('>>' + id + '<<' + body);
    assert.equal(detect(all, 'unknown', bytes)[0].meta.id, id);
    assert.equal(read(id, bytes).view.count, 1);
  }
  assert.deepEqual(detect(all, 'notes.txt', Buffer.from('Hello')), []);
});

test('graph6 traverses the upper triangle by column, including the last vertex', () => {
  const g = sample('graph6', 'bridges.g6');
  assert.deepEqual(rows(g), [[0,1,1],[0,2,1],[1,2,1],[2,3,1],[3,4,1],[4,5,1],[4,6,1],[5,6,1],[0,7,1]]);
  const { svg } = g.page(0);
  assert.equal(svg.match(/<circle /g).length, 8);
  assert.equal(svg.match(/ Q/g).length, 9);
  assert.match(svg, /Adjacency matrix/);
  assert.equal(read('graph6', 'A_\r\nA?').view.count, 2);
});

test('digraph6 keeps reciprocal arcs, a loop and a one-way shortcut distinct', () => {
  const g = sample('digraph6', 'relay.d6');
  assert.deepEqual(rows(g), [[0,1,1],[1,0,1],[1,2,1],[1,4,1],[2,3,1],[3,3,1],[3,4,1],[4,5,1],[5,0,1]]);
  const { svg } = g.page(0);
  assert.equal(svg.match(/<path transform=/g).length, 8);
  assert.match(svg, /9 arcs/);
  assert.match(svg, /Rows: source/);
});

test('sparse6 applies a symmetric difference, then resets order and handles multiplicity', () => {
  const g = sample('sparse6', 'switch.s6');
  assert.equal(g.view.count, 3);
  assert.deepEqual(rows(g, 1), [[0,1,1],[1,2,1],[2,6,1],[5,6,1]]);
  assert.deepEqual(rows(g, 2), [[0,1,1],[2,6,1],[5,6,1],[2,3,1],[6,7,1]]);
  assert.deepEqual(rows(g, 3), [[0,1,2],[1,3,1],[3,3,1]]);
  assert.match(g.page(2).svg, /5 vertices · 4 edges/);
  assert.equal(g.page(2).svg.match(/<circle /g).length, 5);
  assert.deepEqual(rows(read('sparse6', ':C\n;'), 2), []);
});

test('sparse6 padding on powers of two cannot invent or hide a loop', () => {
  assert.deepEqual(rows(read('sparse6', ':AF')), [[0,0,1]]);
  assert.deepEqual(rows(read('sparse6', ':AN')), [[0,0,1],[1,1,1]]);
  assert.deepEqual(rows(read('sparse6', ':GwF')), [[0,6,1]]);
  assert.deepEqual(rows(read('sparse6', ':GwN')), [[0,6,1],[7,7,1]]);
});

test('extended orders, empty graphs and matrix-only views', () => {
  const g = read('graph6', '~??~' + '?'.repeat(326));
  assert.match(g.page(0).svg, /63 vertices · 0 edges/);
  assert.doesNotMatch(g.page(0).svg, /<circle|NaN|Infinity/);
  assert.match(read('graph6', '?').page(0).svg, /Empty graph/);
  assert.match(read('sparse6', ':~?C?').page(0).svg, /256 vertices/);
});

test('rejects truncated or mismatched data, invalid padding, bad deltas and hostile counts', () => {
  for (const body of ['', '>>graph6<<', '>>digraph6<<&@_', 'A', 'A@', 'A??', '~?', '~???', '~~??????', 'A\xff', 'A_\n!']) {
    assert.throws(() => read('graph6', body));
  }
  for (const body of [';', ':', ':B~', ':~?C@', ':D_JC~\n;', ':C\n;??']) assert.throws(() => read('sparse6', body));
  for (const body of ['@_', '&@', '&@a', '&?~']) assert.throws(() => read('digraph6', body));
  assert.deepEqual(read('graph6', '?\n'.repeat(1030)).facts, { Graphs: 1030, Shown: 'The first 1,024', Edges: 0 });
  assert.throws(() => read('sparse6', ':A' + '?'.repeat(22000)), /edges/);
  assert.throws(() => read('graph6', Buffer.alloc((4 << 20) + 1)), /4 MiB/);
});
