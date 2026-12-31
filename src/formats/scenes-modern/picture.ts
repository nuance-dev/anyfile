// Pictures for surfaces. The view draws one picture per surface, so light the surface gives off and shade painted into it are mixed in here when a canvas is at hand.
import { inflate, Reader } from '../../core/bytes.ts';
import type { Bitmap, Bytes } from '../../core/types.ts';
import { unktx } from './decoders.ts';

export function typeOf(b: Bytes) { const s = String.fromCharCode(...b.subarray(0, 12)); return b[0] === 0x89 && s.startsWith('PNG', 1) ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : s.startsWith('RIFF') && s.endsWith('WEBP') ? 'image/webp' : s.startsWith('ftypavif', 4) ? 'image/avif' : s.startsWith('GIF8') ? 'image/gif' : s.startsWith('BM') ? 'image/bmp' : s.startsWith('KTX 20', 1) ? 'image/ktx2' : ''; }
function sizeOf(b: Bytes, type: string): [number, number] {
  try {
    const r = new Reader(b, false); if (type === 'image/png') { r.seek(16); return [r.u32(), r.u32()]; }
    if (type === 'image/jpeg') { r.seek(2); while (r.left > 9) { if (r.u8() !== 0xff) continue; let m = r.u8(); while (m === 0xff) m = r.u8(); if (m === 0 || m === 1 || (m >= 0xd0 && m <= 0xd9)) continue; const n = r.u16(); if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { r.skip(1); const h = r.u16(); return [r.u16(), h]; } r.skip(n - 2); } }
  } catch { /* the decoder will know */ } return [0, 0];
}
/** Bytes of a picture file as a picture, or nothing when it is of a kind no one can draw. The bytes are copied, because the view tells pictures apart by their buffer. */
export async function picture(b: Bytes | null | undefined, most = 2048): Promise<Bitmap | undefined> {
  if (!b?.length) return; const type = typeOf(b); if (!type) return; if (type === 'image/ktx2') return unktx(b, most).catch(() => undefined); const [w, h] = sizeOf(b, type); return { w, h, blob: { type, data: b.slice() } };
}

/** Colours of a PNG whose see-through parts must be ignored: a canvas would lose them. */
async function solidPng(b: Bytes): Promise<Bitmap | undefined> {
  const r = new Reader(b, false, 16), w = r.u32(), h = r.u32(), depth = r.u8(), kind = r.u8(); r.skip(2); if (depth !== 8 || kind !== 6 || r.u8() || !w || !h || w * h > 1 << 26) return; r.skip(4);
  const parts: Bytes[] = []; while (r.left >= 12) { const n = r.u32(), t = r.str(4); if (t === 'IDAT') parts.push(r.bytes(Math.min(n, r.left))); else r.skip(n); if (t === 'IEND') break; r.skip(4); }
  let n = 0; for (const p of parts) n += p.length; const z = new Uint8Array(n); n = 0; for (const p of parts) { z.set(p, n); n += p.length; }
  const row = w * 4, d = await inflate(z, 'deflate', (row + 1) * h + 1), o = new Uint8Array(row * h); if (d.length < (row + 1) * h) return;
  for (let y = 0; y < h; y++) { const f = d[y * (row + 1)], s = y * (row + 1) + 1, q = y * row; for (let x = 0; x < row; x++) { const a = x > 3 ? o[q + x - 4] : 0, u = y ? o[q + x - row] : 0, c = x > 3 && y ? o[q + x - row - 4] : 0; let p = 0; if (f === 1) p = a; else if (f === 2) p = u; else if (f === 3) p = a + u >> 1; else if (f === 4) { const e = a + u - c, i = Math.abs(e - a), j = Math.abs(e - u), k = Math.abs(e - c); p = i <= j && i <= k ? a : j <= k ? u : c; } o[q + x] = d[s + x] + p; } }
  let clear = false; for (let i = 3; i < o.length; i += 4) if (o[i] !== 255) { clear = true; o[i] = 255; } return clear ? { w, h, rgba: o } : undefined;
}
export async function solid(p: Bitmap): Promise<Bitmap> {
  if (p.rgba) { let i = 3; while (i < p.rgba.length && p.rgba[i] > 250) i += 4; if (i >= p.rgba.length) return p; const rgba = p.rgba.slice(); for (i = 3; i < rgba.length; i += 4) rgba[i] = 255; return { w: p.w, h: p.h, rgba }; }
  const d = p.blob!.data; return p.blob!.type === 'image/png' && d[25] === 6 && await solidPng(d).catch(() => undefined) || p;
}

