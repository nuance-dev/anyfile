// node --test scripts/font-glyphs.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/fonts/meta.ts';
import open from '../src/formats/fonts/open.ts';
import { cmap, pack, tables } from '../src/formats/fonts/sfnt.ts';
import { fromPixels } from '../src/views/font-make.ts';
import { look } from '../src/views/font-sfnt.ts';

const fixture = ext => new Uint8Array(readFileSync(new URL(`../samples/fonts/signal.${ext}`, import.meta.url)));
async function read(ext, bytes = fixture(ext)) {
  const name = 'signal.' + ext;
  const [hit] = detect(meta.map(meta => ({ meta, family: 'fonts' })), name, bytes);
  assert.equal(hit.meta.id, ext === 'otb' ? 'otb-font' : ext);
  const { view } = await open(hit.meta.id, { name, ext, bytes });
  assert.equal(view.kind, 'font');
  return view;
}

for (const ext of ['ttf', 'otf']) test(ext + ' preserves the overhang, descender, advances and missing B', async () => {
  const v = await read(ext), chars = ext === 'ttf' ? [65, 67] : [65, 67, 0x1f6a9];
  assert.deepEqual((await look(v.blob.data)).codes, chars);
  assert.equal(v.em, 1000);
  assert.deepEqual(v.glyphs.map(g => g.code).sort((a, b) => a - b), chars);
  for (const g of v.glyphs) {
    const flag = g.code !== 67;
    assert.equal(g.w, flag ? 600 : 550);
    // TrueType repeats the starting point explicitly before closing.
    const start = flag ? '-50 0' : '0 -100', line = flag ? 'L -50 700 L 450 550 L 100 400 L 100 0' : 'L 0 300 L 500 -100';
    assert.equal(g.d, `M ${start} ${line}${ext === 'ttf' ? ' L ' + start : ''} Z`);
  }
});

test('bitmap aliases retain their pixels, excluding glyph zero and the hole at B', async () => {
  const v = await read('otb'), codes = v.glyphs.map(g => g.code);
  assert.deepEqual(codes, [65, 67, 68]);
  const rows = ({ rgba, w, h }) => Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => rgba[(y * w + x) * 4 + 3] ? '#' : '.').join(''));
  assert.deepEqual(rows(v.bitmapGlyphs[0]), ['#....', '###..', '#....', '#....', '.....', '.....']);
  assert.deepEqual(rows(v.bitmapGlyphs[1]), ['....', '....', '#...', '##..', '###.', '....']);
  assert.deepEqual(v.bitmapGlyphs[2], v.bitmapGlyphs[1]);
  const made = fromPixels(v.bitmapGlyphs, codes, [0, 0, 0]);
  assert.deepEqual((await look(made.bytes)).codes, codes);
  assert.equal(made.nameless.size, 0);
});

const data = b => new DataView(b.buffer, b.byteOffset, b.length);
test('a short bitmap cannot borrow ink past its end offset', async () => {
  const bytes = fixture('otb'), loc = data(tables(bytes).get('EBLC'));
  loc.setUint32(84, 25); // last row exists in EBDT but lies past the end offset
  const v = await read('otb', bytes);
  assert.deepEqual(v.glyphs.map(g => g.code), [65]);
});

test('format 4 respects the declared subtable length', async () => {
  const bytes = fixture('ttf'), b = tables(bytes).get('cmap'), r = data(b);
  r.setUint16(r.getUint32(8) + 2, 16);
  assert.deepEqual([...cmap(b)], []);
  assert.deepEqual((await look(bytes)).codes, []);
});

test('format 12 omits missing, out-of-range and surrogate entries', async () => {
  const bytes = fixture('otf'), t = tables(bytes), b = t.get('cmap'), r = data(b), first = r.getUint32(24) + 16;
  r.setUint32(first + 8, 0);
  r.setUint32(first + 20, 3); // maxp contains three glyphs, numbered 0..2
  r.setUint32(first + 24, 0xd800);
  r.setUint32(first + 28, 0xd800);
  assert.deepEqual([...cmap(b, t.get('maxp'))], []);
  assert.deepEqual((await look(bytes)).codes, []);
});

