import { draw, mix, need, rgb, tag, u16, type Decode, type Dot } from './pix.ts';
import { decodeText } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
export const ZX = Array.from({ length: 16 }, (_, i) => { const v = i > 7 ? 255 : 0xd8; return rgb(i & 2 ? v : 0, i & 4 ? v : 0, i & 1 ? v : 0); });
/** The screen's famous line order: thirds, then rows of characters, then lines. */
const at = (x: number, y: number) => (y & 0xc0) << 5 | (y & 7) << 8 | (y & 0x38) << 2 | x >> 3;
const bit = (b: Bytes, o: number, x: number, y: number) => b[o + at(x, y)] >> 7 - (x & 7) & 1;
const ink = (a: number, on: number | boolean) => ZX[(on ? a & 7 : a >> 3 & 7) | (a >> 3 & 8)];
/** rows: how many lines share one attribute. */
const zx = (b: Bytes, bmp: number, attr: number, rows = 8): Dot => (x, y) => ink(b[attr + Math.floor(y / rows) * 32 + (x >> 3)], bit(b, bmp, x, y));
const S = (n: number, rows: number): Decode => b => { need(b, n); return draw(256, 192, zx(b, 0, 6144, rows)); };
const grb = (v: number) => rgb((v >> 2 & 7) * 255 / 7, (v >> 5) * 255 / 7, [0, 109, 182, 255][v & 3]);
const timex = (b: Bytes, o: number, port: number): Dot => (x, y) => { const c = port >> 3 & 7; return ZX[8 + (bit(b, o + (x & 8 ? 6144 : 0), x >> 4 << 3 | x & 7, y) ? c : 7 - c)]; };
const chess = (b: Bytes, o: number): Dot => (x, y) => ink(b[o + (y >> 3) * 32 + (x >> 3)], (x ^ y) & 1);
/** Border colours come two to a byte, 8 dots each: 64 lines above, 192 beside, 48 below. */
const border = (b: Bytes, o: number, inner: Dot): Dot => (x, y) => { const side = y >= 64 && y < 256; if (side && x >= 64 && x < 320) return inner(x - 64, y - 64); const cx = side && x >= 320 ? x - 256 : x, v = b[o + (y < 64 ? y * 24 : side ? 1536 + (y - 64) * 8 : 3072 + (y - 256) * 24) + (cx >> 4)]; return ZX[v >> (x & 8 ? 3 : 0) & 7]; };

const sam = (v: number) => rgb(((v >> 5 & 1) * 4 + (v >> 1 & 1) * 2 + (v >> 3 & 1)) * 255 / 7, ((v >> 6 & 1) * 4 + (v >> 2 & 1) * 2 + (v >> 3 & 1)) * 255 / 7, ((v >> 4 & 1) * 4 + (v & 1) * 2 + (v >> 3 & 1)) * 255 / 7);
/** Sixteen colours that may change on the way down the screen: line, entry, colour, second colour. */
function clut(b: Bytes, o: number) {
  const now = Array.from(b.subarray(o, o + 16)), rows: number[][] = [], ev: number[][] = []; if (now.length < 16) throw new Error('cut short');
  if (b.length >= o + 40) for (let p = o + 40; p + 4 <= b.length && b[p] < 192; p += 4) ev.push([b[p], b[p + 1] & 15, b[p + 2]]);
  for (let y = 0; y < 192; y++) { rows.push(now.map(sam)); for (const e of ev) if (e[0] === y) now[e[1]] = e[2]; } return rows;
}
const SAM: ((b: Bytes, o: number, p: number[][]) => Dot)[] = [
  (b, o, p) => (x, y) => { const a = b[o + 6144 + (y >> 3) * 32 + (x >> 3)]; return p[y][(bit(b, o, x, y) ? a & 7 : a >> 3 & 7) | a >> 3 & 8]; },
  (b, o, p) => (x, y) => { const i = y * 32 + (x >> 3), a = b[o + 8192 + i]; return p[y][(b[o + i] >> 7 - (x & 7) & 1 ? a & 7 : a >> 3 & 7) | a >> 3 & 8]; },
  (b, o, p) => (x, y) => p[y][[0, 2, 1, 3][b[o + y * 128 + (x >> 2)] >> 6 - (x & 3) * 2 & 3]],
  (b, o, p) => (x, y) => { const v = b[o + y * 128 + (x >> 1)]; return p[y][x & 1 ? v & 15 : v >> 4]; },
];
const samSize = [6912, 14336, 24576, 24576], samPic = (m: number): Decode => b => { need(b, samSize[m] + 16); return draw(m === 2 ? 512 : 256, 192, SAM[m](b, 0, clut(b, samSize[m])), 1, m === 2 ? 2 : 1); };

