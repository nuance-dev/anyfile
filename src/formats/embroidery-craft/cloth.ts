// Thread on cloth, drawn stitch by stitch: each one a short lit cylinder that dives into the fabric at both ends.
export type Rgb = [number, number, number];
export const hex = (s: string): Rgb => { const n = parseInt(s.replace('#', ''), 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
export const toHex = (c: Rgb) => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export const luma = (c: Rgb) => (c[0] * .299 + c[1] * .587 + c[2] * .114) / 255;

const ANG = 128, TILT = 21, ACROSS = 33, L = [-.48, -.6, .64], H = (() => { const v = [L[0], L[1], L[2] + 1], n = Math.hypot(v[0], v[1], v[2]); return v.map(x => x / n); })();
/** Light on a thread: [diffuse, shine] for a direction, how steeply it dives, and where across it we look. */
const lit = (() => { const all: (Float32Array | undefined)[] = []; return (ai: number) => { let t = all[ai]; if (t) return t; t = all[ai] = new Float32Array(TILT * ACROSS * 2); const a = ai / ANG * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
  for (let i = 0; i < TILT; i++) { const th = (i / (TILT - 1) * 2 - 1) * .85, c = Math.cos(th), s = Math.sin(th), T = [dx * c, dy * c, s], U = [-dx * s, -dy * s, c];
    for (let j = 0; j < ACROSS; j++) { const v = j / (ACROSS - 1) * 2 - 1, k = Math.sqrt(Math.max(0, 1 - v * v)), N = [-dy * v + U[0] * k, dx * v + U[1] * k, U[2] * k], th2 = T[0] * H[0] + T[1] * H[1] + T[2] * H[2], nh = Math.max(0, N[0] * H[0] + N[1] * H[1] + N[2] * H[2]), o = (i * ACROSS + j) * 2;
      t[o] = Math.max(0, N[0] * L[0] + N[1] * L[1] + N[2] * L[2]); t[o + 1] = Math.pow(Math.sqrt(Math.max(0, 1 - th2 * th2)), 26) * (.25 + .75 * nh * nh * nh); } }
  return t; }; })();
const SIN = Float32Array.from({ length: 256 }, (_, i) => Math.sin(i / 128 * Math.PI));

export interface Yarn { dive?: number; twist?: number; shine?: number; shadow?: number; fuzz?: number }
export class Cloth {
  readonly w: number; readonly h: number; readonly px: Uint8ClampedArray;
  constructor(w: number, h: number) { this.w = Math.max(1, Math.round(w)); this.h = Math.max(1, Math.round(h)); if (!(this.w * this.h <= 80e6)) throw new Error('This piece is too large to draw.'); this.px = new Uint8ClampedArray(this.w * this.h * 4); }
  /** Plain woven fabric; yarn is the width of one thread of it in pixels. */
  weave(c: Rgb, yarn: number, depth = 1) {
    const { w, h, px } = this, p = Math.max(1, yarn), n = Math.ceil(Math.max(w, h) / p) + 2; let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, va = Float32Array.from({ length: n }, () => (rnd() - .5) * .06), ha = Float32Array.from({ length: n }, () => (rnd() - .5) * .06), k = Math.min(1, Math.max(0, (p - 1.5) / 2.5)) * depth;
    const tone = Float32Array.from({ length: w }, (_, x) => { const f = x / p % 1 * 2 - 1; return f; });
    for (let y = 0, o = 0; y < h; y++) { const j = y / p | 0, fy = y / p % 1 * 2 - 1; for (let x = 0; x < w; x++, o += 4) { const i = x / p | 0, fx = tone[x], up = i + j & 1, along = up ? fy : fx, across = up ? fx : fy, m = 1 + (up ? va[i] : ha[j]) * depth + k * (.05 - .13 * across * across - .1 * along * along - .06 * across - .05 * along); px[o] = c[0] * m; px[o + 1] = c[1] * m; px[o + 2] = c[2] * m; px[o + 3] = 255; } }
  }
  /** One stitch from a to b, r pixels thick on each side. */
  stitch(ax: number, ay: number, bx: number, by: number, r: number, c: Rgb, y: Yarn = {}) {
    const { w, h, px } = this, dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy); if (!(len < 1e5)) return; const ux = len > 1e-6 ? dx / len : 1, uy = len > 1e-6 ? dy / len : 0, sh = r * (y.shadow ?? .7), R = r + sh + 1, dive = Math.min(len / 2, y.dive ?? r * 3) || 1, shine = (y.shine ?? .55) * 255, tw = r > 1.6 ? (y.twist ?? .1) : 0, tf = 128 / Math.max(3, r * 2.1), T = lit(((Math.round(Math.atan2(uy, ux) / (Math.PI * 2) * ANG) % ANG) + ANG) % ANG);
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - R)), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + R)), x0 = Math.max(0, Math.floor(Math.min(ax, bx) - R)), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + R));
    for (let py = y0; py <= y1; py++) {
      const ry = py + .5 - ay; let lo = x0, hi = x1;
      if (Math.abs(uy) > .02) { const a = (R + ry * ux) / uy + ax, b = (-R + ry * ux) / uy + ax; lo = Math.max(lo, Math.floor(Math.min(a, b) - 1)); hi = Math.min(hi, Math.ceil(Math.max(a, b) + 1)); }
      for (let x = lo, o = (py * w + lo) * 4; x <= hi; x++, o += 4) {
        const rx = x + .5 - ax, s = rx * ux + ry * uy, v = ry * ux - rx * uy, over = s < 0 ? -s : s > len ? s - len : 0, d = over ? Math.hypot(v, over) : Math.abs(v); if (d > R) continue;
        const cover = r + .5 - d;
        if (cover < 1 && sh > 0) { const q = Math.max(0, 1 - Math.max(0, d - r) / sh) * .3, m = 1 - q * q * 3.2 * (v > 0 === ux > 0 ? 1 : .6); px[o] *= m; px[o + 1] *= m; px[o + 2] *= m; }
        if (cover <= 0) continue; const e = Math.min(s, len - s), t = e >= dive ? .5 : s < len / 2 ? 1 - .5 * Math.max(0, e) / dive : .5 * Math.max(0, e) / dive;
        const k = (Math.min(TILT - 1, Math.round(t * (TILT - 1))) * ACROSS + Math.round(Math.max(-1, Math.min(1, v / r)) * 16 + 16)) * 2, edge = e < 0 ? .72 : 1, m = (.5 + .62 * T[k]) * edge * (tw ? 1 + tw * SIN[Math.round((s + v * 1.1) * tf) & 255] : 1), g = T[k + 1] * shine * edge, a = cover < 1 ? cover : 1, G = g * .45;
        const R1 = c[0] * m + g * c[0] / 255 * .55 + G, G1 = c[1] * m + g * c[1] / 255 * .55 + G, B1 = c[2] * m + g * c[2] / 255 * .55 + G; px[o] += (R1 - px[o]) * a; px[o + 1] += (G1 - px[o + 1]) * a; px[o + 2] += (B1 - px[o + 2]) * a;
      }
    }
  }
  /** A flat shiny disc with a hole, as sequins are. */
  sequin(cx: number, cy: number, r: number, c: Rgb) { const { w, h, px } = this; for (let y = Math.max(0, Math.floor(cy - r - 2)); y <= Math.min(h - 1, cy + r + 2); y++) for (let x = Math.max(0, Math.floor(cx - r - 2)); x <= Math.min(w - 1, cx + r + 2); x++) { const dx = x + .5 - cx, dy = y + .5 - cy, d = Math.hypot(dx, dy), o = (y * w + x) * 4, a = Math.min(1, r + .5 - d, d - r * .14 + .5); if (a <= 0) { if (d < r + 2 && d > r) for (let i = 0; i < 3; i++) px[o + i] *= .8; continue; } const m = .72 + .5 * Math.pow(Math.abs(Math.cos(Math.atan2(dy, dx) * 2 + .8)), 3) - (d > r * .9 ? .2 : 0); for (let i = 0; i < 3; i++) px[o + i] += (Math.min(255, c[i] * m + 40 * (m - .7)) - px[o + i]) * a; } }
}
