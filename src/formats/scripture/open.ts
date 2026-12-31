import type { Open } from '../../core/types.ts';
import { esc, Xml } from '../../core/bytes.ts';

// USFM 3.1 uses the same mixed content in both serializations. USJ calls
// the element name "type", the style "marker", and the children "content".
function usj(text: string) {
  let left = 150000;
  function element(v: unknown, depth: number): Xml {
    if (!v || typeof v !== 'object' || depth > 48 || --left < 0) throw new Error('Invalid USJ element');
    const item = v as Record<string, unknown>;
    if (typeof item.type !== 'string') throw new Error('Missing USJ type');
    const node = new Xml(item.type);
    for (const key of ['version', 'marker', 'code', 'number', 'pubnumber', 'caller', 'eid']) {
      const value = item[key];
      if (typeof value === 'string') node.attr[key === 'marker' ? 'style' : key] = value;
    }
    if (item.content !== undefined) {
      if (!Array.isArray(item.content) || item.content.length > 150000) throw new Error('Invalid USJ content');
      for (const child of item.content) node.kids.push(typeof child === 'string' ? child : element(child, depth + 1));
    }
    return node;
  }
  return element(JSON.parse(text), 0);
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('Book too large');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  // Bound allocation before building a tree, including for deeply nested input.
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ((id === 'usx' ? c === '<' : c === '{' || c === '[') && ++count > 300000) throw new Error('Book too complex');
  }
  const root = id === 'usx' ? Xml.parse(text).nodes[0] : usj(text);
  const book = root?.nodes[0];
  if (root?.tag !== (id === 'usx' ? 'usx' : 'USJ') || !root.attr.version || book?.tag !== 'book' ||
      book.attr.style !== 'id' || !/^[A-Z0-9]{3}$/.test(book.attr.code)) throw new Error('Missing scripture book ID');

  let chapters = 0, verses = 0, figures = 0, simplified = false, hasText = false;
  const notes: string[] = [];
  function render(node: Xml | string, depth: number): string {
    if (depth > 48) throw new Error('Book nested too deeply');
    if (typeof node === 'string') {
      if (node.trim()) hasText = true;
      return esc(node);
    }
    const { tag, attr: a } = node, style = a.style ?? '';
    if (tag === 'book' || tag === 'ms' || tag === 'para' && /^(h\d?|toc[a]?\d?|rem|sts|ide|usfm|restore)$/.test(style)) return '';
    if (tag === 'chapter' || tag === 'verse') {
      // USX uses separate end milestones. A verse may span paragraphs.
      if (a.eid) return '';
      if (!a.number) throw new Error('Missing chapter or verse number');
      const label = esc(a.pubnumber || a.number);
      if (tag === 'chapter') { chapters++; return `<h2>${label}</h2>`; }
      verses++;
      return `<sup class="verse">${label}</sup> `;
    }
    const body = node.kids.map(child => render(child, depth + 1)).join('');
    if (tag === 'para') {
      if (/^i?mt1?$/.test(style)) return `<h1>${body}</h1>`;
      if (/^(i?mt[2-4]|mte\d?|ms\d?|is\d?|s1?)$/.test(style)) return `<h3>${body}</h3>`;
      if (/^s[2-5]$/.test(style)) return `<h4>${body}</h4>`;
      if (/^(sp|d|r)$/.test(style)) return `<p><em>${body}</em></p>`;
      if (style === 'b') return '<br>';
      const line = /^(?:i?q|qm|li|ili|pi)([1-4]?)$/.exec(style);
      if (line) return `<p style="margin-inline-start:${Number(line[1] || 1) * 1.5}em;text-indent:-1em">${body}</p>`;
      if (!/^(p|m|ip|im|po|nb)$/.test(style)) simplified = true;
      return `<p>${body}</p>`;
    }
    if (tag === 'char') {
      if (/^(it|em|add|fq|fqa|qt|bk|k)$/.test(style)) return `<em>${body}</em>`;
      if (/^(bd|fr|xo|fk)$/.test(style)) return `<strong>${body}</strong>`;
      if (style === 'bdit') return `<strong><em>${body}</em></strong>`;
      if (style === 'sup') return `<sup>${body}</sup>`;
      if (/^(sc|nd)$/.test(style)) return `<span style="font-variant:small-caps">${body}</span>`;
      if (!/^(ft|xt|w|no)$/.test(style)) simplified = true;
      return body;
    }
    if (tag === 'note') {
      const n = notes.length + 1, mark = a.caller && !/^[+-]$/.test(a.caller) ? esc(a.caller) : n;
      notes.push(`<li id="fn${n}">${body}</li>`);
      return a.caller === '-' ? '' : `<sup><a role="doc-noteref" href="#fn${n}">[${mark}]</a></sup>`;
    }
    if (tag === 'table') return `<table>${body}</table>`;
    if (tag === 'row') return `<tr>${body}</tr>`;
    if (tag === 'cell') return style.startsWith('th') ? `<th>${body}</th>` : `<td>${body}</td>`;
    if (tag === 'figure') { figures++; return `<em>${body}</em>`; }
    if (tag === 'optbreak') return '<wbr>';
    if (tag !== 'ref' && tag !== 'sidebar') simplified = true;
    return body;
  }
  let html = root.nodes.map(node => render(node, 0)).join('');
  if (!hasText) throw new Error('No reading text');
  if (notes.length) html += `<section class="footnotes"><ol>${notes.join('')}</ol></section>`;
  return {
    view: { kind: 'doc', html, css: '.verse { font-weight: 600; opacity: .75; margin-inline-start: .2em }' },
    facts: { Book: book.attr.code, Version: root.attr.version, Chapters: chapters, 'Verse markers': verses,
      Notes: notes.length, 'Images omitted': figures || undefined, Formatting: simplified ? 'Some styles shown as plain text' : undefined },
  };
};

export default open;
