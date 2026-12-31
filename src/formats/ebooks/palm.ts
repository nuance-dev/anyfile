// The Palm database: a list of records, and the four kinds of book people kept in it.
import { Reader, concat, decodeText, esc, inflate } from '../../core/bytes.ts';
import type { Blobby, Bytes, Opened } from '../../core/types.ts';
import { bind, locked, mimeOf, prose, type Part } from './book.ts';
import { pmlToHtml } from './pml.ts';

export class Palm {
  name: string; at: number[] = []; readonly b: Bytes;
  constructor(b: Bytes) {
    this.b = b; const r = new Reader(b, false), raw = r.bytes(32), z = raw.indexOf(0); this.name = new TextDecoder('windows-1252').decode(raw.subarray(0, z < 0 ? 32 : z)).replace(/_/g, ' ').trim();
    const n = r.seek(76).u16(); for (let i = 0; i < n && r.left >= 8; i++) { this.at.push(r.u32()); r.skip(4); } if (!n) throw new Error('This book is empty.');
  }
  get count() { return this.at.length; }
  has(i: number) { return this.at[i] < this.b.length; }
  rec(i: number): Bytes { const a = this.at[i]; if (a === undefined || a > this.b.length) throw new Error('This book is cut short.'); return this.b.subarray(a, Math.max(a, this.at[i + 1] ?? this.b.length)); }
}
/** The old Palm squeeze: short looks back, and a space folded into the next letter. */
export function unpalm(b: Bytes): Uint8Array {
  let out = new Uint8Array(Math.max(4096, b.length * 3)), n = 0; const room = (k: number) => { if (n + k > out.length) { const o = new Uint8Array(out.length * 2 + k); o.set(out); out = o; } };
  for (let i = 0; i < b.length;) {
    const c = b[i++]; room(12);
    if (c === 0 || (c >= 9 && c < 0x80)) out[n++] = c; else if (c < 9) { for (let k = 0; k < c && i < b.length; k++) out[n++] = b[i++]; } else if (c >= 0xc0) { out[n++] = 32; out[n++] = c ^ 0x80; }
    else { if (i >= b.length) break; const v = (c << 8 | b[i++]) & 0x3fff, d = v >> 3; let l = (v & 7) + 3; if (!d || d > n) continue; for (; l--; n++) out[n] = out[n - d]; }
  }
  return out.subarray(0, n);
}

export function palmdoc(b: Bytes): { bytes: Bytes; name: string; marks: { title: string; at: number }[] } {
  const p = new Palm(b), h = new Reader(p.rec(0), false), how = h.u16(); h.skip(2); const len = h.u32(), n = h.u16(); if (how > 2 || p.rec(0).length > 16 && new Reader(p.rec(0), false, 12).u16()) throw new Error('This book is locked.'); const parts: Bytes[] = [], marks: { title: string; at: number }[] = [];
  let i = 1; for (; i <= n && p.has(i); i++) parts.push(how === 2 ? unpalm(p.rec(i)) : p.rec(i)); for (; p.has(i); i++) { const r = p.rec(i); if (r.length !== 20) break; marks.push({ title: decodeText(r.subarray(0, 16)).split('\0')[0], at: new Reader(r, false, 16).u32() }); }
  const all = concat(parts); return { bytes: len && len < all.length ? all.subarray(0, len) : all, name: p.name, marks };
}
export async function ztxt(b: Bytes): Promise<Opened> {
  const p = new Palm(b), h = new Reader(p.rec(0), false, 2), n = h.u16(), size = h.u32(), parts: Bytes[] = []; for (let i = 1; i <= n && i < p.count; i++) parts.push(p.rec(i));
  const t = decodeText(await inflate(concat(parts), 'deflate', Math.max(size, 1) + 1024)); return bind({ info: { title: p.name }, parts: [{ id: 'c0', html: prose(t) }], images: {} });
}

