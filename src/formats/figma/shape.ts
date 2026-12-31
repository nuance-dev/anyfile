// Outlines: the ready made ones in the file, and plain ones for the rare node that has none.
import type { Bytes } from '../../core/types.ts';
import type { Msg } from './kiwi.ts';

export type Mat = [number, number, number, number, number, number];   // a b c d e f, as in SVG
export const ONE: Mat = [1, 0, 0, 1, 0, 0];
export const mat = (t?: Msg): Mat => t ? [t.m00 ?? 1, t.m10 ?? 0, t.m01 ?? 0, t.m11 ?? 1, t.m02 ?? 0, t.m12 ?? 0] : ONE;
export const mul = (p: Mat, q: Mat): Mat => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3], p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]];
export const inv = (m: Mat): Mat | null => { const d = m[0] * m[3] - m[1] * m[2]; if (!d || !Number.isFinite(d)) return null; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
export const box = (m: Mat, x: number, y: number, w: number, h: number): [number, number, number, number] => { const xs = [x, x + w].flatMap(a => [y, y + h].map(b => m[0] * a + m[2] * b + m[4])), ys = [x, x + w].flatMap(a => [y, y + h].map(b => m[1] * a + m[3] * b + m[5])); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
export const num = (v: number) => { const r = Math.round(v * 1000) / 1000; return Number.isFinite(r) ? r === 0 ? '0' : String(r) : '0'; };
const fine = (v: number) => { const r = Math.round(v * 1e5) / 1e5; return Number.isFinite(r) ? r === 0 ? '0' : String(r) : '0'; };
export const at = (m: Mat) => m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 ? m[4] || m[5] ? ` transform="translate(${num(m[4])} ${num(m[5])})"` : '' : ` transform="matrix(${fine(m[0])} ${fine(m[1])} ${fine(m[2])} ${fine(m[3])} ${num(m[4])} ${num(m[5])})"`;

const N = [0, 2, 2, 4, 6], L = 'ZMLQC';
/** A path blob: one byte per command, then its points as 32 bit floats. */
export function outline(b: Bytes | undefined, m: Mat = ONE): string {
  if (!b?.length) return ''; const v = new DataView(b.buffer, b.byteOffset, b.byteLength), plain = m === ONE; let p = 0, s = '';
  while (p < b.length) { const c = b[p++], n = N[c]; if (n === undefined || p + n * 4 > b.length) break; if (!s && c !== 1) { p += n * 4; continue; } s += L[c]; for (let i = 0; i < n; i += 2) { const x = v.getFloat32(p, true), y = v.getFloat32(p + 4, true); p += 8; if (i) s += ' '; s += plain ? `${num(x)} ${num(y)}` : `${num(m[0] * x + m[2] * y + m[4])} ${num(m[1] * x + m[3] * y + m[5])}`; } }
  return s;
}

const K = .5522847;
export function rect(w: number, h: number, r: [number, number, number, number], x = 0, y = 0): string {
  const k = Math.min(1, w / Math.max(r[0] + r[1], r[3] + r[2], 1e-9), h / Math.max(r[0] + r[3], r[1] + r[2], 1e-9)), [a, b, c, d] = r.map(v => Math.max(0, v) * k), X = (v: number) => num(x + v), Y = (v: number) => num(y + v), i = 1 - K; if (!(a + b + c + d)) return `M${X(0)} ${Y(0)}H${X(w)}V${Y(h)}H${X(0)}Z`;
  return `M${X(a)} ${Y(0)}H${X(w - b)}${b ? `C${X(w - b * i)} ${Y(0)} ${X(w)} ${Y(b * i)} ${X(w)} ${Y(b)}` : ''}V${Y(h - c)}${c ? `C${X(w)} ${Y(h - c * i)} ${X(w - c * i)} ${Y(h)} ${X(w - c)} ${Y(h)}` : ''}H${X(d)}${d ? `C${X(d * i)} ${Y(h)} ${X(0)} ${Y(h - d * i)} ${X(0)} ${Y(h - d)}` : ''}V${Y(a)}${a ? `C${X(0)} ${Y(a * i)} ${X(a * i)} ${Y(0)} ${X(a)} ${Y(0)}` : ''}Z`;
}
/** The line around a rectangle as an outline of its own: `out` and `into` are how far it goes each way, per side from the top clockwise. */
export function frame(w: number, h: number, r: [number, number, number, number], out: number[], into: number[]): string {
  const g = (d: number, o: number) => d > 0 ? Math.max(0, d + o) : 0, a = rect(w + out[3] + out[1], h + out[0] + out[2], r.map(v => g(v, out[0])) as typeof r, -out[3], -out[0]), iw = w - into[1] - into[3], ih = h - into[0] - into[2];
  return iw > 0 && ih > 0 ? a + rect(iw, ih, r.map(v => g(v, -into[0])) as typeof r, into[3], into[0]) : a;
}
export const radii = (n: Msg): [number, number, number, number] => { const c = n.cornerRadius ?? 0; return [n.rectangleTopLeftCornerRadius ?? c, n.rectangleTopRightCornerRadius ?? c, n.rectangleBottomRightCornerRadius ?? c, n.rectangleBottomLeftCornerRadius ?? c]; };
export function ellipse(w: number, h: number, arc?: Msg): string {
  const rx = w / 2, ry = h / 2, s = arc?.startingAngle ?? 0, e = arc?.endingAngle ?? Math.PI * 2, q = arc?.innerRadius ?? 0, full = Math.abs(e - s) >= Math.PI * 2 - 1e-4, p = (t: number, k: number) => `${num(rx + rx * k * Math.cos(t))} ${num(ry + ry * k * Math.sin(t))}`;
  const ring = (k: number, a: number, b: number) => { const n = Math.max(2, Math.ceil(Math.abs(b - a) / (Math.PI / 2))), f = b > a ? 1 : 0; let o = ''; for (let i = 1; i <= n; i++) o += `A${num(rx * k)} ${num(ry * k)} 0 0 ${f} ${p(a + (b - a) * i / n, k)}`; return o; };
  if (full) return `M${p(0, 1)}${ring(1, 0, Math.PI * 2)}Z${q > 0 ? `M${p(0, q)}${ring(q, Math.PI * 2, 0)}Z` : ''}`;
  return `M${p(s, 1)}${ring(1, s, e)}L${q > 0 ? `${p(e, q)}${ring(q, e, s)}` : `${num(rx)} ${num(ry)}`}Z`;
}
export function star(w: number, h: number, n: number, inner?: number): string { const c = Math.min(200, Math.max(3, n)), t = inner === undefined ? c : c * 2; let s = ''; for (let i = 0; i < t; i++) { const a = -Math.PI / 2 + i * Math.PI * 2 / t, k = inner !== undefined && i & 1 ? inner : 1; s += `${i ? 'L' : 'M'}${num(w / 2 + w / 2 * k * Math.cos(a))} ${num(h / 2 + h / 2 * k * Math.sin(a))}`; } return s + 'Z'; }

/** A drawing kept as points and the lines between them. Returns filled regions and the bare lines. */
export function network(b: Bytes | undefined, sx: number, sy: number): { fills: { d: string; odd: boolean; style: number }[]; line: string } | null {
  if (!b || b.length < 12) return null; const v = new DataView(b.buffer, b.byteOffset, b.byteLength), u = (p: number) => v.getUint32(p, true), f = (p: number) => v.getFloat32(p, true), nv = u(0), ns = u(4), nr = u(8); if (12 + nv * 12 + ns * 28 > b.length) return null;
  const P = (i: number): [number, number] => i < nv ? [f(12 + i * 12 + 4) * sx, f(12 + i * 12 + 8) * sy] : [0, 0], q = 12 + nv * 12;
  const seg = (i: number) => { const p = q + i * 28, a = P(u(p + 4)), z = P(u(p + 16)); return { s: u(p + 4), e: u(p + 16), a, z, c: [a[0] + f(p + 8) * sx, a[1] + f(p + 12) * sy], k: [z[0] + f(p + 20) * sx, z[1] + f(p + 24) * sy], flat: !f(p + 8) && !f(p + 12) && !f(p + 20) && !f(p + 24) }; };
  const draw = (g: ReturnType<typeof seg>, back: boolean) => { const [c, k, z] = back ? [g.k, g.c, g.a] : [g.c, g.k, g.z]; return g.flat ? `L${num(z[0])} ${num(z[1])}` : `C${num(c[0])} ${num(c[1])} ${num(k[0])} ${num(k[1])} ${num(z[0])} ${num(z[1])}`; };
  const chain = (ids: number[]) => { let s = '', last = -1; ids.forEach((id, i) => { const g = seg(id), nx = i + 1 < ids.length ? seg(ids[i + 1]) : null, back = last >= 0 ? g.s !== last && g.e === last : !!nx && g.e !== nx.s && g.e !== nx.e && (g.s === nx.s || g.s === nx.e), from = back ? g.e : g.s; if (from !== last) { const o = P(from); s += `M${num(o[0])} ${num(o[1])}`; } s += draw(g, back); last = back ? g.s : g.e; }); return s; };
  const fills: { d: string; odd: boolean; style: number }[] = []; let p = q + ns * 28;
  for (let i = 0; i < nr && p + 8 <= b.length; i++) { const w = u(p), nl = u(p + 4); p += 8; let d = ''; for (let j = 0; j < nl && p + 4 <= b.length; j++) { const n = u(p); p += 4; if (p + n * 4 > b.length) break; const ids: number[] = []; for (let k = 0; k < n; k++, p += 4) if (u(p) < ns) ids.push(u(p)); d += chain(ids) + 'Z'; } fills.push({ d, odd: !(w & 1), style: w >>> 1 }); }
  return { fills, line: chain(Array.from({ length: ns }, (_, i) => i)) };
}
