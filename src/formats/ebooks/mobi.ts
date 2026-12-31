// Mobipocket and Kindle. The older one is a single long page of HTML; the newer one is an EPUB taken apart and packed into records.
import { Reader, ascii, concat, inflate } from '../../core/bytes.ts';
import type { Blobby, Bytes, Opened } from '../../core/types.ts';
import { attrsOf, bind, cut, language, locked, mimeOf, relink, restyle, tags, type Info, type Part, type Toc } from './book.ts';
import { Palm, unpalm } from './palm.ts';

const LANG: Record<number, string> = { 1: 'ar', 2: 'bg', 3: 'ca', 4: 'zh', 5: 'cs', 6: 'da', 7: 'de', 8: 'el', 9: 'en', 10: 'es', 11: 'fi', 12: 'fr', 13: 'he', 14: 'hu', 15: 'is', 16: 'it', 17: 'ja', 18: 'ko', 19: 'nl', 20: 'no', 21: 'pl', 22: 'pt', 24: 'ro', 25: 'ru', 27: 'sk', 29: 'sv', 30: 'th', 31: 'tr', 34: 'uk' };
interface Head { start: number; how: number; length: number; records: number; lock: number; enc: string; version: number; extra: number; firstPic: number; huff: number; huffs: number; ncx: number; skel: number; frag: number; fdst: number; exth: Map<number, Bytes[]>; title: string; lang?: string }
function head(p: Palm, start: number): Head {
  const b = p.rec(start), r = new Reader(b, false), u = (o: number, d = 0xffffffff) => o + 4 <= size ? r.seek(o).u32() : d; const how = r.u16(); r.skip(2); const length = r.u32(), records = r.u16(); r.skip(2); const lock = r.u16();
  if (ascii(b, 16, 4) !== 'MOBI') throw new Error('This is not a Kindle book.'); const hl = r.seek(20).u32(), size = Math.min(b.length, 16 + hl), utf = u(28) === 65001, enc = utf ? 'utf-8' : 'windows-1252', exth = new Map<number, Bytes[]>();
  if (u(128, 0) & 0x40 && ascii(b, 16 + hl, 4) === 'EXTH') { r.seek(16 + hl + 8); const n = r.u32(); for (let i = 0; i < n && r.left >= 8; i++) { const t = r.u32(), l = r.u32(); if (l < 8 || l - 8 > r.left) break; exth.set(t, [...exth.get(t) ?? [], r.bytes(l - 8)]); } }
  const at = u(84, 0), n = u(88, 0), title = at && n && at + n <= b.length ? new TextDecoder(enc).decode(b.subarray(at, at + n)) : p.name;
  return { start, how, length, records, lock, enc, version: u(36, 1), extra: size >= 244 ? r.seek(242).u16() : 0, firstPic: u(108), huff: u(112), huffs: u(116, 0), ncx: u(244), frag: u(248), skel: u(252), fdst: u(192), exth, title, lang: LANG[u(92, 0) & 0xff] };
}

const back = (b: Bytes) => { let v = 0; for (let i = Math.max(0, b.length - 4); i < b.length; i++) { if (b[i] & 0x80) v = 0; v = v << 7 | b[i] & 0x7f; } return v; };
function trim(b: Bytes, extra: number): Bytes { for (let f = extra >> 1; f; f >>= 1) if (f & 1) { const n = back(b); b = b.subarray(0, Math.max(0, b.length - (n || 1))); } if (extra & 1 && b.length) b = b.subarray(0, Math.max(0, b.length - (b[b.length - 1] & 3) - 1)); return b; }

