import { decompress as unzstd } from 'fzstd';
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { halves } from './half.ts';
import { icc, ink, labXyz, fromXyz50, quick } from './icc.ts';
import { jpeg, type Raster } from './jpeg.ts';
import { fax, flip, logluv, lzw, next, packbits, pixarlog, thunder, zlib } from './tiff-codecs.ts';
import { develop, enc, paint, square, stretch, XYZ709 } from './tone.ts';

export interface Dir { at: number; tags: Map<number, { type: number; n: number; at: number }> }
export interface Tiff { b: Bytes; v: DataView; le: boolean; big: boolean; dirs: Dir[] }
type Data = Uint8Array | Uint16Array | Uint32Array | Int32Array | Float32Array;
interface Samples { w: number; h: number; n: number; d: Data; top: number; kind: 'int' | 'signed' | 'float'; phot: number }
const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4, 0, 0, 8, 8, 8];

export function readDirs(b: Bytes, max = 4000): Tiff {
  const le = b[0] === 0x49, v = new DataView(b.buffer, b.byteOffset, b.byteLength), ver = v.getUint16(2, le); if (b[0] !== b[1] || b[0] !== 0x49 && b[0] !== 0x4d || ver !== 42 && ver !== 43 && ver !== 0x55) throw new Error('not TIFF');
  const big = ver === 43, t: Tiff = { b, v, le, big, dirs: [] }, off = (o: number) => big ? Number(v.getBigUint64(o, le)) : v.getUint32(o, le); let at = off(big ? 8 : 4); const seen = new Set<number>();
  while (at && at + 6 <= b.length && !seen.has(at) && t.dirs.length < max) { seen.add(at); const n = big ? Number(v.getBigUint64(at, le)) : v.getUint16(at, le), step = big ? 20 : 12, s = at + (big ? 8 : 2); if (n > 4096 || s + n * step > b.length) break; const tags: Dir['tags'] = new Map(); for (let i = 0; i < n; i++) { const e = s + i * step, type = v.getUint16(e + 2, le), c = off(e + 4), z = (SIZE[type] ?? 0) * c, p = z <= (big ? 8 : 4) ? e + (big ? 12 : 8) : off(e + (big ? 12 : 8)); if (z && p + z <= b.length) tags.set(v.getUint16(e, le), { type, n: c, at: p }); } if (tags.size) t.dirs.push({ at, tags }); at = s + n * step + (big ? 8 : 4) <= b.length ? off(s + n * step) : 0; }
  if (!t.dirs.length) throw new Error('empty TIFF'); return t;
}
export function nums(t: Tiff, d: Dir, tag: number, max = 1 << 24): number[] {
  const e = d.tags.get(tag); if (!e) return []; const { v, le } = t, n = Math.min(e.n, max), o = new Array<number>(n), z = SIZE[e.type]; for (let i = 0; i < n; i++) { const p = e.at + i * z; switch (e.type) { case 1: case 2: case 7: o[i] = t.b[p]; break; case 3: o[i] = v.getUint16(p, le); break; case 4: case 13: o[i] = v.getUint32(p, le); break; case 5: o[i] = v.getUint32(p, le) / (v.getUint32(p + 4, le) || 1); break; case 6: o[i] = v.getInt8(p); break; case 8: o[i] = v.getInt16(p, le); break; case 9: o[i] = v.getInt32(p, le); break; case 10: o[i] = v.getInt32(p, le) / (v.getInt32(p + 4, le) || 1); break; case 11: o[i] = v.getFloat32(p, le); break; case 12: o[i] = v.getFloat64(p, le); break; default: o[i] = Number(v.getBigUint64(p, le)); } } return o;
}
const one = (t: Tiff, d: Dir, tag: number, miss = 0) => nums(t, d, tag, 1)[0] ?? miss;
const raw = (t: Tiff, d: Dir, tag: number) => { const e = d.tags.get(tag); return e && t.b.subarray(e.at, e.at + e.n * SIZE[e.type]); };
export const text = (t: Tiff, d: Dir, tag: number) => { const r = raw(t, d, tag); return r ? new TextDecoder().decode(r).replace(/\0[\s\S]*$/, '').trim() : ''; };

