// A look, shown as what it does: the same picture before and after. Colours travel as three numbers, 0 to 1.
import type { Opened, View } from '../../core/types.ts';
import { scene, toGamma } from './scene.ts';
import { base } from './draw.ts';

export type Px = Float64Array | number[];                                    // r, g, b; changed in place
export type Op = (p: Px) => void;
export interface Look { ops: Op[]; title?: string; grid?: number[]; about?: string; bytes?: (px: Uint8ClampedArray) => void }

export const curve = (t: ArrayLike<number>, lo = 0, hi = 1) => { const n = t.length - 1, k = n / (hi - lo || 1); return (v: number) => { v = (v - lo) * k; if (!(v > 0)) return t[0]; if (v >= n) return t[n]; const i = v | 0; return t[i] + (t[i + 1] - t[i]) * (v - i); }; };
/** Uneven steps: the value sits between two known inputs. */
export const uneven = (x: ArrayLike<number>, y: ArrayLike<number>) => (v: number) => { const n = x.length - 1; if (!(v > x[0])) return y[0]; if (v >= x[n]) return y[n]; let a = 0, b = n; while (b - a > 1) { const m = a + b >> 1; x[m] <= v ? a = m : b = m; } return y[a] + (y[b] - y[a]) * (v - x[a]) / (x[b] - x[a] || 1); };
export const each = (r: (v: number) => number, g = r, b = r): Op => p => { p[0] = r(p[0]); p[1] = g(p[1]); p[2] = b(p[2]); };
export const matrix = (m: number[], o = [0, 0, 0]): Op => p => { const [r, g, b] = p; p[0] = m[0] * r + m[1] * g + m[2] * b + o[0]; p[1] = m[3] * r + m[4] * g + m[5] * b + o[1]; p[2] = m[6] * r + m[7] * g + m[8] * b + o[2]; };
/** A cube of colours, red counting fastest, read by tetrahedra so that greys stay grey. */
export function cube(d: Float32Array, n: number[], lo = [0, 0, 0], hi = [1, 1, 1]): Op {
  const [N, M, K] = n; if (n.some(v => !(v >= 2 && v <= 256)) || d.length < N * M * K * 3) throw new Error('This look is cut short.'); const sx = 3, sy = N * 3, sz = N * M * 3, ks = n.map((v, i) => (v - 1) / (hi[i] - lo[i] || 1));
  return p => {
    let x = (p[0] - lo[0]) * ks[0], y = (p[1] - lo[1]) * ks[1], z = (p[2] - lo[2]) * ks[2]; x = x > 0 ? x < N - 1 ? x : N - 1 : 0; y = y > 0 ? y < M - 1 ? y : M - 1 : 0; z = z > 0 ? z < K - 1 ? z : K - 1 : 0; const i = Math.min(N - 2, x | 0), j = Math.min(M - 2, y | 0), k = Math.min(K - 2, z | 0), a = x - i, b = y - j, c = z - k, o = i * sx + j * sy + k * sz, e = o + sx + sy + sz;
    let u: number, v: number, w1: number, w2: number, w3: number; if (a >= b) { if (b >= c) { u = o + sx; v = u + sy; w1 = a; w2 = b; w3 = c; } else if (a >= c) { u = o + sx; v = u + sz; w1 = a; w2 = c; w3 = b; } else { u = o + sz; v = u + sx; w1 = c; w2 = a; w3 = b; } } else if (a >= c) { u = o + sy; v = u + sx; w1 = b; w2 = a; w3 = c; } else if (b >= c) { u = o + sy; v = u + sz; w1 = b; w2 = c; w3 = a; } else { u = o + sz; v = u + sy; w1 = c; w2 = b; w3 = a; }
    for (let q = 0; q < 3; q++) p[q] = d[o + q] * (1 - w1) + d[u + q] * (w1 - w2) + d[v + q] * (w2 - w3) + d[e + q] * w3;
  };
}
/** Many files count blue fastest; turn them round. */
export function flip(d: Float32Array, n: number[]): Float32Array { const [N, M, K] = n, o = new Float32Array(N * M * K * 3); let p = 0; for (let r = 0; r < N; r++) for (let g = 0; g < M; g++) for (let b = 0; b < K; b++) { const q = (r + g * N + b * N * M) * 3; o[q] = d[p++]; o[q + 1] = d[p++]; o[q + 2] = d[p++]; } return o; }
export function cdl(s: number[], o: number[], w: number[], sat: number, hold = true): Op { const f = (i: number) => (v: number) => { v = v * s[i] + o[i]; if (hold) v = v < 0 ? 0 : v > 1 ? 1 : v; return v > 0 ? v ** w[i] : v; }, op = each(f(0), f(1), f(2)); return p => { op(p); const l = 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]; for (let i = 0; i < 3; i++) p[i] = l + (p[i] - l) * sat; }; }

