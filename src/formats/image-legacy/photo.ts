import { ascii, concat } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { DHT, jpeg, markers, QT, turn } from './jpg.ts';
import { flip, packbits, bits, u32, w32, type Img } from './px.ts';
import { several } from './small.ts';

/** Seattle FilmWorks put photo rolls on floppies as JPEGs with their markers renamed. */
export async function sfw({ bytes: b }: Input): Promise<Img | Opened> {
  const at: number[] = []; const id = ascii(b, 0, 6); if (id.startsWith('SFW95') || id.startsWith('SFW98') && b.length > 2e5) for (let p = 1; p < b.length - 40; p++) if (b[p] === 0x53 && b[p + 1] === 0x46 && b[p + 2] === 0x57 && b[p + 3] === 0x39 && b[p + 5] === 0x41) at.push(p); if (!at.length) at.push(0);
  const out: Img[] = []; for (let i = 0; i < at.length && i < 60; i++) out.push(await one(b.subarray(at[i], at[i + 1] ?? b.length))); return several(out);
}
const NAME: Record<number, number> = { 0xc8: 0xd8, 0xd0: 0xe0, 0xcb: 0xdb, 0xa0: 0xc0, 0xa4: 0xc4, 0xca: 0xda, 0xc9: 0xd9 };
async function one(b: Bytes): Promise<Img> {
  let p = 0; while (p < b.length - 4 && !(b[p] === 0xff && (b[p + 1] === 0xc8 && b[p + 2] === 0xff && b[p + 3] === 0xd0 || b[p + 1] === 0xd8 && b[p + 2] === 0xff))) p++; if (p >= b.length - 4) throw new Error('no picture inside'); const d = b.slice(p);
  if (d[1] === 0xc8) { d[1] = 0xd8; for (let q = 2; q + 4 < d.length && d[q] === 0xff;) { const m = d[q + 1] = NAME[d[q + 1]] ?? d[q + 1]; if (m === 0xda) break; if (m === 0xe0) d.set([0x4a, 0x46, 0x49, 0x46, 0, 1, 1], q + 4); q += 2 + (d[q + 2] << 8 | d[q + 3]); } for (let q = markers(d).at(-1)?.at ?? 2; q + 1 < d.length; q++) if (d[q] === 0xff && d[q + 1] === 0xc9) { d[q + 1] = 0xd9; return flip(await jpeg(d.subarray(0, q + 2), { ycc: true })); } }
  else for (const m of markers(d)) if (m.m === 0xe0) d.set([0x4a, 0x46, 0x49, 0x46, 0, 1, 1], m.at + 4);
  return flip(await jpeg(d, { ycc: true }));
}
/** Konica's floppy scans and other Pegasus files: a JPEG without its tables, behind a bitmap header. */
export async function kqp({ bytes: b }: Input): Promise<Img> {
  const d = b.subarray(u32(b, 10)); if (d[0] !== 0xff || d[1] !== 0xd8) throw new Error('no picture inside'); const l = markers(d), pic = l.find(m => m.m === 0xe1 && ascii(d, m.at + 4, 3) === 'PIC'), parts: Bytes[] = [d.subarray(0, 2)]; if (!pic) throw new Error('no settings inside');
  const quant = (t: number, s: number) => concat([new Uint8Array([0xff, 0xdb, 0, 67, t]), QT[t].map(v => Math.max(1, Math.min(255, v * s / 32)))]);
  if (!l.some(m => m.m === 0xdb)) parts.push(quant(0, d[pic.at + 9]), quant(1, d[pic.at + 10])); if (!l.some(m => m.m === 0xc4)) parts.push(DHT); for (const m of l) if (m.m === 0xda) parts.push(d.subarray(m.at)); else if (![0xe0, 0xe1, 0xe2].includes(m.m)) parts.push(d.subarray(m.at, m.at + m.n));
  return turn(await jpeg(concat(parts), { ycc: true }), [4, 1, 5, 6, 2, 3, 7, 8][pic.n >= 12 ? d[pic.at + 11] & 7 : 1]);
}
export function macpaint({ bytes: b }: Input): Img {
  let p = 512; if (b.length > 640 && b[0] === 0 && b[1] > 0 && b[1] < 64 && (ascii(b, 65, 4) === 'PNTG' || w32(b, 128) <= 3 && w32(b, 0) > 3)) p = 640; const r = packbits(b, p, b.length, 51840); if (r.at < b.length - 60000) throw new Error('not a page');
  return { ...bits(r.out, 0, 72, 576, 720), facts: { Name: p === 640 ? new TextDecoder('macintosh').decode(b.subarray(2, 2 + b[1])) : undefined } };
}