function decode(t: Tiff, d: Dir): Samples {
  const w = one(t, d, 256), h = one(t, d, 257), n = one(t, d, 277, 1), bpsAll = nums(t, d, 258, 64), how = one(t, d, 259, 1), fill = one(t, d, 266, 1), planar = one(t, d, 284, 1) === 2 && n > 1, pred = one(t, d, 317, 1), opts = one(t, d, 292); let bps = bpsAll[0] ?? 1, fmt = one(t, d, 339, 1), phot = one(t, d, 262, n >= 3 ? 2 : 1);
  if (!w || !h || !n || n > 4096 || w * h > 2 ** 28) throw new Error('impossible size'); if (phot === 32803 || phot === 34892) throw new Error('raw sensor data');
  const tiled = d.tags.has(322), cw = tiled ? one(t, d, 322) : w, ch = tiled ? one(t, d, 323) : Math.min(h, one(t, d, 278, h) || h), pick = (a: number, b: number) => { const l = tiled ? nums(t, d, a) : []; return l.length ? l : nums(t, d, b); }, off = pick(324, 273), cnt = pick(325, 279); if (!cw || !ch || cw * ch > 2 ** 28) throw new Error('bad tiles'); if (!off.length && how !== 6) throw new Error('no pixels');
  const light = how === 34676 || how === 34677, pixar = how === 32909, N = light ? phot === 32844 ? 1 : 3 : n, ns = planar ? 1 : N, mixed = bpsAll.length >= n && bpsAll.some(b => b !== bps); if (light || pixar) { bps = 32; fmt = 3; } else if (fmt === 4 || fmt > 4) fmt = 1;
  if (bps < 1 || bps > 64) throw new Error('bad depth'); const bytes = mixed ? 1 : bps <= 8 ? 1 : bps <= 16 ? 2 : 4, float = fmt === 3 && bps >= 16, total = w * h * N; if (total * bytes > 1.6e9 || total * bytes > t.b.length * 30000 + 1e6) throw new Error('far more pixels than data');
  const make = (k: number): Data => float ? new Float32Array(k) : bytes === 1 ? new Uint8Array(k) : bytes === 2 ? new Uint16Array(k) : fmt === 2 ? new Int32Array(k) : new Uint32Array(k); let D = make(total), top = float ? 1 : mixed ? 255 : 2 ** (bps === 24 ? 32 : Math.min(bps, 32)) - 1; const across = Math.ceil(w / cw), down = Math.ceil(h / ch), sub = phot === 6 && how !== 7 && how !== 6 && !planar && n === 3 ? nums(t, d, 530) : [], [sx, sy] = phot === 6 && sub.length > 1 ? sub : phot === 6 && how !== 7 && how !== 6 && !planar && n === 3 ? [2, 2] : [1, 1], tables = raw(t, d, 347), stride = (k: number) => Math.ceil(k * ns * bps / 8); let good = 0, why: unknown, rgbNow = false;
  const put = (src: Data, sw: number, sh: number, x0: number, y0: number, plane: number) => { const cx = Math.min(sw, w - x0), cy = Math.min(sh, h - y0); for (let y = 0; y < cy; y++) { const o = ((y0 + y) * w + x0) * N, i = y * sw * ns; if (!planar) (D as Uint8Array).set((src as Uint8Array).subarray(i, i + cx * ns), o); else for (let x = 0, q = o + plane; x < cx; x++, q += N) D[q] = src[i + x]; } };
  const pic = (r: Raster, x0: number, y0: number, plane: number) => { if (r.bits > 8 && D instanceof Uint8Array) { D = new Uint16Array(total); top = 2 ** r.bits - 1; } if (r.n !== ns) throw new Error('odd JPEG'); if (phot === 2 && r.sub) rgbNow = true; put(r.data, r.w, r.h, x0, y0, plane); };
  if (how === 6) { oldJpeg(t, d, w, h, n, ch, cw, tiled, off, cnt, pic); phot = n === 1 ? phot : phot === 2 ? 2 : 6; good = 1; }
  else for (let p = 0; p < (planar ? N : 1); p++) for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) {
    const k = p * across * down + j * across + i, at = off[k], x0 = i * cw, y0 = j * ch, rows = tiled ? ch : Math.min(ch, h - y0); if (!at || at >= t.b.length) continue;
    try {
      const lineBytes = sx * sy > 1 ? 0 : stride(cw), want = sx * sy > 1 ? Math.ceil(cw / sx) * Math.ceil(rows / sy) * (sx * sy + 2) * bytes : lineBytes * rows; let z = cnt[k] || (how === 1 ? want : t.b.length - at); let s: Bytes = t.b.subarray(at, Math.min(t.b.length, at + z)); if (fill === 2 && how !== 7 && how !== 34712) s = s.map(v => flip[v]);
      if (light) { put(logluv(s, cw, rows, N as 1 | 3, how === 34677), cw, rows, x0, y0, p); good++; continue; } if (pixar) { put(pixarlog(s, cw, rows, ns, t.le), cw, rows, x0, y0, p); good++; continue; }
      if (how === 7) { pic(jpeg(s, tables), x0, y0, p); good++; continue; }
      const u: Bytes = how === 1 ? s : how === 5 ? lzw(s, want) : how === 8 || how === 32946 ? zlib(s, want) : how === 32773 ? packbits(s, want) : how === 2 || how === 32771 ? fax(s, cw, rows, 1) : how === 3 ? fax(s, cw, rows, 3, !!(opts & 1)) : how === 4 ? fax(s, cw, rows, 4) : how === 32809 ? thunder(s, cw, rows) : how === 32766 ? next(s, cw, rows, lineBytes) : how === 50000 || how === 34926 ? unzstd(s as Uint8Array, new Uint8Array(want)) : (() => { throw new Error('packed in a way that is not read yet'); })();
      if (sx * sy > 1) { const o = make(cw * rows * 3), bw = Math.ceil(cw / sx), g = bytes === 2 ? (() => { const q = new DataView(u.buffer, u.byteOffset, u.byteLength); return (i: number) => i * 2 + 1 < u.length ? q.getUint16(i * 2, t.le) : 0; })() : (i: number) => u[i]; let a = 0; for (let y = 0; y < rows; y += sy) for (let x = 0; x < bw; x++) { const cb = g(a + sx * sy), cr = g(a + sx * sy + 1); for (let v = 0; v < sy; v++) for (let q = 0; q < sx; q++, a++) if (y + v < rows && x * sx + q < cw) { const e = ((y + v) * cw + x * sx + q) * 3; o[e] = g(a); o[e + 1] = cb; o[e + 2] = cr; } a += 2; } put(o, cw, rows, x0, y0, p); good++; continue; }
      put(unpackRows(u, cw, rows, ns, lineBytes, bps, mixed ? bpsAll : null, fmt, float, pred, t.le, make), cw, rows, x0, y0, p); good++;
    } catch (e) { why ??= e; }
  }
  if (!good) throw why ?? new Error('no pixels'); return { w, h, n: N, d: D, top, kind: float ? 'float' : fmt === 2 ? 'signed' : 'int', phot: rgbNow ? 6 : phot };
}

