import { ascii, inflate } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { amigaPal, be16, be32, cycle, need, paint, planar, room, stPal, type Pal, type Pic, type Range } from './paint.ts';
import { bank, packbits } from './unpack.ts';

export interface Chunk { id: string; at: number; end: number }
export function chunks(b: Bytes, at = 12, end = b.length): Chunk[] {
  const out: Chunk[] = []; while (at + 8 <= end && out.length < 20000) { const id = ascii(b, at, 4); if (!/^[ -~]{4}$/.test(id)) { if (!out.length) break; at++; if (at - out[out.length - 1].end > 3) break; continue; } const n = be32(b, at + 4), e = Math.min(end, at + 8 + n); out.push({ id, at: at + 8, end: e }); at = e + (n & 1 && !/[A-Z]/.test(ascii(b, e, 1)) ? 1 : 0); } return out;
}
const one = (c: Chunk[], id: string) => c.find(x => x.id === id);

interface Head { w: number; h: number; planes: number; mask: number; key: number; pack: number; ax: number; ay: number; camg: number; ham: boolean; ehb: boolean; pal: Pal; colors: number; row: number; all: number }
function head(b: Bytes, c: Chunk[]): Head {
  const m = one(c, 'BMHD'); if (!m) throw new Error('no picture inside'); if (m.end - m.at < 20) throw new RangeError('short BMHD'); const w = be16(b, m.at), h = be16(b, m.at + 2), planes = b[m.at + 8], mask = b[m.at + 9]; room(w, h);
  const cm = one(c, 'CMAP'), colors = cm ? Math.min(256, Math.floor((cm.end - cm.at) / 3)) : 0, g = one(c, 'CAMG'); let camg = g && g.end - g.at >= 4 ? be32(b, g.at) : -1; if (camg > 0xfffff) camg &= 0xffff;
  const ham = planes === 6 ? (camg >= 0 ? !!(camg & 0x800) : colors <= 16) : planes === 8 || planes === 7 || planes === 5 ? camg >= 0 && !!(camg & 0x800) : false, ehb = !ham && planes === 6 && (camg >= 0 && !!(camg & 0x80) || colors <= 32);
  const pal: Pal = new Uint8Array(768); if (cm) { pal.set(b.subarray(cm.at, cm.at + colors * 3)); if (pal.every(v => !(v & 15))) for (let i = 0; i < pal.length; i++) pal[i] |= pal[i] >> 4; } else for (let i = 0, n = 1 << Math.min(8, planes); i < n; i++) pal.fill(Math.round(i * 255 / (n - 1)), i * 3, i * 3 + 3);
  if (ehb) for (let i = 0; i < 96; i++) pal[96 + i] = pal[i] >> 1;
  const row = (w + 15 >> 4) * 2; return { w, h, planes, mask, key: be16(b, m.at + 12), pack: b[m.at + 10], ax: b[m.at + 14], ay: b[m.at + 15], camg, ham, ehb, pal, colors, row, all: planes + (mask === 1 ? 1 : 0) };
}
/** Pixels were not square: tall on a 640 x 200 screen, wide on an interlaced 320 x 400 one. */
function shape(q: Head): { sx: number; sy: number } {
  if (q.planes >= 24) return { sx: 1, sy: 1 };
  if (q.ax && q.ay && !(q.ax === 10 && q.ay === 11)) { const r = q.ax / q.ay; if (r < 0.55 && r > 0.1) return { sx: 1, sy: Math.round(1 / r) }; if (r > 1.6 && r < 9) return { sx: Math.round(r), sy: 1 }; return { sx: 1, sy: 1 }; }
  if (q.camg > 0 && q.ax) { const hi = q.camg & 0x8000, lace = q.camg & 4, sup = (q.camg & 0x8020) === 0x8020; if (sup) return { sx: 1, sy: lace ? 2 : 4 }; if (hi && !lace && q.w >= 400 && q.h <= 300) return { sx: 1, sy: 2 }; if (!hi && lace && q.h > 300) return { sx: 2, sy: 1 }; } return { sx: 1, sy: 1 };
}
function planeBytes(q: Head) {
  if (q.planes < 1 || (q.planes > 8 && q.planes !== 24 && q.planes !== 32)) throw new Error(`${q.planes} planes is not known`);
  const size = q.row * q.all * q.h; if (size > 200e6) throw new Error('strange size');
  return size;
}
/** Body to lines of planes: line 0 plane 0, line 0 plane 1, ... */
function body(b: Bytes, c: Chunk, q: Head, form: string): Uint8Array {
  const size = planeBytes(q);
  if (form === 'ACBM') {
    // ABIT stores complete planes, including the optional mask, in sequence.
    if (c.end - c.at < size) throw new RangeError('the file is cut short');
    const out = new Uint8Array(size);
    for (let p = 0; p < q.all; p++) for (let y = 0; y < q.h; y++) {
      const at = c.at + (p * q.h + y) * q.row;
      out.set(b.subarray(at, at + q.row), (y * q.all + p) * q.row);
    }
    return out;
  }
  // Zero-filling a truncated masked picture would invent pixels and transparency.
  const masked = q.mask === 1 || q.mask === 2;
  if (masked && (q.pack === 0 || q.pack === 1) && (c.end - c.at) * (q.pack ? 64 : 1) < size) throw new RangeError('the file is cut short');
  if (q.pack === 0) { const out = new Uint8Array(size); out.set(b.subarray(c.at, Math.min(c.end, c.at + size))); return out; }
  if (q.pack === 1) { const r = packbits(b, c.at, size, c.end); if (r.got < (masked ? size : size / 50)) throw new RangeError('the file is cut short'); return r.out; }
  if (q.pack === 2) { const out = new Uint8Array(size); let p = 0; for (const v of chunks(b, c.at, c.end)) if (v.id === 'VDAT' && p < q.all) { vdat(b, v, out, p * q.row, q.row, q.row * q.all, q.h); p++; } if (!p || (masked && p < q.all)) throw new Error('damaged picture'); return out; }
  throw new Error(`packing ${q.pack} is not known`);
}
/** Deluxe Paint on the Atari: each plane in columns of words. */
function vdat(b: Bytes, c: Chunk, out: Uint8Array, base: number, row: number, step: number, h: number) {
  const n = be16(b, c.at) - 2; let ctl = c.at + 2, d = ctl + n, x = 0, y = 0; const end = d, put = (p: number) => { if (x < row) { const o = base + y * step + x; out[o] = b[p]; out[o + 1] = b[p + 1]; } if (++y >= h) { y = 0; x += 2; } };
  while (ctl < end && x < row && d + 2 <= c.end) { const v = b[ctl++] << 24 >> 24; let k = Math.abs(v), lit = v < 0; if (v === 0 || v === 1) { k = be16(b, d); d += 2; lit = v === 0; } if (lit) for (; k > 0 && d + 2 <= c.end && x < row; k--, d += 2) put(d); else { for (; k > 0 && x < row; k--) put(d); d += 2; } }
}

