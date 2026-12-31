// Opens the package, whether a ZIP, one flat XML file or an object inside another document, and brings the StarOffice dialect up to today's names.
import { decodeText, Xml, Zip } from '../../core/bytes.ts';
import type { Blobby, Bytes } from '../../core/types.ts';

export const kids = (x: Xml | undefined | null) => x?.nodes ?? [];
export type Kind = 'text' | 'spreadsheet' | 'presentation' | 'drawing' | 'chart' | 'formula' | 'database' | 'unknown';
const LIMIT = 4e8;

export class Pack {
  readonly content: Xml; readonly common: Xml | null; readonly meta: Xml | null; readonly old: boolean; readonly kind: Kind; readonly body: Xml; readonly zip: Zip | null; readonly base: string;
  constructor(content: Xml, common: Xml | null, meta: Xml | null, zip: Zip | null, base: string) {
    const root = kids(content)[0]; if (!root) throw new Error('This file is empty.'); this.zip = zip; this.base = base;
    this.old = /openoffice\.org\/2000/.test(root.attr['xmlns:office'] ?? ''); if (this.old) { renew(content); if (common) renew(common); }
    this.content = root; this.common = common ? kids(common)[0] ?? null : root.is('office:document') ? root : null; this.meta = (meta ?? root).find('office:meta') ?? null;
    if (root.is('math')) { this.kind = 'formula'; this.body = root; return; }
    const b = root.one('office:body'); if (!b) throw new Error('This file has no content in it.');
    const inner = kids(b).find(k => /^office:(text|spreadsheet|presentation|drawing|chart|database)$/.test(k.tag)); this.body = inner ?? b; this.kind = (inner?.tag.slice(7) as Kind) ?? 'unknown';
  }
  static async open(b: Bytes): Promise<Pack> {
    if (b[0] !== 0x50 || b[1] !== 0x4b) { const x = Xml.parse(decodeText(b)); if (!x.nodes.length) throw new Error('This file is damaged.'); return new Pack(x, null, null, null, ''); }
    const zip = new Zip(b); if (zip.has('META-INF/manifest.xml') && /encryption-data/.test(await zip.text('META-INF/manifest.xml').catch(() => ''))) throw new Error('This file is locked with a password.');
    return Pack.at(zip, '');
  }
  private static async at(zip: Zip, base: string): Promise<Pack> {
    const part = async (n: string) => { const e = zip.entries.get(base + n); if (!e) return null; if (e.size > LIMIT) throw new Error('This file is too big to open.'); return Xml.parse(decodeText(await zip.read(base + n))); };
    const c = await part('content.xml'); if (!c) throw new Error('This file has no content in it.'); return new Pack(c, await part('styles.xml').catch(() => null), await part('meta.xml').catch(() => null), zip, base);
  }
  private path(href: string) { let p = href.replace(/^#/, '').replace(/^\.\//, '').replace(/\/$/, ''); try { p = decodeURIComponent(p); } catch { /* as written */ } return this.base + p; }
  async read(href: string): Promise<Bytes | null> { if (!this.zip || /^[a-z]+:/i.test(href)) return null; for (const p of [this.path(href), this.path(href).slice(this.base.length)]) { const e = this.zip.entries.get(p); if (e && e.size < LIMIT) return this.zip.read(p); } return null; }
  /** A document inside this one. */
  async inner(o: Xml): Promise<Pack | null> {
    const own = kids(o).find(k => k.is('office:document') || k.is('math')); if (own) { const r = new Xml('#root'); r.kids.push(own); return new Pack(r, null, null, null, ''); }
    const h = o.attr['xlink:href']; if (!h || !this.zip) return null; const p = this.path(h) + '/'; return this.zip.has(p + 'content.xml') ? Pack.at(this.zip, p) : null;
  }
  get facts() { const m = this.meta, t = (n: string) => m?.find(n)?.text.trim() || undefined; return { Title: t('dc:title'), Program: t('meta:generator')?.replace(/\/.*|\$.*/, '').replace(/_/g, ' ') }; }
}

const TAGS: Record<string, string> = { 'text:ordered-list': 'text:list', 'text:unordered-list': 'text:list', 'text:footnote': 'text:note', 'text:endnote': 'text:note', 'text:footnote-citation': 'text:note-citation', 'text:endnote-citation': 'text:note-citation', 'text:footnote-body': 'text:note-body', 'text:endnote-body': 'text:note-body', 'style:page-master': 'style:page-layout', 'style:font-decl': 'style:font-face', 'office:font-decls': 'office:font-face-decls', 'draw:transparency': 'draw:opacity' };
const ATTRS: Record<string, string> = { 'style:page-master-name': 'style:page-layout-name', 'style:text-background-color': 'fo:background-color', 'draw:shadow-transparency': 'draw:shadow-opacity', 'draw:transparency': 'draw:opacity', 'draw:transparency-name': 'draw:opacity-name', 'style:text-crossing-out': 'style:text-line-through-style' };
const FRAMED = /^draw:(text-box|image|object|object-ole|plugin|applet|floating-frame)$/, PLACE = /^(svg:(x|y|width|height)|draw:(style-name|text-style-name|name|z-index|transform|layer|id)|presentation:|text:anchor|table:end)/;
const turn = (v: string) => /%$/.test(v) ? `${100 - parseFloat(v)}%` : v;
function renew(x: Xml) {
  for (let i = 0; i < x.kids.length; i++) {
    const k = x.kids[i]; if (typeof k === 'string') continue; const a = k.attr;
    if (k.tag === 'text:endnote') a['text:note-class'] = 'endnote'; const t = k.tag; k.tag = TAGS[t] ?? t; if (t === 'draw:transparency') for (const n of ['draw:start', 'draw:end']) if (a[n]) a[n] = turn(a[n]);
    for (const n in a) {
      if (ATTRS[n]) { a[ATTRS[n]] ??= /transparency$/.test(n) ? turn(a[n]) : n === 'style:text-crossing-out' ? (a[n] === 'none' ? 'none' : 'solid') : a[n]; }
      else if (n === 'svg:stroke-opacity') a[n] = turn(a[n]); else if (n === 'style:family' && a[n] === 'graphics') a[n] = 'graphic';
      else if (n === 'style:text-underline') a['style:text-underline-style'] = a[n] === 'none' ? 'none' : /dot/.test(a[n]) ? 'dotted' : /dash/.test(a[n]) ? 'dash' : /wave/.test(a[n]) ? 'wave' : 'solid';
      else if (/^table:(value-type|value|date-value|time-value|boolean-value|string-value|currency)$/.test(n)) a['office:' + n.slice(6)] ??= a[n];
    }
    if (k.tag === 'style:font-face' && a['fo:font-family']) a['svg:font-family'] ??= a['fo:font-family']; if (k.tag === 'text:h' && a['text:level']) a['text:outline-level'] ??= a['text:level'];
    if (a['chart:class'] && !a['chart:class'].includes(':')) a['chart:class'] = 'chart:' + a['chart:class'];
    if (FRAMED.test(k.tag) && x.tag !== 'draw:frame') { const f = new Xml('draw:frame'); for (const n in a) if (PLACE.test(n)) { f.attr[n] = a[n]; delete a[n]; } f.kids.push(k); x.kids[i] = f; renew(k); continue; }
    if (k.tag === 'office:body') { const c = /^(text|spreadsheet|presentation|drawing|chart)$/.exec(x.attr['office:class'] ?? '')?.[1] ?? (/^online-text|text-global$/.test(x.attr['office:class'] ?? '') ? 'text' : null); if (c) { const w = new Xml('office:' + c); w.kids = k.kids; k.kids = [w]; } }
    renew(k);
  }
}

/* Pictures */
export interface Pic extends Blobby { w: number; h: number }   // CSS pixels, 0 when not known
const be = (b: Bytes, i: number) => ((b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) >>> 0), le = (b: Bytes, i: number) => (b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24) >>> 0;
const via = async (family: () => Promise<{ default: import('../../core/types.ts').Open }>, id: string, data: Bytes): Promise<Pic | null> => {
  const { view: v } = await (await family()).default(id, { name: 'picture', ext: id, bytes: data, sibling: async () => null });
  if (v.kind === 'pages' && 'pages' in v && v.pages[0]?.svg) { const p = v.pages[0]; return { type: 'image/svg+xml', data: new TextEncoder().encode(p.svg!.replace(/^<svg /, `<svg width="${p.w}" height="${p.h}" preserveAspectRatio="none" `)), w: p.w, h: p.h }; }
  if (v.kind === 'image') { if (v.blob) return { ...v.blob, w: v.w, h: v.h }; if (v.rgba) return { type: 'image/png', data: await (await import('../notes-ink/png.ts')).png(v.w, v.h, new Uint8Array(v.rgba.buffer, v.rgba.byteOffset, v.rgba.byteLength)), w: v.w, h: v.h }; } return null;
};
/** Browsers cannot show every picture that offices could hold; the rest is redrawn. */
export async function picture(b: Bytes): Promise<Pic | null> {
  if (b.length < 12) return null; const m = be(b, 0), type = (t: string, w = 0, h = 0): Pic => ({ type: t, data: b, w, h });
  if (m === 0x89504e47) { let w = be(b, 16), h = be(b, 20), at = 8; while (at + 12 < b.length && at < 4096) { const n = be(b, at), k = be(b, at + 4); if (k === 0x70485973 && b[at + 16] === 1) { const x = be(b, at + 8), y = be(b, at + 12); if (x > 400 && y > 400) { w = w / x * 3779.53; h = h / y * 3779.53; } } if (k === 0x49444154) break; at += n + 12; } return type('image/png', w, h); }
  if (m >>> 8 === 0xffd8ff) { let p = 2, w = 0, h = 0, k = 1; while (p + 9 < b.length) { if (b[p] !== 0xff) { p++; continue; } const c = b[p + 1]; if (c === 0xff) { p++; continue; } if (c === 0xe0 && b[p + 4] === 0x4a) { const u = b[p + 11], d = b[p + 12] << 8 | b[p + 13]; if (u === 1 && d > 20) k = 96 / d; else if (u === 2 && d > 8) k = 96 / (d * 2.54); } if (c >= 0xc0 && c <= 0xcf && c !== 0xc4 && c !== 0xc8 && c !== 0xcc) { h = b[p + 5] << 8 | b[p + 6]; w = b[p + 7] << 8 | b[p + 8]; break; } p += 2 + (b[p + 2] << 8 | b[p + 3]); } return type('image/jpeg', w * k, h * k); }
  if (m >>> 8 === 0x474946) return type('image/gif', b[6] | b[7] << 8, b[8] | b[9] << 8); if (m >>> 16 === 0x424d) return type('image/bmp', le(b, 18), Math.abs(le(b, 22) | 0)); if (m === 0x52494646 && be(b, 8) === 0x57454250) return type('image/webp');
  const s = String.fromCharCode(...b.subarray(0, 400)); if (/<svg[\s>]|<!DOCTYPE svg/i.test(s) || /^\s*(\ufeff|ï»¿)?<\?xml/.test(s) && /<svg[\s>]/.test(decodeText(b.subarray(0, 5000)))) return type('image/svg+xml');
  try {
    const old = () => import('../vector-legacy/open.ts'); if (/^VCLMTF/.test(s)) return await via(old, 'svm', b); if (m === 0xd7cdc69a || m === 0x01000900 || m === 0x02000900) return await via(old, 'wmf', b); if (b.length > 44 && be(b, 40) === 0x20454d46) return await via(old, 'emf', b);
    if (m === 0x49492a00 || m === 0x4d4d002a) return await via(() => import('../image-film/open.ts'), 'tiff', b);
  } catch { /* left out */ } return null;
}
