// What every reader here needs: pictures in, films out, letters for text without a font, and LZMA.
import { concat } from '../../core/bytes.ts';
import type { Bytes, View } from '../../core/types.ts';
import { png as unpng } from '../art-layers/png.ts';
import { font, type Face, type Glyphs } from '../cad-solid/geom.ts';
import { jpeg as unjpeg } from '../image-legacy/jpg.ts';
import { png as topng } from '../image-legacy/png.ts';
import type { Canvas, Path, Pic } from './paint.ts';

export async function picture(b: Bytes): Promise<Pic> {
  if (b[0] === 0x89) return unpng(b); if (b[0] === 0xff) { const j = await unjpeg(b); return { w: j.w, h: j.h, rgba: j.rgba }; }
  if (b[0] === 0x47) return gif(b); throw new Error('unknown picture');
}
export const topPng = (p: Pic) => topng({ w: p.w, h: p.h, rgba: p.rgba as Uint8Array });
/** The first picture of a GIF. */
export function gif(b: Bytes): Pic {
  const u = (p: number) => b[p] | b[p + 1] << 8, w = u(6), h = u(8), rgba = new Uint8Array(w * h * 4); let p = 13, pal = b.subarray(0, 0), clear = -1; if (!w || !h || w * h > 4e7) throw new Error('bad size'); if (b[10] & 128) { pal = b.subarray(p, p + (3 << (b[10] & 7) + 1)); p += pal.length; }
  while (p < b.length) {
    const t = b[p++]; if (t === 0x21) { if (b[p] === 0xf9 && b[p + 2] & 1) clear = b[p + 5]; p++; while (b[p]) p += b[p] + 1; p++; continue; } if (t !== 0x2c) break;
    const X = u(p), Y = u(p + 2), W = u(p + 4), H = u(p + 6), f = b[p + 8]; p += 9; if (f & 128) { pal = b.subarray(p, p + (3 << (f & 7) + 1)); p += pal.length; } const min = b[p++], parts: Bytes[] = []; while (b[p]) { parts.push(b.subarray(p + 1, p + 1 + b[p])); p += b[p] + 1; } const d = concat(parts), out = new Uint8Array(W * H); let o = 0, bits = 0, n = 0, q = 0, size = min + 1, last = -1; const C = 1 << min, pre = new Int16Array(4096), suf = new Uint8Array(4096), st = new Uint8Array(4097); let next = C + 2; for (let i = 0; i < C; i++) suf[i] = i; let first = 0;
    while (o < out.length && q < d.length) { while (n < size && q < d.length) { bits |= d[q++] << n; n += 8; } let c = bits & (1 << size) - 1; bits >>= size; n -= size; if (c === C) { size = min + 1; next = C + 2; last = -1; continue; } if (c === C + 1) break; if (last < 0) { out[o++] = first = suf[c]; last = c; continue; } const now = c; let s = 0; if (c >= next) { st[s++] = first; c = last; } while (c >= C && s < 4096) { st[s++] = suf[c]; c = pre[c]; } st[s++] = first = suf[c]; while (s && o < out.length) out[o++] = st[--s]; if (next < 4096) { pre[next] = last; suf[next++] = first; if (next === 1 << size && size < 12) size++; } last = now; }
    const rows = f & 64 ? [[0, 8], [4, 8], [2, 4], [1, 2]].flatMap(([a, s]) => { const r = []; for (let y = a; y < H; y += s) r.push(y); return r; }) : null; for (let i = 0; i < H; i++) { const y = (rows ? rows[i] : i) + Y; for (let x = 0; x < W; x++) { const v = out[i * W + x], k = (y * w + x + X) * 4; if (v === clear || x + X >= w || y >= h) continue; rgba[k] = pal[v * 3]; rgba[k + 1] = pal[v * 3 + 1]; rgba[k + 2] = pal[v * 3 + 2]; rgba[k + 3] = 255; } } break;
  } return { w, h, rgba };
}

export type { Face, Glyphs };
export const face = (bold?: boolean, italic?: boolean): Promise<Glyphs> => font(`${bold ? 'Bold' : ''}${italic ? 'Italic' : ''}` as Face);
/** One letter as a path, y down, at the given size, and how far it moves the pen. */
export function letter(g: Glyphs, ch: string, size: number): { d: Path; adv: number } { const d: Path = []; for (const c of g.getPath(ch, 0, 0, size).commands) { if (c.type === 'M') d.push(0, c.x, c.y); else if (c.type === 'L') d.push(1, c.x, c.y); else if (c.type === 'Q') d.push(2, c.x1, c.y1, c.x, c.y); else if (c.type === 'C') d.push(3, c.x1, c.y1, c.x2, c.y2, c.x, c.y); } return { d, adv: g.charToGlyph(ch).advanceWidth / g.unitsPerEm * size }; }

