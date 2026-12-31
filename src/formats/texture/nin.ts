import { Reader, ascii } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { colours, decode, enough, indexed, px, size, type Px } from './pix.ts';
import { cross, packed, sheet, show } from './lay.ts';
import { morton, rows, tegra, tegraHeight, xenos } from './tile.ts';

const x4 = (v: number) => v * 17, x5 = (v: number) => v << 3 | v >> 2, x3 = (v: number) => v << 5 | v << 2 | v >> 1;
type Put = (a: Uint8ClampedArray, t: number, v: number) => void;
const ia8: Put = (a, t, v) => { a[t] = a[t + 1] = a[t + 2] = v & 255; a[t + 3] = v >> 8; }, r565: Put = (a, t, v) => { a[t] = x5(v >> 11); a[t + 1] = (v >> 5 & 63) * 255 / 63; a[t + 2] = x5(v & 31); a[t + 3] = 255; };
const r5a3: Put = (a, t, v) => { if (v & 0x8000) { a[t] = x5(v >> 10 & 31); a[t + 1] = x5(v >> 5 & 31); a[t + 2] = x5(v & 31); a[t + 3] = 255; } else { a[t] = x4(v >> 8 & 15); a[t + 1] = x4(v >> 4 & 15); a[t + 2] = x4(v & 15); a[t + 3] = x3(v >> 12); } };
const clut = (d: Bytes, n: number, kind: number) => { const o = new Uint8ClampedArray(65536); n = Math.min(n, 16384, d.length >> 1); for (let i = 0; i < n; i++) [ia8, r565, r5a3][kind]?.(o, i * 4, d[i * 2] << 8 | d[i * 2 + 1]); return o; };
const GX: Record<number, [number, number, number]> = { 0: [8, 8, 32], 1: [8, 4, 32], 2: [8, 4, 32], 3: [4, 4, 32], 4: [4, 4, 32], 5: [4, 4, 32], 6: [4, 4, 64], 8: [8, 8, 32], 9: [8, 4, 32], 10: [4, 4, 32], 14: [8, 8, 32] };
/** GameCube and Wii pictures: small tiles, big-endian, eleven layouts. */
export function gx(k: number, d: Bytes, w: number, h: number, pal?: Uint8ClampedArray): Px {
  const T = GX[k]; if (!T) throw new Error(`layout ${k} is not known`); if (k >= 8 && k <= 10 && !pal) throw new Error('its colours are in another file'); const [tw, th, n] = T; d = enough(d, Math.ceil(w / tw) * Math.ceil(h / th) * n); const o = px(w, h), a = o.rgba; let p = 0;
  for (let ty = 0; ty < h; ty += th) for (let tx = 0; tx < w; tx += tw, p += n) {
    if (k === 14) { for (let q = 0; q < 4; q++) { const s = p + q * 8, c = colours(d, s, 1, true); for (let i = 0; i < 16; i++) { const x = tx + (q & 1) * 4 + (i & 3), y = ty + (q >> 1) * 4 + (i >> 2); if (x >= w || y >= h) continue; const v = (d[s + 4 + (i >> 2)] >> 6 - (i & 3) * 2 & 3) * 4, t = (y * w + x) * 4; a[t] = c[v]; a[t + 1] = c[v + 1]; a[t + 2] = c[v + 2]; a[t + 3] = c[v + 3]; } } continue; }
    for (let i = 0; i < tw * th; i++) {
      const x = tx + i % tw, y = ty + Math.floor(i / tw); if (x >= w || y >= h) continue; const t = (y * w + x) * 4, wide = () => d[p + i * 2] << 8 | d[p + i * 2 + 1], four = () => d[p + (i >> 1)] >> (i & 1 ? 0 : 4) & 15, look = (v: number) => { v *= 4; a[t] = pal![v]; a[t + 1] = pal![v + 1]; a[t + 2] = pal![v + 2]; a[t + 3] = pal![v + 3]; }, g = (v: number, al = 255) => { a[t] = a[t + 1] = a[t + 2] = v; a[t + 3] = al; };
      switch (k) { case 0: g(x4(four())); break; case 1: g(d[p + i]); break; case 2: g(x4(d[p + i] & 15), x4(d[p + i] >> 4)); break; case 3: ia8(a, t, wide()); break; case 4: r565(a, t, wide()); break; case 5: r5a3(a, t, wide()); break; case 6: a[t + 3] = d[p + i * 2]; a[t] = d[p + i * 2 + 1]; a[t + 1] = d[p + 32 + i * 2]; a[t + 2] = d[p + 33 + i * 2]; break; case 8: look(four()); break; case 9: look(d[p + i]); break; case 10: look(wide() & 0x3fff); }
    }
  } return o;
}
const GN = ['Grey, 16 levels', 'Grey', 'Grey', 'Grey', '65,536 colours', '32,768 colours', 'Full colour', '', '16 colours', '256 colours', '16,384 colours', '', '', '', 'Compressed'];

