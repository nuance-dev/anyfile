import { esc } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

type RecordData = Record<string, unknown>;
const object = (x: unknown): x is RecordData => !!x && typeof x === 'object' && !Array.isArray(x);
const text = (x: unknown) => typeof x === 'string' ? x.trim() : '';

// Bound allocations before parsing, even for a tiny export padded with deeply nested arrays.
function parse(bytes: Uint8Array): unknown {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('This annotation file exceeds 4 MiB.');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  let quoted = false, depth = 0, containers = 0;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted && c === '\\') { i++; continue; }
    if (c === '"') quoted = !quoted;
    if (quoted) continue;
    if (c === '{' || c === '[') {
      if (++depth > 32 || ++containers > 50000) throw new Error('This annotation file is too complex.');
    } else if (c === '}' || c === ']') depth--;
  }
  return JSON.parse(source);
}

const css = `
article { margin: 1.35em 0; overflow-wrap: anywhere }
article p { margin: .35em 0; white-space: pre-wrap }
aside { font: .88em/1.55 var(--sans); white-space: pre-wrap; margin-block: .7em; padding-inline-start: .9em; border-inline-start: 2px solid var(--rule) }
details, .chapter { color: var(--soft); font: .77em/1.55 var(--sans) }
summary { font-weight: 500 }
.chapter { margin-bottom: .45em }
mark.green { background: #63c98d55 }
mark.blue { background: #5dacf955 }
mark.pink { background: #ff88ab55 }
mark.purple { background: #b48df955 }
mark.yellow { background: #f8ce285e }
mark.plain { background: none; text-decoration: underline; text-underline-offset: .17em }
@media (prefers-color-scheme: dark) { mark { color: inherit } }
`;

function excerpt(a: RecordData, value: string) {
  const s = object(a.style) ? a.style : {};
  const color = s.kind === 'color' && typeof s.which === 'string' && ['yellow', 'green', 'blue', 'pink', 'purple'].includes(s.which) ? s.which : 'plain';
  return `<mark class="${color}">${esc(value)}</mark>`;
}

// A CFI is an address inside the book. Keep it verbatim, without making a link or inferring page numbers.
function location(a: RecordData, bookmark: boolean) {
  const path = bookmark ? text(a.pos) : [text(a.spine_name), [text(a.start_cfi), text(a.end_cfi)].filter(Boolean).join(' – ')].filter(Boolean).join(' · ');
  const stamp = text(a.timestamp);
  if (!path && !stamp) return '';
  const day = /^\d{4}-\d\d-\d\dT/.test(stamp) ? stamp.slice(0, 10) : '';
  return `<details><summary>${[day, path ? 'Location' : 'Time'].filter(Boolean).join(' · ')}</summary>${path ? `<div dir="ltr">${esc(path)}</div>` : ''}${esc(stamp)}</details>`;
}

const open: Open = (id, { bytes }) => {
  const doc = parse(bytes);
  const collection = id === 'calibre-collection', bookmarks = id === 'calibre-bookmarks';
  if (!object(doc) || !(collection || bookmarks || id === 'calibre-highlights') ||
    doc.type !== (collection ? 'calibre_annotation_collection' : bookmarks ? 'bookmarks' : 'calibre_highlights') ||
    (!bookmarks && doc.version !== 1)) throw new Error('Unrecognised Calibre export.');
  const entries = collection ? doc.annotations : bookmarks ? doc.entries : doc.highlights;
  if (!Array.isArray(entries) || entries.length > 5000) throw new Error('Expected at most 5,000 annotations.');

  const groups = new Map<string, string[]>(), books = new Set<number>();
  let marked = 0, saved = 0, notes = 0, skipped = 0;
  for (const a of entries) {
    if (!object(a) || a.removed) { skipped++; continue; }
    const bookmark = bookmarks || (collection && a.type === 'bookmark');
    const value = text(bookmark ? a.title : a.highlighted_text);
    if (!value || (a.type !== undefined && a.type !== (bookmark ? 'bookmark' : 'highlight')) ||
      (bookmark && (a.pos_type !== 'epubcfi' || !/^epubcfi\(\/\d+[^\r\n]*\)$/.test(text(a.pos))))) { skipped++; continue; }
    let group = '';
    if (collection) {
      if (typeof a.book_id !== 'number' || !Number.isSafeInteger(a.book_id) || a.book_id <= 0 || !text(a.format)) { skipped++; continue; }
      group = `Book ${a.book_id} · ${text(a.format)}`;
      books.add(a.book_id);
    }
    const chapter = Array.isArray(a.toc_family_titles) && a.toc_family_titles.length <= 32 ? a.toc_family_titles.map(text).filter(Boolean).join(' › ') : '';
    const note = text(a.notes);
    if (bookmark) saved++; else marked++;
    if (note) notes++;
    const label = chapter ? `<div class="chapter" dir="auto">${esc(chapter)}</div>` : '';
    const content = bookmark ? `<strong>${esc(value)}</strong>` : excerpt(a, value);
    const comment = note ? `<aside dir="auto">${esc(note)}</aside>` : '';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(`<article>${label}<p dir="auto">${content}</p>${comment}${location(a, bookmark)}</article>`);
  }
  if (!groups.size) throw new Error('No readable Calibre annotations.');
  const title = collection ? 'Annotations' : bookmarks ? 'Bookmarks' : 'Highlights';
  const html = `<h1>${title}</h1>` + Array.from(groups, ([name, items]) => (name ? `<h2>${esc(name)}</h2>` : '') + items.join('')).join('');
  return { view: { kind: 'doc', html, css }, facts: { Books: books.size || undefined, Highlights: marked || undefined,
    Bookmarks: saved || undefined, Notes: notes || undefined, 'Skipped entries': skipped || undefined } };
};

export default open;
