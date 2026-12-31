import type { Open } from '../../core/types.ts';

const names = new Intl.DisplayNames(['en'], { type: 'language' });

function language(tag: string) {
  if (!/^[a-z]{2,8}(-[a-z0-9]{1,8}){0,7}$/i.test(tag)) throw new Error('Invalid UTX language tag');
  return names.of(tag) ?? tag;
}

// AAMT 1.11 declares the language pair once. In 1.20 each term carries
// its own language, so extra translations need not be adjacent.
function columns(header: string, fields: string[]) {
  const tags: string[] = [], terms: number[] = [], other: number[] = [];
  if (header.startsWith('#UTX 1.11;')) {
    if (fields[0] !== 'src' || fields[1] !== 'tgt' || fields[2] !== 'src:pos') throw new Error('Expected UTX source, target and part of speech');
    const pair = header.split(';', 2)[1].trim().split('/', 3);
    if (pair.length > 2) throw new Error('Invalid UTX language pair');
    fields[0] = 'term:' + pair[0];
    fields[1] = pair[1] ? 'term:' + pair[1] : 'Target';
    fields[2] = 'pos:' + pair[0];
  }

  const labels = fields.map((field, i) => {
    if (!field || field.length > 256) throw new Error('Invalid UTX field name');
    if (field.startsWith('term:')) {
      const tag = field.slice(5);
      tags.push(tag);
      terms.push(i);
      return language(tag);
    }
    other.push(i);
    if (field.startsWith('pos:')) return 'Part of speech (' + field.slice(4) + ')';
    if (field === 'tgt:pos') return 'Target part of speech';
    if (field === 'term status') return 'Term status';
    if (field.startsWith('x-termUsage:')) return 'Usage (' + field.slice(12) + ')';
    return field;
  });
  if (!terms.length) throw new Error('No UTX term columns');
  const order = terms.concat(other);
  return { tags, terms, order, labels: order.map(i => labels[i]) };
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('UTX file is too large');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (!/^#UTX (?:1\.20(?=[;\r\n])|1\.11;)/.test(text) || text.includes('\0')) throw new Error('Expected a UTX glossary');
  const lines = text.matchAll(/[^\r\n]+/g);
  const header = lines.next().value![0];
  if (header.length > 8192) throw new Error('UTX header is too long');
  let layout: ReturnType<typeof columns> | undefined;
  let skipped = 0, count = 0;
  const rows: string[][] = [];
  for (const [line] of lines) {
    if (++count > 200_000 || line.length > 65_536) throw new Error('UTX record limit exceeded');
    if (!layout) {
      if (!line.startsWith('#')) throw new Error('Missing UTX field definitions');
      if (!/(?:^#|\t)term:|^#src\t/.test(line)) continue;
      const fields = line.slice(1).split('\t', 65);
      if (fields.length > 64) throw new Error('Too many UTX fields');
      layout = columns(header, fields);
      rows.push(layout.labels);
      continue;
    }
    if (line.startsWith('#')) continue;
    const cells = line.split('\t', layout.order.length + 1);
    if (cells.length !== layout.order.length || !layout.terms.some(i => cells[i].trim())) { skipped++; continue; }
    if (rows.length * cells.length > 1_000_000) throw new Error('Too many UTX cells');
    rows.push(layout.order.map(i => cells[i]));
  }
  if (!layout || rows.length < 2) throw new Error('No readable UTX terms');
  return {
    view: { kind: 'table', sheets: [{ name: 'Terms', header: true, rows }] },
    facts: { UTX: header.slice(5, 9), Languages: [...new Set(layout.tags)].join(', '), Entries: rows.length - 1,
      'Skipped rows': skipped || undefined },
  };
};
export default open;
