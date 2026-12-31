import { decodeText, esc, Xml, Zip } from '../../core/bytes.ts';
import type { Bytes, Open } from '../../core/types.ts';
import { namespace } from './meta.ts';

const maxBook = 16 << 20;

// Bound the directory before Zip allocates one entry per file. A duplicate
// name must not be allowed to replace the locator or the manuscript.
function project(bytes: Bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (v.getUint32(i, true) !== 0x06054b50) continue;
    const count = v.getUint16(i + 10, true);
    if (count > 4096 || v.getUint32(i + 16, true) === 0xffffffff ||
        i + 22 + v.getUint16(i + 20, true) !== bytes.length) break;
    const zip = new Zip(bytes);
    if (zip.entries.size !== count) break;
    return zip;
  }
  throw new Error('Invalid or oversized BrailleBlaster directory');
}

async function member(zip: Zip, path: string, limit: number) {
  const e = zip.entries.get(path);
  if (!e || e.dir || e.encrypted || !e.size || e.size > limit || e.packed > limit + 65536 ||
      (e.method === 0 && e.packed !== e.size)) throw new Error('Invalid or oversized BrailleBlaster member');
  const bytes = await zip.read(path, limit);
  if (bytes.length !== e.size) throw new Error('Wrong BrailleBlaster member size');
  return bytes;
}

async function manuscript(zip: Zip) {
  let path: string;
  if (zip.has('bbx_location')) {
    path = decodeText(await member(zip, 'bbx_location', 4096)).trim().replace(/^\//, '');
  } else {
    // Earlier projects could omit the pointer. Never guess between manuscripts.
    const books = zip.list().filter(e => /\.bbx$/i.test(e.path));
    if (books.length !== 1) throw new Error('No unique BrailleBlaster manuscript');
    path = books[0].path;
  }
  if (!/\.bbx$/i.test(path) || /[\\:\x00-\x1f]/.test(path) || path.split('/').some(p => !p || p === '.' || p === '..'))
    throw new Error('Invalid BrailleBlaster manuscript path');
  return member(zip, path, maxBook);
}

function print(bytes: Bytes) {
  if (bytes.length > maxBook) throw new Error('BrailleBlaster manuscript too large');
  const xml = decodeText(bytes);
  if (/<!DOCTYPE/i.test(xml) || !/<\/bbdoc\s*>\s*$/.test(xml)) throw new Error('Invalid BrailleBlaster XML');
  let tags = 0;
  for (const c of xml) if (c === '<' && ++tags > 250000) throw new Error('Too many BrailleBlaster elements');
  const roots = Xml.parse(xml).nodes, root = roots[0];
  if (roots.length !== 1 || root.tag !== 'bbdoc' || root.attr.xmlns !== namespace) throw new Error('Not a BrailleBlaster document');
  const body = root.nodes.find(n => n.tag === 'blocklist' || (n.tag === 'SECTION' && n.attr['bb:type'] === 'ROOT'));
  if (!body) throw new Error('Missing BrailleBlaster body');

  let blocks = 0, omitted = false, translation = false, flattened = false;
  // Later files use SECTION/BLOCK/INLINE. Older ones have blocklist/block/tme,
  // with cached translations immediately after the corresponding print runs.
  function render(n: Xml, depth: number, inline: boolean): string {
    if (depth > 64) throw new Error('BrailleBlaster nesting too deep');
    const tag = n.tag, a = n.attr, type = a['bb:type'] ?? a.type;
    if (tag === 'utd:newLine') return '<br>';
    if (tag === 'utd:brl') { translation = true; return ''; }
    if (type === 'IMAGE' || tag.startsWith('m:')) { omitted = true; return ''; }
    const block = tag === 'BLOCK' || tag === 'block';
    const run = tag === 'INLINE' || tag === 'SPAN' || tag === 'tme';
    if (!block && !run && !['SECTION', 'CONTAINER', 'blocklist'].includes(tag)) { omitted = true; return ''; }
    const inside = block || (run && inline);
    if (type === 'TABLE' || type === 'TABLE_CELL') flattened = true;
    const text = n.kids.map(k => typeof k === 'string' ? inside ? esc(k) : '' : render(k, depth + 1, inside)).join('');
    if (!text.trim()) return run ? text : '';
    if (run) {
      const emphasis = a['bb:emphasis'] ?? a.emphasis ?? '';
      let s = text;
      if (/\bITALICS?\b/.test(emphasis)) s = '<em>' + s + '</em>';
      if (/\bBOLD\b/.test(emphasis)) s = '<strong>' + s + '</strong>';
      return s;
    }
    if (tag === 'CONTAINER' && type === 'LIST') return '<ul>' + text + '</ul>';
    if (tag === 'CONTAINER' && type === 'BOX') return '<blockquote>' + text + '</blockquote>';
    if (!block || a['bb:blankDocPlaceholder'] === 'true' && n.nodes.some(c => c.tag === 'CONTAINER')) return text;
    if (++blocks > 30000) throw new Error('Too many BrailleBlaster blocks');
    const style = a['utd:overrideStyle'] ?? a.overrideStyle ?? a['utd-style'];
    const element = type === 'LIST_ITEM' ? 'li' : style === 'Centered Heading' ? 'h1'
      : style === 'Cell 5 Heading' || style === 'Cell 7 Heading' ? 'h2' : 'p';
    return '<' + element + '>' + text + '</' + element + '>';
  }
  const html = render(body, 0, false);
  if (!blocks || !html.replace(/<[^>]*>/g, '').trim()) throw new Error('No readable BrailleBlaster text');
  return { html, blocks, omitted, translation, flattened };
}

const open: Open = async (id, { bytes }) => {
  if (bytes.length > 64 << 20) throw new Error('BrailleBlaster project too large');
  const zip = id === 'bbz' ? project(bytes) : undefined;
  const { html, blocks, omitted, translation, flattened } = print(zip ? await manuscript(zip) : bytes);
  const facts: Record<string, string | number> = { 'Print blocks': blocks };
  if (flattened) facts.Tables = 'Shown in reading order';
  if (omitted) facts.Content = 'Some non-text elements omitted';
  const view = { kind: 'doc' as const, html };
  if (zip?.has('document.brf')) {
    try {
      const saved = await member(zip, 'document.brf', 128 << 10);
      if (/[\r\n\f]{256}/.test(decodeText(saved))) throw new Error('Excessive page breaks');
      const { brf } = await import('../text-art/braille.ts');
      return { view, facts, also: [{ name: 'Saved braille', view: brf(saved).view }] };
    } catch { facts.Braille = 'Saved braille unreadable or too large'; }
  } else if (translation || zip?.has('document.pef')) facts.Braille = 'Print text only';
  return { view, facts };
};
export default open;
