// Office drawing shapes: ready-made outlines, free paths and the pictures kept beside them.
import { inflate } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { n2, picture, svgData, type Pic } from './draw.ts';

/** Outline of a ready-made shape in a box, or null when it is not one we know. */
export function preset(type: number, w: number, h: number, adj: (number | undefined)[]): string | null {
  const X = (v: number) => n2(v / 21600 * w), Y = (v: number) => n2(v / 21600 * h), P = (...v: number[]) => { let o = 'M'; for (let i = 0; i < v.length; i += 2) o += `${i ? 'L' : ''}${X(v[i])} ${Y(v[i + 1])}`; return o + 'Z'; }, a = (i: number, d: number) => adj[i] ?? d;
  const corner = (r: number, sweep: number) => { const s = n2(r); return `M${s} 0H${n2(w - r)}A${s} ${s} 0 0 ${sweep} ${n2(w)} ${s}V${n2(h - r)}A${s} ${s} 0 0 ${sweep} ${n2(w - r)} ${n2(h)}H${s}A${s} ${s} 0 0 ${sweep} 0 ${n2(h - r)}V${s}A${s} ${s} 0 0 ${sweep} ${s} 0Z`; };
  const ring = (r = 1) => `M${n2(w / 2 * (1 - r))} ${n2(h / 2)}A${n2(w / 2 * r)} ${n2(h / 2 * r)} 0 1 1 ${n2(w / 2 * (1 + r))} ${n2(h / 2)}A${n2(w / 2 * r)} ${n2(h / 2 * r)} 0 1 1 ${n2(w / 2 * (1 - r))} ${n2(h / 2)}Z`;
  const star = (n: number, inner: number) => { const v: number[] = []; for (let i = 0; i < n * 2; i++) { const t = i * Math.PI / n - Math.PI / 2, r = i & 1 ? inner : 10800; v.push(10800 + r * Math.cos(t), 10800 + r * Math.sin(t)); } return P(...v); };
  switch (type) {
    case 0: case 1: case 75: case 109: case 202: case 201: return P(0, 0, 21600, 0, 21600, 21600, 0, 21600);
    case 2: return corner(Math.min(w, h) * Math.max(0, Math.min(.5, a(0, 3600) / 21600)), 1); case 116: return corner(Math.min(w, h) / 2, 1); case 21: return corner(Math.min(w, h) * Math.max(0, Math.min(.5, a(0, 3600) / 21600)), 0);
    case 3: case 120: return ring(); case 4: case 110: return P(10800, 0, 21600, 10800, 10800, 21600, 0, 10800); case 5: { const t = a(0, 10800); return P(t, 0, 21600, 21600, 0, 21600); } case 6: return P(0, 0, 21600, 21600, 0, 21600);
    case 7: { const t = a(0, 5400); return P(t, 0, 21600, 0, 21600 - t, 21600, 0, 21600); } case 8: { const t = a(0, 5400); return P(0, 0, 21600, 0, 21600 - t, 21600, t, 21600); } case 9: { const t = a(0, 5400); return P(t, 0, 21600 - t, 0, 21600, 10800, 21600 - t, 21600, t, 21600, 0, 10800); }
    case 10: { const t = a(0, 6326), u = 21600 - t; return P(t, 0, u, 0, 21600, t, 21600, u, u, 21600, t, 21600, 0, u, 0, t); } case 11: { const t = a(0, 5400), u = 21600 - t; return P(t, 0, u, 0, u, t, 21600, t, 21600, u, u, u, u, 21600, t, 21600, t, u, 0, u, 0, t, t, t); }
    case 12: return P(10800, 0, 8280, 8259, 0, 8259, 6720, 13405, 4200, 21600, 10800, 16580, 17400, 21600, 14880, 13405, 21600, 8259, 13320, 8259);
    case 13: { const x = a(0, 16200), y = a(1, 5400); return P(x, 0, 21600, 10800, x, 21600, x, 21600 - y, 0, 21600 - y, 0, y, x, y); } case 66: { const x = a(0, 5400), y = a(1, 5400); return P(x, 0, x, y, 21600, y, 21600, 21600 - y, x, 21600 - y, x, 21600, 0, 10800); }
    case 67: { const y = a(0, 16200), x = a(1, 5400); return P(0, y, x, y, x, 0, 21600 - x, 0, 21600 - x, y, 21600, y, 10800, 21600); } case 68: { const y = a(0, 5400), x = a(1, 5400); return P(0, y, x, y, x, 21600, 21600 - x, 21600, 21600 - x, y, 21600, y, 10800, 0); }
    case 69: { const x = a(0, 4320), y = a(1, 5400), u = 21600 - x, v = 21600 - y; return P(0, 10800, x, 0, x, y, u, y, u, 0, 21600, 10800, u, 21600, u, v, x, v, x, 21600); } case 70: { const x = a(0, 5400), y = a(1, 4320), u = 21600 - x, v = 21600 - y; return P(10800, 0, 21600, y, u, y, u, v, 21600, v, 10800, 21600, 0, v, x, v, x, y, 0, y); }
    case 15: { const x = a(0, 16200); return P(0, 0, x, 0, 21600, 10800, x, 21600, 0, 21600); } case 55: { const x = a(0, 16200); return P(0, 0, x, 0, 21600, 10800, x, 21600, 0, 21600, 21600 - x, 10800); } case 56: return P(10800, 0, 21600, 8259, 17400, 21600, 4200, 21600, 0, 8259);
    case 20: case 32: return `M0 0L${n2(w)} ${n2(h)}`; case 33: return `M0 0H${n2(w)}V${n2(h)}`; case 34: { const x = a(0, 10800); return `M0 0H${X(x)}V${n2(h)}H${n2(w)}`; }
    case 23: return ring() + ring(1 - 2 * Math.max(0, Math.min(10800, a(0, 5400))) / 21600); case 187: return star(4, 10800 - a(0, 8100)); case 58: return star(8, 10800 - a(0, 2538)); case 59: return star(16, 10800 - a(0, 2538)); case 92: return star(24, 10800 - a(0, 2700)); case 60: return star(32, 10800 - a(0, 2700));
    case 61: case 62: case 63: {
      const x = a(0, 1350), y = a(1, 25920); if (type === 63) { const t = Math.atan2(y - 10800, x - 10800), e = (d: number) => `${X(10800 + 10800 * Math.cos(t + d))} ${Y(10800 + 10800 * Math.sin(t + d))}`; return `M${e(.21)}A${n2(w / 2)} ${n2(h / 2)} 0 1 1 ${e(-.21)}L${X(x)} ${Y(y)}Z`; }
      const v: number[] = [], dx = x - 10800, dy = y - 10800, side = Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 1 : 3 : dy > 0 ? 2 : 0, k = (v: number) => v < 10800 ? [3600, 9000] : [12600, 18000]; v.push(0, 0); if (side === 0) { const [s, e] = k(x); v.push(s, 0, x, y, e, 0); } v.push(21600, 0); if (side === 1) { const [s, e] = k(y); v.push(21600, s, x, y, 21600, e); } v.push(21600, 21600); if (side === 2) { const [s, e] = k(x); v.push(e, 21600, x, y, s, 21600); } v.push(0, 21600); if (side === 3) { const [s, e] = k(y); v.push(0, e, x, y, 0, s); } return P(...v);
    }
    case 74: { const c = (...v: number[]) => 'C' + v.map((n, i) => i & 1 ? Y(n) : X(n)).join(' '); return `M${X(10800)} ${Y(21600)}${c(5000, 15500, 0, 11500, 0, 6100)}${c(0, 2600, 2500, 0, 5600, 0)}${c(8000, 0, 9900, 1300, 10800, 3400)}${c(11700, 1300, 13600, 0, 16000, 0)}${c(19100, 0, 21600, 2600, 21600, 6100)}${c(21600, 11500, 16600, 15500, 10800, 21600)}Z`; }
  }
  return null;
}

