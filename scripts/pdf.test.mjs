// node --test scripts/pdf.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Xml } from '../src/core/bytes.ts';
import open from '../src/formats/pdf/open.ts';
import { Pdf } from '../src/formats/pdf/pdfium.ts';

const sample = name => ({ name, ext: 'pdf', bytes: new Uint8Array(readFileSync(new URL(`../samples/pdf/${name}`, import.meta.url))) });
const links = svg => Xml.parse(svg).all('a').map(a => {
  const box = a.find('rect').attr;
  return [a.attr.href, ...['x', 'y', 'width', 'height'].map(k => Number(box[k]))];
});

// The crop is [20 30 220 150]. Expected positions are in points from the
// visible top left, after turning the page. The second page inherits Rotate.
const rotations = [
  // width, height, title baseline, link rectangle, stamp centre
  [200, 120, 'translate(24 42)', [24, 88, 60, 16], [165, 37]],
  [120, 200, 'translate(78 24) rotate(90)', [16, 24, 16, 60], [83, 165]],
  [200, 120, 'translate(176 78) rotate(180)', [116, 16, 60, 16], [35, 83]],
  [120, 200, 'translate(42 176) rotate(-90)', [88, 116, 16, 60], [37, 35]],
];

test('PDF pages keep glyphs, selection and internal links aligned through all four rotations', async () => {
  const doc = await open('pdf', sample('tides.pdf'));
  assert.deepEqual(doc.view, { kind: 'pages', count: 4, size: [200, 120] });
  for (const i of [2, 0, 3, 1]) {
    const [w, h, baseline, rect] = rotations[i], page = await doc.page(i);
    assert.deepEqual([page.w, page.h], [w, h]);
    const ink = Xml.parse(page.svg), overlay = Xml.parse(page.html);
    for (const svg of [ink, overlay]) assert.equal(svg.find('svg').attr.viewBox, `0 0 ${w} ${h}`);
    assert.ok(ink.all('use').length >= 23, 'glyph outlines for the title, reading and link');
    assert.ok(ink.all('path').some(p => p.attr.fill === '#009966'), 'green stamp appearance');
    const lines = overlay.all('text');
    assert.equal(lines.find(t => t.text === 'Tide ' + 'ABCD'[i])?.attr.transform, baseline);
    const reading = lines.find(t => t.text === '06:20 +1.4 m');
    assert.match(reading.attr['font-family'], /monospace/);
    assert.equal(Number(reading.find('tspan').attr.textLength), 36); // five Courier digits/punctuation at 12 pt
    assert.deepEqual(links(page.html), [[`#page=${(i + 1) % 4 + 1}`, ...rect]]);
  }
});

test('PDFium paints the rotated stamp and crops out the red bleed strip', async () => {
  const pdf = await Pdf.open(sample('tides.pdf').bytes);
  for (const [i, [w, h, , , [x, y]]] of rotations.entries()) {
    const page = pdf.page(i, true, w);
    assert.deepEqual([page.w, page.h], [w, h]);
    const at = (y * w + x) * 4;
    assert.deepEqual([...page.rgba.slice(at, at + 4)], [0, 153, 102, 255]);
    for (let p = 0; p < page.rgba.length; p += 4) {
      if (page.rgba[p] === 255 && page.rgba[p + 1] === 0) assert.fail('red outside the crop');
    }
  }
});

test('PDF links exclude hidden, print-only, off-page and file targets and clip the visible link', async () => {
  const input = sample('link-flags.pdf'), doc = await open('pdf', input), pdf = await Pdf.open(input.bytes);
  for (const overlay of [(await doc.page(0)).html, pdf.page(0, true, 200).words]) {
    assert.deepEqual(links(overlay), [['https://example.invalid/table?a=1&b=2', 0, 78, 80, 22]]);
    assert.match(overlay, /a=1&amp;b=2/);
  }
});