export function tpl(b: Bytes): Opened {
  const r = new Reader(b, false, 4), n = r.u32(), at = r.u32(), out: Px[] = []; if (!n || n > 4096) throw new Error('impossible count'); let k = 0;
  for (let i = 0; i < n; i++) { r.seek(at + i * 8); const ia = r.u32(), pa = r.u32(); if (!ia) continue; let pal; if (pa) { r.seek(pa); const c = r.u16(); r.skip(2); const f = r.u32(); pal = clut(b.subarray(r.u32()), c, f); } r.seek(ia); const h = r.u16(), w = r.u16(); k = r.u32(); out.push({ ...gx(k, b.subarray(r.u32()), w, h, pal), name: `${i + 1}` }); }
  return sheet(out, { Colours: GN[k] });
}
export function bti(b: Bytes): Opened { const r = new Reader(b, false), k = r.u8(); r.skip(1); const w = r.u16(), h = r.u16(); r.skip(3); const pf = r.u8(), pc = r.u16(), pa = r.u32(); r.seek(28); const at = r.u32() || 32; return show(gx(k, b.subarray(at), w, h, pc ? clut(b.subarray(pa), pc, pf) : undefined), { Colours: GN[k] }); }
export async function tex0(b: Bytes, i: Input): Promise<Opened> {
  const r = new Reader(b, false, 16), at = r.u32(); r.seek(28); const w = r.u16(), h = r.u16(), k = r.u32(); let pal; if (k >= 8 && k <= 10) { const s = await i.sibling(i.name.replace(/tex0$/i, 'plt0')); if (s) { const q = new Reader(s, false, 16), pa = q.u32(); q.skip(4); const f = q.u32(), n = q.u16(); pal = clut(s.subarray(pa), n, f); } }
  return show(gx(k, b.subarray(at), w, h, pal), { Colours: GN[k] });
}
const skip = (b: Bytes) => { const t = ascii(b, 0, 4); return t === 'GBIX' || t === 'GCIX' ? 8 + new DataView(b.buffer, b.byteOffset).getUint32(4, true) : 0; };
export function gvr(b: Bytes): Opened { const s = skip(b), r = new Reader(b, false, s + 10), fl = r.u8(), k = r.u8(), w = r.u16(), h = r.u16(); if (ascii(b, s, 4) !== 'GVRT') throw new Error('not a GVR'); let pal; if (fl & 8) { const n = k === 8 ? 16 : 256; pal = clut(r.bytes(n * 2), n, fl >> 4); } return show(gx(k, b.subarray(r.pos), w, h, pal), { Colours: GN[k] }); }

