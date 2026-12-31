// The ready-made shapes of old Office. Every outline is drawn on a square of 21600 units and stretched to its box.
import { n2 } from '../publishing/draw.ts';

/** One surface of a shape. shade: below 0 darker, above 0 lighter than the fill. */
export interface Face { d: string; shade?: number; fill?: false; line?: false }
type Pt = [number, number];
const S = 21600, H = 10800, R = Math.PI / 180;

class Pen {
  d = ''; x = 0; y = 0; kx: number; ky: number;
  constructor(w: number, h: number) { this.kx = w / S; this.ky = h / S; }
  private p(x: number, y: number) { this.x = x; this.y = y; return `${n2(x * this.kx)} ${n2(y * this.ky)}`; }
  M(x: number, y: number) { this.d += `M${this.p(x, y)}`; return this; }
  L(...v: number[]) { for (let i = 0; i + 1 < v.length; i += 2) this.d += `L${this.p(v[i], v[i + 1])}`; return this; }
  C(...v: number[]) { for (let i = 0; i + 5 < v.length; i += 6) this.d += `C${this.p(v[i], v[i + 1])} ${this.p(v[i + 2], v[i + 3])} ${this.p(v[i + 4], v[i + 5])}`; return this; }
  Z() { this.d += 'Z'; return this; }
  /** Around a centre, angles in degrees, clockwise on screen. */
  A(cx: number, cy: number, rx: number, ry: number, a: number, sweep: number, join: 'M' | 'L' | '' = 'L') {
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / 90 - 1e-6)), s = sweep / n * R, k = 4 / 3 * Math.tan(s / 4), at = (u: number, v: number): Pt => [cx + u * rx, cy + v * ry]; a *= R;
    if (join === 'M' || !this.d) this.M(...at(Math.cos(a), Math.sin(a))); else if (join === 'L') this.L(...at(Math.cos(a), Math.sin(a)));
    for (let i = 0; i < n; i++) { const p = a + i * s, q = p + s, c = Math.cos(p), z = Math.sin(p), C = Math.cos(q), Z = Math.sin(q); this.C(...at(c - k * z, z + k * c), ...at(C + k * Z, Z - k * C), ...at(C, Z)); } return this;
  }
  O(cx = H, cy = H, rx = H, ry = rx) { return this.A(cx, cy, rx, ry, 180, 360, 'M').Z(); }
  P(...v: number[]) { return this.M(v[0], v[1]).L(...v.slice(2)).Z(); }
}

