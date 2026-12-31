import type { Bytes, Open } from '../../core/types.ts';

const w = 240, h = 64, size = w * h / 8;

// The high bit distinguishes a repeated byte from a literal block.
// Packets can span scanlines. Together they must fill one screen.
function unpack(bytes: Bytes): Bytes {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x47 || bytes[2] !== 1) throw new Error('Invalid PGC signature');
  const screen = new Uint8Array(size);
  let dst = 0;
  for (let src = 3; src < bytes.length;) {
    const tag = bytes[src++], count = tag & 127, repeat = tag >= 128;
    const end = src + (repeat ? 1 : count);
    if (!count || end > bytes.length || dst + count > size) throw new Error('Invalid PGC packet');
    if (repeat) screen.fill(bytes[src], dst, dst + count);
    else screen.set(bytes.subarray(src, end), dst);
    dst += count;
    src = end;
  }
  if (dst !== size) throw new Error('Incomplete PGC screen');
  return screen;
}

const open: Open = (id, { bytes }) => {
  const screen = id === 'pgc' ? unpack(bytes) : bytes;
  if (screen.length !== size) throw new Error('A Portfolio screen is exactly 1,920 bytes');
  const rgba = new Uint8Array(w * h * 4).fill(255);
  for (let i = 0; i < w * h; i++) {
    if (screen[i >> 3] & (0x80 >> (i & 7))) rgba.fill(0, i * 4, i * 4 + 3);
  }
  return { view: { kind: 'image', w, h, rgba, pixelated: true } };
};

export default open;
