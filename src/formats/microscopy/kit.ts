// What every microscope file comes down to: planes of numbers by channel, depth and time. And how that becomes a picture.
import type { Bitmap, Mesh, Opened, View } from '../../core/types.ts';

export type Num = Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array;
export type Rgb = [number, number, number];
export interface Chan { name?: string; color?: Rgb; lo?: number; hi?: number }
/** size: micrometres per pixel, per slice. rgb: planes hold three interleaved values. */
export interface Stack { name?: string; w: number; h: number; ch: Chan[]; z: number; t: number; rgb?: boolean; size?: [number, number, number]; ms?: number; get(c: number, z: number, t: number): Num | Promise<Num> }
export type Facts = Record<string, string | number | undefined>;
type Px = Uint8ClampedArray;

export const room = (w: number, h: number, n = 1, max = 4e8) => { if (!(w > 0 && h > 0 && n > 0) || !Number.isInteger(w) || !Number.isInteger(h) || w * h * n > max || w * h > 1.35e8) throw new Error(`unlikely size ${w} by ${h}`); };
/** Numbers out of bytes that may lie at any address, in either order. */
export function numbers(b: Uint8Array<ArrayBufferLike>, type: 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32' | 'f32' | 'f64' | 'f16', n: number, le = true): Num {
  const z = { u8: 1, i8: 1, u16: 2, i16: 2, f16: 2, u32: 4, i32: 4, f32: 4, f64: 8 }[type], k = Math.min(n, Math.floor(b.length / z)); if (type === 'u8' && b.length >= n) return b.subarray(0, n) as Uint8Array; const c = new Uint8Array(n * (type === 'f64' ? 8 : z)); c.set(b.subarray(0, k * z)); const a = c.buffer;
  if (!le) { if (z === 2) for (let i = 0; i < k * 2; i += 2) { const t = c[i]; c[i] = c[i + 1]; c[i + 1] = t; } else if (z > 2) for (let i = 0; i < k * z; i += z) c.subarray(i, i + z).reverse(); }
  switch (type) { case 'u8': return c; case 'i8': return new Int8Array(a); case 'u16': return new Uint16Array(a); case 'i16': return new Int16Array(a); case 'u32': return new Uint32Array(a); case 'i32': return new Int32Array(a); case 'f32': return new Float32Array(a); case 'f64': return Float32Array.from(new Float64Array(a)); }
  const u = new Uint16Array(a), o = new Float32Array(n); for (let i = 0; i < n; i++) { const h = u[i], s = h >> 15 ? -1 : 1, e = h >> 10 & 31, f = h & 1023; o[i] = e === 31 ? 0 : e ? s * (1 + f / 1024) * 2 ** (e - 15) : s * f * 2 ** -24; } return o;
}

