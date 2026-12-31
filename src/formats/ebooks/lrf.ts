// Sony's own book format: numbered objects made of small tags. Pages hold blocks, blocks hold text, and styles are objects too.
import { Reader, Xml, decodeText, esc, inflate } from '../../core/bytes.ts';
import type { Blobby, Bytes, Opened } from '../../core/types.ts';
import { bind, mimeOf, type Info, type Toc } from './book.ts';
import { words } from './epub.ts';

// How many bytes follow each tag; -1 is a string with its length in front, -2 a list of numbers.
const LEN: Record<number, number> = { 0x00: 6, 0x01: 0, 0x02: 4, 0x03: 4, 0x04: 4, 0x05: 0, 0x06: 0, 0x07: 4, 0x08: 4, 0x09: 4, 0x0a: 4, 0x0b: -2, 0x16: -1, 0x17: 4, 0x18: 4, 0x29: 6, 0x34: 4, 0x37: 4, 0x49: 8, 0x4a: 8, 0x4b: 4, 0x4c: 4, 0x4e: 12, 0x55: -1, 0x59: -1, 0x5c: -2, 0x5d: -1, 0x66: 0, 0x67: 0, 0x6a: 0, 0x6b: 0, 0x6c: 8, 0x73: 10, 0x7b: 4, 0x7c: 4, 0x81: 0, 0x82: 0, 0xa1: 4, 0xa2: 0, 0xa7: 4, 0xa8: 0, 0xc3: 2, 0xc4: 0, 0xc6: 2, 0xc7: 0, 0xca: 2, 0xcc: -1, 0xd1: 12, 0xd2: 0, 0xd8: 4, 0xda: 2, 0xdd: 2, 0xf1: 2, 0xf2: 4 };
const lenOf = (t: number) => LEN[t] ?? (t >= 0x11 && t <= 0x3e || t >= 0x41 && t <= 0x54 || t === 0x61 || t >= 0x75 && t <= 0x7a ? 2 : t >= 0xa9 && t <= 0xc2 ? 0 : undefined);
const utf16 = new TextDecoder('utf-16le');
interface Tag { t: number; r: Reader; s?: string; list?: number[] }
/** Runs through tags; anything between them is text. */
function* tagsIn(b: Bytes): Generator<Tag | string> {
  const r = new Reader(b); let text = 0; const flush = (e: number) => utf16.decode(b.subarray(text, e));
  while (r.left >= 2) {
    const at = r.pos, v = r.u16(); if (v >> 8 !== 0xf5) continue; if (at > text) yield flush(at); const t = v & 255; let n = lenOf(t), s: string | undefined, list: number[] | undefined; if (n === undefined) return;
    if (t === 0x78) { r.skip(4); r.skip(2); n = r.u16() + 2; } const p = r.pos;
    if (n === -1) { const l = r.u16(); s = utf16.decode(r.bytes(Math.min(l, r.left))); } else if (n === -2) { const c = r.u16(); list = []; for (let i = 0; i < c && r.left >= 4; i++) list.push(r.u32()); } else r.skip(n); const next = r.pos; if (next > b.length) return; yield { t, r: new Reader(b, true, p), s, list }; r.seek(next); text = next;
  }
  if (b.length > text + 1) yield flush(b.length);
}
interface Obj { id: number; type: number; tags: Tag[]; stream: Bytes | null }

