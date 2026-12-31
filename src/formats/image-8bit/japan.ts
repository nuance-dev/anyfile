import { be16, draw, need, rgb, tag, u16, type Decode } from './pix.ts';
import { yjkDot } from './msx.ts';
import type { Bytes } from '../../core/types.ts';
const u32 = (b: Bytes, p: number) => u16(b, p) + u16(b, p + 2) * 65536;
const grb = (b: Bytes, p: number) => rgb(b[p + 1], b[p], b[p + 2]);
/** Four-bit palettes were stored as the high half of a byte. */
const lift = (b: Bytes, p: number, n: number, read = grb) => { let low = 0; for (let i = 0; i < n * 3; i++) low |= b[p + i] & 15; return Array.from({ length: n }, (_, i) => { const c = read(b, p + i * 3); return low ? c : c | c >> 4; }); };
const bitsOf = (b: Bytes, p: number) => { let cur = 0, left = 0; return (n: number) => { let v = 0; while (n--) { if (!left) { if (p >= b.length + 64) throw new Error('cut short'); cur = p < b.length ? b[p] : 0; p++; left = 8; } v = v << 1 | cur >> 7 & 1; cur <<= 1; left--; } return v; }; };
const size = (w: number, h: number) => { if (!(w > 0 && h > 0 && w <= 4096 && h <= 4096 && w * h <= 1 << 23)) throw new Error('bad size'); };
const COPY = [[0, 0], [1, 0], [2, 0], [4, 0], [0, 1], [1, 1], [0, 2], [1, 2], [2, 2], [0, 4], [1, 4], [2, 4], [0, 8], [1, 8], [2, 8], [0, 16]];