export async function ereader(b: Bytes): Promise<Opened> {
  const p = new Palm(b), h = p.rec(0), r = new Reader(h, false), how = r.u16(); if (how === 260 || how === 272) return locked({ title: p.name }, {}); if (how !== 2 && how !== 10) throw new Error('This kind of eReader book cannot be read yet.');
  const at = (o: number) => r.seek(o).u16(), un = async (x: Bytes) => new TextDecoder('windows-1252').decode(how === 10 ? await inflate(x) : unpalm(x)), end = at(12); let pml = ''; for (let i = 1; i < end && p.has(i); i++) pml += await un(p.rec(i));
  const images: Record<string, Blobby> = {}; for (let i = 0, a = at(40), n = at(20); i < n && a + i < p.count; i++) { const x = p.rec(a + i); if (x[0] !== 0x50) break; const name = decodeText(x.subarray(4, 36)).split('\0')[0], d = x.subarray(62), t = mimeOf(d); if (t) images[name] = { type: t, data: d }; }
  const meta = at(24) ? decodeText(p.rec(at(44))).split('\0') : [];
  const notes = async (count: number, start: number) => { const m: [string, string][] = []; if (!count || start >= p.count) return m; const x = p.rec(start), ids: string[] = []; if (x[0] === 0 && x[1] === 1) for (let i = 0; i + 3 < x.length;) { const l = x[i + 2]; ids.push(decodeText(x.subarray(i + 3, i + 3 + l))); i += 4 + l; } else ids.push(...decodeText(x).split('\0').filter(Boolean)); for (let i = 0; i < ids.length && i + 1 < count + 1 && start + 1 + i < p.count; i++) m.push([ids[i], await un(p.rec(start + 1 + i)).catch(() => '')]); return m; };
  const foot = [...await notes(at(28), at(48)), ...await notes(at(30), at(50))], out = pmlToHtml(pml, images, foot); return bind({ info: { title: meta[0] || p.name, author: meta[1] || undefined, publisher: meta[3] || undefined, date: meta[2] }, parts: [{ id: 'c0', html: out.html }], css: out.css, images, cover: Object.keys(images).find(k => /^cover\./i.test(k)), toc: out.toc });
}

