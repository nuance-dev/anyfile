// The package: files inside a ZIP, or the same files written out in one XML.
import { inflate, Reader, Xml, Zip } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

const NS: [RegExp, string][] = [[/wordprocessingml\/main$|word\/2003\/wordml$/, 'w'], [/officeDocument\/(2006\/)?relationships$/, 'r'], [/drawingml\/(2006\/)?main$/, 'a'], [/drawingml\/(2006\/)?wordprocessingDrawing$/, 'wp'], [/drawingml\/(2006\/)?picture$/, 'pic'], [/drawingml\/(2006\/)?chart$/, 'c'], [/officeDocument\/(2006\/)?math$|office\/omml/, 'm'], [/markup-compatibility\/2006$/, 'mc'], [/office\/word\/2010\/wordml$/, 'w14'], [/wordprocessingShape$/, 'wps'], [/wordprocessingGroup$/, 'wpg'], [/wordprocessingCanvas$/, 'wpc'], [/schemas-microsoft-com:vml$/, 'v'], [/schemas-microsoft-com:office:office$/, 'o'], [/drawing\/2008\/diagram$/, 'dsp']];
const LIMIT = 160e6;

/** Tags with the prefixes Word itself would use, whatever the file calls them. */
export function parse(text: string): Xml {
  let bare = ''; const swap = new Map<string, string>();
  for (const m of text.matchAll(/xmlns(?::([\w.-]+))?\s*=\s*["']([^"']+)["']/g)) { const p = NS.find(n => n[0].test(m[2]))?.[1]; if (!p) continue; if (!m[1]) bare ||= p; else if (m[1] !== p && swap.size < 20) swap.set(m[1], p); }
  if (swap.size) { const re = new RegExp(`(<\\/?|\\s)(${[...swap.keys()].map(k => k.replace(/[.\\-]/g, '\\$&')).join('|')}):(?=[A-Za-z])`, 'g'); text = text.replace(/<[^>]+>/g, t => t.replace(re, (_, a, p) => `${a}${swap.get(p)}:`)); }
  if (text.length > 6e7) throw new Error('This document is too big to open.');
  const root = Xml.parse(text); if (bare) { const walk = (x: Xml) => { for (const k of x.nodes) { if (!k.tag.includes(':')) k.tag = `${bare}:${k.tag}`; walk(k); } }; walk(root); }
  return root;
}
const unb64 = (s: string) => { s = s.replace(/[^A-Za-z0-9+/]/g, ''); const t = atob(s.slice(0, s.length - (s.length % 4 === 1 ? 1 : 0))), o = new Uint8Array(t.length); for (let i = 0; i < o.length; i++) o[i] = t.charCodeAt(i); return o; };
export { unb64 };

export interface Rel { type: string; to: string; far: boolean }
export class Pkg {
  private get = new Map<string, () => Promise<Uint8Array> | Uint8Array>(); private trees = new Map<string, Xml>(); private names = new Map<string, string>(); private ready = new Map<string, Xml>(); main = 'word/document.xml'; cut = false;
  private put(p: string, f: () => Promise<Uint8Array> | Uint8Array) { p = p.replace(/^\/+/, ''); this.get.set(p, f); this.names.set(p.toLowerCase(), p); }

