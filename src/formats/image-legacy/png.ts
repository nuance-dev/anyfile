import type { Img } from './px.ts';
const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; });
const crc = (b: Uint8Array) => { let c = -1; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; };
async function deflate(b: Uint8Array) { const s = new CompressionStream('deflate'), w = s.writable.getWriter(); void w.write(b as BufferSource).catch(() => {}); void w.close().catch(() => {}); return new Uint8Array(await new Response(s.readable).arrayBuffer()); }
/** For pictures that sit inside a drawing. */
export async function png({ w, h, rgba }: Img): Promise<Uint8Array> {
  const solid = rgba.every((v, i) => (i & 3) !== 3 || v === 255), n = solid ? 3 : 4, raw = new Uint8Array((w * n + 1) * h); for (let y = 0, o = 0, p = 0; y < h; y++) { raw[o++] = 0; for (let x = 0; x < w; x++, p += 4) { raw[o++] = rgba[p]; raw[o++] = rgba[p + 1]; raw[o++] = rgba[p + 2]; if (!solid) raw[o++] = rgba[p + 3]; } }
  const z = await deflate(raw), out = new Uint8Array(57 + z.length), v = new DataView(out.buffer); let p = 8; out.set([137, 80, 78, 71, 13, 10, 26, 10]); const put = (id: string, d: Uint8Array) => { v.setUint32(p, d.length); for (let i = 0; i < 4; i++) out[p + 4 + i] = id.charCodeAt(i); out.set(d, p + 8); v.setUint32(p + 8 + d.length, crc(out.subarray(p + 4, p + 8 + d.length))); p += 12 + d.length; };
  const ih = new Uint8Array(13), iv = new DataView(ih.buffer); iv.setUint32(0, w); iv.setUint32(4, h); ih[8] = 8; ih[9] = solid ? 2 : 6; put('IHDR', ih); put('IDAT', z); put('IEND', new Uint8Array()); return out;
}
export function base64(b: Uint8Array) { let s = ''; for (let i = 0; i < b.length; i += 24573) s += btoa(String.fromCharCode(...b.subarray(i, i + 24573))); return s; }