type Lines = (y: number, pal: Pal) => boolean | void;
/** Some pictures change the palette while the screen is being drawn. */
function perLine(b: Bytes, cs: Chunk[], q: Head): { name: string; fn: Lines } | null {
  const s = one(cs, 'SHAM'), t = one(cs, 'CTBL') ?? one(cs, 'BEAM'), g = one(cs, 'PCHG');
  if (s || t) { const c = (t ?? s)!, at = c.at + (t ? 0 : 2), lines = Math.floor((c.end - at) / 32); if (lines < 1) return null; const each = lines <= q.h / 2 ? Math.max(1, Math.round(q.h / lines)) : 1; return { name: s ? 'New palette on every line' : 'New palette on every line', fn: (y, pal) => { const l = Math.min(lines - 1, Math.floor(y / each)); pal.set(amigaPal(b, at + l * 32, 16)); } }; }
  const r = one(cs, 'RAST'); if (r && !g) { const n = Math.floor((r.end - r.at) / 34), at = new Map<number, number>(); for (let i = 0; i < n; i++) at.set(be16(b, r.at + i * 34), r.at + i * 34 + 2); if (!n) return null; return { name: 'Palette changes down the screen', fn: (y, pal) => { const p = at.get(y); if (p !== undefined) pal.set(stPal(b, p, 16)); } }; }
  return g ? pchg(b, g) : null;
}
function pchg(b: Bytes, c: Chunk): { name: string; fn: Lines } | null {
  need(b, c.at, 20); const pack = be16(b, c.at), flags = be16(b, c.at + 2), start = be16(b, c.at + 4) << 16 >> 16, count = be16(b, c.at + 6); let d = b.subarray(c.at + 20, c.end), p = 0;
  if (pack === 1) { const info = be32(d, 0), size = be32(d, 4); if (size > 4e6 || info > d.length) return null; d = huff(d, 8, info, size); } else if (pack) return null;
  const mask = p; p += Math.ceil(count / 32) * 4; const at: Map<number, [number, number, number, number][]> = new Map();
  for (let i = 0; i < count; i++) { if (!(d[mask + (i >> 3)] & 128 >> (i & 7))) continue; const l: [number, number, number, number][] = [];
    if (flags & 1) { const a = d[p], z = d[p + 1]; p += 2; for (let k = 0; k < a + z; k++, p += 2) { need(d, p, 2); const v = be16(d, p); l.push([(v >> 12) + (k < a ? 0 : 16), (v >> 8 & 15) * 17, (v >> 4 & 15) * 17, (v & 15) * 17]); } }
    else { const n = be16(d, p); p += 2; for (let k = 0; k < n; k++, p += 6) { need(d, p, 6); l.push([be16(d, p), d[p + 3], d[p + 5], d[p + 4]]); } }
    at.set(start + i, l); }
  let done = start - 1; const run = (y: number, pal: Pal) => { for (const [r, x, g, u] of at.get(y) ?? []) if (r < 256) { pal[r * 3] = x; pal[r * 3 + 1] = g; pal[r * 3 + 2] = u; } };
  return { name: 'Palette changes down the screen', fn: (y, pal) => { while (done < y) run(++done, pal); return true; } };
}
function huff(d: Bytes, at: number, info: number, size: number): Uint8Array {
  const out = new Uint8Array(size), root = at + info - 2, word = (p: number) => { need(d, p, 2); return be16(d, p) << 16 >> 16; }; let s = at + info, o = 0, p = root, bits = 0, w = 0;
  while (o < size) { if (!bits) { w = be32(d, s); s += 4; bits = 32; } const v = w & 0x80000000; w <<= 1; bits--; if (v) { const x = word(p); if (x >= 0) { out[o++] = x; p = root; } else p += x; } else { p -= 2; const x = word(p); if (x > 0 && x & 0x100) { out[o++] = x & 255; p = root; } } } return out;
}

