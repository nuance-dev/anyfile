import { Reader, ascii } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { crop, decode, enough, indexed, px, size, type Px } from './pix.ts';
import { cross, packed, sheet, show } from './lay.ts';
import { morton, rows, zcurve } from './tile.ts';

/** PlayStation colour: 5 bits each, and pure black means nothing there. */
const ps1 = (d: Bytes, n: number) => { const o = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) { const v = d[i * 2] | d[i * 2 + 1] << 8; for (let c = 0; c < 3; c++) { const x = v >> 5 * c & 31; o[i * 4 + c] = x << 3 | x >> 2; } o[i * 4 + 3] = v ? 255 : 0; } return o; };
export function tim(b: Bytes): Opened {
  const r = new Reader(b), out: Px[] = []; let also: Opened['also'], first = '';
  while (r.left >= 20 && out.length < 256) {
    if (r.u32() !== 16) break; const f = r.u32(), k = f & 7, end = () => { const s = r.pos, len = r.u32(); r.skip(4); const w = r.u16(), h = r.u16(), n = Math.max(len, 12 + w * h * 2); return { w, h, d: r.bytes(Math.min(n - 12, r.left)), next: s + n }; }; if (k > 3) break; let pal: Bytes | null = null, sets = 0;
    if (f & 8) { const c = end(); pal = c.d; const per = k === 0 ? 16 : 256; sets = Math.floor(c.w * c.h / per); r.seek(c.next); }
    const p = end(), w = k === 0 ? p.w * 4 : k === 1 ? p.w * 2 : k === 3 ? Math.floor(p.w * 2 / 3) : p.w, h = p.h; let o: Px;
    if (k < 2) {
      const per = k === 0 ? 16 : 256, st = p.w * 2, d = enough(p.d, st * h), grey = new Uint8ClampedArray(per * 4).map((_, i) => i % 4 === 3 ? 255 : (i >> 2) * 255 / (per - 1)), at = (i: number) => k ? d[i] : d[i >> 1] >> (i & 1) * 4 & 15, look = (n: number) => indexed(w, h, at, pal ? ps1(enough(pal.subarray(n * per * 2), per * 2), per) : grey);
      o = look(0); if (!out.length && sets > 1) also = Array.from({ length: Math.min(sets, 12) - 1 }, (_, i) => { const q = look(i + 1); return { name: `Colours ${i + 2}`, view: { kind: 'image' as const, w, h, rgba: q.rgba, pixelated: Math.max(w, h) <= 128 } }; }); first ||= k ? '256 colours' : '16 colours';
    } else if (k === 2) { const d = enough(p.d, w * h * 2); o = px(w, h); o.rgba.set(ps1(d, w * h)); first ||= '32,768 colours'; } else { const st = p.w * 2, d = enough(p.d, st * h); o = await24(d, w, h, st); first ||= 'Full colour'; }
    o.name = `${out.length + 1}`; out.push(o); r.seek(p.next);
  }
  const s = sheet(out, { Colours: first }); if (also && s.view.kind === 'image') s.also = [...s.also ?? [], ...also]; return s;
}
const await24 = (d: Bytes, w: number, h: number, st: number) => { const o = px(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = y * st + x * 3, t = (y * w + x) * 4; o.rgba[t] = d[s]; o.rgba[t + 1] = d[s + 1]; o.rgba[t + 2] = d[s + 2]; o.rgba[t + 3] = 255; } return o; };

