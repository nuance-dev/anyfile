import { be16, draw, hex, mix, need, tag, u16, type Decode, type Dot } from './pix.ts';
import { C64 } from './c64.ts';
/** VIC-20 */
const VIC = hex('000000 ffffff 772d26 85d4dc a85fb4 559e4a 42348b bdcc71 a8734a e9b287 b66862 c5ffff e99df5 92df87 7e70ca ffffb0');
/** Plus/4: sixteen hues in eight brightnesses, worked out from the signal the TED chip sends. */
const TED = (() => {
  const L = [0, .07, .13, .2, .37, .5, .72, 1], A = [-1, -1, 103, 283, 53, 241, 347, 167, 129, 148, 195, 83, 265, 323, 355, 213], c = (v: number) => Math.round(255 * Math.max(0, Math.min(1, v)));
  return Array.from({ length: 128 }, (_, i) => { const h = i & 15, y = .12 + .88 * L[i >> 4], s = h < 2 ? 0 : .19, a = A[h] * Math.PI / 180, u = s * Math.cos(a), v = s * Math.sin(a); return h === 0 ? 0 : c(y + 1.14 * v) << 16 | c(y - .396 * u - .581 * v) << 8 | c(y + 2.03 * u); });
})();
const vic = (bmp: number, col: number, reg: number, aux: number, packed = false): Decode => b => {
  need(b, bmp + 3840 + (packed ? 120 : 240)); const bg = b[reg] >> 4, edge = b[reg] & 7, extra = aux < 0 ? 0 : b[aux] >> 4;
  return draw(160, 192, (x, y) => { const v = b[bmp + (x >> 3) * 192 + y], n = (y >> 4) * 20 + (x >> 3), c = packed ? b[col + (n >> 1)] >> (n & 1) * 4 & 15 : b[col + n] & 15; if (c < 8) return VIC[v >> 7 - (x & 7) & 1 ? c : bg]; const p = v >> 6 - (x & 6) & 3; return VIC[p === 0 ? bg : p === 1 ? edge : p === 2 ? c & 7 : extra]; }, 3, 2);
};
export const commodore: Record<string, Decode> = {
  minipaint: vic(17, 3857, 16, 15, true), 'best-paint': vic(2, 3842, 4082, -1),
  'plus4-botticelli': b => {
    need(b, 10050); const m = tag(b, 'MULT', 1020), bg = b[2 + 1023], b2 = b[2 + 1022];
    return draw(320, 200, (x, y) => { const c = (y >> 3) * 40 + (x >> 3), v = b[2050 + c * 8 + (y & 7)], l = b[2 + c], h = b[1026 + c], fg = (l & 7) << 4 | h >> 4, back = (l >> 4 & 7) << 4 | h & 15; if (!m) return TED[v >> 7 - (x & 7) & 1 ? fg : back]; const p = v >> 6 - (x & 6) & 3; return TED[(p === 0 ? bg : p === 1 ? fg : p === 2 ? back : b2) & 127]; });
  },
  'ihe-interlace': b => { need(b, 16194); const f = (o: number): Dot => (x, y) => b[2 + o + (y >> 3) * 320 + (x & 0x1f8) + (y & 7)] >> 7 - (x & 7) & 1 ? 0 : 0xffffff; return draw(320, 200, mix(f(0), f(8192))); },
  vbm: b => {
    if (!tag(b, 'BM') || b[2] !== 0xcb && b[2] !== 0x82) throw new Error('not VBM'); if (b[3] !== 2) throw new Error('packed VBM'); const w = be16(b, 4), h = be16(b, 6), n = w + 7 >> 3; need(b, 8 + n * h); return draw(w, h, (x, y) => b[8 + y * n + (x >> 3)] >> 7 - (x & 7) & 1 ? 0 : 0xffffff, 1, w === 640 && h <= 200 ? 2 : 1);
  },
  charpad: b => {
    if (!tag(b, 'CTM') || b[3] !== 5) throw new Error('another CharPad version'); const byChar = b[8] === 2, byTile = b[8] === 1, multi = b[9] & 4, tiles = b[9] & 1, nc = u16(b, 10) + 1, nt = u16(b, 12) + 1, tw = tiles ? b[14] : 1, th = tiles ? b[15] : 1, mw = u16(b, 16), mh = u16(b, 18), chars = 20, attr = chars + nc * 8, tile = attr + nc, tcol = tile + (tiles ? nt * tw * th * 2 : 0), map = tcol + (tiles && byTile ? nt : 0);
    if (!tw || !th) throw new Error('bad tiles'); need(b, map + mw * mh * 2);
    return draw(mw * tw * 8, mh * th * 8, (x, y) => { const cx = x >> 3, cy = y >> 3, t = u16(b, map + (Math.floor(cy / th) * mw + Math.floor(cx / tw)) * 2), c = tiles ? u16(b, tile + (t * tw * th + (cy % th) * tw + cx % tw) * 2) : t, a = byChar ? b[attr + c] & 15 : byTile && tiles ? b[tcol + t] & 15 : b[7] & 15, d = b[chars + c * 8 + (y & 7)]; if (!multi || a < 8) return C64[(d >> 7 - (x & 7) & 1 ? a : b[4]) & 15]; const p = d >> 6 - (x & 6) & 3; return C64[(p === 0 ? b[4] : p === 1 ? b[5] : p === 2 ? b[6] : a & 7) & 15]; });
  },
};
