import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Xml } from '../src/core/bytes.ts';
import { detect } from '../src/core/detect.ts';
import adacad from '../src/formats/adacad/meta.ts';
import open from '../src/formats/adacad/open.ts';
import code from '../src/formats/code-a/meta.ts';
import source from '../src/formats/code-a/open.ts';

const sample = (name = 'inlet') => JSON.parse(readFileSync(`samples/adacad/${name}.ada`, 'utf8'));
const bytes = file => Buffer.from(JSON.stringify(file));
const read = file => open('adacad', { bytes: bytes(file) });
const groups = page => Object.fromEntries(Xml.parse(page.svg).all('g').map(g => [g.find('title').text, g.all('path')]));
// Recover the marked cells from the output, independently of the page offsets.
const marks = paths => {
  const step = Number(paths[0].attr.d.match(/M(\d+) 0v\d+M(\d+) 0/)[2]);
  return [...paths[1].attr.d.matchAll(/M(\d+) (\d+)h/g)].map(([, x, y]) => [Math.floor(x / step), Math.floor(y / step)]);
};

test('content identifies renamed workspaces and leaves Ada programs to the code reader', () => {
  const all = [...adacad, ...code].map(meta => ({ meta, family: meta.id }));
  assert.equal(detect(all, 'unknown', bytes(sample()))[0].meta.id, 'adacad');
  const program = Buffer.from('procedure Hello is\nbegin\n  null;\nend Hello;');
  assert.ok(detect(all, 'example.ada', program).slice(0, 6).some(hit => hit.meta.id === 'ada'));
  assert.equal(adacad[0].sniff(program), false);
  const input = { name: 'example.ada', bytes: program };
  assert.throws(() => open('adacad', input));
  assert.equal(source('ada', input).view.lang, 'ada');
  assert.equal(adacad[0].sniff(bytes({ type: 'mixer', draft_nodes: [] })), false);
});

test('point threading, asymmetric tie-up, treadling and exposed yarn colours', () => {
  const { view, facts } = read(sample());
  assert.equal(view.kind, 'pages');
  assert.equal(facts['Saved drafts'], 1);
  const g = groups(view.pages[0]);
  assert.deepEqual(marks(g.Threading).filter(([x]) => x < 6), [[0,0],[1,1],[5,1],[2,2],[4,2],[3,3]]);
  assert.deepEqual(marks(g['Tie-up']), [[0,0],[3,0],[0,1],[1,1],[1,2],[2,2],[2,3],[3,3]]);
  assert.deepEqual(marks(g.Treadling).slice(0, 6), [[0,0],[1,1],[2,2],[3,3],[2,4],[1,5]]);
  const paths = Object.fromEntries(g.Drawdown.map(p => [p.attr.fill, p.attr.d]));
  // First pick: raised shaft 1 at end 1, lowered shaft 3 at end 3.
  const step = +paths['#124459'].match(/M1 0h\d+v(\d+)/)[1];
  assert.ok(paths['#f1dcad'].includes(`M${2 * step} 1h${step}`));
  assert.ok(paths['#178881'].includes(`M${2 * step + 1} ${step}h`));
  assert.ok(paths['#c45431'].includes(`M${step} ${3 * step + 1}h`));
});

test('direct tie combines pedals, Jacquard preserves an unset cell, recipes stay unevaluated', () => {
  const file = sample('sampler');
  file.draft_nodes.push({ compressed_draft: null });
  file.ops.push({ name: 'unknown' });
  const { view, facts } = read(file);
  assert.deepEqual(view.pages.map(p => p.name), ['Double lift', 'Open centre']);
  assert.deepEqual(marks(groups(view.pages[0]).Treadling).slice(0, 2), [[0,0],[2,0]]);
  assert.match(view.pages[0].svg, /Lift plan/);
  assert.deepEqual(Object.keys(groups(view.pages[1])), ['Drawdown']);
  assert.match(groups(view.pages[1]).Drawdown.at(-1).attr.d, /^M64 64l32 -32$/);
  assert.equal(facts['Operations not evaluated'], 1);
  assert.equal(facts['Nodes without saved drawdowns'], 1);
});

test('a conflicting loom plan never replaces the stored interlacements', () => {
  const file = sample();
  file.draft_nodes[0].loom.tieup[0][0] = false;
  const { view, facts } = read(file);
  assert.equal(facts['Conflicting loom plans omitted'], 1);
  assert.deepEqual(Object.keys(groups(view.pages[0])), ['Drawdown']);
});

test('escape labels and restrict yarn colours to literal RGB', () => {
  const file = sample();
  file.draft_nodes[0].ud_name = '<script>&"';
  file.materials[0].color = 'url(https://invalid.example/)';
  const { view, facts } = read(file);
  assert.equal(facts['Missing colours (structure only)'], 1);
  assert.match(view.pages[0].svg, /&lt;script&gt;&amp;&quot;/);
  assert.doesNotMatch(view.pages[0].svg, /<script|url\(/);
});

test('reject truncation, invalid references, malformed rows and excessive work', () => {
  for (const change of [
    n => n.compressed_draft.warps = 1e12, n => n.compressed_draft.wefts = -1,
    n => n.compressed_draft.compressed_drawdown.pop(), n => n.compressed_draft.compressed_drawdown[0] = 3,
    n => n.loom.threading[0] = 4, n => n.loom.treadling[0] = [4], n => n.loom.treadling[0] = [0,0],
    n => n.loom.tieup[0].pop(), n => n.loom.tieup[1][0] = 'false', n => n.compressed_draft = null,
  ]) {
    const file = sample();
    change(file.draft_nodes[0]);
    assert.throws(() => read(file), /AdaCAD/);
  }
  const file = sample();
  file.draft_nodes = Array(65).fill(file.draft_nodes[0]);
  assert.throws(() => read(file), /oversized/);
  const large = sample();
  const n = large.draft_nodes[0];
  n.loom = null;
  n.compressed_draft = { warps: 512, wefts: 512, compressed_drawdown: Array(512 * 512).fill(1) };
  assert.throws(() => read(large), /Too many/);
  assert.throws(() => open('adacad', { bytes: Buffer.alloc(8 * 1024 * 1024 + 1) }), /too large/);
});
