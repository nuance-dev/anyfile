import { Reader } from '../../core/bytes.ts';
import type { Bytes, Page } from '../../core/types.ts';
import { ddb, dib } from './dib.ts';
import { emf } from './emf.ts';
import { Gdi, short, type Obj } from './gdi.ts';
import { decode } from './letters.ts';
import { ID, type Pix } from './pen.ts';

export async function wmf(b: Bytes, hint?: { w: number; h: number }): Promise<Page> {
  const r = new Reader(b); let box: number[] | null = null, inch = 1440; if (r.u32() === 0x9ac6cdd7) { r.skip(2); box = [r.i16(), r.i16(), r.i16(), r.i16()]; inch = r.u16() || 1440; r.skip(6); } else r.seek(0);
  const type = r.u16(), hs = r.u16(); if ((type !== 1 && type !== 2) || hs !== 9) throw new Error('not a metafile'); r.skip(14); const from = r.pos;
  if (box && (box[2] === box[0] || box[3] === box[1])) box = null; if (box) box = [Math.min(box[0], box[2]), Math.min(box[1], box[3]), Math.max(box[0], box[2]), Math.max(box[1], box[3])];
  // First pass: the window the drawing was made in, and an enhanced copy if one is folded inside.
  let we: number[] | null = null, wo: number[] | null = null; const emfs: Bytes[] = []; let lost = false;
  const walk = (f: (fn: number, r: Reader, end: number) => void) => { r.seek(from); for (let i = 0; i < 2e6 && r.left >= 6; i++) { const p = r.pos, n = r.u32() * 2, fn = r.u16(); if (n < 6 || fn === 0) break; const end = Math.min(b.length, p + n); try { f(fn, r, end); } catch (e) { if (/too large|too deep/.test(String(e))) throw e; } r.seek(p + n); if (r.pos > b.length) break; } };
  walk((fn, r, end) => {
    if (fn === 0x20c) { const h = r.i16(), w = r.i16(); if (w && h && !we) we = [w, h]; } if (fn === 0x20b) { const y = r.i16(), x = r.i16(); wo ??= [x, y]; }
    if (fn === 0x626 && r.u16() === 15) { r.skip(2); if (r.u32() === 0x43464d57 && r.u32() === 1) { r.skip(6 + 4 + 4); const n = r.u32(); r.skip(8); if (n > end - r.pos) lost = true; else emfs.push(b.subarray(r.pos, r.pos + n)); } }
  });
  if (emfs.length && !lost) { const n = emfs.reduce((a, e) => a + e.length, 0), all = new Uint8Array(n); let p = 0; for (const e of emfs) { all.set(e, p); p += e.length; } try { return await emf(all); } catch { /* the plain copy will do */ } }
  const bw = box ? box[2] - box[0] : we ? Math.abs(we[0]) : 0, bh = box ? box[3] - box[1] : we ? Math.abs(we[1]) : 0; let W = hint?.w ?? 0, H = hint?.h ?? 0; if (!W && bw) { W = bw / inch * 72; H = bh / inch * 72; if (!box) { const k = 720 / Math.max(bw, bh); W = bw * k; H = bh * k; } const k = Math.max(W, H) < 400 ? 400 / Math.max(W, H) : Math.max(W, H) > 2000 ? 2000 / Math.max(W, H) : 1; W *= k; H *= k; }
  const g = new Gdi(ID, .75), s = g.s; g.hair = Math.max(W, H) / 1600 || .4; if (W) { s.mode = 8; s.wo = box ? [box[0], box[1]] : wo ?? [0, 0]; s.we = [bw, bh]; s.ve = [W, H]; } g.map();
  const free = (o: Obj) => { let i = g.obj.findIndex(x => !x); if (i < 0) i = g.obj.length; if (i > 65535) throw new Error('too deep'); g.obj[i] = o; }, up = !W, flat = (n: number) => { const p: number[] = []; for (let i = 0; i < n; i++) p.push(r.i16(), r.i16()); return p; };
  let pictures = 0;
  walk((fn, r, end) => {
    const s = g.s, len = end - r.pos;
    switch (fn) {
      case 0x1e: g.save(); break; case 0x127: g.restore(r.i16()); break; case 0x102: s.opaque = r.u16() === 2; break; case 0x104: s.rop = r.u16(); break; case 0x106: s.fillMode = r.u16(); break; case 0x108: s.extra = r.i16(); break; case 0x12e: s.align = r.u16(); break;
      case 0x103: { const m = r.u16(); if (up && m > 1 && m < 7) { const u = [0, 0, .2835, .02835, .72, .072, .05][m]; s.mode = 8; s.we = [1, 1]; s.ve = [u, -u]; g.map(); } break; }
      case 0x201: s.paper = g.color(r.u32()); break; case 0x209: s.ink = g.color(r.u32()); break;
      case 0x20b: { const y = r.i16(), x = r.i16(); s.wo = [x, y]; g.map(); break; } case 0x20c: { const h = r.i16(), w = r.i16(); if (w && h) { s.we = [w, h]; g.map(); } break; } case 0x20f: { const y = r.i16(), x = r.i16(); s.wo = [s.wo[0] + x, s.wo[1] + y]; g.map(); break; }
      case 0x410: { const yd = r.i16(), yn = r.i16(), xd = r.i16(), xn = r.i16(); if (yd && yn && xd && xn) { s.we = [s.we[0] * xn / xd, s.we[1] * yn / yd]; g.map(); } break; }
      case 0x214: s.y = r.i16(); s.x = r.i16(); break; case 0x213: { const y = r.i16(), x = r.i16(); g.lineTo(x, y); break; }
      case 0x12c: { const o = g.obj[r.u16()]; if (o?.t === 'rgn') g.region(o.r, 5); else s.clip = ''; break; } case 0x12d: g.select(g.obj[r.u16()]); break; case 0x1f0: { const i = r.u16(); delete g.obj[i]; break; }
      case 0x415: case 0x416: { const B = r.i16(), R = r.i16(), T = r.i16(), L = r.i16(); g.region([[L, T, R, B]], fn === 0x415 ? 4 : 1); break; }
      case 0x418: case 0x41b: { const B = r.i16(), R = r.i16(), T = r.i16(), L = r.i16(); if (fn === 0x418) g.round(L, T, R, B, 'ellipse'); else g.draw(g.path().rect(L, T, R - L, B - T)); break; }
      case 0x61c: { const h = r.i16(), w = r.i16(), B = r.i16(), R = r.i16(), T = r.i16(), L = r.i16(); g.draw(g.path().rect(L, T, R - L, B - T, Math.abs(w) / 2, Math.abs(h) / 2)); break; }
      case 0x817: case 0x81a: case 0x830: { const ey = r.i16(), ex = r.i16(), sy = r.i16(), sx = r.i16(), B = r.i16(), R = r.i16(), T = r.i16(), L = r.i16(); g.round(L, T, R, B, fn === 0x817 ? 'arc' : fn === 0x81a ? 'pie' : 'chord', [sx, sy, ex, ey]); break; }
      case 0x41f: { const c = r.u32(), y = r.i16(), x = r.i16(); g.pen.clip = s.clip; g.pen.draw(g.path().rect(x, y, 1, 1), { fill: g.color(c) }); break; }
      case 0x324: g.draw(g.path().poly(flat(r.u16()), true)); break; case 0x325: g.draw(g.path().poly(flat(r.u16())), false); break;
      case 0x538: { const n = r.u16(), c: number[] = [], p = g.path(); for (let i = 0; i < n; i++) c.push(r.u16()); for (const k of c) p.poly(flat(k), true); g.draw(p); break; }
      case 0x521: { const n = r.u16(), t = r.bytes(n); r.skip(n & 1); const y = r.i16(), x = r.i16(); g.text(x, y, decode(t, s.font.charset), null); break; }
      case 0xa32: { const y = r.i16(), x = r.i16(), n = r.i16(), fl = r.u16(); let q: number[] | undefined; if (fl & 6) q = [r.i16(), r.i16(), r.i16(), r.i16()]; const t = r.bytes(Math.max(0, n)); r.skip(n & 1); let dx: number[] | null = null; if (end - r.pos >= n * 2 && n) { dx = []; for (let i = 0; i < n; i++) dx.push(r.i16()); } const u = decode(t, s.font.charset); if (dx && u.length !== n) { let i = 0; const d: number[] = []; for (const ch of u) { const two = ch.charCodeAt(0) > 0x7f && n > u.length; d.push(dx[i] + (two ? dx[i + 1] ?? 0 : 0)); i += two ? 2 : 1; } dx = d; } g.text(x, y, u, dx, fl, q); break; }
      case 0x61d: { const rop = r.u32(), h = r.i16(), w = r.i16(), y = r.i16(), x = r.i16(); g.blt(x, y, w, h, rop); break; }
      case 0x922: case 0x940: case 0xb23: case 0xb41: {
        const small = fn === 0x922 || fn === 0x940, rop = r.u32(); let sh = 0, sw = 0; if (!small) { sh = r.i16(); sw = r.i16(); } const sy = r.i16(), sx = r.i16(); const bare = fn === 0x940 || fn === 0x922 ? len === 18 || len < 20 : len === 22 || len < 24; if (bare) r.skip(2); const h = r.i16(), w = r.i16(), y = r.i16(), x = r.i16(); if (small) { sh = h; sw = w; }
        if (bare) { g.blt(x, y, w, h, rop); break; } let p: Pix; if (fn === 0x940 || fn === 0xb41) p = dib(b.subarray(r.pos, end)); else { r.skip(2); const bw = r.i16(), bh = r.i16(), row = r.i16(); r.skip(1); const bpp = r.u8(); p = ddb(bw, bh, bpp, row, b.subarray(r.pos, end)); } pictures++; g.blt(x, y, w, h, rop, p, [sx, sy, sw, sh]); break;
      }
      case 0xf43: { const rop = r.u32(); r.skip(2); const sh = r.i16(), sw = r.i16(), sy = r.i16(), sx = r.i16(), h = r.i16(), w = r.i16(), y = r.i16(), x = r.i16(), p = dib(b.subarray(r.pos, end)); pictures++; g.blt(x, y, w, h, rop, p, [sx, Math.abs(p.h - sh) < 2 ? 0 : p.h - sh - sy, sw, sh]); break; }
      case 0xd33: { r.skip(4); const sy = r.i16(), sx = r.i16(), h = r.i16(), w = r.i16(), y = r.i16(), x = r.i16(), p = dib(b.subarray(r.pos, end)); g.blt(x, y, w, h, 0xcc0020, p, [sx, p.h - h - sy, w, h]); break; }
      case 0x2fa: { const st = r.u16(), w = r.i16(); r.skip(2); free({ t: 'pen', style: st, w: Math.abs(w), color: g.color(r.u32()) }); break; }
      case 0x2fc: { const st = r.u16(), c = r.u32(); free({ t: 'brush', style: st === 1 ? 1 : st === 2 ? 2 : 0, color: g.color(c), hatch: r.u16() }); break; }
      case 0x2fb: { const h = r.i16(); r.skip(2); const a = r.i16(); r.skip(2); const w = r.i16(), it = r.u8(), un = r.u8(), st = r.u8(), cs = r.u8(); r.skip(4); free({ t: 'font', h, angle: a, bold: w, italic: !!it, under: !!un, strike: !!st, charset: cs, name: decode(short(b.subarray(r.pos, Math.min(end, r.pos + 32))), cs === 2 ? 0 : cs) }); break; }
      case 0x142: { r.skip(4); let pix: Pix | undefined; try { pix = dib(b.subarray(r.pos, end)); } catch { /* no colours, then */ } free({ t: 'brush', style: 0, color: '#808080', pix }); break; }
      case 0x1f9: free({ t: 'brush', style: 0, color: '#808080' }); break;
      case 0xf7: { r.skip(2); const n = r.u16(), c: number[][] = []; for (let i = 0; i < n && r.pos + 4 <= end; i++) { c.push([r.u8(), r.u8(), r.u8()]); r.skip(1); } free({ t: 'pal', c }); break; } case 0x234: { const o = g.obj[r.u16()]; if (o?.t === 'pal') s.pal = o.c; break; }
      case 0x6ff: { r.skip(10); const n = r.i16(); r.skip(2 + 8); const q: number[][] = []; for (let i = 0; i < n && r.pos < end; i++) { const c = r.u16(), T = r.u16(), B = r.u16(); for (let k = 0; k < c; k += 2) q.push([r.i16(), T, r.i16(), B]); r.skip(2); } free({ t: 'rgn', r: q }); break; }
      case 0x228: case 0x12b: { const o = g.obj[r.u16()], u = fn === 0x228 ? g.obj[r.u16()] : null; if (o?.t !== 'rgn') break; const was = s.brush; if (u?.t === 'brush') s.brush = u; const p = g.path(); for (const [a, c, d, e] of o.r) p.rect(a, c, d - a, e - c); g.draw(p, true, false); s.brush = was; break; }
      case 0x6fe: free({ t: 'none' }); break;
    }
  });
  if (!g.pen.any) throw new Error('nothing drawn'); return g.pen.page(W ? [0, 0, W, H] : null, undefined, 1, g.blends ? '#ffffff' : '');
}
