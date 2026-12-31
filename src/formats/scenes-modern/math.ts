import type { Mesh } from '../../core/types.ts';
export type M4 = number[];   // column-major
export const ONE: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export const mul = (a: M4, b: M4): M4 => { const o = new Array<number>(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
export const quat = (x: number, y: number, z: number, w: number): M4 => { const l = Math.hypot(x, y, z, w) || 1; x /= l; y /= l; z /= l; w /= l; return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1]; };
export const move = (x: number, y: number, z: number): M4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
export const grow = (x: number, y: number, z: number): M4 => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
export const turn = (axis: number, deg: number): M4 => { const a = deg * Math.PI / 360, s = Math.sin(a), q = [0, 0, 0]; q[axis] = s; return quat(q[0], q[1], q[2], Math.cos(a)); };
export const trs = (t: ArrayLike<number> = [0, 0, 0], r: ArrayLike<number> = [0, 0, 0, 1], s: ArrayLike<number> = [1, 1, 1]): M4 => { const m = quat(r[0], r[1], r[2], r[3]); for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) m[c * 4 + k] *= s[c]; m[12] = t[0]; m[13] = t[1]; m[14] = t[2]; return m; };
export const at = (m: M4, x: number, y: number, z: number): [number, number, number] => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
export function invert(m: M4): M4 {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10], A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = a * A + b * B + c * C || 1e-30;
  const o = [A / D, B / D, C / D, 0, (c * h - b * i) / D, (a * i - c * g) / D, (b * g - a * h) / D, 0, (b * f - c * e) / D, (c * d - a * f) / D, (a * e - b * d) / D, 0, 0, 0, 0, 1], t = at(o, m[12], m[13], m[14]); o[12] = -t[0]; o[13] = -t[1]; o[14] = -t[2]; return o;
}
const srgb = (v: number) => v <= 0 ? 0 : v >= 1 ? 1 : v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;
export const shown = (c: ArrayLike<number>): [number, number, number] => [srgb(c[0]), srgb(c[1]), srgb(c[2])];
export const toShown = (a: Float32Array) => { for (let i = 0; i < a.length; i++) a[i] = srgb(a[i]); return a; };
/** Vertices moved by up to n bones each. */
export function skin(p: Float32Array, nor: Float32Array | undefined, joints: ArrayLike<number>, weights: ArrayLike<number>, per: number, bones: M4[]) {
  const n = p.length / 3, o = new Float32Array(p.length), on = nor && new Float32Array(p.length), m = new Array<number>(16);
  for (let i = 0; i < n; i++) {
    m.fill(0); let sum = 0; for (let k = 0; k < per; k++) { const w = weights[i * per + k], b = bones[joints[i * per + k]]; if (!w || !b) continue; sum += w; for (let j = 0; j < 16; j++) m[j] += b[j] * w; }
    if (!sum) { for (let j = 0; j < 3; j++) { o[i * 3 + j] = p[i * 3 + j]; if (on) on[i * 3 + j] = nor![i * 3 + j]; } continue; }
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2]; for (let j = 0; j < 3; j++) o[i * 3 + j] = (m[j] * x + m[4 + j] * y + m[8 + j] * z + m[12 + j]) / sum;
    if (on) { const X = nor![i * 3], Y = nor![i * 3 + 1], Z = nor![i * 3 + 2]; for (let j = 0; j < 3; j++) on[i * 3 + j] = m[j] * X + m[4 + j] * Y + m[8 + j] * Z; }
  }
  return { p: o, n: on };
}
export const triangles = (ms: Mesh[]) => ms.reduce((a, m) => a + ((m.mode ?? 'triangles') === 'triangles' ? (m.indices?.length ?? m.positions.length / 3) / 3 | 0 : 0), 0);
export const count = (n: number) => n ? n.toLocaleString('en-US') : undefined;
