// How a strip or tile of a TIFF is packed.
import { unzlibSync, inflateSync } from 'fflate';
import type { Bytes } from '../../core/types.ts';

export const flip = (() => { const t = new Uint8Array(256); for (let i = 0; i < 256; i++) { let v = 0; for (let k = 0; k < 8; k++) if (i & 1 << k) v |= 128 >> k; t[i] = v; } return t; })();
const fit = (b: Bytes, n: number) => { if (b.length >= n) return b; const o = new Uint8Array(n); o.set(b); return o; };
export function zlib(b: Bytes, n: number): Bytes { const o = { out: new Uint8Array(n + 64) }; try { return fit(unzlibSync(b as Uint8Array<ArrayBuffer>, o), n); } catch (e) { try { return fit(inflateSync(b.subarray(2) as Uint8Array<ArrayBuffer>, { out: new Uint8Array(n + 64) }), n); } catch { if (o.out.some(Boolean)) return o.out; throw e; } } }
export function packbits(b: Bytes, n: number) { const out = new Uint8Array(n); let i = 0, o = 0; while (i < b.length && o < n) { const c = b[i++]; if (c < 128) { const k = Math.min(c + 1, n - o); out.set(b.subarray(i, i + k), o); i += c + 1; o += k; } else if (c > 128) { out.fill(b[i++], o, o + 257 - c); o += 257 - c; } } return out; }

/** Two dialects: the documented one, and the bit-reversed one early programs wrote. */
export function lzw(b: Bytes, n: number) {
  const old = b[0] === 0 && (b[1] & 1) === 1, out = new Uint8Array(n), from = new Uint32Array(4097), len = new Uint16Array(4097); let o = 0, bit = 0, size = 9, next = 258, prev = -1; const end = b.length * 8;
  while (bit + size <= end && o < n) {
    const p = bit >> 3, s = bit & 7, c = old ? (b[p] | (b[p + 1] ?? 0) << 8 | (b[p + 2] ?? 0) << 16) >> s & (1 << size) - 1 : (b[p] << 16 | (b[p + 1] ?? 0) << 8 | (b[p + 2] ?? 0)) >> 24 - s - size & (1 << size) - 1; bit += size;
    if (c === 257) break; if (c === 256) { size = 9; next = 258; prev = -1; continue; }
    const at = o; if (c < 256) out[o++] = c; else if (c < next && prev >= 0) { let f = from[c]; for (let k = len[c]; k > 0 && o < n; k--) out[o++] = out[f++]; } else if (c === next && prev >= 0) { let f = prev; for (let k = at - prev; k > 0 && o < n; k--) out[o++] = out[f++]; if (o < n) out[o++] = out[prev]; } else if (o) break; else throw new Error('bad LZW');
    if (prev >= 0 && next < 4096) { from[next] = prev; len[next] = at - prev + 1; next++; } prev = at; if (next + (old ? 0 : 1) >= 1 << size && size < 12) size++;
  }
  return out;
}

// Fax. Each code is written with a leading 1 so its length survives; run lengths follow from the order.
const codes = (s: string) => { const run = new Int16Array(8192).fill(-1), len = new Uint8Array(8192); s.split(' ').forEach((x, i) => { const v = parseInt(x, 36), l = 31 - Math.clz32(v), c = v - (1 << l); run.fill(i < 64 ? i : (i - 63) * 64, c << 13 - l, c + 1 << 13 - l); len.fill(l, c << 13 - l, c + 1 << 13 - l); }); return { run, len }; };
let tables: ReturnType<typeof codes>[] | undefined;
const fax2 = () => [codes('8l 1z n o r s u v 1f 1g 13 14 20 1v 38 39 2y 2z 4n 3w 3s 47 3n 3o 4o 4r 43 4k 48 76 77 7u 7v 7m 7n 7o 7p 7q 7r 88 89 8a 8b 8c 8d 78 79 7e 7f 9e 9f 9g 9h 84 85 9k 9l 9m 9n 96 97 8i 8j 8k 1n 1e 2f 53 8m 8n 9w 9x a0 9z jw jx k2 k3 k4 k5 k6 k7 k8 k9 ka kb ig ih ii 2g ij 1l4 1l8 1l9 36a 36b 36c 36d 36e 36f 36k 36l 36m 36n'), codes('tz a 7 6 b j i z 1x 1w 3o 3p 3r 78 7b ew t3 t4 so 1nr 1ns 1nw 1mf 1m0 1lj 1lk 3be 3bf 3bg 3bh 38o 38p 38q 38r 3bm 3bn 3bo 3bp 3bq 3br 38s 38t 3bu 3bv 384 385 386 387 38k 38l 382 383 36s 37b 37c 36v 36w 388 389 36z 370 38a 38m 38n sv 3bc 3bd 38b 377 378 379 6ek 6el 6dm 6dn 6do 6dp 6eq 6er 6es 6et 6eu 6ev 6du 6dv 6dw 6dx 6e2 6e3 6ec 6ed 1l4 1l8 1l9 36a 36b 36c 36d 36e 36f 36k 36l 36m 36n')];

