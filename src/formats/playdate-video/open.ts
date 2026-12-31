import { Reader } from '../../core/bytes.ts';
import type { Bytes, Open } from '../../core/types.ts';

// Each picture is its own zlib stream. Require an exact bitmap and a clean
// end of stream, since one damaged delta would affect every following frame.
async function unpack(data: Bytes, size: number) {
  if (data.length > 2 * size + 1024) throw new Error('Oversized Playdate frame');
  const stream = new Blob([new Uint8Array(data)]).stream().pipeThrough(new DecompressionStream('deflate'));
  const reader = stream.getReader(), pixels = new Uint8Array(size);
  let pos = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (pos + value.length > size) {
      await reader.cancel();
      throw new Error('Oversized Playdate bitmap');
    }
    pixels.set(value, pos);
    pos += value.length;
  }
  if (pos !== size) throw new Error('Incomplete Playdate bitmap');
  return pixels;
}

const open: Open = async (_, { bytes }) => {
  const r = new Reader(bytes);
  if (r.str(12) !== 'Playdate VID' || r.u32() !== 0) throw new Error('Not a Playdate video');
  const count = r.u16(), reserved = r.u16(), fps = r.f32(), w = r.u16(), h = r.u16();
  if (!count || reserved || !(fps > 0 && fps < 100) || !w || !h || w > 4096 || h > 4096)
    throw new Error('Invalid Playdate video header');

  // Offsets are relative to the end of the table. The low two bits give
  // the picture type, with a final type-zero entry delimiting the last frame.
  const base = r.pos + 4 * (count + 1), stride = Math.ceil(w / 8);
  if (base > bytes.length) throw new Error('Incomplete Playdate frame table');
  const table = Array.from({ length: count + 1 }, () => r.u32());
  if ((table[count] & 3) || base + (table[count] >>> 2) > bytes.length)
    throw new Error('Invalid Playdate video end');
  for (let i = 0; i < count; i++) {
    if (!(table[i] & 3) || (table[i] >>> 2) >= (table[i + 1] >>> 2))
      throw new Error('Invalid Playdate frame table');
  }

  // The image view holds all RGBA pictures at once. Limit total memory and
  // the number of decompressions even for videos with very small dimensions.
  const limit = Math.min(count, 2048, Math.floor(32e6 / (w * h)));
  const frames = [];
  let previous: Uint8Array | undefined;
  for (let i = 0; i < limit; i++) {
    const type = table[i] & 3, start = base + (table[i] >>> 2), end = base + (table[i + 1] >>> 2);
    let data = bytes.subarray(start, end);
    if (type === 3) {
      // A combined frame stores a key picture followed by a reverse delta.
      // Forward playback needs only the length-prefixed key picture.
      const frame = new Reader(data), length = frame.u16();
      if (!length || length >= frame.left) throw new Error('Invalid combined Playdate frame');
      data = frame.bytes(length);
    }
    const bits = await unpack(data, stride * h);
    if (type === 2) {
      if (!previous) throw new Error('Missing initial Playdate frame');
      for (let j = 0; j < bits.length; j++) bits[j] ^= previous[j];
    }
    previous = bits;
    const rgba = new Uint8Array(w * h * 4);
    for (let y = 0, p = 0; y < h; y++) {
      for (let x = 0; x < w; x++, p += 4) {
        const white = bits[y * stride + (x >> 3)] & (128 >> (x & 7));
        rgba[p] = rgba[p + 1] = rgba[p + 2] = white ? 255 : 0;
        rgba[p + 3] = 255;
      }
    }
    frames.push({ rgba, ms: 1000 / fps });
  }
  return {
    view: { kind: 'image', w, h, frames, pixelated: true },
    facts: { Dimensions: `${w} × ${h}`, Pictures: count, 'Frame rate': `${fps} fps`, Shown: limit < count ? `First ${limit} frames` : undefined },
  };
};
export default open;
