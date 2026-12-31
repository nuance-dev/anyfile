// The smallest PNG writer that will do, for bitmaps that must sit on something else.
import { concat } from '../../core/bytes.ts';
const T = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1; return c; });
export async function png(w: number, h: number, rgba: Uint8Array): Promise<Uint8Array> {
  const raw = new Uint8Array(h * (w * 4 + 1)); for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const chunk = (id: string, d: Uint8Array) => { const o = new Uint8Array(12 + d.length), v = new DataView(o.buffer); v.setUint32(0, d.length); for (let i = 0; i < 4; i++) o[4 + i] = id.charCodeAt(i); o.set(d, 8); let c = -1; for (let i = 4; i < 8 + d.length; i++) c = T[(c ^ o[i]) & 255] ^ c >>> 8; v.setUint32(8 + d.length, ~c >>> 0); return o; };
  const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, w); v.setUint32(4, h); head[8] = 8; head[9] = 6; return concat([Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10), chunk('IHDR', head), chunk('IDAT', z), chunk('IEND', new Uint8Array())]);
}
