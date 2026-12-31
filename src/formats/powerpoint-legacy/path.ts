// Shapes people drew themselves: points, how they are joined, and sums that move the points.
import type { Bytes } from '../../core/types.ts';
import { n2 } from '../publishing/draw.ts';
import type { Face } from './forms.ts';

const u16 = (b: Bytes, p: number) => b[p] | b[p + 1] << 8, s16 = (b: Bytes, p: number) => u16(b, p) << 16 >> 16, s32 = (b: Bytes, p: number) => u16(b, p) | u16(b, p + 2) << 16;
type Pt = [number, number];

export function route(v: Bytes, seg: Bytes | undefined, sums: Bytes | undefined, adj: (number | undefined)[], l: number, t: number, r: number, b: number, w: number, h: number, how = 1): Face[] | null {
  if (v.length < 6) return null; const n = u16(v, 0), wide = u16(v, 4) === 8, step = wide ? 8 : 4, kx = w / (r - l || 1), ky = h / (b - t || 1), G: (number | undefined)[] = [], busy = new Set<number>();
  /** A number, or the result of a sum when it is marked so. */
  const guide = (i: number): number => { if (G[i] !== undefined) return G[i]!; if (!sums || 6 + i * 8 + 8 > sums.length || busy.has(i)) return 0; busy.add(i); const p = 6 + i * 8, k = u16(sums, p), arg = (n: number) => { const x = u16(sums, p + 2 + n * 2); return k & 0x2000 << n ? named(x) : s16(sums, p + 2 + n * 2); }, [x, y, z] = [arg(0), arg(1), arg(2)], a = Math.PI / 180 / 65536; let o = 0;
    switch (k & 0x1fff) { case 0: o = x + y - z; break; case 1: o = x * y / (z || 1); break; case 2: o = (x + y) / 2; break; case 3: o = Math.abs(x); break; case 4: o = Math.min(x, y); break; case 5: o = Math.max(x, y); break; case 6: o = x > 0 ? y : z; break; case 7: o = Math.hypot(x, y, z); break; case 8: o = Math.atan2(y, x) / a; break; case 9: o = x * Math.sin(y * a); break; case 10: o = x * Math.cos(y * a); break; case 11: o = x * Math.cos(Math.atan2(z, y)); break; case 12: o = x * Math.sin(Math.atan2(z, y)); break; case 13: o = Math.sqrt(Math.max(0, x)); break; case 14: o = x + y * 65536 - z * 65536; break; case 15: o = z * Math.sqrt(Math.max(0, 1 - (x / (y || 1)) ** 2)); break; case 16: o = x * Math.tan(y * a); break; } busy.delete(i); return G[i] = Number.isFinite(o) ? o : 0; };
  const named = (x: number): number => x >= 0x400 && x < 0x480 ? guide(x - 0x400) : x >= 0x147 && x <= 0x14e ? adj[x - 0x147] ?? 0 : x === 0x140 ? l : x === 0x141 ? t : x === 0x142 ? r : x === 0x143 ? b : x === 0x4fc ? r - l : x === 0x4fd ? b - t : 0;
  const pts: Pt[] = []; for (let i = 0, p = 6; i < n && p + step <= v.length; i++, p += step) { const q = (o: number) => { const x = wide ? s32(v, p + o * 4) : s16(v, p + o * 2); return wide && (x >>> 16) === 0x8000 ? guide(x & 0xffff) : x; }; pts.push([q(0), q(1)]); } if (pts.length < 2) return null;
  const at = (x: number, y: number) => `${n2((x - l) * kx)} ${n2((y - t) * ky)}`, P = (p: Pt) => at(p[0], p[1]); if (!seg || seg.length < 8) { let d = `M${P(pts[0])}`; if (how === 2 || how === 3) for (let i = 1; i + 2 < pts.length; i += 3) d += `C${P(pts[i])} ${P(pts[i + 1])} ${P(pts[i + 2])}`; else d += pts.slice(1).map(p => `L${P(p)}`).join(''); return [{ d: how === 1 || how === 3 ? d + 'Z' : d }]; }
  const out: Face[] = []; let d = '', i = 0, cur: Pt = pts[0], fill = true, line = true; const done = () => { if (d) out.push({ d: d[0] === 'M' ? d : `M${P(pts[0])}${d}`, ...(fill ? {} : { fill: false as const }), ...(line ? {} : { line: false as const }) }); d = ''; fill = line = true; }, take = () => cur = pts[i++];
  const arc = (c: Pt, rx: number, ry: number, a: number, s: number, join: string) => { const k = Math.max(1, Math.ceil(Math.abs(s) / (Math.PI / 2) - 1e-6)), z = s / k, f = 4 / 3 * Math.tan(z / 4), q = (x: number, y: number): Pt => [c[0] + x * rx, c[1] + y * ry]; d += `${join}${P(q(Math.cos(a), Math.sin(a)))}`; for (let j = 0; j < k; j++) { const p = a + j * z, e = p + z, C = Math.cos(p), S = Math.sin(p), C1 = Math.cos(e), S1 = Math.sin(e); cur = q(C1, S1); d += `C${P(q(C - f * S, S + f * C))} ${P(q(C1 + f * S1, S1 - f * C1))} ${P(cur)}`; } };
  for (let k = 0, m = u16(seg, 0), p = 6; k < m && p + 2 <= seg.length; k++, p += 2) {
    const c = u16(seg, p), kind = c >> 13, cnt = Math.min(c & 0x1fff, pts.length);
    if (kind === 0) for (let j = 0; j < Math.max(1, cnt) && i < pts.length; j++) d += `L${P(take())}`; else if (kind === 1) for (let j = 0; j < Math.max(1, cnt) && i + 2 < pts.length; j++) d += `C${P(take())} ${P(take())} ${P(take())}`; else if (kind === 2) { if (i < pts.length) d += `M${P(take())}`; } else if (kind === 3) { if (d) d += 'Z'; } else if (kind === 4) done();
    else if (kind === 5) {
      const e = c >> 8 & 31, num = c & 255, fixed = Math.PI / 180 / 65536;
      if (e === 10) fill = false; else if (e === 11) line = false; else if (e === 1 || e === 2) for (let j = 0; j + 2 < num && i + 2 < pts.length; j += 3) { const o = pts[i++], s = pts[i++], g = pts[i++]; arc(o, s[0], s[1], g[0] * fixed, Math.max(-Math.PI * 2, Math.min(Math.PI * 2, g[1] * fixed)), e === 1 && d ? 'L' : 'M'); }
      else if (e >= 3 && e <= 6) for (let j = 0; j + 3 < num && i + 3 < pts.length; j += 4) { const a = pts[i++], z = pts[i++], s = pts[i++], g = pts[i++], o: Pt = [(a[0] + z[0]) / 2, (a[1] + z[1]) / 2], rx = Math.abs(z[0] - a[0]) / 2 || 1, ry = Math.abs(z[1] - a[1]) / 2 || 1, t0 = Math.atan2((s[1] - o[1]) / ry, (s[0] - o[0]) / rx), t1 = Math.atan2((g[1] - o[1]) / ry, (g[0] - o[0]) / rx); let sw = t1 - t0; if (e > 4) { if (sw <= 0) sw += Math.PI * 2; } else if (sw >= 0) sw -= Math.PI * 2; arc(o, rx, ry, t0, sw, e % 2 && d ? 'L' : 'M'); }
      else if (e === 7 || e === 8) for (let j = 0; j < num && i < pts.length; j++) { const a: Pt = cur, z = take(), x = (e === 7) === (j % 2 === 0), f = .5523; d += x ? `C${at(a[0] + (z[0] - a[0]) * f, a[1])} ${at(z[0], z[1] - (z[1] - a[1]) * f)} ${P(z)}` : `C${at(a[0], a[1] + (z[1] - a[1]) * f)} ${at(z[0] - (z[0] - a[0]) * f, z[1])} ${P(z)}`; }
      else if (e === 9) for (let j = 0; j + 1 < num && i + 1 < pts.length; j += 2) d += `Q${P(take())} ${P(take())}`;
    }
  } done(); return out.length ? out : null;
}
