// PaperPort scans. Until 1996 every line of a page is packed by itself, as a fax. From version 5 a page is a grid of tiles, each a JPEG or three deflated planes.
import { inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { Fax, paint, type Line } from './mmr.ts';

interface Sheet { w: number; h: number; dpi: number; b: Bytes }
function dots(s: Sheet): { d: Uint8Array; rows: number } {
  const { w, h, b } = s; if (w * h > 1e8) throw new Error('This page is too big'); const d = new Uint8Array(w * h), row = w + 7 >> 3; let p = 0, y = 0, ref: Line = [], lost = 0;
  while (y < h && p < b.length) {
    const m = b[p++];
    if (m >= 0xc0) { y += (m & 63) + 1; ref = []; }
    else if (m >= 0x80) { const f = new Fax(b, w, p), l = f.line(ref, true); if (l) { paint(d, y * w, w, l); ref = l; } else if (++lost > 40) break; p = f.p + 7 >> 3; y++; }
    else if (m === 1) { if (p + row > b.length) break; for (let x = 0; x < w; x++) d[y * w + x] = b[p + (x >> 3)] >> 7 - (x & 7) & 1; ref = []; y++; p += row; }
    else if (m === 3) p += row; else if (++lost > 40) break;
  }
  return { d, rows: Math.min(y, h) };
}

interface Tile { kind: number; full: number; b: Bytes }
interface Grid { w: number; h: number; dpi: number; bits: number; tw: number; th: number; cols: number; rows: number; tiles: Tile[] }
function grid(c: Bytes): Grid | null {
  const r = new Reader(c), w = r.seek(0x2a).u16(), h = r.u16(), dpi = r.u16(); r.skip(4); const bits = r.u16(), at = r.seek(0x5c).u32(); if (!w || !h || at + 0x30 > c.length) return null;
  r.seek(at + 0x20); if (r.u16() !== 14 || r.u16() !== 0x9845) return null; const tw = r.u16(), th = r.u16(), cols = r.u16(), rows = r.u16(), n = r.u16(); if (!tw || !th || !n || n > 60000 || cols * tw < w || rows * th < h) return null;
  // A JPEG holds its three colours, but the count still speaks of three.
  const jpeg = c[r.pos] === 4, list = Array.from({ length: jpeg ? Math.min(n, cols * rows) : n }, () => ({ kind: r.u16(), size: r.u32(), full: r.u32() })), tiles: Tile[] = []; let p = r.pos + 4; for (const t of list) { tiles.push({ kind: t.kind, full: t.full, b: c.subarray(p, p + t.size) }); p += t.size; }
  return { w, h, dpi: dpi > 20 ? dpi : 100, bits, tw, th, cols, rows, tiles };
}
async function patch(g: Grid): Promise<Uint8ClampedArray> {
  const { w, h, tw, th, cols, rows } = g, cells = cols * rows, planes = g.tiles.length / cells, out = new Uint8ClampedArray(w * h * 4).fill(255); if (w * h > 6e7 || (planes !== 1 && planes !== 3)) throw new Error('This page is damaged');
  const jpeg = g.tiles.some(t => t.kind === 4) ? (await import('jpeg-js')).default : null; let good = 0;
  for (const [i, t] of g.tiles.entries()) {
    if (i >= cells * planes || !t.b.length) continue; const cell = i % cells, plane = i / cells | 0, x0 = cell % cols * tw, y0 = (cell / cols | 0) * th, W = Math.min(tw, w - x0), H = Math.min(th, h - y0); if (W <= 0 || H <= 0) continue;
    if (t.kind === 4 && jpeg) { let d; try { d = jpeg.decode(t.b, { useTArray: true, maxMemoryUsageInMB: 256 }); } catch { continue; } for (let y = 0; y < Math.min(H, d.height); y++) out.set(d.data.subarray(y * d.width * 4, (y * d.width + Math.min(W, d.width)) * 4), ((y0 + y) * w + x0) * 4); good++; }
    else if (t.kind === 5 && g.bits === planes * 8) { const d = t.b.length === t.full && !(t.b[0] === 0x78 && (t.b[0] << 8 | t.b[1]) % 31 === 0) ? t.b : await inflate(t.b, 'deflate', t.full + 64); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = d[y * W + x] ?? 255, o = ((y0 + y) * w + x0 + x) * 4; if (planes === 1) out[o] = out[o + 1] = out[o + 2] = v; else out[o + plane] = v; } good++; }
  }
  if (!good) throw new Error('This page is packed in a way that cannot be read yet'); return out;
}
function late(b: Bytes): Opened {
  const r = new Reader(b), all: Grid[] = []; let at = r.seek(0x88).u32(); if (at < 0x90 || at + 40 > b.length || b[at] !== 0x56) at = 0xc8;
  for (let n = 0; n < 1e5 && at + 32 <= b.length && b[at] === 0x56 && b[at + 1] === 0x5a; n++) { const len = r.seek(at + 2).u32(), kind = r.seek(at + 26).u16(); if (len < 32) break; if (kind === 0x1000 && len > 0x500 && b[at + 32] === 0x88) { const g = grid(b.subarray(at, Math.min(b.length, at + len))); if (g) all.push(g); } at += len; }
  if (!all.length) throw new Error('There are no pages in this scan');
  const f = all[0]; return { view: { kind: 'pages', count: all.length, size: [f.w * 96 / f.dpi, f.h * 96 / f.dpi] }, async page(i) { const g = all[i]; return { w: g.w * 96 / g.dpi, h: g.h * 96 / g.dpi, image: { w: g.w, h: g.h, rgba: await patch(g) } }; }, facts: { Pages: all.length > 1 ? all.length : undefined, Scan: `${f.w} × ${f.h}, ${f.dpi} dpi` } };
}

export function max(b: Bytes): Opened {
  if (b.length < 0x90) throw new Error('There are no pages in this scan'); if (b[3] > 67) return late(b); const r = new Reader(b), all: Sheet[] = [], at0 = r.seek(0x58).u32(); let at = at0 >= 0x60 && at0 < b.length ? at0 : 0x90;
  for (let n = 0; n < 1e5 && at + 10 <= b.length && b[at] === 0x44 && b[at + 1] === 0x4c; n++) {
    const len = r.seek(at + 2).u32(), kind = r.u16(); if (len < 10) break;
    if (kind === 0x4000 && at + 0x42 < b.length) { const w = r.seek(at + 0x26).u16(), h = r.u16(), dpi = r.u16(); r.skip(2); const bits = r.u16(), small = r.seek(at + 0x3c).u16(); if (bits === 1 && w && h) all.push({ w, h, dpi: dpi > 20 ? dpi : 200, b: b.subarray(at + 0x42, Math.max(at + 0x42, Math.min(b.length, at + len) - small)) }); }
    at += len;
  }
  if (!all.length) throw new Error('There are no pages in this scan');
  const page = (i: number): Page => { const s = all[i], { d, rows } = dots(s); if (!rows) throw new Error('This page is damaged'); const o = new Uint32Array(s.w * s.h); for (let p = 0; p < o.length; p++) o[p] = d[p] ? 0xff000000 : 0xffffffff; const k = 96 / s.dpi; return { w: s.w * k, h: s.h * k, image: { w: s.w, h: s.h, rgba: new Uint8ClampedArray(o.buffer) } }; };
  const f = all[0]; return { view: { kind: 'pages', count: all.length, size: [f.w * 96 / f.dpi, f.h * 96 / f.dpi] }, page, facts: { Pages: all.length > 1 ? all.length : undefined, Scan: `${f.w} × ${f.h}, ${f.dpi} dpi` } };
}
