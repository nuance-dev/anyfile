import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/floorplanner/meta.ts';
import open from '../src/formats/floorplanner/open.ts';

const fixture = path => JSON.parse(readFileSync(new URL('../samples/' + path, import.meta.url)));
const studio = () => fixture('floorplanner/studio.fml');
const project = () => fixture('floorplanner/alcove.json');
const bytes = value => Buffer.from(JSON.stringify(value));
const read = value => open('floorplanner', { bytes: bytes(value), sibling() { throw Error('Unexpected sidecar access'); } });
const sniff = value => detect([{ family: 'floorplanner', meta: meta[0] }], '', bytes(value))[0]?.meta.id;

test('recognizes both FML shapes without a filename and leaves other JSON alone', () => {
  assert.equal(sniff(project()), 'floorplanner');
  assert.equal(sniff(studio()), 'floorplanner');
  for (const unrelated of [fixture('buildings/living-room.roomplan.json'), { floors: [{ designs: [{}] }] },
    { items: [{ refid: 'card' }] }, { walls: [{ a: {}, b: {} }] }]) {
    assert.equal(sniff(unrelated), undefined);
    assert.throws(() => read(unrelated), /No drawable/);
  }
});

test('cuts walls at measured intervals and preserves item centres, depth and rotation', () => {
  const { view, facts, also } = read(studio());
  assert.equal(view.kind, 'pages');
  assert.deepEqual([facts.Walls, facts.Openings, facts.Items], [5, 4, 7]);
  const { svg } = view.pages[0];
  assert.match(svg, /points="65,-8 245,-8 245,8 65,8"/); // 180 cm window at 25% of 620
  assert.match(svg, /points="356,428 264,428 264,412 356,412"/); // door on reversed wall
  assert.match(svg, /395,271.2 385,271.2/);
  assert.match(svg, /395,367.2 395,420/); // 96 cm gap in the partition
  assert.match(svg, /translate\(317 166\) rotate\(55\)"><rect x="-36" y="-35" width="72" height="70"/);
  assert.match(svg, /x="195" y="282">Lounge/);
  assert.deepEqual(also[0].view.sheets[0].rows.at(-1), ['Cabinet', 'b2', 578, 326, 130, 42, 90]);
});

test('keeps alternatives separate and places the window on the quadratic, not its control point', () => {
  const { view, facts, also } = read(project());
  assert.deepEqual(view.pages.map(p => p.name), ['Ground / Reading nook', 'Ground / Bench option']);
  assert.equal(facts['Curved walls approximated'], 2);
  assert.match(view.pages[0].svg, /0,-106 .*0,-94 /); // y=-100, plus and minus 6 cm
  assert.doesNotMatch(view.pages[0].svg, /Bench/);
  assert.match(view.pages[1].svg, />Bench</);
  assert.deepEqual(also[0].view.sheets.map(s => s.rows.length), [4, 2]);
});

test('rejects active SVG content, ignores external assets and reports unusable geometry', () => {
  const d = studio();
  d.items[0].name = '<image href="bad"/>';
  d.areas[0].color = 'url(https://example.invalid/x)';
  d.items[1].width = -1;
  d.walls[0].openings[0].t = 2;
  d.walls.push({ a: { x: 1, y: 0 }, b: { x: 1, y: 0 }, thickness: 10 });
  d.labels.push({ x: 42, y: 20, text: '</text><script>x</script>' });
  d.drawing = { url: 'https://example.invalid/overlay' };
  const { view, facts } = read(d);
  assert.equal(facts['Invalid or incomplete elements skipped'], 3);
  assert.match(view.pages[0].svg, /&lt;image/);
  assert.doesNotMatch(view.pages[0].svg, /<image|<script|example\.invalid|NaN|Infinity/);
});

test('bounds file, list, design and aggregate geometry sizes', () => {
  assert.throws(() => open('floorplanner', { bytes: Buffer.alloc(6 * 1024 * 1024 + 1) }), /too large/);
  assert.throws(() => read({ ...studio(), items: Array(5001).fill(null) }), /oversized/);
  assert.throws(() => read({ floors: [{ designs: Array(33).fill({}) }] }), /oversized/);
  assert.throws(() => read({ ...studio(), walls: Array(1300).fill({ ...studio().walls[0], c: { x: 24, y: 38 } }) }), /geometry limit/);
  assert.throws(() => open('floorplanner', { bytes: Buffer.from('{"floors":[') }), SyntaxError);
});
