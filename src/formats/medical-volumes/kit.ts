// Shared by the readers here: numbers out of bytes, and turning any stored axis order into the way a body is looked at.
import { concat, inflate } from '../../core/bytes.ts';
import type { Bytes, Input, Opened, View } from '../../core/types.ts';

export type Nums = Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array | Float64Array;
export type Vox = Int16Array | Uint16Array | Uint8Array | Float32Array;
export type Kind = 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32' | 'u64' | 'i64' | 'f32' | 'f64';
export type V3 = [number, number, number];
export type Facts = NonNullable<Opened['facts']>;

/** Codec bytes: fetched in the app, read from disk in the tests. */
export async function load(u: URL): Promise<Uint8Array> {
  if (u.protocol !== 'file:') { const r = await fetch(u); if (!r.ok) throw new Error('decoder missing'); return new Uint8Array(await r.arrayBuffer()); }
  const fs = (globalThis as unknown as { process: { getBuiltinModule(n: string): { readFileSync(u: URL): Uint8Array } } }).process.getBuiltinModule('node:fs'); return new Uint8Array(fs.readFileSync(u));
}
export const fn = <T,>(m: unknown): T => { let x = m as { default?: unknown }; for (let i = 0; i < 2 && x && typeof x !== 'function' && x.default; i++) x = x.default as typeof x; return x as T; };
export const once = <T,>(f: () => Promise<T>) => { let p: Promise<T> | undefined; return () => p ??= f().catch(e => { p = undefined; throw e; }); };

export const BYTES: Record<Kind, number> = { u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, i32: 4, u64: 8, i64: 8, f32: 4, f64: 8 };
const LITTLE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
/** A run of numbers. Borrowed when it lies well in memory, copied and turned round when not. */
export function nums(b: Bytes, at: number, kind: Kind, n: number, le = true): Nums {
  const s = BYTES[kind]; if (!(n >= 0) || !(at >= 0) || !Number.isInteger(n) || at + n * s > b.length) throw new Error('the file is cut short');
  if (kind === 'u8') return b.subarray(at, at + n) as Uint8Array; if (kind === 'i8') return new Int8Array(b.buffer as ArrayBuffer, b.byteOffset + at, n);
  if (kind === 'u64' || kind === 'i64') { const v = new DataView(b.buffer, b.byteOffset + at), o = new Float64Array(n); for (let i = 0; i < n; i++) o[i] = Number(kind === 'u64' ? v.getBigUint64(i * 8, le) : v.getBigInt64(i * 8, le)); return o; }
  let raw = b.subarray(at, at + n * s); if (le !== LITTLE) { raw = raw.slice(); for (let i = 0; i < raw.length; i += s) for (let p = i, q = i + s - 1; p < q; p++, q--) { const t = raw[p]; raw[p] = raw[q]; raw[q] = t; } } else if ((b.byteOffset + at) % s) raw = raw.slice();
  const A = { u16: Uint16Array, i16: Int16Array, u32: Uint32Array, i32: Int32Array, f32: Float32Array, f64: Float64Array }[kind]; return new A(raw.buffer as ArrayBuffer, raw.byteOffset, n);
}

export const count = (d: number[]) => d.reduce((a, x) => a * x, 1);
/** Refuses sizes no scanner makes, before any memory is asked for. */
export const room = (d: number[], most = 1.2e9) => { if (!d.length || d.some(x => !(x > 0) || !Number.isInteger(x)) || count(d) > most) throw new Error(`unlikely size ${d.join(' by ')}`); };
export const unzip = async (b: Bytes): Promise<Bytes> => b[0] === 0x1f && b[1] === 0x8b ? inflate(b, 'gzip', 2e9) : b;

/** The first neighbour that exists, unpacked if it was packed. */
export async function beside(input: Input, names: string[]): Promise<Bytes | null> { for (const n of new Set(names)) { if (!n || n === input.name) continue; const b = await input.sibling(n); if (b) return unzip(b); } return null; }
/** "a.HEAD" with "BRIK" gives a.BRIK, a.brik, a.Brik. */
export const swap = (name: string, ...ext: string[]) => { const stem = name.replace(/\.(gz|bz2|zst)$/i, '').replace(/\.[^.]*$/, ''); return ext.flatMap(e => [e, e.toLowerCase(), e.toUpperCase()]).map(e => `${stem}.${e}`); };

