import { Reader } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';
const TYPE: Record<string, string> = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif' };
// The browser decodes these itself. Only the size is read here; 0 means "ask the decoder".
const open: Open = (id, { bytes }) => {
  let w = 0, h = 0; const r = new Reader(bytes, false);
  if (id === 'png') { r.seek(16); w = r.u32(); h = r.u32(); }
  if (id === 'jpeg') { r.seek(2); while (r.left > 9) { if (r.u8() !== 0xff) continue; let m = r.u8(); while (m === 0xff) m = r.u8(); if (m === 0 || m === 1 || (m >= 0xd0 && m <= 0xd9)) continue; const n = r.u16(); if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { r.skip(1); h = r.u16(); w = r.u16(); break; } r.skip(n - 2); } }
  return { view: { kind: 'image', w, h, blob: { type: TYPE[id], data: bytes } }, facts: w ? { Dimensions: `${w} × ${h}` } : {} };
};
export default open;