  static async zip(b: Bytes): Promise<Pkg> {
    const k = new Pkg();
    try { const z = new Zip(b); for (const e of z.list()) if (!e.dir) k.put(e.path, () => { if (e.encrypted) throw new Error('This document is locked with a password'); const r = new Reader(b, true, e.at + 26), n = r.u16() + r.u16(), raw = b.subarray(e.at + 30 + n, e.at + 30 + n + e.packed); return e.method === 0 ? raw.slice() : e.size ? inflate(raw, 'deflate-raw', LIMIT) : new Uint8Array(); }); } catch { /* the list at the end is gone; what is before it may not be */ }
    if (!k.get.size) {
      k.cut = true; const marks: number[] = []; for (let i = b.indexOf(0x50); i >= 0 && i + 30 < b.length && marks.length < 20000; i = b.indexOf(0x50, i + 1)) if (b[i + 1] === 0x4b && b[i + 2] === 3 && b[i + 3] === 4) marks.push(i);
      marks.forEach((at, i) => { const r = new Reader(b, true, at + 8), method = r.u16(); r.skip(8); const packed = r.u32(); r.skip(4); const nl = r.u16(), xl = r.u16(); if (nl > 500 || r.left < nl) return; const p = r.text(nl), from = at + 30 + nl + xl, to = packed ? from + packed : marks[i + 1] ?? b.length; k.put(p, () => method ? inflate(b.subarray(from, to), 'deflate-raw', LIMIT) : b.slice(from, to)); });
    }
    if (!k.get.size) throw new Error(b[0] === 0xd0 && b[1] === 0xcf && new TextDecoder('latin1').decode(b.subarray(0, 4e6)).includes([...'EncryptedPackage'].join('\0')) ? 'This document is locked with a password' : 'This file is damaged'); await k.find(); return k;
  }
  static async flat(text: string): Promise<Pkg> {
    const k = new Pkg(), root = parse(text); for (const p of root.all('pkg:part')) { const name = p.attr['pkg:name'], x = p.one('pkg:xmlData'), d = p.one('pkg:binaryData'); if (!name) continue; if (x) k.trees.set(name.replace(/^\/+/, ''), x), k.names.set(name.replace(/^\/+/, '').toLowerCase(), name.replace(/^\/+/, '')); else if (d) k.put(name, () => unb64(d.text)); }
    if (!k.trees.size) throw new Error('This file is damaged'); await k.find(); return k;
  }
  private async find() { for (const r of (await this.rels('')).values()) if (r.type === 'officeDocument' && this.has(r.to)) this.main = this.names.get(r.to.toLowerCase())!; if (!this.has(this.main)) { const m = [...this.names.values()].find(n => /^word\/document\d*\.xml$/i.test(n)); if (!m) throw new Error('There is no text in this file'); this.main = m; } }
  has(p: string) { return this.names.has(p.replace(/^\/+/, '').toLowerCase()); }
  async bytes(p: string): Promise<Uint8Array> { const f = this.get.get(this.names.get(p.replace(/^\/+/, '').toLowerCase()) ?? ''); if (!f) throw new Error(`no ${p}`); try { return await f(); } catch (e) { throw /password/.test((e as Error).message) ? e : new Error('This file is damaged'); } }
  async xml(p: string): Promise<Xml | null> {
    const n = this.names.get(p.replace(/^\/+/, '').toLowerCase()); if (!n) return null; const t = this.ready.get(n); if (t) return t; let x = this.trees.get(n);
    if (!x) { const b = await this.bytes(n), utf16 = (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0x3c && !b[1]) ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8'; x = parse(new TextDecoder(utf16).decode(b)); }
    const root = x.nodes[0] ?? null; if (root) this.ready.set(n, root); return root;
  }
  async rels(p: string): Promise<Map<string, Rel>> {
    const cut = p.lastIndexOf('/') + 1, dir = p.slice(0, cut), out = new Map<string, Rel>(); let x: Xml | null = null; try { x = await this.xml(`${dir}_rels/${p.slice(cut)}.rels`); } catch { /* no links, then */ }
    for (const r of x?.all('Relationship') ?? []) { const far = r.attr.TargetMode === 'External', t = r.attr.Target ?? ''; let to = t; if (!far) { try { to = decodeURI(t); } catch { /* as written */ } const s: string[] = to[0] === '/' ? [] : dir.split('/').filter(Boolean); for (const q of to.split('/')) if (q === '..') s.pop(); else if (q && q !== '.') s.push(q); to = s.join('/'); } out.set(r.attr.Id ?? '', { type: (r.attr.Type ?? '').split('/').pop()!, to, far }); }
    return out;
  }
}