/** Hold and modify: a pixel can keep its neighbour's colour and change one part of it. */
function ham(idx: Uint8Array, w: number, h: number, planes: number, base: Pal, lines?: Lines): Uint8Array {
  const o = new Uint8Array(w * h * 4), deep = planes >= 7, sh = deep ? 6 : 4, low = (1 << sh) - 1, pal = base.slice(); let j = 0, i = 0;
  for (let y = 0; y < h; y++) { lines?.(y, pal); let r = pal[0], g = pal[1], u = pal[2]; for (let x = 0; x < w; x++, i++, j += 4) { const v = idx[i], k = v & low, d = deep ? k << 2 | k >> 4 : k * 17; switch (v >> sh) { case 0: r = pal[k * 3]; g = pal[k * 3 + 1]; u = pal[k * 3 + 2]; break; case 1: u = d; break; case 2: r = d; break; default: g = d; } o[j] = r; o[j + 1] = g; o[j + 2] = u; o[j + 3] = 255; } } return o;
}
const COOKIE = [0xa, 2, 0xf, 5, 8, 4, 0xd, 0xc, 6, 0xd, 0xb, 0, 7, 0xf, 1];
/** HAM-E: a box on the monitor plug read pairs of pixels as bytes and found its palette hidden in the first lines. */
function hamE(idx: Uint8Array, w: number, h: number): Pic | null {
  const mark = (y: number) => { const o = y * w; for (let i = 0; i < 15; i++) if (idx[o + i] !== COOKIE[i]) return 0; return idx[o + 15]; }; if (w < 400 || (mark(0) !== 4 && mark(0) !== 8)) return null;
  const lace = h > 300, f = lace ? 2 : 1, W = w >> 1, at = (x: number, y: number) => idx[y * w + x * 2] << 4 | idx[y * w + x * 2 + 1], pals = Array.from({ length: f }, () => new Uint8Array(768)), rgba = new Uint8Array(W * h * 4); let mode = mark(0); const rows = new Uint8Array(h), next = Array(f).fill(0);
  for (let y = 0; y < h; y++) { const k = y % f, m = mark(y), pal = pals[k]; if (m) { mode = m; if (!rows[y - f]) next[k] = 0; for (let i = 0; i < 192; i++) pal[(next[k] & 3) * 192 + i] = at(8 + i, y); next[k]++; rows[y] = 1; continue; }
    let r = pal[0], g = pal[1], u = pal[2], bank = 0; for (let x = 0; x < W; x++) { const v = at(x, y), o = (y * W + x) * 4; if (mode === 4) { r = pal[v * 3]; g = pal[v * 3 + 1]; u = pal[v * 3 + 2]; } else { const n = v & 63; switch (v >> 6) { case 0: if (n < 60) { const q = (bank * 64 + n) * 3; r = pal[q]; g = pal[q + 1]; u = pal[q + 2]; } else bank = n - 60; break; case 1: u = n << 2 | n >> 4; break; case 2: r = n << 2 | n >> 4; break; default: g = n << 2 | n >> 4; } } rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = u; rgba[o + 3] = 255; } }
  let top = 0; while (top < h && rows[top]) top++; const H = h - top; if (H < 8) return null; return { w: W, h: H, rgba: rgba.slice(top * W * 4), sy: 1, sx: lace ? 2 : 1, facts: { Colours: mode === 4 ? 'HAM-E, 256 colours' : 'HAM-E, 262,144 colours' } };
}
const DCTV = [0x49, 0x87, 0x28, 0xde, 0x11, 0x0b, 0xef, 0xd2, 0x0c, 0x8e, 0x8b, 0x35];

/** Lines of planes to colours. */
function draw(buf: Uint8Array, q: Head, lines?: { name: string; fn: Lines } | null, pal = q.pal): { rgba: Uint8Array; idx?: Uint8Array } {
  const { w, h, planes, row, all } = q;
  if (planes === 24 || planes === 32) { const o = new Uint8Array(w * h * 4), v = new Uint32Array(w * h); planar(buf, 0, w, h, planes, row * all, row, v); for (let i = 0, j = 0; i < v.length; i++, j += 4) { o[j] = v[i]; o[j + 1] = v[i] >> 8; o[j + 2] = v[i] >> 16; o[j + 3] = planes === 32 ? v[i] >>> 24 : 255; } if (planes === 32) opaque(o); return { rgba: o }; }
  const idx = planar(buf, 0, w, h, planes, row * all, row) as Uint8Array; let rgba: Uint8Array;
  if (q.ham) rgba = ham(idx, w, h, planes, pal, lines?.fn);
  else if (lines) { rgba = new Uint8Array(w * h * 4); const p = pal.slice(); for (let y = 0; y < h; y++) { lines.fn(y, p); if (q.ehb) for (let i = 0; i < 96; i++) p[96 + i] = p[i] >> 1; rgba.set(paint(idx.subarray(y * w, (y + 1) * w), p), y * w * 4); } }
  else rgba = paint(idx, pal);
  if (q.mask === 1) {
    const m = planar(buf, planes * row, w, h, 1, row * all, 0);
    for (let i = 0; i < m.length; i++) rgba[i * 4 + 3] = m[i] * 255;
  } else if (q.mask === 2) {
    // Compare source indices, even when two palette entries have identical RGB.
    for (let i = 0; i < idx.length; i++) if (idx[i] === q.key) rgba[i * 4 + 3] = 0;
  }
  return { rgba, idx: q.ham || lines ? undefined : idx };
}
const opaque = (o: Uint8Array) => { let any = false; for (let i = 3; i < o.length; i += 4) if (o[i]) { any = true; break; } if (!any) for (let i = 3; i < o.length; i += 4) o[i] = 255; };