const BURST1 = [10800, 5800, 14522, 0, 14155, 5325, 18380, 4457, 16702, 7315, 21097, 8137, 17607, 10475, 21600, 13290, 16837, 12942, 18145, 18095, 14020, 14457, 13247, 19737, 10532, 14935, 8485, 21600, 7715, 15627, 4762, 17617, 5667, 13937, 135, 14587, 3722, 11775, 0, 8615, 4627, 7617, 370, 2295, 7312, 6320, 8352, 2295];
const BURST2 = [11462, 4342, 14790, 0, 14525, 5777, 18007, 3172, 16380, 6532, 21600, 6645, 16985, 9402, 18270, 11290, 16380, 12310, 18877, 15632, 14640, 14350, 14942, 17370, 12180, 15935, 11612, 18842, 9872, 17370, 8700, 19712, 7527, 18125, 4917, 21600, 4805, 18240, 1285, 17825, 3330, 15370, 0, 12877, 3935, 11592, 1172, 8270, 5372, 7817, 4502, 3625, 8550, 6382, 9722, 1887];
const CLOUD = [6753, 9190, -11429249, 7426832, 5333, 7267, -8646143, 5396714, 4365, 5945, -8748475, 5983381, 4857, 6595, -7859164, 7034504, 5333, 7273, -4722533, 6541615, 6775, 9220, -2776035, 7816140, 5785, 7867, 37501, 6842000, 6752, 9215, 1347096, 6910353, 7720, 10543, 3974558, 4542661, 4360, 5918, -16496525, 8804134, 4345, 5945, -14809710, 9151131];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Null when the shape is not one we know. adj: the yellow handles, undefined where nobody moved them. */
export function form(type: number, w: number, h: number, adj: (number | undefined)[]): Face[] | null {
  const pen = () => new Pen(w, h), a = (i: number, d: number) => adj[i] ?? d, P = (...v: number[]): Face[] => [{ d: pen().P(...v).d }], ss = Math.min(w, h) || 1, qx = w ? ss / w : 1, qy = h ? ss / h : 1;
  const one = (p: Pen, o: Partial<Face> = {}): Face => ({ d: p.d, ...o }), wire = (p: Pen): Face => ({ d: p.d, fill: false });
  const star = (n: number, r: number) => { const v: number[] = []; for (let i = 0; i < n * 2; i++) { const t = i * Math.PI / n - Math.PI / 2, k = i & 1 ? r : H; v.push(H + k * Math.cos(t), H + k * Math.sin(t)); } return P(...v); };
  const round = (r: number, x0 = 0, y0 = 0, x1 = S, y1 = S) => { const u = r * qx, v = r * qy; return pen().A(x0 + u, y0 + v, u, v, 180, 90, 'M').A(x1 - u, y0 + v, u, v, 270, 90).A(x1 - u, y1 - v, u, v, 0, 90).A(x0 + u, y1 - v, u, v, 90, 90).Z(); };
  // Arrows are drawn once, pointing right, then turned.
  const turned = (q: number, v: number[]) => { const o: number[] = []; for (let i = 0; i < v.length; i += 2) { const [x, y] = [v[i], v[i + 1]]; o.push(...(q === 1 ? [S - x, y] : q === 2 ? [y, S - x] : q === 3 ? [y, x] : [x, y])); } return P(...o); };
  const callout = (n: number, d: number[], accent: boolean, border: boolean): Face[] => { const v = d.map((k, i) => a(i, k)), o: Face[] = [{ d: pen().P(0, 0, S, 0, S, S, 0, S).d, line: border ? undefined : false }], p = pen().M(v[0], v[1]); for (let i = 2; i + 1 < n * 2 + 2; i += 2) p.L(v[i], v[i + 1]); if (accent) p.M(v[n * 2], 0).L(v[n * 2], S); o.push(wire(p)); return o; };
  const wavy = (y: number, dx: number, waves: number) => { const p = pen(), top = y, bot = S - y, l = Math.max(0, -dx * 2), r = Math.max(0, dx * 2), W = S - l - r, step = W / waves, k = y * 10 / 3; p.M(l, top); for (let i = 0; i < waves; i++) { const x = l + i * step; p.C(x + step / 3, top - k, x + step * 2 / 3, top + k, x + step, top); } const off = r - l; p.L(l + W + off, bot); for (let i = waves; i > 0; i--) { const x = l + off + i * step; p.C(x - step / 3, bot + k, x - step * 2 / 3, bot - k, x - step, bot); } return [one(p.Z())]; };
  switch (type) {
    case 0: case 1: case 75: case 109: case 189: case 201: case 202: case 24: case 25: case 26: case 27: case 28: case 29: case 30: case 31: return P(0, 0, S, 0, S, S, 0, S);
    case 2: case 176: return [one(round(clamp(a(0, type === 2 ? 3600 : 2700), 0, H)))];
    case 116: return [one(pen().A(3475, H, 3475, H, 90, 180, 'M').A(S - 3475, H, 3475, H, 270, 180).Z())];
    case 3: case 120: return [one(pen().O())];
    case 4: case 110: return P(H, 0, S, H, H, S, 0, H);
    case 5: { const t = a(0, H); return P(t, 0, S, S, 0, S); } case 6: return P(0, 0, S, S, 0, S); case 127: return P(H, 0, S, S, 0, S); case 128: return P(0, 0, S, 0, H, S);
    case 7: { const t = a(0, 5400); return P(t, 0, S, 0, S - t, S, 0, S); } case 111: return P(4321, 0, S, 0, 17204, S, 0, S);
    case 8: { const t = a(0, 5400); return P(0, 0, S, 0, S - t, S, t, S); } case 119: return P(0, 0, S, 0, 17240, S, 4321, S);
    case 9: { const t = a(0, 5400); return P(t, 0, S - t, 0, S, H, S - t, S, t, S, 0, H); } case 117: return P(4353, 0, 17214, 0, S, H, 17214, S, 4353, S, 0, H);
    case 10: { const t = a(0, 6326), x = t * qx, y = t * qy; return P(x, 0, S - x, 0, S, y, S, S - y, S - x, S, x, S, 0, S - y, 0, y); }
    case 11: { const t = a(0, 5400), x = t * qx, y = t * qy; return P(x, 0, S - x, 0, S - x, y, S, y, S, S - y, S - x, S - y, S - x, S, x, S, x, S - y, 0, S - y, 0, y, x, y); }
    case 12: return P(H, 0, 8280, 8259, 0, 8259, 6720, 13405, 4200, S, H, 16580, 17400, S, 14880, 13405, S, 8259, 13320, 8259); case 56: return P(H, 0, S, 8259, 17400, S, 4200, S, 0, 8259);
    case 13: case 14: case 66: case 67: case 68: { const back = type === 66 || type === 68, x = back ? S - a(0, 5400) : a(0, 16200), y = a(1, 5400), v = [x, 0, S, H, x, S, x, S - y, 0, S - y, 0, y, x, y]; return turned(type === 66 ? 1 : type === 67 ? 3 : type === 68 ? 2 : 0, v); }
    case 69: case 70: { const down = type === 70, x = a(down ? 1 : 0, 4320), y = a(down ? 0 : 1, 5400), v = [0, H, x, 0, x, y, S - x, y, S - x, 0, S, H, S - x, S, S - x, S - y, x, S - y, x, S]; return turned(down ? 3 : 0, v); }
    case 93: { const x = a(0, 16200), y = a(1, 5400); return [{ d: pen().P(x, 0, S, H, x, S, x, S - y, 3375, S - y, 3375, y, x, y).P(1350, y, 2700, y, 2700, S - y, 1350, S - y).P(0, y, 675, y, 675, S - y, 0, S - y).d }]; }
    case 94: { const x = a(0, 16200), y = a(1, 5400), n = (H - y) * (S - x) / H; return P(x, 0, S, H, x, S, x, S - y, 0, S - y, n, H, 0, y, x, y); }
    case 15: { const x = a(0, 16200); return P(0, 0, x, 0, S, H, x, S, 0, S); } case 55: { const x = a(0, 16200); return P(0, 0, x, 0, S, H, x, S, 0, S, S - x, H); }
    case 16: { const t = a(0, 5400), x = t * qx, y = t * qy; return [{ d: pen().P(0, y, S - x, y, S - x, S, 0, S).d }, { d: pen().P(0, y, x, 0, S, 0, S - x, y).d, shade: .3 }, { d: pen().P(S - x, y, S, 0, S, S - y, S - x, S).d, shade: -.25 }]; }
    case 22: { const y = Math.min(a(0, 5400), H) / 2; return [one(pen().A(H, y, H, y, 180, -180, 'M').A(H, S - y, H, y, 0, 180).Z()), { d: pen().O(H, y, H, y).d, shade: .3 }]; }
    case 132: return [one(pen().A(H, 3400, H, 3400, 180, -180, 'M').A(H, S - 3400, H, 3400, 0, 180).Z()), one(pen().O(H, 3400, H, 3400))]; case 133: return [one(pen().A(3400, H, 3400, H, 90, 180, 'M').A(S - 3400, H, 3400, H, 270, 180).Z()), wire(pen().A(S - 3400, H, 3400, H, 90, 180, 'M'))];
    case 19: return [];
    case 20: case 32: return [wire(pen().M(0, 0).L(S, S))]; case 33: return [wire(pen().M(0, 0).L(S, 0, S, S))]; case 34: { const x = a(0, H); return [wire(pen().M(0, 0).L(x, 0, x, S, S, S))]; } case 35: { const x = a(0, H), y = a(1, H); return [wire(pen().M(0, 0).L(x, 0, x, y, S, y, S, S))]; } case 36: { const x = a(0, H), y = a(1, H), z = a(2, H); return [wire(pen().M(0, 0).L(x, 0, x, y, z, y, z, S, S, S))]; }
    case 37: return [wire(pen().M(0, 0).C(H, 0, S, H, S, S))]; case 38: { const x = a(0, H); return [wire(pen().M(0, 0).C(x / 2, 0, x, 5400, x, H, x, 16200, (x + S) / 2, S, S, S))]; } case 39: { const x = a(0, H), y = a(1, H); return [wire(pen().M(0, 0).C(x / 2, 0, x, y / 4, x, y / 2, x, y, x + (S - x) / 3, y, (x + S) / 2, y, S - (S - x) / 6, y, S, y + (S - y) / 3, S, S))]; } case 40: { const x = a(0, H), y = a(1, H), z = a(2, H), m = (x + z) / 2; return [wire(pen().M(0, 0).C(x / 2, 0, x, y / 4, x, y / 2, x, y * .8, x + (m - x) / 2, y, m, y, z - (z - m) / 2, y, z, y + (S - y) * .2, z, (S + y) / 2, z, S - (S - y) / 4, (z + S) / 2, S, S, S))]; }
    case 21: { const r = clamp(a(0, 3600), 0, H), x = r * qx, y = r * qy; return [one(pen().A(0, 0, x, y, 90, -90, 'M').A(S, 0, x, y, 180, -90).A(S, S, x, y, 270, -90).A(0, S, x, y, 0, -90).Z())]; }
    case 23: { const t = clamp(a(0, 5400), 0, H); return [one(new Donut(w, h).ring(t * qx, t * qy))]; }
    case 57: { const t = clamp(a(0, 2700), 0, 7200), r = H - t, n = Math.asin(clamp(t / 2 / r, -1, 1)) / R; return [{ d: pen().O().A(H, H, r, r, 45 + n, 180 - 2 * n, 'M').Z().A(H, H, r, r, 225 + n, 180 - 2 * n, 'M').Z().d }]; }
    case 187: return star(4, H - a(0, 8100)); case 58: return star(8, H - a(0, 2538)); case 18: case 59: return star(16, H - a(0, 2538)); case 92: return star(24, H - a(0, 2700)); case 60: return star(32, H - a(0, 2700));
    case 71: return P(...BURST1); case 72: return P(...BURST2); case 73: return P(8472, 0, 12860, 6080, 11050, 6797, 16577, 12007, 14767, 12877, S, S, 10012, 14915, 12222, 13897, 5022, 9705, 7602, 8382, 0, 3890);
    case 74: return [one(pen().M(H, S).C(5000, 15500, 0, 11500, 0, 6100, 0, 2600, 2500, 0, 5600, 0, 8000, 0, 9900, 1300, H, 3400, 11700, 1300, 13600, 0, 16000, 0, 19100, 0, S, 2600, S, 6100, S, 11500, 16600, 15500, H, S).Z())];
    case 41: return callout(1, [-8280, 24300, -1800, 4050], false, false); case 44: return callout(1, [-8280, 24300, -1800, 4050], true, false); case 47: return callout(1, [-8280, 24300, -1800, 4050], false, true); case 50: return callout(1, [-8280, 24300, -1800, 4050], true, true);
    case 178: return callout(1, [-1800, 24300, -1800, 4050], false, false); case 179: return callout(1, [-1800, 24300, -1800, 4050], true, false); case 180: return callout(1, [-1800, 24300, -1800, 4050], false, true); case 181: return callout(1, [-1800, 24300, -1800, 4050], true, true);
    case 42: case 45: case 48: case 51: return callout(2, [-10080, 24300, -3600, 4050, -1800, 4050], type === 45 || type === 51, type > 46); case 43: case 46: case 49: case 52: return callout(3, [23400, 24400, 25200, S, 25200, 4050, 23400, 4050], type === 46 || type === 52, type > 46);
    case 17: case 61: case 62: {
      const x = a(0, 1350), y = a(1, 25920), soft = type !== 61, r = soft ? 3600 : 0, u = r * qx, v = r * qy, dx = x - H, dy = y - H, side = Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 1 : 3 : dy > 0 ? 2 : 0, k = (t: number): Pt => t < H ? [3600, 9000] : [12600, 18000], p = pen(), out = x < 0 || y < 0 || x > S || y > S;
      soft ? p.A(u, v, u, v, 180, 90, 'M') : p.M(0, 0); if (side === 0 && out) { const [s, e] = k(x); p.L(s, 0, x, y, e, 0); } soft ? p.A(S - u, v, u, v, 270, 90) : p.L(S, 0); if (side === 1 && out) { const [s, e] = k(y); p.L(S, s, x, y, S, e); } soft ? p.A(S - u, S - v, u, v, 0, 90) : p.L(S, S); if (side === 2 && out) { const [s, e] = k(x); p.L(e, S, x, y, s, S); } soft ? p.A(u, S - v, u, v, 90, 90) : p.L(0, S); if (side === 3 && out) { const [s, e] = k(y); p.L(0, e, x, y, 0, s); } return [one(p.Z())];
    }
    case 63: { const x = a(0, 1350), y = a(1, 25920), dx = x - H, dy = y - H; if (dx * dx + dy * dy < H * H) return [one(pen().O())]; const t = Math.atan2(dy, dx) / R; return [one(pen().A(H, H, H, H, t + 11, 338, 'M').L(x, y).Z())]; }
    case 106: {
      const p = pen(), k = .5; let x = 3900, y = 14370; p.M(x * k, y * k); for (let i = 0; i < CLOUD.length; i += 4) { const rx = CLOUD[i], ry = CLOUD[i + 1], s = CLOUD[i + 2] / 6e4, z = CLOUD[i + 3] / 6e4, cx = x - rx * Math.cos(s * R), cy = y - ry * Math.sin(s * R); p.A(cx * k, cy * k, rx * k, ry * k, s, z, ''); x = cx + rx * Math.cos((s + z) * R); y = cy + ry * Math.sin((s + z) * R); } p.Z();
      const tx = a(0, 1350), ty = a(1, 25920), dx = tx - H, dy = ty - H, l = Math.hypot(dx, dy) || 1, ex = H + dx / l * 9800, ey = H + dy / l * 9800, o: Face[] = [one(p)]; if (l > H) [[.25, 1500], [.6, 1050], [1, 620]].forEach(([f, r]) => o.push(one(pen().O(ex + (tx - ex) * f, ey + (ty - ey) * f, r * Math.min(1.6, qx * 1.2), r * Math.min(1.6, qy * 1.2))))); return o;
    }
    case 53: case 54: {   // ribbons
      const f = type === 54, x = a(0, 5400), y = a(1, f ? 18900 : 2700), t = f ? S - y : y, e = 2700, z = t / 4, Y = (v: number) => f ? S - v : v, q = (S - t) / 2;
      return [one(pen().P(0, Y(0), x + e, Y(0), x + e, Y(S - t), 0, Y(S - t), e, Y(q))), one(pen().P(S, Y(0), S - x - e, Y(0), S - x - e, Y(S - t), S, Y(S - t), S - e, Y(q))), one(pen().P(x, Y(t), S - x, Y(t), S - x, Y(S), x, Y(S))), { d: pen().P(x, Y(t), x + e, Y(z * 2), x + e, Y(t)).d, shade: -.25 }, { d: pen().P(S - x, Y(t), S - x - e, Y(z * 2), S - x - e, Y(t)).d, shade: -.25 }];
    }
    case 107: case 108: {
      const f = type === 108, x = a(0, 5400), y = a(1, f ? 16200 : 5400), t = f ? S - y : y, c = f ? a(2, 2700) : S - a(2, 18900), e = 2700, Y = (v: number) => f ? S - v : v, bow = (X: number) => c * 2 * (1 - ((X - H) / H) ** 2), B = S - t;
      const strip = (x0: number, x1: number, top: number, bot: number, notch = 0) => { const p = pen(), n = 12; for (let i = 0; i <= n; i++) { const X = x0 + (x1 - x0) * i / n, v = Y(top + bow(X)); i ? p.L(X, v) : p.M(X, v); } if (notch > 0) p.L(x1 - notch, Y((top + bot) / 2 + bow(x1 - notch))); for (let i = n; i >= 0; i--) { const X = x0 + (x1 - x0) * i / n; p.L(X, Y(bot + bow(X))); } if (notch < 0) p.L(x0 - notch, Y((top + bot) / 2 + bow(x0 - notch))); return one(p.Z()); };
      const d = t - c > 0 ? t - c : t / 2; return [strip(0, x + e, 0, B - c, -e), strip(S - x - e, S, 0, B - c, e), strip(x, S - x, d, S - c)];
    }
    case 64: return wavy(a(0, 2809), a(1, H) - H, 1); case 188: return wavy(a(0, 1404), a(1, H) - H, 2);
    case 65: { const t = S - a(0, 18900), x = t * qx, y = t * qy; return [one(pen().P(0, 0, S, 0, S, S - y, S - x, S, 0, S)), { d: pen().P(S - x, S, S - x * .8, S - y * .8, S, S - y).d, shade: -.25 }]; }
    case 76: { const x = a(0, 6480), y = a(1, 8640), z = a(2, 4320), X = S - x, Y = S - y; return P(H, 0, X, z, Y, z, Y, y, S - z, y, S - z, x, S, H, S - z, X, S - z, Y, Y, Y, Y, S - z, X, S - z, H, S, x, S - z, y, S - z, y, Y, z, Y, z, X, 0, H, z, x, z, y, y, y, y, z, x, z); }
    case 77: case 78: case 79: case 80: { const back = type === 77 || type === 79, b = back ? S - a(0, 7200) : a(0, 14400), y = a(1, 5400), x = back ? S - a(2, 3600) : a(2, 18000), z = a(3, 8100), v = [0, 0, b, 0, b, z, x, z, x, y, S, H, x, S - y, x, S - z, b, S - z, b, S, 0, S]; return turned(type === 77 ? 1 : type === 80 ? 3 : type === 79 ? 2 : 0, v); }
    case 81: case 82: { const b = a(0, 5400), y = a(1, 5400), x = a(2, 2700), z = a(3, 8100), v = [b, 0, S - b, 0, S - b, z, S - x, z, S - x, y, S, H, S - x, S - y, S - x, S - z, S - b, S - z, S - b, S, b, S, b, S - z, x, S - z, x, S - y, 0, H, x, y, x, z, b, z]; return turned(type === 82 ? 3 : 0, v); }
    case 83: { const b = a(0, 5400), y = a(1, 8100), x = a(2, 2700), z = a(3, 9450), B = S - b, Y = S - y, X = S - x, Z = S - z; return P(b, b, z, b, z, x, y, x, H, 0, Y, x, Z, x, Z, b, B, b, B, z, X, z, X, y, S, H, X, Y, X, Z, B, Z, B, B, Z, B, Z, X, Y, X, H, S, y, X, z, X, z, B, b, B, b, Z, x, Z, x, Y, 0, H, x, y, x, z, b, z); }
    case 84: { const t = a(0, 2700), x = t * qx, y = t * qy, X = S - x, Y = S - y; return [{ d: pen().P(x, y, X, y, X, Y, x, Y).d }, { d: pen().P(0, 0, S, 0, X, y, x, y).d, shade: .3 }, { d: pen().P(S, 0, S, S, X, Y, X, y).d, shade: -.4 }, { d: pen().P(S, S, 0, S, x, Y, X, Y).d, shade: -.25 }, { d: pen().P(0, S, 0, 0, x, y, x, Y).d, shade: .15 }]; }
    case 85: { const y = Math.min(a(0, 1800), H); return [one(pen().M(S, 0).A(S, y, S, y, 270, -90).A(S, S - y, S, y, 180, -90))]; } case 86: { const y = Math.min(a(0, 1800), H); return [one(pen().M(0, 0).A(0, y, S, y, 270, 90).A(0, S - y, S, y, 0, 90))]; }
    case 87: case 88: { const y = Math.min(a(0, 1800), 5400), m = a(1, H), f = type === 88, X = (v: number) => f ? S - v : v, c = (p: Pen, ...v: number[]) => p.C(...v.map((q, i) => i & 1 ? q : X(q))); const p = pen().M(X(S), 0); c(p, 15500, 0, H, y * .45, H, y); p.L(X(H), m - y); c(p, H, m - y * .45, 6100, m, 0, m, 6100, m, H, m + y * .45, H, m + y); p.L(X(H), S - y); c(p, H, S - y * .45, 15500, S, S, S); return [one(p)]; }
    case 185: { const r = a(0, 3600), u = r * qx, v = r * qy; return [{ d: round(r).d, line: false }, wire(pen().A(u, S - v, u, v, 90, 90, 'M').A(u, v, u, v, 180, 90).A(S - u, v, u, v, 270, 90, 'M').A(S - u, S - v, u, v, 0, 90))]; }
    case 186: { const r = a(0, 1800), u = r * qx, v = r * qy, side = (f: boolean) => { const X = (x: number) => f ? S - x : x, p = pen().M(X(u * 2), 0); p.C(X(u * 1.45), 0, X(u), v * .45, X(u), v).L(X(u), H - v).C(X(u), H - v * .45, X(u * .55), H, X(0), H, X(u * .55), H, X(u), H + v * .45, X(u), H + v).L(X(u), S - v).C(X(u), S - v * .45, X(u * 1.45), S, X(u * 2), S); return p; }; return [wire(side(false)), wire(side(true))]; }
    case 89: { const x = a(0, 9257), y = a(1, 18514), z = a(2, 7200), m = (x + S) / 2, b = m; return P(m, 0, S, z, y, z, y, y, z, y, z, S, 0, m, z, x, z, b - (y - b), b - (y - b), b - (y - b), b - (y - b), z, x, z); }
    case 90: { const x = a(0, 9257), y = a(1, 18514), z = a(2, 7200), m = (x + S) / 2, b = 2 * m - y; return P(m, 0, S, z, y, z, y, S, 0, S, 0, S - (y - b), b, S - (y - b), b, z, x, z); }
    case 91: { const x = a(0, 15126), y = a(1, 2912); return [one(pen().M(S, 6079).L(x, 0, x, y, 12427, y).C(5564, y, 0, 7052, 0, 12158).L(0, S, 12158 - y * 2, S, 12158 - y * 2, 12158).C(12158 - y * 2, 10600, 8900, 12158 - y, 12427, 12158 - y).L(x, 12158 - y, x, 12158).Z())]; }
    case 95: { const t = a(0, 180), r = clamp(a(1, 5400), 0, H), st = Math.abs(Math.abs(t) > 32768 ? t / 65536 : t), sw = 180 + 2 * (180 - st); return [one(pen().A(H, H, H, H, st, sw > 360 ? 360 : sw, 'M').A(H, H, r, r, st + sw, -sw).Z())]; }
    case 96: { const m = a(0, 17520) - 16515; return [one(pen().O()), { d: pen().O(7340, 7545, 1120, 1120).O(14260, 7545, 1120, 1120).d, shade: -.25 }, wire(pen().M(4870, 15800 + 715 - m).C(8000, 15800 + 715 + m * 1.7, 13600, 15800 + 715 + m * 1.7, 16730, 15800 + 715 - m))]; }
    case 97: case 98: {
      const f = type === 98, t = a(0, 2700), x = t * qx, y = t * qy, q = (...v: number[]) => { const o: number[] = []; for (let i = 0; i < v.length; i += 2) o.push(...(f ? [v[i + 1], v[i]] : [v[i], v[i + 1]])); return o; }, u = f ? y : x, v = f ? x : y, line = (...p: number[]) => pen().P(...q(...p));
      return [one(line(u, v / 2, u * 1.5, 0, S - u / 2, 0, S, v / 2, S - u / 2, v, S - u, v, S - u, S - v / 2, S - u * 1.5, S, u / 2, S, 0, S - v / 2, u / 2, S - v, u, S - v)), { d: line(u, v / 2, u * 1.5, 0, u * 2, v / 2, u * 1.75, v, u * 1.5, v, u * 1.5, v * .5, u * 1.25, v * .75).d, shade: -.25 }, { d: line(u / 2, S - v, u, S - v, u, S - v / 2, u / 2, S, u / 2, S - v / 2, u * .75, S - v * .75).d, shade: -.25 }, wire(pen().M(...q(u * 1.5, v) as Pt).L(...q(S - u, v)))];
    }
    case 99: case 100: { const s = a(0, 180 * 65536) / 65536, e = a(1, 0) / 65536, r = clamp(a(2, 5400), 0, H), m = (r + H) / 2, sw = ((e - s) % 360 + 360) % 360 || 180, t = 26 * R, end = (s + sw) * R, tip = end + t, p = pen().A(H, H, H, H, s, sw, 'M'); p.L(H + (H + 2700) * Math.cos(end), H + (H + 2700) * Math.sin(end), H + m * Math.cos(tip), H + m * Math.sin(tip), H + (r - 2700) * Math.cos(end), H + (r - 2700) * Math.sin(end)); p.A(H, H, r, r, s + sw, -sw); return [one(p.Z())]; }
    case 101: return [one(pen().M(15662, 14285).L(S, 8310, 18630, 8310).C(18630, 3721, 14430, 0, 9250, 0, 4141, 0, 0, 3799, 0, 8485).L(0, S, 6110, S, 6110, 8310).C(6110, 6947, 7362, 5842, 8907, 5842).L(9725, 5842).C(11269, 5842, 12520, 6947, 12520, 8310).L(9725, 8310).Z())];
    case 102: case 103: case 104: case 105: {   // curved arrows: a ring seen from the side
      const back = type === 103 || type === 104 ? 1 : 0, tall = type < 104, x = a(0, back ? 7200 : 12960), y = a(1, 19440), z = a(2, back ? 7200 : 14400) , q = (...v: number[]) => { const o: number[] = []; for (let i = 0; i < v.length; i += 2) { const u = back ? S - v[i] : v[i]; o.push(...(tall ? [u, v[i + 1]] : [v[i + 1], u])); } return o; }, X = back ? S - z : z, t0 = Math.max(1200, 2 * y - S - x > 0 ? (y - x) * .55 : 3600);
      const top = (y + (back ? S - x : x)) / 2, half = Math.min(t0, 4200) / 2, c1 = (top - half) / 2, p = pen(), mv = (...v: number[]) => { const k = q(...v); p.M(k[0], k[1]); return p; }; mv(S, 0); p.C(...q(9000, 0, 0, c1 * .5, 0, c1 + half)).C(...q(0, top - 600, 6000, top - half + 300, X, top - half)).L(...q(X, back ? S - x : x, S, top, X, y, X, top + half)).C(...q(6000, top + half, 0, c1 + half * 3 + 2200, 0, c1 + half * 2)).L(...q(0, c1 + half)); const s = pen(); const k = q(S, 0); s.M(k[0], k[1]).C(...q(9000, 0, 0, c1 * .5, 0, c1 + half)).L(...q(0, c1 + half * 2 + 600)).C(...q(1500, c1 + half, 9000, half * 2, S, half * 2)).Z();
      return [one(p.Z()), { d: s.d, shade: -.25 }];
    }
    case 112: return [{ d: pen().P(0, 0, S, 0, S, S, 0, S).d }, wire(pen().M(2610, 0).L(2610, S).M(18990, 0).L(18990, S))]; case 113: return [{ d: pen().P(0, 0, S, 0, S, S, 0, S).d }, wire(pen().M(4230, 0).L(4230, S).M(0, 4230).L(S, 4230))];
    case 114: return [one(pen().M(0, 0).L(S, 0, S, 17360).C(13050, 17220, 13340, 20770, 5620, S, 2860, 21100, 1850, 20700, 0, 20120).Z())];
    case 115: { const doc = (x: number, y: number) => { const X = (v: number) => x + v * .861, Y = (v: number) => y + v * .83; return one(pen().M(X(0), Y(0)).L(X(S), Y(0), X(S), Y(17360)).C(X(13050), Y(17220), X(13340), Y(20770), X(5620), Y(S), X(2860), Y(21100), X(1850), Y(20700), X(0), Y(20120)).Z()); }; return [doc(3000, 0), doc(1500, 1835), doc(0, 3670)]; }
    case 118: return P(0, 4300, S, 0, S, S, 0, S); case 121: return P(4300, 0, S, 0, S, S, 0, S, 0, 4300); case 177: return P(0, 0, S, 0, S, 17150, H, S, 0, 17150); case 125: return P(0, 0, S, 0, 0, S, S, S);
    case 122: return [one(pen().M(0, 2160).C(0, 3400, 2300, 4320, 5400, 4320, 8500, 4320, H, 3400, H, 2160, H, 900, 13100, 0, 16200, 0, 19300, 0, S, 900, S, 2160).L(S, 19440).C(S, 18200, 19300, 17280, 16200, 17280, 13100, 17280, H, 18200, H, 19440, H, 20700, 8500, S, 5400, S, 2300, S, 0, 20700, 0, 19440).Z())];
    case 123: return [one(pen().O()), wire(pen().M(3163, 3163).L(18437, 18437).M(3163, 18437).L(18437, 3163))]; case 124: return [one(pen().O()), wire(pen().M(0, H).L(S, H).M(H, 0).L(H, S))]; case 126: return [one(pen().P(H, 0, S, H, H, S, 0, H)), wire(pen().M(0, H).L(S, H))];
    case 129: return [one(pen().P(0, 0, S, 0, H, S)), wire(pen().M(8640, 17280).L(12960, 17280))]; case 130: return [one(pen().M(3600, 0).L(S, 0).A(S, H, 3600, H, 270, -180).L(3600, S).A(3600, H, 3600, H, 90, 180).Z())];
    case 131: return [one(pen().M(H, S).A(H, H, H, H, 90, 316, '').L(S, 18450, S, S).Z())]; case 134: return [one(pen().M(3600, 0).L(17910, 0).A(17910, H, 3690, H, 270, 180).L(3600, S, 0, H).Z())]; case 135: return [one(pen().M(0, 0).L(H, 0).A(H, H, H, H, 270, 180).L(0, S).Z())];
    case 182: { const x = a(0, 6480), y = a(1, 8640), z = a(2, 6171), b = 15429, X = S - x, Y = S - y; return P(H, 0, X, z, Y, z, Y, b - (H - y), S - z * .7, b - (H - y), S - z * .7, z + 3000, S, b, S - z * .7, S, S - z * .7, b + (H - y), z * .7, b + (H - y), z * .7, S, 0, b, z * .7, z + 3000, z * .7, b - (H - y), y, b - (H - y), y, z, x, z); }
    case 183: { const r = H - a(0, 5400), o: Face[] = [one(pen().O(H, H, r))]; const p = pen(); for (let i = 0; i < 8; i++) { const t = i * 45 * R, i0 = r + (H - r) * .24, w0 = r * .34, c = Math.cos(t), s = Math.sin(t); p.P(H + H * c, H + H * s, H + i0 * c - w0 * s, H + i0 * s + w0 * c, H + i0 * c + w0 * s, H + i0 * s - w0 * c); } o.push(one(p)); return o; }
    case 184: { const x = a(0, H); return [one(pen().M(S, 0).C(9700, 0, 0, 4840, 0, H, 0, 16760, 9700, S, S, S).C(x + (S - x) * .35, 18500, x, 14800, x, H, x, 6800, x + (S - x) * .35, 3100, S, 0).Z())]; }
  }
  if (type >= 190 && type <= 200) {   // action buttons
    const t = 1350, x = t * qx, y = t * qy, u = 5600 * qx, v = 5600 * qy, at = (...p: number[]) => p.map((k, i) => i & 1 ? H + k * v : H + k * u), o = form(84, w, h, [t])!, g = pen();
    if (type === 193) g.P(...at(-1, -1, 1, 0, -1, 1) as [number, number]); else if (type === 194) g.P(...at(1, -1, -1, 0, 1, 1)); else if (type === 195) g.P(...at(1, -1, -.3, 0, 1, 1)).P(...at(-1, -1, -.6, -1, -.6, 1, -1, 1)); else if (type === 196) g.P(...at(-1, -1, .3, 0, -1, 1)).P(...at(1, -1, .6, -1, .6, 1, 1, 1)); else if (type === 190) g.P(...at(0, -1, 1, 0, .75, 0, .75, 1, -.75, 1, -.75, 0, -1, 0)); else if (type === 198) g.P(...at(-.75, -1, .4, -1, .75, -.65, .75, 1, -.75, 1)); else if (type === 199) g.P(...at(-1, -.4, -.4, -.4, .2, -1, .2, 1, -.4, .4, -1, .4)); else if (type === 197) g.P(...at(.4, -1, 1, -.4, .75, -.4, .75, .6, .35, 1, -.6, 1, -1, .6, -1, -.4, -.5, -.4, -.5, .45, .25, .45, .25, -.4, -.2, -.4)); else if (type === 200) g.P(...at(-1, -.5, .5, -.5, .5, -.15, 1, -.4, 1, .4, .5, .15, .5, .5, -1, .5)); else g.O(H, H, u, v);
    if (type === 191 || type === 192) { const q = pen().O(H, H, u, v); return [...o, { d: q.d, shade: -.25 }]; } return [...o, { d: g.d, shade: -.4 }];
  }
  return null;
}
class Donut extends Pen { ring(x: number, y: number) { this.O(); this.A(H, H, H - x, H - y, 180, -360, 'M').Z(); return this; } }

