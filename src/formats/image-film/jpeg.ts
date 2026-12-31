// JPEG as it is found inside TIFF: shared tables, no colour change, 8 and 12 bits, progressive, lossless.
import type { Bytes } from '../../core/types.ts';
type Huff = { fast: Int16Array; max: Int32Array; delta: Int32Array; vals: Bytes };
type Comp = { id: number; h: number; v: number; q: number; bw: number; bh: number; coef: Int16Array; pred: number; dc: number; ac: number };
export interface Raster { w: number; h: number; n: number; bits: number; data: Uint8Array | Uint16Array; sub: boolean }
const ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
export function huff(counts: ArrayLike<number>, vals: Bytes): Huff { const fast = new Int16Array(512).fill(-1), max = new Int32Array(18).fill(-1), delta = new Int32Array(18); let code = 0, k = 0; for (let l = 1; l <= 16; l++) { delta[l] = k - code; for (let i = 0; i < counts[l - 1]; i++, k++, code++) if (l <= 9) fast.fill(l << 8 | vals[k], code << 9 - l, code + 1 << 9 - l); max[l] = counts[l - 1] ? code - 1 : -1; code <<= 1; } return { fast, max, delta, vals }; }
const C = Array.from({ length: 64 }, (_, i) => { const u = i & 7, x = i >> 3; return Math.cos((2 * x + 1) * u * Math.PI / 16) * (u ? .5 : Math.SQRT1_2 / 2); });
const tmp = new Float32Array(64);
function idct(c: Int16Array, at: number, q: Uint16Array, out: Uint8Array | Uint16Array, o: number, stride: number, mid: number, max: number) {
  let ac = 0; for (let i = 1; i < 64; i++) ac |= c[at + i]; if (!ac) { const v = Math.round(c[at] * q[0] / 8) + mid, p = v < 0 ? 0 : v > max ? max : v; for (let y = 0; y < 8; y++) out.fill(p, o + y * stride, o + y * stride + 8); return; }
  for (let y = 0; y < 8; y++) { const r = at + y * 8, a0 = c[r] * q[y * 8], a1 = c[r + 1] * q[y * 8 + 1], a2 = c[r + 2] * q[y * 8 + 2], a3 = c[r + 3] * q[y * 8 + 3], a4 = c[r + 4] * q[y * 8 + 4], a5 = c[r + 5] * q[y * 8 + 5], a6 = c[r + 6] * q[y * 8 + 6], a7 = c[r + 7] * q[y * 8 + 7]; if (!(a1 || a2 || a3 || a4 || a5 || a6 || a7)) { tmp.fill(a0 * C[0], y * 8, y * 8 + 8); continue; } for (let x = 0; x < 4; x++) { const k = x * 8, e = a0 * C[k] + a2 * C[k + 2] + a4 * C[k + 4] + a6 * C[k + 6], d = a1 * C[k + 1] + a3 * C[k + 3] + a5 * C[k + 5] + a7 * C[k + 7]; tmp[y * 8 + x] = e + d; tmp[y * 8 + 7 - x] = e - d; } }
  for (let x = 0; x < 8; x++) { const a0 = tmp[x], a1 = tmp[x + 8], a2 = tmp[x + 16], a3 = tmp[x + 24], a4 = tmp[x + 32], a5 = tmp[x + 40], a6 = tmp[x + 48], a7 = tmp[x + 56]; for (let y = 0; y < 4; y++) { const k = y * 8, e = a0 * C[k] + a2 * C[k + 2] + a4 * C[k + 4] + a6 * C[k + 6] + mid + .5, d = a1 * C[k + 1] + a3 * C[k + 3] + a5 * C[k + 5] + a7 * C[k + 7], p = e + d, n = e - d; out[o + y * stride + x] = p < 0 ? 0 : p > max ? max : p; out[o + (7 - y) * stride + x] = n < 0 ? 0 : n > max ? max : n; } }
}

