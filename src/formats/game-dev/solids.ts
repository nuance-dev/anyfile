// Simple bodies, built once and gathered by the look they share. Used by the 3D scenes of several makers.
import type { Bitmap, Mesh } from '../../core/types.ts';
import { at, euler, mul, ONE, trs, turn, type Mat, type V3 } from '../models-game/kit.ts';
export { at, euler, mul, ONE, trs, turn };
export type { Mat, V3 };
export interface Form { p: number[]; n: number[]; t: number[] }
const kept = new Map<string, Form>(), make = (k: string, f: (o: Form) => void) => { let o = kept.get(k); if (!o) { o = { p: [], n: [], t: [] }; f(o); if (kept.size < 300) kept.set(k, o); } return o; };
const flat = (o: Form, v: V3[]) => { const [a, b, c] = v, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n as V3) || 1, uv = v.length === 4 ? [[0, 0], [1, 0], [1, 1], [0, 1]] : [[0, 0], [1, 0], [0, 1]]; for (let i = 2; i < v.length; i++) for (const k of [0, i - 1, i]) { o.p.push(...v[k]); o.n.push(n[0] / l, n[1] / l, n[2] / l); o.t.push(...uv[k] ?? [0, 0]); } };
/** All of them one unit across, centred. Faces run counter-clockwise seen from outside. */
export const box = () => make('box', o => { const c = (x: number, y: number, z: number): V3 => [x - .5, y - .5, z - .5]; flat(o, [c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1)]); flat(o, [c(1, 0, 0), c(0, 0, 0), c(0, 1, 0), c(1, 1, 0)]); flat(o, [c(1, 0, 1), c(1, 0, 0), c(1, 1, 0), c(1, 1, 1)]); flat(o, [c(0, 0, 0), c(0, 0, 1), c(0, 1, 1), c(0, 1, 0)]); flat(o, [c(0, 1, 1), c(1, 1, 1), c(1, 1, 0), c(0, 1, 0)]); flat(o, [c(0, 0, 0), c(1, 0, 0), c(1, 0, 1), c(0, 0, 1)]); });
/** A ramp: full height at the back (+z), nothing at the front. */
export const wedge = () => make('wedge', o => { const a: V3 = [-.5, -.5, -.5], b: V3 = [.5, -.5, -.5], c: V3 = [.5, -.5, .5], d: V3 = [-.5, -.5, .5], e: V3 = [.5, .5, .5], f: V3 = [-.5, .5, .5]; flat(o, [a, b, c, d]); flat(o, [d, c, e, f]); flat(o, [b, a, f, e]); flat(o, [b, e, c]); flat(o, [a, d, f]); });
export const corner = () => make('corner', o => { const a: V3 = [-.5, -.5, -.5], b: V3 = [.5, -.5, -.5], c: V3 = [.5, -.5, .5], d: V3 = [-.5, -.5, .5], t: V3 = [.5, .5, -.5]; flat(o, [a, b, c, d]); flat(o, [b, a, t]); flat(o, [c, b, t]); flat(o, [d, c, t]); flat(o, [a, d, t]); });
export const plane = () => make('plane', o => { flat(o, [[-.5, 0, .5], [.5, 0, .5], [.5, 0, -.5], [-.5, 0, -.5]]); });
export const quad = () => make('quad', o => { flat(o, [[-.5, -.5, 0], [.5, -.5, 0], [.5, .5, 0], [-.5, .5, 0]]); });
/** Turned about y from a list of [radius, height, normal out, normal up]. */
function lathe(o: Form, prof: [number, number, number, number][], N: number) { for (let i = 1; i < prof.length; i++) { const A = prof[i - 1], B = prof[i]; if (A[0] === B[0] && A[1] === B[1]) continue; for (let k = 0; k < N; k++) { const q = [k, k + 1].map(j => [Math.sin(j / N * 2 * Math.PI), Math.cos(j / N * 2 * Math.PI)]), v = (r: typeof A, j: number, tv: number) => { o.p.push(r[0] * q[j][0], r[1], r[0] * q[j][1]); o.n.push(r[2] * q[j][0], r[3], r[2] * q[j][1]); o.t.push((k + j) / N, tv); }, a = (i - 1) / (prof.length - 1), b = i / (prof.length - 1); if (A[0] > 1e-9) { v(A, 0, a); v(A, 1, a); v(B, 1, b); } if (B[0] > 1e-9) { v(A, 0, a); v(B, 1, b); v(B, 0, b); } } } }
export const sphere = (N = 32) => make('sphere' + N, o => lathe(o, Array.from({ length: N / 2 + 1 }, (_, i) => { const a = (i / (N / 2) - .5) * Math.PI, c = Math.cos(a), s = Math.sin(a); return [Math.abs(c) < 1e-9 ? 0 : c / 2, s / 2, c, s]; }), N));
/** Radii are of the bottom and the top; height is one. */
export const tube = (r0 = .5, r1 = .5, caps = true, N = 32) => make(`tube${r0}/${r1}/${caps}/${N}`, o => { const l = Math.hypot(1, r0 - r1); if (caps) lathe(o, [[0, -.5, 0, -1], [r0, -.5, 0, -1]], N); lathe(o, [[r0, -.5, 1 / l, (r0 - r1) / l], [r1, .5, 1 / l, (r0 - r1) / l]], N); if (caps) lathe(o, [[r1, .5, 0, 1], [0, .5, 0, 1]], N); });
/** Whole height h, radius r. */
export const capsule = (r: number, h: number) => make(`capsule${r}/${h}`, o => { const m = Math.max(0, h / 2 - r), N = 24, p: [number, number, number, number][] = []; for (let i = 0; i <= N; i++) { const a = (i / N - .5) * Math.PI, c = Math.cos(a), s = Math.sin(a), y = s * r + (i * 2 < N ? -m : m); if (i * 2 === N) p.push([r, -m, 1, 0]); p.push([Math.abs(c) < 1e-9 ? 0 : c * r, y, c, s]); } lathe(o, p, 28); });
export const torus = (inner: number, outer: number) => make(`torus${inner}/${outer}`, o => { const R = (inner + outer) / 2, r = (outer - inner) / 2, n = 18; lathe(o, Array.from({ length: n + 1 }, (_, i) => { const a = i / n * 2 * Math.PI; return [R + r * Math.cos(a), r * Math.sin(a), Math.cos(a), Math.sin(a)]; }), 40); });
export const prism = (left = .5) => make('prism' + left, o => { const t = left - .5, a: V3 = [-.5, -.5, .5], b: V3 = [.5, -.5, .5], c: V3 = [t, .5, .5], d: V3 = [-.5, -.5, -.5], e: V3 = [.5, -.5, -.5], f: V3 = [t, .5, -.5]; flat(o, [a, b, c]); flat(o, [e, d, f]); flat(o, [b, e, f, c]); flat(o, [d, a, c, f]); flat(o, [d, e, b, a]); });

