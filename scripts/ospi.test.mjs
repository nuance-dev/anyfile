import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import data from '../src/formats/data-text/meta.ts';
import meta from '../src/formats/ospi/meta.ts';
import open from '../src/formats/ospi/open.ts';

const sample = readFileSync(new URL('../samples/ospi/signature.json', import.meta.url));
const encode = obj => Buffer.from(JSON.stringify(obj));
const slot = { file: 'book.pdf', left: 10, top: 5, width: 40, height: 80 };
const sheet = { page_width: 100, page_height: 100, slots: [slot] };
const plan = (...slots) => encode({ plan: [{ ...sheet, slots }] });
const read = bytes => open('ospi', { bytes, sibling: () => assert.fail('Unexpected sibling read') });
const sniff = bytes => meta[0].sniff(bytes.subarray(0, 65536), 'untitled');

test('OSPI outranks ordinary JSON, including without an extension', () => {
  const registry = [...data, ...meta].map(m => ({ meta: m, family: m.id }));
  for (const name of ['ticket.json', 'untitled'])
    assert.equal(detect(registry, name, sample)[0].meta.id, 'ospi');
  assert.ok(sniff(encode({ plan: [sheet], padding: 'x'.repeat(70000) })));
  for (const other of [{ plan: [] }, { plan: [{ slots: [slot] }] }, { nested: { plan: [sheet] } }, { plan: [{ ...sheet, slots: [{ file: 'a' }] }] }]) {
    assert.ok(!sniff(encode(other)));
    assert.equal(detect(registry, 'other.json', encode(other))[0].meta.id, 'json');
  }
});

test('two sheet sizes, page order, half turns, crop records and the default first page', () => {
  const { view, facts, also } = read(sample);
  assert.equal(view.kind, 'pages');
  assert.deepEqual(view.pages.map(p => [p.w, p.h]), [[720, 504], [504, 360]]);
  assert.equal(facts.Sources, 3);
  assert.equal(facts.Slots, 12);
  const [first, second] = view.pages.map(p => p.svg);
  assert.deepEqual([...first.matchAll(/font-weight="600">(\d+)</g)].map(m => +m[1]), [8, 1, 2, 7, 5, 4, 3, 6]);
  assert.equal(first.match(/rotate\(180\)/g).length, 4);
  assert.match(first, /<rect x="30" y="24" width="162" height="216"[^>]*><g transform="translate\(111 132\) rotate\(180\)"/);
  assert.match(first, /<rect x="30" y="477" width="660" height="18"/);
  assert.match(second, /<rect x="260.5" y="30" width="216" height="288"/);
  const rows = also[0].view.sheets[0].rows;
  assert.deepEqual(rows[10], [2, 1, 'S3 · cover.pdf', 4, 27.5, 30, 216, 288, 0, 9, 9, 216, 288, null]);
  assert.equal(rows[9][3], 1);
  assert.equal(rows[9][2], rows[12][2]);
});

test('local paths are escaped, remote references remain inert, crop deltas and turn codes survive', () => {
  const bytes = plan({ ...slot, file: 'dir/<svg>&.pdf', rotation: '1' },
    { ...slot, file: undefined, remote_file: { type: 'html', url: 'https://example.invalid/?private' },
      left: 50, rotation: 3, crop_dim_mod: 'relative', crop_left: -5 });
  const output = read(bytes), svg = output.view.pages[0].svg;
  assert.match(svg, /&lt;svg&gt;&amp;\.pdf · R1/);
  assert.match(svg, /Remote · R3/);
  assert.doesNotMatch(JSON.stringify(output), /dir\/|href=|private|example\.invalid/);
  assert.deepEqual(output.also[0].view.sheets[0].rows[2].slice(8), [3, -5, null, null, null, 'relative']);
});

test('partial bleed keeps its visible label, unresolved and off-sheet slots stay in the table', () => {
  const out = read(plan({ ...slot, left: -20 }, { ...slot, width: undefined }, { ...slot, top: 100 }));
  assert.match(out.view.pages[0].svg, /translate\(10 45\)/);
  assert.equal(out.view.pages[0].svg.match(/<rect /g).length, 1);
  assert.equal(out.also[0].view.sheets[0].rows.length, 4);
  assert.ok(out.facts['Missing source dimensions']);
  assert.equal(out.facts['Outside sheet'], 1);
  assert.throws(() => read(plan({ ...slot, width: undefined })), /No visible/);
});

test('invalid geometry, counts, source references and oversized input are bounded', () => {
  for (const bad of [{ page: 0 }, { page: 1.5 }, { rotation: 4 }, { rotation: [] }, { height: -1 },
    { file: 'x'.repeat(4097) }, { left: '5' }, { top: null }, { width: 1e20 }])
    assert.throws(() => read(plan({ ...slot, ...bad })));
  assert.throws(() => read(Buffer.from(plan(slot).toString().replace('"width":40', '"width":1e400'))), /measurement/);
  assert.throws(() => read(encode({ plan: Array(257).fill(sheet) })), /sheets/);
  assert.throws(() => read(plan(...Array(1025).fill(slot))), /slots/);
  assert.throws(() => read(encode({ plan: Array(9).fill({ ...sheet, slots: Array(1024).fill(slot) }) })), /slots/);
  assert.throws(() => read(Buffer.alloc(4 * 1024 * 1024 + 1)), /large/);
});