/** PlayStation 2 alpha runs from 0 to 128. */
const ps2 = (a: number) => Math.min(255, a * 255 / 128);
function gs(d: Bytes, n: number, bits: number) { const o = new Uint8ClampedArray(n * 4); if (bits === 16) { const c = ps1(d, n); for (let i = 0; i < n; i++) c[i * 4 + 3] = 255; return c; } const s = bits / 8; for (let i = 0; i < n; i++) { o[i * 4] = d[i * s]; o[i * 4 + 1] = d[i * s + 1]; o[i * 4 + 2] = d[i * s + 2]; o[i * 4 + 3] = s === 4 ? ps2(d[i * 4 + 3]) : 255; } return o; }
export function tim2(b: Bytes): Opened {
  const r = new Reader(b, true, 5), wide = r.u8(), n = r.u16(), out: Px[] = []; let at = wide ? 128 : 16, facts = ''; if (!n || n > 4096) throw new Error('impossible count');
  for (let i = 0; i < n && at + 48 <= b.length; i++) {
    r.seek(at); const total = r.u32(), cs = r.u32(), is = r.u32(), hs = r.u16(), nc = r.u16(); r.skip(2); const ct = r.u8(), it = r.u8(), w = r.u16(), h = r.u16(), d = b.subarray(at + hs, at + hs + is); let o: Px;
    if (it === 4 || it === 5) {
      const bits = [0, 16, 24, 32][ct & 63] ?? 0; const N = Math.max(nc, it === 4 ? 16 : 256), raw = b.subarray(at + hs + is, at + hs + is + cs), p = bits && cs ? gs(enough(raw, Math.min(N, nc) * bits / 8), Math.min(N, nc), bits) : new Uint8ClampedArray(N * 4).map((_, i) => i & 3 ^ 3 ? (i >> 2) * 255 / (N - 1) : 255), pal = new Uint8ClampedArray(N * 4); pal.set(p);
      if (it === 5 && !(ct & 128) && cs) for (let k = 0; k < 256; k += 32) for (let j = 8; j < 16; j++) for (let c = 0; c < 4; c++) { const A = (k + j) * 4 + c, B = A + 32, t = pal[A]; pal[A] = pal[B]; pal[B] = t; }
      const q = enough(d, it === 4 ? w * h / 2 : w * h); o = indexed(w, h, it === 4 ? k => q[k >> 1] >> (k & 1) * 4 & 15 : k => q[k], pal); facts = `${nc} colours`;
    } else { const bits = [0, 16, 24, 32][it]; if (!bits) throw new Error('unknown layout'); o = px(w, h); o.rgba.set(gs(enough(d, w * h * bits / 8), w * h, bits)); facts = bits === 16 ? '32,768 colours' : 'Full colour'; }
    o.name = `${i + 1}`; out.push(o); if (!total) break; at += total;
  } return sheet(out, { Colours: facts });
}

const UM: Record<number, string> = { 0: 'bgr565', 1: 'abgr1555', 2: 'abgr4', 3: 'rgba8' };
export async function gim(b: Bytes): Promise<Opened> {
  const be = ascii(b, 0, 4) === '.GIM', r = new Reader(b, !be), imgs: { f: number; o: number; w: number; h: number; bpp: number; pa: number; ha: number; d: Bytes }[] = [];
  const walk = (p: number, end: number, depth: number) => { while (p + 16 <= end && depth < 8) { r.seek(p); const id = r.u16(); r.skip(2); const n = r.u32(), nx = r.u32(), da = r.u32(); if (id === 4 || id === 5) { const s = p + da; r.seek(s + 4); const f = r.u16(), o = r.u16(), w = r.u16(), h = r.u16(), bpp = r.u16(), pa = r.u16(), ha = r.u16(); r.seek(s + 28); const at = r.u32(); imgs.push({ f, o, w, h, bpp, pa, ha, d: b.subarray(s + at, p + n) }); kinds.push(id); } else if (id === 2 || id === 3) walk(p + da, Math.min(end, p + n), depth + 1); if (nx < 16) break; p += id === 2 || id === 3 ? n : nx; } }, kinds: number[] = []; walk(16, b.length, 0);
  const pal = imgs[kinds.indexOf(5)], out: Px[] = []; for (const [i, m] of imgs.entries()) if (kinds[i] === 4) {
    const { f, w, h, bpp } = m, al = Math.max(1, m.pa), st = Math.ceil(Math.ceil(w * bpp / 8) / al) * al, H = Math.ceil(h / Math.max(1, m.ha)) * Math.max(1, m.ha); let d = m.d; if (m.o === 1) d = rows(d, st, H, 1, (x, y) => (y >> 3) * st * 8 + (x >> 4) * 128 + (y & 7) * 16 + (x & 15)); d = enough(d, st * h); let o: Px;
    if (f === 4 || f === 5) { if (!pal) throw new Error('no colours'); const n = f === 4 ? 16 : 256, c = await decode(UM[pal.f], pal.d.subarray(0, size(UM[pal.f], n, 1)), n, 1); o = indexed(w, h, k => { const x = k % w, y = Math.floor(k / w); return f === 5 ? d[y * st + x] : d[y * st + (x >> 1)] >> (x & 1) * 4 & 15; }, c.rgba); }
    else { const k = UM[f], n = bpp / 8; if (!k) throw new Error('unknown layout'); o = crop(await decode(k, d, st / n, h), 0, 0, w, h); } o.name = `${out.length + 1}`; out.push(o);
  } return sheet(out);
}