/** Dreamcast: pixels along a Z curve, or a book of 256 little squares. */
export async function pvrt(b: Bytes, i: Input): Promise<Opened> {
  const s = skip(b), r = new Reader(b, true, s + 8), pf = r.u8(), t = r.u8(); if (ascii(b, s, 4) !== 'PVRT') throw new Error('not a PVR'); r.skip(2); const w = r.u16(), h = r.u16(); let d = b.subarray(r.pos), out: Px; const kind = ['argb1555', 'rgb565', 'argb4'][pf], side = Math.min(w, h);
  const tw = (x: number, y: number) => morton(x % side, y % side, side, side, true) + Math.floor(Math.max(x, y) / side) * side * side; if (t < 9 && t !== 5 && t !== 7 && w !== h && t !== 1) throw new Error('impossible size');
  let mip = 0; for (let m = 1; m < w; m <<= 1) mip += m * m;
  if (t === 1 || t === 2 || t === 13) { if (pf === 3) throw new Error('video colours are not known here'); if (!kind) throw new Error('unknown colours'); if (t === 2) d = d.subarray((mip + 1) * 2); out = await decode(kind, rows(d, w, h, 2, (x, y) => tw(x, y) * 2), w, h); }
  else if (t === 3 || t === 4 || t === 16 || t === 17) {
    if (!kind) throw new Error('unknown colours'); const n = t < 9 ? 256 : w <= 16 ? 16 : w <= 32 ? (t === 16 ? 32 : 64) : w <= 64 ? (t === 16 ? 128 : 256) : 256, book = await decode(kind, d.subarray(0, n * 8), 4, n); let p = n * 8; if (t === 4 || t === 17) { p += 1; for (let m = 2; m < w; m <<= 1) p += m * m / 4; }
    if (p >= b.length) throw new Error('cut short'); out = px(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = d[p + morton(x >> 1, y >> 1, w >> 1, h >> 1, true)] ?? 0, q = (c * 4 + (x & 1) * 2 + (y & 1)) * 4; out.rgba.set(book.rgba.subarray(q, q + 4), (y * w + x) * 4); }
  } else if (t >= 5 && t <= 8) {
    const four = t < 7; if (t === 6 || t === 8) d = d.subarray(four ? (mip + 1 >> 1) : mip); const pal = new Uint8ClampedArray(1024), pv = await i.sibling(i.name.replace(/pvr$/i, 'pvp')); for (let k = 0; k < 256; k++) { const g = four ? k * 17 : k; pal.set([g, g, g, 255], k * 4); }
    if (pv && ascii(pv, 0, 4) === 'PVPL') { const kd = ['argb1555', 'rgb565', 'argb4', '', '', '', 'bgra8'][pv[8]], n = Math.min(256, pv[14] | pv[15] << 8); if (kd) pal.set((await decode(kd, pv.subarray(16), n, 1)).rgba); }
    enough(d, w * h * (four ? .5 : 1)); out = indexed(w, h, k => { const m = tw(k % w, Math.floor(k / w)); return four ? d[m >> 1] >> (m & 1) * 4 & 15 : d[m]; }, pal);
  } else if (t === 9 || t === 11) { if (!kind) throw new Error('unknown colours'); out = await decode(kind, d, w, h); } else throw new Error(`arrangement ${t} is not known`);
  return show(out, { Compression: t === 3 || t === 4 || t > 15 ? 'Vector' : undefined });
}

