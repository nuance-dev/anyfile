// MINC from the Montreal brain atlas people: version 1 sits in a NetCDF file, version 2 in HDF5.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { H5, type Val } from './h5.ts';
import { count, nums, ras, room, solid, unzip, type Facts, type Kind, type Nums } from './kit.ts';

interface Raw { names: string[]; dims: number[]; a: Nums; range?: number[]; hi?: Nums; lo?: Nums; at(dim: string): Map<string, Val>; about?: string }
const RANGE: Partial<Record<Kind, [number, number]>> = { u8: [0, 255], i8: [-128, 127], i16: [-32768, 32767], u16: [0, 65535], i32: [-2147483648, 2147483647], u32: [0, 4294967295] };

function show(r: Raw, kind: Kind): Opened {
  const { names, dims } = r; let a = r.a, slope = 1, inter = 0; const real = kind[0] !== 'f', [v0, v1] = r.range && r.range[1] > r.range[0] ? r.range : RANGE[kind] ?? [0, 1];
  if (real && r.hi && r.lo && r.hi.length === r.lo.length && r.hi.length) { const k = r.hi.length, per = a.length / k, hi = r.hi, lo = r.lo; if (k === 1 || hi.every(x => x === hi[0]) && lo.every(x => x === lo[0])) { slope = (hi[0] - lo[0]) / (v1 - v0); inter = lo[0] - v0 * slope; if (Math.abs(slope - 1) < 1e-6 && Math.abs(inter) < 1e-6) { slope = 1; inter = 0; } } else if (Number.isInteger(per)) { room([a.length], 4e8); const o = new Float32Array(a.length); for (let i = 0, p = 0; i < k; i++) { const s = (hi[i] - lo[i]) / (v1 - v0), c = lo[i] - v0 * s; for (let e = 0; e < per; e++, p++) o[p] = a[p] * s + c; } a = o; } }
  const steps = dims.map((_, i) => count(dims.slice(i + 1))), sp = ['xspace', 'yspace', 'zspace'].map(n => names.indexOf(n)), used = sp.filter(i => i >= 0), rest = dims.map((_, i) => i).filter(i => !used.includes(i)), colour = rest.find(i => names[i] === 'vector_dimension' && dims[i] === 3), more = rest.filter(i => i !== colour && dims[i] > 1).reverse();
  const col = ['xspace', 'yspace', 'zspace'].map((n, i) => { const t = r.at(n), s = (t.get('step') as number[] | undefined)?.[0] || 1, c = t.get('direction_cosines') as number[] | undefined; return (c?.length === 3 && c.some(Boolean) ? c : [0, 1, 2].map(j => i === j ? 1 : 0)).map(x => x * s); }), facts: Facts = { About: r.about }, unscaled = more.length ? (r.at('time').get('step') as number[] | undefined)?.[0] : undefined; if (unscaled && names.includes('time')) facts['Time between volumes'] = `${+unscaled.toFixed(3)} s`;
  return solid({ a, dims: [...sp.map(i => i < 0 ? 1 : dims[i]), ...more.map(i => dims[i])], steps: [...sp.map(i => i < 0 ? 0 : steps[i]), ...more.map(i => steps[i])], m: ras(col), slope, inter, rgb: colour === undefined ? undefined : steps[colour] }, facts);
}

function cdf(b: Bytes): Opened {
  const r = new Reader(b, false, 3), big = r.u8() === 2; r.skip(4); const K: Record<number, Kind> = { 1: 'i8', 2: 'u8', 3: 'i16', 4: 'i32', 5: 'f32', 6: 'f64' }, S = [0, 1, 1, 2, 4, 4, 8], name = () => { const n = r.u32(), s = r.text(n); r.align(4); return s; }, many = () => { r.skip(4); const n = r.u32(); if (n > 1e4) throw new Error('damaged'); return n; };
  const dims = Array.from({ length: many() }, () => ({ name: name(), n: r.u32() })), attrs = () => { const m = new Map<string, Val>(); for (let k = many(); k > 0; k--) { const nm = name(), t = r.u32(), n = r.u32(); if (!K[t]) throw new Error('damaged'); if (t === 2) m.set(nm, r.text(n)); else { m.set(nm, [...nums(b, r.pos, K[t], n, false)]); r.skip(n * S[t]); } r.align(4); } return m; }, glob = attrs(), vars = new Map<string, { d: number[]; a: Map<string, Val>; t: number; at: number }>();
  for (let k = many(); k > 0; k--) { const nm = name(), n = r.u32(); if (n > 32) throw new Error('damaged'); const d = Array.from({ length: n }, () => r.u32()), a = attrs(), t = r.u32(); r.skip(4); vars.set(nm, { d, a, t, at: big ? r.u64() : r.u32() }); }
  const im = vars.get('image'); if (!im) throw new Error('no picture inside'); const kind = (() => { const k = K[im.t], sg = String(im.a.get('signtype') ?? ''); if (/^unsigned/.test(sg)) return k.replace('i', 'u') as Kind; if (/^signed/.test(sg)) return k.replace('u', 'i') as Kind; return k === 'i8' ? 'u8' : k; })(), size = (d: number[]) => d.map(i => dims[i].n), D = size(im.d), get = (n: string) => { const v = vars.get(n); return v && nums(b, v.at, K[v.t], count(size(v.d)), false); }; room(D);
  return show({ names: im.d.map(i => dims[i].name), dims: D, a: nums(b, im.at, kind, count(D), false), range: im.a.get('valid_range') as number[], hi: get('image-max'), lo: get('image-min'), at: d => vars.get(d)?.a ?? new Map(), about: (glob.get('title') as string | undefined)?.trim() }, kind);
}

async function h5(b: Bytes): Promise<Opened> {
  const f = new H5(b), at = f.find('minc-2.0/image/0/image'); if (at === null) throw new Error('no picture inside'); const { dims, a } = await f.data(at), t = f.attrs(at), names = String(t.get('dimorder') ?? '').split(',').map(s => s.trim()); if (names.length !== dims.length) names.splice(0, names.length, ...['zspace', 'yspace', 'xspace'].slice(-dims.length)); const kind = ({ Uint8Array: 'u8', Int8Array: 'i8', Uint16Array: 'u16', Int16Array: 'i16', Uint32Array: 'u32', Int32Array: 'i32' } as Record<string, Kind>)[a.constructor.name] ?? 'f32', get = async (n: string) => { const p = f.find(`minc-2.0/image/0/${n}`); return p === null ? undefined : (await f.data(p)).a; };
  return show({ names, dims, a, range: t.get('valid_range') as number[], hi: await get('image-max'), lo: await get('image-min'), at: d => { const p = f.find(`minc-2.0/dimensions/${d}`); return p === null ? new Map() : f.attrs(p); } }, kind);
}
export default async function minc(input: Input): Promise<Opened> { const b = await unzip(input.bytes); return b[0] === 0x43 ? cdf(b) : h5(b); }