function unpackRows(u: Bytes, w: number, rows: number, ns: number, stride: number, bps: number, mixed: number[] | null, fmt: number, float: boolean, pred: number, le: boolean, make: (n: number) => Data): Data {
  const per = w * ns; if (bps === 8 && !mixed && !float) { const o = u.length >= per * rows ? (pred === 2 ? u.slice(0, per * rows) : u.subarray(0, per * rows)) : (() => { const a = new Uint8Array(per * rows); a.set(u); return a; })(); if (pred === 2) for (let y = 0; y < rows; y++) for (let i = y * per + ns, e = (y + 1) * per; i < e; i++) o[i] += o[i - ns]; if (fmt === 2) for (let i = 0; i < o.length; i++) o[i] ^= 128; return o; }
  const o = make(per * rows), v = new DataView(u.buffer, u.byteOffset, u.byteLength), H = halves(), B = bps >> 3; rows = Math.min(rows, Math.ceil(u.length / stride));
  if (pred === 3 && float) { const line = new Uint8Array(per * B), q = new DataView(line.buffer); for (let y = 0; y < rows; y++) { const s = y * stride; if (s + stride > u.length) break; const t = u.slice(s, s + stride); for (let i = ns; i < t.length; i++) t[i] += t[i - ns]; for (let i = 0; i < per; i++) for (let k = 0; k < B; k++) line[i * B + k] = t[i + k * per]; for (let i = 0; i < per; i++) o[y * per + i] = B === 2 ? H[q.getUint16(i * 2)] : B === 3 ? f24(line[i * 3] << 16 | line[i * 3 + 1] << 8 | line[i * 3 + 2]) : B === 4 ? q.getFloat32(i * 4) : q.getFloat64(i * 8); } return o; }
  for (let y = 0; y < rows; y++) {
    let s = y * stride; const e = Math.min(per, bps >= 8 && !mixed ? Math.floor((u.length - s) / B) : per), a = y * per;
    if (bps === 16 && !mixed) { if (float) { if (pred === 2) { const l = new Uint16Array(per); for (let i = 0; i < e; i++, s += 2) { l[i] = v.getUint16(s, le) + (i >= ns ? l[i - ns] : 0); o[a + i] = H[l[i]]; } } else for (let i = 0; i < e; i++, s += 2) o[a + i] = H[v.getUint16(s, le)]; } else { for (let i = 0; i < e; i++, s += 2) o[a + i] = v.getUint16(s, le); if (pred === 2) for (let i = ns; i < e; i++) o[a + i] += o[a + i - ns]; if (fmt === 2) for (let i = 0; i < e; i++) o[a + i] ^= 0x8000; } }
    else if (bps === 32) { if (float && pred !== 2) for (let i = 0; i < e; i++, s += 4) o[a + i] = v.getFloat32(s, le); else if (float) { const l = new Uint32Array(per), f = new Float32Array(l.buffer); for (let i = 0; i < e; i++, s += 4) l[i] = v.getUint32(s, le) + (i >= ns ? l[i - ns] : 0); o.set(f, a); } else { for (let i = 0; i < e; i++, s += 4) o[a + i] = v.getUint32(s, le); if (pred === 2) for (let i = ns; i < e; i++) o[a + i] += o[a + i - ns]; } }
    else if (bps === 64) for (let i = 0; i < e; i++, s += 8) o[a + i] = float ? v.getFloat64(s, le) : Number(fmt === 2 ? v.getBigInt64(s, le) : v.getBigUint64(s, le));
    else if (bps === 24) for (let i = 0; i < e; i++, s += 3) { const x = le ? u[s] | u[s + 1] << 8 | u[s + 2] << 16 : u[s] << 16 | u[s + 1] << 8 | u[s + 2]; o[a + i] = float ? f24(x) : x * 256; }
    else { let bit = s * 8; for (let i = 0; i < per; i++) { const n = mixed ? mixed[i % ns] : bps; let x = 0; for (let k = n; k > 0;) { const f = 8 - (bit & 7), g = Math.min(f, k); x = x * (1 << g) + ((u[bit >> 3] ?? 0) >> f - g & (1 << g) - 1); bit += g; k -= g; } o[a + i] = mixed ? x * 255 / (2 ** n - 1) : x; } if (pred === 2 && !mixed) for (let i = ns; i < per; i++) o[a + i] = o[a + i] + o[a + i - ns] & (1 << bps) - 1; }
  }
  return o;
}
const f24 = (x: number) => { const s = x >> 23 ? -1 : 1, e = x >> 16 & 127, m = x & 0xffff; return e ? e === 127 ? (m ? NaN : s * Infinity) : s * (1 + m / 65536) * 2 ** (e - 63) : s * m / 65536 * 2 ** -62; };

