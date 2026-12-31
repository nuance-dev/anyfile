// NIfTI 1 and 2, and the Analyze pairs they grew out of.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { beside, count, nums, ras, room, solid, swap, unzip, type Facts, type Kind, type Nums, type V3 } from './kit.ts';

const TYPE: Record<number, Kind> = { 2: 'u8', 4: 'i16', 8: 'i32', 16: 'f32', 32: 'f32', 64: 'f64', 128: 'u8', 256: 'i8', 512: 'u16', 768: 'u32', 1024: 'i64', 1280: 'u64', 1792: 'f64', 2304: 'u8' }, PER: Record<number, number> = { 32: 2, 1792: 2, 128: 3, 2304: 4 };
interface Head { two: boolean; nii: boolean; one: boolean; le: boolean; dims: number[]; pix: number[]; type: number; at: number; slope: number; inter: number; window?: [number, number]; m: V3[]; note: string; units: number; intent: number }

function head(b: Bytes): Head {
  const r = new Reader(b), n = r.i32(true), nb = r.seek(0).i32(false), le = n === 348 || n === 540, two = n === 540 || nb === 540; if (!le && nb !== 348 && nb !== 540) { if (b.length < 348 || r.seek(40).u16() > 7 && r.seek(40).u16(false) > 7) throw new Error('not a scan header'); } r.le = le;
  const f = (p: number, k = 1) => { r.seek(p); return Array.from({ length: k }, () => two ? r.f64() : r.f32()); };
  if (two) {
    const dims = (r.seek(16), Array.from({ length: 8 }, () => r.i64())), pix = f(104, 8), type = r.seek(12).i16(), at = r.seek(168).i64(), [slope, inter] = f(176, 2), [hi, lo] = f(192, 2), note = r.seek(240).text(80), q = r.seek(344).i32(), s = r.i32();
    return { two, nii: true, one: b[5] === 0x2b, le, dims, pix, type, at, slope, inter, window: hi > lo ? [(hi + lo) / 2, hi - lo] : undefined, m: axes(pix, q, s, f(352, 3), [f(400, 4), f(432, 4), f(464, 4)]), note, units: r.seek(500).i32(), intent: r.i32() };
  }
  const magic = r.seek(344).text(4), nii = magic === 'n+1' || magic === 'ni1', dims = (r.seek(40), Array.from({ length: 8 }, () => r.i16())), pix = f(76, 8), type = r.seek(70).i16(), at = f(108)[0], [slope, inter] = f(112, 2), [hi, lo] = f(124, 2), note = r.seek(148).text(80), units = b[123], orient = b[252];
  const window: [number, number] | undefined = hi > lo ? [(hi + lo) / 2, hi - lo] : undefined; if (nii) { const q = r.seek(252).i16(), s = r.i16(); return { two, nii, one: magic === 'n+1', le, dims, pix, type, at, slope, inter, window, m: axes(pix, q, s, f(256, 3), [f(280, 4), f(296, 4), f(312, 4)]), note, units, intent: r.seek(68).i16() }; }
  // Analyze: the byte at 252 says how the head lies, and slices without it are across the body, patient's right first
  const [x, y, z] = pix.slice(1, 4).map(v => Math.abs(v) || 1), up = orient > 2 && orient < 6, g = up ? 1 : -1, m: V3[] = orient % 3 === 1 && orient < 6 ? [[x, 0, 0], [0, 0, up ? -y : y], [0, -z, 0]] : orient % 3 === 2 && orient < 6 ? [[0, -x, 0], [0, 0, up ? -y : y], [z, 0, 0]] : [[x, 0, 0], [0, g * y, 0], [0, 0, z]];
  return { two, nii, one: false, le, dims, pix, type, at, slope: slope > 0 && slope < 1e6 && slope !== 1 ? slope : 1, inter: 0, window, m, note, units: 0, intent: 0 };
}
function axes(pix: number[], q: number, s: number, quat: number[], rows: number[][]): V3[] {
  const p = pix.slice(1, 4).map(v => Math.abs(v) || 1); if (s > 0 && rows.flat().every(Number.isFinite) && rows.some(r => r.slice(0, 3).some(Boolean))) return ras([0, 1, 2].map(i => rows.map(r => r[i])));
  if (q > 0) { const [b, c, d] = quat, t = 1 - b * b - c * c - d * d, a = t > 0 ? Math.sqrt(t) : 0, k = pix[0] < 0 ? -1 : 1; return ras([[a * a + b * b - c * c - d * d, 2 * (b * c + a * d), 2 * (b * d - a * c)].map(v => v * p[0]), [2 * (b * c - a * d), a * a + c * c - b * b - d * d, 2 * (c * d + a * b)].map(v => v * p[1]), [2 * (b * d + a * c), 2 * (c * d - a * b), a * a + d * d - c * c - b * b].map(v => v * p[2] * k)]); }
  return ras([[p[0], 0, 0], [0, p[1], 0], [0, 0, p[2]]]);
}