/** Where the words of a shape go, as parts of its box: left, top, right, bottom. */
export function room(type: number, w: number, h: number, adj: (number | undefined)[]): [number, number, number, number] {
  const c = .1464, a = (i: number, d: number) => (adj[i] ?? d) / S, ss = Math.min(w, h) || 1, qx = w ? ss / w : 1, qy = h ? ss / h : 1;
  switch (type) {
    case 2: case 176: case 62: { const r = (type === 62 ? 3600 / S : a(0, 3600)) * .293; return [r * qx, r * qy, 1 - r * qx, 1 - r * qy]; } case 21: { const r = a(0, 3600) * .707; return [r * qx, r * qy, 1 - r * qx, 1 - r * qy]; }
    case 3: case 23: case 57: case 63: case 120: case 123: case 124: case 96: case 131: return [c, c, 1 - c, 1 - c]; case 4: case 110: return [.25, .25, .75, .75];
    case 5: { const t = a(0, H); return [t / 2, .5, t / 2 + .5, 1]; } case 127: return [.25, .5, .75, 1]; case 128: return [.25, 0, .75, .5]; case 6: return [.088, .583, .583, .917]; case 7: case 111: return [.2, .11, .8, .89]; case 8: case 119: return [.2, .11, .8, .89]; case 9: case 117: return [.17, .17, .83, .83]; case 10: { const t = a(0, 6326) / 2; return [t * qx, t * qy, 1 - t * qx, 1 - t * qy]; }
    case 11: { const t = a(0, 5400); return w > h ? [0, t * qy, 1, 1 - t * qy] : [t * qx, 0, 1 - t * qx, 1]; } case 12: return [.31, .38, .69, .78]; case 56: return [.19, .22, .81, 1];
    case 13: { const x = a(0, 16200), y = a(1, 5400); return [0, y, x + (1 - x) * y * 2, 1 - y]; } case 66: { const x = a(0, 5400), y = a(1, 5400); return [x - x * y * 2, y, 1, 1 - y]; } case 67: { const x = a(0, 16200), y = a(1, 5400); return [y, 0, 1 - y, x + (1 - x) * y * 2]; } case 68: { const x = a(0, 5400), y = a(1, 5400); return [y, x - x * y * 2, 1 - y, 1]; }
    case 69: { const y = a(1, 5400); return [a(0, 4320) * (1 - y * 2), y, 1 - a(0, 4320) * (1 - y * 2), 1 - y]; } case 70: { const y = a(0, 5400); return [y, a(1, 4320) * (1 - y * 2), 1 - y, 1 - a(1, 4320) * (1 - y * 2)]; }
    case 93: case 94: return [.15, a(1, 5400), .9, 1 - a(1, 5400)]; case 15: return [0, 0, (a(0, 16200) + 1) / 2, 1]; case 55: return [1 - a(0, 16200), 0, a(0, 16200), 1]; case 16: { const t = a(0, 5400); return [0, t * qy, 1 - t * qx, 1]; } case 22: return [0, Math.min(.5, a(0, 5400)), 1, 1 - a(0, 5400) / 2]; case 132: return [0, .315, 1, .84];
    case 74: return [.23, .12, .77, .63]; case 71: case 72: return [.22, .3, .77, .67]; case 58: case 59: case 18: case 92: case 60: case 187: { const r = (H / S - a(0, type === 187 ? 8100 : 2600)) * .707; return [.5 - r, .5 - r, .5 + r, .5 + r]; } case 106: return [.14, .15, .79, .81]; case 53: return [a(0, 5400), a(1, 2700), 1 - a(0, 5400), 1]; case 54: return [a(0, 5400), 0, 1 - a(0, 5400), a(1, 18900)]; case 107: return [a(0, 5400), a(1, 5400), 1 - a(0, 5400), 1 - .1]; case 108: return [a(0, 5400), .1, 1 - a(0, 5400), a(1, 16200)];
    case 64: case 188: return [.05, .2, .95, .8]; case 65: return [0, 0, 1, a(0, 18900)]; case 114: return [0, 0, 1, .8]; case 115: return [0, .17, .86, .82]; case 77: return [a(0, 7200), 0, 1, 1]; case 78: return [0, 0, a(0, 14400), 1]; case 79: return [0, a(0, 7200), 1, 1]; case 80: return [0, 0, 1, a(0, 14400)]; case 81: return [a(0, 5400), 0, 1 - a(0, 5400), 1]; case 82: return [0, a(0, 5400), 1, 1 - a(0, 5400)]; case 83: return [a(0, 5400), a(0, 5400), 1 - a(0, 5400), 1 - a(0, 5400)];
    case 84: { const t = a(0, 2700); return [t * qx, t * qy, 1 - t * qx, 1 - t * qy]; } case 97: { const t = a(0, 2700); return [t * qx, t * qy, 1 - t * qx, 1 - t * qy]; } case 98: { const t = a(0, 2700); return [t * qx, t * qy, 1 - t * qx, 1 - t * qy]; } case 112: return [.12, 0, .88, 1]; case 113: return [.2, .2, 1, 1]; case 116: return [.05, .15, .95, .85]; case 118: return [0, .2, 1, 1]; case 121: return [0, .2, 1, 1]; case 122: return [0, .2, 1, .8]; case 130: return [.17, 0, .83, 1]; case 133: return [.17, 0, .68, 1]; case 134: return [.17, 0, .83, 1]; case 135: return [0, .15, .85, .85]; case 177: return [0, 0, 1, .8]; case 183: { const r = (H / S - a(0, 5400)) * .707; return [.5 - r, .5 - r, .5 + r, .5 + r]; } case 184: return [.1, .23, a(0, H), .77]; case 85: return [.29, 0, 1, 1]; case 86: return [0, 0, .71, 1]; case 87: return [.65, .02, 1, .98]; case 88: return [0, .02, .35, .98];
  } return [0, 0, 1, 1];
}