/** Huffman codes over a dictionary of phrases, where a phrase may itself be packed. */
function huffman(p: Palm, at: number, count: number): (b: Bytes) => Uint8Array {
  const h = p.rec(at), r = new Reader(h, false); if (ascii(h, 0, 4) !== 'HUFF') throw new Error('This book is damaged.'); const o1 = r.seek(8).u32(), o2 = r.u32(), quick = new Uint32Array(256), low = new Float64Array(33), high = new Float64Array(33); r.seek(o1); for (let i = 0; i < 256; i++) quick[i] = r.u32(); r.seek(o2); for (let i = 1; i <= 32; i++) { low[i] = r.u32() * 2 ** (32 - i); high[i] = (r.u32() + 1) * 2 ** (32 - i) - 1; }
  const words: { b: Bytes; done: boolean }[] = []; for (let c = 1; c < count; c++) { const d = p.rec(at + c), q = new Reader(d, false); if (ascii(d, 0, 4) !== 'CDIC') throw new Error('This book is damaged.'); const total = q.seek(8).u32(), bits = q.u32(), n = Math.min(2 ** bits, total - words.length, d.length >> 1); for (let i = 0; i < n; i++) { const o = q.seek(16 + i * 2).u16(), l = q.seek(16 + o).u16(); words.push({ b: d.subarray(18 + o, 18 + o + (l & 0x7fff)), done: !!(l & 0x8000) }); } }
  let made = 0; const un = (b: Bytes, depth: number): Uint8Array => {
    if (depth > 32) throw new Error('This book is damaged.'); const out: Bytes[] = []; let pos = 0; const end = b.length * 8;
    while (pos < end) {
      const i = pos >> 3, s = pos & 7, code = (((b[i] << 24 | (b[i + 1] ?? 0) << 16 | (b[i + 2] ?? 0) << 8 | (b[i + 3] ?? 0)) << s) | (s ? (b[i + 4] ?? 0) >> 8 - s : 0)) >>> 0, q = quick[code >>> 24]; let len = q & 31, max: number; if (!len) break;
      if (q & 0x80) max = ((q >>> 8) + 1) * 2 ** (32 - len) - 1; else { while (len < 32 && code < low[len]) len++; max = high[len]; } pos += len; if (pos > end) break; const w = words[Math.floor((max - code) / 2 ** (32 - len))]; if (!w) break; if (!w.done) { w.done = true; const raw = w.b; w.b = new Uint8Array(); w.b = un(raw, depth + 1); } if ((made += w.b.length) > 4e8) throw new Error('This book is damaged.'); out.push(w.b);
    }
    return concat(out);
  };
  return b => un(b, 0);
}

function textOf(p: Palm, h: Head): Bytes {
  const un = h.how === 1 ? (b: Bytes) => b : h.how === 2 ? unpalm : h.how === 17480 ? huffman(p, h.start + h.huff, h.huffs) : null; if (!un) throw new Error('This book is packed in a way that is not known.'); const out: Bytes[] = [];
  for (let i = 1; i <= h.records && h.start + i < p.count && p.has(h.start + i); i++) out.push(un(trim(p.rec(h.start + i), h.extra))); return concat(out);
}

/* The index tables of the newer books. */
type Row = { name: string; tags: Map<number, number[]> };
function table(p: Palm, at: number, enc: string): { rows: Row[]; words: Map<number, string> } {
  const top = p.rec(at), r = new Reader(top, false); if (ascii(top, 0, 4) !== 'INDX') throw new Error('This book is damaged.'); const hl = r.seek(4).u32(), n = r.seek(24).u32(), cn = r.seek(52).u32(), dec = new TextDecoder(enc), rows: Row[] = [], words = new Map<number, string>();
  const tl = r.seek(hl + 4).u32(), ctl = r.u32(), defs: [number, number, number, number][] = []; if (ascii(top, hl, 4) !== 'TAGX') throw new Error('This book is damaged.'); for (let i = 12; i + 4 <= tl; i += 4) defs.push([r.u8(), r.u8(), r.u8(), r.u8()]);
  for (let i = 1; i <= n && at + i < p.count; i++) {
    const b = p.rec(at + i), q = new Reader(b, false), ix = q.seek(20).u32(), c = q.u32(); const offs: number[] = []; q.seek(ix + 4); for (let k = 0; k < c && q.left >= 2; k++) offs.push(q.u16());
    for (let k = 0; k < offs.length; k++) {
      q.seek(offs[k]); const end = offs[k + 1] ?? ix, name = dec.decode(q.bytes(q.u8())); let cb = q.pos; q.skip(ctl); const plan: [number, number, number, boolean][] = [], tags = new Map<number, number[]>(), vary = () => { let v = 0; for (;;) { const x = q.u8(); v = v * 128 + (x & 127); if (x & 128) return v; } };
      for (const [tag, per, mask, stop] of defs) { if (stop & 1) { cb++; continue; } const v = b[cb] & mask; if (!v) continue; const many = (mask & mask - 1) !== 0; if (v === mask && many) plan.push([tag, per, vary(), true]); else { let s = mask, x = v; while (!(s & 1)) { s >>= 1; x >>= 1; } plan.push([tag, per, x, false]); } }
      for (const [tag, per, c, bytes] of plan) { const v: number[] = [], z = q.pos + c; if (bytes) while (q.pos < z && q.pos < end) v.push(vary()); else for (let j = 0; j < c * per && q.pos < end; j++) v.push(vary()); tags.set(tag, v); } rows.push({ name, tags });
    }
  }
  for (let i = 0; i < cn && at + n + 1 + i < p.count; i++) { const b = p.rec(at + n + 1 + i), q = new Reader(b, false); while (q.left > 1) { const o = q.pos; let v = 0; for (;;) { if (q.end) break; const x = q.u8(); v = v * 128 + (x & 127); if (x & 128) break; } if (!v || v > q.left) { if (v) break; continue; } words.set(i * 0x10000 + o, dec.decode(q.bytes(v))); } }
  return { rows, words };
}

