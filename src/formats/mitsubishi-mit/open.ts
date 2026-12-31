import type { Bytes, Open } from '../../core/types.ts';
import { sew } from '../embroidery-craft/sew.ts';
import { Pattern, STITCH } from '../embroidery-craft/stitch.ts';

// Each axis holds a sign, two command bits and five magnitude bits.
// Convert 0.2 mm steps to tenths of a millimetre. Machine Y points up.
const step = (b: number) => (b & 31) * (b & 128 ? -2 : 2);

export function decodeMit(bytes: Bytes) {
  if (bytes.length < 6 || bytes.length % 2 || bytes.length > 300_000)
    throw new Error('Invalid Mitsubishi stitch file length.');
  const pattern = new Pattern();
  let previous = -1, changes = 0, jumps = 0, line = false;
  for (let i = 0; i < bytes.length; i += 2) {
    const x = bytes[i], y = bytes[i + 1];
    const command = ((x & 0x60) >> 3) | ((y & 0x60) >> 5);
    if (command === 0) {
      if (bytes.subarray(i).some(b => b !== 0)) throw new Error('Invalid Mitsubishi end record.');
      // The cloth renderer falls back to joining moves when there are no sewn segments.
      if (!line) throw new Error('No sewn path in this design.');
      return { pattern, jumps };
    }
    if (command === 12) {
      if (++jumps > 20_000) throw new Error('Too many jumps to show the needle path.');
      pattern.trim(); // Never let a straight run of jumps turn into a long stitch.
      pattern.jump(step(x), -step(y));
    } else if (command === 4 || command === 5 || command === 7) {
      const dx = step(x), dy = -step(y);
      if (pattern.op.at(-1) === STITCH && (dx || dy)) line = true;
      pattern.stitch(dx, dy);
    } else if (command === 8 && previous === 7) {
      // The preceding 7 is itself a stitch. Only the following 8 changes thread.
      if (++changes > 1024) throw new Error('Too many thread changes.');
      pattern.color();
    } else {
      throw new Error('Unsupported Mitsubishi stitch command.');
    }
    previous = command;
  }
  throw new Error('Missing Mitsubishi end record.');
}

export default (function open(_, { bytes }) {
  const { pattern, jumps } = decodeMit(bytes);
  return sew(pattern, { Jumps: jumps.toLocaleString('en') });
}) satisfies Open;
