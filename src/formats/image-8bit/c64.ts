import { draw, hex, mix, need, tag, unrle, type Decode, type Dot } from './pix.ts';
import type { Bytes } from '../../core/types.ts';
export const C64 = hex('000000 ffffff 813338 75cec8 8e3c97 56ac4d 2e2c9b edf171 8e5029 553800 c46c71 4a4a4a 7b7b7b a9ff9f 706deb b2b2b2');
type Bg = number | ((y: number) => number);

/** 320 dots, two colours in each 8 by 8 cell. With fli every line of the cell has its own colours. */
const hires = (b: Bytes, bmp: number, scr: number, fli = false): Dot => (x, y) => { const c = (y >> 3) * 40 + (x >> 3), s = b[scr + (fli ? (y & 7) * 1024 : 0) + c]; return C64[b[bmp + c * 8 + (y & 7)] >> 7 - (x & 7) & 1 ? s >> 4 : s & 15]; };
/** 160 double dots, four colours a cell: background, two from the screen, one from colour memory. */
const multi = (b: Bytes, bmp: number, scr: number, col: number, bg: Bg, fli = false, step = 1024): Dot => (x, y) => {
  if (x < 0) return C64[typeof bg === 'number' ? b[bg] & 15 : bg(y) & 15];
  const c = (y >> 3) * 40 + (x >> 3), v = b[bmp + c * 8 + (y & 7)] >> 6 - (x & 6) & 3, s = b[scr + (fli ? (y & 7) * step : 0) + c];
  return C64[(v === 0 ? (typeof bg === 'number' ? b[bg] : bg(y)) : v === 1 ? s >> 4 : v === 2 ? s : b[col + c]) & 15];
};
const pic = (d: Dot) => draw(320, 200, d);
// The video chip cannot set colours for the first three cells of a line in these modes, so nothing was drawn there.
const cut = (d: Dot) => draw(296, 200, (x, y) => d(x + 24, y));
const shift = (d: Dot, n = 1): Dot => (x, y) => d(x - n, y);
const H = (len: number, bmp: number, scr: number): Decode => b => { need(b, len); return pic(hires(b, bmp + 2, scr + 2)); };
const M = (len: number, bmp: number, scr: number, col: number, bg: number): Decode => b => { need(b, len); return pic(multi(b, bmp + 2, scr + 2, col + 2, bg < 0 ? () => 0 : bg + 2)); };
/** Load address kept, the rest unpacked. */
const un = (b: Bytes, at: number, esc: number, size: number, countFirst = false) => { const o = new Uint8Array(size + 2); o.set(unrle(b, at, esc, size, countFirst), 2); return o; };