/** The first way JPEG was put in TIFF: either a whole JPEG somewhere, or loose tables from which one has to be built. */
function oldJpeg(t: Tiff, d: Dir, w: number, h: number, n: number, rows: number, cw: number, tiled: boolean, off: number[], cnt: number[], pic: (r: Raster, x: number, y: number, p: number) => void) {
  const at = one(t, d, 513), len = one(t, d, 514), cut = (o: number, z: number) => t.b.subarray(o, Math.min(t.b.length, o + z)); if (at && !(off.length > 1 && nums(t, d, 521).length)) { const whole = cut(at, Math.max(len, ...off.map((o, i) => o + (cnt[i] ?? 0) - at).filter(v => v > 0 && v < t.b.length), len || t.b.length - at)); try { const r = jpeg(whole); if (r.n === n && r.w >= Math.min(w, cw) * .9) { pic(r, 0, 0, 0); return; } } catch { /* the scan is kept apart */ } if (len && off.length) try { const r = jpeg(join([cut(at, len), ...off.map((o, i) => cut(o, cnt[i] || t.b.length - o))])); pic(r, 0, 0, 0); return; } catch { /* loose tables, then */ } }
  const q = nums(t, d, 519), dc = nums(t, d, 520), ac = nums(t, d, 521), sub = nums(t, d, 530), [sx, sy] = n === 3 ? sub.length > 1 ? sub : [2, 2] : [1, 1], ri = one(t, d, 515), head: number[] = [255, 216], seg = (m: number, b: number[]) => head.push(255, m, b.length + 2 >> 8, b.length + 2 & 255, ...b); if (!q.length || !dc.length) throw new Error('no JPEG tables');
  const table = (o: number) => { let k = 0; for (let i = 0; i < 16; i++) k += t.b[o + i]; return [...cut(o, 16 + k)]; }; q.forEach((o, i) => seg(0xdb, [i, ...cut(o, 64)])); dc.forEach((o, i) => seg(0xc4, [i, ...table(o)])); ac.forEach((o, i) => seg(0xc4, [16 + i, ...table(o)])); if (ri) seg(0xdd, [ri >> 8, ri & 255]);
  off.forEach((o, i) => { const across = tiled ? Math.ceil(w / cw) : 1, x0 = tiled ? i % across * cw : 0, y0 = (tiled ? Math.floor(i / across) : i) * rows, H = tiled ? rows : Math.min(rows, h - y0), keep = head.length; seg(0xc0, [8, H >> 8, H & 255, cw >> 8, cw & 255, n, ...Array.from({ length: n }, (_, k) => [k + 1, k ? 17 : sx << 4 | sy, Math.min(k, q.length - 1)]).flat()]); seg(0xda, [n, ...Array.from({ length: n }, (_, k) => [k + 1, Math.min(k, dc.length - 1) * 16 + Math.min(k, ac.length - 1)]).flat(), 0, 63, 0]); const s = join([Uint8Array.from(head), cut(o, cnt[i] || t.b.length - o)]); head.length = keep; pic(jpeg(s), x0, y0, 0); });
}
const join = (p: Bytes[]) => { let n = 0; for (const x of p) n += x.length; const o = new Uint8Array(n); n = 0; for (const x of p) { o.set(x, n); n += x.length; } return o; };