export function ilbm(b: Bytes, from = 12, end = b.length, form = ascii(b, 8, 4)): Pic {
  const cs = chunks(b, from, end), q = head(b, cs), c = one(cs, form === 'ACBM' ? 'ABIT' : 'BODY') ?? one(cs, 'BODY') ?? one(cs, 'ABIT'); if (!c) throw new Error('only a palette, no picture');
  if (form === 'RGBN' || form === 'RGB8') return rgbn(b, c, q, form);
  if (form === 'PBM ') { const row = q.w + 1 & ~1, size = row * q.h, raw = q.pack === 1 ? packbits(b, c.at, size, c.end).out : new Uint8Array(size); if (!q.pack) raw.set(b.subarray(c.at, Math.min(c.end, c.at + size))); const idx = new Uint8Array(q.w * q.h); for (let y = 0; y < q.h; y++) idx.set(raw.subarray(y * row, y * row + q.w), y * q.w); return { w: q.w, h: q.h, ...shape(q), rgba: paint(idx, q.pal, q.mask === 2 ? q.key : -1), facts: { Colours: 256 } }; }
  const buf = body(b, c, q, c.id === 'ABIT' ? 'ACBM' : form), lines = perLine(b, cs, q), { rgba, idx } = draw(buf, q, lines), { sx, sy } = shape(q);
  if (q.planes === 4 && q.w >= 400 && idx) { const e = hamE(idx, q.w, q.h); if (e) return e; }
  let tv = false; if (q.row >= 64) for (let p = 0; p < q.planes; p++) if (DCTV.every((v, i) => buf[(p + 1) * q.row - 32 + i] === v)) tv = true; if (tv) throw new Error('needs a DCTV decoder box');
  const ranges: Range[] = []; if (idx) for (const x of cs) { if (x.id === 'CRNG' && x.end - x.at >= 8) { const rate = be16(b, x.at + 2), f = be16(b, x.at + 4); if (f & 1 && rate > 36) ranges.push({ lo: b[x.at + 6], hi: b[x.at + 7], ms: 16384 / rate * 1000 / 60, back: !!(f & 2) }); } if (x.id === 'CCRT' && x.end - x.at >= 14) { const dir = be16(b, x.at) << 16 >> 16; if (dir) ranges.push({ lo: b[x.at + 2], hi: b[x.at + 3], ms: be32(b, x.at + 4) * 1000 + be32(b, x.at + 8) / 1000, back: dir > 0 }); } }
  const note = one(cs, 'ANNO') ?? one(cs, 'NAME'), by = one(cs, 'AUTH');
  return { w: q.w, h: q.h, rgba, sx, sy, facts: { Colours: q.planes >= 24 ? '16.7 million' : q.ham ? `${q.planes > 6 ? 'HAM8, 16.7 million' : 'HAM, 4,096'}` : q.ehb ? '64, half of them half as bright' : 1 << q.planes, Palette: lines?.name, Author: by && ascii(b, by.at, Math.min(80, by.end - by.at)).replace(/\0.*/s, ''), Note: note && ascii(b, note.at, Math.min(120, note.end - note.at)).replace(/\0.*/s, '').replace(/^\$VER:\s*/, '') }, also: idx && ranges.length ? cycle(idx, q.pal, q.w, q.h, ranges, sx, sy, q.mask ? rgba : undefined) : [] };
}
/** Turbo Silver and Impulse: runs of whole colours. */
function rgbn(b: Bytes, c: Chunk, q: Head, form: string): Pic {
  const n = q.w * q.h, o = new Uint8Array(n * 4); let i = 0, p = c.at; const deep = form === 'RGB8';
  while (i < n && p + 2 <= c.end) { let r, g, u, k; if (deep) { need(b, p, 4); r = b[p]; g = b[p + 1]; u = b[p + 2]; k = b[p + 3] & 127; p += 4; } else { r = (b[p] >> 4) * 17; g = (b[p] & 15) * 17; u = (b[p + 1] >> 4) * 17; k = b[p + 1] & 7; p += 2; } if (!k) { k = b[p++] ?? 0; if (!k) { k = be16(b, p); p += 2; } } if (!k) throw new Error('damaged picture'); for (; k > 0 && i < n; k--, i++) { o[i * 4] = r; o[i * 4 + 1] = g; o[i * 4 + 2] = u; o[i * 4 + 3] = 255; } }
  if (i < n / 4) throw new RangeError('the file is cut short'); return { w: q.w, h: q.h, rgba: o, ...shape(q), facts: { Colours: deep ? '16.7 million' : 4096 } };
}
/** TVPaint: whole pixels, one or more frames. */
export function deep(b: Bytes): Pic {
  let w = 0, h = 0, W = 0, H = 0, pack = 0, comp: number[] = [], tv: Uint8Array | null = null; const frames: Uint8Array[] = []; let note: string | undefined;
  for (const c of chunks(b)) { if (c.id === 'DGBL') { W = w = be16(b, c.at); H = h = be16(b, c.at + 2); pack = be16(b, c.at + 4); } if (c.id === 'DLOC') { w = be16(b, c.at); h = be16(b, c.at + 2); } if (c.id === 'TVDC') tv = b.slice(c.at, c.end); if (c.id === 'DPEL') { const n = Math.min(8, be32(b, c.at)); comp = []; for (let i = 0; i < n; i++) { if (be16(b, c.at + 6 + i * 4) !== 8) throw new Error('unusual colour depth'); comp.push(be16(b, c.at + 4 + i * 4)); } }
    if (c.id === 'DBOD' && comp.length && frames.length < 400) { const px = room(w, h), k = comp.length, size = px * k, o = new Uint8Array(px * 4); let raw: Uint8Array; if (frames.length * px * 4 > 200e6) break;
      if (pack === 0) { need(b, c.at, size); raw = b.subarray(c.at, c.at + size); } else if (pack === 1) { raw = new Uint8Array(size); let p = c.at, i = 0; while (i < size && p < c.end) { const v = b[p++]; if (v < 128) { const n = Math.min((v + 1) * k, size - i); raw.set(b.subarray(p, p + n), i); p += n; i += n; } else if (v > 128) { for (let n = (257 - v) * k, j = 0; j < n && i < size; j++) raw[i++] = b[p + j % k]; p += k; } } } else if (pack === 5 && tv) raw = tvdc(b, c, w, h, k, tv); else throw new Error(`packing ${pack} is not known`);
      for (let i = 0; i < px; i++) { o[i * 4 + 3] = 255; for (let j = 0; j < k; j++) if (comp[j] >= 1 && comp[j] <= 4) o[i * 4 + comp[j] - 1] = raw[i * k + j]; } if (comp.includes(4)) opaque(o); frames.push(o); } }
  if (!frames.length) throw new Error('no picture inside'); return { w, h, rgba: frames[0], frames: frames.map(rgba => ({ rgba, ms: 80 })), facts: { Colours: '16.7 million', Page: W !== w || H !== h ? `${W} × ${H}` : undefined, Note: note } };
}
function tvdc(b: Bytes, c: Chunk, w: number, h: number, k: number, t: Uint8Array): Uint8Array {
  const out = new Uint8Array(w * h * k); let p = c.at * 2; const end = c.end * 2, nib = () => { const v = p & 1 ? b[p >> 1] & 15 : b[p >> 1] >> 4; p++; return v; };
  for (let y = 0; y < h; y++) for (let j = 0; j < k; j++) { let v = 0, x = 0, o = (y * w) * k + j; while (x < w) { if (p >= end) return out; let n = 1; const i = nib(); if (t[i * 2] || t[i * 2 + 1]) v = v + t[i * 2 + 1] & 255; else n = nib() + 1; for (; n > 0 && x < w; n--, x++, o += k) out[o] = v; } if (p & 1) p++; } return out;
}
export function chunky(b: Bytes): Pic {
  const cs = chunks(b), m = one(cs, 'CHHD'), p = one(cs, 'RGBA'), c = one(cs, 'CBDY'); if (!m || !p) throw new Error('no picture inside'); if (!c) throw new Error('unusual packing'); const w = be16(b, m.at), h = be16(b, m.at + 2), n = Math.min(256, p.end - p.at >> 2), pal = new Uint8Array(768); room(w, h); need(b, c.at, w * h);
  for (let i = 0; i < n; i++) pal.set(b.subarray(p.at + i * 4, p.at + i * 4 + 3), i * 3); return { w, h, rgba: paint(b.subarray(c.at, c.at + w * h) as Uint8Array, pal), facts: { Colours: n } };
}

