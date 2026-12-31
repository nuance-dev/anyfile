import type { Open } from '../../core/types.ts';
import { decodeText, Xml } from '../../core/bytes.ts';

const heading = (label: string, code?: string) =>
  code && /^[a-zA-Z0-9_-]{1,32}$/.test(code) ? `${label} (${code})` : label;

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('This phrase book is too large');
  const xml = decodeText(bytes);
  let tags = 0;
  for (let i = xml.indexOf('<'); i >= 0; i = xml.indexOf('<', i + 1)) {
    if (++tags > 160_000) throw new Error('Too many elements in this phrase book');
  }
  const roots = Xml.parse(xml).nodes;
  const book = roots[0];
  if (roots.length !== 1 || book.tag !== 'QPH' || !/<\/QPH\s*>/.test(xml)) {
    throw new Error('Expected a Qt Linguist phrase book');
  }

  const rows = [[heading('Source', book.attr.sourcelanguage), heading('Target', book.attr.language), 'Definition']];
  let skipped = 0;
  for (const phrase of book.nodes) {
    // Each sense has its own row, even when the source text is identical.
    const source = phrase.of('source'), target = phrase.of('target'), definition = phrase.of('definition');
    if (phrase.tag !== 'phrase' || source.length !== 1 || target.length !== 1 || definition.length > 1 ||
        phrase.nodes.some(field => field.nodes.length)) {
      skipped++;
      continue;
    }
    rows.push([source[0].text, target[0].text, definition[0]?.text ?? '']);
  }
  if (rows.length === 1) throw new Error('No readable phrases in this book');
  return {
    view: { kind: 'table', sheets: [{ name: 'Phrases', header: true, rows }] },
    facts: { Phrases: rows.length - 1, 'Skipped entries': skipped || undefined },
    also: [{ name: 'Source', view: { kind: 'text', lang: 'xml', text: xml } }],
  };
};
export default open;