/* Film and video cameras write light in their own way. A look made for one of them is shown on the picture as that camera would have written it. */
const L10 = Math.log10, REC = [.64, .33, .3, .6, .15, .06], R2020 = [.708, .292, .17, .797, .131, .046];
interface Cam { is: RegExp; name: string; f: (x: number) => number; p: number[] }
const CAMS: Cam[] = [
  { is: /s-?log-?3/, name: 'Sony S-Log3', p: [.766, .275, .225, .8, .089, -.087], f: x => x >= 0.01125 ? (420 + L10((x + 0.01) / 0.19) * 261.5) / 1023 : (x * 76.2102946929 / 0.01125 + 95) / 1023 }, { is: /s-?log-?2/, name: 'Sony S-Log2', p: [.73, .28, .14, .855, .1, -.05], f: x => (64 + 876 * (0.432699 * L10(155 * Math.max(0, x / 0.9) / 219 + 0.037584) + 0.646596)) / 1023 },
  { is: /(arri|alexa)?-?log-?c(?![a-z])/, name: 'ARRI LogC', p: [.684, .313, .221, .848, .0861, -.102], f: x => x > 0.010591 ? 0.24719 * L10(5.555556 * x + 0.052272) + 0.385537 : 5.367655 * x + 0.092809 }, { is: /v-?log/, name: 'Panasonic V-Log', p: [.73, .28, .165, .84, .1, -.03], f: x => x < 0.01 ? 5.6 * x + 0.125 : 0.241514 * L10(x + 0.00873) + 0.598206 },
  { is: /c-?log-?3|canon-?log-?3/, name: 'Canon Log 3', p: [.74, .27, .17, 1.14, .08, -.1], f: x => (x /= 0.9) > 0.014 ? 0.36726845 * L10(x * 14.98325 + 1) + 0.12783901 : 1.9754798 * x + 0.12512219 }, { is: /c-?log-?2|canon-?log-?2/, name: 'Canon Log 2', p: [.74, .27, .17, 1.14, .08, -.1], f: x => 0.24136077 * L10(Math.max(0, x / 0.9) * 87.09937546 + 1) + 0.092864125 }, { is: /c-?log(?![a-z])|canon-?log/, name: 'Canon Log', p: REC, f: x => 0.45310179 * L10(10.1596 * Math.max(0, x / 0.9) + 1) + 0.12512248 },
  { is: /f-?log-?2/, name: 'Fujifilm F-Log2', p: R2020, f: x => x >= 0.000889 ? 0.245281 * L10(5.555556 * x + 0.064829) + 0.384316 : 8.799461 * x + 0.092864 }, { is: /f-?log/, name: 'Fujifilm F-Log', p: R2020, f: x => x >= 0.00089 ? 0.344676 * L10(0.555556 * x + 0.009468) + 0.790453 : 8.735631 * x + 0.092864 }, { is: /n-?log/, name: 'Nikon N-Log', p: R2020, f: x => x < 0.328 ? 650 * Math.cbrt(x + 0.0075) / 1023 : (150 * Math.log(x) + 619) / 1023 },
  { is: /d-?log(?!-?m)/, name: 'DJI D-Log', p: [.71, .31, .21, .88, .09, -.08], f: x => x <= 0.0078 ? 6.025 * x + 0.0929 : L10(x * 0.9892 + 0.0108) * 0.256663 + 0.584555 }, { is: /cineon|film-?log|log-?film/, name: 'scanned film', p: REC, f: x => (685 + 300 * L10(Math.max(0, x) * 0.9892 + 0.0108)) / 1023 },
];
const inv = (m: number[]) => { const [a, b, c, d, e, f, g, h, i] = m, D = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g); return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map(v => v / D); }, mul = (a: number[], b: number[]) => Array.from({ length: 9 }, (_, i) => { const r = i / 3 | 0, c = i % 3; return a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6]; });
const toXyz = (p: number[]) => { const m = [0, 1, 2].map(i => [p[i * 2] / p[i * 2 + 1], 1, (1 - p[i * 2] - p[i * 2 + 1]) / p[i * 2 + 1]]), k = [0, 1, 2].flatMap(r => m.map(c => c[r])), w = [0.95046, 1, 1.08906], q = inv(k), s = [0, 1, 2].map(r => q[r * 3] * w[0] + q[r * 3 + 1] * w[1] + q[r * 3 + 2] * w[2]); return k.map((v, i) => v * s[i % 3]); };
/** Which camera a look expects, going by what it calls itself. "709 to LogC" makes log rather than taking it. */
function camera(s: string): Cam | null { s = s.toLowerCase().replace(/[\s_.]+/g, '-'); const found = CAMS.map(c => ({ c, at: s.search(c.is) })).filter(x => x.at >= 0).sort((a, b) => a.at - b.at)[0]; return !found || /(709|srgb|lin(ear)?|aces(cg)?|p3|xyz)-*(to|2|->|\u2192)-*[a-z-]{0,12}$/.test(s.slice(0, found.at)) ? null : found.c; }

