import { concat } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { area, canvas, flip, w16, type Img } from './px.ts';

const h = (s: string) => Uint8Array.from(s.match(/../g)!, x => parseInt(x, 16));
/** The Huffman tables everybody used, for files that left them out. */
export const DHT = h('ffc401a20000010501010101010100000000000000000102030405060708090a0b0100030101010101010101010000000000000102030405060708090a0b100002010303020403050504040000017d01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa1100020102040403040705040400010277000102031104052131061241510761711322328108144291a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa');
/** The standard quantisers, in the zigzag order files use. */
export const QT = [h('100b0c0e0c0a100e0d0e1211101318281a181616183123251d283a333d3c3933383740485c4e404457453738506d51575f626768673e4d71797064785c656763'), h('1112121815182f1a1a2f634238426363636363636363636363636363636363636363636363636363636363636363636363636363636363636363636363636363'.slice(0, 128))];

export function markers(b: Bytes): { m: number; at: number; n: number }[] { const o: { m: number; at: number; n: number }[] = []; let p = 2; while (p + 4 <= b.length) { if (b[p] !== 0xff) break; const m = b[p + 1]; if (m === 0xff) { p++; continue; } if (m === 0xd9) break; const n = m >= 0xd0 && m <= 0xd8 || m === 1 ? 0 : w16(b, p + 2); o.push({ m, at: p, n: n + 2 }); if (m === 0xda) break; p += n + 2; } return o; }
/** Pixels of a baseline or progressive JPEG. raw leaves the colour as stored. */
export async function jpeg(b: Bytes, opt: { raw?: boolean; ycc?: boolean } = {}): Promise<Img> {
  const l = markers(b), sof = l.find(x => x.m >= 0xc0 && x.m <= 0xc2); if (!sof) throw new Error('not a JPEG inside'); area(w16(b, sof.at + 7), w16(b, sof.at + 5)); if (!l.some(x => x.m === 0xc4)) { const s = l.find(x => x.m === 0xda); if (!s) throw new Error('cut off'); b = concat([b.subarray(0, s.at), DHT, b.subarray(s.at)]); }
  const J = await import('jpeg-js') as unknown as { decode?: Dec; default?: { decode: Dec } }, d = (J.decode ?? J.default!.decode)(b, { useTArray: true, formatAsRGBA: true, tolerantDecoding: true, maxMemoryUsageInMB: 1500, maxResolutionInMP: 160, ...(opt.raw ? { colorTransform: false } : opt.ycc ? { colorTransform: true } : {}) }); return { w: d.width, h: d.height, rgba: new Uint8Array(d.data.buffer, d.data.byteOffset, d.data.byteLength) };
}
type Dec = (b: Bytes, o: Record<string, unknown>) => { width: number; height: number; data: Uint8Array };

/** The eight ways a camera can be held, as EXIF counts them. */
export function turn(i: Img, o: number): Img {
  if (o < 2 || o > 8) return i; if (o === 4) return flip(i); const { w, h } = i, r = canvas(o > 4 ? h : w, o > 4 ? w : h), s = new Uint32Array(i.rgba.buffer, i.rgba.byteOffset, w * h), d = new Uint32Array(r.rgba.buffer);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [X, Y] = o === 2 ? [w - 1 - x, y] : o === 3 ? [w - 1 - x, h - 1 - y] : o === 5 ? [y, x] : o === 6 ? [h - 1 - y, x] : o === 7 ? [h - 1 - y, w - 1 - x] : [y, w - 1 - x]; d[Y * r.w + X] = s[y * w + x]; } return r;
}

const ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63], COS = Float32Array.from({ length: 64 }, (_, i) => Math.cos(((i >> 3) * 2 + 1) * (i & 7) * Math.PI / 16) * ((i & 7) ? .5 : Math.SQRT1_2 / 2));
/** The channels of a baseline JPEG, untouched, for pictures with more than colour in them. */
export function channels(b: Bytes): { w: number; h: number; c: Uint8Array[] } {
  const q: Uint16Array[] = [], huff: { len: Uint8Array; val: Uint8Array }[] = [], comp: { id: number; h: number; v: number; q: number; dc: number; ac: number; pred: number; W: number; o: Uint8Array }[] = []; let w = 0, H = 0, every = 0, hm = 1, vm = 1, p = 0;
  for (const k of markers(b)) {
    const e = k.at + k.n; let a = k.at + 4;
    if (k.m === 0xdb) while (a < e) { const t = b[a++], u = new Uint16Array(64); for (let i = 0; i < 64; i++) { u[ZZ[i]] = t >> 4 ? w16(b, a) : b[a]; a += t >> 4 ? 2 : 1; } q[t & 15] = u; }
    else if (k.m === 0xc4) while (a + 17 <= e) { const t = b[a++], len = new Uint8Array(65536), val = new Uint8Array(65536); let s = a + 16, code = 0; for (let n = 1; n <= 16; n++) { for (let i = 0; i < b[a + n - 1]; i++, s++) { const z = 1 << 16 - n; len.fill(n, code, code + z); val.fill(b[s], code, code + z); code += z; } } huff[t] = { len, val }; a = s; }
    else if (k.m === 0xdd) every = w16(b, a);
    else if (k.m === 0xc0 || k.m === 0xc1) { H = w16(b, a + 1); w = w16(b, a + 3); area(w, H); const n = b[a + 5]; for (let i = 0; i < n; i++) comp.push({ id: b[a + 6 + i * 3], h: b[a + 7 + i * 3] >> 4 || 1, v: b[a + 7 + i * 3] & 15 || 1, q: b[a + 8 + i * 3], dc: 0, ac: 0, pred: 0, W: 0, o: new Uint8Array(0) }); hm = Math.max(...comp.map(c => c.h)); vm = Math.max(...comp.map(c => c.v)); }
    else if (k.m === 0xc2) throw new Error('progressive'); else if (k.m === 0xda) { for (let i = 0; i < b[a]; i++) { const c = comp.find(x => x.id === b[a + 1 + i * 2]); if (c) { c.dc = b[a + 2 + i * 2] >> 4; c.ac = 16 + (b[a + 2 + i * 2] & 15); } } p = e; }
  }
  if (!w || !p) throw new Error('not a JPEG inside'); const mw = Math.ceil(w / 8 / hm), mh = Math.ceil(H / 8 / vm); for (const c of comp) { c.W = mw * c.h * 8; c.o = new Uint8Array(c.W * mh * c.v * 8); if (!q[c.q] || !huff[c.dc] || !huff[c.ac]) throw new Error('its tables are missing'); }
  let acc = 0, have = 0, dry = 0; const fill = () => { while (have <= 16) { let v = 0; if (p < b.length && !(b[p] === 0xff && b[p + 1])) { v = b[p]; p += v === 0xff ? 2 : 1; } else dry++; acc = (acc << 8 | v) & 0xffffff; have += 8; } }, get = (n: number) => { if (!n) return 0; fill(); have -= n; return acc >> have & (1 << n) - 1; }, sym = (t: { len: Uint8Array; val: Uint8Array }) => { fill(); const c = acc >> have - 16 & 65535; have -= t.len[c] || 16; return t.val[c]; }, ext = (n: number) => { const v = get(n); return n && v < 1 << n - 1 ? v - (1 << n) + 1 : v; };
  const f = new Float32Array(64), g = new Float32Array(64);
  for (let m = 0; m < mw * mh && dry < 64; m++) {
    if (every && m && m % every === 0) { have = acc = 0; while (p + 1 < b.length && !(b[p] === 0xff && b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7)) p++; p += 2; for (const c of comp) c.pred = 0; }
    for (const c of comp) for (let y = 0; y < c.v; y++) for (let x = 0; x < c.h; x++) {
      f.fill(0); const t = q[c.q]; c.pred += ext(sym(huff[c.dc]) & 15); f[0] = c.pred * t[0]; for (let i = 1; i < 64; i++) { const s = sym(huff[c.ac]); if (!(s & 15)) { if (s !== 0xf0) break; i += 15; continue; } i += s >> 4; const v = ext(s & 15); if (i < 64) f[ZZ[i]] = v * t[ZZ[i]]; }
      for (let r = 0; r < 8; r++) for (let i = 0; i < 8; i++) { let s = 0; for (let k = 0; k < 8; k++) s += f[r * 8 + k] * COS[i * 8 + k]; g[r * 8 + i] = s; }
      const base = (Math.floor(m / mw) * c.v + y) * 8 * c.W + (m % mw * c.h + x) * 8; for (let i = 0; i < 8; i++) for (let r = 0; r < 8; r++) { let s = 128.5; for (let k = 0; k < 8; k++) s += g[k * 8 + i] * COS[r * 8 + k]; c.o[base + r * c.W + i] = s < 0 ? 0 : s > 255 ? 255 : s; }
    }
  }
  return { w, h: H, c: comp.map(c => { const o = new Uint8Array(w * H); for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) o[y * w + x] = c.o[Math.floor(y * c.v / vm) * c.W + Math.floor(x * c.h / hm)]; return o; }) };
}
