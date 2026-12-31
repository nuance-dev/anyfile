import type { Bytes, Input } from '../../core/types.ts';
import { area, BW, cga, EGA64, need, paint, PC16, planes, screen, shape, u16, u32, unpack, vga, VGA256, type Img, type Pal } from './px.ts';

/** PC Paint and Pictor. Pictures (.pic) know their colours; clippings (.clp) do not. */
export function pictor({ bytes: b, ext }: Input): Img {
  const pic = u16(b, 0) === 0x1234, w = u16(b, 2), h = u16(b, 4); let info = b[10], mode = 0, desc = 0, es = 0, at: number, data: Bytes; area(w, h); void ext;
  const block = (p: number, end: number, mark: number, out: Uint8Array, o: number, max: number) => { end = Math.min(end, b.length); while (p < end && o < max) { const c = b[p++]; if (c !== mark) { out[o++] = c; continue; } let n = b[p++]; if (n === 0) { n = u16(b, p); p += 2; } out.fill(b[p++], o, Math.min(o + n, max)); o += n; } return Math.min(o, max); };
  if (pic) {
    if (b[11] === 0xff) { mode = b[12]; desc = u16(b, 13); es = u16(b, 15); at = 17 + es; } else at = 27; const n = u16(b, at), bpp = (info & 15) * ((info >> 4) + 1), size = info >> 4 ? (w + 7 >> 3) * h * bpp : Math.ceil(w * bpp / 8) * h; at += 2;
    if (mode >= 0x30 && mode <= 0x33) throw new Error('a text screen'); if (!n) data = b.subarray(at); else { const out = new Uint8Array(size); let o = 0; for (let i = 0; i < n && at + 5 < b.length; i++) { const l = u16(b, at), full = u16(b, at + 2); block(at + 5, at + l, b[at + 4], out, o, Math.min(size, o + full)); o += full; at += Math.max(l, 5); } if (o < size * .3) throw new Error('cut off'); data = out; }
  } else { const packed = info === 0xff; if (packed) info = b[11]; const bpp = (info & 15) * ((info >> 4) + 1); if (!bpp) throw new Error('damaged'); const size = info >> 4 ? (w + 7 >> 3) * h * bpp : Math.ceil(w * bpp / 8) * h; if (packed) { data = new Uint8Array(size); block(13, b.length, b[12], data as Uint8Array, 0, size); } else { need(b, 11, size, .9); data = b.subarray(11); } }
  const n = info === 0x31 ? 16 : info === 0x11 ? 4 : 1 << info, e = b.subarray(17, 17 + es); let pal: Pal = n === 2 ? BW : n === 4 ? cga(1, true) : n === 16 ? PC16 : VGA256, idx: Uint8Array;
  if (desc === 1) pal = cga(Math.min(2, e[0] >> 1), !(e[0] & 1), e[1] & 15); else if (desc === 2) pal = Uint8Array.from([...e.subarray(0, 16)].flatMap(c => [...PC16.subarray((c & 15) * 3, (c & 15) * 3 + 3)])); else if (desc === 3) pal = Uint8Array.from([...e.subarray(0, 16)].flatMap(c => [...EGA64.subarray((c & 63) * 3, (c & 63) * 3 + 3)])); else if (desc >= 4) pal = vga(e, 0, n);
  if (pal.length < n * 3) { const p = new Uint8Array(768); p.set(pal); pal = p; }
  if (info === 1) idx = unpack(data, 0, w + 7 >> 3, 1, w, h); else if (info === 2) idx = unpack(data, 0, w + 3 >> 2, 2, w, h); else if (info === 4) idx = unpack(data, 0, w + 1 >> 1, 4, w, h); else if (info === 8) idx = unpack(data, 0, w, 8, w, h); else if (info === 0x31 || info === 0x11) { const s = w + 7 >> 3; idx = planes(data, 0, s, s * h, info >> 4 ? (info >> 4) + 1 : 1, w, h); } else throw new Error('unknown kind');
  const up = new Uint8Array(idx.length); for (let y = 0; y < h; y++) up.set(idx.subarray((h - 1 - y) * w, (h - y) * w), y * w); const i = paint(w, h, up, pal); if (!pic && n > 2 && n < 256) i.facts = { Colours: 'standard ones, a clipping keeps none' };
  const c = String.fromCharCode(mode); return 'ABIJL'.includes(c) && mode ? shape(i, 5, 6) : 'CD'.includes(c) && mode ? shape(i, 2, 5) : 'EFGHN'.includes(c) && mode ? shape(i, 3, 4) : 'KR'.includes(c) && mode ? shape(i, 5, 6) : i;
}

