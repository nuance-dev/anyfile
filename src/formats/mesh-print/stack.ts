import type { Opened } from '../../core/types.ts';
import { Floats, Ints, mm } from './geo.ts';

/** Pictures of layers, as runs of lit pixels. run(start, length, light 0..255) counts pixels along rows. */
export interface Stack { w: number; h: number; n: number; px: number; py: number; high: number; flipX?: boolean; flipY?: boolean; layer(i: number, run: (at: number, len: number, light: number) => void): void }

/** Builds the printed thing back from its layers: a solid to turn around, and the layers to go through. */
export function solid(s: Stack, facts: Record<string, string | number | undefined>): Opened {
  const { w, h, n } = s; if (!(w > 0 && h > 0 && n > 0) || w * h > 1 << 28 || n > 50000) throw new Error('This print is damaged.'); if (!(s.px > 0) || s.px > 5) s.px = .05; if (!(s.py > 0) || s.py > 5) s.py = s.px; if (!(s.high > 0) || s.high > 5) s.high = .05;
  let x0 = w, x1 = -1, y0 = h, y1 = -1, z0 = n, z1 = -1;
  for (let i = 0; i < n; i++) s.layer(i, (at, len, v) => { if (v < 40 || len <= 0 || at >= w * h) return; const e = Math.min(at + len, w * h) - 1, ya = at / w | 0, yb = e / w | 0; if (ya < y0) y0 = ya; if (yb > y1) y1 = yb; if (ya === yb) { const a = at - ya * w, b = e - yb * w; if (a < x0) x0 = a; if (b > x1) x1 = b; } else { x0 = 0; x1 = w - 1; } if (i < z0) z0 = i; z1 = i; });
  if (x1 < 0) throw new Error('Every layer of this print is empty.');
  const X = (x1 - x0 + 1) * s.px, Y = (y1 - y0 + 1) * s.py, Z = (z1 - z0 + 1) * s.high, cell = Math.max(X, Y, Z) / 300, fx = Math.max(1, Math.round(cell / s.px)), fy = Math.max(1, Math.round(cell / s.py)), fz = Math.max(1, Math.round(cell / s.high)), P = 2, W = Math.ceil((x1 - x0 + 1) / fx) + P * 2, H = Math.ceil((y1 - y0 + 1) / fy) + P * 2, D = Math.ceil((z1 - z0 + 1) / fz) + P * 2, sum = new Float32Array(W * H), data = new Uint8Array(W * H * D);
  for (let k = 0; k < D - P * 2; k++) {
    sum.fill(0); const from = z0 + k * fz, to = Math.min(z1 + 1, from + fz);
    for (let i = from; i < to; i++) s.layer(i, (at, len, v) => { if (!v) return; const e = Math.min(at + len, w * h); while (at < e) { const y = at / w | 0, row = y * w, end = Math.min(e, row + w); let a = Math.max(at - row, x0) - x0; const b = Math.min(end - row, x1 + 1) - x0; if (y >= y0 && y <= y1 && b > a) { const r = ((y - y0) / fy | 0) + P, o = (s.flipY ? H - 1 - r : r) * W; while (a < b) { const c = a / fx | 0, q = Math.min(b, (c + 1) * fx); sum[o + (s.flipX ? W - 1 - c - P : c + P)] += (q - a) * v; a = q; } } at = end; } });
    const g = 1 / (fx * fy * (to - from)), o = (k + P) * W * H; for (let i = 0; i < W * H; i++) data[o + i] = Math.min(255, sum[i] * g + .5);
  }
  const step: [number, number, number] = [fx * s.px, fy * s.py, fz * s.high], m = skin(soften(data, W, H), W, H, D, step, 88); m.positions.forEach((v, i, a) => { if (i % 3 === 2) a[i] = v - (P - .5) * step[2]; });
  if (!m.indices.length) throw new Error('Every layer of this print is empty.');
  return { view: { kind: 'mesh', up: 'z', meshes: [{ positions: m.positions, normals: m.normals, indices: m.indices, color: [.66, .7, .75], rough: .38 }] }, facts: { ...facts, Layers: n, 'Layer height': `${+s.high.toFixed(4)} mm`, Size: mm([X, Y, Z]) }, also: [{ name: 'Layers', view: { kind: 'volume', w: W, h: H, d: D, data, spacing: step, window: [128, 256] } }] };
}

/** A light blur along each axis, so the steps between layers read as a surface. */
function soften(a: Uint8Array, W: number, H: number) { let src = a; for (const s of [1, W, W * H]) { const o = new Uint8Array(src.length); for (let i = s; i < src.length - s; i++) o[i] = src[i - s] + 2 * src[i] + src[i + s] + 2 >> 2; src = o; } return src; }

/** The surface where a field crosses a level: one point per crossed cell, joined across crossed edges. */
export function skin(f: Uint8Array, W: number, H: number, D: number, [dx, dy, dz]: [number, number, number], level: number) {
  const p = new Floats(1 << 18), nn = new Floats(1 << 18), ix = new Ints(3 << 17), S = W * H, id = [new Int32Array(S), new Int32Array(S)], C = [0, 1, W, W + 1, S, S + 1, S + W, S + W + 1], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], v = new Float32Array(8);
  for (let z = 0; z + 1 < D; z++) {
    const now = id[z & 1], old = id[z + 1 & 1]; now.fill(-1);
    for (let y = 0; y + 1 < H; y++) for (let x = 0; x + 1 < W; x++) {
      const o = z * S + y * W + x; let mask = 0; for (let k = 0; k < 8; k++) { const q = f[o + C[k]]; v[k] = q; if (q >= level) mask |= 1 << k; } if (mask === 0 || mask === 255) continue;
      let a = 0, b = 0, c = 0, n = 0; for (const [i, j] of E) if ((mask >> i & 1) !== (mask >> j & 1)) { const t = (level - v[i]) / (v[j] - v[i]); a += (i & 1) + ((j & 1) - (i & 1)) * t; b += (i >> 1 & 1) + ((j >> 1 & 1) - (i >> 1 & 1)) * t; c += (i >> 2) + ((j >> 2) - (i >> 2)) * t; n++; }
      now[y * W + x] = p.n / 3; p.add((x + a / n) * dx, (y + b / n) * dy, (z + c / n) * dz); let gx = v[0] - v[1] + v[2] - v[3] + v[4] - v[5] + v[6] - v[7], gy = v[0] + v[1] - v[2] - v[3] + v[4] + v[5] - v[6] - v[7], gz = v[0] + v[1] + v[2] + v[3] - v[4] - v[5] - v[6] - v[7]; gx /= dx; gy /= dy; gz /= dz; const l = Math.hypot(gx, gy, gz) || 1; nn.add(gx / l, gy / l, gz / l);
      const inside = mask & 1; const quad = (A: number, B: number, C2: number, D2: number) => { if (A < 0 || B < 0 || C2 < 0 || D2 < 0) return; if (inside) { ix.add(A, B, C2); ix.add(A, C2, D2); } else { ix.add(A, C2, B); ix.add(A, D2, C2); } }, r = y * W + x;
      if (y && z && inside !== (mask >> 1 & 1)) quad(now[r], now[r - W], old[r - W], old[r]); if (x && z && inside !== (mask >> 2 & 1)) quad(now[r], old[r], old[r - 1], now[r - 1]); if (x && y && inside !== (mask >> 4 & 1)) quad(now[r], now[r - 1], now[r - W - 1], now[r - W]);
    }
  }
  return { positions: p.done(), normals: nn.done(), indices: ix.done() };
}
