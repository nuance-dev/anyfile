import { esc, Xml } from '../../core/bytes.ts';
import type { Cell, Open } from '../../core/types.ts';

const css = `
@media (prefers-color-scheme: dark) { h1, h2 { color: var(--ink) } }
article { border-top: 1px solid var(--rule); padding: 1.1em 0 1.3em; overflow-wrap: anywhere }
article h2, article p { margin: .25em 0 }
article .section { font: 600 .74em/1.5 var(--sans); letter-spacing: .08em; text-transform: uppercase }
article .credit { font: .84em/1.5 var(--sans); color: var(--soft) }
`;

const open: Open = (_, { bytes }) => {
  if (bytes.length > 1 << 20) throw new Error('Folio sidecar exceeds 1 MiB');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/<!DOCTYPE/i.test(text) || !/<\/sidecar\s*>/.test(text)) throw new Error('Expected a complete DPS sidecar');
  let marks = 0;
  for (const byte of bytes) if (byte === 60 && ++marks > 32768) throw new Error('Too many XML tags');
  const roots = Xml.parse(text).nodes;
  if (roots.length !== 1 || roots[0].tag !== 'sidecar') throw new Error('Not a DPS sidecar');
  const entries = roots[0].nodes;
  if (!entries.length || entries.length > 1000) throw new Error('Expected 1 to 1000 folio entries');

  // The import sequence includes articles intentionally omitted from the reader's contents.
  const rows: Cell[][] = [['Order', 'Title', 'Folder', 'Hidden from TOC', 'Advertisement', 'Access', 'Section',
    'Kicker', 'Byline', 'Description', 'Tags', 'Smooth scrolling', 'Horizontal swipe only', 'Trusted content']];
  const articles: string[] = [];
  for (const entry of entries) {
    if (entry.tag !== 'entry') throw new Error('Expected a folio entry');
    const fields = new Map<string, string>();
    for (const field of entry.nodes) {
      // DPS fields are plain text. Never descend into arbitrary markup or follow folder names.
      if (field.nodes.length || fields.has(field.tag)) throw new Error('Invalid DPS field');
      fields.set(field.tag, field.text.trim());
    }
    const get = (key: string) => fields.get(key) ?? '';
    const folder = get('folderName'), title = get('articleTitle'), by = get('byline') || get('author');
    const section = get('section'), kicker = get('kicker'), description = get('description');
    const hidden = get('hideFromTOC'), ad = get('isAd'), access = get('articleAccess');
    if (!folder || (hidden && hidden !== 'true' && hidden !== 'false')) throw new Error('Invalid DPS entry');
    rows.push([rows.length, title, folder, hidden, ad, access, section, kicker, by, description, get('tags'),
      get('smoothScrolling'), get('isFlattenedStack'), get('isTrustedContent')]);
    if (hidden === 'true') continue;
    const heading = [section, kicker, ad === 'true' && 'Advertisement'].filter(Boolean).join(' · ');
    const credit = [by, access].filter(Boolean).join(' · ');
    articles.push(`<article>${heading ? `<p class="section">${esc(heading)}</p>` : ''}
      <h2>${esc(title || folder)}</h2>${credit ? `<p class="credit">${esc(credit)}</p>` : ''}
      ${description ? `<p>${esc(description)}</p>` : ''}</article>`);
  }
  const html = '<h1>Contents</h1>' + (articles.join('') || '<p>All articles are hidden from the contents.</p>');
  return {
    view: { kind: 'doc', html, css },
    facts: { Articles: entries.length, 'In contents': articles.length, Hidden: entries.length - articles.length },
    also: [
      { name: 'Folio order', view: { kind: 'table', sheets: [{ name: 'Articles', rows, header: true }] } },
      { name: 'Source', view: { kind: 'text', text, lang: 'xml' } },
    ],
  };
};
export default open;