/* Nintendo 3DS: 8 by 8 tiles, each along a Z curve. */
const CTR: Record<number, string> = { 0: 'l8', 1: 'a8', 2: 'la4', 3: 'al8', 4: 'rg8', 5: 'rgb565', 6: 'bgr8', 7: 'rgb5a1', 8: 'rgba4', 9: 'abgr8', 10: 'etc1', 11: 'etc1a4', 12: 'l4', 13: 'l4' };
export async function ctr(f: string, d: Bytes, w: number, h: number): Promise<Px> {
  if (f.startsWith('etc')) {
    const a4 = f === 'etc1a4', n = a4 ? 16 : 8, X = w >> 2, Y = h >> 2; d = enough(d, X * Y * n); const c = new Uint8Array(X * Y * 8), al = new Uint8Array(X * Y * 8);
    for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++) { const s = ((y >> 1) * (X >> 1) + (x >> 1)) * 4 + (y & 1) * 2 + (x & 1), t = (y * X + x) * 8; for (let i = 0; i < 8; i++) { c[t + i] = d[s * n + n - 1 - i]; if (a4) al[t + i] = d[s * n + i]; } }
    const o = await decode('etc1', c, w, h); if (a4) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (x & 3) * 4 + (y & 3); o.rgba[(y * w + x) * 4 + 3] = (al[((y >> 2) * X + (x >> 2)) * 8 + (i >> 1)] >> (i & 1) * 4 & 15) * 17; } return o;
  }
  const at = (x: number, y: number) => ((y >> 3) * (w >> 3) + (x >> 3)) * 64 + morton(x & 7, y & 7, 8, 8);
  if (f === 'l4') { d = enough(d, w * h / 2); const g = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = at(x, y); g[y * w + x] = (d[a >> 1] >> (a & 1) * 4 & 15) * 17; } return decode('l8', g, w, h); }
  const n = size(f, 8, 1) / 8; return decode(f, rows(d, w, h, n, (x, y) => at(x, y) * n), w, h);
}
const p2 = (v: number) => Math.max(8, 1 << Math.ceil(Math.log2(v)));
const trim = (o: Px, w: number, h: number) => { const c = px(w, h); for (let y = 0; y < h; y++) c.rgba.set(o.rgba.subarray(y * o.w * 4, (y * o.w + w) * 4), y * w * 4); return c; };
export async function clim(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true, b.length - 40), tag = r.str(4), mark = r.u16(); if (tag !== 'CLIM' && tag !== 'FLIM') throw new Error('no footer'); r.le = mark === 0xfeff; const f = tag === 'FLIM'; if (f && !r.le) throw new Error('Wii U pictures are not known here'); r.seek(b.length - 12); let w = r.u16(), h = r.u16(), k; if (f) { r.seek(b.length - 12 + 6); k = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13][r.u8()]; } else k = r.u32();
  const kind = CTR[k!]; if (!kind) throw new Error('unknown layout'); px(w, h); const o = await ctr(kind, b, p2(w), p2(h)); return show(trim(o, w, h), { Compression: packed(kind.slice(0, 4)) });
}
const PICA = ['abgr8', 'bgr8', 'rgb5a1', 'rgb565', 'rgba4', 'al8', 'rg8', 'l8', 'a8', 'la4', 'l4', 'l4', 'etc1', 'etc1a4'];
export async function ctpk(b: Bytes): Promise<Opened> { const r = new Reader(b, true, 6), n = r.u16(), base = r.u32(), out: Px[] = []; for (let i = 0; i < n; i++) { r.seek(32 + i * 32); const name = r.u32(), len = r.u32(), at = r.u32(), k = r.u32(), w = r.u16(), h = r.u16(); out.push({ ...await ctr(PICA[k], b.subarray(base + at, base + at + len), w, h), name: r.seek(name).cstr().split(/[\\/]/).pop() }); } return sheet(out); }

/** tex3ds sheets: one texture, usually packed, cut into named-by-number pictures. */
export async function t3x(b: Bytes): Promise<Opened> {
  const r = new Reader(b), n = r.u16(), q = r.u8(), kind = PICA[r.u8()]; r.u8(); const W = 8 << (q & 7), H = 8 << (q >> 3 & 7); if (!n || n > 4096 || !kind) throw new Error('not a sheet'); const subs = Array.from({ length: n }, () => ({ w: r.u16(), h: r.u16(), l: r.u16() / 1024, t: r.u16() / 1024, r: r.u16() / 1024, b: r.u16() / 1024 })), need = kind === 'l4' || kind === 'etc1' ? W * H / 2 : kind === 'etc1a4' ? W * H : size(kind, W, H), d = nds(b.subarray(r.pos), need), all = await ctr(kind, d, W, H), out: Px[] = [];
  subs.forEach((s, i) => { if (!s.w || !s.h) return; const turned = s.b > s.t; if (n > 100 && i) return; if (n > 100) { out.push(all); return; } const o = px(s.w, s.h); for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const X = Math.floor((turned ? 0 : s.l * W) + x), Y = Math.floor((1 - s.t) * H + y); if (X < W && Y < H && Y >= 0) o.rgba.set(all.rgba.subarray((Y * W + X) * 4, (Y * W + X) * 4 + 4), (y * s.w + x) * 4); } o.name = `${i + 1}`; out.push(o); });
  return sheet(out, { Compression: packed(kind.slice(0, 4)) });
}
/** The packing Nintendo handhelds share: type byte, 24 bit size, then LZ, run-length or nothing. */
export function nds(s: Bytes, max: number): Uint8Array {
  const t = s[0]; let n = s[1] | s[2] << 8 | s[3] << 16, p = 4, o = 0; if (!n || t & 0x80) { n = s[4] | s[5] << 8 | s[6] << 16; p = 8; } if (n > max * 2 + 4096) throw new Error('damaged'); const out = new Uint8Array(n), k = t & 0x7f; if (k === 0) { out.set(s.subarray(p, p + n)); return out; }
  if (k === 0x30) { while (o < n && p < s.length) { const f = s[p++]; if (f & 128) { out.fill(s[p++], o, o += (f & 127) + 3); } else { const c = (f & 127) + 1; out.set(s.subarray(p, Math.min(p + c, p + n - o)), o); p += c; o += c; } } return out; }
  if (k !== 0x10 && k !== 0x11) throw new Error('unusual packing');
  while (o < n && p < s.length) { const f = s[p++]; for (let i = 7; i >= 0 && o < n && p < s.length; i--) { if (!(f >> i & 1)) { out[o++] = s[p++]; continue; } let a = s[p++], c, d; if (k === 0x10) { c = (a >> 4) + 3; d = (a & 15) << 8 | s[p++]; } else { const h = a >> 4; if (h === 0) { const e = s[p++]; c = ((a & 15) << 4 | e >> 4) + 17; a = e; } else if (h === 1) { const e = s[p++], g = s[p++]; c = ((a & 15) << 12 | e << 4 | g >> 4) + 273; a = g; } else c = h + 1; d = (a & 15) << 8 | s[p++]; } d++; if (d > o) throw new Error('damaged'); while (c-- && o < n) { out[o] = out[o - d]; o++; } } } return out;
}