/** Puts names at byte positions, on the tag that begins there when there is one. */
function mark(b: Bytes, at: Iterable<number>): Bytes {
  const out: Bytes[] = [], enc = new TextEncoder(); let last = 0; for (let p of [...new Set(at)].filter(p => p >= 0 && p < b.length).sort((a, z) => a - z)) {
    const name = `p${p}`; for (let i = p - 1, n = 0; i >= last && n < 3000; i--, n++) { if (b[i] === 62) break; if (b[i] === 60) { while (p < b.length && b[p] !== 62) p++; p++; break; } } while (p < b.length && (b[p] & 0xc0) === 0x80) p++; if (p < last) p = last; out.push(b.subarray(last, p), enc.encode(`<a id="${name}"></a>`)); last = p;
  }
  out.push(b.subarray(last)); return concat(out);
}
async function resource(b: Bytes): Promise<Blobby | null> {
  const k = ascii(b, 0, 4); if (k === 'FONT') {
    const r = new Reader(b, false, 4); r.u32(); const f = r.u32(), at = r.u32(), kl = r.u32(), ka = r.u32(); let d: Bytes = b.slice(at); if (f & 2 && kl) for (let i = 0; i < 1040 && i < d.length; i++) d[i] ^= b[ka + i % kl]; if (f & 1) d = await inflate(d); const t = mimeOf(d); return t ? { type: t, data: d } : null;
  }
  if (k === 'AUDI' || k === 'VIDE') { const d = b.subarray(new Reader(b, false, 4).u32()), t = mimeOf(d); return t ? { type: t, data: d } : null; } const t = mimeOf(b); return t ? { type: t, data: b } : null;
}