export interface Look { color?: [number, number, number]; opacity?: number; metal?: number; rough?: number; texture?: Bitmap }
/** Gathers bodies by look, so a scene of thousands of parts stays a handful of meshes. */
export class Scene {
  private by = new Map<string, { look: Look; p: number[]; n: number[]; t: number[]; name?: string }>(); count = 0; private size = 0; full = false; private tex = new Map<Bitmap, number>();
  add(f: Form, m: Mat, look: Look, name?: string, swap = false) {
    if (this.size + f.p.length > 2.4e7) { this.full = true; return; } this.size += f.p.length; this.count++; let ti = 0; if (look.texture) { ti = this.tex.get(look.texture) ?? this.tex.size + 1; this.tex.set(look.texture, ti); } const key = `${look.color?.map(c => c.toFixed(3))}|${look.opacity ?? 1}|${look.metal ?? 0}|${look.rough ?? ''}|${ti}`; let g = this.by.get(key); if (!g) this.by.set(key, g = { look, p: [], n: [], t: [], name });
    const [a, b, c, , d, e, h, , i, j, k] = m, N = [e * k - h * j, h * i - d * k, d * j - e * i, c * j - b * k, a * k - c * i, b * i - a * j, b * h - c * e, c * d - a * h, a * e - b * d], det = a * N[0] + b * N[1] + c * N[2], s = det < 0 ? -1 : 1, flip = (det < 0) !== swap;
    for (let v = 0; v < f.p.length; v += 9) for (const o of flip ? [0, 6, 3] : [0, 3, 6]) { const q = v + o, t = q / 3 * 2; const P = at(m, f.p[q], f.p[q + 1], f.p[q + 2]); g.p.push(P[0], P[1], P[2]); const x = f.n[q], y = f.n[q + 1], z = f.n[q + 2], X = (N[0] * x + N[3] * y + N[6] * z) * s, Y = (N[1] * x + N[4] * y + N[7] * z) * s, Z = (N[2] * x + N[5] * y + N[8] * z) * s, l = Math.hypot(X, Y, Z) || 1; g.n.push(X / l, Y / l, Z / l); g.t.push(f.t[t] ?? 0, f.t[t + 1] ?? 0); }
  }
  meshes(): Mesh[] { return [...this.by.values()].sort((a, b) => (b.look.opacity ?? 1) - (a.look.opacity ?? 1)).map(g => ({ positions: Float32Array.from(g.p), normals: Float32Array.from(g.n), uvs: g.look.texture ? Float32Array.from(g.t) : undefined, color: g.look.color, opacity: g.look.opacity, metal: g.look.metal, rough: g.look.rough ?? .75, texture: g.look.texture, name: g.name })); }
}
