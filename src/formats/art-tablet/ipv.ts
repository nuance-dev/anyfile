import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { isPng } from './codecs.ts';

/** ibisPaint: a diary of everything done to the picture. Near the end it keeps the finished one as a PNG. */
export async function ipv(b: Bytes): Promise<Opened> {
  const r = new Reader(b, false); let w = 0, h = 0, best: Bytes | null = null;
  while (r.left >= 8) {
    const type = r.u32(), len = r.i32(); if (len < 0 || len > r.left) break; const d = r.bytes(len); r.skip(Math.min(4, r.left));
    if (type === 0x01000100 && len >= 16) { const v = new Reader(d, false).seek(8); w = v.u32(); h = v.u32(); }
    if (type === 0x01000500 && len > 60 && new Reader(d, false).seek(8).i32() === -1) for (let i = 12; i < Math.min(len - 24, 4096); i++) if (isPng(d, i)) { best = d.subarray(i); break; }
  }
  if (!best) throw new Error('no finished picture inside'); const p = new Reader(best, false).seek(16), pw = p.u32(), ph = p.u32();
  return { view: { kind: 'image', w: pw, h: ph, blob: { type: 'image/png', data: best.slice() } }, facts: { Dimensions: `${w || pw} × ${h || ph}`, Shown: w && pw < w ? `the preview, ${pw} × ${ph}` : undefined } };
}
