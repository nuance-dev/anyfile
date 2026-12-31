import { Reader } from '../../core/bytes.ts';
import { orientation } from '../../core/exif.ts';
import type { Open } from '../../core/types.ts';
const TYPE: Record<string, string> = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif' };
// The browser decodes these itself. Only the size is read here; 0 means "ask the decoder".
const open: Open = (id, { bytes }) => {
  let w = 0, h = 0; const r = new Reader(bytes, false);
  if (id === 'png') { r.seek(16); w = r.u32(); h = r.u32(); }
  if (id === 'jpeg') {
    r.seek(2);
    let turn = 0;
    while (r.left >= 4) {
      if (r.u8() !== 0xff) break;
      let m = r.u8(); while (m === 0xff && r.left) m = r.u8();
      if (m === 0xda || m === 0xd9 || r.left < 2) break;
      if (m === 0 || m === 1 || (m >= 0xd0 && m <= 0xd8)) continue;
      const n = r.u16() - 2;
      if (n < 0 || n > r.left) break;
      const end = r.pos + n;
      if (!turn && m === 0xe1 && n >= 6 && r.str(6) === 'Exif\0\0') turn = orientation(bytes.subarray(r.pos, end));
      if (!w && n >= 5 && m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        r.skip(1); h = r.u16(); w = r.u16();
      }
      if (turn && w) break;
      r.seek(end);
    }
    // The browser turns the blob on decode. Only the dimensions need changing here.
    if (turn > 4) [w, h] = [h, w];
  }
  return { view: { kind: 'image', w, h, blob: { type: TYPE[id], data: bytes } }, facts: w ? { Dimensions: `${w} × ${h}` } : {} };
};
export default open;