/** tables: a short JPEG that only carries tables. limit guards the size a damaged header may claim. */
export function jpeg(b: Bytes, tables?: Bytes, limit = 2 ** 28): Raster {
  const Q: Uint16Array[] = [], DC: Huff[] = [], AC: Huff[] = []; let comps: Comp[] = [], w = 0, h = 0, bits = 8, sof = -1, ri = 0, hm = 1, vm = 1, mx = 0, my = 0, loss: Uint16Array | undefined, seen = false;
  const walk = (s: Bytes) => {
    let p = 0; const u16 = (i: number) => s[i] << 8 | s[i + 1];
    while (p < s.length - 1) {
      if (s[p] !== 0xff) { p++; continue; } const m = s[p + 1]; if (m === 0xff) { p++; continue; } p += 2; if (m === 0 || m === 0xd8 || m >= 0xd0 && m <= 0xd7 || m === 1) continue; if (m === 0xd9) { if (seen) return; continue; }
      const n = u16(p), end = p + n; if (n < 2) return; let q = p + 2;
      if (m === 0xdb) while (q < end) { const k = s[q++], t = new Uint16Array(64); for (let i = 0; i < 64; i++) { t[ZZ[i]] = k >> 4 ? u16(q) : s[q]; q += k >> 4 ? 2 : 1; } Q[k & 15] = t; }
      else if (m === 0xc4) while (q < end) { const k = s[q++], c = s.subarray(q, q + 16); let t = 0; for (const x of c) t += x; q += 16; (k >> 4 ? AC : DC)[k & 15] = huff(c, s.slice(q, q + t)); q += t; }
      else if (m === 0xdd) ri = u16(q);
      else if (m >= 0xc0 && m <= 0xcf && m !== 0xc8) {
        if (m > 0xc3) throw new Error('unusual JPEG'); sof = m - 0xc0; bits = s[q]; h = u16(q + 1); w = u16(q + 3); const nc = s[q + 5]; q += 6; if (!w || !h || !nc || nc > 4 || w * h * nc > limit) throw new Error('bad JPEG size'); comps = [];
        for (let i = 0; i < nc; i++, q += 3) comps.push({ id: s[q], h: s[q + 1] >> 4 || 1, v: s[q + 1] & 15 || 1, q: s[q + 2], bw: 0, bh: 0, coef: new Int16Array(), pred: 0, dc: 0, ac: 0 });
        hm = Math.max(...comps.map(c => c.h)); vm = Math.max(...comps.map(c => c.v)); mx = Math.ceil(w / 8 / hm); my = Math.ceil(h / 8 / vm);
        if (sof === 3) loss = new Uint16Array(w * h * nc); else for (const c of comps) { c.bw = mx * c.h; c.bh = my * c.v; c.coef = new Int16Array(c.bw * c.bh * 64); }
      } else if (m === 0xda) { const k = s[q++], list: Comp[] = []; for (let i = 0; i < k; i++, q += 2) { const c = comps.find(c => c.id === s[q]) ?? comps[i]; if (!c) throw new Error('bad scan'); c.dc = s[q + 1] >> 4; c.ac = s[q + 1] & 15; list.push(c); } p = scan(s, q + 3, list, s[q], s[q + 1], s[q + 2] >> 4, s[q + 2] & 15); seen = true; continue; }
      p = end;
    }
  };
  function scan(s: Bytes, p: number, list: Comp[], ss: number, se: number, ah: number, al: number): number {
    let buf = 0, n = 0, eob = 0, over = 0;
    const need = (k: number) => { while (n < k) { let c = 0; if (p < s.length) { c = s[p]; if (c === 0xff) { const d = s[p + 1]; if (d === 0) p += 2; else if (d === 0xff) { p++; continue; } else { c = 0; over++; } } else p++; } else over++; if (over > 64) throw new Error('scan ran out'); buf = buf << 8 & 0xffffff | c; n += 8; } };
    const get = (k: number): number => { if (!k) return 0; if (k > 12) { const a = get(8); return a << k - 8 | get(k - 8); } need(k); n -= k; return buf >> n & (1 << k) - 1; }, ext = (k: number) => { if (!k) return 0; const v = get(k); return v < 1 << k - 1 ? v - (1 << k) + 1 : v; };
    const code = (t: Huff | undefined) => { if (!t) throw new Error('missing table'); need(16); const f = t.fast[buf >> n - 9 & 511]; if (f >= 0) { n -= f >> 8; return f & 255; } const v = buf >> n - 16 & 0xffff; for (let l = 10; l <= 16; l++) { const c = v >> 16 - l; if (t.max[l] >= 0 && c <= t.max[l]) { n -= l; return t.vals[c + t.delta[l]] ?? 0; } } throw new Error('bad code'); };
    const reset = () => { buf = n = eob = over = 0; for (const c of comps) c.pred = 0; while (p < s.length - 1 && !(s[p] === 0xff && s[p + 1] && s[p + 1] !== 0xff)) p++; if (s[p + 1] >= 0xd0 && s[p + 1] <= 0xd7) p += 2; };
    if (loss) {
      const nc = comps.length, out = loss, pred = ss, base = 1 << bits - al - 1; let left = ri; let fresh = true;
      try { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (ri && !left--) { reset(); left = ri - 1; fresh = true; } const o = (y * w + x) * nc; for (const c of list) { const i = o + comps.indexOf(c), k = code(DC[c.dc]), d = k === 16 ? 32768 : ext(k), a = x ? out[i - nc] : 0, u = y ? out[i - w * nc] : 0, ul = x && y ? out[i - w * nc - nc] : 0; const g = fresh ? base : !y ? a : !x ? u : pred === 1 ? a : pred === 2 ? u : pred === 3 ? ul : pred === 4 ? a + u - ul : pred === 5 ? a + (u - ul >> 1) : pred === 6 ? u + (a - ul >> 1) : a + u >> 1; out[i] = g + d; } fresh = false; } } catch (e) { if (!out[0]) throw e; }
      return p;
    }
    const block = (c: Comp, at: number) => {
      const z = c.coef;
      if (sof < 2) { const t = code(DC[c.dc]); z[at] = c.pred += ext(t); for (let k = 1; k < 64;) { const rs = code(AC[c.ac]), r = rs >> 4, sz = rs & 15; if (!sz) { if (r < 15) break; k += 16; continue; } k += r; if (k > 63) break; z[at + ZZ[k++]] = ext(sz); } return; }
      if (!ss) { if (!ah) z[at] = (c.pred += ext(code(DC[c.dc]))) << al; else if (get(1)) z[at] |= 1 << al; return; }
      if (!ah) { if (eob) { eob--; return; } for (let k = ss; k <= se;) { const rs = code(AC[c.ac]), r = rs >> 4, sz = rs & 15; if (!sz) { if (r < 15) { eob = (1 << r) - 1 + get(r); break; } k += 16; continue; } k += r; if (k > 63) break; z[at + ZZ[k++]] = ext(sz) * (1 << al); } return; }
      const one = 1 << al, fix = (i: number) => { if (get(1) && !(z[i] & one)) z[i] += z[i] > 0 ? one : -one; }; let k = ss;
      if (!eob) while (k <= se) { const rs = code(AC[c.ac]), sz = rs & 15; let r = rs >> 4, v = 0; if (!sz) { if (r < 15) { eob = (1 << r) + get(r); break; } } else v = get(1) ? one : -one; for (; k <= se; k++) { const i = at + ZZ[k]; if (z[i]) fix(i); else if (!r--) { if (v) z[i] = v; k++; break; } } }
      if (eob) { for (; k <= se; k++) { const i = at + ZZ[k]; if (z[i]) fix(i); } eob--; }
    };
    const one = list.length === 1, c0 = list[0], cw = one ? Math.ceil(Math.ceil(w * c0.h / hm) / 8) : mx, ch = one ? Math.ceil(Math.ceil(h * c0.v / vm) / 8) : my; let left = ri; for (const c of comps) c.pred = 0;
    try { for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { if (ri && !left--) { reset(); left = ri - 1; } if (one) block(c0, (y * c0.bw + x) * 64); else for (const c of list) for (let j = 0; j < c.v; j++) for (let i = 0; i < c.h; i++) block(c, ((y * c.v + j) * c.bw + x * c.h + i) * 64); } } catch { /* keep what was read */ }
    while (p < s.length - 1 && !(s[p] === 0xff && s[p + 1] && s[p + 1] !== 0xff && !(s[p + 1] >= 0xd0 && s[p + 1] <= 0xd7))) p++; return p;
  }
  if (tables) walk(tables); walk(b); if (!seen || !comps.length) throw new Error('no picture in the JPEG');
  const n = comps.length, sub = comps.some(c => c.h !== hm || c.v !== vm); if (loss) return { w, h, n, bits, data: loss, sub };
  const mid = 1 << bits - 1, max = (1 << bits) - 1, make = (k: number) => bits > 8 ? new Uint16Array(k) : new Uint8Array(k), data = make(w * h * n);
  comps.forEach((c, k) => {
    const sw = c.bw * 8, sh = c.bh * 8, s = make(sw * sh), q = Q[c.q] ?? Q.find(Boolean); if (!q) throw new Error('missing table'); for (let y = 0; y < c.bh; y++) for (let x = 0; x < c.bw; x++) idct(c.coef, (y * c.bw + x) * 64, q, s, y * 8 * sw + x * 8, sw, mid, max); c.coef = new Int16Array();
    if (c.h === hm && c.v === vm) { for (let y = 0; y < h; y++) for (let x = 0, i = y * sw, o = y * w * n + k; x < w; x++, o += n) data[o] = s[i++]; return; }
    const fx = c.h / hm, fy = c.v / vm, cw = Math.ceil(w * fx) - 1, ch = Math.ceil(h * fy) - 1;
    for (let y = 0; y < h; y++) { const v = Math.min(ch, Math.max(0, (y + .5) * fy - .5)), y0 = v | 0, y1 = Math.min(ch, y0 + 1), ty = v - y0; for (let x = 0, o = y * w * n + k; x < w; x++, o += n) { const u = Math.min(cw, Math.max(0, (x + .5) * fx - .5)), x0 = u | 0, x1 = Math.min(cw, x0 + 1), tx = u - x0; data[o] = (s[y0 * sw + x0] * (1 - tx) + s[y0 * sw + x1] * tx) * (1 - ty) + (s[y1 * sw + x0] * (1 - tx) + s[y1 * sw + x1] * tx) * ty + .5; } }
  });
  return { w, h, n, bits, data, sub };
}