/* Films */
const RAW = 120e6, PATIENCE = 6000, HEAVY = 60e6;
export type Film = Extract<View, { kind: 'image' }>;
/** How large to draw: sharp when short, natural when long. */
export function fitting(w: number, h: number, count: number): number {
  if (!(w > 0 && h > 0) || !Number.isFinite(w * h)) throw new Error('no size'); const long = Math.max(w, h), want = count <= 1 ? 1800 : count <= 48 ? 1200 : count <= 400 ? 900 : 640; let k = want / long; if (long > want) k = Math.max(k, Math.min(1, 1000 / long)); k = Math.min(k, count > 400 ? 1.25 : 6); return Math.max(k, 1 / long);
}
const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; }), crc = (b: Uint8Array) => { let c = -1; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; };
const pack = async (b: Uint8Array) => { const s = new CompressionStream('deflate'), w = s.writable.getWriter(); void w.write(b as BufferSource).catch(() => {}); void w.close().catch(() => {}); return new Uint8Array(await new Response(s.readable).arrayBuffer()); };
const same = (a: Uint8Array, b: Uint8Array) => { if (a.length !== b.length) return false; const x = new Uint32Array(a.buffer, a.byteOffset, a.length >> 2), y = new Uint32Array(b.buffer, b.byteOffset, b.length >> 2); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false; return true; };
/** Frames one after another. Long films become a compressed picture that moves; only what cannot be finished in time is left out, and said. */
export async function shoot(w: number, h: number, count: number, ms: number, draw: (i: number) => Promise<Canvas> | Canvas, o: { pixelated?: boolean; aspect?: number } = {}): Promise<{ view: Film; shown: number }> {
  const frames: { rgba: Uint8Array; ms: number }[] = [], raw = w * h * 4 * count <= RAW, t0 = performance.now(), jobs: Promise<Uint8Array>[] = []; let step = 1, shown = 0, size = 0, last: Uint8Array | null = null, clear = false, asked = 0; const times: number[] = [];
  for (let i = 0; i < count; i += step) {
    const px = (await draw(i)).plain(), t = ms * Math.min(step, count - i); shown = Math.min(count, i + step);
    if (last && same(last, px)) times[times.length - 1] += t; else { times.push(t); last = px; if (raw) frames.push({ rgba: px, ms: t }); else { if (times.length === 1) clear = px.some((v, k) => (k & 3) === 3 && v < 255); const n = clear ? 4 : 3, rows = new Uint8Array((w * n + 1) * h); for (let y = 0, a = 0, b = 0; y < h; y++) { a++; for (let x = 0; x < w; x++, b += 4) { rows[a++] = px[b]; rows[a++] = px[b + 1]; rows[a++] = px[b + 2]; if (n === 4) rows[a++] = px[b + 3]; } } jobs.push(pack(rows).then(z => { size += z.length; return z; })); if (jobs.length % 4 === 0) await jobs[jobs.length - 4]; } }
    const gone = performance.now() - t0; if (i > 10 && i - asked > 10) { asked = i; const each = gone / (i / step + 1); step = Math.max(step, Math.min(ms < 50 ? 3 : 2, Math.ceil(each * (count / step) / PATIENCE))); } if (gone > PATIENCE * 1.3 || size > HEAVY) break;
  }
  if (raw) { times.forEach((t, i) => { frames[i].ms = t; }); return { view: frames.length === 1 ? { kind: 'image', w, h, rgba: frames[0].rgba, ...o } : { kind: 'image', w, h, frames, ...o }, shown }; }
  const zs = await Promise.all(jobs), out: Uint8Array[] = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])]; let seq = 0;
  const put = (id: string, d: Uint8Array) => { const c = new Uint8Array(d.length + 12), v = new DataView(c.buffer); v.setUint32(0, d.length); for (let i = 0; i < 4; i++) c[4 + i] = id.charCodeAt(i); c.set(d, 8); v.setUint32(d.length + 8, crc(c.subarray(4, d.length + 8))); out.push(c); }, b32 = (n: number, f: (v: DataView) => void) => { const c = new Uint8Array(n); f(new DataView(c.buffer)); return c; };
  put('IHDR', b32(13, v => { v.setUint32(0, w); v.setUint32(4, h); v.setUint8(8, 8); v.setUint8(9, clear ? 6 : 2); })); put('acTL', b32(8, v => v.setUint32(0, zs.length)));
  zs.forEach((z, i) => { put('fcTL', b32(26, v => { v.setUint32(0, seq++); v.setUint32(4, w); v.setUint32(8, h); let t = Math.round(times[i]), d = 1000; if (t > 65535) { t = Math.min(65535, Math.round(t / 100)); d = 10; } v.setUint16(20, t); v.setUint16(22, d); })); if (!i) put('IDAT', z); else { const d = new Uint8Array(z.length + 4); new DataView(d.buffer).setUint32(0, seq++); d.set(z, 4); put('fdAT', d); } }); put('IEND', new Uint8Array());
  return { view: { kind: 'image', w, h, blob: { type: 'image/png', data: concat(out) }, ...o }, shown };
}
export const clock = (s: number) => s < 60 ? `${+s.toFixed(s < 10 ? 1 : 0)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;

/** Bare LZMA, as Flash uses it: five bytes of settings, then the stream. */
export function lzma(props: Bytes, b: Bytes, size: number): Uint8Array {
  let d = props[0]; if (d >= 225) throw new Error('damaged'); const lc = d % 9, lp = (d = d / 9 | 0) % 5, pb = d / 5 | 0, out = new Uint8Array(size), P = new Uint16Array(1846 + (768 << lc + lp)).fill(1024);
  let pos = 5, range = 0xffffffff, code = (b[1] << 24 | b[2] << 16 | b[3] << 8 | b[4]) >>> 0, n = 0, st = 0, r0 = 0, r1 = 0, r2 = 0, r3 = 0;
  const norm = () => { if (range < 0x1000000) { if (pos > b.length + 8) throw new Error('cut short'); range = range << 8 >>> 0; code = (code << 8 | (b[pos++] ?? 0)) >>> 0; } }, bit = (i: number) => { const p = P[i], x = (range >>> 11) * p; let r = 0; if (code < x) { range = x; P[i] = p + (2048 - p >> 5); } else { range = range - x >>> 0; code = code - x >>> 0; P[i] = p - (p >> 5); r = 1; } norm(); return r; };
  const tree = (at: number, k: number) => { let m = 1; for (let i = 0; i < k; i++) m = m << 1 | bit(at + m); return m - (1 << k); }, back = (at: number, k: number) => { let m = 1, s = 0; for (let i = 0; i < k; i++) { const x = bit(at + m); m = m << 1 | x; s |= x << i; } return s; };
  const len = (at: number, ps: number) => !bit(at) ? tree(at + 2 + ps * 8, 3) : !bit(at + 1) ? 8 + tree(at + 130 + ps * 8, 3) : 16 + tree(at + 258, 8), ML = 818, RL = ML + 514, LIT = 1846;
  while (n < size) {
    const ps = n & (1 << pb) - 1; if (!bit(st * 16 + ps)) { const at = LIT + 768 * (((n & (1 << lp) - 1) << lc) + ((n ? out[n - 1] : 0) >> 8 - lc)); let m = 1; if (st > 6) { let mb = out[n - r0 - 1]; while (m < 256) { const x = mb >> 7 & 1, y = bit(at + (1 + x << 8) + m); mb <<= 1; m = m << 1 | y; if (x !== y) break; } } while (m < 256) m = m << 1 | bit(at + m); out[n++] = m; st = st < 4 ? 0 : st < 10 ? st - 3 : st - 6; continue; }
    let l: number; if (bit(192 + st)) { if (!bit(204 + st)) { if (!bit(240 + st * 16 + ps)) { if (!n) throw new Error('damaged'); st = st < 7 ? 9 : 11; out[n] = out[n - r0 - 1]; n++; continue; } } else { let x: number; if (!bit(216 + st)) x = r1; else { if (!bit(228 + st)) x = r2; else { x = r3; r3 = r2; } r2 = r1; } r1 = r0; r0 = x; } l = len(RL, ps); st = st < 7 ? 8 : 11; }
    else { r3 = r2; r2 = r1; r1 = r0; l = len(ML, ps); st = st < 7 ? 7 : 10; const s = tree(432 + Math.min(l, 3) * 64, 6); if (s < 4) r0 = s; else { const k = (s >> 1) - 1; r0 = (2 | s & 1) << k; if (s < 14) r0 += back(688 + r0 - s - 1 + 0, k); else { let x = 0; for (let i = 0; i < k - 4; i++) { range >>>= 1; if (code >= range) { code -= range; x = x << 1 | 1; } else x <<= 1; norm(); } r0 = (r0 + x * 16 + back(802, 4)) >>> 0; if (r0 === 0xffffffff) break; } } }
    if (r0 >= n) throw new Error('damaged'); for (let i = l + 2; i > 0 && n < size; i--, n++) out[n] = out[n - r0 - 1];
  } return n < size ? out.subarray(0, n) : out;
}
