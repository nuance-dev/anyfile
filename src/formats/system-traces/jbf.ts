import { Reader } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { narrow, when } from './kit.ts';
import { wall, type Small } from './shell.ts';

// The small pictures Paint Shop Pro leaves beside the photos it has shown (pspbrwse.jbf).
// Layout and the fixed colors of version 1 after Deark by Jason Summers (MIT) and jbfinspect (no rights reserved).
const COLORS = 'AAAA/////wAAAP4AAAD+//8A/wD/AP//Dw8PFxcXHx8fJycnODg4QEBASEhIT09PYGBgaGhocHBwgICAl5eXoKCgsLCwuLi4v7+/yMjI2dnZ4ODg6Ojo8PDwwAAAFwYGJwUGQAsLUA8PaBcXgBcXmBsboB8guCMkyCco4Csr8S8v/0BA/lBQ/2Bg/3Bv/4B//5iY/6Cg/7Cw/sDA/9DQ/+Dg//DwAMAABhcFBicFCkALD1APF2cXF38XG5cbH6AgJLckJ8gnLOArMPAvQP9AUP9QYP9gcP9wgP+AmP+Yn/+gsP+wwP7A0P7R4P/h8P/wAADABgYXBQYoCgs/Dw5PFxdoFxeAHBuYICCgIyS4JyjIKyvgLy/wQED/UFD/YF//b3D/gID/l5f+n6D/sK//wMD/0ND/4OD+8PD/wMEAFxcGKCcFQEALT1APaGcXgIAXl5gboKAfuLgkyMgn4eAr8PAw//8///9Q/v9g//9v//+A//+Y//6g/v6x///A///Q/v/g///wwADAFwUXJwUnQAo/UA9QaBdogBd/mBuYoB+fuCO4ySfI4Cvh8C/x/0D+/1D+/1///3D//3///pj//qD//7D//8D//8/+/9////D/AMDABicnCkBAD09QGGhoF4CAG5iYH6CgI7i4J8jILODfMPDwQP//T///YP//cP/+gP/+l//+oP//r///wf//z///8f//Fw8FJxcFQB8KUCcPZzgXgEAXmEgboFAfuGAjyGgo4HAr8IAv+IhA9JhQ9Jdg+KBw+LCA+LiY+b6g+six/9nA/+DQ/+jg//DwKBcPQCMXTy8fZ0Aof0gwmFQ4n2BAuGxIyIBQ2YRc4Jdo35xz5KiA6LeX6cCY78yk79iw+OS8+fDI+PjU//Th//fwUFB/X1+IaGiXcG+YgICgiIiwl5i+mJjIoKDZsLDguLjoUIBPX4dgZ5hob5hwf6CAiLCHmL6YmMiYoNifsOGwuOi4AH/wAPCAfwDwePAA8YAA8ACAwQA3qJCAYGhIiHhg';

export function jbf({ bytes: b }: Input): Opened {
  const r = new Reader(b), old = b[16] === 1, minor = b[18], total = r.seek(19).u32(), folder = narrow(b, 23, 260), out: Small[] = []; let cut = false, last = 0, missing = 0; if (b[16] < 1 || b[16] > 2) throw new Error('This thumbnail store is of an unknown kind');
  const colors = Uint8Array.from(atob(COLORS), c => c.charCodeAt(0)); r.seek(1024);
  try {
    for (let i = 0; i < total && r.pos < b.length; i++) {
      let name: string; if (old && !minor) { name = narrow(b, r.pos, 13); r.skip(13); } else { const n = r.u32(); if (n > 1000) { cut = true; break; } name = narrow(b, r.pos, n); r.skip(n); }
      if (!old) { const t = (r.u32() / 2 ** 32 + r.u32()) * 429.4967296 - 11644473600; last = Math.max(last, t); r.skip(4); } else if (minor < 3) r.skip(4);
      r.skip(old ? 16 : 20); // the size of the photo itself, its colors and its bytes
      if (!old) { const has = r.u32(); if (!has) { missing++; continue; } r.skip(8); const n = r.u32(); if (r.pos + n > b.length) { cut = true; break; } out.push({ name, b: b.subarray(r.pos, r.pos + n) }); r.skip(n); continue; }
      last = Math.max(last, r.u32()); r.skip(4); const at = r.pos, tw = r.seek(at + 4).i32(), th = r.i32(), rows = Math.abs(th), stride = tw + 3 & ~3; if (r.seek(at).u32() !== 40 || tw < 1 || !rows || tw > 2000 || rows > 2000) { cut = true; break; } r.seek(at + 40);
      const px = new Uint8Array(stride * rows); let o = 0; while (o < px.length) { const c = r.u8(); if (minor >= 3) { if (c > 0x80) { px.fill(r.u8(), o, o += c - 0x80); } else { if (!c) continue; px.set(b.subarray(r.pos, r.pos + Math.min(c, px.length - o)), o); r.skip(c); o += c; } } else if (c > 0xc0) px.fill(r.u8(), o, o += c - 0xc0); else px[o++] = c; }
      const rgba = new Uint8ClampedArray(tw * rows * 4); for (let y = 0; y < rows; y++) { const from = (th > 0 ? rows - 1 - y : y) * stride; for (let x = 0; x < tw; x++) { const c = px[from + x] * 3; rgba.set([colors[c], colors[c + 1], colors[c + 2], 255], (y * tw + x) * 4); } } out.push({ name, image: { w: tw, h: rows, rgba } });
    }
  } catch (e) { if (!(e instanceof RangeError)) throw e; cut = true; }
  return wall(out, { Folder: folder || undefined, 'Last photo': last > 0 ? when(last * 1000) : undefined, 'Without a picture': missing || undefined, Damaged: cut ? 'The file is cut short' : undefined });
}