export async function mobi(b: Bytes): Promise<Opened> {
  const p = new Palm(b), first = head(p, 0); let h = first; const num = (x: Head, t: number) => { const v = x.exth.get(t)?.[0]; return v?.length === 4 ? new Reader(v, false).u32() : undefined; }, line = num(first, 121);
  if (h.version < 8 && line && line < p.count) try { const k = head(p, line); if (k.version >= 8) h = k; } catch { /* only the old one */ }
  const dec = new TextDecoder(h.enc), say = (t: number) => (h.exth.get(t) ?? first.exth.get(t))?.map(x => dec.decode(x).trim()).filter(Boolean).slice(0, 3).join(', ') || undefined, lang = say(524) ?? h.lang;
  const info: Info = { title: tidy(say(503) ?? h.title), author: tidy(say(100)), publisher: tidy(say(101)), date: say(106), language: lang }, pics = first.firstPic < p.count ? first.firstPic : p.count, images: Record<string, Blobby> = {};
  const want = new Set<number>(), pic = (n: number) => { want.add(n); return `img:r${n}`; }, load = async () => { for (const n of want) { if (n < 1 || pics + n - 1 >= p.count) continue; const r = await resource(p.rec(pics + n - 1)).catch(() => null); if (r) images[`r${n}`] = r; } }; const co = num(h, 201) ?? num(first, 201), cover = co !== undefined && co < 0xffff ? co + 1 : 0; if (cover) want.add(cover);
  if (first.lock || h.lock) { await load(); return locked(info, images, `r${cover}`); }
  const raw = textOf(p, h); if (!raw.length) throw new Error('This book is empty.'); if (ascii(raw, 0, 4) === '%MOP') throw new Error('This Kindle book is a printed page inside, which cannot be shown yet.');
  if (h.version >= 8) return kf8(p, h, raw, info, { pic, load, images, cover });

  const pos = new Set<number>(), whole = ascii(raw); for (const m of whole.matchAll(/filepos\s*=\s*["']?(\d+)/gi)) pos.add(+m[1]);
  let t = cut(dec.decode(mark(raw, pos)), '<!--', '-->').replace(/\0/g, ''); const css = /<style\b[^>]*>([\s\S]*?)<\/style>/i.exec(t)?.[1] ?? ''; t = t.replace(/^[\s\S]*?<body[^>]*>/i, '').replace(/<(head|guide)\b[\s\S]*?<\/\1>/gi, '').replace(/<\/?(html|body|guide|reference)\b[^>]*>/gi, '');
  t = tags(t, (n, a, close) => {
    if (close || !a.trim()) return undefined; n = n.toLowerCase(); const x = attrsOf(a);
    if (n === 'a') { const f = Object.keys(x).find(k => k.toLowerCase() === 'filepos'); if (f) return `<a href="#p${+x[f]}">`; }
    if (n === 'img') { const i = parseInt(x.recindex ?? x.hirecindex ?? x.lowrecindex ?? ''); if (i) return `<img src="${pic(i)}" alt="${(x.alt ?? '').replace(/"/g, '&quot;')}"${x.width ? ` width="${x.width}"` : ''}${x.height ? ` height="${x.height}"` : ''}>`; return ''; }
    // On a paragraph the old books write "height" for the space above and "width" for the first line's indent.
    if (/^(p|div|blockquote|h[1-6]|li)$/.test(n) && ('width' in x || 'height' in x)) { const len = (v?: string) => v === undefined ? '' : /^-?[\d.]+$/.test(v) ? `${+v / 16}em` : /^-?[\d.]+(em|pt|%)$/.test(v) ? v : ''; const top = len(x.height), ind = len(x.width), { width, height, style, ...rest } = x; return `<${n}${Object.entries(rest).map(([k, v]) => ` ${k}="${v.replace(/"/g, '&quot;')}"`).join('')} style="${top ? `margin-top:${top};` : ''}${ind ? `text-indent:${ind};` : ''}${(style ?? '').replace(/"/g, "'")}">`; }
    return undefined;
  });
  const html = relink(t, { id: x => x, href: x => x, src: x => /^img:/.test(x) ? x : null }); await load(); let toc: Toc[] = [];
  return bind({ info, parts: [{ id: 'c0', html, attrs: lang && language(lang) ? ` lang="${lang.replace(/[^\w-]/g, '')}"` : '' }], css: restyle(css, { scope: '', src: () => null }), images, cover: cover ? `r${cover}` : undefined, toc, facts: {} });
}
const tidy = (s?: string) => s?.replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"');

async function kf8(p: Palm, h: Head, raw: Bytes, info: Info, o: { pic(n: number): string; load(): Promise<void>; images: Record<string, Blobby>; cover: number }): Promise<Opened> {
  const flows: Bytes[] = [], dec = new TextDecoder(h.enc), fd = h.fdst < p.count ? p.rec(h.start + h.fdst) : new Uint8Array(); if (ascii(fd, 0, 4) === 'FDST') { const r = new Reader(fd, false, 8), n = r.u32(); for (let i = 0; i < n && r.left >= 8; i++) { const a = r.u32(), z = r.u32(); flows.push(raw.subarray(a, z)); } } if (!flows.length) flows.push(raw);
  const main = flows[0], frags = h.frag < p.count ? table(p, h.start + h.frag, h.enc).rows.map(r => ({ at: +r.name, len: r.tags.get(6)?.[1] ?? 0 })) : [], files: { from: number; b: Bytes }[] = []; let f = 0;
  if (h.skel < p.count) for (const s of table(p, h.start + h.skel, h.enc).rows) {
    const n = s.tags.get(1)?.[0] ?? 0, [off, len] = s.tags.get(6) ?? [0, 0]; let next = off + len; const bits: { at: number; b: Bytes }[] = []; const skel = main.subarray(off, next); let parts: Bytes[] = [skel], total = skel.length;
    for (let i = 0; i < n && f < frags.length; i++, f++) { const g = frags[f], bit = main.subarray(next, next + g.len); next += g.len; bits.push({ at: g.at - off, b: bit }); }
    // Each piece says where it goes in the text as it stands so far. Mostly that is straight after the piece before.
    for (const x of bits) { let left = Math.min(Math.max(0, x.at), total); const out: Bytes[] = []; let put = false; for (const q of parts) { if (!put && left <= q.length) { out.push(q.subarray(0, left), x.b, q.subarray(left)); put = true; } else { out.push(q); if (!put) left -= q.length; } } parts = parts.length > 400 ? [concat(out)] : out.filter(q => q.length); total += x.b.length; }
    files.push({ from: off, b: concat(parts) });
  }
  if (!files.length) files.push({ from: 0, b: main });
  const fileAt = (x: number) => { let a = 0, z = files.length - 1; while (a < z) { const m = a + z + 1 >> 1; files[m].from <= x ? a = m : z = m - 1; } return a; }, place = (fid: string, off: string): { n: number; at: number } | null => { const g = frags[parseInt(fid, 32)]; if (!g) return null; const x = g.at + parseInt(off, 32), n = fileAt(g.at); return { n, at: x - files[n].from }; };
  const POS = /kindle:pos:fid:([0-9A-V]+):off:([0-9A-V]+)/i, need = files.map(() => new Set<number>()); for (const x of files) for (const m of ascii(x.b).matchAll(new RegExp(POS, 'gi'))) { const t = place(m[1], m[2]); if (t) need[t.n].add(t.at); }
  const toc: Toc[] = []; if (h.ncx < p.count) try { const t = table(p, h.start + h.ncx, h.enc); for (const r of t.rows.slice(0, 5000)) { const w = r.tags.get(6), to = w && place(w[0].toString(32), w[1].toString(32)), s = t.words.get(r.tags.get(3)?.[0] ?? -1); if (to && s) { need[to.n].add(to.at); toc.push({ title: s, href: `#c${to.n}-p${to.at}`, depth: r.tags.get(4)?.[0] ?? 0 }); } } } catch { /* the text has its own */ }
  const src = (u: string) => { const e = /kindle:embed:([0-9A-V]+)/i.exec(u); return e ? o.pic(parseInt(e[1], 32)) : null; }, flow = (u: string) => { const m = /kindle:flow:([0-9A-V]+)/i.exec(u); return m ? parseInt(m[1], 32) : -1; }; const parts: Part[] = [], used = new Map<number, number[]>();
  files.forEach((x, n) => {
    let t = cut(dec.decode(mark(x.b, need[n])), '<!--', '-->'); const bi = t.search(/<body[\s>]/i), hd = bi < 0 ? t : t.slice(0, bi), e = t.indexOf('>', bi), z = t.lastIndexOf('</body'), a = bi < 0 ? {} as Record<string, string> : attrsOf(t.slice(bi + 5, e)), hl = attrsOf(/<html\b([^>]*)>/i.exec(hd)?.[1] ?? '');
    for (const m of hd.matchAll(/<link\b[^>]*>/gi)) { const i = flow(m[0]); if (flows[i]) used.set(i, [...used.get(i) ?? [], n]); }
    t = bi < 0 ? t : t.slice(e + 1, z > e ? z : undefined); t = t.replace(/There is (?:audio|video) content at this location that is not currently supported for your device\.?/g, '').replace(/<img\b[^>]*kindle:flow:[^>]*>/gi, m => { const i = flow(m), s = flows[i] && dec.decode(flows[i]); if (!s) return ''; const one = /^[\s\S]*?<svg\b[^>]*>\s*<image\b([^>]*?)\/?>(?:\s*<\/image>)?\s*<\/svg>\s*$/i.exec(s); return one ? `<img src="${attrsOf(one[1])['xlink:href'] ?? ''}" alt="">` : s.slice(Math.max(0, s.search(/<svg[\s>]/i))); });
    const lang = a.lang ?? hl.lang ?? hl['xml:lang'], html = relink(t, { id: i => `c${n}-${i}`, src, href: u => { const m = POS.exec(u), to = m && place(m[1], m[2]); return to ? `#c${to.n}-p${to.at}` : /^(https?|mailto):/i.test(u) ? u : u[0] === '#' ? `#c${n}-${u.slice(1)}` : null; } }); parts.push({ id: `c${n}`, html, cls: a.class, attrs: `${lang ? ` lang="${lang.replace(/[^\w-]/g, '')}"` : ''}${a.dir ? ` dir="${a.dir.replace(/\W/g, '')}"` : ''}` });
  });
  let css = ''; const sheet = (i: number, scope: string, d = 0): string => { let t = dec.decode(flows[i]), pre = ''; t = t.replace(/@import[^;]*;/gi, m => { const k = flow(m); if (flows[k] && d < 5) pre += sheet(k, scope, d + 1); return ''; }); return pre + restyle(t, { scope, src }); };
  for (const [i, who] of used) { const all = new Set(who).size === files.length; if (!all) for (const n of who) parts[n].cls = `${parts[n].cls ?? ''} bk-s${i}`; css += sheet(i, all ? '' : `.bk-s${i}`); }
  await o.load(); return bind({ info, parts, css, images: o.images, cover: o.cover ? `r${o.cover}` : undefined, toc });
}
