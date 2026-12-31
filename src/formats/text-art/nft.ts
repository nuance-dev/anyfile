import type { Bytes, Opened } from '../../core/types.ts';
import { Cells, paint } from './cells.ts';
import { screen, table } from './glyphs.ts';

// ComputerCraft's default palette, in blit order (https://tweaked.cc/module/colors.html).
const palette = [
  0xf0f0f0, 0xf2b233, 0xe57fd8, 0x99b2f2, 0xdede6c, 0x7fcc19, 0xf2b2cc, 0x4c4c4c,
  0x999999, 0x4c99b2, 0xb266e5, 0x3366cc, 0x7f664c, 0x57a64e, 0xcc4c4c, 0x111111,
];

// Keep the 6:9 cell proportions with 8 × 18 glyphs and a 3:2 pixel aspect.
async function face() {
  const latin = await screen('latin'), pc = await screen(), bits = new Uint8Array(256 * 18);
  for (let c = 0; c < 256; c++) {
    const at = c * 18;
    if (c >= 128 && c < 160) {
      // The low five bits fill a 2 × 3 mosaic in reading order. Bottom right is always paper.
      for (let row = 0; row < 3; row++) {
        const pair = c >> (row * 2);
        bits.fill((pair & 1 ? 0xf0 : 0) | (pair & 2 ? 0x0f : 0), at + row * 6, at + row * 6 + 6);
      }
    } else if (c === 127) {
      for (let y = 0; y < 18; y++) bits[at + y] = 0x11 << (y % 4);
    } else {
      const src = c < 32 ? pc : latin;
      bits.set(src.bits.subarray(c * 16, c * 16 + 16), at + 1);
    }
  }
  return table(bits, 18);
}

// Nitrogen Fingers Text is a stream of single-byte characters. Measure the
// enclosing rectangle first: even a short file can have one very wide row.
function scan(b: Bytes, cells?: Cells) {
  let x = 0, y = 0, w = 0, fg = 0, bg = 15, colour = false;
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === 30 || c === 31) {
      if (++i >= b.length) throw new Error('Missing NFT colour');
      const index = '0123456789abcdef'.indexOf(String.fromCharCode(b[i]).toLowerCase());
      if (index < 0) throw new Error('Invalid NFT colour');
      if (c === 30) bg = index; else fg = index;
      colour = true;
    } else if (c === 10 || c === 13 && b[i + 1] === 10) {
      if (c === 13) i++;
      x = 0; y++; fg = 0; bg = 15;
    } else {
      cells?.put(x, y, c, fg, bg);
      w = Math.max(w, ++x);
    }
  }
  const h = y + (x ? 1 : 0);
  if (!colour || !w) throw new Error('No coloured text in NFT image');
  if (w > 1024 || h > 900 || w * h > 100000) throw new Error('NFT image too large');
  return { w, h };
}

export async function nft(b: Bytes): Promise<Opened> {
  if (b.length > 1024 * 1024) throw new Error('NFT file too large');
  const { w, h } = scan(b);
  const cells = new Cells(w);
  cells.back = 15;
  scan(b, cells);
  return {
    view: { kind: 'image', ...paint(cells, await face(), palette, w, h), pixelated: true, aspect: 1.5 },
    facts: { Size: `${w} × ${h} characters`, Font: 'Console substitute with ComputerCraft mosaics' },
  };
}