/** Darkest and brightest that matter, from a sample of the values. */
export function range(a: ArrayLike<number>, low = .002, high = .9985): [number, number] {
  const n = a.length, step = Math.max(1, Math.floor(n / 120001)) | 1, s: number[] = []; for (let i = 0; i < n; i += step) if (Number.isFinite(a[i])) s.push(a[i]); if (!s.length) return [0, 1]; const f = Float64Array.from(s).sort(), at = (k: number) => f[Math.min(f.length - 1, Math.max(0, Math.round(k * (f.length - 1))))]; let lo = at(low), hi = at(high); if (!(hi > lo)) { lo = f[0]; hi = f[f.length - 1]; } return hi > lo ? [lo, hi] : [lo, lo + 1];
}
const DEFAULT: Rgb[] = [[60, 120, 255], [40, 230, 90], [255, 60, 60], [255, 60, 255], [40, 225, 240], [255, 220, 50], [255, 255, 255]];
export const isGrey = (c?: Rgb) => !c || Math.max(...c) - Math.min(...c) < 12;
export const rgbInt = (v: number, bgr = false): Rgb => bgr ? [v & 255, v >> 8 & 255, v >> 16 & 255] : [v >> 16 & 255, v >> 8 & 255, v & 255];
/** The colour of light of a wavelength, for channels that only say that. */
export function wave(nm?: number): Rgb | undefined { if (!nm || nm < 350 || nm > 900) return; return nm < 480 ? [50, 100, 255] : nm < 505 ? [0, 225, 235] : nm < 555 ? [30, 235, 70] : nm < 585 ? [240, 220, 30] : nm < 640 ? [255, 70, 40] : [255, 50, 220]; }
/** Pure blue is nearly black to the eye. */
const seen = (c: Rgb): Rgb => c[2] > 200 && c[0] < 30 && c[1] < 60 ? [36, 84, 255] : c;
/** No two channels look alike. */
export function colours(ch: Chan[]): Rgb[] {
  if (ch.length === 1) return [ch[0].color && Math.max(...ch[0].color) > 40 ? seen(ch[0].color) : [255, 255, 255]]; const own = ch.map(c => c.color && Math.max(...c.color) > 40 ? c.color : undefined), keys = new Set(own.map(String)); if (own.every(Boolean) && keys.size > 1) return (own as Rgb[]).map(seen);
  const used = new Set<string>(); return own.map((c, i) => { if (c && !used.has(String(c)) && !isGrey(c)) { used.add(String(c)); return c; } const d = DEFAULT.find(d => !used.has(String(d)) && !own.some(o => String(o) === String(d))) ?? DEFAULT[i % 7]; used.add(String(d)); return d; });
}

/** Light adds up: each channel in its own colour. */
export function mix(planes: Num[], cols: Rgb[], lims: [number, number][], n: number): Px {
  const out = new Uint8ClampedArray(n * 4), acc = planes.length > 1 ? new Float32Array(n * 3) : null;
  planes.forEach((p, k) => { const [lo, hi] = lims[k], g = 1 / (hi - lo || 1), [r, gg, b] = cols[k]; for (let i = 0, o = 0, q = 0; i < n; i++, o += 4, q += 3) { let v = (p[i] - lo) * g; v = v > 0 ? v < 1 ? v : 1 : 0; if (acc) { acc[q] += v * r; acc[q + 1] += v * gg; acc[q + 2] += v * b; } else { out[o] = v * r; out[o + 1] = v * gg; out[o + 2] = v * b; } } });
  if (acc) for (let i = 0, o = 0, q = 0; i < n; i++, o += 4, q += 3) { out[o] = acc[q]; out[o + 1] = acc[q + 1]; out[o + 2] = acc[q + 2]; } for (let o = 3; o < out.length; o += 4) out[o] = 255; return out;
}
export function rgb8(p: Num, n: number): Px { const out = new Uint8ClampedArray(n * 4); let k = 1; if (!(p instanceof Uint8Array)) { let hi = 0; for (let i = 0; i < p.length; i += 7) if (p[i] > hi) hi = p[i]; k = 255 / (hi <= 255 ? 255 : 2 ** Math.ceil(Math.log2(hi + 1)) - 1); } for (let i = 0, o = 0; i < n * 3; i += 3, o += 4) { out[o] = p[i] * k; out[o + 1] = p[i + 1] * k; out[o + 2] = p[i + 2] * k; out[o + 3] = 255; } return out; }