/* Nintendo Switch. */
const NX: Record<number, string> = { 0x02: 'r8', 0x05: 'rgba4', 0x06: 'rgb5a1', 0x07: 'rgb565', 0x09: 'rg8', 0x0a: 'r16', 0x0b: 'rgba8', 0x0c: 'bgra8', 0x0e: 'rgb10a2', 0x0f: 'r11g11b10f', 0x14: 'r32f', 0x15: 'rgba16f', 0x1a: 'bc1', 0x1b: 'bc2', 0x1c: 'bc3', 0x1d: 'bc4', 0x1e: 'bc5', 0x1f: 'bc6h', 0x20: 'bc7', ...Object.fromEntries(['4x4', '5x4', '5x5', '6x5', '6x6', '8x5', '8x6', '8x8', '10x5', '10x6', '10x8', '10x10', '12x10', '12x12'].map((a, i) => [0x2d + i, 'astc' + a])) };
export async function bntx(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true, 0x24), n = r.u32(), list = r.u64(), out: Px[] = []; if (!n || n > 4096) throw new Error('impossible count'); let last = '';
  for (let i = 0; i < n; i++) {
    r.seek(list + i * 8); const a = r.seek(r.u64()).pos; if (r.str(4) !== 'BRTI') throw new Error('damaged'); r.seek(a + 0x12); const tile = r.u16(); r.seek(a + 0x1c); const code = r.u32(); r.skip(4); const w = r.u32(), h = r.u32(); r.u32(); const layers = Math.max(1, r.u32()), k = r.u32() & 7; r.seek(a + 0x50); const all = r.u32(); r.seek(a + 0x60); const nm = r.u64(); r.skip(8); const ptr = r.u64(), at = r.seek(ptr).u64(), f = NX[code >> 8]; if (!f) throw new Error(`layout ${code >> 8} is not known`); last = f;
    r.seek(nm); const name = r.text(r.u16()), cube: Px[] = []; for (let l = 0; l < (layers === 6 ? 6 : 1); l++) { const d = b.subarray(at + Math.floor(all / layers) * l); cube.push(await decode(f, tile === 1 ? d : tegra(f, d, w, h, k), w, h)); } out.push({ ...(cube.length === 6 ? cross(cube) : cube[0]), name });
  } return sheet(out, { Compression: packed(last) });
}
const XT: Record<number, string> = { 0x25: 'rgba8', 0x3b: 'rgb5a1', 0x39: 'rgba4', 0x3c: 'rgb565', 0x3d: 'rgb10a2', 0x01: 'r8', 0x0d: 'rg8', 0x42: 'bc1', 0x43: 'bc2', 0x44: 'bc3', 0x49: 'bc4', 0x4b: 'bc5', 0x4d: 'bc7', 0x79: 'astc4x4', 0x80: 'astc8x8' };
export async function xtx(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true, 4); let p = r.u32(); const heads: { w: number; h: number; f: string; k: number }[] = [], out: Px[] = [];
  while (p + 36 <= b.length) { r.seek(p); if (r.str(4) !== 'HBvN') break; const hs = r.u32(), n = r.u64(), at = r.u64(), t = r.u32(); if (t === 2) { r.seek(p + at + 12); const w = r.u32(), h = r.u32(); r.skip(8); const c = r.u32(), f = XT[c]; if (!f) throw new Error(`layout ${c} is not known`); heads.push({ w, h, f, k: 0 }); } if (t === 3 && heads[out.length]) { const { w, h, f } = heads[out.length], d = b.subarray(p + at, p + at + n), rowsN = Math.ceil(h / (f.startsWith('bc') ? 4 : f === 'astc8x8' ? 8 : f.startsWith('astc') ? 4 : 1)); out.push({ ...await decode(f, tegra(f, d, w, h, tegraHeight(rowsN)), w, h), name: `${out.length + 1}` }); } p += Math.max(hs, at + n); }
  return sheet(out, { Compression: packed(heads[0]?.f ?? '') });
}

