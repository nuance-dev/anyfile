import { ascii, concat, Reader, Zip } from '../../core/bytes.ts';
import type { Bytes, Json } from '../../core/types.ts';
import { bound, len, NAMES, nums, type Arr, type Axis, type Data, type Nums, type Tree } from './model.ts';

/** The header is a Python literal: {'descr': '<f8', 'fortran_order': False, 'shape': (3, 4), } */
export function python(s: string): Json {
  let i = 0; const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; }, fail = () => { throw new Error('not a header'); };
  const val = (d = 0): Json => {
    if (d > 40) return fail(); ws(); const c = s[i];
    if (c === '{') { i++; const o: { [k: string]: Json } = {}; for (;;) { ws(); if (s[i] === '}') { i++; return o; } const k = val(d + 1); ws(); if (s[i++] !== ':') fail(); o[String(k)] = val(d + 1); ws(); if (s[i] === ',') i++; else if (s[i] !== '}') fail(); } }
    if (c === '[' || c === '(') { const e = c === '[' ? ']' : ')', a: Json[] = []; i++; for (;;) { ws(); if (s[i] === e) { i++; return a; } a.push(val(d + 1)); ws(); if (s[i] === ',') i++; else if (s[i] !== e) fail(); } }
    if (c === "'" || c === '"' || (c === 'u' && s[i + 1] === "'")) { if (c === 'u') i++; const q = s[i++]; let o = ''; while (s[i] !== q) { if (i >= s.length) fail(); if (s[i] === '\\') i++; o += s[i++]; } i++; return o; }
    const m = /^[^\s,)\]}:]+/.exec(s.slice(i, i + 64)); if (!m) return fail(); i += m[0].length; const w = m[0].replace(/L$/, ''); return w === 'True' ? true : w === 'False' ? false : w === 'None' ? null : Number.isNaN(+w) ? w : +w;
  };
  return val();
}
interface Field { name: string; at: number; type: Type; n: number }
interface Type { t: string; w: number; le: boolean; fields?: Field[]; raw?: string }
// A zero axis makes the array empty but must not hide an invalid dimension or stride.
function elements(shape: number[]) {
  if (!Array.isArray(shape) || shape.length > 64) throw new Error('bad shape');
  let n = 1;
  for (const x of shape) {
    if (!Number.isSafeInteger(x) || x < 0) throw new Error('bad shape');
    n *= x || 1;
    if (!Number.isSafeInteger(n)) throw new Error('bad shape');
  }
  return shape.includes(0) ? 0 : n;
}
export function dtype(d: Json): Type {
  if (typeof d === 'string') {
    const m = /^([<>|=]?)([a-zA-Z?])(\d*)/.exec(d); if (!m) throw new Error('unknown numbers');
    const le = m[1] !== '>', n = +m[3] || (m[2] === '?' ? 1 : m[2] === 'O' ? 8 : 0), w = m[2] === 'U' ? n * 4 : n;
    if (!Number.isSafeInteger(w) || !w) throw new Error('bad item width');
    return { t: m[2] === '?' ? 'b' : m[2], w, le, raw: d };
  }
  if (Array.isArray(d)) {
    let at = 0; const fields: Field[] = [];
    for (const f of d as Json[][]) {
      const type = dtype(f[1]), sh = f[2] === undefined ? [] : Array.isArray(f[2]) ? f[2] as number[] : [f[2] as number], n = elements(sh), name = Array.isArray(f[0]) ? String(f[0][1]) : String(f[0]);
      if (name || type.t !== 'V') fields.push({ name, at, type, n });
      at += type.w * n;
      if (!Number.isSafeInteger(at)) throw new Error('bad record size');
    }
    if (!at) throw new Error('bad record size');
    return { t: 'V', w: at, le: true, fields };
  }
  throw new Error('unknown numbers');
}
const EPOCH: Record<string, number> = { Y: 0, M: 0, W: 6048e5, D: 864e5, h: 36e5, m: 6e4, s: 1e3, ms: 1, us: 1e-3, ns: 1e-6 };
export function decode(b: Bytes, d: Type, n: number, raw = ''): Data {
  if (d.fields) return { k: 'cols', n, cols: d.fields.map(f => { const w = f.type.w * f.n, o = new Uint8Array(bound(w * n)); for (let i = 0; i < n; i++) o.set(b.subarray(i * d.w + f.at, i * d.w + f.at + w), i * w); return { name: f.name, data: decode(o, f.type, n * f.n, f.type.raw) }; }) };
  b = b.subarray(0, n * d.w);
  if (d.t === 'b') return { k: 'num', a: nums(b, 'u1'), bool: true };
  if (d.t === 'c') return { k: 'num', a: nums(b, 'f' + d.w / 2, d.le), cx: true };
  if (d.t === 'S' || d.t === 'a') return { k: 'text', a: Array.from({ length: n }, (_, i) => new Reader(b, true, i * d.w).text(d.w)) };
  if (d.t === 'U') { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); return { k: 'text', a: Array.from({ length: n }, (_, i) => { let s = ''; for (let j = 0; j < d.w; j += 4) { const c = v.getUint32(i * d.w + j, d.le); if (!c) break; s += c < 0x110000 ? String.fromCodePoint(c) : '\ufffd'; } return s; }) }; }
  if (d.t === 'M') { const u = /\[(\d*)(\w+)\]/.exec(raw), k = (+u?.[1]! || 1), a = nums(b, 'i8', d.le) as BigInt64Array; return { k: 'text', a: Array.from(a, x => { if (x === -9223372036854775808n || !u) return ''; const v = Number(x) * k, t = u[2] === 'Y' ? Date.UTC(1970 + v, 0) : u[2] === 'M' ? Date.UTC(1970, v) : v * (EPOCH[u[2]] ?? 1); const s = new Date(t); return Number.isNaN(+s) ? String(x) : s.toISOString().slice(0, /[YMWD]/.test(u[2]) && u[2] !== 'ms' ? 10 : 19).replace('T', ' '); }) }; }
  if (d.t === 'm') return { k: 'num', a: nums(b, 'i8', d.le) };
  if (/[iuf]/.test(d.t)) { if (d.t === 'f' && d.w > 8) return { k: 'num', a: wide(b, d.w, d.le) }; return { k: 'num', a: nums(b, d.t + d.w, d.le) }; }
  if (d.t === 'O') throw new Error('Holds Python objects, which only Python can read.');
  return { k: 'any', a: Array.from({ length: Math.min(n, 1e5) }, (_, i) => [...b.subarray(i * d.w, i * d.w + Math.min(d.w, 32))].map(x => x.toString(16).padStart(2, '0')).join(' ')) };
}
/** x87 extended precision. NumPy reverses the padding along with the ten value bytes. */
export function wide(b: Bytes, w: number, le = true) {
  if (w !== 10 && w !== 12 && w !== 16) throw new Error('bad float width');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), o = new Float64Array(Math.floor(b.length / w));
  for (let i = 0; i < o.length; i++) {
    const p = i * w + (le ? 0 : w - 10), e = v.getUint16(p + (le ? 8 : 0), le), m = v.getBigUint64(p + (le ? 0 : 2), le);
    const sign = e & 0x8000 ? -1 : 1, exp = e & 0x7fff;
    if (exp && m < (1n << 63n)) throw new Error('Unknown extended float layout.');
    if (exp === 0x7fff) o[i] = m === (1n << 63n) ? sign * Infinity : NaN;
    else if (exp < 16383 - 1075) o[i] = sign * 0;
    else if (exp < 16383 - 1022) {
      // Round once, directly to multiples of 2^-1074. Converting m to Number first can round twice.
      const shift = BigInt(16383 - exp + 63 - 1074), units = m >> shift;
      const rest = m - (units << shift), half = 1n << (shift - 1n);
      const up = rest > half || (rest === half && (units & 1n) !== 0n);
      o[i] = sign * Number(up ? units + 1n : units) * Number.MIN_VALUE;
    } else o[i] = sign * (Number(m) / 2 ** 63) * 2 ** (exp - 16383);
  }
  return o;
}