/** IBM Storyboard. The first version stored whole CGA screens, later ones columns of bytes. */
export function storyboard({ bytes: b }: Input): Img {
  if (b[2] === 0x5f) {
    const mode = b[7], s = u16(b, 11), h = u16(b, 13), size = s * h, out = new Uint8Array(area(s, h)); let p = 17, o = 0; if (mode !== 4 && mode !== 6) throw new Error('a text screen');
    while (o < size && p + 1 < b.length) { const n = u16(b, p); p += 2; if (!n) break; const c = n & 0x7fff; if (n < 0x8000) { out.set(b.subarray(p, Math.min(p + c, p + size - o, b.length)), o); p += c; } else out.fill(b[p++], o, o + c); o += c; } if (o < size * .3) throw new Error('cut off');
    return mode === 6 ? shape(paint(s * 8, h, unpack(out, 0, s, 1, s * 8, h), BW), 2, 5) : shape(paint(s * 4, h, unpack(out, 0, s, 2, s * 4, h), cga(1, true)), 5, 6);
  }
  const k = b[1] << 8 | b[3], w = u16(b, 5), h = u16(b, 7), long = b[1] === 0x86; const [sh, bpp, at] = b[1] === 0x85 ? [200, 8, 1856] : long ? [480, 8, 2816] : k === 0x8408 ? [200, 2, 2048] : k === 0x8401 ? [200, 4, 2048] : k === 0x8403 ? [350, 4, 2048] : k === 0x8407 ? [480, 4, 2048] : [0, 0, 0]; if (!bpp) throw new Error('unknown screen');
  const cols = w + 7 >> 3, span = cols * h, size = bpp === 8 ? area(w, h) : span * bpp, out = new Uint8Array(size); area(w, h); let p = at, o = 0;
  while (o < size && p < b.length) {
    const c = b[p++]; let n: number; if (c === 0) { out.set(b.subarray(p, p + size - o), o); break; }
    if (long && c === 0x7f) { n = u16(b, p); p += 2; out.set(b.subarray(p, p + Math.min(n, size - o)), o); p += n; } else if (c < 0x80) { n = c; out.set(b.subarray(p, p + Math.min(n, size - o)), o); p += n; } else if (c === 0x80) throw new Error('damaged');
    else if (long && c >= 0xfd && c < 0xff) { n = c === 0xfd ? u16(b, p) : b[p]; p += c === 0xfd ? 2 : 1; for (let i = 0; i < n && o + i < size; i++) out[o + i] = out[o + i - w]; } else { if (long && c === 0xff) { n = u16(b, p); p += 2; } else n = c & 127; out.fill(b[p++], o, o + n); } o += n;
  }
  if (bpp === 8) { const pal = new Uint8Array(768); for (let i = 0; i < 256; i++) for (let c = 0; c < 3; c++) { const v = b[128 + c * 256 + i] & 63; pal[i * 3 + c] = v << 2 | v >> 4; } const i = paint(w, h, out, pal); return sh === 200 ? shape(i, 5, 6) : i; }
  const pal = new Uint8Array(48), map = bpp === 2 ? [3, 1, 2, 0] : sh === 200 ? [0, 11, 13, 15, 6, 4, 2, 9, 8, 3, 5, 7, 14, 12, 10, 1] : [0, 11, 6, 4, 13, 15, 2, 9, 8, 3, 14, 12, 5, 7, 10, 1];
  if (bpp === 2) { const t = cga((b[13] & 15) === 6 ? 2 : 1, true, b[14] & 15); map.forEach((m, i) => pal.set(t.subarray(m * 3, m * 3 + 3), i * 3)); } else map.forEach((m, i) => { let c = b[13 + m] & 63; if (c === 6 && sh === 200) c = 20; pal.set(EGA64.subarray(c * 3, c * 3 + 3), i * 3); });
  const idx = new Uint8Array(w * h); for (let q = 0; q < bpp; q++) for (let c = 0; c < cols; c++) for (let y = 0; y < h; y++) { const v = out[q * span + c * h + y]; for (let x = 0; x < 8 && c * 8 + x < w; x++) if (v >> (7 - x) & 1) idx[y * w + c * 8 + x] |= 1 << q; }
  const i = paint(w, h, idx, pal); return bpp === 2 ? shape(i, 5, 6) : sh === 200 ? shape(i, 2, 5) : sh === 350 ? shape(i, 3, 4) : i;
}

