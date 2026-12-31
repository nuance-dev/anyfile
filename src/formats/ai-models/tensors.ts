// Numbers inside a model: what they are, how many, and what they look like.
import { size as human } from '../../core/bytes.ts';
import type { Bytes, Cell, View } from '../../core/types.ts';

export interface Tensor { name: string; type: string; shape: number[]; size?: number; /** All values, or null when they cannot be read or are more than most. */ data?: (most: number) => ArrayLike<number> | null; /** Order of the axes of a filter bank. */ axes?: 'oihw' | 'ohwi' | 'hwio' }

export const times = (s: ArrayLike<number | string>) => s.length ? Array.from(s, d => typeof d === 'number' && d < 0 || d === '' ? '?' : String(d)).join(' × ') : 'single value';
export const total = (s: ArrayLike<number>) => { let n = 1; for (let i = 0; i < s.length; i++) n *= Math.max(0, s[i]); return n; };
/** 25.6 million */
export const many = (n: number) => { for (const [k, w] of [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']] as const) if (n >= k * .99995) return `${+(n / k).toPrecision(3)} ${w}`; return n.toLocaleString('en-US'); };
/** 25.6M, for narrow places */
export const few = (n: number) => { for (const [k, w] of [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']] as const) if (n >= k * .99995) return `${+(n / k).toPrecision(3)}${w}`; return String(n); };

const BITS: Record<string, number> = { float64: 64, float32: 32, float16: 16, bfloat16: 16, int64: 64, uint64: 64, int32: 32, uint32: 32, int16: 16, uint16: 16, int8: 8, uint8: 8, bool: 8, float8: 8, complex64: 64, complex128: 128, int4: 4, uint4: 4 };
export const bytesOf = (type: string, shape: number[]) => BITS[type] ? Math.ceil(total(shape) * BITS[type] / 8) : undefined;
const half = (h: number) => { const s = h >> 15 ? -1 : 1, e = h >> 10 & 31, f = h & 1023; return e === 0 ? s * f * 2 ** -24 : e === 31 ? f ? NaN : s * Infinity : s * (1 + f / 1024) * 2 ** (e - 15); };
/** Raw little-endian values as plain numbers. */
export function numbers(type: string, b: Bytes, n: number, big = false): ArrayLike<number> | null {
  const bits = BITS[type]; if (!bits || bits < 8 || type.startsWith('complex') || type === 'float8' || n * bits / 8 > b.length) return null; if (type === 'uint8' || type === 'bool') return b.subarray(0, n);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = !big, out = type === 'float64' ? new Float64Array(n) : new Float32Array(n);
  switch (type) {
    case 'float32': if (le) new Uint8Array(out.buffer).set(b.subarray(0, n * 4)); else for (let i = 0; i < n; i++) out[i] = v.getFloat32(i * 4, le); break;
    case 'float64': for (let i = 0; i < n; i++) out[i] = v.getFloat64(i * 8, le); break;
    case 'float16': for (let i = 0; i < n; i++) out[i] = half(v.getUint16(i * 2, le)); break;
    case 'bfloat16': { const t = new Uint32Array(1), f = new Float32Array(t.buffer); for (let i = 0; i < n; i++) { t[0] = v.getUint16(i * 2, le) << 16 >>> 0; out[i] = f[0]; } break; }
    case 'int8': for (let i = 0; i < n; i++) out[i] = v.getInt8(i); break;
    case 'int16': for (let i = 0; i < n; i++) out[i] = v.getInt16(i * 2, le); break; case 'uint16': for (let i = 0; i < n; i++) out[i] = v.getUint16(i * 2, le); break;
    case 'int32': for (let i = 0; i < n; i++) out[i] = v.getInt32(i * 4, le); break; case 'uint32': for (let i = 0; i < n; i++) out[i] = v.getUint32(i * 4, le); break;
    case 'int64': case 'uint64': for (let i = 0; i < n; i++) out[i] = Number(v.getBigInt64(i * 8, le)); break;
    default: return null;
  }
  return out;
}
export const raw = (type: string, shape: number[], b: Bytes, big = false) => (most: number) => { const n = total(shape); return n > most ? null : numbers(type, b, n, big); };

/** The type that holds most of the numbers, and the others by name. */
export function precision(ts: Tensor[]): string | undefined {
  const by = new Map<string, number>(); for (const t of ts) by.set(t.type, (by.get(t.type) ?? 0) + total(t.shape)); const l = [...by].filter(x => x[1]).sort((a, b) => b[1] - a[1]); const all = l.reduce((a, x) => a + x[1], 0);
  return l.length ? l.slice(0, 3).map(([t, n], i) => l.length === 1 || !i && n / all > .995 ? t : i && n / all < .005 ? `a little ${t}` : `${Math.max(1, Math.round(n / all * 100))}% ${t}`).join(', ') : undefined;
}
export const sum = (ts: Tensor[]) => ts.reduce((a, t) => a + total(t.shape), 0);

export function weightTable(ts: Tensor[], name = 'Weights'): View {
  const type = ts.some(t => t.type), size = ts.some(t => t.size !== undefined);
  return { kind: 'table', sheets: [{ name, header: true, rows: [['Name', 'Shape', ...type ? ['Type'] : [], 'Values', ...size ? ['Size'] : []], ...ts.slice(0, 200000).map((t): Cell[] => [t.name, t.shape.length ? times(t.shape) : '1', ...type ? [t.type] : [], total(t.shape), ...size ? [t.size === undefined ? '' : human(t.size)] : []])] }] };
}

/* Pictures of weights: below zero is blue, above is orange, nothing is white. */
const SIDE = 240, GAP = 28;
function paint(out: Uint8Array, at: number, v: number, top: number) {
  const x = Math.max(-1, Math.min(1, v / top || 0)), a = Math.abs(x) ** .8, c = x < 0 ? [22, 82, 190] : [226, 78, 18]; for (let i = 0; i < 3; i++) out[at + i] = 252 + (c[i] - 252) * a; out[at + 3] = 255;
}
const reach = (d: ArrayLike<number>) => { const n = d.length, step = Math.max(1, Math.floor(n / 4000)), s: number[] = []; for (let i = 0; i < n; i += step) { const v = Math.abs(d[i]); if (v < Infinity) s.push(v); } s.sort((a, b) => a - b); return s[Math.floor((s.length - 1) * .995)] || s[s.length - 1] || 1; };
interface Pic { name: string; w: number; h: number; k: number; rgba: Uint8Array }

/** A bank of filters, each one a small tile. Three inputs make a colour picture. */
function filters(t: Tensor, d: ArrayLike<number>): Pic | null {
  const s = t.shape, [O, I, H, W] = t.axes === 'ohwi' ? [s[0], s[3], s[1], s[2]] : t.axes === 'hwio' ? [s[3], s[2], s[0], s[1]] : s, at = t.axes === 'ohwi' ? (o: number, i: number, y: number, x: number) => ((o * H + y) * W + x) * I + i : t.axes === 'hwio' ? (o: number, i: number, y: number, x: number) => ((y * W + x) * I + i) * O + o : (o: number, i: number, y: number, x: number) => ((o * I + i) * H + y) * W + x;
  if (H < 2 && W < 2 || H * W > 4096) return null; const colour = I === 3 && O > 1 && H > 2, ins = colour ? 1 : Math.min(I, 64), n = colour || I === 1 ? O : Math.min(O, 64); let cols = colour || I === 1 ? Math.min(n, Math.ceil(Math.sqrt(n * 1.6))) : O === 1 ? Math.min(ins, Math.ceil(Math.sqrt(ins * 1.6))) : ins;
  const cells = colour || I === 1 ? n : O === 1 ? ins : n * ins, rows = Math.ceil(cells / cols), w = cols * (W + 1) - 1, h = rows * (H + 1) - 1; if (w * h > 4e6) return null; const rgba = new Uint8Array(w * h * 4), top = reach(d);
  for (let c = 0; c < cells; c++) {
    const o = colour || I === 1 ? c : O === 1 ? 0 : c / ins | 0, i = O === 1 && !colour ? c : I === 1 ? 0 : c % ins, X = c % cols * (W + 1), Y = (c / cols | 0) * (H + 1); let lo = Infinity, hi = -Infinity;
    if (colour) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) { const v = d[at(o, k, y, x)]; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = ((Y + y) * w + X + x) * 4; if (colour) { for (let k = 0; k < 3; k++) rgba[p + k] = 255 * (d[at(o, k, y, x)] - lo) / (hi - lo || 1); rgba[p + 3] = 255; } else paint(rgba, p, d[at(o, i, y, x)], top); }
  }
  return { name: t.name, w, h, k: 1, rgba };
}
function matrix(t: Tensor, d: ArrayLike<number>): Pic | null {
  const s = t.shape.filter(x => x > 1); if (s.length < 2) return null; const W = s[s.length - 1], H = total(s) / W; if (W < 2 || H < 2) return null;
  const w = Math.min(W, 320), h = Math.min(H, 320), rgba = new Uint8Array(w * h * 4), v = new Float64Array(w * h); let top = 0;
  for (let y = 0; y < h; y++) { const y0 = Math.floor(y * H / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * H / h)), ys = Math.max(1, (y1 - y0) >> 2); for (let x = 0; x < w; x++) { const x0 = Math.floor(x * W / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * W / w)), xs = Math.max(1, (x1 - x0) >> 2); let a = 0, n = 0; for (let j = y0; j < y1; j += ys) for (let i = x0; i < x1; i += xs) { a += d[j * W + i] || 0; n++; } v[y * w + x] = a / n; } }
  top = reach(v); for (let i = 0; i < v.length; i++) paint(rgba, i * 4, v[i], top); return { name: t.name, w, h, k: 1, rgba };
}
export function pictures(ts: Tensor[], room = 24e6): View | null {
  const pics: Pic[] = []; let left = room, area = 0;
  for (const t of ts) { if (pics.length >= 60 || area > 6e6) break; const s = t.shape; if (!t.data || s.length < 2 || total(s) < 16 || total(s) > left) continue; let d: ArrayLike<number> | null = null; try { d = t.data(Math.min(left, 8e6)); } catch { /* unreadable numbers are left out */ } if (!d || d.length < total(s)) continue; left -= d.length; const p = (s.length === 4 ? filters(t, d) : null) ?? matrix(t, d); if (p && Math.max(p.w / p.h, p.h / p.w) < 24) { pics.push(p); area += p.w * p.h; } }
  if (!pics.length) return null;
  for (const p of pics) { p.k = Math.min(SIDE / p.h, 1.8 * SIDE / p.w, 24); if (p.h * p.k < 40) p.k = Math.min(40 / p.h, 720 / p.w); }
  const wide = Math.max(...pics.map(p => p.w * p.k), Math.sqrt(pics.reduce((a, p) => a + (p.w * p.k + GAP) * (p.h * p.k + GAP + 20), 0) * 1.55)); let x = 0, y = 0, tall = 0;
  return { kind: 'boards', boards: pics.map(p => { const w = p.w * p.k, h = p.h * p.k; if (x && x + w > wide) { x = 0; y += tall + GAP + 22; tall = 0; } const b = { x, y, w, h, name: p.name, image: { w: p.w, h: p.h, rgba: p.rgba } }; x += w + GAP; tall = Math.max(tall, h); return b; }) };
}