export const sinclair: Record<string, Decode> = {
  'zx-screen': S(6912, 8), 'zx-ifl': S(9216, 2), 'zx-multicolor': S(12288, 1),
  'zx-mono': b => { need(b, 6144); return draw(256, 192, (x, y) => bit(b, 0, x, y) ? 0 : ZX[7]); },
  'zx-ulaplus': b => { need(b, 6976); const p = Array.from(b.subarray(6912, 6976), grb); return draw(256, 192, (x, y) => { const a = b[6144 + (y >> 3) * 32 + (x >> 3)]; return p[(a >> 6) * 16 + (bit(b, 0, x, y) ? a & 7 : 8 + (a >> 3 & 7))]; }); },
  'timex-color': b => { need(b, 12288); return draw(256, 192, (x, y) => ink(b[6144 + at(x, y)], bit(b, 0, x, y))); },
  'timex-hires': b => { need(b, 12289); return draw(512, 192, timex(b, 0, b[12288]), 1, 2); },
  'timex-gigascreen': b => { need(b, 24578); return draw(512, 192, mix(timex(b, 0, b[12288]), timex(b, 12289, b[24577])), 1, 2); },
  'zx-gigascreen': b => { need(b, 13824); return draw(256, 192, mix(zx(b, 0, 6144), zx(b, 6912, 13056))); },
  'zx-multiartist': b => { const r = b[4]; if (!tag(b, 'MGH') || ![2, 4, 8].includes(r)) throw new Error('another MultiArtist mode'); const n = 6144 / r; need(b, 256 + 12288 + n * 2); return draw(256, 192, mix(zx(b, 256, 12544, r), zx(b, 6400, 12544 + n, r))); },
  'zx-tricolor': b => { need(b, 18432); return draw(256, 192, (x, y) => rgb(bit(b, 0, x, y) * 255, bit(b, 6144, x, y) * 255, bit(b, 12288, x, y) * 255)); },
  'zx-border': b => { need(b, 11136); return draw(384, 304, border(b, 6912, zx(b, 0, 6144))); },
  'zx-bmc4': b => { need(b, 11904); return draw(384, 304, border(b, 7680, (x, y) => ink(b[(y & 4 ? 6912 : 6144) + (y >> 3) * 32 + (x >> 3)], bit(b, 0, x, y)))); },
  'zx-chr': b => { const w = b[4], h = b[5], m = b[6]; if (!tag(b, 'chr$') || m !== 9 && m !== 18) throw new Error('not CHR$'); need(b, 7 + w * h * m); const f = (o: number): Dot => (x, y) => { const c = 7 + ((y >> 3) * w + (x >> 3)) * m + o; return ink(b[c + 8], b[c + (y & 7)] >> 7 - (x & 7) & 1); }; return draw(w * 8, h * 8, m === 9 ? f(0) : mix(f(0), f(9))); },
  'zx-attributes': b => { need(b, 768); return draw(256, 192, chess(b, 0)); },
  'zx-stellar': b => { need(b, 3072); return draw(64, 48, (x, y) => mix(() => ink(b[y * 64 + x], 1), () => ink(b[y * 64 + x], 0))(0, 0), 4, 4); },
  'zx-hobeta': b => { need(b, 17 + 6912); return draw(256, 192, zx(b, 17, 17 + 6144)); },
  'zx-next': b => { need(b, 49664); return draw(256, 192, (x, y) => { const i = b[512 + y * 256 + x], v = b[i * 2]; return rgb((v >> 5) * 255 / 7, (v >> 2 & 7) * 255 / 7, ((v & 3) << 1 | b[i * 2 + 1] & 1) * 255 / 7); }); },
  radastan: b => { need(b, 6160); return draw(128, 96, (x, y) => { const v = b[y * 64 + (x >> 1)]; return grb(b[6144 + (x & 1 ? v & 15 : v >> 4)]); }, 2, 2); },
  sxg: b => {
    if (!tag(b, 'SXG', 1)) throw new Error('not SXG'); if (b[6]) throw new Error('packed SXG'); const w = u16(b, 8), h = u16(b, 10), pal = 14 + u16(b, 12), pix = 16 + u16(b, 14), deep = b[7] === 2, n = deep ? w : w + 1 >> 1; need(b, pix + n * h);
    const c = (i: number) => { const v = pal + i * 2 < pix ? u16(b, pal + i * 2) : 0, t = (s: number) => v & 0x8000 ? (v >> s & 31) * 255 / 31 : Math.min(24, v >> s & 31) * 255 / 24; return rgb(t(10), t(5), t(0)); }, p = Array.from({ length: 256 }, (_, i) => c(i));
    return draw(w, h, (x, y) => { const v = b[pix + y * n + (deep ? x : x >> 1)]; return p[deep ? v : x & 1 ? v & 15 : v >> 4]; });
  },
  zxp: b => {
    const l = decodeText(b).split(/\r?\n/); if (!/^ZX-Paintbrush/.test(l[0])) throw new Error('not ZX-Paintbrush'); const rows: string[] = []; let i = 1; while (i < l.length && !l[i].trim()) i++; while (i < l.length && /^[01]+$/.test(l[i].trim())) rows.push(l[i++].trim()); while (i < l.length && !l[i].trim()) i++;
    const attr = l.slice(i).filter(s => /^[\da-f]{2}( |$)/i.test(s)).map(s => s.trim().split(/\s+/).map(v => parseInt(v, 16))), w = rows[0]?.length ?? 0, h = rows.length, tall = attr.length ? Math.max(1, Math.round(h / attr.length)) : 0;
    return draw(w, h, (x, y) => tall ? ink(attr[Math.floor(y / tall)]?.[x >> 3] ?? 56, rows[y][x] === '1') : rows[y][x] === '1' ? 0 : ZX[7]);
  },
  'sam-mode1': samPic(0), 'sam-mode2': samPic(1), 'sam-mode3': samPic(2), 'sam-mode4': samPic(3),
  'sam-interlace': b => { need(b, 49184); const n = b.length >> 1, f = [0, n].map(o => { const s = b.subarray(o, o + n); return SAM[3](s, 0, clut(s, 24576)); }); return draw(256, 384, (x, y) => f[y & 1](x, y >> 1), 2, 1); },
  'sam-ssx': b => { const m = samSize.findIndex((n, i) => b.length === n + (i === 2 ? 4 : 16)); if (b.length === 98304) return draw(512, 192, (x, y) => sam(b[y * 512 + x]), 1, 2); if (b.length === 12304) { const p = Array.from(b.subarray(12288), sam); return draw(256, 192, (x, y) => { const i = y * 32 + (x >> 3), a = b[6144 + i]; return p[(b[i] >> 7 - (x & 7) & 1 ? a & 7 : a >> 3 & 7) | a >> 3 & 8]; }); } if (m < 0) throw new Error('not SSX'); const p = Array.from(b.subarray(samSize[m]), sam); return draw(m === 2 ? 512 : 256, 192, SAM[m](b, 0, Array(192).fill(p)), 1, m === 2 ? 2 : 1); },
};
