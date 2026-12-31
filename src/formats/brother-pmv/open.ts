import { Reader } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';
import { sew } from '../embroidery-craft/sew.ts';
import { Pattern } from '../embroidery-craft/stitch.ts';

export default (function open(_, { bytes }) {
  const r = new Reader(bytes);
  if (bytes.length < 104 || bytes.length > 1024 * 1024 || r.str(8) !== '#PMV0001') throw new Error('Invalid Brother stitch file.');
  r.seek(100);
  const pattern = new Pattern();
  for (;;) {
    const count = r.u16(), size = r.u16();
    if (count === 0 && size === 256) break; // Machine adjustment tables follow the stitches.
    if (!count || size !== 2 * count || size >= 256 || size > r.left || pattern.op.length + count > 4096)
      throw new Error('Invalid Brother stitch block.');
    for (let i = 0; i < count; i++) {
      const feed = r.u8(), needle = r.u8();
      if (feed >= 64 || needle >= 32) throw new Error('Invalid Brother stitch position.');
      // Quarter millimetres. Fabric feed is relative across blocks, needle position is absolute and positive up.
      const dx = feed >= 32 ? feed - 64 : feed;
      const y = needle >= 16 ? needle - 32 : needle;
      pattern.to(pattern.x + dx * 2.5, -y * 2.5);
    }
  }
  return sew(pattern, { Preview: 'One pattern at its original size, without machine adjustments' });
}) satisfies Open;