const koala = M(10003, 0, 8000, 9000, 10000), doodle = H(9026, 1024, 0), draz = M(10050, 2048, 1024, 0, 10048);
export const c64: Record<string, Decode> = {
  koala: (b, i) => koala(b.length < 10000 ? un(b, 2, 0xfe, 10001) : b, i),
  'run-paint': koala, 'advanced-art-studio': M(10018, 0, 8000, 9016, 9001), 'art-studio': H(9002, 0, 8000),
  doodle: (b, i) => doodle(b.length < 9026 ? un(b, 2, 0xfe, 9216) : b, i),
  drazpaint: (b, i) => draz(tag(b, 'DRAZPAINT', 2) ? un(b, 16, b[15], 10049, true) : b, i),
  'hi-eddi': H(9194, 0, 8192), 'image-system-hires': H(9194, 0, 8192), 'image-system': M(10218, 1024, 9216, 0, 1024 + 8191), 'hi-pic': H(9002, 0, 8000),
  'interpaint-hires': H(9002, 0, 8000), interpaint: M(10003, 0, 8000, 9000, 10000), 'face-painter': M(10004, 0, 8000, 9000, 10001),
  'blazing-paddles': M(10242, 0, 0x2000, 0x2400, 0x1f80), 'artist-64': M(10242, 0, 0x2000, 0x2400, 0x27ff), 'rainbow-painter': M(10242, 1024, 0, 0x2400, -1),
  'cdu-paint': M(10277, 273, 8273, 9273, 10273), vidcom: b => { need(b, 10050); const bg = b[1002] & 15; for (let i = 0; i < 1000; i++) if ((b[2 + i] & 15) !== bg || (b[1026 + i] & 15) !== bg) return M(10050, 2048, 1024, 0, 1000)(b, null as never); return pic(hires(b, 2050, 1026)); }, saracen: M(10018, 1024, 0, 9216, 1008), 'micro-illustrator': M(10022, 0x7e4, 20, 0x3fc, -1),
  'c64-bitmap': b => { need(b, 8002); return pic((x, y) => C64[b[2 + (y >> 3) * 320 + (x & 0x1f8) + (y & 7)] >> 7 - (x & 7) & 1 ? 0 : 15]); },
  'centauri-logo': b => { need(b, 8002); const m = [0, 11, 12, 15]; return pic((x, y) => C64[m[b[2 + (y >> 3) * 320 + (x & 0x1f8) + (y & 7)] >> 6 - (x & 6) & 3]]); },
  'fli-graph': b => { const at = b[1] === 0x3b ? 258 : 2, bg = at === 258 ? (y: number) => b[2 + y] : () => 0; need(b, at + 0x2400 + 7800); return cut(multi(b, at + 0x2400, at + 0x400, at, bg, true)); },
  afli: b => { need(b, 0x2002 + 7800); return cut(hires(b, 0x2002, 2, true)); },
  'hires-fli-designer': b => { need(b, 0x2002 + 7800); return cut(hires(b, 2, 0x2002, true)); },
  cheese: b => { need(b, 20482); return pic(multi(b, 2, 0x4202, 0x4802, () => 0)); },
  drazlace: b => { if (tag(b, 'DRAZLACE', 2)) b = un(b, 16, b[15], 18240, true); need(b, 18242); const s = b[2 + 0x2742] & 1; const f = (o: number) => multi(b, o + 2, 1026, 2, 2 + 0x2740); return pic(mix(f(2048), shift(f(0x2800), s))); },
  'true-paint': b => { need(b, 19434); const f = (o: number, s: number) => multi(b, o + 2, s + 2, 0x4802, 1002); return pic(mix(f(0x400, 0), shift(f(0x2400, 0x4400)))); },
  gunpaint: b => { need(b, 33603); const bg = (y: number) => y < 177 ? b[2 + 0x3f4f + y] : b[2 + 0x47e8 + y - 177]; return cut(mix(multi(b, 0x2002, 2, 0x4002, bg, true), shift(multi(b, 0x6402, 0x4402, 0x4002, bg, true)))); },
  'pixel-perfect': b => { need(b, 33602); return cut(mix(multi(b, 0x2402, 0x402, 2, () => 0, true), shift(multi(b, 0x6402, 0x4402, 2, () => 0, true)))); },
  funpaint: b => {
    if (!tag(b, 'FUNPAINT', 2)) throw new Error('not FunPaint'); if (b[16]) { const o = new Uint8Array(33694); o.set(unrle(b, 18, b[17], 33676, true), 18); b = o; } need(b, 33676);
    const bg = (y: number) => y < 100 ? b[18 + 0x3f48 + y] : b[18 + 0x8328 + y - 100]; return cut(mix(multi(b, 0x2012, 18, 0x4012, bg, true), shift(multi(b, 18 + 0x63e8, 18 + 0x43e8, 0x4012, bg, true))));
  },
  bfli: b => { need(b, 33795); 
    // Two banks stacked. The chip counts cells to 1024 and wraps, so the second half starts at its cell 1000.
    return draw(296, 400, (x, y) => { x += 24; const n = (y >> 3) * 40 + (x >> 3), c = n & 1023, o = n < 1000 ? 1027 : 1027 + 0x4000, v = b[o + 0x2000 + c * 8 + (y & 7)] >> 6 - (x & 6) & 3, s = b[o + (y & 7) * 1024 + c]; return C64[v === 0 ? 0 : v === 1 ? s >> 4 : v === 2 ? s & 15 : b[3 + c] & 15]; }); },
  ffli: b => { need(b, 26115); const f = (s: number, bg: number) => multi(b, 3 + 0x2500, 3 + s, 3 + 0x100, y => b[3 + bg + y], true); return cut(mix(f(0x500, 0), f(0x4500, 0x6500))); },
  'flip-paint': b => { need(b, 18370); return cut(multi(b, 0x2882, 0x882, 0x482, y => b[2 + 0x380 + y], true)); },
  eci: b => { if (b.length < 32770) b = un(b, 3, b[2], 32768, true); const f = (o: number) => hires(b, o + 2, o + 0x2002, true); return cut(mix(f(0), f(0x4000))); },
  godot: b => {
    if (!tag(b, 'GOD0')) throw new Error('not GoDot'); const o = unrle(b, 4, 0xad, 32000, true), m = [0, 6, 9, 11, 2, 4, 8, 12, 14, 10, 5, 15, 3, 7, 13, 1];
    return pic((x, y) => { const v = o[((y >> 3) * 40 + (x >> 3)) * 32 + (y & 7) * 4 + ((x & 7) >> 1)]; return C64[m[x & 1 ? v & 15 : v >> 4]]; });
  },
  printfox: b => {
    const w = b[0] === 0x47 ? 80 : 40, h = b[0] === 0x47 ? 50 : 25; if (b[0] !== 0x47 && b[0] !== 0x42) throw new Error('another Printfox layout'); const o = new Uint8Array(w * h * 8); let n = 0, p = 1;
    while (p < b.length && n < o.length) { if (b[p] !== 0x9b) { o[n++] = b[p++]; continue; } const c = b[p + 1] | b[p + 2] << 8; o.fill(b[p + 3], n, n += c || 1); p += 4; }
    return draw(w * 8, h * 8, (x, y) => o[((y >> 3) * w + (x >> 3)) * 8 + (y & 7)] >> 7 - (x & 7) & 1 ? 0 : 0xffffff);
  },
  starpainter: b => { const w = b[0], h = b[1]; if (!w || !h || w * h * 8 + 2 > b.length) throw new Error('not StarPainter'); return draw(w * 8, h * 8, (x, y) => b[2 + ((y >> 3) * w + (x >> 3)) * 8 + (y & 7)] >> 7 - (x & 7) & 1 ? 0 : 0xffffff); },
};
