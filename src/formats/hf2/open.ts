import { Reader, concat } from '../../core/bytes.ts';
import type { Bytes, Open } from '../../core/types.ts';
import { show } from '../sky-earth/ground.ts';

const maxBytes = 72 * 1024 * 1024;

// HFZ wraps a whole HF2 stream. Require the gzip trailer and stop expanding at the limit.
async function unzip(bytes: Bytes) {
  // Reject excessive declarations early, but never rely on ISIZE to bound the output.
  if (bytes.length < 18 || new Reader(bytes, true, bytes.length - 4).u32() > maxBytes)
    throw new Error('Invalid or oversized compressed heightfield');
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return concat(chunks);
    if ((size += value.length) > maxBytes) {
      await reader.cancel();
      throw new Error('The expanded heightfield is too large');
    }
    chunks.push(value);
  }
}

export function heights(bytes: Bytes) {
  const r = new Reader(bytes);
  if (r.str(4) !== 'HF2\0' || r.u16() !== 0) throw new Error('Expected an HF2 version 0 heightfield');
  const w = r.u32(), h = r.u32(), tile = r.u16(), precision = r.f32(), spacing = r.f32(), extra = r.u32();
  if (w < 2 || h < 2 || w > 5000 || h > 5000 || w * h > 4096 ** 2 || !tile)
    throw new Error('Invalid or oversized heightfield');
  if (!(spacing > 0 && Number.isFinite(spacing) && precision > 0 && Number.isFinite(precision)))
    throw new Error('Invalid heightfield spacing or precision');
  r.bytes(extra); // Extended headers can include georeferencing. Only the local grid is displayed.

  // At least one byte per cell, four more per tile row, and two floats per tile.
  const across = Math.ceil(w / tile), rows = Math.ceil(h / tile);
  if (r.left < w * h + across * (4 * h + 8 * rows)) throw new Error('The heightfield is cut short');
  const z = new Float32Array(w * h);
  // Tiles run west to east starting at the south edge. Rows inside each tile start at its south too.
  for (let y = 0; y < h; y += tile) for (let x = 0; x < w; x += tile) {
    const scale = r.f32(), offset = r.f32();
    if (!(scale > 0 && Number.isFinite(scale) && Number.isFinite(offset))) throw new Error('Invalid tile scale or offset');
    const width = Math.min(tile, w - x), height = Math.min(tile, h - y);
    for (let j = 0; j < height; j++) {
      const n = r.u8();
      if (n !== 1 && n !== 2 && n !== 4) throw new Error('Invalid height difference size');
      let q = r.i32(), at = (h - 1 - y - j) * w + x;
      for (let i = 0; i < width; i++) {
        if (i) q += n === 1 ? r.i8() : n === 2 ? r.i16() : r.i32();
        const v = Math.fround(offset + scale * q);
        if (q < -2147483648 || q > 2147483647 || !Number.isFinite(v)) throw new Error('Height out of range');
        z[at++] = v;
      }
    }
  }
  if (r.left) throw new Error('Unexpected data after the heightfield');
  return { w, h, z, dx: spacing, dy: spacing, metres: true,
    facts: { 'Vertical precision': `${Number(precision.toPrecision(6))} m`, 'Extended header': extra ? 'Local grid only' : undefined } };
}

const open: Open = async (_, { bytes }) => {
  if (bytes.length > maxBytes) throw new Error('The heightfield is too large');
  const grid = heights(bytes[0] === 31 && bytes[1] === 139 ? await unzip(bytes) : bytes);
  const result = show(grid);
  // Extreme spacing and an isolated spike can overflow the renderer's normalised Float32 positions.
  const surface = result.also?.[0].view;
  if (surface?.kind === 'mesh' && surface.meshes.some(m => !m.positions.every(Number.isFinite)))
    throw new Error('Heightfield scale out of range');
  return result;
};
export default open;
