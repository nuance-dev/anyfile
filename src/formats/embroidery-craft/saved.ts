// Designs whose stitches are kept in a private way. Both programs save a small picture of the finished work inside the file, and that is what is shown.
import { inflate } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { streams } from '../publishing/ole.ts';

const NOTE = 'The preview saved in the file, not the stitches';
const at32 = (b: Bytes, i: number) => i + 4 <= b.length ? (b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24) >>> 0 : 0;
function picture(b: Bytes, facts: Opened['facts']): Opened | undefined {
  if (b[0] === 0x42 && b[1] === 0x4d && b.length > 60) { const w = at32(b, 18), h = Math.abs(at32(b, 22) | 0); if (w && h && w < 5000 && h < 5000) return { view: { kind: 'image', w, h, blob: { type: 'image/bmp', data: b.slice() } }, facts: { ...facts, Shown: NOTE } }; }
  if (b[0] === 0xff && b[1] === 0xd8) for (let i = 2; i + 9 < b.length && b[i] === 0xff;) { const m = b[i + 1]; if (m >= 0xc0 && m <= 0xc3) return { view: { kind: 'image', w: b[i + 7] << 8 | b[i + 8], h: b[i + 5] << 8 | b[i + 6], blob: { type: 'image/jpeg', data: b.slice() } }, facts: { ...facts, Shown: NOTE } }; i += 2 + (b[i + 2] << 8 | b[i + 3]); }
}
export async function wilcom(b: Bytes): Promise<Opened> {
  const all = streams(b), names = [...all.keys()]; if (!names.some(n => /DESIGN_ICON|TRUEVIEW_ICON|^Contents$/.test(n))) throw new Error('not a Wilcom design');
  for (const want of ['TRUEVIEW_ICON', 'DESIGN_ICON']) { const k = names.find(n => n.endsWith(want)), v = k && all.get(k); if (!v || v.length < 12 || at32(v, 0) > 5e7) continue; try { const o = picture(await inflate(v.subarray(4), 'deflate'), undefined); if (o) return o; } catch { /* the smaller picture may still be whole */ } }
  throw new Error('This design has no preview saved, and its stitches can only be read by Wilcom.');
}
export function janomeClf(b: Bytes): Opened {
  for (let i = 10; i < Math.min(b.length - 60, 4096); i++) if (b[i] === 0x42 && b[i + 1] === 0x4d) { const n = at32(b, i + 2); if (n > 60 && i + n <= b.length && at32(b, i + 14) === 40) { const o = picture(b.subarray(i, i + n), undefined); if (o) return o; } }
  throw new Error('This design has no preview saved, and its stitches can only be read by Janome Digitizer.');
}