const say = (d: Type, raw: Json) => d.fields ? 'table' : d.t === 'b' ? 'true or false' : d.t === 'c' ? 'complex numbers' : 'SUa'.includes(d.t) ? 'text' : d.t === 'M' ? 'dates' : NAMES[d.t + d.w] ?? String(raw).replace(/[<>|=]/, '');
export function npy(b: Bytes, path: string): Arr {
  if (b[0] !== 0x93 || ascii(b, 1, 5) !== 'NUMPY') throw new Error('not a NumPy array');
  const r = new Reader(b, true, 6), v = r.u8(); r.u8();
  const n = v === 1 ? r.u16() : r.u32();
  if (n > 1024 * 1024) throw new Error('NumPy header too large.');
  const h = python(r.text(n)) as { descr: Json; fortran_order: boolean; shape: number[] }, d = dtype(h.descr), at = r.pos;
  const shape = h.shape, total = elements(shape), f = !!h.fortran_order && shape.length > 1;
  if (d.t === 'O') throw new Error('Holds Python objects, which only Python can read.');
  if (total > Math.floor(r.left / d.w)) throw new Error('The numbers are missing.');
  const size = total * d.w, end = at + size, slow = f ? shape[shape.length - 1] : shape[0] ?? 1, per = slow ? total / slow : 0;
  const arr: Arr = { path, shape, f, type: say(d, h.descr), size, load(a, e) {
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(e) || a < 0 || e < a) throw new Error('bad slice');
    const k = Math.max(0, Math.min(e, slow) - a) * per;
    return decode(b.subarray(at + a * per * d.w, end), d, k, String(h.descr));
  } };
  // Arrays taken out of a larger file carry their axes and units after the numbers.
  if (b.length > end + 12 && ascii(b, end, 4) === 'AXES') { const m = JSON.parse(new Reader(b, true, end + 8).text(new Reader(b, true, end + 4).u32())) as { label?: string; unit?: string; dims?: string[]; kind?: Arr['kind']; up?: boolean; axes?: ({ name: string; unit?: string; n: number } | null)[] }; let p = end + 8 + new Reader(b, true, end + 4).u32(); const ax = (m.axes ?? []).map(x => { if (!x) return null; const o: Axis = { name: x.name, unit: x.unit }; if (x.n) { o.at = nums(b.subarray(p, p += x.n * 8), 'f8') as Float64Array; } return o; }); Object.assign(arr, { label: m.label, unit: m.unit, dims: m.dims, kind: m.kind, up: m.up, axes: () => ax }); }
  return arr;
}
const CODE = new Map<unknown, string>([[Int8Array, '|i1'], [Uint8Array, '|u1'], [Int16Array, '<i2'], [Uint16Array, '<u2'], [Int32Array, '<i4'], [Uint32Array, '<u4'], [Float32Array, '<f4'], [Float64Array, '<f8'], [BigInt64Array, '<i8'], [BigUint64Array, '<u8']]);
const raw = (a: Nums) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
function field(d: Data): [string, Bytes, number] {
  if (d.k === 'num') { const c = CODE.get(d.a.constructor)!; if (d.cx) return [`<c${d.a.BYTES_PER_ELEMENT * 2}`, raw(d.a instanceof Float32Array ? d.a : Float64Array.from(d.a as Float64Array)), (d.a instanceof Float32Array ? 4 : 8) * 2]; return [d.bool ? '|b1' : c, raw(d.a), d.a.BYTES_PER_ELEMENT]; }
  const s = d.k === 'text' ? d.a : d.k === 'any' ? d.a.map(x => typeof x === 'string' ? x : JSON.stringify(x)) : [], e = new TextEncoder(), bs = s.map(x => e.encode(x).subarray(0, 500)), w = Math.max(1, ...bs.map(x => x.length)), o = new Uint8Array(bound(w * s.length)); bs.forEach((x, i) => o.set(x, i * w)); return [`|S${w}`, o, w];
}
/** Writes an array as a NumPy file, so what is inside a larger file opens on its own. */
export function toNpy(d: Data, shape: number[], f: boolean, more?: { label?: string; unit?: string; dims?: (string | undefined)[]; kind?: string; up?: boolean; axes?: (Axis | null)[] }): Uint8Array {
  let descr: string, body: Bytes;
  if (d.k === 'cols') { const fs = d.cols.filter(c => c.data.k !== 'cols').map(c => { const [t, b, w] = field(c.data), n = Math.max(1, Math.round(len(c.data) / Math.max(1, d.n))); return { name: c.name, t, b, w: w * n, n }; }), w = fs.reduce((a, x) => a + x.w, 0), o = new Uint8Array(bound(w * d.n)); let at = 0; for (const x of fs) { for (let i = 0; i < d.n; i++) o.set(x.b.subarray(i * x.w, (i + 1) * x.w), i * w + at); at += x.w; } body = o; descr = `[${fs.map(x => `(${JSON.stringify(x.name)}, '${x.t}'${x.n > 1 ? `, (${x.n},)` : ''})`).join(', ')}]`; }
  else { const [t, b] = field(d); descr = `'${t}'`; body = b; }
  let h = `{'descr': ${descr}, 'fortran_order': ${f ? 'True' : 'False'}, 'shape': (${shape.join(', ')}${shape.length === 1 ? ',' : ''}), }`; const e = new TextEncoder(), hn = e.encode(h).length, padn = 63 - (12 + hn) % 64; h += ' '.repeat(padn) + '\n'; const hb = e.encode(h), top = new Uint8Array(12); top.set([0x93, 78, 85, 77, 80, 89, 3, 0]); new DataView(top.buffer).setUint32(8, hb.length, true);
  if (!more) return concat([top, hb, body]); const ax = more.axes ?? [], m = e.encode(JSON.stringify({ ...more, axes: ax.map(x => x && { name: x.name, unit: x.unit, n: x.at?.length ?? 0 }) })), t = new Uint8Array(8); t.set([65, 88, 69, 83]); new DataView(t.buffer).setUint32(4, m.length, true);
  return concat([top, hb, body, t, m, ...ax.filter(x => x?.at).map(x => raw(Float64Array.from(x!.at!)))]);
}

