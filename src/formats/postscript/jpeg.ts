import type { Bytes } from '../../core/types.ts';

/* JPEG to raw samples, all four inks kept. Print files need that, and no browser gives it. Baseline and progressive. */
const ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
interface Comp { id: number; h: number; v: number; q: number; bw: number; bh: number; c: Int16Array; dc: Huff; ac: Huff; pred: number; cols: number; rows: number }
interface Huff { max: Int32Array; off: Int32Array; sym: Bytes }
const COS = Float64Array.from({ length: 64 }, (_, i) => { const x = i >> 3, u = i & 7; return (u ? 1 : Math.SQRT1_2) * Math.cos((2 * x + 1) * u * Math.PI / 16) / 2; });

export function jpegInfo(b: Bytes) { for (let p = 2; p + 9 < b.length;) { if (b[p] !== 0xff) { p++; continue; } const m = b[p + 1]; if (m === 0xff) { p++; continue; } if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: b[p + 5] << 8 | b[p + 6], w: b[p + 7] << 8 | b[p + 8], n: b[p + 9], bits: b[p + 4] }; if (m === 0 || m === 1 || (m >= 0xd0 && m <= 0xd9)) p += 2; else p += 2 + (b[p + 2] << 8 | b[p + 3]); } return null; }

export function decodeJpeg(b: Bytes, transform?: number): { w: number; h: number; n: number; data: Uint8Array } {
  const Q: Float64Array[] = [], H: Huff[] = []; let W = 0, Ht = 0, comps: Comp[] = [], prog = false, ri = 0, adobe = -1, hm = 1, vm = 1, p = 2; const u16 = (i: number) => b[i] << 8 | b[i + 1];
  let hold = 0, nb = 0, eob = 0;
  const bit = () => { if (!nb) { if (p >= b.length) throw 0; hold = b[p++]; if (hold === 0xff) { const n = b[p]; if (n === 0) p++; else { p--; throw 0; } } nb = 8; } return hold >> --nb & 1; };
  const bits = (n: number) => { let v = 0; while (n--) v = v << 1 | bit(); return v; }, ext = (n: number) => { if (!n) return 0; const v = bits(n); return v < 1 << n - 1 ? v - (1 << n) + 1 : v; };
  const sym = (h: Huff) => { let c = 0; for (let i = 1; i < 17; i++) { c = c << 1 | bit(); if (c <= h.max[i]) return h.sym[c + h.off[i]]; } throw 0; };
  const scan = (cs: Comp[], ss: number, se: number, ah: number, al: number) => {
    const p1 = 1 << al, m1 = -1 << al;
    const block = (k: Comp, o: number) => {
      const c = k.c; if (!prog) { k.pred += ext(sym(k.dc)); c[o] = k.pred; for (let i = 1; i < 64;) { const s = sym(k.ac), r = s >> 4, n = s & 15; if (!n) { if (r < 15) break; i += 16; continue; } i += r; if (i > 63) break; c[o + ZZ[i++]] = ext(n); } return; }
      if (ss === 0) { if (!ah) { k.pred += ext(sym(k.dc)); c[o] = k.pred * p1; } else if (bit()) c[o] |= p1; return; }
      if (!ah) { if (eob > 0) { eob--; return; } for (let i = ss; i <= se;) { const s = sym(k.ac), r = s >> 4, n = s & 15; if (!n) { if (r < 15) { eob = (1 << r) - 1 + (r ? bits(r) : 0); break; } i += 16; continue; } i += r; if (i > 63) break; c[o + ZZ[i++]] = ext(n) * p1; } return; }
      let i = ss; const fix = (z: number) => { if (bit() && !(c[z] & p1)) c[z] += c[z] >= 0 ? p1 : m1; };
      if (eob <= 0) for (; i <= se; i++) { const s = sym(k.ac); let r = s >> 4, v = 0; if (s & 15) v = bit() ? p1 : m1; else if (r < 15) { eob = (1 << r) + (r ? bits(r) : 0); break; } for (; i <= se; i++) { const z = o + ZZ[i]; if (c[z]) fix(z); else if (r-- <= 0) { if (v) c[z] = v; break; } } }
      if (eob > 0) { for (; i <= se; i++) { const z = o + ZZ[i]; if (c[z]) fix(z); } eob--; }
    };
    const one = cs.length === 1, mx = one ? cs[0].cols : Math.ceil(W / 8 / hm), my = one ? cs[0].rows : Math.ceil(Ht / 8 / vm); let left = ri; hold = nb = eob = 0; for (const k of cs) k.pred = 0;
    for (let i = 0; i < mx * my; i++) {
      try { if (ri && !left--) { throw 0; } const x = i % mx, y = i / mx | 0; if (one) block(cs[0], (y * cs[0].bw + x) * 64); else for (const k of cs) for (let v = 0; v < k.v; v++) for (let h = 0; h < k.h; h++) block(k, ((y * k.v + v) * k.bw + x * k.h + h) * 64); }
      catch (e) { if (e !== 0) throw e; nb = eob = 0; while (p < b.length - 1 && !(b[p] === 0xff && b[p + 1] !== 0 && b[p + 1] !== 0xff)) p++; const m = b[p + 1]; if (!ri || !(m >= 0xd0 && m <= 0xd7)) return; p += 2; const at = Math.ceil(i / ri) * ri; for (const k of cs) k.pred = 0; left = ri; i = at - 1; }
    }
    nb = 0;
  };
  while (p < b.length - 3) {
    if (b[p] !== 0xff) { p++; continue; } const m = b[p + 1]; if (m === 0xff || m === 0) { p++; continue; } p += 2; if (m === 0xd9) break; if (m === 1 || (m >= 0xd0 && m <= 0xd8)) continue;
    const e = p + u16(p); let q = p + 2;
    if (m === 0xdb) while (q < e) { const t = b[q++], f = new Float64Array(64); for (let i = 0; i < 64; i++) { f[ZZ[i]] = t >> 4 ? u16(q) : b[q]; q += t >> 4 ? 2 : 1; } Q[t & 15] = f; }
    else if (m === 0xc4) while (q < e) { const t = b[q++], n = b.subarray(q, q += 16), max = new Int32Array(18).fill(-1), off = new Int32Array(18); let code = 0, k = 0; for (let i = 0; i < 16; i++) { off[i + 1] = k - code; k += n[i]; code += n[i]; if (n[i]) max[i + 1] = code - 1; code <<= 1; } H[t] = { max, off, sym: b.subarray(q, q += k) }; }
    else if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
      prog = m === 0xc2; Ht = u16(q + 1); W = u16(q + 3); const n = b[q + 5]; if (!W || !Ht || n > 4 || W * Ht > 1.2e8 || b[q] !== 8) throw new Error('odd JPEG'); q += 6;
      comps = Array.from({ length: n }, (_, i) => ({ id: b[q + i * 3], h: b[q + i * 3 + 1] >> 4 || 1, v: b[q + i * 3 + 1] & 15 || 1, q: b[q + i * 3 + 2] }) as Comp); hm = Math.max(...comps.map(c => c.h)); vm = Math.max(...comps.map(c => c.v));
      for (const c of comps) { c.bw = Math.ceil(W / 8 / hm) * c.h; c.bh = Math.ceil(Ht / 8 / vm) * c.v; c.cols = Math.ceil(Math.ceil(W * c.h / hm) / 8); c.rows = Math.ceil(Math.ceil(Ht * c.v / vm) / 8); c.c = new Int16Array(c.bw * c.bh * 64); }
    } else if (m === 0xdd) ri = u16(q); else if (m === 0xee && b[q] === 65 && b[q + 1] === 100) adobe = b[q + 11];
    else if (m === 0xda) { const n = b[q++], cs: Comp[] = []; for (let i = 0; i < n; i++) { const c = comps.find(c => c.id === b[q]); if (!c) throw new Error('odd JPEG'); c.dc = H[b[q + 1] >> 4]; c.ac = H[16 | b[q + 1] & 15]; cs.push(c); q += 2; } p = e; scan(cs, b[q], b[q + 1], b[q + 2] >> 4, b[q + 2] & 15); continue; }
    else if (m > 0xc2 && m < 0xd0 && m !== 0xc8 && m !== 0xcc) throw new Error('odd JPEG'); p = e;
  }
  if (!comps.length) throw new Error('no JPEG'); const n = comps.length, out = new Uint8Array(W * Ht * n), tmp = new Float64Array(64);
  comps.forEach((c, k) => {
    const q = Q[c.q] ?? new Float64Array(64).fill(1), stride = c.bw * 8, pl = new Uint8ClampedArray(stride * c.bh * 8), z = c.c;
    for (let i = 0; i < c.bw * c.bh; i++) {
      const o = i * 64, at = (i / c.bw | 0) * 8 * stride + i % c.bw * 8; let flat = true; for (let j = 1; j < 64; j++) if (z[o + j]) { flat = false; break; }
      if (flat) { const v = z[o] * q[0] / 8 + 128; for (let y = 0; y < 8; y++) pl.fill(v, at + y * stride, at + y * stride + 8); continue; }
      for (let r = 0; r < 8; r++) for (let x = 0; x < 8; x++) { let s = 0; for (let u = 0; u < 8; u++) { const v = z[o + r * 8 + u]; if (v) s += v * q[r * 8 + u] * COS[x * 8 + u]; } tmp[r * 8 + x] = s; }
      for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) { let s = 0; for (let v = 0; v < 8; v++) s += tmp[v * 8 + x] * COS[y * 8 + v]; pl[at + y * stride + x] = s + 128; }
    }
    // Halved colour is spread softly, as every viewer does.
    const sx = c.h / hm, sy = c.v / vm; if (sx === 1 && sy === 1) for (let y = 0; y < Ht; y++) for (let x = 0; x < W; x++) out[(y * W + x) * n + k] = pl[y * stride + x];
    else { const cw = Math.ceil(W * sx), ch = Math.ceil(Ht * sy); for (let y = 0; y < Ht; y++) { const fy = Math.max(0, (y + .5) * sy - .5), y0 = fy | 0, y1 = Math.min(ch - 1, y0 + 1), ty = fy - y0; for (let x = 0; x < W; x++) { const fx = Math.max(0, (x + .5) * sx - .5), x0 = fx | 0, x1 = Math.min(cw - 1, x0 + 1), tx = fx - x0; out[(y * W + x) * n + k] = (pl[y0 * stride + x0] * (1 - tx) + pl[y0 * stride + x1] * tx) * (1 - ty) + (pl[y1 * stride + x0] * (1 - tx) + pl[y1 * stride + x1] * tx) * ty + .5; } } }
  });
  const t = adobe >= 0 ? adobe > 0 : transform !== undefined ? transform > 0 : n === 3;
  if (t && n >= 3) { const cl = (v: number) => v < 0 ? 0 : v > 255 ? 255 : v + .5 | 0; for (let i = 0; i < out.length; i += n) { const Y = out[i], u = out[i + 1] - 128, v = out[i + 2] - 128, r = cl(Y + 1.402 * v), g = cl(Y - .344136 * u - .714136 * v), l = cl(Y + 1.772 * u); if (n === 4) { out[i] = 255 - r; out[i + 1] = 255 - g; out[i + 2] = 255 - l; } else { out[i] = r; out[i + 1] = g; out[i + 2] = l; } } }
  return { w: W, h: Ht, n, data: out };
}
