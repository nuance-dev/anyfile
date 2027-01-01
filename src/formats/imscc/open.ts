import type { Bytes, Open } from '../../core/types.ts';
import { decodeText, esc, Xml, Zip } from '../../core/bytes.ts';

// Limit the central directory before Zip builds its index. No ZIP64.
function archive(bytes: Bytes) {
  if (bytes.length > 128 << 20) throw Error('Cartridge too large');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const start = Math.max(0, bytes.length - 66000);
  let e = bytes.length - 22;
  while (e >= start && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < start || v.getUint16(e + 10, true) > 8192 ||
      v.getUint32(e + 16, true) === 0xffffffff) throw Error('Invalid or oversized cartridge directory');
  return new Zip(bytes);
}

function parse(s: string) {
  let tags = 0;
  for (const c of s) if (c === '<' && ++tags > 20000) throw Error('Too many elements');
  const root = Xml.parse(s);
  function check(x: Xml, depth: number) {
    if (depth > 64) throw Error('Too deeply nested');
    for (const k of x.nodes) check(k, depth + 1);
  }
  check(root, 0);
  return root;
}

// Rebuild only reading markup. No source attributes, URLs, or active elements.
const allowed = new Set('p div h1 h2 h3 h4 h5 h6 em strong i b u sub sup pre code ul ol li dl dt dd blockquote table thead tbody tr th td caption'.split(' '));
const hidden = new Set('head title script style iframe object embed svg math template noscript audio video canvas'.split(' '));
function lesson(s: string) {
  let hasText = false;
  function render(x: Xml | string): string {
    if (typeof x === 'string') { if (x.trim()) hasText = true; return esc(x); }
    const tag = x.tag.toLowerCase();
    if (hidden.has(tag)) return '';
    // HTML void tags need not have an end tag, so Xml may put later text inside them.
    const content = x.kids.map(render).join('');
    if (tag === 'br' || tag === 'hr') return `<${tag}>${content}`;
    if (tag === 'img' && x.attr.alt) return render(x.attr.alt) + content;
    return allowed.has(tag) ? `<${tag}>${content}</${tag}>` : content;
  }
  const html = render(parse(s));
  return hasText ? html : '';
}

const plain = (text: string) => text.trim() ? '<p>' + esc(text).replace(/\r?\n/g, '<br>') + '</p>' : '';

const open: Open = async (_, { bytes }) => {
  const zip = archive(bytes);
  let budget = 4 << 20;
  async function read(href: string) {
    if (href.length > 4096) throw Error('Resource path too long');
    const path = decodeURIComponent(href.split(/[?#]/, 1)[0]).replace(/^\.\//, '');
    const entry = zip.entries.get(path);
    if (!entry || /[:\\\0]/.test(path) || path.startsWith('/') || path.split('/').includes('..') ||
        entry.size > 1 << 20 || entry.packed > 2 << 20 || (budget -= entry.size + entry.packed) < 0)
      throw Error('Unavailable cartridge resource');
    const data = await zip.read(path, entry.size);
    if (data.length !== entry.size) throw Error('Wrong resource length');
    return decodeText(data);
  }

  const manifest = parse(await read('imsmanifest.xml')).one('manifest');
  const ns = manifest?.attr[manifest.tag === 'manifest' ? 'xmlns' : 'xmlns:' + manifest.tag.split(':')[0]] ?? '';
  if (!manifest || !/^https?:\/\/www\.imsglobal\.org\/xsd\/(?:imsccv1p[0-3]|imscc_v1p[0-3]|imscp_v1p[12])(?:\/imscp_v1p1)?$/.test(ns))
    throw Error('Not an IMS Common Cartridge');

  const metadata = manifest.one('metadata');
  const org = manifest.one('organizations')?.one('organization');
  const title = metadata?.one('lom')?.one('general')?.one('title')?.one('string')?.text.trim() || org?.one('title')?.text.trim();
  const resources = new Map((manifest.one('resources')?.of('resource') ?? []).map(r => [r.attr.identifier, r]));
  const parts = title ? ['<h1>' + esc(title) + '</h1>'] : [];
  let count = 0, omitted = 0, items = 0, remaining = 50000;
  const heading = (s: string, level: number) => {
    const h = Math.min(6, level);
    if (s) parts.push(`<h${h}>${esc(s)}</h${h}>`);
  };

  async function show(r: Xml | undefined, label: string, level: number) {
    if (!r) { omitted++; return; }
    const { type, href } = r.attr;
    let body = '';
    try {
      if (type === 'webcontent' && href && href.length <= 4096) {
        if (/\.x?html?([?#]|$)/i.test(href)) body = lesson(await read(href));
        else if (/\.txt([?#]|$)/i.test(href)) body = plain(await read(href));
      } else if (/^ims(dt|wl)_xmlv1p[0-3]$/.test(type)) {
        const doc = parse(await read(r.one('file')?.attr.href ?? ''));
        const descriptor = doc.one(type.startsWith('imsdt') ? 'topic' : 'webLink');
        label ||= descriptor?.one('title')?.text.trim() ?? '';
        const text = descriptor?.one('text'), url = descriptor?.one('url')?.attr.href;
        if (text) {
          const prompt = text.attr.texttype?.toLowerCase() === 'text/html' ? lesson(text.text) : plain(text.text);
          if (prompt) body = '<blockquote>' + prompt + '</blockquote>';
        } else if (url) body = '<p><code>' + esc(url) + '</code></p>';
      }
    } catch { /* Keep the rest of the course readable. */ }
    if (!body) { omitted++; return; }
    // Repeated references can otherwise produce a very large document tree.
    for (const c of body) if (c === '<' && --remaining < 0) throw Error('Too much cartridge content');
    heading(label, level);
    parts.push(body);
    count++;
  }

  async function walk(node: Xml, depth: number) {
    for (const item of node.of('item')) {
      if (++items > 1000) throw Error('Too many course items');
      const label = item.one('title')?.text.trim() ?? '', ref = item.attr.identifierref;
      if (ref) await show(resources.get(ref), label, depth);
      else heading(label, depth);
      await walk(item, depth + (label ? 1 : 0));
    }
  }
  if (org) await walk(org, title ? 2 : 1);
  else {
    if (resources.size > 1000) throw Error('Too many resources');
    for (const r of resources.values()) await show(r, '', 2);
  }
  if (!count) throw Error('No readable cartridge content');
  return { view: { kind: 'doc', html: parts.join('\n') }, facts: {
    Version: metadata?.one('schemaversion')?.text.trim(), Resources: count,
    'Skipped resources': omitted || undefined, Preview: 'Static text and tables only. Media and attachments omitted.',
  } };
};
export default open;