/* Xbox and Xbox 360 texture packs. */
const X2: Record<number, string> = { 2: 'r8', 3: 'argb1555', 4: 'rgb565', 6: 'argb8', 10: 'rg8', 15: 'argb4', 18: 'bc1', 19: 'bc2', 20: 'bc3', 49: 'bc5', 59: 'bc4' }, X1: Record<number, [string, boolean]> = { 0: ['l8', true], 2: ['argb1555', true], 3: ['xrgb1555', true], 4: ['argb4', true], 5: ['rgb565', true], 6: ['bgra8', true], 7: ['bgrx8', true], 12: ['bc1', false], 14: ['bc2', false], 15: ['bc3', false], 16: ['argb1555', false], 17: ['rgb565', false], 18: ['bgra8', false], 30: ['bgrx8', false] };
export async function xpr(b: Bytes): Promise<Opened> {
  const v2 = b[3] === 0x32, r = new Reader(b, !v2, 4), out: Px[] = []; if (!v2) {
    r.u32(); const base = r.u32(); while (r.pos + 20 <= base) { const c = r.u32(); if (c === 0xffffffff || !c) break; const at = r.u32(); r.u32(); const f = r.u32(), s = r.u32(); if ((c >> 16 & 7) !== 4) continue; const [k, z] = X1[f >> 8 & 255] ?? []; if (!k) throw new Error('unknown layout'); let w = 1 << (f >> 20 & 15), h = 1 << (f >> 24 & 15); if (s) { w = (s & 4095) + 1; h = (s >> 12 & 4095) + 1; } const d = b.subarray(base + at), n = size(k, 1, 1); out.push({ ...await decode(k, z ? rows(d, w, h, n, (x, y) => morton(x, y, w, h) * n) : d, w, h), name: `${out.length + 1}` }); } return sheet(out);
  }
  const base = r.u32() + 12; r.u32(); const n = r.u32(); if (n > 4096) throw new Error('impossible count');
  for (let i = 0; i < n; i++) { r.seek(16 + i * 16); const tag = r.str(4), at = r.u32() + 12; r.u32(); const nm = r.u32() + 12; if (tag !== 'TX2D') continue; r.seek(at + 28); const d0 = r.u32(), d1 = r.u32(), d2 = r.u32(), k = X2[d1 & 63], w = (d2 & 8191) + 1, h = (d2 >> 13 & 8191) + 1; if (!k) throw new Error(`layout ${d1 & 63} is not known`); const raw = b.slice(base + (d1 & 0xfffff000)), sw = d1 >> 6 & 3, st = sw === 1 ? 2 : sw === 2 ? 4 : 1; if (st > 1 && k !== 'argb8') for (let p = 0; p + st <= raw.length; p += st) raw.subarray(p, p + st).reverse(); out.push({ ...await decode(k, d0 >>> 31 ? xenos(k, raw, w, h) : raw, w, h), name: nm < b.length ? r.seek(nm).cstr() : undefined }); }
  return sheet(out);
}