const s16 = (b: Bytes, p: number) => (b[p] | b[p + 1] << 8) << 16 >> 16, s32 = (b: Bytes, p: number) => b[p] | b[p + 1] << 8 | b[p + 2] << 16 | b[p + 3] << 24;
/** A free path: points in their own units, and a list of how they are joined. */
export function route(v: Bytes, seg: Bytes | undefined, l: number, t: number, r: number, b: number, w: number, h: number): string | null {
  if (v.length < 6) return null; const n = v[0] | v[1] << 8, z = v[4] | v[5] << 8, wide = z === 8, step = wide ? 8 : 4, pts: string[] = [], kx = w / (r - l || 1), ky = h / (b - t || 1);
  for (let i = 0, p = 6; i < n && p + step <= v.length; i++, p += step) { const x = wide ? s32(v, p) : s16(v, p), y = wide ? s32(v, p + 4) : s16(v, p + 2); pts.push(`${n2((x - l) * kx)} ${n2((y - t) * ky)}`); }
  if (pts.length < 2) return null; if (!seg || seg.length < 8) return 'M' + pts.join('L'); let o = '', i = 0;
  for (let k = 0, m = seg[0] | seg[1] << 8, p = 6; k < m && p + 2 <= seg.length; k++, p += 2) {
    const c = seg[p] | seg[p + 1] << 8, how = c >> 13, cnt = Math.min(c & 0x1fff, pts.length); if (how === 0) for (let j = 0; j < Math.max(1, cnt) && i < pts.length; j++) o += 'L' + pts[i++]; else if (how === 1) for (let j = 0; j < Math.max(1, cnt) && i + 2 < pts.length; j++) o += `C${pts[i++]} ${pts[i++]} ${pts[i++]}`; else if (how === 2) { if (i < pts.length) o += 'M' + pts[i++]; } else if (how === 3) { if (o) o += 'Z'; } else if (how === 5) { const e = c >> 8 & 31; if (e === 10 || e === 11) continue; if (e >= 1 && e <= 9) return null; }
  } return o.startsWith('M') ? o : null;
}