/** way 1: Huffman rows on byte edges. 3: Group 3, one or two dimensional. 4: Group 4. One bit per pixel, 1 is black. */
export function fax(b: Bytes, w: number, h: number, way: 1 | 3 | 4, two = false) {
  const T = tables ??= fax2(), stride = w + 7 >> 3, out = new Uint8Array(stride * h), end = b.length * 8; let bit = 0, ref = new Int32Array(w + 4).fill(w), cur = new Int32Array(w + 4), rows = 0;
  const peek = (n: number) => { const p = bit >> 3; return ((b[p] ?? 0) << 16 | (b[p + 1] ?? 0) << 8 | (b[p + 2] ?? 0)) >> 24 - (bit & 7) - n & (1 << n) - 1; };
  const run = (c: number) => { let t = 0; for (;;) { const k = peek(13), r = T[c].run[k]; if (r < 0) return -1; bit += T[c].len[k]; t += r; if (r < 64) return t; if (t > w + 2560) return -1; } };
  const eol = () => { let z = 0, p = bit; while (p < end && !(b[p >> 3] >> 7 - (p & 7) & 1)) { z++; p++; } if (z >= 11 && p < end) { bit = p + 1; return true; } return false; };
  for (let y = 0; y < h && bit < end; y++) {
    if (way === 1) bit = bit + 7 & ~7; let flat = way !== 4; if (way === 3) { let k = 0; while (eol()) { if (two) flat = !!peek(1), bit++; if (++k > 5) return out; } if (!k && two) flat = !!peek(1), bit++; }
    let a = 0, n = 0, c = 0, bad = false;
    if (flat) while (a < w) { const r = run(c); if (r < 0) { bad = true; break; } a = Math.min(w, a + r); cur[n++] = a; c ^= 1; }
    else {
      let i = 0, a0 = -1; while (a < w) {
        while (i > 0 && ref[i - 1] > a0) i--; while (ref[i] <= a0 && ref[i] < w || (i & 1) !== c) i++; const b1 = ref[i] ?? w, b2 = ref[i + 1] ?? w, k = peek(7); let v = 99;
        if (k >> 6) { v = 0; bit++; } else if (k >> 4 === 3) { v = 1; bit += 3; } else if (k >> 4 === 2) { v = -1; bit += 3; } else if (k >> 4 === 1) { bit += 3; const r = run(c), s = r < 0 ? -1 : run(c ^ 1); if (s < 0) { bad = true; break; } a = Math.min(w, a + r); cur[n++] = a; a = Math.min(w, a + s); cur[n++] = a; a0 = a; continue; } else if (k >> 3 === 1) { bit += 4; a = a0 = b2; continue; } else if (k >> 1 === 3) { v = 2; bit += 6; } else if (k >> 1 === 2) { v = -2; bit += 6; } else if (k === 3) { v = 3; bit += 7; } else if (k === 2) { v = -3; bit += 7; } else { bad = true; break; }
        a = Math.max(a, Math.min(w, b1 + v)); cur[n++] = a; a0 = a; c ^= 1; if (n > w + 1) { bad = true; break; }
      }
    }
    if (bad) { if (way !== 3) { if (!rows) throw new Error('bad fax data'); return out; } while (bit < end && !eolAt()) bit++; if (y) out.copyWithin(y * stride, (y - 1) * stride, y * stride); continue; }
    rows++; cur.fill(w, n); for (let i = 0; i < n; i += 2) { const s = cur[i], e = i + 1 < n ? cur[i + 1] : w; let x = s, o = y * stride; while (x < e && x & 7) { out[o + (x >> 3)] |= 128 >> (x & 7); x++; } if (e - x >= 8) { const k = e - x >> 3; out.fill(255, o + (x >> 3), o + (x >> 3) + k); x += k * 8; } while (x < e) { out[o + (x >> 3)] |= 128 >> (x & 7); x++; } }
    [ref, cur] = [cur, ref];
  }
  function eolAt() { return peek(12) === 1; }
  return out;
}

