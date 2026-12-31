// NURBS curves and surfaces on a grid of control points [x, y, z, w].
export interface Curve3 { n: number; order: number; knots?: number[]; closed?: boolean }
function basis(c: Curve3, steps: number) {
  if (c.n === 1) return [[[0, 1]]] as [number, number][][];
  const k = Math.min(c.order, c.n), total = c.closed ? c.n + k - 1 : c.n, kn = c.knots && c.knots.length >= total + k && k === c.order ? c.knots : Array.from({ length: total + k }, (_, i) => c.closed ? i : Math.max(0, Math.min(total - k + 1, i - k + 1)));
  const lo = kn[k - 1], hi = kn[total], out: [number, number][][] = [], N = c.closed ? steps : steps + 1;
  for (let s = 0; s < N; s++) {
    const t = Math.min(lo + (hi - lo) * s / steps, hi); let i = k - 1; while (i < total - 1 && t >= kn[i + 1]) i++; const b = [1];
    for (let d = 1; d < k; d++) { b.push(0); for (let j = d; j >= 0; j--) { const a = i - d + j, l = j ? (kn[a + d] - kn[a] ? (t - kn[a]) / (kn[a + d] - kn[a]) * b[j - 1] : 0) : 0, r = j < d ? (kn[a + d + 1] - kn[a + 1] ? (kn[a + d + 1] - t) / (kn[a + d + 1] - kn[a + 1]) * b[j] : 0) : 0; b[j] = l + r; } }
    out.push(b.map((w, j) => [(i - k + 1 + j) % c.n, w]));
  }
  return out;
}
export function grid(p: number[][], u: Curve3, v: Curve3, su: number, sv: number) {
  const bu = basis(u, su), bv = basis(v, sv), out: number[][] = [], faces: number[][] = [];
  for (const y of bv) for (const x of bu) { let a = 0, b = 0, c = 0, d = 0; for (const [j, wj] of y) for (const [i, wi] of x) { const q = p[j * u.n + i], w = wj * wi * (q[3] ?? 1); a += q[0] * w; b += q[1] * w; c += q[2] * w; d += w; } d = d || 1; out.push([a / d, b / d, c / d]); }
  const U = bu.length, V = bv.length; if (V > 1) for (let j = 0; j < (v.closed ? V : V - 1); j++) for (let i = 0; i < (u.closed ? U : U - 1); i++) { const a = j * U + i, b = j * U + (i + 1) % U, c = (j + 1) % V * U; faces.push([a, b, c + (i + 1) % U, c + i]); }
  return { p: out, faces, U, V };
}