export async function lrf(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true, 8), ver = r.u16(), key = r.u16() & 255; r.u32(); const n = r.u64(), at = r.u64(), tocId = r.seek(0x44).u32(), cl = r.seek(0x4c).u16(); let info: Info = {};
  try { const p = ver >= 800 ? 0x54 : 0x4e, x = Xml.parse(decodeText(await inflate(b.subarray(p + 4, p + cl)))), g = (k: string) => { const v = words(x.find(k)); return v && !/^unknown$/i.test(v) ? v : undefined; }; info = { title: g('Title'), author: g('Author'), publisher: g('Publisher'), date: g('CreationDate'), language: g('Language') }; } catch { /* a book without a title page */ }
  const where = new Map<number, [number, number]>(), objs = new Map<number, Obj>(); r.seek(at); for (let i = 0; i < n && r.left >= 16; i++) { const id = r.u32(), a = r.u32(), l = r.u32(); r.u32(); where.set(id, [a, l]); } if (!where.size) throw new Error('This book is empty.');
  let sealed = false; const get = async (id: number): Promise<Obj | undefined> => {
    const have = objs.get(id); if (have) return have; const w = where.get(id); if (!w || w[0] + w[1] > b.length || w[1] < 8) return; const q = new Reader(b, true, w[0] + 6), o: Obj = { id, type: q.u16(), tags: [], stream: null }; objs.set(id, o); const body = b.subarray(q.pos, w[0] + w[1]); let flags = 0, size = 0, i = body.length;
    for (let k = 0; k + 4 <= body.length;) { if (body[k + 1] !== 0xf5) break; const t = body[k]; if (t === 0x54) flags = body[k + 2] | body[k + 3] << 8; if (t === 4) size = new Reader(body, true, k + 2).u32(); if (t === 5) { i = k; let d: Bytes = body.subarray(k + 2, k + 2 + size); if (flags & 0x200 && key) { sealed = true; break; } if (flags & 0x100) d = await inflate(d.subarray(4)).catch(() => new Uint8Array()); o.stream = d; break; } const l = lenOf(t); if (l === undefined) break; k += 2 + (l === -1 ? 2 + (body[k + 2] | body[k + 3] << 8) : l === -2 ? 2 + 4 * (body[k + 2] | body[k + 3] << 8) : l); }
    for (const t of tagsIn(body.subarray(0, i))) if (typeof t !== 'string') o.tags.push(t); return o;
  };
  const images: Record<string, Blobby> = {}, picture = async (id: number): Promise<string> => { const o = await get(id); if (!o) return ''; if (o.type === 0x0c) { const f = o.tags.find(t => t.t === 0x4c); return f ? picture(f.r.u32()) : ''; } if (o.type !== 0x11 || !o.stream) return ''; const t = mimeOf(o.stream); if (!t) return ''; images[`p${id}`] = { type: t, data: o.stream }; return `<img src="img:p${id}" alt="">`; };
  type Style = { size?: number; weight?: number; align?: number; indent?: number; face?: string; skip?: number; side?: number };
  const styled = async (o: Obj): Promise<Style> => { const s: Style = {}, take = (ts: Tag[]) => { for (const t of ts) { const v = () => t.r.seek(t.r.pos).i16(); if (t.t === 0x11) s.size = v(); else if (t.t === 0x15) s.weight = v(); else if (t.t === 0x3c) s.align = v(); else if (t.t === 0x1d) s.indent = v(); else if (t.t === 0x16) s.face = t.s; else if (t.t === 0x38) s.skip = v(); else if (t.t === 0x39) s.side = v(); t.r.pos -= [0x11, 0x15, 0x3c, 0x1d, 0x38, 0x39].includes(t.t) ? 2 : 0; } }; for (const t of o.tags) if (t.t === 3) { const l = await get(t.r.u32()); t.r.pos -= 4; if (l && (l.type === 7 || l.type === 0x0b)) take(l.tags); } take(o.tags); return s; };
  const jump = async (id: number) => { const t = (await get(id))?.tags.find(t => t.t === 0x6c); if (!t) return 0; t.r.u32(); const v = t.r.u32(); t.r.pos -= 8; return v; };

  const blocks: { id: number; html: string; pic?: boolean }[] = [], sizes = new Map<number, number>(), seen = new Set<number>(), raw: { id: number; s: Style; o: Obj }[] = [];
  const visit = async (id: number, depth: number): Promise<void> => {
    if (seen.has(id) || depth > 8) return; seen.add(id); const o = await get(id); if (!o) return;
    if (o.type === 0x0a || o.type === 0x1d) { const s = await styled(o); if (o.stream) { sizes.set(s.size ?? 0, (sizes.get(s.size ?? 0) ?? 0) + o.stream.length); raw.push({ id, s, o }); } }
    else if (o.type === 0x0c) raw.push({ id, s: {}, o }); else if (o.stream && [2, 6, 8, 0x0d].includes(o.type)) { if (o.type === 6) raw.push({ id, s: {}, o }); for (const t of tagsIn(o.stream)) if (typeof t !== 'string') { if (t.t === 3) await visit(t.r.u32(), depth + 1); else if (t.t === 0x49) await visit(t.r.seek(t.r.pos + 4).u32(), depth + 1); } }
  };
  const root = [...where.keys()], trees: number[] = []; for (const id of root) { const o = await get(id); if (o?.type === 1) trees.push(...o.tags.find(t => t.t === 0x5c)?.list ?? []); } let first = true; for (const p of trees.length ? trees : root.filter(id => objs.get(id)?.type === 2)) { const k = raw.length; await visit(p, 0); if (!first && raw.length > k) raw.splice(k, 0, { id: -1, s: {}, o: { id: -1, type: 0, tags: [], stream: null } }); if (raw.length > k) first = false; }
  if (sealed && !raw.length) throw new Error('This Sony book is sealed and cannot be read yet.');
  const base = [...sizes].sort((a, z) => z[1] - a[1])[0]?.[0] || 100;
  for (const { id, s, o } of raw) {
    if (id < 0) { blocks.push({ id, html: '<div class="pb"></div>' }); continue; } if (o.type === 6) { blocks.push({ id, html: `<a id="o${id}"></a>` }); continue; } if (o.type === 0x0c) { const i = await picture(id); if (i) blocks.push({ id, html: `<p id="o${id}" class="pic">${i}</p>` }); continue; }
    let out = '', p = '', now = { ...s }, i = false, sup = '', link = ''; const span = () => { const k = (now.size ?? base) / base, c = (Math.abs(k - 1) > .04 ? `font-size:${k.toFixed(2)}em;` : '') + ((now.weight ?? 400) >= 600 ? 'font-weight:650;' : '') + (/courier|mono/i.test(now.face ?? '') ? 'font-family:var(--mono);' : ''); return c; };
    const put = (t: string) => { t = t.replace(/[\u0000-\u0008\u000b-\u001f]/g, ''); if (!t) return; let h = esc(t); if (sup) h = `<${sup}>${h}</${sup}>`; if (i) h = `<i>${h}</i>`; const c = span(); if (c) h = `<span style="${c}">${h}</span>`; if (link) h = `<a href="${link}">${h}</a>`; p += h; };
    const end = () => { if (p.replace(/<(?!img)[^>]*>/g, '').trim()) { const a = now.align ?? s.align; out += `<p style="${a === 4 ? 'text-align:center;text-indent:0' : a === 8 ? 'text-align:right;text-indent:0' : now.indent !== undefined ? `text-indent:${(now.indent / base).toFixed(2)}em` : ''}">${p}</p>`; } else if (out && !out.endsWith('</div>')) out += '<div class="gap"></div>'; p = ''; };
    for (const t of tagsIn(o.stream!)) {
      if (typeof t === 'string') { put(t); continue; }
      switch (t.t) {
        case 0xa1: if (p) end(); break; case 0xa2: end(); break; case 0xd2: if (p) p += '<br>'; else if (out) out += '<div class="gap"></div>'; break; case 0xcc: put(t.s ?? ''); break; case 0x81: i = true; break; case 0x82: i = false; break; case 0xb7: sup = 'sup'; break; case 0xb9: sup = 'sub'; break; case 0xb8: case 0xba: sup = ''; break;
        case 0x11: now.size = t.r.i16(); break; case 0x15: now.weight = t.r.u16(); break; case 0x16: now.face = t.s; break; case 0x3c: now.align = t.r.u16(); break; case 0x1d: now.indent = t.r.i16(); break; case 0xa7: { const to = await jump(t.r.u32()); link = to ? `#o${to}` : ''; break; } case 0xa8: link = ''; break; case 0xd1: t.r.skip(4); p += await picture(t.r.u32()); break; case 0xca: put(' '); break;
      }
    }
    p = p.replace(/(<br>)+$/, ''); if (p) end(); blocks.push({ id, html: `<div id="o${id}"${out ? '' : ' class="gap"'}>${out.replace(/(<div class="gap"><\/div>)+$/, '')}</div>` });
  }
  const toc: Toc[] = [], tc = tocId ? (await get(tocId))?.stream : null; if (tc) { const q = new Reader(tc), c = q.u32(); q.skip(4 * c); for (let i = 0; i < c && q.left >= 10; i++) { q.u32(); const o = q.u32(), title = utf16.decode(q.bytes(Math.min(q.u16(), q.left))); toc.push({ title, href: `#o${o}`, depth: 0 }); } }
  return bind({ info, parts: [{ id: 'c0', html: blocks.map(x => x.html).join('\n') }], css: '.gap{height:.9em}.pic{text-align:center;text-indent:0}', images, toc });
}