/** One stored picture: a header with one or two fingerprints, then the picture itself, sometimes squeezed. */
export async function blip(b: Bytes, at: number): Promise<Pic | null> {
  if (at < 0 || at + 8 > b.length) return null; const inst = (b[at] | b[at + 1] << 8) >> 4, type = b[at + 2] | b[at + 3] << 8, len = s32(b, at + 4) >>> 0, two = inst & 1 ? 16 : 0, a = b.subarray(at + 8, Math.min(b.length, at + 8 + len));
  try {
    if (type === 0xf01a || type === 0xf01b) {
      const p = 16 + two, W = s32(a, p + 20) / 12700, H = s32(a, p + 24) / 12700, raw = a.subarray(p + 34), body = a[p + 32] === 0 ? await inflate(raw, 'deflate', 1 << 26) : raw, hint = W > 0 && H > 0 && W < 1e5 && H < 1e5 ? { w: W, h: H } : undefined;
      const r = type === 0xf01b ? await (await import('../vector-legacy/wmf.ts')).wmf(body, hint) : await (await import('../vector-legacy/emf.ts')).emf(body); if (!r.svg) return null;
      return { href: svgData(r.svg), w: hint?.w ?? r.w, h: hint?.h ?? r.h };
    }
    if (type === 0xf01f) { const d = a.subarray(17 + two), hs = s32(d, 0), bits = s16(d, 14), used = s32(d, 32) || (bits <= 8 ? 1 << bits : 0), off = 14 + hs + used * 4, o = new Uint8Array(14 + d.length), v = new DataView(o.buffer); v.setUint16(0, 0x424d); v.setUint32(2, o.length, true); v.setUint32(10, off, true); o.set(d, 14); return await picture(o); }
    const skip = 17 + two; return await picture(a.subarray(skip)) ?? await picture(a.subarray(skip + (two ? -16 : 16)));
  } catch { return null; }
}
