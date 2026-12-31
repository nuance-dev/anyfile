// A boundary model: faces cut out of exact surfaces by loops of edges. Readers that only know the exact shape fill this in; step.ts hands it to the mesher.
export type V3 = [number, number, number];
export interface Axes { o: V3; z: V3; x: V3 }
export interface Spline { deg: number; poles: V3[]; w?: number[]; knots: number[] }                       // full knot vector, poles + deg + 1 long
export interface Net { du: number; dv: number; nu: number; nv: number; poles: V3[]; w?: number[]; ku: number[]; kv: number[] }   // poles[u * nv + v]
export type Curve = { t: 'line'; o: V3; d: V3 } | { t: 'circle'; at: Axes; r: number } | { t: 'ellipse'; at: Axes; a: number; b: number } | ({ t: 'spline' } & Spline);
export type Surface =
  | { t: 'plane'; at: Axes } | { t: 'cylinder'; at: Axes; r: number } | { t: 'cone'; at: Axes; r: number; angle: number }   // the radius grows along z
  | { t: 'sphere'; at: Axes; r: number } | { t: 'torus'; at: Axes; R: number; r: number } | ({ t: 'net' } & Net)
  | { t: 'swept'; curve: Curve; d: V3 } | { t: 'spun'; curve: Curve; o: V3; z: V3 } | { t: 'offset'; base: Surface; by: number };
export interface Edge { curve?: Curve; a: number; b: number; same: boolean }                               // vertex numbers; same: the curve runs from a to b
export interface Face { surface: Surface; same: boolean; loops: { edge: number; fwd: boolean }[][]; color?: V3 }
export interface Body { name?: string; color?: V3; vertices: V3[]; edges: Edge[]; faces: Face[]; matrix?: number[] }

export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a: V3, b: V3): V3 => add(a, b, -1), dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a: V3) => Math.hypot(...a), unit = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const across = (z: V3): V3 => unit(cross(z, Math.abs(z[0]) < .9 * len(z) ? [1, 0, 0] : [0, 1, 0]));

/** A smooth-enough curve through points: straight pieces between many of them. */
export const through = (p: V3[]): Curve => { const n = p.length, k = [0]; for (let i = 0; i < n; i++) k.push(i); k.push(n - 1); return { t: 'spline', deg: 1, poles: p, knots: k }; };
/** Knots as value and count, clamped knot vectors only. */
export function runs(k: number[]) { const v: number[] = [], m: number[] = [], tol = 1e-11 * Math.max(1, Math.abs(k[k.length - 1] - k[0])); for (const x of k) if (v.length && x - v[v.length - 1] <= tol) m[m.length - 1]++; else { v.push(x); m.push(1); } return { v, m }; }
