// JPEG XR (HD Photo) through jxrlib. Windows saves HDR screenshots this way, as half floats.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { icc, show, spread, type Space } from './colour.ts';
import { dims, fn, once, room } from './kit.ts';

interface Info { channels: number; colorFormat: string; bitDepth: string; bitsPerPixel: number; hasAlpha: boolean; premultipledAlpha: boolean; bgr: boolean }
interface Lib { decode(b: Uint8Array): { width: number; height: number; pixelInfo: Info; bytes: Uint8Array } }
const lib = once(async () => fn<(o: object) => Promise<Lib>>(await import('jpegxr'))({ print() {}, printErr() {} }));

/** Tags of the first picture: a TIFF directory with its own numbers. */
function tags(b: Bytes) { const r = new Reader(b, true, 4), at = r.u32(), out = new Map<number, { at: number; n: number; v: number }>(); r.seek(at); const n = Math.min(r.u16(), 200); for (let i = 0; i < n; i++) { const t = r.u16(), k = r.u16(), c = r.u32(), p = r.pos, v = r.u32(); out.set(t, { at: c * ([0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8][k] ?? 1) > 4 ? v : p, n: c, v: k === 3 ? v & 0xffff : v }); } return out; }
const half = (h: number) => { const e = h >> 10 & 31, f = h & 1023, s = h >> 15 ? -1 : 1; return e === 0 ? s * f * 2 ** -24 : e === 31 ? 0 : s * (1 + f / 1024) * 2 ** (e - 15); };

export async function jxr(b: Bytes): Promise<Opened> {
  const t = tags(b), W = t.get(0xbc80)?.v ?? 0, H = t.get(0xbc81)?.v ?? 0; room(W, H); const m = await lib(), { width: w, height: h, pixelInfo: q, bytes: d } = m.decode(b as Uint8Array), n = w * h, bpp = q.bitsPerPixel, st = d.length / h, v = new DataView(d.buffer, d.byteOffset, d.byteLength), c = t.get(0x8773), prof: Space | null = c && c.at + c.n <= b.length ? icc(b.subarray(c.at, c.at + c.n)) : null;
  const facts: Opened['facts'] = { Dimensions: dims(w, h) }; let ch = Math.max(1, Math.min(4, q.channels)), rgba: Uint8Array; const kind = q.bitDepth, cmyk = /CMYK/i.test(q.colorFormat);
  if (/32Float|16Float|16Fixed|32Fixed/.test(kind)) {
    const wide = /^32/.test(kind), size = wide ? 4 : 2, per = Math.round(bpp / 8 / size), f = new Float32Array(n * 4), get = kind === '32Float' ? (o: number) => v.getFloat32(o, true) : kind === '16Float' ? (o: number) => half(v.getUint16(o, true)) : kind === '16Fixed' ? (o: number) => v.getInt16(o, true) / 8192 : (o: number) => v.getInt32(o, true) / 16777216;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const o = y * st + x * per * size; for (let k = 0; k < 3; k++) f[i + k] = get(o + (per >= 3 ? k : 0) * size); f[i + 3] = q.hasAlpha && per === 4 ? get(o + 3 * size) : 1; }
    rgba = show(f, 1, { curve: x => x, m: null, hdr: 'linear' }); facts.Light = 'high dynamic range';
  } else if (kind === '8' || kind === '16') {
    const size = kind === '8' ? 1 : 2, max = size === 1 ? 255 : 65535, per = Math.round(bpp / 8 / size); ch = Math.min(ch, per); const s = size === 1 ? new Uint8Array(n * ch) : new Uint16Array(n * ch); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * st + x * per * size; for (let k = 0; k < ch; k++) s[i++] = size === 1 ? d[o + k] : v.getUint16(o + k * 2, true); }
    if (cmyk && ch === 4) { for (let i = 0; i < s.length; i += 4) { const k = 1 - s[i + 3] / max; for (let j = 0; j < 3; j++) s[i + j] = (max - s[i + j]) * k; s[i + 3] = max; } } const px = spread(s, ch, n, max); if (ch === 4 && !cmyk && !q.hasAlpha) for (let i = 3; i < px.length; i += 4) px[i] = max;
    if (q.bgr) for (let i = 0; i < px.length; i += 4) { const x = px[i]; px[i] = px[i + 2]; px[i + 2] = x; } if (q.premultipledAlpha && ch === 4) for (let i = 0; i < px.length; i += 4) { const a = px[i + 3]; if (a) for (let j = 0; j < 3; j++) px[i + j] = Math.min(max, px[i + j] * max / a); } rgba = show(px, max, cmyk ? null : prof); if (size === 2) facts['Colour depth'] = '16 bit';
  } else {
    const o = new Uint8Array(n * 4), bits = kind === '1' ? 1 : kind === '10' ? 10 : /565/.test(kind) || kind === '6' ? 6 : 5; for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { o[i + 3] = 255; if (bits === 1) { o[i] = o[i + 1] = o[i + 2] = d[y * st + (x >> 3)] >> (7 - (x & 7)) & 1 ? 255 : 0; continue; } if (bits === 10) { const p = v.getUint32(y * st + x * 4, true); o[i + 2] = (p & 1023) >> 2; o[i + 1] = (p >> 10 & 1023) >> 2; o[i] = (p >> 20 & 1023) >> 2; continue; } const p = v.getUint16(y * st + x * 2, true); if (bits === 6) { o[i] = (p >> 11) * 255 / 31; o[i + 1] = (p >> 5 & 63) * 255 / 63; } else { o[i] = (p >> 10 & 31) * 255 / 31; o[i + 1] = (p >> 5 & 31) * 255 / 31; } o[i + 2] = (p & 31) * 255 / 31; } rgba = o;
  }
  // Screen capture tools leave the alpha empty. A picture that is wholly invisible was not meant to be.
  let seen = false; for (let i = 3; i < rgba.length && !seen; i += 4) seen = rgba[i] > 0; if (!seen) for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  return { view: { kind: 'image', w, h, rgba }, facts };
}