/* Plucker: web pages made small enough for a pocket. */
const SYS: number[] = (() => { const v = [255, 204, 153, 102, 51, 0], o: number[] = []; for (const g of [0, 3]) for (const r of v) for (let i = g; i < g + 3; i++) for (const b of v) o.push(r << 16 | b << 8 | v[i]); o.length = 215; for (const g of [0x11, 0x22, 0x44, 0x55, 0x77, 0x88, 0xaa, 0xbb, 0xdd, 0xee]) o.push(g * 0x10101); o.push(0xc0c0c0, 0x800000, 0x800080, 0x008000, 0x008080); while (o.length < 256) o.push(0); return o; })();
/** A Palm bitmap as a BMP, which every engine can show. */
export function tbmp(b: Bytes): Blobby | null {
  let r = new Reader(b, false), at = 0, best: { at: number; bpp: number } | null = null;
  for (let i = 0; i < 8; i++) { r.seek(at + 8); const bpp = r.u8() || 1; r.u8(); const next = r.u16(); if (!best || bpp > best.bpp) best = { at, bpp }; if (!next) break; at += next * 4; if (at + 16 > b.length) break; }
  at = best!.at; r = new Reader(b, false, at); const w = r.u16(), h = r.u16(), row = r.u16(), flags = r.u16(), bpp = r.u8() || 1, ver = r.u8(); r.skip(3); const how = r.u8(); let p = at + 16, pal: number[] | null = null; if (!w || !h || w > 8192 || h > 8192 || ver > 2 || ![1, 2, 4, 8, 16].includes(bpp) || row < Math.ceil(w * bpp / 8) || row > w * bpp / 8 + 64) return null;
  if (flags & 0x4000) { const n = r.seek(p).u16(); pal = Array(256).fill(0); for (let i = 0; i < n; i++) { const k = r.u8(); pal[k] = r.u24(false); } p += 2 + n * 4; } if (bpp === 16 && flags & 0x1000) p += 8;
  const px = new Uint8Array(row * h), big = flags & 0x2000 && ver > 2 ? 4 : 2;
  if (!(flags & 0x8000)) px.set(b.subarray(p, p + px.length)); else {
    p += big; for (let y = 0; y < h; y++) {
      const o = y * row; if (how === 0) { for (let x = 0; x < row; x += 8) { const m = b[p++]; for (let k = 0; k < 8 && x + k < row; k++) px[o + x + k] = m & 0x80 >> k ? b[p++] : y ? px[o - row + x + k] : 0; } }
      else if (how === 1) { for (let x = 0; x < row;) { const n = b[p++], v = b[p++]; if (!n) return null; for (let k = 0; k < n && x < row; k++) px[o + x++] = v; } } else if (how === 2) { for (let x = 0; x < row;) { const n = b[p++] << 24 >> 24; if (p > b.length) return null; if (n >= 0) for (let k = 0; k <= n && x < row; k++) px[o + x++] = b[p++]; else if (n !== -128) { const v = b[p++]; for (let k = 0; k <= -n && x < row; k++) px[o + x++] = v; } } } else return null;
      if (p > b.length) break;
    }
  }
  const line = Math.ceil(w * 3 / 4) * 4, out = new Uint8Array(54 + line * h), v = new DataView(out.buffer), max = (1 << Math.min(bpp, 8)) - 1; out[0] = 0x42; out[1] = 0x4d; v.setUint32(2, out.length, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true); v.setInt32(18, w, true); v.setInt32(22, h, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let c: number; if (bpp === 16) { const q = px[y * row + x * 2] << 8 | px[y * row + x * 2 + 1]; c = (q >> 11) * 255 / 31 << 16 | (q >> 5 & 63) * 255 / 63 << 8 | (q & 31) * 255 / 31; } else { const i = px[y * row + (x * bpp >> 3)] >> 8 - bpp - (x * bpp & 7) & max; c = pal ? pal[i] : bpp === 8 ? SYS[i] : Math.round(255 - i * 255 / max) * 0x10101; } const o = 54 + (h - 1 - y) * line + x * 3; out[o] = c; out[o + 1] = c >> 8; out[o + 2] = c >> 16; }
  return { type: 'image/bmp', data: out };
}

