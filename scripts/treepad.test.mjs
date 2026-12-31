import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/treepad/meta.ts';
import open from '../src/formats/treepad/open.ts';

const sample = readFileSync(new URL('../samples/treepad/tide-pool.hjt', import.meta.url), 'utf8');
const header = '<Treepad version 3.0>\n';
const end = '<end node> 5P9i0s8y19Z';
const node = (level, body = 'Ink', title = 'Sketch') => ['<node>', title, level, body, end, ''].join('\n');
const read = s => open('treepad', { bytes: Buffer.from(s), name: 'notes.hjt', ext: 'hjt' });

test('recognises a renamed notebook ahead of generic document formats', async () => {
  const formats = new URL('../src/formats/', import.meta.url), all = [];
  for (const family of readdirSync(formats)) {
    const path = new URL(family + '/meta.ts', formats);
    if (existsSync(path)) for (const meta of (await import(path)).default) all.push({ meta, family });
  }
  for (const s of [sample, '\ufeff' + header + node(0), header + 'dt=Text\n' + node(0)])
    assert.equal(detect(all, 'unknown', Buffer.from(s))[0]?.meta.id, 'treepad');
  for (const s of [header, '<node>Title</node>', header + 'unrelated', 'quoted ' + sample])
    assert.equal(meta[0].sniff(Buffer.from(s), 'notes.hjt'), false);
});

test('shows the notebook in preorder and closes the inner branch before its sibling', () => {
  const { view, facts, also } = read(sample);
  assert.equal(view.kind, 'doc');
  assert.equal(facts.Nodes, 5);
  assert.equal(facts.Levels, 3);
  assert.equal(facts.Version, '2.7');
  assert.ok(view.html.includes('<details open><summary>Low water</summary><h3>The basalt shelf</h3>'));
  assert.ok(view.html.includes('Colour &amp; scale'));
  assert.ok(view.html.includes('ochre for sand.\n\nOne square = 10 cm\nMark shells &lt; 2 cm with a dot.</p></details><h3>Incoming tide</h3>'));
  assert.ok(view.html.endsWith('second sheet.</p></details>'));
  assert.equal(also[0].view.text, sample);
});

test('handles untyped nodes, one-based levels, CRLF, legacy text and no final newline', () => {
  const s = (header + node(1, 'café') + node(2, '  line 1\n\n\tline 2')).trimEnd().replaceAll('\n', '\r\n');
  const { facts, view } = read(Buffer.from(s, 'latin1'));
  assert.equal(facts.Levels, 2);
  assert.ok(view.html.includes('café'));
  assert.ok(view.html.includes('  line 1\n\n\tline 2'));
});

test('treats markup, a partial end marker and record-like article lines as text', () => {
  const s = header + node(0, '<end node>\n<node>\ndt=RTF\n<img src="bad">', '</summary><script>bad()</script>');
  const { view, facts } = read(s);
  assert.equal(facts.Nodes, 1);
  assert.doesNotMatch(view.html, /<script|<img/);
  assert.ok(view.html.includes('&lt;end node&gt;\n&lt;node&gt;\ndt=RTF\n&lt;img'));
  assert.ok(view.html.includes('&lt;script&gt;'));
});

test('reports omitted rich bodies and retains their children', () => {
  const rich = header + 'dt=RTF\n' + node(0, 'rich payload');
  const { facts, view } = read(rich + node(1, 'plain child'));
  assert.equal(facts['Non-text articles omitted'], 1);
  assert.ok(!view.html.includes('rich payload') && view.html.includes('plain child'));
  assert.throws(() => read(rich), /No plain text/);
});

test('rejects broken records and impossible levels', () => {
  for (const s of ['', header, node(0), header + '<node>\nTitle', header + node(0).replace(end, '<end node>'),
    header + node(0) + 'junk', header + node(-1), header + node('1.5'), header + node(0) + node(2),
    header + node(1) + node(0), header + node(0, 'a\0b')]) assert.throws(() => read(s));
});

test('bounds bytes, lines, title, body, records, depth and escaped output', () => {
  assert.throws(() => read(Buffer.alloc(8 * 1024 * 1024 + 1)), /8 MiB/);
  assert.throws(() => read(header + '\n'.repeat(250000)), /lines/);
  assert.throws(() => read(header + node(0, 'a', 'b'.repeat(4097))), /title/);
  assert.throws(() => read(header + node(0, 'x'.repeat(1024 * 1024 + 1))), /article too long/);
  assert.throws(() => read(header + node(0).repeat(8193)), /Too many TreePad nodes/);
  assert.throws(() => read(header + Array.from({ length: 34 }, (_, i) => node(i)).join('')), /nesting/);
  assert.throws(() => read(header + node(0, '"'.repeat(400000)).repeat(6)), /document too large/);
});
