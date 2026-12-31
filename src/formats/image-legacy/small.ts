import { ascii, inflate } from '../../core/bytes.ts';
import type { Input, Opened, Bytes } from '../../core/types.ts';
import { area, bgra, BW, canvas, gray, need, paint, rgb, shape, u16, u32, unpack, vga, w16, w32, type Img } from './px.ts';

/** Several small pictures in one file, side by side. */
export function several(list: Img[], names?: (string | undefined)[], cols = Math.ceil(Math.sqrt(list.length))): Img | Opened {
  if (!list.length) throw new Error('no picture inside'); if (list.length === 1) return list[0];
  const W = Math.max(...list.map(i => i.w)) * 1.15, H = Math.max(...list.map(i => i.h)) * 1.15 + (names ? W * .08 : 0);
  return { view: { kind: 'boards', boards: list.map((i, k) => ({ x: k % cols * W, y: Math.floor(k / cols) * H, w: i.w, h: i.h, name: names?.[k], image: { w: i.w, h: i.h, rgba: i.rgba } })) }, facts: { Pictures: list.length, ...list[0].facts } };
}

export function aliaspix({ bytes: b }: Input): Img {
  const w = w16(b, 0), h = w16(b, 2), n = b[9] >> 3, i = canvas(w, h); if (n !== 3 && n !== 1) throw new Error('unknown depth'); let p = 10;
  for (let o = 0, end = w * h * 4; o < end && p < b.length;) { const c = b[p] || 1, l = b[p + 1], g = n === 3 ? b[p + 2] : l, r = n === 3 ? b[p + 3] : l; p += n + 1; for (let k = 0; k < c && o < end; k++, o += 4) { i.rgba[o] = r; i.rgba[o + 1] = g; i.rgba[o + 2] = l; i.rgba[o + 3] = 255; } } return i;
}
export function olpc565({ bytes: b }: Input): Img { const w = u16(b, 4), h = u16(b, 6), i = canvas(w, h); need(b, 8, w * h * 2); for (let k = 0; k < w * h; k++) { const v = u16(b, 8 + k * 2), r = v >> 11, g = v >> 5 & 63, l = v & 31; i.rgba.set([r << 3 | r >> 2, g << 2 | g >> 4, l << 3 | l >> 2, 255], k * 4); } return i; }

// Nokia phones: little black pictures on a green screen.
export function jovianvi({ bytes: b }: Input): Img {
  const t = b[2], w = u16(b, 3), h = u16(b, 5), at = u16(b, 14), d = ({ 0x10: 16, 0x11: 24, 0x20: 4, 0x21: 8, 0x22: 8, 0x23: 1, 0x30: 8, 0x31: 4 } as Record<number, number>)[t]; if (!d) throw new Error('unknown kind'); const s = w * d + 7 >> 3; need(b, at, s * h); let i: Img;
  if (t === 0x11) i = rgb(b, at, s, 3, [0, 1, 2], w, h); else if (t === 0x10) { const x = new Uint8Array(8 + s * h); x.set([0, 0, 0, 0, w & 255, w >> 8, h & 255, h >> 8]); x.set(b.subarray(at, at + s * h), 8); i = olpc565({ bytes: x } as Input); }
  else if (t >= 0x30) { const p = new Uint8Array(768), n = b[11] || 256; p.set(vga(b, u16(b, 12), n, b[9] !== 0).subarray(0, Math.min(n * 3, 768 - b[10] * 3)), b[10] * 3); i = paint(w, h, unpack(b, at, s, d, w, h), p, false); }
  else { const g = unpack(b, at, s, d, w, h), m = t === 0x21 ? 63 : (1 << d) - 1; i = gray(w, h, g.map(v => Math.min(v, m) * 255 / m)); } return w === 320 && h === 200 ? shape(i, 5, 6) : i;
}
export function animcel({ bytes: b }: Input): Img { const w = u16(b, 2), h = u16(b, 4); if (b[10] !== 8 || b[11]) throw new Error('unknown kind'); need(b, 800, area(w, h)); return shape(paint(w, h, b.subarray(800), vga(b, 32, 256)), 5, 6); }