/** Amiga animations: a first picture, then only what changed against the frame before last. */
export function anim(b: Bytes): Pic {
  let q: Head | null = null, bufs: Uint8Array[] = [], out: { rgba: Uint8Array; ms: number }[] = [], tick = 0, more = 0, lines: { name: string; fn: Lines } | null = null, sound = false; let pal: Pal = new Uint8Array(768);
  for (const f of chunks(b)) {
    if (f.id !== 'FORM') continue; const form = ascii(b, f.at, 4); if (form !== 'ILBM' && form !== 'ACBM') { if (form === '8SVX') sound = true; continue; } const cs = chunks(b, f.at + 4, f.end), a = one(cs, 'ANHD'), dp = one(cs, 'DPAN'), cm = one(cs, 'CMAP'); if (one(cs, 'SBDY')) sound = true; if (dp && dp.end - dp.at >= 5 && b[dp.at + 4]) tick = 1000 / b[dp.at + 4];
    if (!q) { q = head(b, cs); pal = q.pal; } else if (cm) { const t = b.slice(cm.at, Math.min(cm.end, cm.at + 768)); if (t.every(v => !(v & 15))) for (let i = 0; i < t.length; i++) t[i] |= t[i] >> 4; pal = pal.slice(); pal.set(t); if (q.ehb) for (let i = 0; i < 96; i++) pal[96 + i] = pal[i] >> 1; }
    if (out.length && (out.length + 1) * q.w * q.h * 4 > 220e6) { more++; continue; }
    const op = a ? b[a.at] : 0, rel = a && a.end - a.at >= 18 ? be32(b, a.at + 14) : 0, back = a && b[a.at + 18] || (op === 6 ? 4 : 2), bits = a && a.end - a.at >= 24 ? be32(b, a.at + 20) : 0, d = one(cs, 'DLTA'), bd = one(cs, 'BODY') ?? one(cs, 'ABIT'); let cur: Uint8Array;
    if (bd && (op === 0 || !bufs.length)) { cur = body(b, bd, q, bd.id === 'ABIT' ? 'ACBM' : form); } else {
      const old = bufs[Math.max(0, bufs.length - back)] ?? new Uint8Array(planeBytes(q)); cur = old.slice();
      if (d) delta(b, d, cur, q, op, bits); else if (bd && op === 1) { const m = a ? { w: be16(b, a.at + 2), h: be16(b, a.at + 4), x: be16(b, a.at + 6), y: be16(b, a.at + 8), mask: b[a.at + 1] } : null, r = m && m.w && m.h ? { ...q, row: (m.w + 15 >> 4) * 2, h: m.h } : q, x = body(b, bd, { ...r, all: q.all }, form), ox = m ? m.x >> 3 : 0, oy = m ? m.y : 0; for (let y = 0; y < r.h && y + oy < q.h; y++) for (let p = 0; p < q.all; p++) for (let i = 0; i < r.row && i + ox < q.row; i++) cur[((y + oy) * q.all + p) * q.row + ox + i] ^= x[(y * q.all + p) * r.row + i]; }
      else if (!cm && op !== 0 && !d) continue; }
    bufs.push(cur); if (bufs.length > 8) bufs.shift(); const l = perLine(b, cs, q); if (l) lines = l; out.push({ rgba: draw(cur, q, lines, pal).rgba, ms: rel ? rel * 1000 / 60 : tick }); }
  if (!q || !out.length) throw new Error('no picture inside');
  // The last two frames repeat the first two so that players could loop without a gap.
  const same = (i: number, j: number) => { const x = new Uint32Array(out[i].rgba.buffer), y = new Uint32Array(out[j].rgba.buffer); for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return false; return true; }; const n = out.length; if (n > 4 && !more && same(0, n - 2) && same(1, n - 1)) out = out.slice(0, n - 2);
  for (const f of out) if (!f.ms) f.ms = tick || 66; for (const f of out) f.ms = Math.max(16, Math.min(5000, f.ms));
  return { w: q.w, h: q.h, rgba: out[0].rgba, frames: out, ...shape(q), facts: { Colours: q.ham ? q.planes > 6 ? 'HAM8' : 'HAM, 4,096' : 1 << q.planes, Shown: more ? `first ${out.length} of ${out.length + more} frames` : undefined, Sound: sound ? 'not played' : undefined } };
}
/** Deluxe Paint animations on the Atari: only what changed, column by column. A control byte of 0 is a jump, negative ones are one longer than what they announce. */
function adat(b: Bytes, c: Chunk, out: Uint8Array, base: number, q: Head) {
  if (c.end - c.at < 4) return; const n = be16(b, c.at), end = Math.min(c.end, c.at + n), line = q.row * q.all; let ctl = c.at + 2, d = c.at + n, pos = 0;
  const put = () => { if (pos >= 0 && pos + 1 < q.row * q.h) { const o = Math.floor(pos / q.row) * line + base + pos % q.row; out[o] ^= b[d]; out[o + 1] ^= b[d + 1]; } pos += q.row; };
  while (ctl < end && d + 2 <= c.end) { const v = b[ctl++] << 24 >> 24; if (v === 0) { pos += be16(b, d) << 16 >> 16; d += 2; } else { let k = v > 0 ? v : ~v; if (v === 1 || v === -1) { k = be16(b, d); d += 2; } if (v > 0) { for (; k > 0 && d + 2 <= c.end; k--) put(); d += 2; } else for (; k > 0 && d + 2 <= c.end; k--, d += 2) put(); } }
}
export function stAnim(b: Bytes): Pic {
  let q: Head | null = null, cur: Uint8Array = new Uint8Array(0); const out: { rgba: Uint8Array; ms: number }[] = []; const same = (x: Uint8Array, y: Uint8Array) => x.every((v, i) => v === y[i]);
  for (const f of chunks(b)) { if (f.id !== 'FORM' || out.length > 700) continue; const cs = chunks(b, f.at + 4, f.end); if (!q) { q = head(b, cs); const c = one(cs, 'BODY'); if (!c) throw new Error('no picture inside'); cur = body(b, c, q, 'ILBM'); } else { cur = cur.slice(); let p = 0; for (const c of cs) if (c.id === 'ADAT' && p < q.planes) adat(b, c, cur, p++ * q.row, q); } out.push({ rgba: draw(cur, q).rgba, ms: 100 }); }
  if (!q) throw new Error('no picture inside'); if (out.length > 2 && same(out[0].rgba, out[out.length - 1].rgba)) out.pop(); return { w: q.w, h: q.h, rgba: out[0].rgba, frames: out, facts: { Colours: 1 << q.planes } };
}
function delta(b: Bytes, c: Chunk, buf: Uint8Array, q: Head, op: number, bits: number) {
  const line = q.row * q.all, D = c.at, end = c.end; let p = 0; const u8 = () => { if (p >= end) throw new RangeError('damaged frame'); return b[p++]; }, u16 = () => u8() << 8 | u8(), put = (o: number, v: number, xor = false) => { if (o >= 0 && o < buf.length) buf[o] = xor ? buf[o] ^ v : v; };
  if (op === 74) { p = D; const wide = q.w + 7 >> 3; while (p + 2 <= end) { const code = u16(); if (!code) break; if (code > 2) throw new Error('damaged frame'); const xor = u16() !== 0, rows = u16(), n = code === 2 ? u16() : 1, blocks = u16(); for (let i = 0; i < blocks; i++) { const off = u16(), s = p, base = Math.floor(off / wide) * line + off % wide; for (let r = 0; r < rows; r++) for (let l = 0; l < q.planes; l++) for (let k = 0; k < n; k++) put(base + r * line + l * q.row + k, u8(), xor); if (p - s & 1) p++; } } return; }
  if (op === 108) { need(b, D, 64); for (let l = 0; l < q.planes; l++) { let ps = D + be32(b, D + l * 4) * 2, pd = D + be32(b, D + 32 + l * 4) * 2; if (ps === D) continue; for (let g = 0; g < 1e6 && pd + 2 <= end; g++) { p = pd; const off = u16(); if (off === 0xffff) break; const cnt = u16() << 16 >> 16; pd = p; p = ps; const word = off, dest = Math.floor(word * 2 / q.row) * line + word * 2 % q.row + l * q.row, step = bits & 16 || op === 108 ? line : 2; if (cnt < 0) { const x = u8(), y = u8(); for (let i = 0; i < -cnt; i++) { put(dest + i * step, x); put(dest + i * step + 1, y); } } else for (let i = 0; i < cnt; i++) { put(dest + i * step, u8()); put(dest + i * step + 1, u8()); } ps = p; } } return; }
  need(b, D, 32); const xor = !!(bits & 2);
  for (let l = 0; l < Math.min(8, q.planes); l++) {
    const at = be32(b, D + l * 4); if (!at) continue; const base = l * q.row; p = D + at;
    if (op === 2 || op === 3) { const u = op === 2 ? 4 : 2; let pos = 0; const w1 = () => { const o = Math.floor(pos * u / q.row) * line + base + pos * u % q.row; for (let i = 0; i < u; i++) put(o + i, u8()); }; for (;;) { const o = u16(); if (o === 0xffff) break; if (o < 0x8000) { pos += o; w1(); } else { pos += 65536 - o - 2; let n = u16(); if (n > 1e5) throw new Error('damaged frame'); while (n-- > 0) { pos++; w1(); } } } }
    else if (op === 4) { need(b, D, 64); const long = bits & 1, u = long ? 4 : 2, vert = bits & 16, rlc = bits & 8, wide = bits & 32; let o = D + be32(b, D + 32 + l * 4) * 2, s = D + at * 2; for (let g = 0; g < 1e6; g++) { p = o; const off = wide ? u16() * 65536 + u16() : u16(); if (off === (wide ? 0xffffffff : 0xffff)) break; let n = (wide ? u16() * 65536 + u16() | 0 : u16() << 16 >> 16); o = p; const run = rlc && n < 0; n = Math.abs(n); if (n > 1e5) throw new Error('damaged frame'); const y = Math.floor(off * u / q.row) * line + base + off * u % q.row; for (let i = 0; i < n; i++) { need(b, s, u); const to = vert ? y + i * line : Math.floor((off + i) * u / q.row) * line + base + (off + i) * u % q.row; for (let k = 0; k < u; k++) put(to + k, b[s + k], xor); if (!run) s += u; } if (run) s += u; } }
    else if (op === 5 || op === 6) { for (let x = 0; x < q.row; x++) { let ops = u8(), o = base + x; while (ops-- > 0) { const v = u8(); if (v === 0) { let n = u8(); const w = u8(); for (; n > 0; n--, o += line) put(o, w, xor); } else if (v < 128) o += v * line; else for (let n = v & 127; n > 0; n--, o += line) put(o, u8(), xor); } } }
    else if (op === 7) { const u = bits & 1 ? 4 : 2; let d = D + be32(b, D + 32 + l * 4); const w1 = (o: number) => { for (let i = 0; i < u; i++) { if (d + i >= end) throw new RangeError('damaged frame'); if (o % q.row + i < q.row) put(o + i, b[d + i], xor); } }; for (let x = 0; x < q.row; x += u) { let ops = u8(), o = base + x; while (ops-- > 0) { const v = u8(); if (v === 0) { for (let n = u8(); n > 0; n--, o += line) w1(o); d += u; } else if (v < 128) o += v * line; else for (let n = v & 127; n > 0; n--, o += line) { w1(o); d += u; } } } }
    else if (op === 8) { const u = bits & 1 ? 4 : 2, hi = u === 4 ? 0x80000000 : 0x8000, num = () => u === 4 ? u16() * 65536 + u16() : u16(), w1 = (o: number, s: number) => { for (let i = 0; i < u; i++) if (o % q.row + i < q.row) put(o + i, b[s + i], xor); }; for (let x = 0; x < q.row; x += u) { let ops = num(), o = base + x; if (ops > 1e5) throw new Error('damaged frame'); while (ops-- > 0) { const v = num(); if (v === 0) { let n = Math.min(num(), q.h); need(b, p, u); for (; n > 0; n--, o += line) w1(o, p); p += u; } else if (v < hi) o += Math.min(v, 1e6) * line; else for (let n = Math.min(v - hi, q.h); n > 0; n--, o += line) { need(b, p, u); w1(o, p); p += u; } } } }
    else throw new Error(`animation method ${op} is not known`);
  }
}

