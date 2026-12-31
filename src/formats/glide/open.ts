import { Reader } from '../../core/bytes.ts';
import type { Open, View } from '../../core/types.ts';

// Narrow-channel compression stores brightnesses and two sets of signed
// 9-bit RGB offsets in big-endian words. Expand once for all mip levels.
function ncc(r: Reader) {
  const y = Array.from({ length: 16 }, () => r.u16() & 255);
  const shifts = Array.from({ length: 24 }, () => (r.u16() << 23) >> 23);
  const table = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const a = ((i >> 2) & 3) * 3, b = 12 + (i & 3) * 3;
    for (let c = 0; c < 3; c++) table[4 * i + 1 + c] = y[i >> 4] + shifts[a + c] + shifts[b + c];
  }
  return table;
}

const expand3 = (v: number) => (v << 5) | (v << 2) | (v >> 1);
const expand5 = (v: number) => (v << 3) | (v >> 2);

const open: Open = (_, { bytes }) => {
  const r = new Reader(bytes, false);
  const head = bytes.subarray(0, 4096);
  function line() {
    const end = head.indexOf(10, r.pos);
    if (end < 0) throw new Error('Incomplete 3DF header');
    const text = r.str(end - r.pos).trim();
    r.skip(1);
    return text;
  }
  if (!/^3df v1\.\d+$/.test(line())) throw new Error('Not a Glide texture');
  let fmt = line();
  while (fmt.startsWith('#')) fmt = line();
  fmt = fmt.toLowerCase().replace(/^color format:\s*/, '');
  const lod = /^lod range:\s*(\d+)\s+(\d+)$/i.exec(line());
  const ratio = /^aspect ratio:\s*([1248])\s+([1248])$/i.exec(line());
  if (!lod || !ratio || (ratio[1] !== '1' && ratio[2] !== '1')) throw new Error('Invalid 3DF header');
  const small = +lod[1], large = +lod[2], x = +ratio[1], y = +ratio[2];
  if (small < 1 || large > 256 || small > large || (small & (small - 1)) || (large & (large - 1)))
    throw new Error('Invalid 3DF mip range');

  const stride = ['rgb332', 'yiq', 'a8', 'i8', 'ai44', 'p8'].includes(fmt) ? 1
    : ['argb8332', 'ayiq8422', 'rgb565', 'argb1555', 'argb4444', 'ai88', 'ap88'].includes(fmt) ? 2
    : fmt === 'argb8888' || fmt === 'true' ? 4 : 0;
  if (!stride) throw new Error('Unsupported 3DF pixel format');
  const palette = fmt === 'p8' || fmt === 'ap88' ? r.bytes(1024)
    : fmt === 'yiq' || fmt === 'ayiq8422' ? ncc(r) : null;

  function pixel(v: number) {
    if (palette) {
      // The high byte of each palette entry is unused, even for AP88.
      const p = (v & 255) * 4;
      return [palette[p + 1], palette[p + 2], palette[p + 3], stride === 2 ? v >> 8 : 255];
    }
    switch (fmt) {
      case 'a8': return [255, 255, 255, v];
      case 'i8': return [v, v, v, 255];
      case 'ai44': {
        const i = (v & 15) * 17;
        return [i, i, i, (v >> 4) * 17];
      }
      case 'ai88': return [v & 255, v & 255, v & 255, v >> 8];
      case 'rgb332':
      case 'argb8332': return [expand3(v >> 5 & 7), expand3(v >> 2 & 7), (v & 3) * 85, stride === 2 ? v >> 8 : 255];
      case 'rgb565': {
        const g = v >> 5 & 63;
        return [expand5(v >> 11), (g << 2) | (g >> 4), expand5(v & 31), 255];
      }
      case 'argb1555': return [expand5(v >> 10 & 31), expand5(v >> 5 & 31), expand5(v & 31), (v >> 15) * 255];
      case 'argb4444': return [(v >> 8 & 15) * 17, (v >> 4 & 15) * 17, (v & 15) * 17, (v >> 12) * 17];
      default: return [v >> 16 & 255, v >> 8 & 255, v & 255, v >>> 24];
    }
  }

  const levels: { name: string; view: View }[] = [];
  // The LOD is the longer side. The shorter side stops shrinking at one.
  for (let size = large; size >= small; size /= 2) {
    const w = Math.max(1, size / y), h = Math.max(1, size / x);
    if (r.left < w * h * stride) throw new Error('Truncated 3DF mip level');
    const rgba = new Uint8Array(w * h * 4);
    for (let p = 0; p < rgba.length; p += 4) rgba.set(pixel(stride === 1 ? r.u8() : stride === 2 ? r.u16() : r.u32()), p);
    levels.push({ name: `${w} × ${h}`, view: { kind: 'image', w, h, rgba, pixelated: true } });
  }
  return { view: levels[0].view, also: levels.slice(1), facts: { Format: fmt.toUpperCase(), 'Mip levels': levels.length } };
};

export default open;
