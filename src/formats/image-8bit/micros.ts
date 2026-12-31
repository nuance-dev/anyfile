import { beside, draw, hex, mix, need, tag, u16, unrle, type Decode, type Dot } from './pix.ts';
import type { Bytes } from '../../core/types.ts';
const W = 0xffffff;
/** One bit a dot, highest bit first. */
export const mono = (b: Bytes, at: number, row: number, on = W, off = 0): Dot => (x, y) => b[at + y * row + (x >> 3)] >> 7 - (x & 7) & 1 ? on : off;

/** Amstrad CPC. Gate array colours by their hardware number. */
const CPC = hex('7f7f7f 7f7f7f 00ff7f ffff7f 00007f ff007f 007f7f ff7f7f ff007f ffff7f ffff00 ffffff ff0000 ff00ff ff7f00 ff7fff 00007f 00ff7f 00ff00 00ffff 000000 0000ff 007f00 007fff 7f007f 7fff7f 7fff00 7fffff 7f0000 7f00ff 7f7f00 7f7fff');
/** AMSDOS puts 128 bytes with a checksum before a file. */
const amsdos = (b: Bytes) => { let s = 0; for (let i = 0; i < 67; i++) s += b[i]; return b.length > 128 && s && s === u16(b, 67) ? b.subarray(128) : b; };
const cpcPixel = (mode: number, v: number, x: number) => mode === 0 ? (v >>= x >> 2 & 1 ? 0 : 1, (v >> 6 & 1) | (v >> 2 & 1) << 1 | (v >> 4 & 1) << 2 | (v & 1) << 3) : mode === 1 ? (v >>= 3 - (x >> 1 & 3), (v >> 4 & 1) | (v & 1) << 1) : v >> 7 - (x & 7) & 1;
function mjh(b: Bytes): Bytes {
  if (!tag(b, 'MJH')) return b; const out = new Uint8Array(65536); let o = 0, p = 0;
  while (tag(b, 'MJH', p) && o < out.length) { const end = o + (u16(b, p + 3) || 65536); p += 5; while (o < end && p < b.length && o < out.length) { if (b[p] !== 1) out[o++] = b[p++]; else { const n = b[p + 1] || 256; out.fill(b[p + 2], o, o += n); p += 3; } } }
  return out.subarray(0, Math.min(o, out.length));
}
async function cpcPalette(i: Parameters<Decode>[1]): Promise<{ mode: number; ink: number[] } | null> { const f = await beside(i, 'pal'); if (!f) return null; const p = amsdos(f); if (p.length < 111 || p[0] > 2) return null; return { mode: p[0], ink: Array.from({ length: 16 }, (_, n) => CPC[p[3 + n * 12] & 31]) }; }
const FIRM = [4, 10, 19, 12, 11, 20, 21, 13, 6, 30, 31, 14, 7, 18, 10, 23].map(v => CPC[v]);

/** BBC Micro: rows of 8-byte cells. */
const bbc = (mode: number): Decode => b => {
  const deep = [1, 2, 4, 0, 1, 2][mode], half = mode > 3, w = (half ? 320 : 640) / deep, row = half ? 320 : 640, per = 8 / deep, C = [0, 0xff0000, 0x00ff00, 0xffff00, 0x0000ff, 0xff00ff, 0x00ffff, W], pal = deep === 1 ? [0, W] : deep === 2 ? [0, C[1], C[3], W] : [...C, ...C]; need(b, row * 32);
  return draw(w, 256, (x, y) => { const v = b[(y >> 3) * row + Math.floor(x / per) * 8 + (y & 7)] << x % per; return pal[deep === 1 ? v >> 7 & 1 : deep === 2 ? (v >> 7 & 1) << 1 | v >> 3 & 1 : (v >> 7 & 1) << 3 | (v >> 5 & 1) << 2 | (v >> 3 & 1) << 1 | v >> 1 & 1]; }, 640 / w, 2);
};
/** Tandy Color Computer: a machine code block, so five bytes of address first. */
const block = (b: Bytes) => { const at = b[0] === 0 && b.length > be(b, 1) + 4 ? 5 : 0; need(b, at + 6144); return at; }, be = (b: Bytes, p: number) => b[p] << 8 | b[p + 1];
const BK = [hex('000000 0000ff 00ff00 ff0000'), hex('000000 ffff00 ff00ff ff0000'), hex('000000 00ffff 0000ff ff00ff'), hex('000000 00ff00 00ffff ffff00'), hex('000000 ff00ff 00ffff ffffff'), hex('000000 ffffff ffffff ffffff'), [], [], [], [], [], hex('000000 00ffff ffff00 ff0000'), hex('000000 ff0000 00ff00 00ffff'), hex('000000 00ffff ffff00 ffffff'), hex('000000 ffff00 00ff00 ffffff'), hex('000000 00ffff 00ff00 ffffff')];
const bkColor = (b: Bytes, o: number, p: number[]): Dot => (x, y) => p[b[o + y * 64 + (x >> 2)] >> (x & 3) * 2 & 3], bkMono = (b: Bytes, o: number): Dot => (x, y) => b[o + y * 64 + (x >> 3)] >> (x & 7) & 1 ? W : 0;

