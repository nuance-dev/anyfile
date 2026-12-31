// Outlines written as SVG path data, absolute commands only.
import { at, f, type M } from './draw.ts';

/** An outline moved through a matrix. Arcs become curves first. */
export function bend(d: string, m: M): string {
  if (m[1] === 0 && m[2] === 0 && m[0] === 1 && m[3] === 1 && !m[4] && !m[5]) return d; let out = '', x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0; const p = (a: number, b: number) => { const q = at(m, a, b); return `${f(q[0])} ${f(q[1])}`; };
  for (const c of d.matchAll(/([MLHVCSAZ])([^MLHVCSAZ]*)/g)) {
    const n = (c[2].match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number), k = c[1]; let i = 0;
    if (k === 'Z') { out += 'Z'; x = sx; y = sy; continue; }
    do {
      if (k === 'M' || k === 'L') { x = n[i++]; y = n[i++]; out += `${k === 'M' && i <= 2 ? 'M' : 'L'}${p(x, y)}`; if (k === 'M' && i <= 2) { sx = x; sy = y; } cx = x; cy = y; } else if (k === 'H') { x = n[i++]; out += `L${p(x, y)}`; cx = x; cy = y; } else if (k === 'V') { y = n[i++]; out += `L${p(x, y)}`; cx = x; cy = y; }
      else if (k === 'C') { out += `C${p(n[i], n[i + 1])} ${p(n[i + 2], n[i + 3])} ${p(n[i + 4], n[i + 5])}`; cx = n[i + 2]; cy = n[i + 3]; x = n[i + 4]; y = n[i + 5]; i += 6; } else if (k === 'S') { out += `C${p(2 * x - cx, 2 * y - cy)} ${p(n[i], n[i + 1])} ${p(n[i + 2], n[i + 3])}`; cx = n[i]; cy = n[i + 1]; x = n[i + 2]; y = n[i + 3]; i += 4; }
      else { for (const b of arc(x, y, n[i], n[i + 4], n[i + 5], n[i + 6])) out += `C${p(b[0], b[1])} ${p(b[2], b[3])} ${p(b[4], b[5])}`; x = cx = n[i + 5]; y = cy = n[i + 6]; i += 7; }
    } while (i < n.length && i < 1e6);
  } return out;
}
/** Only the small round arcs written by this family. */
function arc(x0: number, y0: number, r: number, turn: number, x1: number, y1: number): number[][] {
  const dx = x1 - x0, dy = y1 - y0, q = Math.hypot(dx, dy); if (q < 1e-9 || r < 1e-9) return []; r = Math.max(r, q / 2); const h = Math.sqrt(Math.max(0, r * r - q * q / 4)), s = turn ? 1 : -1, cx = (x0 + x1) / 2 - s * h * dy / q, cy = (y0 + y1) / 2 + s * h * dx / q, a = Math.atan2(y0 - cy, x0 - cx); let w = Math.atan2(y1 - cy, x1 - cx) - a; if (turn && w < 0) w += 2 * Math.PI; if (!turn && w > 0) w -= 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(w) / (Math.PI / 2) - 1e-6)), t = w / n, k = 4 / 3 * Math.tan(t / 4), out: number[][] = []; for (let i = 0; i < n; i++) { const u = a + t * i, v = u + t; out.push([cx + r * (Math.cos(u) - k * Math.sin(u)), cy + r * (Math.sin(u) + k * Math.cos(u)), cx + r * (Math.cos(v) + k * Math.sin(v)), cy + r * (Math.sin(v) - k * Math.cos(v)), cx + r * Math.cos(v), cy + r * Math.sin(v)]); } return out;
}

/** The box an outline fills. */
export function bounds(d: string): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, x = 0, y = 0; const add = (a: number, b: number) => { if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b; };
  const curve = (p: number, a: number, b: number, q: number, put: (v: number) => void) => { const A = -p + 3 * a - 3 * b + q, B = 2 * (p - 2 * a + b), C = a - p, ts = Math.abs(A) < 1e-9 ? [-C / B] : (r => [(-B + r) / (2 * A), (-B - r) / (2 * A)])(Math.sqrt(B * B - 4 * A * C)); for (const t of ts) if (t > 0 && t < 1) put((1 - t) ** 3 * p + 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t * t * b + t ** 3 * q); };
  for (const c of bend(d, [1, 0, 0, 1, 0, 1e-12]).matchAll(/([MLC])([^MLCZ]*)/g)) { const n = (c[2].match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number); if (c[1] === 'C') { add(n[4], n[5]); curve(x, n[0], n[2], n[4], v => add(v, y)); curve(y, n[1], n[3], n[5], v => add(x, v)); x = n[4]; y = n[5]; } else { add(n[0], n[1]); x = n[0]; y = n[1]; } }
  return x0 === Infinity ? [0, 0, 0, 0] : [x0, y0, x1, y1];
}
