// The JPEGs that browsers refuse and scanners love: 12 bits deep, or lossless with predictors.
import type { Bytes } from '../../core/types.ts';
import { room } from './kit.ts';

export interface Raw { w: number; h: number; n: number; bits: number; data: Uint8Array | Uint16Array; adobe?: number; ids: number[] }
const ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const COS = Float32Array.from({ length: 64 }, (_, i) => Math.cos(((i >> 3) * 2 + 1) * (i & 7) * Math.PI / 16) * ((i & 7) ? .5 : Math.SQRT1_2 / 2));
interface Comp { id: number; h: number; v: number; q: number; dc: number; ac: number; pred: number; W: number; H: number; o: Uint8Array | Uint16Array }
type Huff = { len: Uint8Array; val: Uint8Array };

/** Colours side by side, untouched. Null for the kinds left to another decoder. */
export function jpeg(b: Bytes): Raw | null {
  const q: Float32Array[] = [], huff: Huff[] = [], comp: Comp[] = []; let w = 0, h = 0, bits = 8, sof = 0, every = 0, hm = 1, vm = 1, p = 2, adobe: number | undefined; const w16 = (a: number) => b[a] << 8 | b[a + 1]; let scans = 0; if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error('the picture inside is damaged');
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) { p++; continue; } const m = b[p + 1]; if (m === 0xff || m === 0) { p++; continue; } if (m === 0xd9) break; if (m >= 0xd0 && m <= 0xd8 || m === 1) { p += 2; continue; } const e = p + 2 + w16(p + 2); let a = p + 4; p = e; if (e > b.length) break;
    if (m === 0xdb) while (a < e) { const t = b[a++], u = new Float32Array(64); for (let i = 0; i < 64; i++) { u[ZZ[i]] = t >> 4 ? w16(a) : b[a]; a += t >> 4 ? 2 : 1; } q[t & 15] = u; }
    else if (m === 0xc4) while (a + 17 <= e) { const t = b[a++], len = new Uint8Array(65536), val = new Uint8Array(65536); let s = a + 16, code = 0; for (let n = 1; n <= 16; n++) for (let i = 0; i < b[a + n - 1]; i++, s++) { const z = 1 << 16 - n; if (code + z > 65536) break; len.fill(n, code, code + z); val.fill(b[s], code, code + z); code += z; } huff[t & 31] = { len, val }; a = s; }
    else if (m === 0xdd) every = w16(a); else if (m === 0xee && b[a] === 0x41 && b[a + 1] === 0x64) adobe = b[a + 11];
    else if (m >= 0xc0 && m <= 0xcf && m !== 0xc8 && m !== 0xcc) { if (m !== 0xc0 && m !== 0xc1 && m !== 0xc3) return null; sof = m; bits = b[a]; h = w16(a + 1); w = w16(a + 3); room([w, h], 3e8); const n = b[a + 5]; if (!n || n > 4) throw new Error('the picture inside is damaged'); comp.length = 0; for (let i = 0; i < n; i++) comp.push({ id: b[a + 6 + i * 3], h: b[a + 7 + i * 3] >> 4 || 1, v: b[a + 7 + i * 3] & 15 || 1, q: b[a + 8 + i * 3], dc: 0, ac: 0, pred: 0, W: 0, H: 0, o: new Uint8Array(0) }); hm = Math.max(...comp.map(c => c.h)); vm = Math.max(...comp.map(c => c.v)); }
    else if (m === 0xda) { if (!sof) throw new Error('the picture inside is damaged'); const use: Comp[] = [], k = b[a]; for (let i = 0; i < k; i++) { const c = comp.find(x => x.id === b[a + 1 + i * 2]) ?? comp[i]; if (c) { c.dc = b[a + 2 + i * 2] >> 4; c.ac = 16 + (b[a + 2 + i * 2] & 15); use.push(c); } } p = scan(e, use, b[a + 1 + k * 2], b[a + 3 + k * 2] & 15); if (++scans > 8) break; }
  }
  if (!scans) throw new Error('the picture inside is damaged'); const n = comp.length, out = bits > 8 ? new Uint16Array(w * h * n) : new Uint8Array(w * h * n); comp.forEach((c, j) => { if (!c.o.length) return; if (c.h === hm && c.v === vm) { for (let y = 0; y < h; y++) for (let x = 0, i = (y * w) * n + j, s = y * c.W; x < w; x++, i += n) out[i] = c.o[s++]; } else for (let y = 0; y < h; y++) { const s = Math.floor(y * c.v / vm) * c.W; for (let x = 0, i = y * w * n + j; x < w; x++, i += n) out[i] = c.o[s + Math.floor(x * c.h / hm)]; } }); return { w, h, n, bits, data: out, adobe, ids: comp.map(c => c.id) };

  function scan(at: number, use: Comp[], sel: number, pt: number): number {
    let p = at, acc = 0, have = 0, dry = 0; const fill = () => { while (have <= 16) { let v = 0; if (p < b.length && !(b[p] === 0xff && b[p + 1])) { v = b[p]; p += v === 0xff ? 2 : 1; } else dry++; acc = (acc << 8 | v) & 0xffffff; have += 8; } }, get = (n: number) => { if (!n) return 0; fill(); have -= n; return acc >> have & (1 << n) - 1; }, sym = (t: Huff) => { fill(); const c = acc >> have - 16 & 65535; have -= t.len[c] || 16; return t.val[c]; }, ext = (n: number) => { const v = get(n); return v < 1 << n - 1 ? v - (1 << n) + 1 : v; };
    const restart = () => { have = acc = 0; dry = 0; while (p + 1 < b.length && !(b[p] === 0xff && b[p + 1] >= 0xd0 && b[p + 1] <= 0xd9)) p++; if (b[p + 1] !== 0xd9) p += 2; }, A = bits > 8 ? Uint16Array : Uint8Array; for (const c of use) if (!huff[c.dc]) throw new Error('the picture inside is damaged');
    if (sof === 0xc3) { // lossless: each point is a guess from its neighbours plus a small correction
      for (const c of use) { c.W = Math.ceil(w * c.h / hm); c.H = Math.ceil(h * c.v / vm); if (!c.o.length) c.o = new A(c.W * c.H); } const init = 1 << bits - pt - 1, one = use.length === 1, mw = one ? use[0].W : Math.ceil(w / hm), mh = one ? use[0].H : Math.ceil(h / vm), mask = bits > 8 ? 65535 : 255; let since = 0, first = 0;
      for (let my = 0, m = 0; my < mh; my++) for (let mx = 0; mx < mw; mx++, m++) {
        if (every && m && m % every === 0) { restart(); since = m; first = my; } if (dry > 64) break; const line = my === first && m - since < mw;
        for (const c of use) for (let v = 0; v < (one ? 1 : c.v); v++) for (let u = 0; u < (one ? 1 : c.h); u++) { const x = one ? mx : mx * c.h + u, y = one ? my : my * c.v + v, i = y * c.W + x, o = c.o; let g: number; if (m === since && !u && !v) g = init; else if (line && !v) g = o[i - 1]; else if (x === 0) g = o[i - c.W]; else { const a = o[i - 1], B = o[i - c.W], C = o[i - c.W - 1]; g = sel === 1 ? a : sel === 2 ? B : sel === 3 ? C : sel === 4 ? a + B - C : sel === 5 ? a + (B - C >> 1) : sel === 6 ? B + (a - C >> 1) : a + B >> 1; } const s = sym(huff[c.dc]), d = s === 16 ? 32768 : s ? ext(s) : 0; if (x < c.W && y < c.H) o[i] = g + d & mask; }
      }
      if (pt) for (const c of use) for (let i = 0; i < c.o.length; i++) c.o[i] <<= pt; return p;
    }
    const one = use.length === 1, mw = one ? Math.ceil(Math.ceil(w * use[0].h / hm) / 8) : Math.ceil(w / 8 / hm), mh = one ? Math.ceil(Math.ceil(h * use[0].v / vm) / 8) : Math.ceil(h / 8 / vm), f = new Float32Array(64), g = new Float32Array(64), top = 2 ** bits - 1, mid = 2 ** (bits - 1) + .5;
    for (const c of use) { c.pred = 0; c.W = Math.ceil(w / 8 / hm) * c.h * 8; if (!c.o.length) c.o = new A(c.W * Math.ceil(h / 8 / vm) * c.v * 8); if (!q[c.q] || !huff[c.ac]) throw new Error('the picture inside is damaged'); }
    for (let m = 0; m < mw * mh && dry < 64; m++) {
      if (every && m && m % every === 0) { restart(); for (const c of use) c.pred = 0; }
      for (const c of use) for (let y = 0; y < (one ? 1 : c.v); y++) for (let x = 0; x < (one ? 1 : c.h); x++) {
        const t = q[c.q], s0 = sym(huff[c.dc]) & 15; if (s0) c.pred += ext(s0); const base = ((one ? Math.floor(m / mw) : Math.floor(m / mw) * c.v + y) * c.W + (one ? m % mw : m % mw * c.h + x)) * 8, ac = huff[c.ac]; let last = 0; for (let i = 1; i < 64; i++) { const s = sym(ac); if (!(s & 15)) { if (s !== 0xf0) break; i += 15; continue; } i += s >> 4; const v = ext(s & 15); if (i < 64) { f[ZZ[i]] = v * t[ZZ[i]]; last = i; } }
        if (!last) { const v = c.pred * t[0] / 8 + mid, k = v < 0 ? 0 : v > top ? top : v; for (let r = 0; r < 8; r++) c.o.fill(k, base + r * c.W, base + r * c.W + 8); continue; } f[0] = c.pred * t[0];
        for (let r = 0; r < 64; r += 8) { if (!f[r + 1] && !f[r + 2] && !f[r + 3] && !f[r + 4] && !f[r + 5] && !f[r + 6] && !f[r + 7]) { g.fill(f[r] * COS[0], r, r + 8); continue; } for (let i = 0; i < 8; i++) { let s = 0; for (let k = 0; k < 8; k++) s += f[r + k] * COS[i * 8 + k]; g[r + i] = s; } } f.fill(0);
        for (let i = 0; i < 8; i++) for (let r = 0; r < 8; r++) { const j = r * 8, s = g[i] * COS[j] + g[8 + i] * COS[j + 1] + g[16 + i] * COS[j + 2] + g[24 + i] * COS[j + 3] + g[32 + i] * COS[j + 4] + g[40 + i] * COS[j + 5] + g[48 + i] * COS[j + 6] + g[56 + i] * COS[j + 7] + mid; c.o[base + r * c.W + i] = s < 0 ? 0 : s > top ? top : s; }
      }
    } return p;
  }
}