// ---- Workbench icons ----
const OLD: Pal = new Uint8Array([0, 0x55, 0xaa, 255, 255, 255, 0, 0, 0x22, 255, 0x88, 0]), NEW: Pal = new Uint8Array([0x95, 0x95, 0x95, 0, 0, 0, 255, 255, 255, 0x3b, 0x67, 0xa2]);
const MAGIC: Pal = new Uint8Array([0x95, 0x95, 0x95, 0, 0, 0, 255, 255, 255, 0x3b, 0x67, 0xa2, 0x7b, 0x7b, 0x7b, 0xaf, 0xaf, 0xaf, 0xaa, 0x90, 0x7c, 0xff, 0xa9, 0x97]);
const KIND = ['', 'Disk', 'Drawer', 'Program', 'Project', 'Trash', 'Device', 'Kickstart', 'Application'];
export async function icon(id: string, b: Bytes): Promise<Pic> {
  need(b, 0, 78); const rev = b[47], type = b[48], has = (o: number) => be32(b, o) !== 0; let p = 78; if (has(66)) p += 56; const old: Pic[] = [], glow: Pic[] = [], neu: Pic[] = [];
  for (const o of [22, 26]) if (has(o)) { const w = be16(b, p + 4), h = be16(b, p + 6), n = be16(b, p + 8), row = (w + 15 >> 4) * 2; if (n > 8 || w > 2000 || h > 2000) throw new Error('damaged icon'); if (w && h && n) { const idx = planar(b, p + 20, w, h, n, row, row * h) as Uint8Array, pal = n === 1 ? new Uint8Array([0x95, 0x95, 0x95, 0, 0, 0]) : n === 2 ? rev ? NEW : OLD : MAGIC; if (n > 3) for (let i = 0; i < idx.length; i++) idx[i] = idx[i] >= (1 << n) - 4 ? 4 + (idx[i] & 3) : idx[i] < 4 ? idx[i] : idx[i] & 7; old.push({ w, h, rgba: paint(idx, pal), sy: rev ? 1 : 2 }); } p += 20 + row * h * n; }
  const str = () => { const n = be32(b, p); need(b, p + 4, n); const at = p + 4; p = at + n; return [at, p] as const; }, parts: number[][] = [[], []]; let tool = '';
  try { if (has(50)) { const [s, e] = str(); tool = ascii(b, s, e - s).replace(/\0.*/s, ''); } if (has(54)) { const n = Math.min(5000, be32(b, p) / 4 - 1); p += 4; for (let i = 0; i < n; i++) { const [s, e] = str(); if (b[s] === 73 && b[s + 1] === 77 && b[s + 3] === 61 && (b[s + 2] === 49 || b[s + 2] === 50)) parts[b[s + 2] - 49].push(...b.subarray(s + 4, e)); } } if (has(70)) str(); if (has(66) && rev) p += 6; } catch { /* the first pictures are still good */ }
  for (const d of parts) if (d.length > 5) { const w = d[1] - 33, h = d[2] - 33, n = (d[3] - 33 << 6) + d[4] - 33; if (w > 0 && h > 0 && n > 0 && n <= 256) neu.push(newIcon(d, w, h, n)); }
  let f = p; while (f + 12 < b.length && !(ascii(b, f, 4) === 'FORM' && ascii(b, f + 8, 4) === 'ICON') && f < p + 16) f++; if (ascii(b, f, 4) !== 'FORM') f = ascii(b).indexOf('FORM', 78);
  if (f > 0 && ascii(b, f + 8, 4) === 'ICON') { let w = 0, h = 0, last: Pal | null = null; for (const c of chunks(b, f + 12)) { if (c.id === 'FACE') { w = b[c.at] + 1; h = b[c.at + 1] + 1; } if (c.id === 'IMAG' && w) { const r = glowIcon(b, c, w, h, last); if (r) { glow.push(r.pic); last = r.pal; } } if (c.id === 'ARGB' && w) { const raw = await inflate(b.subarray(c.at + 10, c.end), 'deflate', w * h * 4 + 64); if (raw.length >= w * h * 4) { const o = new Uint8Array(w * h * 4); for (let i = 0; i < o.length; i += 4) { o[i] = raw[i + 1]; o[i + 1] = raw[i + 2]; o[i + 2] = raw[i + 3]; o[i + 3] = raw[i]; } glow.unshift({ w, h, rgba: o }); } } } }
  const best = id === 'newicon' && neu.length ? neu : glow.length ? glow : neu.length ? neu : old.filter(o => o.w > 1); if (!best.length) throw new Error('no picture inside'); return { ...best[0], facts: { For: KIND[type], 'Opens with': tool }, also: best[1] ? [{ name: 'Selected', pic: best[1] }] : [] };
}
function newIcon(d: number[], w: number, h: number, n: number): Pic {
  const depth = Math.max(1, Math.ceil(Math.log2(n))), pal = new Uint8Array(768), idx = new Uint8Array(w * h); let acc = 0, have = 0, colors = true, o = 0;
  const bit = (v: number) => { acc = acc << 1 | v; if (++have === (colors ? 8 : depth)) { if (colors) { if (o < n * 3) pal[o] = acc; o++; } else if (o < idx.length) idx[o++] = acc; acc = have = 0; } };
  for (let i = 5; i < d.length; i++) { const c = d[i]; if (!c) { acc = have = 0; if (colors && o >= n * 3) { colors = false; o = 0; } } else if (c >= 0xd1) for (let k = 7 * (c - 0xd0); k > 0; k--) bit(0); else { const v = c >= 0xa1 ? 0x50 + c - 0xa1 : c - 0x20; if (v >= 0) for (let k = 6; k >= 0; k--) bit(v >> k & 1); } }
  return { w, h, rgba: paint(idx, pal, d[0] === 66 ? 0 : -1) };
}
function glowIcon(b: Bytes, c: Chunk, w: number, h: number, last: Pal | null): { pic: Pic; pal: Pal } | null {
  need(b, c.at, 10); const clear = b[c.at], n = b[c.at + 1] + 1, f = b[c.at + 2], ip = b[c.at + 3], pp = b[c.at + 4], depth = b[c.at + 5], isz = be16(b, c.at + 6) + 1, psz = be16(b, c.at + 8) + 1, at = c.at + 10; if (depth < 1 || depth > 8) return null;
  const un = (s: number, e: number, bits: number, size: number) => { const out = new Uint8Array(size); let p = s * 8, o = 0; const stop = Math.min(e, b.length) * 8, get = (k: number) => { let v = 0; while (k--) { v = v << 1 | (p < stop ? b[p >> 3] >> (7 - (p & 7)) & 1 : 0); p++; } return v; }; while (o < size && p + 8 <= stop) { const v = get(8); if (v < 128) for (let k = v; k >= 0 && o < size; k--) out[o++] = get(bits); else if (v > 128) { const x = get(bits); for (let k = 257 - v; k > 0 && o < size; k--) out[o++] = x; } } return out; };
  let pal = last; if (f & 2) { pal = new Uint8Array(768); pal.set(pp ? un(at + isz, at + isz + psz, 8, n * 3) : b.subarray(at + isz, at + isz + Math.min(psz, 768))); } if (!pal) return null; const idx = ip ? un(at, at + isz, depth, w * h) : (() => { need(b, at, w * h); return b.slice(at, at + w * h); })(); return { pic: { w, h, rgba: paint(idx, pal, f & 1 ? clear : -1) }, pal };
}

