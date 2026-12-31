// The habits climate and earth files share: units, scaling, missing values, and axes that are arrays of their own.
import type { Json } from '../../core/types.ts';
import { plain, type Arr, type Axis, type Data, type Tree } from './model.ts';

const str = (v: Json | undefined) => typeof v === 'string' && v.trim() ? v.trim() : undefined, num = (v: Json | undefined) => { const x = Array.isArray(v) ? v[0] : v; return typeof x === 'number' ? x : undefined; };
export const values = (d: Data) => d.k === 'num' ? plain(d.a) : null;
export function conventions(t: Tree): Tree {
  const by = new Map(t.arrays.map(a => [a.path, a])), at = (dir: string, n: string) => { if (n[0] === '/') return by.get(n.slice(1)); for (let d = dir; ; d = d.slice(0, Math.max(0, d.lastIndexOf('/')))) { const x = by.get((d ? d + '/' : '') + n); if (x || !d) return x; } };
  for (const a of t.arrays) {
    const s = a.attrs ?? {}, dir = a.path.slice(0, Math.max(0, a.path.lastIndexOf('/'))); a.unit = tidy(a.unit ?? str(s.units) ?? str(s.unit) ?? str(s.Units) ?? str(s.UNITS)); if (a.unit === 'C' && /temp|air|sst|dew/i.test(`${a.path} ${str(s.long_name) ?? ''}`)) a.unit = '°C'; a.label ??= str(s.long_name) ?? str(s.standard_name)?.replace(/_/g, ' ') ?? str(s.title) ?? str(s.CATDESC);
    a.fill ??= num(s._FillValue) ?? num(s.missing_value) ?? num(s.FILLVAL); const packed = num(s.scale_factor) !== undefined || num(s.add_offset) !== undefined; if (packed) { a.scale ??= num(s.scale_factor); a.offset ??= num(s.add_offset); }
    const list = s.DIMENSION_LIST, names = s._ARRAY_DIMENSIONS; if (!a.dims && Array.isArray(list)) a.dims = list.map(x => { const p = Array.isArray(x) ? x[0] : x; return typeof p === 'string' && p ? p : undefined; }); if (!a.dims && Array.isArray(names)) a.dims = names.map(x => typeof x === 'string' ? x : undefined);
    if (s.CLASS === 'DIMENSION_SCALE' || (a.shape.length === 1 && a.dims?.[0] === a.path)) a.kind ??= 'aside'; if (/bounds|bnds|crs$|_mapping/i.test(a.path)) a.kind ??= 'aside';
    if (!a.axes && a.dims) a.axes = () => axes(a.dims!.map((d, i) => { const x = d ? at(dir, d) : undefined; return x && x.shape.length === 1 && x.shape[0] === a.shape[i] ? x : d ?? null; }));
    // Gravitational-wave files say how far apart the samples are, not when each was taken.
    const gap = num(s.Xspacing); if (!a.axes && gap && a.shape.length === 1) { const unit = str(s.Xunits), sec = /^s(ec(ond)?s?)?$/i.test(unit ?? ''); a.axes = () => [{ name: sec ? 'Time' : str(s.Xlabel) ?? 'x', unit: sec ? 's' : unit, at: Float64Array.from({ length: a.shape[0] }, (_, i) => i * gap) }]; }
    if (a.dims) a.dims = a.dims.map(d => d?.split('/').pop());
  }
  for (const a of t.arrays) if (/^(This is a netCDF dimension)/.test(String(a.attrs?.NAME ?? ''))) a.kind = 'aside';
  return t;
}
export async function axes(l: (Arr | string | null)[]): Promise<(Axis | null)[]> { const o: (Axis | null)[] = []; for (const x of l) { if (!x) { o.push(null); continue; } if (typeof x === 'string') { o.push({ name: x }); continue; } try { const v = values(await x.load(0, x.shape[0])); o.push({ name: x.label && x.label.length < 24 ? x.label : x.path.split('/').pop()!, unit: x.unit, at: v && scaled(v, x) || undefined }); } catch { o.push({ name: x.path.split('/').pop()! }); } } return o; }
export function scaled(v: ReturnType<typeof plain>, a: Arr): ReturnType<typeof plain> {
  const f = a.fill, k = a.scale ?? 1, o = a.offset ?? 0, real = v instanceof Float32Array || v instanceof Float64Array, near = f !== undefined && Math.abs(f) > 1e15 ? Math.abs(f) * 1e-6 : 0;
  if (f === undefined && k === 1 && o === 0) { if (!real) return v; let big = false; for (let i = 0; i < v.length && !big; i++) big = v[i] > 9.9e36 || v[i] < -9.9e36; if (!big) return v; }
  if (f !== undefined && !real && k === 1 && o === 0 && !v.includes(f as never)) return v;
  const out = v instanceof Float64Array ? new Float64Array(v.length) : new Float32Array(v.length); for (let i = 0; i < v.length; i++) { const x = v[i]; out[i] = x === f || (near && Math.abs(x - f!) < near) || x > 9.9e36 || x < -9.9e36 ? NaN : x * k + o; } return out;
}
export function tidy(u?: string): string | undefined {
  if (!u || u === '1' || /^(none|unitless|dimensionless|n\/a|-)$/i.test(u)) return undefined; const m: Record<string, string> = { degc: '°C', celsius: '°C', deg_c: '°C', degrees_c: '°C', 'degrees celsius': '°C', degk: 'K', kelvin: 'K', degree_celsius: '°C', degrees_celsius: '°C', degrees_north: '°N', degrees_east: '°E', degree_north: '°N', degree_east: '°E', degrees: '°', degree: '°' }; if (m[u.toLowerCase()]) return m[u.toLowerCase()];
  return u.length > 60 ? undefined : u.replace(/\*\*/g, '^').replace(/\^?(-?\d)\b/g, (s, d: string, i: number) => i && /[a-zA-Z^]/.test(u[i - 1] ?? '') || s[0] === '^' ? [...d].map(c => '⁰¹²³⁴⁵⁶⁷⁸⁹'[+c] ?? '⁻').join('') : s);
}
/** "hours since 1800-01-01" and the like. Null when it is not a moment. */
export function since(unit?: string): ((v: number) => number) | null {
  const m = /^(\w+?)s?\s+since\s+(-?\d{1,4})-(\d{1,2})-(\d{1,2})(?:[T ]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/i.exec(unit ?? ''); if (!m) return null; const k = ({ millisecond: 1, msec: 1, second: 1e3, sec: 1e3, minute: 6e4, min: 6e4, hour: 36e5, hr: 36e5, h: 36e5, day: 864e5, d: 864e5 } as Record<string, number>)[m[1].toLowerCase()]; if (!k) return null; const d = new Date(0); d.setUTCFullYear(+m[2], +m[3] - 1, +m[4]); d.setUTCHours(+(m[5] ?? 0), +(m[6] ?? 0), +(m[7] ?? 0)); return v => +d + v * k;
}
