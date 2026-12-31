import { Reader, concat, inflate } from '../../core/bytes.ts';
import type { Blobby, Bytes } from '../../core/types.ts';
import { pix, type Pix } from './raster.ts';

export const isPng = (b: Bytes) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
const CH: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** Every kind of PNG, to pixels. Works without a browser. */
export async function png(b: Bytes): Promise<Pix> {
  if (!isPng(b)) throw new Error('not a PNG'); const r = new Reader(b, false, 8); let w = 0, h = 0, bits = 8, type = 6, lace = 0, pal: Bytes | undefined, trns: Bytes | undefined; const data: Bytes[] = [];
  while (r.left >= 12) { const n = r.u32(), k = r.str(4), at = r.pos; if (k === 'IEND') break; const c = b.subarray(at, Math.min(b.length, at + n)); if (k === 'IHDR') { w = r.u32(); h = r.u32(); bits = r.u8(); type = r.u8(); r.skip(2); lace = r.u8(); } else if (k === 'PLTE') pal = c; else if (k === 'tRNS') trns = c; else if (k === 'IDAT') data.push(c); r.seek(at + n + 4); }
  const ch = CH[type]; if (!ch || ![1, 2, 4, 8, 16].includes(bits)) throw new Error('bad PNG'); const out = pix(w, h), D = out.rgba, raw = await inflate(concat(data), 'deflate', (w * ch * bits / 8 + 2) * h * 2 + 1024), bpp = Math.max(1, ch * bits >> 3), max = (1 << bits) - 1; let p = 0;
  const key = trns && (type === 0 || type === 2) ? Array.from({ length: ch }, (_, i) => trns![i * 2] << 8 | trns![i * 2 + 1]) : null;
  for (const [x0, y0, dx, dy] of lace ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]]) {
    const pw = Math.ceil((w - x0) / dx), ph = Math.ceil((h - y0) / dy); if (pw <= 0 || ph <= 0) continue; const n = Math.ceil(pw * ch * bits / 8); let prev = new Uint8Array(n);
    for (let y = 0; y < ph; y++) {
      if (p >= raw.length) return out; const f = raw[p++], line = new Uint8Array(n); line.set(raw.subarray(p, p + n)); p += n;
      if (f) for (let i = 0; i < n; i++) { const a = i >= bpp ? line[i - bpp] : 0, u = prev[i], c = i >= bpp ? prev[i - bpp] : 0; if (f === 1) line[i] += a; else if (f === 2) line[i] += u; else if (f === 3) line[i] += a + u >> 1; else { const q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c); line[i] += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; } }
      const get = (i: number) => bits === 8 ? line[i] : bits === 16 ? line[i * 2] << 8 | line[i * 2 + 1] : line[i * bits >> 3] >> 8 - bits - (i * bits & 7) & max, to8 = bits === 16 ? (v: number) => v >> 8 : (v: number) => v * 255 / max;
      for (let x = 0; x < pw; x++) {
        const d = ((y0 + y * dy) * w + x0 + x * dx) * 4;
        if (type === 3) { const c = get(x); if (pal && c * 3 + 2 < pal.length) { D[d] = pal[c * 3]; D[d + 1] = pal[c * 3 + 1]; D[d + 2] = pal[c * 3 + 2]; } D[d + 3] = trns && c < trns.length ? trns[c] : 255; }
        else { const o = x * ch, v = get(o); if (ch < 3) { D[d] = D[d + 1] = D[d + 2] = to8(v); D[d + 3] = ch === 2 ? to8(get(o + 1)) : key && key[0] === v ? 0 : 255; } else { const g = get(o + 1), e = get(o + 2); D[d] = to8(v); D[d + 1] = to8(g); D[d + 2] = to8(e); D[d + 3] = ch === 4 ? to8(get(o + 3)) : key && key[0] === v && key[1] === g && key[2] === e ? 0 : 255; } }
      }
      prev = line;
    }
  }
  return out;
}

export const mime = (b: Bytes) => isPng(b) ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x52 && b[8] === 0x57 ? 'image/webp' : b[0] === 0x47 && b[1] === 0x49 ? 'image/gif' : '';
/** Any picture to pixels. Kinds other than PNG need the browser's own decoder. */
export async function picture(b: Bytes): Promise<Pix> {
  if (isPng(b)) return png(b); const type = mime(b); if (!type) throw new Error('unknown picture');
  const m = await createImageBitmap(new Blob([b as BlobPart], { type })), c = new OffscreenCanvas(m.width, m.height), g = c.getContext('2d')!; g.drawImage(m, 0, 0); const d = g.getImageData(0, 0, m.width, m.height); return { w: m.width, h: m.height, rgba: new Uint8Array(d.data.buffer) };
}
export const fromBase64 = (s: string) => { const t = atob(s.slice(s.indexOf(',') + 1).replace(/\s/g, '')), b = new Uint8Array(t.length); for (let i = 0; i < b.length; i++) b[i] = t.charCodeAt(i); return b; };

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
/** Pixels to a PNG, for pictures that go inside an SVG. */
export async function toPng(p: Pix): Promise<Blobby> {
  const raw = new Uint8Array((p.w * 4 + 1) * p.h); for (let y = 0; y < p.h; y++) raw.set(p.rgba.subarray(y * p.w * 4, (y + 1) * p.w * 4), y * (p.w * 4 + 1) + 1);
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const part = (k: string, d: Uint8Array) => { const o = new Uint8Array(d.length + 12), v = new DataView(o.buffer); v.setUint32(0, d.length); for (let i = 0; i < 4; i++) o[4 + i] = k.charCodeAt(i); o.set(d, 8); let c = 0xffffffff; for (let i = 4; i < d.length + 8; i++) c = CRC[(c ^ o[i]) & 255] ^ c >>> 8; v.setUint32(d.length + 8, ~c >>> 0); return o; };
  const h = new Uint8Array(13), v = new DataView(h.buffer); v.setUint32(0, p.w); v.setUint32(4, p.h); h[8] = 8; h[9] = 6;
  return { type: 'image/png', data: concat([Uint8Array.of(0x89, 80, 78, 71, 13, 10, 26, 10), part('IHDR', h), part('IDAT', z), part('IEND', new Uint8Array())]) };
}