// ---- AMOS ----
export function amos(b: Bytes): Pic {
  let at = 0, pal: Pal | null = null, mode = 0; if (ascii(b, 0, 4) === 'AmBk') at = 20; if (be32(b, at) === 0x12031990) { mode = be16(b, at + 20); pal = amigaPal(b, at + 26, 32); at += 90; }
  if (be32(b, at) !== 0x06071963) throw new Error('no picture inside'); const row = be16(b, at + 8), blocks = be16(b, at + 10), tall = be16(b, at + 12), planes = be16(b, at + 14), w = row * 8, h = blocks * tall; if (planes < 1 || planes > 6) throw new Error('strange picture'); room(w, h);
  const raw = bank24(b, at, row * h * planes), buf = new Uint8Array(raw.length); let i = 0; for (let p = 0; p < planes; p++) for (let k = 0; k < blocks; k++) for (let x = 0; x < row; x++) for (let y = 0; y < tall; y++) buf[((k * tall + y) * planes + p) * row + x] = raw[i++];
  const idx = planar(buf, 0, w, h, planes, row * planes, row) as Uint8Array, full = new Uint8Array(768); if (pal) { full.set(pal); for (let j = 0; j < 96; j++) full[96 + j] = pal[j] >> 1; } else for (let j = 0, n = 1 << planes; j < n; j++) full.fill(Math.round(j * 255 / (n - 1)), j * 3, j * 3 + 3);
  const isHam = planes === 6 && !!(mode & 0x800); return { w, h, sy: mode & 0x8000 && !(mode & 4) && h <= 300 ? 2 : 1, sx: !(mode & 0x8000) && mode & 4 && h > 300 ? 2 : 1, rgba: isHam ? ham(idx, w, h, 6, full) : paint(idx, full), facts: { Colours: isHam ? 'HAM, 4,096' : 1 << planes, Palette: pal ? undefined : 'not kept in the file, shown in grey' } };
}
const bank24 = (b: Bytes, at: number, size: number) => bank(b, at + 24, at + be32(b, at + 16), at + be32(b, at + 20), size);
export function amosSprites(b: Bytes): Pic[] {
  const n = be16(b, 4), found: { w: number; h: number; planes: number; at: number }[] = []; let p = 6; for (let i = 0; i < n && p + 10 <= b.length; i++) { const w = be16(b, p) * 16, h = be16(b, p + 2), planes = be16(b, p + 4), size = w / 8 * h * planes; if (planes > 6 || p + 10 + size > b.length) break; if (w && h && planes) found.push({ w, h, planes, at: p + 10 }); p += 10 + size; } if (!found.length) throw new Error('nothing drawn inside');
  let pal: Pal; try { const c = amigaPal(b, p, 32); pal = new Uint8Array(192); pal.set(c); for (let i = 0; i < 96; i++) pal[96 + i] = c[i] >> 1; } catch { throw new RangeError('the file is cut short'); }
  const clear = ascii(b, 0, 4) === 'AmSp' ? 0 : -1; return found.map(f => ({ w: f.w, h: f.h, rgba: paint(planar(b, f.at, f.w, f.h, f.planes, f.w / 8, f.w / 8 * f.h) as Uint8Array, pal, clear) }));
}
