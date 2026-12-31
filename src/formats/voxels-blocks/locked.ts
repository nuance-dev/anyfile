import { inflate, Reader, type Zip } from '../../core/bytes.ts';
/** Older Studio files are locked with one key that is the same for everybody. */
const KEY = 'soho0909', T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
export async function unlock(z: Zip, path: string) {
  const e = z.entries.get(path); if (!e) throw new Error(`no ${path}`); if (!e.encrypted) return z.read(path); const r = new Reader(z.b, true, e.at + 26), n = r.u16() + r.u16(), d = z.b.slice(e.at + 30 + n, e.at + 30 + n + e.packed), k = [0x12345678, 0x23456789, 0x34567890], crc = (c: number, b: number) => (T[(c ^ b) & 255] ^ c >>> 8) >>> 0;
  const feed = (b: number) => { k[0] = crc(k[0], b); k[1] = Math.imul(k[1] + (k[0] & 255) >>> 0, 134775813) + 1 >>> 0; k[2] = crc(k[2], k[1] >>> 24); }; for (const c of KEY) feed(c.charCodeAt(0)); for (let i = 0; i < d.length; i++) { const t = (k[2] | 2) & 0xffff; d[i] ^= Math.imul(t, t ^ 1) >>> 8 & 255; feed(d[i]); }
  const body = d.subarray(12); return e.method === 8 ? inflate(body, 'deflate-raw') : body;
}