test('overlapping groups cannot overwrite characters or expand beyond Unicode', async () => {
  const bytes = fixture('otb'), b = tables(bytes).get('cmap'), r = data(b);
  r.setUint32(40, 65);
  r.setUint32(44, 0xffffffff);
  assert.deepEqual([...cmap(b)], [[65, 1]]);
  assert.deepEqual((await look(bytes)).codes, [65]);
});

test('format 4 glyph-array holes stay missing even with a nonzero delta', async () => {
  const bytes = fixture('ttf'), b = tables(bytes).get('cmap'), r = data(b), at = r.getUint32(8);
  // Two segments (A..C, sentinel), then the glyph array. Delta -1 maps 2 and 3 to 1 and 2.
  const words = [4, 38, 0, 4, 4, 1, 0, 67, 65535, 0, 65, 65535, 65535, 1, 4, 0, 2, 0, 3];
  words.forEach((v, i) => r.setUint16(at + 2 * i, v));
  assert.deepEqual([...cmap(b)], [[65, 1], [67, 2]]);
  assert.deepEqual((await look(bytes)).codes, [65, 67]);
});

test('bitmap indices are limited to their own strike', async () => {
  for (const [offset, value] of [[12, 24], [16, 0xffffffff], [60, 0xffffffff]]) {
    const bytes = fixture('otb');
    data(tables(bytes).get('EBLC')).setUint32(offset, value);
    await assert.rejects(read('otb', bytes), /no letters/);
  }
});

test('short and sparse bitmap offsets produce the same pixels as long offsets', async () => {
  const original = await read('otb');
  for (const format of [3, 4]) {
    const bytes = fixture('otb'), loc = data(tables(bytes).get('EBLC'));
    loc.setUint16(64, format);
    if (format === 3) [0, 9, 18, 26].forEach((v, i) => loc.setUint16(72 + i * 2, v));
    else {
      loc.setUint16(56, 1); // sparse list omits .notdef
      loc.setUint32(72, 2);
      [1, 9, 2, 18, 0xffff, 26].forEach((v, i) => loc.setUint16(76 + i * 2, v));
    }
    assert.deepEqual(await read('otb', bytes), original);
  }
});

test('fixed records have bounded bit-packed ink and a nonzero length', async () => {
  const bytes = fixture('otb'), t = tables(bytes), loc = data(t.get('EBLC'));
  loc.setUint16(64, 2);
  loc.setUint16(66, 5);
  loc.setUint32(72, 1);
  t.get('EBLC').set([2, 3, 0, 2, 3, 0, 0, 0], 76);
  t.get('EBDT').set([0, 0x98, 0x70], 4);
  const v = await read('otb', bytes);
  assert.deepEqual(v.glyphs.map(g => g.code), [65, 67, 68]);
  assert.deepEqual([...v.bitmapGlyphs[0].rgba.filter((_, i) => i % 4 === 3)].slice(6, 12), [255, 0, 0, 255, 255, 0]);
  loc.setUint32(72, 0);
  await assert.rejects(read('otb', bytes), /no letters/);
});

test('a sparse fixed-size strike uses its glyph IDs, not the record positions', async () => {
  const t = tables(fixture('otb')), b = new Uint8Array(92), loc = data(b);
  b.set(t.get('EBLC'));
  t.set('EBLC', b);
  loc.setUint32(12, 36);
  loc.setUint16(64, 5);
  loc.setUint16(66, 5);
  loc.setUint32(72, 1);
  b.set([2, 3, 0, 2, 3, 0, 0, 0], 76);
  loc.setUint32(84, 1);
  loc.setUint16(88, 2);
  t.get('EBDT')[4] = 0x70;
  const v = await read('otb', pack(t));
  assert.deepEqual(v.glyphs.map(g => g.code), [67, 68]);
  assert.deepEqual(v.bitmapGlyphs[0], v.bitmapGlyphs[1]);
});