export async function plucker(b: Bytes): Promise<Opened> {
  const p = new Palm(b), h = new Reader(p.rec(0), false, 2), how = h.u16(), nr = h.u16(); let home = 1; for (let i = 0; i < nr && h.left >= 4; i++) { const k = h.u16(), v = h.u16(); if (k === 0) home = v; }
  const un = async (x: Bytes) => how === 2 ? inflate(x) : unpalm(x), texts: { uid: number; paras: [number, number][]; data: Bytes }[] = [], pics = new Map<number, Bytes>(), images: Record<string, Blobby> = {}, mail = new Map<number, string>(), grids = new Map<number, Bytes>(); let enc = 'windows-1252', lost = 0;
  const urls: { last: number; data: Bytes }[] = [];
  for (let i = 1; i < p.count; i++) {
    try {
      const x = p.rec(i), r = new Reader(x, false), uid = r.u16(), n = r.u16(); r.u16(); const type = r.u8(); r.u8();
      if (type < 2) { const paras: [number, number][] = []; for (let k = 0; k < n; k++) paras.push([r.u16(), r.u16()]); const d = x.subarray(r.pos); texts.push({ uid, paras, data: type ? await un(d) : d }); }
      else if (type === 2 || type === 3) pics.set(uid, type === 3 ? await un(x.subarray(8)) : x.subarray(8)); else if (type === 4) mail.set(uid, decodeText(x.subarray(16)).split('\0')[0]); else if (type === 15) grids.set(uid, x.subarray(8));
      else if (type === 6 || type === 7) urls.push({ last: uid, data: type === 7 ? await un(x.subarray(8)) : x.subarray(8) });
      else if (type === 10) { for (let k = 0; k < n && r.left >= 4; k++) { const t = r.u16(), l = r.u16() * 2, v = r.bytes(l); if (t === 1 && l) enc = ({ 3: 'windows-1252', 4: 'windows-1252', 106: 'utf-8', 2250: 'windows-1250', 2251: 'windows-1251', 17: 'shift_jis', 2084: 'koi8-r', 5: 'iso-8859-2', 111: 'iso-8859-15' } as Record<number, string>)[v[0] << 8 | v[1]] ?? enc; } }
    } catch { lost++; }
  }
  if (!texts.length) throw new Error('This book is empty.'); texts.sort((a, z) => (a.uid === home ? -1 : z.uid === home ? 1 : 0)); const known = new Set(texts.map(t => t.uid)), dec = new TextDecoder(enc), bad = new Set<number>(), jumps = new Set<string>(), links = new Map<number, string>(); let from = 1; for (const u of urls) { decodeText(u.data).split('\0').forEach((s, i) => { if (s && from + i <= u.last) links.set(from + i, s); }); from = u.last + 1; }
  const pic = (id: number) => { const k = `picture-${id}.bmp`; if (images[k] || bad.has(id)) return images[k] ? k : null; const d = pics.get(id), t = d && tbmp(d); if (t) { images[k] = t; return k; } bad.add(id); return null; };
  const img = (id: number) => { const g = grids.get(id); if (g) { const r = new Reader(g, false), c = r.u16(), n = r.u16(); let s = ''; for (let y = 0; y < n && y < 400; y++) { for (let x = 0; x < c && r.left >= 2; x++) { const k = pic(r.u16()); if (k) s += `<img src="img:${k}" alt="">`; } s += '<br>'; } return `<span style="line-height:0;display:inline-block">${s}</span>`; } const k = pic(id); return k ? `<img src="img:${k}" alt="">` : ''; };
  const STY: (string | null)[] = [null, 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'b', 'tt', 'small', 'sub', 'sup'];
  for (const t of texts) for (let i = 0; i + 5 < t.data.length; i++) if (t.data[i] === 0) { const f = t.data[i + 1]; if (f === 0x0c) jumps.add(`${t.data[i + 2] << 8 | t.data[i + 3]}-${t.data[i + 4] << 8 | t.data[i + 5]}`); i += 1 + (f & 7); }
  const parts: Part[] = texts.map(t => {
    let out = '', at = 0, sty = 0, align = 0, left = 0; const on = { i: false, u: false, s: false, a: false };
    for (let pi = 0; pi < (t.paras.length || 1); pi++) {
      const [n, at2] = t.paras[pi] ?? [t.data.length, 0], d = t.data.subarray(at, at + n); at += n; let s = '', open = ''; const head0 = sty;
      const shut = () => { const c = open; s += (on.a ? '</a>' : '') + (on.s ? '</s>' : '') + (on.u ? '</u>' : '') + (on.i ? '</i>' : '') + (c ? `</${c}>` : ''); }, start = (link = '') => { const k = STY[sty]; open = k && !/^h/.test(k) ? k : ''; s += (open ? `<${open}>` : '') + (on.i ? '<i>' : '') + (on.u ? '<u>' : '') + (on.s ? '<s>' : '') + link; if (link) on.a = true; }; let link = on.a ? '<a>' : ''; start(link);
      let from = 0, skip = 0, big = sty; const flush = (e: number) => { let v = d.subarray(from, e); if (skip) { const k = Math.min(skip, v.length); v = v.subarray(k); skip -= k; } if (v.length) s += esc(dec.decode(v)); };
      for (let i = 0; i < d.length; i++) {
        if (d[i] !== 0) continue; flush(i); const f = d[i + 1] ?? 0, k = f & 7, a = d.subarray(i + 2, i + 2 + k); i += 1 + k; from = i + 1; const w = (o: number) => (a[o] ?? 0) << 8 | (a[o + 1] ?? 0);
        if (f === 0x0a || f === 0x0c) { shut(); on.a = false; const id = w(0), to = known.has(id) ? `#c${id}${f === 0x0c ? `-${w(2)}` : ''}` : mail.has(id) ? `mailto:${mail.get(id)}` : /^(https?|mailto):/.test(links.get(id) ?? '') ? links.get(id)! : ''; start(link = to ? `<a href="${esc(to)}">` : '<a>'); } else if (f === 0x08) { shut(); on.a = false; link = ''; start(); }
        else if (f === 0x11) { shut(); sty = a[0] < 12 ? a[0] : 0; if (sty >= 1 && sty <= 6) big = sty; start(on.a ? link : ''); } else if (f === 0x1a) s += img(w(0)); else if (f === 0x5c) s += img(w(2)) || img(w(0)); else if (f === 0x22) left = a[0]; else if (f === 0x29) align = a[0]; else if (f === 0x33) s += '<hr>'; else if (f === 0x38) s += '<br>';
        else if (f === 0x40 || f === 0x48 || f === 0x60 || f === 0x68 || f === 0x70 || f === 0x78) { shut(); const v = !(f & 8); if (f < 0x50) on.i = v; else if (f < 0x70) on.u = v; else on.s = v; start(on.a ? link : ''); } else if (f === 0x83 || f === 0x85) { s += esc(String.fromCodePoint(Math.min(0x10ffff, f === 0x83 ? w(1) : w(1) * 65536 + w(3)))); skip = a[0]; }
      }
      flush(d.length); shut(); s = s.replace(/^(?:\s|<br>)+|(?:\s|<br>)+$/g, '').replace(/(?:<br>\s*){3,}/g, '<br><br>'); const words = s.replace(/<(?!img|hr)[^>]*>/g, '').trim(), hd = big >= 1 && big <= 6 && (sty === big || head0 !== big || sty === 0) ? big : 0, key = `${t.uid}-${pi}`, id = jumps.has(key) ? ` id="c${key}"` : ''; if (!words) { if (id) out += `<a${id}></a>`; continue; }
      if (/^<hr>$/.test(words)) { out += '<hr class="line">'; continue; } const css = `${['', 'text-align:right;', 'text-align:center;', 'text-align:justify;'][align] ?? ''}${left > 4 && left < 80 ? `margin-inline-start:${(left / 14).toFixed(1)}em;` : ''}${at2 & 7 && !hd ? 'margin-top:.55em;' : ''}${align === 2 ? 'text-indent:0;' : ''}`, tag = hd ? `h${hd}` : 'p'; out += `<${tag}${id}${css ? ` style="${css}"` : ''}>${s}</${tag}>\n`;
    }
    return { id: `c${t.uid}`, html: out };
  });
  // The name of a Palm file holds 31 letters. The first page often says the rest.
  const page = (parts[0]?.html ?? '').slice(0, 6000).replace(/<[^>]*>/g, '\n').replace(/&#39;/g, "'").replace(/&amp;/g, '&'), told = (k: string) => new RegExp(`^\\s*${k}:\\s*(\\S.{0,200})$`, 'm').exec(page)?.[1].trim(), name = p.name.split('\n')[0].replace(/\s+\d{5}$/, ''), title = told('Title');
  return bind({ info: { title: title?.toLowerCase().startsWith(name.toLowerCase().slice(0, 12)) ? title : name, author: told('Author'), language: told('Language') === 'English' ? 'en' : undefined }, parts, css: 'hr.line{height:1px;background:color-mix(in srgb,currentColor 22%,transparent);width:40%;margin:2em auto}hr.line::after{content:none}', images, facts: { Missing: lost ? `${lost} damaged parts` : undefined } });
}