/** Inset and HiJaak screen captures, in tiles where a row only stores what differs from the one above. */
export function insetpix({ bytes: b }: Input): Img {
  const n = u16(b, 2), item = new Map<number, { at: number; n: number }>(); if (n > 5000) throw new Error('damaged'); for (let i = 0; i < n; i++) { const p = 4 + i * 8; if (p + 8 > b.length) break; item.set(u16(b, p), { n: u16(b, p + 2), at: u32(b, p + 4) }); }
  const inf = item.get(0), pi = item.get(1), ti = item.get(2); if (!inf || !ti) throw new Error('parts missing'); if (!(b[inf.at + 1] & 1)) throw new Error('a text screen');
  const w = u16(b, inf.at + 18), h = u16(b, inf.at + 20), fore = b[inf.at + 22], d = b.subarray(inf.at + 25, inf.at + 29), hx = b[inf.at + 30], vx = b[inf.at + 31], th = u16(b, ti.at), tw = u16(b, ti.at + 2), cols = u16(b, ti.at + 6), idx = new Uint8Array(area(w, h)), s = tw >> 3, cb = s + 7 >> 3; if (!s || !th || !cols || fore > 8) throw new Error('damaged');
  for (const [id, it] of item) {
    if (id < 0x8000 || id === 0xffff) continue; const t = id - 0x8000, X = t % cols * tw, Y = Math.floor(t / cols) * th, rows = Math.min(th, h - Y), end = Math.min(b.length, it.at + it.n); let p = it.at; const row = new Uint8Array(s);
    for (let q = 0; q < fore; q++) for (let y = 0; y < rows && p < end; y++) { if (!y) { row.set(b.subarray(p, p + s)); p += s; } else { const c = p; p += cb; for (let i = 0; i < s; i++) if (b[c + (i >> 3)] >> (7 - (i & 7)) & 1) row[i] = b[p++]; } for (let x = 0; x < tw && X + x < w; x++) if (row[x >> 3] >> (7 - (x & 7)) & 1) idx[(Y + y) * w + X + x] |= 1 << q; }
  }
  const pal = new Uint8Array(768); pal.set(fore === 1 ? BW : PC16); if (pi) { const lone = !d[1] && !d[2] && !d[3], top = d[0] && !lone ? 170 : 255, f = (k: number, v: number) => { if (d[k] === 4) v = v === 1 ? 2 : v === 2 ? 1 : v; return d[k] > 1 ? v * top / (d[k] - 1) : 0; }; for (let i = 0; i < Math.min(256, pi.n >> 2); i++) { const e = pi.at + i * 4; for (let c = 0; c < 3; c++) pal[i * 3 + c] = Math.min(255, lone ? b[e] * 255 / Math.max(1, d[0] - 1) : f(c + 1, b[e + 1 + c]) + (top === 170 && b[e] ? 85 : 0)); } }
  const i = paint(w, h, idx, pal), r = hx && vx ? hx / vx : 1; return r > 2 ? shape(i, 2, 5) : r > 1.25 ? shape(i, 3, 4) : r > 1.1 ? shape(i, 5, 6) : i;
}