/** ThunderScan: 4 bit greys as small steps. */
export function thunder(b: Bytes, w: number, h: number) {
  const stride = w + 1 >> 1, out = new Uint8Array(stride * h), D2 = [0, 1, 0, -1], D3 = [0, 1, 2, 3, 0, -3, -2, -1]; let i = 0;
  for (let y = 0; y < h; y++) { let x = 0, last = 0; const put = (v: number) => { last = v & 15; if (x < w) out[y * stride + (x >> 1)] |= x & 1 ? last : last << 4; x++; }; while (i < b.length && x < w) { const c = b[i++], k = c >> 6; if (k === 0) for (let n = c & 63; n > 0; n--) put(last); else if (k === 1) for (const s of [4, 2, 0]) { const d = c >> s & 3; if (d !== 2) put(last + D2[d]); } else if (k === 2) for (const s of [3, 0]) { const d = c >> s & 7; if (d !== 4) put(last + D3[d]); } else put(c); } }
  return out;
}
/** NeXT: 2 bit greys in runs on white. */
export function next(b: Bytes, w: number, h: number, stride: number) {
  const out = new Uint8Array(stride * h).fill(255); let i = 0;
  for (let y = 0; y < h && i < b.length; y++) { const o = y * stride, c = b[i++]; if (c === 0) { out.set(b.subarray(i, i + stride), o); i += stride; } else if (c === 0x40) { const at = b[i] << 8 | b[i + 1], n = b[i + 2] << 8 | b[i + 3]; if (at + n > stride) throw new Error('bad run'); out.set(b.subarray(i + 4, i + 4 + n), o + at); i += 4 + n; } else for (let v = c, x = 0; ;) { for (let n = v & 63; n > 0 && x < w; n--, x++) { const s = 6 - (x & 3) * 2; out[o + (x >> 2)] = out[o + (x >> 2)] & ~(3 << s) | v >> 6 << s; } if (x >= w || i >= b.length) break; v = b[i++]; } }
  return out;
}

