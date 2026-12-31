// AutoCAD slides, a screen kept as a list of vectors, libraries of them, and DXB, the short binary drawing.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { ACI } from './aci.ts';
import { arc, bulge, canvas, type Drawn, type Path, poly, rgbOf, Sheet } from './draw.ts';
import { grid } from './dgn.ts';

const ink = (c: number) => rgbOf(ACI[c & 255] || 0xffffff);
function slide(b: Bytes, name?: string): Drawn & { vectors: number } {
  const t = new DataView(b.buffer, b.byteOffset, b.length), old = b[18] === 1, start = old ? 34 : 31, big = !old && t.getUint16(29, false) === 0x1234, r = new Reader(b, !big, 19), W = r.u16() || 1, H = r.u16() || 1, aspect = old ? 0 : r.i32() / 1e7;
  const s = new Sheet(), tall = aspect > .2 && aspect < 5 ? W / aspect : H, k = tall / H, Y = (y: number) => y * k; let x = 0, y = 0, color = '#ffffff', n = 0; r.seek(start); let area: number[] | null = null;
  while (r.left >= 2) {
    const w = r.u16(), code = w >> 8, low = w & 255, i8 = low << 24 >> 24;
    if (code < 0x80) { const fy = r.i16(), tx = r.i16(), ty = r.i16(); s.line([0, w, Y(fy), 1, tx, Y(ty)], color); x = w; y = fy; n++; }
    else if (code === 0xfb) { const fx = x + i8, fy = y + r.i8(), tx = x + r.i8(), ty = y + r.i8(); s.line([0, fx, Y(fy), 1, tx, Y(ty)], color); x = fx; y = fy; n++; }
    else if (code === 0xfe) { const tx = x + i8, ty = y + r.i8(); s.line([0, x, Y(y), 1, tx, Y(ty)], color); x = tx; y = ty; n++; }
    else if (code === 0xfd) { const a = r.i16(), c = r.i16(); if (c < 0) { if (area && area.length > 4) s.fill(poly(area, true), color); area = area ? null : []; } else area?.push(a, Y(c)); }
    else if (code === 0xff) color = ink(low); else if (code === 0xfc) break; else throw new Error('This slide is damaged.');
  }
  return Object.assign(s.page({ name, box: [0, 0, W, tall], margin: 0, paper: '#101114', under: name ? '#101114' : undefined }), { vectors: n });
}
export function sld(b: Bytes): Opened { const p = slide(b); return { view: canvas([p]), facts: { Vectors: p.vectors } }; }
export function slb(b: Bytes): Opened {
  const r = new Reader(b, true, 32), list: { name: string; at: number }[] = []; while (r.left >= 36 && list.length < 5000) { const name = r.text(32, 'windows-1252'), at = r.u32(); if (!name || !at) break; list.push({ name, at }); }
  const pages: Drawn[] = []; for (const s of list) if (s.at + 31 < b.length) try { pages.push(slide(b.subarray(s.at), s.name)); } catch { /* the others may be fine */ } if (!pages.length) throw new Error('This library is empty.');
  return { view: grid(pages), facts: { Slides: pages.length } };
}

export function dxb(b: Bytes): Opened {
  const r = new Reader(b, true, 19), s = new Sheet(); let real = false, k = 1, color = '#ffffff', n = 0, x = 0, y = 0, tr: number[] = [], line: { p: number[][]; closed: boolean } | null = null; const layers = new Set<string>();
  const num = () => (real ? r.f32() : r.i16()) * k, turn = () => (real ? r.f32() : r.i32() / 1e6) * Math.PI / 180, some = (c: number) => Array.from({ length: c }, num), quad = (q: number[]) => s.fill(poly([q[0], q[1], q[2], q[3], q[6], q[7], q[4], q[5]], true), color);
  const close = () => { const l = line; line = null; if (!l || l.p.length < 2) return; const out: Path = [0, l.p[0][0], l.p[0][1]], m = l.closed ? l.p.length : l.p.length - 1; for (let i = 0; i < m; i++) { const a = l.p[i], c = l.p[(i + 1) % l.p.length]; if (a[2]) bulge(a[0], a[1], c[0], c[1], a[2], out); else out.push(1, c[0], c[1]); } s.line(out, color, l.p[0][3] ?? 0); };
  try {
    for (;;) {
      const t = r.u8(); if (!t) break; n++;
      if (t === 1) { const q = some(4); [x, y] = [q[2], q[3]]; s.line(poly(q), color); } else if (t === 21) { const q = some(6); [x, y] = [q[3], q[4]]; s.line(poly([q[0], q[1], x, y]), color); } else if (t === 130) { const q = some(2); s.line([0, x, y, 1, q[0], q[1]], color); [x, y] = q; } else if (t === 137) { const q = some(3); s.line([0, x, y, 1, q[0], q[1]], color); [x, y] = q; }
      else if (t === 2) { const q = some(2); s.line([0, q[0], q[1], 1, q[0], q[1]], color, -3); } else if (t === 3) { const q = some(3); s.line([...arc(q[0], q[1], q[2], q[2], 0, 0, 2 * Math.PI), 3], color); }
      else if (t === 8) { const q = some(3), a = turn(), e = turn(); let d = (e - a) % (2 * Math.PI); if (!(d > 0)) d += 2 * Math.PI; s.line(arc(q[0], q[1], q[2], q[2], 0, a, d), color); } else if (t === 9 || t === 11) quad(tr = some(8)); else if (t === 131) { tr = [...tr.slice(4), ...some(4)]; if (tr.length === 8) quad(tr); }
      else if (t === 19) { close(); line = { closed: !!r.u16(), p: [] }; } else if (t === 20) { const q = some(2); line?.p.push(q); } else if (t === 17) close(); else if (t === 133) { const h = real ? r.f32() : r.i32() / 65536, l = line?.p.at(-1); if (l) l[2] = h; } else if (t === 134) { const w = some(2)[0], l = line?.p.at(-1); if (l) { l[2] ??= 0; l[3] = w; } }
      else if (t === 22) { const q = some(12); s.line(poly([q[0], q[1], q[3], q[4], q[6], q[7], q[9], q[10]], true), color); } else if (t === 128) { n--; k = r.f64() || 1; } else if (t === 129) { n--; layers.add(r.cstr()); } else if (t === 132) { n--; some(2); } else if (t === 135) { n--; real = r.u16() !== 0; } else if (t === 136) { n--; color = ink(r.u16()); } else throw new Error('This drawing is damaged.');
    }
  } catch (e) { if (!(e instanceof RangeError)) throw e; } close();
  return { view: canvas([s.page()]), facts: { Entities: n, Layers: layers.size > 1 ? layers.size : undefined } };
}
