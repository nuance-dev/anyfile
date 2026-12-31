// A plain JPEG reader that hands back the raw channels. Warcraft III keeps blue, green, red and alpha in one, which no ordinary decoder shows correctly.
import type { Bytes } from '../../core/types.ts';
const ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63], COS = Float32Array.from({ length: 64 }, (_, i) => Math.cos(((i >> 3) * 2 + 1) * (i & 7) * Math.PI / 16) * ((i & 7) ? .5 : Math.SQRT1_2 / 2));
export function channels(b: Bytes): { w: number; h: number; n: number; data: Uint8ClampedArray[] } {
  let p = 2, w = 0, h = 0, every = 0; const qt: Float32Array[] = [], ht: Record<number, Int32Array> = {}; let comp: { id: number; hs: number; vs: number; q: number; dc: number; ac: number; W: number; H: number; out: Uint8ClampedArray; pred: number }[] = [], HM = 1, VM = 1; const u = (q: number) => b[q] << 8 | b[q + 1];
  while (p < b.length) {
    if (b[p] !== 0xff) { p++; continue; } const m = b[p + 1]; if (m === 0xff || m === 0 || (m >= 0xd0 && m <= 0xd8)) { p += m === 0xff ? 1 : 2; continue; } if (m === 0xd9) break; const n = u(p + 2), e = p + 2 + n; let q = p + 4;
    if (m === 0xdb) while (q < e) { const t = b[q++], f = new Float32Array(64); for (let i = 0; i < 64; i++) { f[ZZ[i]] = t >> 4 ? u(q) : b[q]; q += t >> 4 ? 2 : 1; } qt[t & 15] = f; }
    else if (m === 0xc4) while (q < e) { const t = b[q++], c = b.subarray(q, q + 16), look = new Int32Array(65536).fill(-1); q += 16; let code = 0; for (let l = 1; l <= 16; l++) { for (let k = 0; k < c[l - 1]; k++, code++) look.fill(l << 8 | b[q++], code << 16 - l, code + 1 << 16 - l); code <<= 1; } ht[t] = look; }
    else if (m === 0xc0 || m === 0xc1) { h = u(q + 1); w = u(q + 3); const nc = b[q + 5]; if (!w || !h || w * h > 1e8 || nc > 4) throw new Error('impossible size'); q += 6; for (let i = 0; i < nc; i++, q += 3) comp.push({ id: b[q], hs: b[q + 1] >> 4, vs: b[q + 1] & 15, q: b[q + 2], dc: 0, ac: 0, W: 0, H: 0, out: new Uint8ClampedArray(), pred: 0 }); HM = Math.max(...comp.map(c => c.hs)); VM = Math.max(...comp.map(c => c.vs)); for (const c of comp) { if (!c.hs || !c.vs) throw new Error('damaged'); c.W = Math.ceil(w / 8 / HM) * c.hs * 8; c.H = Math.ceil(h / 8 / VM) * c.vs * 8; c.out = new Uint8ClampedArray(c.W * c.H); } }
    else if (m === 0xc2) throw new Error('progressive'); else if (m === 0xdd) every = u(q);
    else if (m === 0xda) {
      const ns = b[q++]; for (let i = 0; i < ns; i++, q += 2) { const c = comp.find(x => x.id === b[q]); if (c) { c.dc = b[q + 1] >> 4; c.ac = b[q + 1] & 15; } } p = e; let acc = 0, have = 0; const blk = new Float32Array(64), tmp = new Float32Array(64);
      const fill = () => { while (have <= 16) { let c = p < b.length ? b[p] : 0; if (c === 0xff) { if (b[p + 1] === 0) p += 2; else c = 0; } else p++; acc = (acc << 8 | c) & 0xffffff; have += 8; } }, bits = (k: number) => { if (!k) return 0; fill(); have -= k; return acc >> have & (1 << k) - 1; }, sym = (t: Int32Array) => { fill(); const v = t[acc >> have - 16 & 65535]; if (v < 0) throw new Error('damaged'); have -= v >> 8; return v & 255; }, ext = (v: number, k: number) => k && v < 1 << k - 1 ? v - (1 << k) + 1 : v;
      const mx = Math.ceil(w / 8 / HM), my = Math.ceil(h / 8 / VM); try { for (let i = 0; i < mx * my; i++) {
        if (every && i && i % every === 0) { have = 0; acc = 0; while (p < b.length - 1 && !(b[p] === 0xff && b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7)) p++; p += 2; for (const c of comp) c.pred = 0; }
        for (const c of comp) for (let v = 0; v < c.vs; v++) for (let g = 0; g < c.hs; g++) {
          blk.fill(0); const Q = qt[c.q], s = sym(ht[c.dc]); c.pred += ext(bits(s), s); blk[0] = c.pred * Q[0]; for (let k = 1; k < 64; k++) { const rs = sym(ht[16 | c.ac]), z = rs & 15; if (!z) { if (rs < 0xf0) break; k += 15; continue; } k += rs >> 4; if (k > 63) break; blk[ZZ[k]] = ext(bits(z), z) * Q[ZZ[k]]; }
          for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { let t = 0; for (let k = 0; k < 8; k++) t += COS[x * 8 + k] * blk[y * 8 + k]; tmp[y * 8 + x] = t; }
          const ox = (i % mx * c.hs + g) * 8, oy = (Math.floor(i / mx) * c.vs + v) * 8; for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) { let t = 128; for (let k = 0; k < 8; k++) t += COS[y * 8 + k] * tmp[k * 8 + x]; c.out[(oy + y) * c.W + ox + x] = t; }
        } } } catch (err) { if (!comp[0].out.some(Boolean)) throw err; } break;
    }
    p = e;
  }
  if (!w || !comp.length) throw new Error('no picture'); return { w, h, n: comp.length, data: comp.map(c => { const o = new Uint8ClampedArray(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = c.out[Math.floor(y * c.vs / VM) * c.W + Math.floor(x * c.hs / HM)]; return o; }) };
}