export const micros: Record<string, Decode> = {
  'cpc-screen': async (b, i) => {
    b = amsdos(b); if (tag(b, 'MJH')) b = mjh(b); need(b, 16336); const p = await cpcPalette(i), mode = p?.mode ?? 1, ink = p?.ink ?? FIRM;
    return draw(640, 200, (x, y) => ink[cpcPixel(mode, b[(y >> 3) * 80 + (y & 7) * 2048 + (x >> 3)], x & 7)], 1, 2, { Mode: mode, Palette: p ? undefined : 'Not in this file, standard colors shown' });
  },
  'cpc-window': async (b, i) => cpcWindow(amsdos(b), await cpcPalette(i)),
  'cpc-palette': b => { const p = amsdos(b); need(p, 239); if (p[0] > 2) throw new Error('not a palette'); const n = [16, 4, 2][p[0]], across = n > 4 ? 4 : n; return draw(across * 40, n / across * 40, (x, y) => CPC[p[3 + (Math.floor(y / 40) * across + Math.floor(x / 40)) * 12] & 31], 2, 2, { Colors: n }); },
  'bbc-mode0': bbc(0), 'bbc-mode1': bbc(1), 'bbc-mode2': bbc(2), 'bbc-mode4': bbc(4), 'bbc-mode5': bbc(5),
  'trs80-hires': b => { need(b, 19200); return draw(640, 240, mono(b, 0, 80), 1, 2); },
  'coco-max': b => { const at = block(b); return draw(256, 192, mono(b, at, 32)); },
  'coco-p11': b => { need(b, 5 + 3072); const p = hex('00ff00 ffff00 0000ff ff0000'); return draw(128, 192, (x, y) => p[b[5 + (y >> 1) * 32 + (x >> 2)] >> 6 - (x & 3) * 2 & 3], 2, 1); },
  'oric-hires': b => {
    let p = 0; while (b[p] === 0x16) p++; if (!p || b[p] !== 0x24 || b[p + 7] !== 0xa0) throw new Error('not an Oric screen'); p = b.indexOf(0, p + 10) + 1; need(b, p + 7990);
    // Bytes without the two high bits change the colours from there on and show as a blank.
    const cell: number[] = []; for (let y = 0; y < 200; y++) { let ink = 7, paper = 0; for (let x = 0; x < 40; x++) { const v = b[p + y * 40 + x] ?? 64; if (!(v & 0x60)) { if (!(v & 0x18)) ink = v & 7; else if ((v & 0x18) === 0x10) paper = v & 7; } const flip = v & 128 ? 7 : 0; cell.push((v & 0x60 ? v & 63 : 0) << 6 | (ink ^ flip) << 3 | paper ^ flip); } }
    return draw(240, 200, (x, y) => { const c = cell[y * 40 + Math.floor(x / 6)], k = c >> 6 >> 5 - x % 6 & 1 ? c >> 3 & 7 : c & 7; return (k & 1 ? 0xff0000 : 0) | (k & 2 ? 0x00ff00 : 0) | (k & 4 ? 0xff : 0); });
  },
  'bk-screen': b => {
    const n = b.length; if (n === 16385 || n === 32770) { const p = BK[b[n - 1]]; if (!p?.length) throw new Error('unknown BK palette'); return draw(256, 256, n > 20000 ? mix(bkColor(b, 0, p), bkColor(b, 16384, BK[b[n - 2]] ?? p)) : bkColor(b, 0, p), 2, 2); }
    need(b, 16384); return draw(512, 256, n >= 32768 ? mix(bkMono(b, 0), bkMono(b, 16384)) : bkMono(b, 0), 1, 2);
  },
  ghg: b => { const w = u16(b, 0), h = b[2]; if (!w || !h) throw new Error('empty'); const n = w + 7 >> 3; need(b, 3 + n * h); return draw(w, h, mono(b, 3, n, 0, W)); },
};
function cpcWindow(b: Bytes, p: Awaited<ReturnType<typeof cpcPalette>>) {
  let bits = 0, h = 0; for (const k of [5, 4, 3]) { bits = u16(b, b.length - k + 1); h = b[b.length - k + 3]; if (b.length - k >= 0 && b[b.length - k] === 0 && bits > 7 && bits <= 640 && h > 0 && h <= 200) break; bits = 0; } if (!bits) throw new Error('no size');
  const row = bits + 7 >> 3, d = tag(b, 'MJH') ? mjh(b) : b.length >= row * h ? b : unrle(b, 0, 1, row * h, true), mode = p?.mode ?? 1, ink = p?.ink ?? FIRM; need(d, row * h);
  return draw(bits, h, (x, y) => ink[cpcPixel(mode, d[y * row + (x >> 3)], x & 7)], 1, 2, { Mode: mode, Palette: p ? undefined : 'Not in this file, standard colors shown' });
}