export const japan: Record<string, Decode> = {
  'maki-mag': b => {
    if (!tag(b, 'MAKI02')) throw new Error('not MAKI02'); const s = b.indexOf(0x1a) + 1; if (!s) throw new Error('no header'); need(b, s + 80); const machine = b[s + 1], flags = b[s + 2], mode = b[s + 3], deep = !!(mode & 128);
    if (machine === 3 && (flags & 0x64) === 0x64) throw new Error('unknown MSX mode'); const step = deep ? 4 : 8, x0 = u16(b, s + 4), y0 = u16(b, s + 6), x1 = u16(b, s + 8), y1 = u16(b, s + 10), left = Math.floor(x0 / step) * step, wide = Math.floor(x1 / step) * step + step - left, h = y1 - y0 + 1, w = x1 - x0 + 1; size(wide, h);
    let fa = s + u32(b, s + 12), fb = s + u32(b, s + 16), px = s + u32(b, s + 24); const row = deep ? wide : wide / 2, nf = row >> 2, flag = new Uint8Array(nf), o = new Uint8Array(row * h); let k = 0;
    for (let y = 0; y < h; y++) for (let i = 0; i < nf; i++) { if (b[fa + (k >> 3)] >> 7 - (k & 7) & 1) flag[i] ^= b[fb++]; k++; for (let j = 0; j < 2; j++) { const c = j ? flag[i] & 15 : flag[i] >> 4, at = y * row + i * 4 + j * 2; if (!c) { if (px + 1 < b.length + 2) { o[at] = b[px++]; o[at + 1] = b[px++]; } } else { const f = at - COPY[c][0] * 2 - COPY[c][1] * row; if (f >= 0) { o[at] = o[f]; o[at + 1] = o[f + 1]; } } } }
    const pal = lift(b, s + 32, deep ? 256 : 16), d = x0 - left; if (machine === 3 && deep && flags & 0x60) { const f = yjkDot((x, y) => o[y * row + x], flags & 0x20 ? pal : null); return draw(w, h, (x, y) => f(x + d, y)); }
    return draw(w, h, (x, y) => { x += d; const v = o[y * row + (deep ? x : x >> 1)]; return pal[deep ? v : x & 1 ? v & 15 : v >> 4]; }, 1, mode & 1 ? 2 : 1);
  },
  pi: b => {
    if (!tag(b, 'Pi')) throw new Error('not Pi'); let p = b.indexOf(0x1a); if (p < 0) throw new Error('no header'); p = b.indexOf(0, p) + 1; if (!p) throw new Error('no header'); const mode = b[p], n = b[p + 1], m = b[p + 2], planes = b[p + 3]; if (planes !== 4 && planes !== 8) throw new Error('bad depth'); p += 8; p += 2 + be16(b, p); const w = be16(b, p), h = be16(b, p + 2), nc = 1 << planes; p += 4; size(w, h);
    if (mode & 128) throw new Error('no palette'); const pal = lift(b, p, nc, (b, p) => rgb(b[p], b[p + 1], b[p + 2])); p += nc * 3; const bit = bitsOf(b, p), o = new Uint8Array(w * h + 8), near = Array.from({ length: nc }, (_, i) => Uint8Array.from({ length: nc }, (_, j) => i - j & nc - 1));
    const color = (prev: number) => { let i: number; if (bit(1)) i = bit(1); else { let k = 1; while (k < planes - 1 && bit(1)) k++; i = (1 << k) + bit(k); } const t = near[prev], c = t[i]; t.copyWithin(1, 0, i); t[0] = c; return c; };
    let at = 0, last = -1; const total = w * h; o[0] = color(0); o[1] = color(o[0]);
    // The picture starts as if the first pair filled two lines above it.
    const get = (i: number) => i >= 0 ? o[i] : o[(i % 2 + 2) % 2];
    while (at < total) {
      const p2 = bit(2), pos = p2 < 3 ? p2 : 3 + bit(1);
      if (pos === last) { do { const a = color(at ? o[at - 1] : 0); o[at] = a; o[at + 1] = color(a); at += 2; } while (bit(1) && at < total); last = -1; continue; }
      let k = 0; while (k < 24 && bit(1)) k++; const len = (k ? (1 << k) + bit(k) : 1) * 2, back = pos === 0 ? get(at - 1) === get(at - 2) ? 2 : 4 : pos === 1 ? w : pos === 2 ? w * 2 : pos === 3 ? w - 1 : w + 1;
      for (let i = 0; i < len && at < total; i++, at++) o[at] = get(at - back); last = pos;
    }
    return draw(w, h, (x, y) => pal[o[y * w + x]], 1, m && n / m >= 1.9 ? 2 : 1);
  },
  'pic-x68000': b => {
    if (!tag(b, 'PIC')) throw new Error('not PIC'); let p = b.indexOf(0x1a); if (p < 0) throw new Error('no header'); p = b.indexOf(0, p) + 1; if (!p) throw new Error('no header'); const type = b[p + 1], bits = be16(b, p + 2), w = be16(b, p + 4), h = be16(b, p + 6); p += 8; size(w, h); const va = (type & 15) === 1; if (![0, 1, 2, 15].includes(type & 15) || ![4, 8, 15, 16].includes(bits)) throw new Error('another PIC');
    if (type & 15 && !va) p += 6; const five = (v: number) => (v & 31) * 255 / 31; let pal: number[] | null = null; if (bits <= 8) { pal = Array.from({ length: 1 << bits }, (_, i) => { const v = be16(b, p + i * 2); return rgb(five(v >> 6), five(v >> 11), five(v >> 1)); }); p += 2 << bits; }
    const bit = bitsOf(b, p), o = new Int32Array(w * h).fill(-1), col = new Uint16Array(128), next = Uint8Array.from({ length: 128 }, (_, i) => i + 127 & 127), prev = Uint8Array.from({ length: 128 }, (_, i) => i + 1 & 127); let cp = 0;
    const color = () => { if (bits <= 8) return bit(bits); if (!bit(1)) { cp = prev[cp]; return col[cp] = bit(bits); } const i = bit(7); if (i !== cp) { next[prev[i]] = next[i]; prev[next[i]] = prev[i]; next[prev[cp]] = i; prev[i] = prev[cp]; prev[cp] = i; next[i] = cp; cp = i; } return col[i]; };
    const total = w * h; let at = -1, c = 0;
    while (at < total) {
      let a = 1; while (a < 24 && bit(1)) a++; let n = bit(a) + (1 << a) - 1; while (--n > 0) { if (++at >= total) break; if (o[at] >= 0) c = o[at]; o[at] = c; } if (++at >= total) break;
      c = color(); o[at] = c; if (bit(1)) { let q = at; for (;;) { const v = bit(2); if (v === 0) { if (!bit(1)) break; q += bit(1) ? 2 : -2; } else q += v === 1 ? -1 : v === 3 ? 1 : 0; q += w; if (q >= total) break; if (q >= 0) o[q] = c; } }
    }
    return draw(w, h, (x, y) => { const v = o[y * w + x]; if (v < 0) return 0; return pal ? pal[v] : va && bits === 16 ? rgb(five(v >> 5), (v >> 10) * 255 / 63, five(v)) : bits === 15 ? rgb(five(v >> 5), five(v >> 10), five(v)) : rgb(five(v >> 6), five(v >> 11), five(v >> 1)); });
  },
};