export async function nifti(input: Input): Promise<Opened> {
  const b = await unzip(input.bytes), name = input.name; let h: Head, hb = b, data: Bytes | null = null;
  const image = /\.img(\.gz)?$/i.test(name); if (image) { const o = await beside(input, swap(name, 'hdr').flatMap(n => [n, `${n}.gz`])); if (!o) throw new Error('the .hdr file that belongs to it is not here'); hb = o; data = b; }
  h = head(hb); if (!data) { if (h.one) data = hb; else data = await beside(input, swap(name, 'img').flatMap(n => [n, `${n}.gz`])); if (!data) throw new Error('the .img file that belongs to it is not here'); }
  const nd = Math.min(7, Math.max(1, h.dims[0])), dims = h.dims.slice(1, nd + 1).map(v => v > 0 ? v : 1); while (dims.length > 3 && dims[dims.length - 1] === 1) dims.pop(); room(dims); const at = h.one ? Math.max(h.two ? 544 : 352, h.at) : Math.max(0, h.at), n = count(dims);
  if (h.intent >= 3000 && h.intent < 3100) throw new Error('it holds values for points on a brain surface, and the surface is in another file');
  let vector = false, a: Nums, rgb: number | undefined, steps: number[] | undefined; const kind = TYPE[h.type], per = PER[h.type] ?? 1;
  if (h.type === 1) { const raw = nums(data, at, 'u8', Math.ceil(n / 8)); a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = raw[i >> 3] >> (7 - (i & 7)) & 1; }
  else if (!kind) throw new Error('its numbers are stored in a way that cannot be read');
  else { a = nums(data, at, kind, n * per, h.le); if (h.type === 32 || h.type === 1792) { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = Math.hypot(a[i * 2], a[i * 2 + 1]); a = o; } else if (per > 1) { rgb = 1; let k = per; steps = dims.map(d => { const s = k; k *= d; return s; }); } }
  // Three numbers per voxel on the fifth axis: a direction, drawn as its colour
  if (!rgb && dims.length === 4 && dims[3] === 3 && /(^|[_+-])V[123](\.|_|\+)/.test(name) || dims.length === 5 && dims[3] === 1 && dims[4] === 3) { const v = dims[0] * dims[1] * dims[2], o = new Float32Array(v * 3); for (let i = 0; i < v; i++) for (let c = 0; c < 3; c++) o[i * 3 + c] = Math.abs(a[i + c * v]); a = o; rgb = 1; vector = true; dims.length = 3; steps = undefined; }
  const facts: Facts = { About: h.note.replace(/[^\x20-\x7e]/g, '').trim() || undefined }, tr = h.pix[4], unit = h.units & 0x38; if (dims.length > 3 && tr > 0 && unit && tr / (unit === 16 ? 1e3 : unit === 24 ? 1e6 : 1) < 200) facts['Time between volumes'] = `${+(tr / (unit === 16 ? 1e3 : unit === 24 ? 1e6 : 1)).toFixed(3)} s`; if (h.type === 32 || h.type === 1792) facts.Shown = 'the strength of the signal, not its phase';
  return solid({ a, dims, steps, rgb, vector, m: h.m, slope: rgb ? 1 : h.slope || 1, inter: rgb ? 0 : h.slope ? h.inter : 0, window: rgb ? undefined : h.window }, facts);
}