const canvas = () => typeof OffscreenCanvas !== 'undefined';
async function pixels(p: Bitmap, w: number, h: number) {
  if (p.rgba && p.w === w && p.h === h) return p.rgba; const b = p.rgba ? await createImageBitmap(new ImageData(new Uint8ClampedArray(p.rgba), p.w, p.h)) : await createImageBitmap(new Blob([p.blob!.data as BlobPart], { type: p.blob!.type }), { colorSpaceConversion: 'none' });
  const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'medium'; g.drawImage(b, 0, 0, w, h); b.close(); return g.getImageData(0, 0, w, h).data;
}
/** A picture as plain pixels, no larger than most. */
export async function raster(p: Bitmap, most: number): Promise<{ w: number; h: number; d: Uint8Array | Uint8ClampedArray } | undefined> { if (p.rgba) return { w: p.w, h: p.h, d: p.rgba }; if (!canvas()) return; const s = Math.min(1, most / Math.max(p.w, p.h, 1)), w = Math.max(1, Math.round((p.w || most) * s)), h = Math.max(1, Math.round((p.h || most) * s)); try { return { w, h, d: await pixels(p, w, h) }; } catch { return; } }
/** Average of each channel, 0..1. */
export async function average(p: Bitmap | undefined): Promise<[number, number, number] | undefined> { if (!p || !canvas()) return; try { const d = await pixels(p, 32, 32), s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += d[i + k]; return s.map(v => v / 255 / 1024) as [number, number, number]; } catch { return; } }

export interface Mix { base?: Bitmap; tint: [number, number, number]; glow?: Bitmap; glowTint: [number, number, number]; shade?: Bitmap; shadeForce: number }
/** Surface colour, darkened in its creases, with its own light on top. Tints are the colours people see, not linear ones. */
export async function mix(m: Mix): Promise<Bitmap | undefined> {
  if (!canvas()) return; const big = [m.base, m.glow, m.shade].filter(p => !!p); try {
    let w = 0, h = 0; for (const p of big) { if (!p.w) { const b = await createImageBitmap(new Blob([p.blob!.data as BlobPart])); p.w = b.width; p.h = b.height; b.close(); } if (p !== m.shade || !w) { w = Math.max(w, p.w); h = Math.max(h, p.h); } } const s = Math.min(1, 2048 / Math.max(w, h)); w = Math.max(1, Math.round(w * s)); h = Math.max(1, Math.round(h * s));
    const base = m.base && await pixels(m.base, w, h), glow = m.glow && await pixels(m.glow, w, h), shade = m.shade && await pixels(m.shade, w, h), o = new Uint8ClampedArray(w * h * 4), G = m.glowTint;
    for (let i = 0; i < o.length; i += 4) { const a = shade ? 1 - m.shadeForce * (1 - shade[i] / 255) : 1; for (let k = 0; k < 3; k++) { const c = (base ? base[i + k] : 255) * m.tint[k], e = glow ? glow[i + k] * G[k] : 0; o[i + k] = e > 2 ? Math.sqrt(c * c * a + e * e) : c * Math.sqrt(a); } o[i + 3] = base ? base[i + 3] : 255; }
    return { w, h, rgba: o };
  } catch { return; }
}