const MANY = 24;
/** One moment of a stack as colour. Deep stacks are looked at through all their slices at once. */
export async function picture(s: Stack, t = 0, z: number | 'all' = 'all', lims?: [number, number][]): Promise<{ px: Px; lims: [number, number][] }> {
  const n = s.w * s.h; if (s.rgb) return { px: rgb8(await s.get(0, z === 'all' ? s.z >> 1 : z, t), n), lims: [] };
  const list = s.ch.map((_, i) => i), cols = colours(s.ch), planes: Num[] = [];
  for (const c of list) { if (z !== 'all' || s.z < 2) { planes.push(await s.get(c, z === 'all' ? 0 : z, t)); continue; } let m: Num | null = null; const step = Math.max(1, Math.ceil(s.z / 200)); for (let k = 0; k < s.z; k += step) { const p = await s.get(c, k, t); if (!m) m = p.slice(); else for (let i = 0; i < n; i++) if (p[i] > m[i]) m[i] = p[i]; } planes.push(m!); }
  const L = lims ?? planes.map((p, k): [number, number] => { const c = s.ch[list[k]]; return c.lo !== undefined && c.hi !== undefined && c.hi > c.lo ? [c.lo, c.hi] : range(p); }); return { px: mix(planes, list.map(c => cols[c]), L, n), lims: L };
}
const um = (v: number) => v >= 1000 ? `${+(v / 1000).toPrecision(3)} mm` : v >= 1 ? `${+v.toPrecision(3)} µm` : v >= .001 ? `${+(v * 1000).toPrecision(3)} nm` : `${+(v * 1e4).toPrecision(3)} Å`;
export const length = (m: number) => um(m * 1e6);
/** "Ch1" is no name. */
const said = (n?: string) => !!n && !/^(ch?|chan|channel|track)?[\s_-]*\d*$/i.test(n.trim());
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Every microscope writes the date its own way. us: month before day. */
export function day(t?: string, us = false): string | undefined {
  if (!t?.trim()) return undefined; const s = t.trim(); let y = 0, m = 0, d = 0, a = /(\d{4})[-:/.](\d\d?)[-:/.](\d\d?)/.exec(s); if (a) [y, m, d] = [+a[1], +a[2], +a[3]]; else if ((a = /(\d\d?)[/.-](\d\d?)[/.-](\d{4}|\d\d)(?!\d)/.exec(s))) { [m, d] = us ? [+a[1], +a[2]] : [+a[2], +a[1]]; y = +a[3] < 100 ? 2000 + +a[3] : +a[3]; } else if ((a = /([A-Z][a-z]{2})[a-z]* (\d\d?),? (\d{4})/.exec(s))) { m = MONTHS.findIndex(k => k.startsWith(a![1])) + 1; d = +a[2]; y = +a[3]; }
  return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${d} ${MONTHS[m - 1]} ${y}` : s;
}
export function factsOf(s: Stack): Facts { const [x, y] = s.size ?? []; return { Dimensions: `${s.w} × ${s.h}`, Field: x && y && x > 0 && x < 1e4 ? `${um(x * s.w)} × ${um(y * s.h)}` : undefined, Channels: s.ch.some(c => said(c.name)) ? s.ch.map((c, i) => c.name || `${i + 1}`).join(', ').slice(0, 90) : s.ch.length > 1 ? s.ch.length : undefined, Slices: s.z > 1 ? s.z : undefined, Moments: s.t > 1 ? s.t : undefined }; }

/** All slices of one channel, made smaller by whole steps when there are too many numbers. */
export async function solid(s: Stack, c: number, t = 0, room = 5e8): Promise<View> {
  const first = await s.get(c, 0, t), bytes = first.BYTES_PER_ELEMENT > 2 ? 4 : first.BYTES_PER_ELEMENT; let k = 1; while (Math.floor(s.w / k) * Math.floor(s.h / k) * s.z * bytes > room) k++;
  const w = Math.floor(s.w / k), h = Math.floor(s.h / k), n = w * h * s.z, data = bytes === 4 ? new Float32Array(n) : first instanceof Int16Array ? new Int16Array(n) : first instanceof Int8Array ? new Int16Array(n) : bytes === 2 ? new Uint16Array(n) : new Uint8Array(n);
  for (let z = 0; z < s.z; z++) { const p = z ? await s.get(c, z, t) : first; if (k === 1) (data as Uint8Array).set(p.subarray(0, w * h) as Uint8Array, z * w * h); else for (let y = 0, o = z * w * h; y < h; y++) for (let x = 0; x < w; x++, o++) { let v = 0; for (let j = 0; j < k; j++) v += p[(y * k + j) * s.w + x * k + j]; data[o] = v / k; } }
  const [sx, sy, sz] = s.size ?? [1, 1, 1], ch = s.ch[c], win: [number, number] | undefined = ch?.lo !== undefined && ch.hi !== undefined && ch.hi > ch.lo ? [(ch.lo + ch.hi) / 2, ch.hi - ch.lo] : undefined; return { kind: 'volume', w, h, d: s.z, data, spacing: [(sx || 1) * k, (sy || sx || 1) * k, sz || sx || 1], window: win };
}
async function film(s: Stack, by: 'z' | 't', max = 4.5e8): Promise<View & { kind: 'image' }> {
  const count = by === 'z' ? s.z : s.t, n = Math.max(1, Math.min(count, Math.floor(max / (s.w * s.h * 4)))), step = by === 'z' ? count / n : 1, frames: { rgba: Px; ms: number }[] = []; let L: [number, number][] | undefined;
  if (!s.rgb) { const mid = await picture(s, by === 't' ? count >> 1 : 0, by === 'z' ? count >> 1 : 'all'); L = mid.lims; if (by === 'z') { const all = await picture(s, 0, 'all'); L = L.map(([lo], i) => [lo, all.lims[i][1]]); } }
  for (let i = 0; i < n; i++) { const k = Math.floor(i * step), p = await picture(s, by === 't' ? k : 0, by === 'z' ? k : 'all', L); frames.push({ rgba: p.px, ms: by === 'z' ? 90 : s.ms ?? 120 }); } return { kind: 'image', w: s.w, h: s.h, frames };
}
const still = (s: Stack, px: Px): View => ({ kind: 'image', w: s.w, h: s.h, rgba: px, aspect: s.size && s.size[0] > 0 && s.size[1] > 0 && Math.abs(s.size[0] / s.size[1] - 1) > .02 ? s.size[0] / s.size[1] : undefined });

export async function show(s: Stack, more: Facts = {}): Promise<Opened> {
  room(s.w, s.h, 1); if (!(s.z > 0 && s.t > 0) || s.z * s.t * s.ch.length > 5e6) throw new Error('unlikely number of slices'); const facts = { ...factsOf(s), ...more }, also: { name: string; view: View }[] = [], big = s.w * s.h > 4e7;
  if (s.t > 1 && !big) { const v = await film(s, 't'); if ((v.frames?.length ?? 0) < s.t) facts.Shown = `the first ${v.frames!.length} moments`; if (s.z > 2 && s.z <= 400 && !s.rgb) also.push({ name: 'Depth', view: await solid(s, 0, 0, 2e8) }); return { view: v, facts, also }; }
  if (s.z > 1 && !big) {
    if (s.rgb) return { view: await film(s, 'z'), facts };
    if (s.ch.length === 1) return { view: await solid(s, 0), facts: { ...facts } };
    const p = await picture(s), v = await film(s, 'z', 3e8); also.push({ name: 'Slices', view: v }); if (s.z > 3) { let k = 1; while (s.w * s.h * s.z / k / k > 1.2e8) k++; const lims = p.lims, small: Stack = { ...s, ch: [{}], get: async (_, z) => { const o = new Uint8Array(s.w * s.h); for (let c = 0; c < s.ch.length; c++) { const a = await s.get(c, z, 0), [lo, hi] = lims[c], g = 255 / (hi - lo); for (let i = 0; i < o.length; i++) { const q = (a[i] - lo) * g; if (q > o[i]) o[i] = q > 255 ? 255 : q; } } return o; } }; also.push({ name: '3D', view: await solid(small, 0, 0, 1.2e8) }); }
    return { view: still(s, p.px), facts: { ...facts, Shown: 'all slices together' }, also };
  }
  const p = await picture(s, 0, s.z > 1 ? s.z >> 1 : 'all'); if (s.ch.length > 1 && s.ch.length <= 3 && !s.rgb && !big) for (let c = 0; c < s.ch.length; c++) also.push({ name: (s.ch[c].name || `Channel ${c + 1}`).slice(0, 18), view: still(s, (await picture({ ...s, ch: [{ ...s.ch[c], color: undefined }], get: (_, z, t) => s.get(c, z, t) }, 0, 0)).px) });
  return { view: still(s, p.px), facts, also };
}

/** Many pictures in one file lie next to each other, all drawn when looked at. */
export async function table(list: Stack[], more: Facts = {}): Promise<Opened> {
  const ok = list.filter(s => s.w > 0 && s.h > 0 && s.w * s.h <= 1.35e8 && s.z > 0 && s.t > 0); if (!ok.length) throw new Error('no pictures inside'); if (ok.length === 1) return show(ok[0], more);
  const shown = ok.slice(0, 600), side = 1000, sizes = shown.map(s => { const k = side / Math.sqrt(s.w * s.h); return [s.w * k, s.h * k]; }), row = Math.max(side * 1.2, Math.sqrt(sizes.reduce((a, [w, h]) => a + (w + 90) * (h + 130), 0) * 1.5)); let x = 0, y = 0, tall = 0;
  const boards = shown.map((s, i) => { const [w, h] = sizes[i]; if (x && x + w > row) { x = 0; y += tall + 130; tall = 0; } const b = { x, y, w, h, name: s.name || `Picture ${i + 1}` }; x += w + 90; tall = Math.max(tall, h); return b; });
  return { view: { kind: 'boards', boards }, facts: { Pictures: ok.length, ...more }, page: async i => { const s = shown[i]; if (!s) throw new Error('no such picture'); const p = await picture(s, 0, s.z > 60 ? s.z >> 1 : 'all'), m = shrink({ w: s.w, h: s.h, rgba: p.px }, 6e6); return { w: boards[i].w, h: boards[i].h, name: boards[i].name, image: m }; } };
}
/** Averages whole blocks of pixels until there are few enough. */
export function shrink(p: { w: number; h: number; rgba: Px }, max: number): Bitmap { let k = 1; while (p.w * p.h / k / k > max) k++; if (k === 1) return p; const w = Math.floor(p.w / k), h = Math.floor(p.h / k), o = new Uint8ClampedArray(w * h * 4), q = 1 / (k * k); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) { let v = 0; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) v += p.rgba[((y * k + j) * p.w + x * k + i) * 4 + c]; o[(y * w + x) * 4 + c] = v * q; } return { w, h, rgba: o }; }

/* Heights felt by a needle */
export interface Field { name: string; w: number; h: number; data: ArrayLike<number>; unit?: string; x?: number; y?: number; flat?: string }   // x, y: metres across
const WARM: [number, Rgb][] = [[0, [10, 4, 3]], [.33, [142, 44, 14]], [.68, [236, 172, 72]], [1, [255, 252, 236]]];
export const warm = Array.from({ length: 256 }, (_, i): Rgb => { const v = i / 255, k = Math.max(1, WARM.findIndex(s => s[0] >= v)), [a, p] = WARM[k - 1], [b, q] = WARM[k], f = (v - a) / (b - a); return [0, 1, 2].map(j => p[j] + (q[j] - p[j]) * f) as Rgb; });
/** Takes out the tilt of the sample and the jumps between scan lines, as every program for these files does first. */
export function level(f: Field): Field {
  const { w, h } = f, o = Float64Array.from(f.data); const buf: number[] = [], rows = new Float64Array(h); let sx = 0, sy = 0, sz = 0, sxx = 0, syy = 0, sxz = 0, syz = 0, n = 0; const step = Math.max(1, Math.floor(Math.sqrt(w * h / 60000)));
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) { const v = o[y * w + x]; if (!Number.isFinite(v)) continue; const X = x - w / 2, Y = y - h / 2; sx += X; sy += Y; sz += v; sxx += X * X; syy += Y * Y; sxz += X * v; syz += Y * v; n++; } if (n < 10) return f;
  const a = (sxz - sx * sz / n) / (sxx - sx * sx / n || 1), b = (syz - sy * sz / n) / (syy - sy * sy / n || 1); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] -= a * (x - w / 2) + b * (y - h / 2);
  let bow = arch(o, w, h);
  for (let y = 0; y < h; y++) { buf.length = 0; if (y) for (let x = 0; x < w; x++) { const d = o[y * w + x] - o[(y - 1) * w + x]; if (Number.isFinite(d)) buf.push(d); } buf.sort((p, q) => p - q); rows[y] = (y ? rows[y - 1] : 0) + (buf[buf.length >> 1] ?? 0); }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] -= rows[y];
  // Joining line to line lets a small error grow into a slope down the picture.
  for (let k = 0; k < 2; k++) { let ty = 0, tz = 0, tyy = 0, tyz = 0, tx = 0, txx = 0, txz = 0, m = 0; for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) { const v = o[y * w + x]; if (!Number.isFinite(v)) continue; const X = x - w / 2, Y = y - h / 2; tx += X; ty += Y; tz += v; txx += X * X; tyy += Y * Y; txz += X * v; tyz += Y * v; m++; } const p = (txz - tx * tz / m) / (txx - tx * tx / m || 1), q = (tyz - ty * tz / m) / (tyy - ty * ty / m || 1); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] -= p * (x - w / 2) + q * (y - h / 2); if (k || !arch(o, w, h)) break; bow = true; }
  return { ...f, data: o, flat: bow ? 'tilt, bow and line jumps taken out' : 'tilt and line jumps taken out' };
}
/** The scanner swings on an arc. Where that curve is most of what there is to see, it goes too. */
function arch(o: Float64Array, w: number, h: number): boolean {
  const px = new Float64Array(w), py = new Float64Array(h), nx = new Float64Array(w), ny = new Float64Array(h); let v = 0, m = 0, n = 0; for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const q = o[i]; if (!Number.isFinite(q)) continue; px[x] += q; nx[x]++; py[y] += q; ny[y]++; v += q * q; m += q; n++; } if (n < 100) return false; m /= n;
  const curve = (p: Float64Array, c: Float64Array) => { const k = p.length; let s2 = 0, sq = 0, t = 0; const u = (i: number) => (2 * i / (k - 1) - 1) ** 2; for (let i = 0; i < k; i++) if (c[i]) { s2 += u(i); t++; } const mu = s2 / t; let ss = 0; for (let i = 0; i < k; i++) if (c[i]) { const d = u(i) - mu; ss += d * d; sq += d * (p[i] / c[i] - m); } const a = sq / (ss || 1); return { at: (i: number) => a * (u(i) - mu), gain: a * a * ss / t }; }, X = curve(px, nx), Y = curve(py, ny); if ((X.gain + Y.gain) * n < .8 * (v - m * m * n)) return false;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) o[i] -= X.at(x) + Y.at(y); return true;
}
export function shade(f: Field): View & { kind: 'image' } { const n = f.w * f.h, out = new Uint8ClampedArray(n * 4), [lo, hi] = range(f.data, .003, .997), g = 255 / (hi - lo); for (let i = 0, o = 0; i < n; i++, o += 4) { const v = f.data[i]; if (!Number.isFinite(v)) continue; const c = warm[Math.max(0, Math.min(255, Math.round((v - lo) * g)))]; out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255; } const a = f.x && f.y ? f.x / f.w / (f.y / f.h) : 1; return { kind: 'image', w: f.w, h: f.h, rgba: out, aspect: a > .05 && a < 20 && Math.abs(a - 1) > .02 ? a : undefined }; }
/** The same heights as a landscape. */
export function land(f: Field): Mesh {
  const k = Math.max(1, Math.ceil(Math.max(f.w, f.h) / 420)), w = Math.max(2, Math.floor((f.w - 1) / k) + 1), h = Math.max(2, Math.floor((f.h - 1) / k) + 1), [lo, hi] = range(f.data, .001, .999), W = 10, H = 10 * (f.x && f.y ? f.y / f.x : f.h / f.w), tall = Math.min(W, H) * .11, P = new Float32Array(w * h * 3), C = new Float32Array(w * h * 3), ok = new Uint8Array(w * h), I: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0, n = 0; const e = f.w > 120 ? 1 : 0; for (let j = -e; j < k + e; j++) for (let i = -e; i < k + e; i++) { const q = f.data[Math.max(0, Math.min(f.h - 1, y * k + j)) * f.w + Math.max(0, Math.min(f.w - 1, x * k + i))]; if (Number.isFinite(q)) { v += q; n++; } } const o = y * w + x; ok[o] = n ? 1 : 0; const u = n ? Math.max(0, Math.min(1, (v / n - lo) / (hi - lo))) : 0, c = warm[Math.round(u * 255)]; P.set([(x / (w - 1) - .5) * W, (.5 - y / (h - 1)) * H, u * tall], o * 3); C.set([c[0] / 255, c[1] / 255, c[2] / 255], o * 3); }
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) { const a = y * w + x, b = a + 1, c = a + w, d = c + 1; if (ok[a] && ok[b] && ok[c] && ok[d]) I.push(a, c, b, b, c, d); } return { positions: P, colors: C, indices: Uint32Array.from(I), rough: .55, name: f.name };
}
const PRE: [number, string][] = [[1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'], [1e-15, 'f']];
export const unit = (v: number, u = '') => { if (!u || !/^(m|V|A|N|Hz|s|Pa|W)$/.test(u)) return `${+v.toPrecision(3)}${u ? ` ${u}` : ''}`; const a = Math.abs(v), p = PRE.find(([k]) => a >= k) ?? PRE[5]; return `${+(v / p[0]).toPrecision(3)} ${p[1]}${u}`; };
export function surface(list: Field[], more: Facts = {}, tidy = true): Opened {
  const good = list.filter(f => { if (!(f.w > 1 && f.h > 1) || f.data.length < f.w * f.h) return false; const [a, b] = range(f.data, 0, 1), v = f.data[f.w * f.h >> 1]; return b > a && !(b - a === 1 && v === a); }); if (!good.length) throw new Error('no picture inside'); const score = (f: Field) => (/height|topo|^z\b|z sensor|zsensor/i.test(f.name) ? 4 : 0) + (f.unit === 'm' ? 2 : 0) - (/error|deflection|amplitude|phase|raw|measured/i.test(f.name) ? 2 : 0) - (/backward|retrace|\(back/i.test(f.name) ? 1 : 0);
  const best = good.reduce((a, b) => score(b) > score(a) ? b : a), high = score(best) >= 2, lev = (f: Field) => tidy && f.unit === 'm' ? level(f) : f, main = lev(best), [lo, hi] = range(main.data, .003, .997), rest = good.filter(f => f !== best), also: { name: string; view: View }[] = []; if (high || good.length === 1) also.push({ name: '3D', view: { kind: 'mesh', meshes: [land(main)], up: 'z' } });
  if (rest.length > 2) { const all = good.slice(0, 24), per = Math.ceil(Math.sqrt(all.length)); also.push({ name: 'All channels', view: { kind: 'boards', boards: all.map((f, i) => { const v = shade(lev(f)), H = 500 * (f.x && f.y ? f.y / f.x : f.h / f.w); return { x: i % per * 560, y: Math.floor(i / per) * (500 * (best.h / best.w) + 90), w: 500, h: H, name: f.name, image: { w: v.w, h: v.h, rgba: v.rgba } }; }) } }); } else for (const f of rest) also.push({ name: f.name.slice(0, 20), view: shade(lev(f)) });
  return { view: shade(main), facts: { Shown: best.name || undefined, Field: best.x && best.y && best.x < 1 ? `${length(best.x)} × ${length(best.y)}` : undefined, Dimensions: `${best.w} × ${best.h}`, Range: unit(hi - lo, best.unit), Levelled: main.flat, ...more }, also };
}
export const flipV = (d: ArrayLike<number>, w: number, h: number, mirror = false) => { const o = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[(h - 1 - y) * w + x] = d[y * w + (mirror ? w - 1 - x : x)]; return o; };

/** Noise floats around a molecule as dust: pieces under a three hundredth of the largest one go. */
function swept(P: number[], I: number[]): { positions: Float32Array; indices: Uint32Array } {
  const n = P.length / 3, up = Int32Array.from({ length: n }, (_, i) => i), root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }; for (let i = 0; i < I.length; i += 3) { const a = root(I[i]); up[root(I[i + 1])] = a; up[root(I[i + 2])] = a; }
  const size = new Int32Array(n), to = new Int32Array(n); let most = 0, m = 0, k = 0; for (let i = 0; i < n; i++) most = Math.max(most, ++size[root(i)]); const keep = (i: number) => size[root(i)] * 300 >= most; for (let i = 0; i < n; i++) if (keep(i)) to[i] = ++m;
  const positions = new Float32Array(m * 3), at = new Uint32Array(I.length); for (let i = 0; i < n; i++) if (to[i]) for (let c = 0; c < 3; c++) positions[(to[i] - 1) * 3 + c] = P[i * 3 + c]; for (let i = 0; i < I.length; i += 3) if (to[I[i]]) for (let c = 0; c < 3; c++) at[k++] = to[I[i + c]] - 1; return { positions, indices: at.slice(0, k) };
}
/** Smooth skin around everything denser than a level: one point per cell that the skin crosses, joined to its neighbours. */
export function skin(d: Num, w: number, h: number, D: number, iso: number, sp: [number, number, number], color: Rgb): Mesh | null {
  const at = new Int32Array(w * h * D).fill(-1), P: number[] = [], I: number[] = [], W = w * h, val = (x: number, y: number, z: number) => d[z * W + y * w + x] - iso, g = new Float32Array(8);
  for (let z = 0; z < D - 1; z++) for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) { let m = 0; for (let k = 0; k < 8; k++) { g[k] = val(x + (k & 1), y + (k >> 1 & 1), z + (k >> 2)); if (g[k] > 0) m |= 1 << k; } if (!m || m === 255) continue; let X = 0, Y = 0, Z = 0, n = 0; for (let a = 0; a < 8; a++) for (const e of [1, 2, 4]) { const b = a | e; if (b === a || (m >> a & 1) === (m >> b & 1)) continue; const t = g[a] / (g[a] - g[b]); X += (a & 1) + (e === 1 ? t : 0); Y += (a >> 1 & 1) + (e === 2 ? t : 0); Z += (a >> 2) + (e === 4 ? t : 0); n++; } at[z * W + y * w + x] = P.length / 3; P.push((x + X / n - w / 2) * sp[0], (y + Y / n - h / 2) * sp[1], (z + Z / n - D / 2) * sp[2]); if (P.length > 9e6) return null; }
  const quad = (a: number, b: number, c: number, e: number, turn: boolean) => { if (a < 0 || b < 0 || c < 0 || e < 0) return; if (turn) I.push(a, c, b, a, e, c); else I.push(a, b, c, a, c, e); };
  for (let z = 1; z < D - 1; z++) for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = z * W + y * w + x, v = d[i] > iso; if (v !== d[i + 1] > iso) quad(at[i], at[i - w], at[i - w - W], at[i - W], !v); if (v !== d[i + w] > iso) quad(at[i], at[i - W], at[i - W - 1], at[i - 1], !v); if (v !== d[i + W] > iso) quad(at[i], at[i - 1], at[i - 1 - w], at[i - w], !v); }
  if (I.length < 30) return null; return { ...swept(P, I), color: [color[0] / 255, color[1] / 255, color[2] / 255], rough: .5 };
}
export const num = (v: unknown) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '')); return Number.isFinite(n) ? n : 0; };