const TAB = Uint8ClampedArray.from({ length: 4097 }, (_, i) => toGamma(i / 4096) * 255 + 0.5);
/** The test picture as sRGB bytes; `step` 2 or 4 gives a small one. */
export function plain(step = 1) { const s = scene(), w = s.w / step | 0, h = s.h / step | 0, rgba = new Uint8ClampedArray(w * h * 4); for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) { for (let c = 0; c < 3; c++) { let v = 0; for (let j = 0; j < step; j++) for (let i = 0; i < step; i++) v += s.px[((y * step + j) * s.w + x * step + i) * 3 + c]; rgba[o + c] = TAB[v / (step * step) * 4096 + 0.5 | 0]; } rgba[o + 3] = 255; } return { w, h, rgba }; }
export function shot(look: Look, step = 1, cam: Cam | null = null) {
  const p = plain(step), { rgba } = p; if (look.bytes) look.bytes(rgba); if (!look.ops.length) return p; const v = new Float64Array(3), m = cam ? mul(inv(toXyz(cam.p)), toXyz(REC)) : null, s = cam ? scene() : null, D = 0.9;
  for (let i = 0, y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++, i += 4) {
    if (cam && s) { const q = (y * step * s.w + x * step) * 3, r = s.px[q] * D, g = s.px[q + 1] * D, b = s.px[q + 2] * D; for (let c = 0; c < 3; c++) v[c] = cam.f(m![c * 3] * r + m![c * 3 + 1] * g + m![c * 3 + 2] * b); } else { v[0] = rgba[i] / 255; v[1] = rgba[i + 1] / 255; v[2] = rgba[i + 2] / 255; }
    for (const f of look.ops) f(v); rgba[i] = v[0] * 255 + 0.5; rgba[i + 1] = v[1] * 255 + 0.5; rgba[i + 2] = v[2] * 255 + 0.5;
  }
  return p;
}

export function show(look: Look, name: string): Opened {
  const cam = look.bytes ? null : camera(`${base(name)} ${look.title ?? ''} ${look.about ?? ''}`), p = shot(look, 1, cam), also: { name: string; view: View }[] = [{ name: 'Before', view: { kind: 'image', ...plain() } }], g = look.grid, run = (v: number[]) => { for (const f of look.ops) f(v); return v; };
  if (g && g.length === 3) {   // where every colour of the cube goes
    const n = g.map(v => Math.min(v, 25)), pos = new Float32Array(n[0] * n[1] * n[2] * 3), col = new Float32Array(pos.length); let o = 0; for (let b = 0; b < n[2]; b++) for (let gg = 0; gg < n[1]; gg++) for (let r = 0; r < n[0]; r++) { const v = run([r / (n[0] - 1), gg / (n[1] - 1), b / (n[2] - 1)]); for (let c = 0; c < 3; c++) { pos[o + c] = Number.isFinite(v[c]) ? Math.max(-0.5, Math.min(1.5, v[c])) : 0; col[o + c] = Math.max(0, Math.min(1, v[c] || 0)); } o += 3; } also.push({ name: 'Cube', view: { kind: 'mesh', up: 'y', meshes: [{ positions: pos, colors: col, mode: 'points', size: 7 }] } });
  } else if (!look.bytes) { const x = Float64Array.from({ length: 256 }, (_, i) => i / 255), ys = [0, 1, 2].map(() => new Float64Array(256)); x.forEach((v, i) => run([v, v, v]).forEach((y, c) => { ys[c][i] = y; })); const same = ys[0].every((v, i) => Math.abs(v - ys[1][i]) < 1e-4 && Math.abs(v - ys[2][i]) < 1e-4); also.push({ name: 'Curve', view: { kind: 'chart', x: 'In', y: 'Out', series: same ? [{ x, y: ys[0] }] : ['Red', 'Green', 'Blue'].map((name, c) => ({ name, x, y: ys[c] })) } }); }
  return { view: { kind: 'image', ...p }, also, facts: { Name: look.title && look.title !== base(name) ? look.title : undefined, 'Shown on': 'a test picture', 'Made for': cam ? `${cam.name} footage` : undefined, Grid: g?.length === 3 ? g.join(' \u00d7 ') : undefined, Steps: g?.length === 1 ? g[0] : undefined, About: look.about } };
}
/** Several looks in one file: a small picture for each. */
export function wall(looks: Look[]): Opened {
  const n = Math.min(looks.length, 60), cols = Math.max(1, Math.round(Math.sqrt(n * 1.15))), W = 600, H = 400; const boards = looks.slice(0, n).map((l, i) => { const p = shot(l, 2); return { x: i % cols * (W + 40), y: Math.floor(i / cols) * (H + 80), w: W, h: H, name: l.title || `Look ${i + 1}`, image: { w: p.w, h: p.h, rgba: p.rgba } }; });
  return { view: { kind: 'boards', boards }, facts: { Looks: looks.length, 'Shown on': 'a test picture' } };
}
