import type { Open } from '../../core/types.ts';
import { decodeText, esc, Xml } from '../../core/bytes.ts';

// DAISY 3 text content. Build fresh markup and keep only local fragment links.
// Xml skips DTDs and does not load external entities, stylesheets or media.
const same = /^(p|h[1-6]|em|strong|sub|sup|abbr|code|kbd|samp|q|cite|blockquote|address|li|dl|dt|dd|table|thead|tbody|tfoot|tr|td|th|span|div|bdo)$/;
const tags = new Map(Object.entries({
  doctitle: 'h1', covertitle: 'h2', docauthor: 'address', byline: 'address', author: 'address',
  poem: 'blockquote', linegroup: 'div', line: 'div', linenum: 'small', sidebar: 'aside',
  note: 'aside', annotation: 'aside', prodnote: 'aside', imggroup: 'figure', acronym: 'abbr',
  bridgehead: 'h6', speaker: 'strong', stage: 'em',
}));

// The DTD fills in the version and this namespace when a file leaves them out.
const space = 'http://www.daisy.org/z3986/2005/dtbook/';

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('This DTBook is too large to display.');
  const s = decodeText(bytes);
  // Bound tree size, attributes and escaping work before parsing.
  let tokens = 0;
  for (let i = 0; i < s.length; i++) {
    if (/[<>=&"']/.test(s[i]) && ++tokens > 450000) throw new Error('This DTBook is too complex to display.');
  }
  const roots = Xml.parse(s).nodes, root = roots[0], book = root?.one('book');
  const prefix = root?.tag.match(/^([\w.-]+):dtbook$/)?.[1];
  if (roots.length !== 1 || !root.is('dtbook') || !book || !/^2005-[123]$/.test(root.attr.version ?? '2005-3') ||
      (root.attr[prefix ? 'xmlns:' + prefix : 'xmlns'] ?? space) !== space ||
      !s.includes('</' + root.tag + '>')) throw new Error('This is not a complete DAISY 3 text document.');

  let pages = 0, images = 0, audio = false, readable = false;
  const out: string[] = [];
  function text(t: string) {
    if (/\S/.test(t)) readable = true;
    out.push(esc(t));
  }
  function render(x: Xml, parent = '', depth = 0, level = 0) {
    if (depth > 80) throw new Error('This DTBook is nested too deeply.');
    const name = x.tag.slice(x.tag.indexOf(':') + 1), a = x.attr;
    if (/^(script|style|link|head|meta)$/.test(name)) return;
    if (a.smilref) audio = true;
    if (name === 'br') { out.push('<br>'); return; }
    if (name === 'img') {
      images++;
      if (a.alt) { out.push('<em>'); text(a.alt); out.push('</em>'); }
      return;
    }
    let tag = same.test(name) ? name : tags.get(name), extra = '';
    if (/^level[1-6]?$/.test(name)) { level++; tag = 'section'; }
    if (name === 'hd') tag = 'h' + Math.min(6, level || 1);
    if (name === 'caption') tag = parent === 'table' ? 'caption' : 'figcaption';
    if (name === 'list') {
      tag = a.type === 'ol' ? 'ol' : 'ul';
      if (a.type === 'pl') extra = ' style="list-style:none"';
      if (tag === 'ol' && /^\d{1,8}$/.test(a.start)) extra += ' start="' + a.start + '"';
      if (tag === 'ol' && /^[1aAiI]$/.test(a.enum)) extra += ' type="' + a.enum + '"';
    }
    if (name === 'pagenum') {
      pages++;
      tag = 'small';
      const label = x.kids.filter(k => typeof k === 'string').join('').trim();
      extra = ' role="doc-pagebreak" aria-label="' + esc(label) + '"';
    }
    if (name === 'note') extra = ' role="doc-footnote"';
    const ref = name === 'noteref' || name === 'annoref';
    if (ref || name === 'a') {
      const href = ref ? a.idref : a.href;
      if (href?.startsWith('#') && href.length > 1) { tag = 'a'; extra = ' href="#dt-' + esc(href.slice(1)) + '"' + (ref ? ' role="doc-noteref"' : ''); }
    }
    const lang = a['xml:lang'];
    if (a.id || lang || a.dir) tag ??= /^(book|frontmatter|bodymatter|rearmatter)$/.test(name) ? 'div' : 'span';
    if (a.id) extra += ' id="dt-' + esc(a.id) + '"';
    if (lang) extra += ' lang="' + esc(lang) + '"';
    if (a.dir === 'rtl' || a.dir === 'ltr') extra += ' dir="' + a.dir + '"';
    if (ref) out.push('<sup>');
    if (tag) out.push('<' + tag + extra + '>');
    if (name === 'pagenum') out.push(' [');
    for (const child of x.kids) {
      if (typeof child === 'string') text(child);
      else render(child, name, depth + 1, level);
    }
    if (name === 'pagenum') out.push('] ');
    if (tag) out.push('</' + tag + '>');
    if (ref) out.push('</sup>');
  }
  render(book);
  if (!readable) throw new Error('There is no readable text in this DTBook.');
  const lang = root.attr['xml:lang'];
  const dir = root.attr.dir;
  const body = '<body' + (lang ? ' lang="' + esc(lang) + '"' : '') + (dir === 'rtl' || dir === 'ltr' ? ' dir="' + dir + '"' : '') + '>';
  return {
    view: { kind: 'doc', html: body + out.join('') + '</body>' },
    facts: { Version: root.attr.version, Language: lang, 'Print page markers': pages || undefined,
      Images: images ? 'Only image descriptions are shown' : undefined, Audio: audio ? 'Synchronized narration is not played' : undefined },
  };
};
export default open;
