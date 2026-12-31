import { zlibSync } from 'fflate';
const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
/** rgb or rgba rows, top first. */
export function png(w: number, h: number, px: Uint8Array): Uint8Array {
  const c = px.length >= w * h * 4 ? 4 : 3, raw = new Uint8Array((w * c + 1) * h); for (let y = 0; y < h; y++) raw.set(px.subarray(y * w * c, (y + 1) * w * c), y * (w * c + 1) + 1);
  const z = zlibSync(raw), o = new Uint8Array(57 + z.length), v = new DataView(o.buffer); o.set([137, 80, 78, 71, 13, 10, 26, 10]); let p = 8;
  const chunk = (t: string, d: Uint8Array) => { v.setUint32(p, d.length); for (let i = 0; i < 4; i++) o[p + 4 + i] = t.charCodeAt(i); o.set(d, p + 8); let r = 0xffffffff; for (let i = p + 4; i < p + 8 + d.length; i++) r = T[(r ^ o[i]) & 255] ^ r >>> 8; v.setUint32(p + 8 + d.length, ~r >>> 0); p += 12 + d.length; };
  const head = new Uint8Array(13), q = new DataView(head.buffer); q.setUint32(0, w); q.setUint32(4, h); head.set([8, c === 4 ? 6 : 2, 0, 0, 0], 8); chunk('IHDR', head); chunk('IDAT', z); chunk('IEND', new Uint8Array(0)); return o;
}
export const uri = (type: string, b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8190) s += btoa(String.fromCharCode(...b.subarray(i, i + 8190))); return `data:${type};base64,${s}`; };
