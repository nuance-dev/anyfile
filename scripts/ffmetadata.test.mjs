import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/ffmetadata/meta.ts';
import open from '../src/formats/ffmetadata/open.ts';

const sample = readFileSync(new URL('../samples/ffmetadata/press.ffmeta', import.meta.url), 'utf8');
const read = text => open('ffmetadata', {
  name: 'untitled', ext: '', bytes: Buffer.from(text),
  sibling: () => assert.fail('Chapter files must not open any media'),
});
const header = ';FFMETADATA1\n';
const chapter = '[CHAPTER]\nTIMEBASE=1/10\nSTART=0\nEND=5\n';

test('recognises a versioned header without claiming unrelated INI files', () => {
  const sniff = s => meta[0].sniff(Buffer.from(s), 'untitled');
  assert.ok(sniff(sample));
  assert.ok(sniff('\ufeff' + sample.replaceAll('\n', '\r\n')));
  for (const text of [';FFMETADATA10\n', '[CHAPTER]\n', 'title=x', ';FFMETADATA1junk\n']) {
    assert.equal(sniff(text), false);
    assert.throws(() => read(text));
  }
  assert.throws(() => read(header), /No readable/);
});

test('renders all five chapters and preserves each time base and exact ticks', () => {
  const { view, facts, also } = read(sample);
  assert.equal(view.kind, 'boards');
  assert.equal(facts.Chapters, 5);
  assert.equal(facts.Streams, 1);
  const [board] = view.boards;
  assert.equal(board.name, 'From block to print');
  assert.match(board.svg, />Paper &amp; ink<\/text>/);
  const clips = [...board.svg.matchAll(/<g><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"/g)];
  assert.equal(clips.length, 5);
  assert.equal(new Set(clips.map(c => c[2])).size, 1);
  // 0.75 seconds of empty time before chapter three.
  assert.ok(+clips[2][1] - +clips[1][1] - +clips[1][3] > 9);
  assert.ok(Math.abs((+clips[2][1] - +clips[0][1]) / (+clips[1][1] - +clips[0][1]) - 40 / 12.5) < 0.001);
  const [chapters, tags] = also[0].view.sheets;
  assert.deepEqual(chapters.rows.slice(1), [
    [1, 'Sketch #1', 0, 12.5, '1/1000', '0', '12500'],
    [2, 'Carve the block', 12.5, 39.25, '1/24', '300', '942'],
    [3, 'Paper & ink', 40, 55, '1/90000', '3600000', '4950000'],
    [4, 'Pull the print', 55, 75, '1/1000000000', '55000000000', '75000000000'],
    [5, 'Drying rack', 75.075, 90.09, '1001/30000', '2250', '2700'],
  ]);
  assert.deepEqual(tags.rows.at(-1), ['Stream 1', 'title', 'Studio sounds']);
});

test('keeps whitespace, escaped delimiters, literal backslashes and continued tags', () => {
  const data = header + '# comment\n; ignored\nk\\=ey = a\\;b\\#c\\\\\n[STREAM]\ntitle=first\\\n[CHAPTER]\n';
  const { view } = read('\ufeff' + data.replaceAll('\n', '\r\n'));
  assert.equal(view.kind, 'table');
  assert.deepEqual(view.sheets[0].rows.slice(1), [
    ['Global', 'k=ey ', ' a;b#c\\'],
    ['Stream 1', 'title', 'first\n[CHAPTER]'],
  ]);
});

test('sorts out-of-order ranges, separates overlaps and escapes labels', () => {
  const { view, also } = read(header + chapter.replace('START=0', 'START=2') + chapter + 'title=<a> & tea');
  const svg = view.boards[0].svg;
  assert.match(svg, /&lt;a&gt; &amp; tea/);
  assert.doesNotMatch(svg, /<a>/);
  assert.match(svg, />Chapter 1</);
  assert.equal(new Set([...svg.matchAll(/<g><rect x="[^"]+" y="([^"]+)"/g)].map(m => m[1])).size, 2);
  assert.deepEqual(also[0].view.sheets[0].rows.slice(1).map(r => r[0]), [2, 1]);
});

test('skips broken ranges without inventing a default time base or end', () => {
  const bad = ['1/0', '0/1', '1/2147483648', 'unix'].map(s => chapter.replace('1/10', s));
  bad.push(chapter + 'END=6\n', chapter.replace('1/10', ''), chapter.replace('TIMEBASE=1/10', 'TIMEBASE'),
    chapter.replace('END=5', ''), chapter.replace('END=5', 'END=9007199254740992'),
    chapter.replace('START=0', 'START=-1'), chapter.replace('END=5', 'END=0'));
  for (const entry of bad) assert.throws(() => read(header + entry), /No readable/);
  const { facts } = read(header + bad.join('') + chapter);
  assert.equal(facts.Chapters, 1);
  assert.equal(facts['Skipped chapters'], bad.length);
});

test('bounds input, logical lines, chapter count and simultaneous lanes', () => {
  assert.throws(() => read(Buffer.alloc(2 * 1024 * 1024 + 1)), /2 MiB/);
  assert.throws(() => read(header + 'title=\0'), /Invalid/);
  assert.throws(() => read(header + '\n'.repeat(40000)), /lines/);
  assert.throws(() => read(header + 'title=' + '\\\n'.repeat(8200)), /field too long/);
  assert.throws(() => read(header + chapter.repeat(6001)), /Too many chapters/);
  assert.throws(() => read(header + chapter.repeat(129)), /overlapping/);
});
