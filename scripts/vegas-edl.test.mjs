import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/vegas-edl/meta.ts';
import open from '../src/formats/vegas-edl/open.ts';

const sample = readFileSync(new URL('../samples/vegas-edl/assembly.edl.txt', import.meta.url), 'utf8');
const [header, title] = sample.split(/\r?\n/);
const read = bytes => open('vegas-edl', {
  name: 'untitled', ext: '', bytes: Buffer.from(bytes),
  sibling: () => assert.fail('A timeline must never request the source media'),
});

test('events keep their timeline positions, overlaps and independent source ranges', () => {
  const { view, also, facts } = read(sample);
  assert.equal(view.kind, 'boards');
  assert.equal(facts.Length, '12 s');
  assert.equal(facts.Tracks, 4);
  assert.equal(facts.Clips, 6);
  const svg = view.boards[0].svg;
  assert.equal(svg.match(/>V1<\/text>/g).length, 2);
  assert.match(svg, />A3<\/text>/);
  const clips = [...svg.matchAll(/<g><rect x="([\d.]+)" y="([\d.]+)"[^>]*>[\s\S]*?<text [^>]*>([^<]+)<\/text>/g)];
  const positions = Object.fromEntries(clips.map(([, x, y, file]) => [file, [+x, +y]]));
  const [origin, row] = positions['Paper fold.mov'];
  const [cut, other] = positions['Wings.mov'];
  assert.notEqual(row, other);
  assert.ok(Math.abs((cut - origin) / (positions['Glide.mov'][0] - origin) - 5 / 9) < 0.001);
  assert.deepEqual(also[0].view.sheets[0].rows[3], [3, 1, 'video', 'Wings.mov', 5000, 4000, 1, 0, 250.5, 4000, 1000, 0]);
});

test('handles UTF-16, decimal commas and quoted separators without interpreting markup', () => {
  const line = title.replace('1000.000000', '1500,125').replace('Title card.mov', 'media\\<b>test;take.mov');
  const bytes = Buffer.from('\ufeff' + header + '\r\n' + line, 'utf16le');
  assert.ok(meta[0].sniff(bytes, 'untitled'));
  const { view, also } = read(bytes);
  assert.match(view.boards[0].svg, /&lt;b&gt;test;take\.mov/);
  assert.deepEqual(also[0].view.sheets[0].rows[1].slice(3, 5), ['<b>test;take.mov', 1500.125]);
});

test('rejects unrelated data and limits damaged or oversized lists', () => {
  assert.equal(meta[0].sniff(Buffer.from('ID;Track;StartTime;Length'), 'a.edl.txt'), false);
  assert.throws(() => read('ordinary text'), /columns/);
  assert.throws(() => read(header + '\n' + title.replace('3500.000000', 'Infinity')), /No readable/);
  assert.throws(() => read(Buffer.alloc(4 * 1024 * 1024 + 1)), /4 MiB/);
  assert.throws(() => read(header + ('\n' + title).repeat(257)), /simultaneous/);
  assert.throws(() => read(header + ('\n' + title).repeat(6001)), /Too many VEGAS events/);
  assert.equal(read(sample + '\n"truncated').facts['Skipped events'], 1);
});
