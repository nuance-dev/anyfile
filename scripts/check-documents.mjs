// node --test scripts/check-documents.mjs
// Three encodings of an original inventory. Check the rendered content, not just successful opens.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Xml, Zip } from '../src/core/bytes.ts';
import word from '../src/formats/word/open.ts';
import legacy from '../src/formats/word-legacy/open.ts';
import odf from '../src/formats/opendocument/open.ts';

const sample = (family, ext) => new Uint8Array(readFileSync(new URL(`../samples/${family}/seed-inventory.${ext}`, import.meta.url)));
async function read(open, ext, bytes) {
  const { view } = await open(ext, { name: 'seed-inventory.' + ext, ext, bytes, sibling: async () => assert.fail('unexpected sibling read') });
  assert.equal(view.kind, 'doc');
  return view;
}
const paragraphs = ['Seed inventory', 'Variety', 'Packets', 'Café & Cream', '12', 'Snow pea', '7', 'Sow the snow peas first.'];
for (const [family, ext, open] of [['word', 'docx', word], ['opendocument', 'odt', odf], ['word-legacy', 'rtf', legacy]]) {
  const { html, css } = await read(open, ext, sample(family, ext));
  const doc = Xml.parse(html.replace(/<(hr|col)\b([^>]*)>/g, '<$1$2/>'));
  const rows = doc.all('tr');
  test(ext + ' preserves text, cell order and local styles', () => {
    assert.deepEqual(doc.all('p').map(p => p.text), paragraphs);
    assert.deepEqual(rows.map(r => r.nodes.map(c => c.text)), [['Variety', 'Packets'], ['Café & Cream', '12'], ['Snow pea', '7']]);
    const style = el => css.split('.' + el.attr.class + '{')[1]?.split('}')[0] ?? '';
    const run = cell => style(cell.find('span') ?? cell.find('p'));
    for (const cell of rows[0].nodes) {
      assert.match(style(cell), /background-color:#cde9e4/i);
      assert.match(run(cell), /font-weight:700/);
    }
    assert.match(run(rows[1].nodes[0]), /font-style:italic/);
    assert.doesNotMatch(run(rows[2].nodes[0]), /font-style:italic/);
    assert.match(style(rows[1].nodes[1].find('p')), /text-align:(right|end)/);
  });
  test(ext + ' marks only the declared column headings', () => {
    assert.deepEqual(doc.all('th').map(c => c.text), ['Variety', 'Packets']);
    assert.equal(doc.all('td').length, 4);
  });
  test(ext + ' separates the closing note from the table', () => {
    assert.equal(doc.all('hr').length, 1);
    assert.ok(html.indexOf('</table>') < html.indexOf('<hr') && html.indexOf('<hr') < html.indexOf(paragraphs.at(-1)));
  });
}

test('RTF ignores disabled and non-leading header flags and disabled page breaks', async () => {
  const source = new TextDecoder().decode(sample('word-legacy', 'rtf'));
  const changed = source.replace('\\trhdr', '\\trhdr0').replace('\\trowd\\cellx', '\\trowd\\trhdr\\cellx').replace('\\pagebb', '\\pagebb0');
  const { html } = await read(legacy, 'rtf', new TextEncoder().encode(changed));
  assert.doesNotMatch(html, /<th\b|<hr\b/);
});

test('ODF coalesces adjacent hard breaks, ignoring soft, leading, trailing and cell breaks', async () => {
  const source = await new Zip(sample('opendocument', 'odt')).text('content.xml');
  const changed = source.replace('fo:margin-bottom=', 'fo:break-before="page" fo:margin-bottom=')
    .replace('fo:text-align=', 'fo:break-before="page" fo:text-align=')
    .replace('style:width=', 'fo:break-after="page" style:width=')
    .replace('fo:break-before="page"/>', 'fo:break-before="page" fo:break-after="page"/>')
    .replace('Seed inventory', 'Seed<text:soft-page-break/> inventory');
  for (const text of [changed, changed.replace('fo:break-before="page" fo:break-after="page"', 'fo:break-after="page"')]) {
    const { html } = await read(odf, 'fodt', new TextEncoder().encode(text));
    assert.equal(html.match(/<hr\b/g)?.length, 1);
    assert.match(html, /<\/table><hr\b/);
  }
});

test('Word requires consecutive enabled headers from the first row', async () => {
  const source = await new Zip(sample('word', 'docx')).text('word/document.xml');
  const repeat = source.replace('</w:tr><w:tr>', '</w:tr><w:tr><w:trPr><w:tblHeader/></w:trPr>');
  for (const [xml, count] of [[repeat, 4], [repeat.replace('<w:tblHeader/>', '<w:tblHeader w:val="off"/>'), 0]]) {
    const flat = `<pkg:package xmlns:pkg="http://schemas.microsoft.com/office/2006/xmlPackage"><pkg:part pkg:name="/word/document.xml" pkg:contentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"><pkg:xmlData>${xml}</pkg:xmlData></pkg:part></pkg:package>`;
    const { html } = await read(word, 'word-flat', new TextEncoder().encode(flat));
    assert.equal(html.match(/<th\b/g)?.length ?? 0, count);
  }
});