/* Light over a huge range in few bits, as SGI and Pixar stored it. All give linear XYZ or RGB as 32 bit floats. */
const uvRows = () => { let n = 0; return '5b3j.4 583n.6 56hg.7 53jm.9 520y.a 4z4p.c 4w74.e 4ukz.f 4rkz.h 4q2i.i 4lo6.l 4k4q.m 4ild.n 4e5s.q 4cmi.r 49ql.t 46v9.v 45co.w 42ie.y 3zoo.10 3zoo.10 3ww0.12 3u4b.14 3re2.16 3opt.18 3opt.18 3m3o.1a 3m3o.1a 3i7r.1d 3eeq.1g 3eeq.1g 3eeq.1g 3aon.1j 3aon.1j 371l.1m 371l.1m 3256.1q 3256.1q 3256.1q 2you.1t 2you.1t 2you.1t 2tza.1x 2tza.1x 2pdo.21 2pdo.21 2pdo.21 2kvx.25 2kvx.25 2kvx.25 2kvx.25 2f5u.2a 2f5u.2a 2f5u.2a 2awq.2e 2awq.2e 2awq.2e 2awq.2e 25fb.2j 25fb.2j 25fb.2j 21ee.2n 21ee.2n 21ee.2n 21ee.2n 1w44.2s 1w44.2s 1w44.2s 1w44.2s 1qwj.2x 1qwj.2x 1qwj.2x 1qwj.2x 1lrh.32 1lrh.32 1lrh.32 1lrh.32 1goy.37 1goy.37 1goy.37 1goy.37 1d1x.3b 1d1x.3b 1d1x.3b 1d1x.3b 185f.3g 185f.3g 185f.3g 185f.3g 13c9.3l 13c9.3l 13c9.3l 13c9.3l 13c9.3l ym3.3q ym3.3q ym3.3q ym3.3q vaz.3u vaz.3u vaz.3u vaz.3u s1f.3y s1f.3y s1f.3y s1f.3y osr.42 osr.42 osr.42 osr.42 lkb.46 lkb.46 lkb.46 ibf.4a ibf.4a ibf.4a ibf.4a f1s.4e f1s.4e f1s.4e d3k.4h d3k.4h d3k.4h d3k.4h 9r3.4l 9r3.4l 9r3.4l 7pj.4o 7pj.4o 7pj.4o 6yg.4q 6yg.4q 6yg.4q 4sp.4t 4sp.4t 3xl.4v 3xl.4v 3xl.4v 30l.4x 30l.4x 1t0.4x 1ud.4q to.4k 19x.4d jx.46 18u.3z 7i.3s dg.3l un.3f yi.37 x0.31 s3.2v jp.2p 8d.2h 1v4.2a 2ib.24 2i6.1x 371.1q 4ln.1j 6tj.1b 83e.14 d42.v i97.l'.split(' ').map(s => { const [u, k] = s.split('.').map(v => parseInt(v, 36)), r = { u: u / 1e6, n }; n += k; return r; }); };
let rows: ReturnType<typeof uvRows> | undefined;
export function logluv(b: Bytes, w: number, h: number, n: 1 | 3, packed24: boolean) {
  const out = new Float32Array(w * h * n), R = rows ??= uvRows(), planes = n === 1 ? 2 : 4, line = new Uint8Array(w * planes); let i = 0;
  const set = (o: number, L: number, u: number, v: number) => { const s = 1 / (6 * u - 16 * v + 12), x = 9 * u * s, y = 4 * v * s; out[o] = x / y * L; out[o + 1] = L; out[o + 2] = (1 - x - y) / y * L; }, l16 = (p: number) => { const e = p & 0x7fff; return e ? (p & 0x8000 ? -1 : 1) * Math.exp(Math.LN2 / 256 * (e + .5) - Math.LN2 * 64) : 0; };
  for (let y = 0; y < h; y++) {
    if (packed24) { for (let x = 0; x < w; x++, i += 3) { if (i + 3 > b.length) return out; const p = b[i] << 16 | b[i + 1] << 8 | b[i + 2], l = p >> 14 & 1023, c = p & 0x3fff; let lo = 0, hi = 163; while (hi - lo > 1) { const m = lo + hi >> 1; if (R[m].n <= c) lo = m; else hi = m; } const ok = c < 16289; set((y * w + x) * 3, l ? Math.exp(Math.LN2 / 64 * (l + .5) - Math.LN2 * 12) : 0, ok ? R[lo].u + (c - R[lo].n + .5) * .0035 : .210526316, ok ? .01694 + (lo + .5) * .0035 : .473684211); } continue; }
    for (let p = 0; p < planes; p++) for (let x = 0; x < w;) { if (i >= b.length) return out; const c = b[i++]; if (c >= 128) { const k = Math.min(c - 126, w - x), v = b[i++]; for (let j = 0; j < k; j++) line[(x + j) * planes + p] = v; x += k; } else { for (let j = 0; j < c && x < w; j++, x++) line[x * planes + p] = b[i++]; } }
    for (let x = 0; x < w; x++) { const q = x * planes, L = l16(line[q] << 8 | line[q + 1]); if (n === 1) out[y * w + x] = L; else set((y * w + x) * 3, L, (line[q + 2] + .5) / 410, (line[q + 3] + .5) / 410); }
  }
  return out;
}
export function pixarlog(b: Bytes, w: number, h: number, n: number, le: boolean) {
  const raw = zlib(b, w * h * n * 2), out = new Float32Array(w * h * n), nl = Math.floor(1 / Math.log(1.004)), c = 1 / nl, k = Math.exp(-c * 1250), step = k * c * Math.E, t = Float32Array.from({ length: 2048 }, (_, i) => i < nl ? i * step : k * Math.exp(c * i));
  for (let y = 0; y < h; y++) for (let x = 0, o = y * w * n; x < w * n; x++, o++) out[o] = (le ? raw[o * 2] | raw[o * 2 + 1] << 8 : raw[o * 2] << 8 | raw[o * 2 + 1]);
  for (let y = 0; y < h; y++) { const sum = new Uint16Array(n); for (let x = 0, o = y * w * n; x < w; x++) for (let j = 0; j < n; j++, o++) out[o] = t[sum[j] = sum[j] + out[o] & 2047]; } return out;
}
