// Hatching: families of parallel dashed lines, kept inside an outline.
import { type Path, flat, type Sheet } from './draw.ts';
export interface Family { angle: number; x: number; y: number; dx: number; dy: number; dash: number[] }
/** Offsets here are already turned, as DXF stores them. False when the lines would be too dense to tell apart. */
export function hatch(on: Sheet, loops: Path, fam: Family[], color: string, budget = { left: 300000 }): boolean {
  const runs = flat(loops, 10); if (!runs.length) return true; let ok = true; const edges: number[] = []; for (const r of runs) { for (let i = 0; i < r.length; i += 2) { const j = i + 2 < r.length ? i + 2 : 0; edges.push(r[i], r[i + 1], r[j], r[j + 1]); } }
  for (const f of fam) {
    const c = Math.cos(f.angle), s = Math.sin(f.angle), gap = -f.dx * s + f.dy * c, slip = f.dx * c + f.dy * s; if (Math.abs(gap) < 1e-12) continue; const full = f.dash.reduce((a, b) => a + Math.abs(b), 0);
    let lo = Infinity, hi = -Infinity; const E: number[] = new Array(edges.length); for (let i = 0; i < edges.length; i += 2) { const x = edges[i] - f.x, y = edges[i + 1] - f.y, v = (-x * s + y * c) / gap; E[i] = x * c + y * s; E[i + 1] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
    const a = Math.ceil(lo), b = Math.floor(hi), n = b - a + 1; if (n <= 0) continue; if (n > 5000 || (budget.left -= n) < 0) { ok = false; continue; }
    const cuts: number[][] = Array.from({ length: n }, () => []); for (let i = 0; i < E.length; i += 4) { let u1 = E[i], v1 = E[i + 1], u2 = E[i + 2], v2 = E[i + 3]; if (v1 === v2) continue; if (v1 > v2) { [u1, v1, u2, v2] = [u2, v2, u1, v1]; } for (let k = Math.max(a, Math.ceil(v1)); k < v2 && k <= b; k++) cuts[k - a].push(u1 + (u2 - u1) * (k - v1) / (v2 - v1)); }
    const out: Path = [], P = (u: number, k: number) => { const v = k * gap; return [f.x + u * c - v * s, f.y + u * s + v * c] as const; };
    for (let q = 0; q < n; q++) {
      const t = cuts[q].sort((x, y) => x - y), k = q + a; for (let i = 0; i + 1 < t.length; i += 2) {
        const u0 = t[i], u1 = t[i + 1]; if (!(u1 > u0)) continue; if (!(full > 0) || f.dash.length < 1 || f.dash.every(d => d > 0)) { out.push(0, ...P(u0, k), 1, ...P(u1, k)); continue; }
        const o = k * slip, m = (u1 - u0) / full * f.dash.length; if ((budget.left -= m) < 0) { ok = false; break; } let u = o + Math.floor((u0 - o) / full) * full, guard = 0;
        while (u < u1 && guard++ < 100000) for (const d of f.dash) { const e = u + Math.abs(d); if (d >= 0) { const x = Math.max(u, u0), y = Math.min(e, u1); if (y > x || (d === 0 && x === u && u <= u1)) out.push(0, ...P(x, k), 1, ...P(Math.max(x, y), k)); } u = e; }
      }
    }
    if (out.length) on.line(out, color);
  }
  return ok;
}