export interface Src {
  a: Nums; dims: number[];        // x, y, z, then time and anything else
  steps?: number[]; start?: number; // distance in numbers between neighbours along each axis
  m?: V3[];                        // where each axis points, in millimetres towards the left, the back and the head
  slope?: number; inter?: number; rgb?: number;   // rgb: distance between the colours of one voxel
  window?: [number, number]; invert?: boolean; native?: boolean; vector?: boolean;   // vector: colours stand for directions, so they say more than greys
}
const len = (v: V3) => Math.hypot(...v), PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
/** RAS columns, as most neuroscience files have them, to the axes used here. */
export const ras = (c: number[][]): V3[] => c.map(v => [-v[0], -v[1], v[2]] as V3);
export const mm = (v: number) => +v.toFixed(v < 1 ? 3 : 2);
export const spacingFact = (s: number[]) => { const a = s.map(mm); return a.every(x => x === a[0]) ? `${a[0]} mm` : `${a.join(' × ')} mm`; };

/** Any stored order in, a stack seen from the feet out: patient's right on the left, face up, lowest slice first. Thick slices keep the plane they were taken in. */
export function solid(s: Src, facts: Facts = {}): Opened {
  const d = [...s.dims.slice(0, 3)]; while (d.length < 3) d.push(1); const rest = s.dims.slice(3), T = count(rest); room(d); room([Math.max(1, T)], 1e7);
  const steps = s.steps ?? (() => { const o: number[] = []; let k = s.rgb ? 3 : 1; for (const x of s.dims) { o.push(k); k *= x; } return o; })(); while (steps.length < Math.max(3, s.dims.length)) steps.push(0); const start = s.start ?? 0;
  let lo = start, hi = start; s.dims.forEach((n, i) => { const e = (n - 1) * steps[i]; if (e > 0) hi += e; else lo += e; }); if (lo < 0 || hi + (s.rgb ? 2 * s.rgb : 0) >= s.a.length) throw new Error('the file is cut short');
  let m = (s.m ?? [[1, 0, 0], [0, 1, 0], [0, 0, 1]]).map(v => v.every(Number.isFinite) ? v : [0, 0, 0]) as V3[]; const size = m.map(v => len(v) || 1); if (m.some(v => !len(v))) m = [[size[0], 0, 0], [0, size[1], 0], [0, 0, size[2]]];
  const unit = m.map((v, i) => v.map(x => x / size[i])), perm = PERMS.map(p => ({ p, q: Math.abs(unit[p[0]][0]) + Math.abs(unit[p[1]][1]) + Math.abs(unit[p[2]][2]) })).reduce((a, b) => b.q > a.q + 1e-6 ? b : a).p, sign = (w: number) => unit[perm[w]][w] < 0 ? -1 : 1;
  const thick = [0, 1, 2].reduce((a, i) => (d[i] === 1 ? 1e9 : size[i]) > (d[a] === 1 ? 1e9 : size[a]) ? i : a, 0), others = [0, 1, 2].filter(i => i !== thick), flat = d[thick] === 1 || size[thick] > 2.9 * Math.max(...others.map(i => size[i]));
  // [stored axis, direction] for across, down, and through
  let ax: [number, number][] = [[perm[0], sign(0)], [perm[1], sign(1)], [perm[2], sign(2)]];
  if (s.native) ax = [[0, 1], [1, 1], [2, 1]]; else if (flat && perm[1] === thick) ax = [[perm[0], sign(0)], [perm[2], -sign(2)], [perm[1], sign(1)]]; else if (flat && perm[0] === thick) ax = [[perm[1], sign(1)], [perm[2], -sign(2)], [perm[0], -sign(0)]];
  const [w, h, z] = ax.map(([i]) => d[i]), st = ax.map(([i, g]) => steps[i] * g), at = start + ax.reduce((a, [i, g]) => a + (g < 0 ? (d[i] - 1) * steps[i] : 0), 0), spacing = ax.map(([i]) => size[i]) as V3;
  const slope = s.slope && Number.isFinite(s.slope) ? s.slope : 1, inter = Number.isFinite(s.inter) ? s.inter! : 0, a = s.a, n = w * h * z;
  let make: (n: number) => Vox = n => new Float32Array(n); if (slope === 1 && inter === 0) { if (a instanceof Uint8Array) make = n => new Uint8Array(n); else if (a instanceof Int8Array || a instanceof Int16Array) make = n => new Int16Array(n); else if (a instanceof Uint16Array) make = n => new Uint16Array(n); else { let ok = true; const j = Math.max(1, Math.floor(a.length / 4e6)); for (let i = 0; i < a.length && ok; i += j) ok = a[i] === Math.trunc(a[i]) && a[i] >= -32768 && a[i] < 32768; if (ok) for (let i = 0; i < a.length && ok; i++) ok = a[i] === (a[i] | 0) && a[i] >= -32768 && a[i] < 32768; if (ok) make = n => new Int16Array(n); } }
  const c = s.rgb ?? 0, fill = (out: Vox, o: number, from: number, W: number, H: number, sx: number, sy: number) => { for (let y = 0; y < H; y++) { let p = from + y * sy; if (c) for (let x = 0; x < W; x++, p += sx) out[o++] = .299 * a[p] + .587 * a[p + c] + .114 * a[p + 2 * c]; else if (slope === 1 && inter === 0) for (let x = 0; x < W; x++, p += sx) out[o++] = a[p]; else for (let x = 0; x < W; x++, p += sx) out[o++] = a[p] * slope + inter; } };
  const data = make(n); for (let k = 0; k < z; k++) fill(data, k * w * h, at + k * st[2], w, h, st[0], st[1]); if (data instanceof Float32Array) for (let i = 0; i < n; i++) if (!Number.isFinite(data[i])) data[i] = 0;
  const also: NonNullable<Opened['also']> = [];
  if (T > 1) { // every later axis, run through as one
    const lens = rest, ts = steps.slice(3), offs = (t: number) => { let o = 0; for (let i = 0; i < lens.length; i++) { o += t % lens[i] * ts[i]; t = Math.floor(t / lens[i]); } return o; }, most = Math.min(T, Math.max(1, Math.floor(4e8 / (w * h * 4)))), film = make(w * h * most); for (let t = 0; t < most; t++) fill(film, t * w * h, at + (z >> 1) * st[2] + offs(t), w, h, st[0], st[1]); if (film instanceof Float32Array) for (let i = 0; i < film.length; i++) if (!Number.isFinite(film[i])) film[i] = 0;
    if (w * h > 1) also.push({ name: T > 6 ? 'Over time' : 'Each volume', view: { kind: 'volume', w, h, d: most, data: film, spacing: [spacing[0], spacing[1], Math.min(spacing[0], spacing[1])], window: s.window } });
  }
  if (c && z > 1) also.push({ name: 'Colour', view: sheet(a, c, w, h, z, at, st) });
  const view: View = c && z === 1 ? sheet(a, c, w, h, z, at, st) : { kind: 'volume', w, h, d: z, data, spacing, window: s.window, invert: s.invert };
  if (s.vector && also[also.length - 1]?.name === 'Colour') return { view: also[also.length - 1].view, also: [...also.slice(0, -1), { name: 'Slices', view }], facts: { Size: `${w} × ${h} × ${z}`, 'Voxel size': s.m ? spacingFact(spacing) : undefined, Shown: 'directions as colours: red across, green front to back, blue up', ...facts } };
  return { view, also: also.length ? also : undefined, facts: { Size: `${w} × ${h}${z > 1 ? ` × ${z}` : ''}`, 'Voxel size': s.m ? spacingFact(spacing) : undefined, Volumes: T > 1 ? T : undefined, ...facts } };
}
/** Colour slices side by side: the stack itself is drawn in greys. */
function sheet(a: Nums, c: number, w: number, h: number, z: number, at: number, st: number[]): View {
  const n = Math.min(z, 24), cols = Math.ceil(Math.sqrt(n * h / w * 1.5)) || 1, rows = Math.ceil(n / cols), W = cols * w, H = rows * h; room([W, H], 2e8); const o = new Uint8Array(W * H * 4); for (let i = 3; i < o.length; i += 4) o[i] = 255; let max = 0; for (let i = 0; i < a.length; i += 7) if (a[i] > max) max = a[i]; const k = max > 255 ? 255 / max : max <= 1 ? 255 : 1;
  for (let i = 0; i < n; i++) { const s = n === 1 ? z >> 1 : Math.round((i + .5) * z / n - .5), X = i % cols * w, Y = Math.floor(i / cols) * h; for (let y = 0; y < h; y++) { let p = at + s * st[2] + y * st[1], q = ((Y + y) * W + X) * 4; for (let x = 0; x < w; x++, p += st[0], q += 4) { o[q] = Math.abs(a[p]) * k; o[q + 1] = Math.abs(a[p + c]) * k; o[q + 2] = Math.abs(a[p + 2 * c]) * k; } } }
  return { kind: 'image', w: W, h: H, rgba: o };
}

/** "key = value" or "key: value" lines, keys in lower case. */
export const pairs = (t: string, by: RegExp) => { const o = new Map<string, string>(); for (const l of t.split(/\r?\n/)) { const i = l.search(by); if (i > 0) { const k = l.slice(0, i).trim().toLowerCase(), v = l.slice(i).replace(by, '').trim(); o.set(k, o.has(k) && k === 'transform' ? `${o.get(k)};${v}` : v); } } return o; };
export const list = (s: string | undefined) => (s ?? '').trim().split(/[\s,\\]+/).filter(Boolean).map(Number);
export { concat };
