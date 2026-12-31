import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { isPng } from './codecs.ts';

/** ArtRage: a small preview, then the whole painting as a PNG, then the layers and tools. */
export async function ptg(b: Bytes): Promise<Opened> {
  let i = 44; const stop = Math.min(b.length - 32, 70000); while (i < stop && !isPng(b, i)) i++; if (i >= stop) throw new Error('no painting inside'); const v = new DataView(b.buffer, b.byteOffset, b.length); let W = 0, H = 0, best: { at: number; size: number; w: number; h: number } | null = null;
  W = v.getInt32(i - 20, true); H = v.getInt32(i - 16, true);
  for (let at = i, n = 0; n < 50 && at >= 12 && at + 24 < b.length; n++) { const size = v.getUint32(at - 8, true); if (isPng(b, at) && at + size <= b.length) { const w = v.getUint32(at + 16), h = v.getUint32(at + 20); if (!best || w * h > best.w * best.h) best = { at, size, w, h }; } if (b[at - 9] !== 0xff || b[at - 10]) break; at += size + 12; }
  if (!best) throw new Error('cut short'); const small = W > 0 && H > 0 && best.w < W;
  return { view: { kind: 'image', w: best.w, h: best.h, blob: { type: 'image/png', data: new Reader(b).seek(best.at).bytes(best.size).slice() } }, facts: { Dimensions: small ? `${W} × ${H}` : `${best.w} × ${best.h}`, Shown: small ? `the preview, ${best.w} × ${best.h}` : undefined } };
}