export type Shot = { w: number; h: number; rgba: Uint8ClampedArray; note?: string; stops?: number };
/** One page of a TIFF as screen pixels. */
export function render(t: Tiff, d: Dir): Shot {
  const s = decode(t, d), { w, h, n, d: D, phot, kind } = s, px = w * h, extra = nums(t, d, 338, 64), base = phot === 5 ? 4 : phot === 2 || phot === 6 || phot === 8 || phot === 9 || phot === 10 ? 3 : 1, ai = n > base && (extra[0] === 1 || extra[0] === 2) ? base : -1, pre = extra[0] === 1; let top = s.top, note = '', out: Uint8ClampedArray, stops: number | undefined; const prof = raw(t, d, 34675), P = prof ? icc(prof) : undefined;
  // Undo associated RGB at source precision, before the colour transform or 8-bit rounding.
  const associatedRGB = phot === 2 && pre && ai > 0 && (top > 255 || kind === 'float' || P?.n === 3 && !P.plain);
  if (associatedRGB) for (let i = 0; i < D.length; i += n) {
    const a = D[i + ai];
    if (a === top) continue;
    for (let k = 0; k < 3; k++) {
      const v = a > 0 ? D[i + k] * top / a : 0;
      D[i + k] = kind === 'float' ? v : Math.min(top, Math.round(v));
    }
  }
  if (phot === 32845) { const r = develop(w, h, paint((y, o) => { for (let x = 0; x < w; x++) { const i = (y * w + x) * 3; o[x * 4] = D[i]; o[x * 4 + 1] = D[i + 1]; o[x * 4 + 2] = D[i + 2]; o[x * 4 + 3] = 1; } }, XYZ709)); out = r.rgba; stops = r.stops; }
  else if (phot === 32844 || kind === 'float' && n >= 3 && base === 3) {
    const lin = P?.n === 3 && P.linear && !P.linear.c.every(c => Math.abs(c(.5) - .5) < .01) ? P : undefined, m = P?.n === 3 && P.linear && !P.plain ? P.linear.m : undefined, mono = phot === 32844;
    const r = develop(w, h, paint((y, o) => { for (let x = 0; x < w; x++) { const i = (y * w + x) * n, q = x * 4; if (mono) o[q] = o[q + 1] = o[q + 2] = D[i]; else for (let k = 0; k < 3; k++) o[q + k] = lin ? lin.linear!.c[k](D[i + k]) : D[i + k]; o[q + 3] = ai > 0 ? D[i + ai] : 1; } }, m), { alpha: ai > 0 ? 'explicit' : false, straight: !pre || associatedRGB }); out = r.rgba; stops = r.stops;
  } else {
    out = new Uint8ClampedArray(px * 4); const map = nums(t, d, 320), c = new Float32Array(Math.max(4, n));
    if (phot === 3 && map.length >= 3) { const k = map.length / 3 | 0, sh = map.some(v => v > 255) ? 257 : 1; for (let i = 0, o = 0; i < px; i++, o += 4) { const v = Math.min(k - 1, D[i * n]); out[o] = map[v] / sh; out[o + 1] = map[k + v] / sh; out[o + 2] = map[2 * k + v] / sh; out[o + 3] = 255; } }
    else if (base === 1 || n < base) {
      let lo = Infinity, hi = -Infinity; if (top > 255 || kind !== 'int') for (let i = 0; i < px; i++) { const v = D[i * n]; if (v < lo) lo = v; if (v > hi) hi = v; }
      if (kind === 'float' ? !(lo >= 0 && hi <= 1.001 && hi > .1) : kind === 'signed' ? top > 255 : top > 255 && hi <= top / 6) { out = stretch(w, h, i => D[i * n]).rgba; note = 'Stretched to fit the screen'; if (phot === 0) for (let i = 0; i < out.length; i++) if (i % 4 < 3) out[i] = 255 - out[i]; }
      else { const g = P?.n === 1 && !P.plain && kind === 'int' ? P : undefined, f = (v: number) => { v /= top; if (phot === 0) v = 1 - v; return g ? enc(g.rgb([v])[0]) : Math.max(0, Math.min(255, Math.round(v * 255))); }; const T = top <= 65535 && kind !== 'float' ? Uint8Array.from({ length: top + 1 }, (_, i) => f(i)) : undefined; for (let i = 0, o = 0; i < px; i++, o += 4) { const v = D[i * n]; out[o] = out[o + 1] = out[o + 2] = T ? T[v] : f(v); out[o + 3] = 255; } }
    } else if (phot === 5) { const names = one(t, d, 332, 1) === 2, q = quick(P?.n === 4 && !names ? P.rgb : ink, 4); for (let i = 0; i < px; i++) { const e = i * n; for (let k = 0; k < 4; k++) c[k] = D[e + k] / top; q(c, out, i * 4); out[i * 4 + 3] = 255; } }
    else if (phot >= 8 && phot <= 10) { const wide = top > 255, q = quick(v => { const [X, Y, Z] = labXyz(v[0] * 100, phot === 10 ? (v[1] - .5) * 170 : v[1] * 256 - 128, phot === 10 ? v[2] * 200 - 75 : v[2] * 256 - 128); return fromXyz50(X, Y, Z); }, 3), sgn = phot === 8 && kind === 'int'; for (let i = 0; i < px; i++) { const e = i * n; c[0] = D[e] / top; for (let k = 1; k < 3; k++) { let v = D[e + k]; if (sgn) v = wide ? v ^ 0x8000 : v ^ 128; c[k] = v / (top + 1); } q(c, out, i * 4); out[i * 4 + 3] = 255; } }
    else {
      let hi = 0; if (top === 65535) { for (let i = 0; i < D.length; i++) if (D[i] > hi) hi = D[i]; if (hi && hi < 4096 && n === 3) { top = 2 ** Math.ceil(Math.log2(hi + 1)) - 1; note = 'Stretched to fit the screen'; } } const f = 255 / top;
      if (phot === 6) { const [lr, lg, lb] = nums(t, d, 529).length === 3 ? nums(t, d, 529) : [.299, .587, .114], R = nums(t, d, 532), ok = R.length === 6 && R[1] > R[0] && R[3] > R[2] && R[5] > R[4], [y0, y1, b0, b1, r0, r1] = ok ? R : [0, 255, 128, 255, 128, 255]; for (let i = 0; i < px; i++) { const e = i * n, o = i * 4, Y = (D[e] * f - y0) * 255 / (y1 - y0), cb = (D[e + 1] * f - b0) * 127 / (b1 - b0), cr = (D[e + 2] * f - r0) * 127 / (r1 - r0), r = Y + cr * (2 - 2 * lr), b = Y + cb * (2 - 2 * lb); out[o] = r; out[o + 2] = b; out[o + 1] = (Y - lb * b - lr * r) / lg; out[o + 3] = 255; } }
      else for (let i = 0; i < px; i++) { const e = i * n, o = i * 4; out[o] = D[e] * f; out[o + 1] = D[e + 1] * f; out[o + 2] = D[e + 2] * f; out[o + 3] = 255; }
      if (P?.n === 3 && !P.plain) { const wide = phot === 2, k = 1 / (wide ? top : 255); if (P.linear) { const { c: cs, m } = P.linear, size = wide && top > 255 ? 4096 : 256, T = cs.map(c => Float32Array.from({ length: size }, (_, i) => c(i / (size - 1)))); for (let i = 0; i < px; i++) { const e = i * n, o = i * 4, z = size - 1, r = T[0][(wide ? D[e] : out[o]) * k * z + .5 | 0], g = T[1][(wide ? D[e + 1] : out[o + 1]) * k * z + .5 | 0], b = T[2][(wide ? D[e + 2] : out[o + 2]) * k * z + .5 | 0]; out[o] = enc(m[0] * r + m[1] * g + m[2] * b); out[o + 1] = enc(m[3] * r + m[4] * g + m[5] * b); out[o + 2] = enc(m[6] * r + m[7] * g + m[8] * b); } } else { const q = quick(P.rgb, 3); for (let i = 0; i < px; i++) { const o = i * 4; for (let j = 0; j < 3; j++) c[j] = wide ? D[i * n + j] * k : out[o + j] / 255; q(c, out, o); } } }
    }
    if (ai > 0) for (let i = 0; i < px; i++) { const a = D[i * n + ai] / s.top, o = i * 4; out[o + 3] = a * 255; if (pre && !associatedRGB && a > 0 && a < 1) { out[o] = out[o] / a; out[o + 1] = out[o + 1] / a; out[o + 2] = out[o + 2] / a; } }
  }
  const xr = one(t, d, 282), yr = one(t, d, 283), turned = turn({ w, h, rgba: out }, one(t, d, 274, 1)), sq = xr > 0 && yr > 0 && Math.max(xr / yr, yr / xr) < 3 ? square(turned, one(t, d, 274, 1) > 4 ? xr / yr : yr / xr) : turned; return { ...sq, note, stops };
}
function turn(p: { w: number; h: number; rgba: Uint8ClampedArray }, o: number) { if (o < 2 || o > 8) return p; const { w, h } = p, s = new Uint32Array(p.rgba.buffer, p.rgba.byteOffset, w * h), W = o > 4 ? h : w, H = o > 4 ? w : h, q = new Uint32Array(W * H); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = o === 2 || o === 3 ? w - 1 - x : o === 5 || o === 8 ? y : o === 6 || o === 7 ? h - 1 - y : x, Y = o === 3 || o === 4 ? h - 1 - y : o === 5 || o === 6 ? x : o === 7 || o === 8 ? w - 1 - x : y; q[Y * W + X] = s[y * w + x]; } return { w: W, h: H, rgba: new Uint8ClampedArray(q.buffer) }; }