const GXM: Record<number, string> = { 0x00: 'r8', 0x02: 'argb4', 0x04: 'argb1555', 0x05: 'rgb565', 0x0c: 'rgba8', 0x80: 'pvrtc2', 0x81: 'pvrtc4', 0x85: 'bc1', 0x86: 'bc2', 0x87: 'bc3', 0x88: 'bc4', 0x8a: 'bc5', 0x98: 'rgb8' };
/** PlayStation Vita. */
export async function gxt(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true, 8), n = r.u32(); r.skip(12); const p4 = r.u32(), p8 = r.u32(), out: Px[] = []; let last = ''; if (!n || n > 1024) throw new Error('impossible count');
  for (let i = 0; i < n; i++) {
    r.seek(32 + i * 32); const at = r.u32(), len = r.u32(), pi = r.i32(); r.u32(); const type = r.u32() >>> 29, fmt = r.u32(), w = r.u16(), h = r.u16(), k = fmt >>> 24, sw = fmt >>> 12 & 7; let d = b.subarray(at, at + len); const faces = type === 2 ? 6 : 1, one = len / faces, s: Px[] = [];
    for (let c = 0; c < faces; c++) {
      let q: Bytes = d.subarray(c * one, c * one + one), o: Px;
      if (k === 0x94 || k === 0x95) { const N = k === 0x94 ? 16 : 256, pa = b.length - p8 * 1024 - p4 * 64 + (k === 0x94 ? pi * 64 : p4 * 64 + (pi - p4) * 1024), pal = (await decode(sw === 1 ? 'bgra8' : 'rgba8', b.subarray(pa), N, 1)).rgba; if (type === 0) q = k === 0x95 ? rows(q, w, h, 1, (x, y) => morton(x, y, w, h, true)) : q; o = indexed(w, h, x => { if (k === 0x95) return q[x]; const m = type === 0 ? morton(x % w, Math.floor(x / w), w, h, true) : x; return q[m >> 1] >> (m & 1) * 4 & 15; }, pal); }
      else { let f = GXM[k]; if (!f) throw new Error(`layout ${k} is not known`); if (f === 'rgba8') f = ['rgba8', 'bgra8', 'abgr8', 'argb8', 'rgbx8', 'bgrx8'][sw] ?? f; last = f; o = await decode(f, type === 3 || f.startsWith('pvrtc') ? q : zcurve(f, q, w, h, true), w, h); }
      s.push(o);
    } out.push({ ...(faces === 6 ? cross(s) : s[0]), name: `${i + 1}` });
  } return sheet(out, { Compression: packed(last) });
}

const GNM: Record<number, string> = { 1: 'r8', 3: 'rg8', 10: 'rgba8', 35: 'bc1', 36: 'bc2', 37: 'bc3', 38: 'bc4', 39: 'bc5', 40: 'bc6h', 41: 'bc7' };
/** PlayStation 4. Small and simple pictures come in 8 by 8 cells; the interleaved kind is not read. */
export async function gnf(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true, 4), base = r.u32() + 8, n = b[9], out: Px[] = []; let last = '';
  for (let i = 0; i < Math.max(1, n); i++) { r.seek(16 + i * 32); const a = r.u32(), w1 = r.u32(), w2 = r.u32(), w3 = r.u32(), f = GNM[w1 >>> 20 & 63], w = (w2 & 16383) + 1, h = (w2 >>> 14 & 16383) + 1, tile = w3 >>> 20 & 31, sel = [0, 3, 6, 9].map(k => w3 >>> k & 7); if (!f) throw new Error('unknown layout'); last = f; const d = b.subarray(base + (a & 0xffffff) * 256), u = f.startsWith('bc') ? 4 : 1, X = Math.ceil(w / u), W = X + 7 & ~7, N = size(f, u, u); if (tile !== 13 && tile !== 8) throw new Error('this arrangement is not known'); const o = await decode(f, rows(d, X, Math.ceil(h / u), N, tile === 8 ? (x, y) => (y * W + x) * N : (x, y) => ((y >> 3) * (W >> 3) + (x >> 3)) * 64 * N + morton(x & 7, y & 7, 8, 8) * N), w, h), c = o.rgba; if (sel.some((v, k) => v !== k + 4) && !/^(bc[45]|r)/.test(f)) for (let p = 0; p < c.length; p += 4) { const t = [0, 255, 0, 0, c[p], c[p + 1], c[p + 2], c[p + 3]]; for (let k = 0; k < 4; k++) c[p + k] = t[sel[k]]; } o.name = `${i + 1}`; out.push(o); }
  return sheet(out, { Compression: packed(last) });
}
