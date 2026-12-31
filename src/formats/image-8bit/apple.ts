import { draw, hex, need, rgb, tag, u16, type Decode, type Dot, type Pic } from './pix.ts';
import { concat } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
const row = (y: number) => (y & 7) << 10 | (y & 0x38) << 4 | (y >> 6) * 40;
/** The sixteen colours a pattern of four dots makes on an American TV. */
const LO = hex('000000 dd0033 000099 dd22dd 007722 555555 2222ff 66aaff 885500 ff6600 aaaaaa ff9988 11dd00 ffff00 44ff99 ffffff');
const VIOLET = 0xff44fd, GREEN = 0x14f53c, BLUE = 0x14cffd, ORANGE = 0xff6a3c;
const ii = (b: Bytes, o: number, i: number) => rgb((b[o + i * 2 + 1] & 15) * 17, (b[o + i * 2] >> 4) * 17, (b[o + i * 2] & 15) * 17);
/** Super Hi-Res: per line a mode byte that picks one of sixteen palettes and 320 or 640 dots. */
function shr(pix: Bytes, h: number, n: number, mode: (y: number) => number, color: (pal: number, i: number) => number, w320 = n * 2): Pic {
  let wide = false; for (let y = 0; y < h; y++) if (mode(y) & 128) wide = true;
  const lo = (y: number, x: number) => { const v = pix[y * n + (x >> 1)]; return color(mode(y) & 15, x & 1 ? v & 15 : v >> 4); };
  if (!wide) return draw(w320, h, (x, y) => lo(y, x));
  return draw(w320 * 2, h, (x, y) => { if (!(mode(y) & 128)) return lo(y, x >> 1); return color(mode(y) & 15, [8, 12, 0, 4][x & 3] + (pix[y * n + (x >> 2)] >> 6 - (x & 3) * 2 & 3)); }, 1, 2);
}
const raw = (b: Bytes): Pic => { need(b, 32768); return shr(b, 200, 160, y => b[32000 + y], (p, i) => ii(b, 32256 + p * 32, i)); };
/** PackBytes, from the Apple IIgs toolbox. */
export function packbytes(b: Bytes, p: number, size: number): Uint8Array {
  const out = new Uint8Array(size); let o = 0;
  while (o < size && p < b.length) { const c = b[p++], n = (c & 63) + 1, k = c >> 6; if (k === 0) { out.set(b.subarray(p, p + Math.min(n, size - o)), o); p += n; o += n; } else if (k === 1) { out.fill(b[p++], o, o += n); } else if (k === 2) { for (let i = 0; i < n * 4 && o < size; i++) out[o++] = b[p + (i & 3)]; p += 4; } else out.fill(b[p++], o, o += n * 4); }
  return out;
}
export const apple: Record<string, Decode> = {
  'apple-hires': b => {
    need(b, 8184); const on = (x: number, y: number) => x >= 0 && x < 280 ? b[row(y) + Math.floor(x / 7)] >> x % 7 & 1 : 0;
    return draw(280, 192, (x, y) => { const c = on(x, y), l = on(x - 1, y), r = on(x + 1, y), hi = b[row(y) + Math.floor(x / 7)] & 128; if (c && (l || r)) return 0xffffff; const odd = c ? x & 1 : x + 1 & 1; if (!c && !(l && r)) return 0; if (!c && (on(x - 2, y) || on(x + 2, y))) return 0; return hi ? odd ? ORANGE : BLUE : odd ? GREEN : VIOLET; });
  },
  'apple-double': b => {
    need(b, 16384); const dot = (x: number, y: number) => { if (x < 0 || x >= 560) return 0; const c = Math.floor(x / 7); return b[(c & 1 ? 8192 : 0) + row(y) + (c >> 1)] >> x % 7 & 1; };
    return draw(560, 192, (x, y) => { const q = x & ~3; return LO[dot(q, y) << 1 | dot(q + 1, y) << 2 | dot(q + 2, y) << 3 | dot(q + 3, y)]; }, 1, 2);
  },
  'apple-super': raw,
  'apple-3200': b => {
    if (tag(b, '\xc1\xd0\xd0\0')) { const h = 200, pal = 4; const o = packbytes(b, pal + 6400, 32000); return draw(320, h, (x, y) => { const v = o[y * 160 + (x >> 1)]; return ii(b, pal + y * 32, 15 - (x & 1 ? v & 15 : v >> 4)); }); }
    need(b, 38400); return draw(320, 200, (x, y) => { const v = b[y * 160 + (x >> 1)]; return ii(b, 32000 + y * 32, 15 - (x & 1 ? v & 15 : v >> 4)); });
  },
  'apple-paintworks': b => { need(b, 0x222); const o = packbytes(b, 0x222, 160 * 396); let h = 396; while (h > 200 && o.subarray((h - 1) * 160, h * 160).every(v => v === o[63359])) h--; return draw(320, h, (x, y) => { const v = o[y * 160 + (x >> 1)]; return ii(b, 0, x & 1 ? v & 15 : v >> 4); }); },
  'apple-preferred': b => {
    let p = 0, main: Pic | null = null, multi: Bytes | null = null; const parts: [number, number][] = [];
    while (p + 5 <= b.length) { const len = u16(b, p) | u16(b, p + 2) << 16, n = b[p + 4], name = String.fromCharCode(...b.subarray(p + 5, p + 5 + n)); if (len < 5 || !n) break; if (name === 'MAIN') parts.push([p + 5 + n, p + len]); if (name === 'MULTIPAL') multi = b.subarray(p + 5 + n, p + len); p += len; }
    if (!parts.length) throw new Error('no picture'); let o = parts[0][0]; const base = u16(b, o), w = u16(b, o + 2), np = u16(b, o + 4); o += 6; const pal = o; o += np * 32; const h = u16(b, o); o += 2; if (!w || !h || w > 2048 || h > 2048 || np > 16) throw new Error('bad size'); need(b, o + h * 4);
    const wide = base & 128, n = wide ? w + 3 >> 2 : w + 1 >> 1, dir = o; o += h * 4; const rows: Uint8Array[] = []; for (let y = 0; y < h; y++) { const len = u16(b, dir + y * 4); rows.push(packbytes(b.subarray(0, Math.min(b.length, o + len)), o, n)); o += len; }
    if (multi && u16(multi, 0) >= h) { const m = multi; main = draw(w, h, (x, y) => { const v = rows[y][x >> 1]; return ii(m, 2 + y * 32, x & 1 ? v & 15 : v >> 4); }); return main; }
    return shr(concat(rows), h, n, y => u16(b, dir + y * 4 + 2) & 255, (q, i) => ii(b, pal + Math.min(q, np - 1) * 32, i), wide ? w >> 1 : w);
  },
  'print-shop-gs': b => { need(b, 1716); const n = 11; const f: Dot = (x, y) => { const bit = (k: number) => b[k * 572 + y * n + (x >> 3)] >> 7 - (x & 7) & 1; return rgb(bit(1) ? 0 : 255, bit(2) ? 0 : 255, bit(0) ? 0 : 255); }; return draw(88, 52, f, 4, 4); },
};