const HOW: Record<number, string> = { 2: 'Fax', 3: 'Fax', 4: 'Fax', 5: 'LZW', 6: 'JPEG', 7: 'JPEG', 8: 'ZIP', 32946: 'ZIP', 32773: 'PackBits', 32809: 'ThunderScan', 32766: 'NeXT', 32909: 'Pixar log', 34676: 'SGI log', 34677: 'SGI log', 50000: 'Zstandard' }, COLOUR: Record<number, string> = { 0: 'Grey', 1: 'Grey', 2: 'RGB', 3: 'Indexed', 5: 'CMYK', 6: 'YCbCr', 8: 'Lab', 9: 'Lab', 10: 'Lab', 32844: 'High dynamic range', 32845: 'High dynamic range' };
export function openTiff(b: Bytes, single = false): Opened {
  const t = readDirs(b), dim = (d: Dir) => [one(t, d, 256), one(t, d, 257)], small = (d: Dir, i: number) => { const f = one(t, d, 254), o = one(t, d, 255); if (f & 5 || o === 2) return true; if (!i) return false; const [w, h] = dim(d), [pw, ph] = dim(t.dirs[i - 1]), r = pw / w; return r > 1.9 && r < 4.2 && Math.abs(ph / h / r - 1) < .15 && d.tags.has(322); };
  let pages = t.dirs.filter((d, i) => d.tags.has(256) && !small(d, i)); if (!pages.length) pages = t.dirs.filter(d => d.tags.has(256)).slice(0, 1); if (!pages.length) throw new Error('no picture in the TIFF'); if (single) pages = pages.slice(0, 1);
  const dimensions = (p: Dir) => {
    const [w, h] = dim(p), turn = one(t, p, 274, 1);
    return turn >= 5 && turn <= 8 ? `${h} × ${w}` : `${w} × ${h}`;
  };
  let d = pages[0], full = ''; { const [w, h] = dim(d); if (w * h > 1.2e8) { const alt = t.dirs.filter(e => { const [a, c] = dim(e); return a * c <= 1.2e8 && a * c > 1e5 && Math.abs(a / c / (w / h) - 1) < .1; }).sort((x, y) => dim(y)[0] - dim(x)[0])[0]; if (alt) { full = dimensions(d); d = alt; pages = [d]; } } }
  const size = dimensions(d), bps = one(t, d, 258, 1), xr = one(t, d, 282), unit = one(t, d, 296, 2), dpi = xr > 1 && unit > 1 ? Math.round(xr * (unit === 3 ? 2.54 : 1)) : 0, prof = raw(t, d, 34675), name = prof ? icc(prof)?.name : '', phot = one(t, d, 262, 1);
  const facts: Opened['facts'] = { Dimensions: full || size, Shown: full ? size : undefined, Pages: pages.length > 1 ? pages.length : undefined, Colour: bps === 1 && phot < 2 ? 'Black and white' : COLOUR[phot], Depth: phot > 32000 || bps === 1 ? undefined : `${bps} bit${one(t, d, 339, 1) === 3 ? ' float' : ''}`, Resolution: dpi ? `${dpi} dpi` : undefined, Compression: HOW[one(t, d, 259, 1)], Profile: name || undefined, Camera: text(t, d, 272) || undefined };
  if (pages.length === 1) { const s = render(t, d); if (s.note) facts.Brightness = s.note; if (s.stops) facts.Exposure = `${s.stops > 0 ? '+' : ''}${s.stops} stops to fit the screen`; return { view: { kind: 'image', w: s.w, h: s.h, rgba: s.rgba }, facts }; }
  const page = (i: number): Page => { const p = pages[i]; if (!p) throw new Error('no such page'); const s = render(t, p), x = one(t, p, 282), u = one(t, p, 296, 2), k = x > 71 && u > 1 ? 96 / (x * (u === 3 ? 2.54 : 1)) : 1; return { w: s.w * k, h: s.h * k, image: { w: s.w, h: s.h, rgba: s.rgba }, name: text(t, p, 285) || undefined }; };
  const p0 = page(0); return { view: { kind: 'pages', count: pages.length, size: [p0.w, p0.h] }, facts, page: i => i ? page(i) : p0 };
}