export async function npz(b: Bytes): Promise<Tree> {
  const z = new Zip(b), arrays: Arr[] = [], facts: Tree['facts'] = {}; let lost = 0;
  for (const e of z.list()) { if (e.dir || !e.path.endsWith('.npy')) continue; try { arrays.push(npy(await z.read(e.path), e.path.slice(0, -4))); } catch { lost++; } }
  if (!arrays.length) throw new Error('No arrays inside.'); if (lost) facts['Not shown'] = `${lost} unreadable array${lost === 1 ? '' : 's'}`;
  return { arrays: sparse(arrays), facts };
}
/** SciPy keeps a mostly empty matrix as three lists. Put it back together when it fits. */
function sparse(all: Arr[]): Arr[] {
  const g = (n: string) => all.find(a => a.path === n), fmt = g('format'), sh = g('shape'), ptr = g('indptr'), ix = g('indices'), row = g('row'), col = g('col'), data = g('data'); if (!sh || !data || !((ptr && ix) || (row && col))) return all;
  const num = (a: Arr) => (a.load(0, a.shape[0] ?? 1) as Extract<Data, { k: 'num' }>).a, [h, w] = [...num(sh)].map(Number); if (!(h * w <= 25e6) || !fmt) return all; const kind = (fmt.load(0, 1) as { a: string[] }).a[0]; if (!['csr', 'csc', 'coo'].includes(kind)) return all;
  const out = new Float32Array(h * w), v = num(data), set = (r: number, c: number, x: number) => { if (r >= 0 && c >= 0 && r < h && c < w) out[r * w + c] += x; };
  if (kind === 'coo') { const r = num(row!), c = num(col!); for (let i = 0; i < v.length; i++) set(Number(r[i]), Number(c[i]), Number(v[i])); } else { const p = num(ptr!), j = num(ix!); for (let i = 0; i + 1 < p.length; i++) for (let k = Number(p[i]); k < Math.min(v.length, Number(p[i + 1])); k++) kind === 'csr' ? set(i, Number(j[k]), Number(v[k])) : set(Number(j[k]), i, Number(v[k])); }
  return [{ path: 'matrix', shape: [h, w], type: data.type, size: data.size, kind: 'image', load: (a, b) => ({ k: 'num', a: out.slice(a * w, b * w) }) }, ...all.map(a => ({ ...a, kind: 'aside' as const }))];
}