/** Textures of BRender, the engine of Carmageddon. */
export function brenderpix({ bytes: b }: Input): Opened | Img {
  type Map_ = { t: number; w: number; h: number; s: number; name: string; data?: Bytes; pal?: Map_ }; const maps: Map_[] = [], out: Img[] = []; let cur: Map_ | undefined;
  for (let p = 16; p + 8 <= b.length;) { const id = w32(b, p), n = w32(b, p + 4), d = p + 8; if (id === 0) { p = d; continue; } if (d + n > b.length + 8) break; if (id === 3 || id === 61) { cur = { t: b[d], s: w16(b, d + 1), w: w16(b, d + 3), h: w16(b, d + 5), name: ascii(b, d + (id === 61 ? 13 : 11), n).split('\0')[0] }; maps.push(cur); } else if (id === 33 && cur) { cur.data = b.subarray(d + 8, d + n); } p = d + n; }
  const pals = maps.filter(m => m.t === 7 && m.w === 1), pics = maps.filter(m => m.data && m.w > 1); const pal = new Uint8Array(768); if (pals[0]?.data) for (let i = 0; i < 256; i++) pal.set(pals[0].data.subarray(i * 4 + 1, i * 4 + 4), i * 3); else pal.set(CARMA);
  for (const m of pics.length ? pics : []) { const d = m.data!; area(m.w, m.h); if (m.t === 3) { need(d, 0, m.s * m.h, .95); out.push(paint(m.w, m.h, unpack(d, 0, m.s, 8, m.w, m.h), pal)); } else if (m.t === 5 || m.t === 4) { const i = canvas(m.w, m.h); for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) { const v = w16(d, y * m.s + x * 2), r = m.t === 5 ? v >> 11 : v >> 10 & 31, g = m.t === 5 ? v >> 5 & 63 : (v >> 5 & 31) << 1, l = v & 31; i.rgba.set([r << 3 | r >> 2, g << 2 | g >> 4, l << 3 | l >> 2, 255], (y * m.w + x) * 4); } out.push(i); } else if (m.t === 6) out.push(rgb(d, 0, m.s, 3, [0, 1, 2], m.w, m.h)); else if (m.t === 7 || m.t === 8) out.push(rgb(d, 0, m.s, 4, m.t === 8 ? [1, 2, 3, 0] : [1, 2, 3], m.w, m.h)); else throw new Error('unknown kind of texture'); }
  const f = { Name: pics[0]?.name || undefined, Colours: !pals.length && pics.some(m => m.t === 3) ? 'kept by the game, shown in grey here' : undefined }, r = several(out, pics.map(m => m.name)); r.facts = { ...r.facts, ...f }; return r;
}
const CARMA = Uint8Array.from({ length: 768 }, (_, i) => i / 3 | 0);

/** Pictures of the Pixar Image Computer, in tiles of runs. */
export function pixarpic({ bytes: b }: Input): Img {
  const h = u16(b, 416), w = u16(b, 418), th = u16(b, 420), tw = u16(b, 422), fmt = u16(b, 424), enc = u16(b, 426), block = u16(b, 428) || 8192, i = canvas(w, h), across = Math.ceil(w / tw), n = across * Math.ceil(h / th); if (!tw || !th || n > 65536) throw new Error('damaged');
  if (enc !== 0 && enc !== 2 || (enc === 0 && fmt !== 15)) throw new Error('unknown storage'); const ch = [8, 4, 2, 1].map((v): number => fmt & v ? 1 : 0), step = ch.reduce<number>((x, y) => x + y, 0);
  for (let t = 0; t < n; t++) {
    let p = u32(b, 512 + t * 8), k = 0; const X = t % across * tw, Y = Math.floor(t / across) * th, max = tw * th, put = (r: number, g: number, l: number, a: number) => { const x = X + k % tw, y = Y + Math.floor(k / tw); k++; if (x < w && y < h) { const o = (y * w + x) * 4; i.rgba[o] = r; i.rgba[o + 1] = g; i.rgba[o + 2] = l; i.rgba[o + 3] = a; } }; if (!p) continue; if (p >= b.length) { if (t) break; throw new Error('cut off'); }
    if (enc === 2) { for (; k < max && p + step <= b.length; p += step) step === 1 ? put(b[p], b[p], b[p], 255) : put(b[p], b[p + 1], b[p + 2], 255); continue; }
    while (k < max && p + 1 < b.length) {
      const v = u16(b, p), c = (v & 4095) + 1, op = v >> 12; p += 2; if (op === 0) { p = (Math.floor((p - 2) / block) + 1) * block; continue; } if (op > 4) throw new Error('damaged'); if (op > 2) p++;
      for (let q = 0; q < c && k < max && p < b.length; q++) if (op & 1) { put(b[p], b[p + 1], b[p + 2], 255); p += op === 1 ? 4 : 3; } else { const m = b[p] + 1; for (let z = 0; z < m && k < max; z++) put(b[p + 1], b[p + 2], b[p + 3], 255); p += op === 2 ? 5 : 4; }
    }
  }
  return i;
}

export async function zonerbmi({ bytes: b }: Input): Promise<Img> {
  const n = u16(b, 19), gb = u16(b, 15), t = 21 + (u16(b, 13) && gb <= 8 ? 4 << gb : 0); let p = 0; if (n > 100) throw new Error('damaged');
  for (let k = 0; k < n; k++) if (u16(b, t + k * 6) === 1) { p = u32(b, t + 2 + k * 6); break; } if (!p) throw new Error('no picture inside');
  const w = u16(b, p), h = u16(b, p + 2), bpp = u16(b, p + 4), pal = u16(b, p + 6), total = u32(b, p + 10), s = Math.ceil(w * bpp / 32) * 4; area(w, h); if (![1, 4, 8, 24].includes(bpp)) throw new Error('unknown depth'); p += 16; const c = 1 << bpp; let colours: Uint8Array = BW; if (pal && bpp < 24) { colours = bgra(b, p, c); p += 4 * c; } else if (bpp < 24) colours = bgra(b, 21, c);
  const out = new Uint8Array(s * h); let o = 0; while (o < Math.min(total, out.length) && p + 3 < b.length) { const l = u16(b, p); const part = await inflate(b.subarray(p + 3, p + 3 + l), 'deflate', out.length); out.set(part.subarray(0, out.length - o), o); o += part.length; p += 3 + l; if (!part.length) break; }
  return bpp === 24 ? rgb(out, 0, s, 3, [2, 1, 0], w, h) : paint(w, h, unpack(out, 0, s, bpp, w, h), colours, false);
}
