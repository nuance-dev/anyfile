// MATLAB workspaces: version 4, version 5 to 7, and 7.3 which is HDF5 with habits. Octave's text file ends up in the same shape.
import { ascii, Reader } from '../../core/bytes.ts';
import type { Bytes, Json } from '../../core/types.ts';
import { ready, zlib } from './codecs.ts';
import type { Hdf5, Node } from './hdf5.ts';
import { bound, count, json, len, NAMES, nums, plain, type Arr, type Data, type Nums, type Tree } from './model.ts';

export interface Mat { cls: string; dims: number[]; a?: Nums; im?: Nums; text?: string[]; cells?: Mat[]; fields?: Map<string, Mat[]>; bool?: boolean; note?: string }
export type Vars = Map<string, Mat>;
const CLS = ['', 'cell', 'struct', 'object', 'char', 'sparse', 'double', 'single', 'int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32', 'int64', 'uint64', 'function', 'opaque', 'object'], AS: Record<string, string> = { double: 'f8', single: 'f4', int8: 'i1', uint8: 'u1', int16: 'i2', uint16: 'u2', int32: 'i4', uint32: 'u4', int64: 'i8', uint64: 'u8' };
const MI = ['', 'i1', 'u1', 'i2', 'u2', 'i4', 'u4', 'f4', '', 'f8', '', '', 'i8', 'u8'];
const into = (a: Nums, cls: string): Nums => { const t = AS[cls]; switch (t) { case 'f4': return a instanceof Float32Array ? a : Float32Array.from(plain(a)); case 'i1': return Int8Array.from(plain(a)); case 'u1': return a instanceof Uint8Array ? a : Uint8Array.from(plain(a)); case 'i2': return Int16Array.from(plain(a)); case 'u2': return Uint16Array.from(plain(a)); case 'i4': return Int32Array.from(plain(a)); case 'u4': return Uint32Array.from(plain(a)); default: return a; } };
const rows = (s: string[], h: number, w: number) => Array.from({ length: h }, (_, y) => { let o = ''; for (let x = 0; x < w; x++) o += s[x * h + y] ?? ''; return h === 1 ? o : o.trimEnd(); });
function dense(d: number[], ir: ArrayLike<number>, jc: ArrayLike<number>, v: Nums): Float64Array | null { const [h, w] = d; if (h * w > 25e6) return null; const o = new Float64Array(h * w); for (let c = 0; c + 1 < jc.length && c < w; c++) for (let k = jc[c]; k < Math.min(jc[c + 1], v.length); k++) if (ir[k] < h) o[c * h + ir[k]] = Number(v[k]); return o; }

export async function mat5(b: Bytes): Promise<Vars> {
  await ready(); const le = b[126] === 73, r = new Reader(b, le, 128), out: Vars = new Map();
  const tag = (r: Reader) => { const a = r.u32(); if (a >>> 16) return { t: a & 0xffff, n: a >>> 16, at: r.pos, next: r.pos + 4 }; const n = r.u32(); return { t: a, n, at: r.pos, next: r.pos + Math.ceil(n / 8) * 8 }; };
  const part = (r: Reader): { t: number; b: Bytes } => { const h = tag(r); r.seek(h.at); const x = r.bytes(Math.min(h.n, r.left)); r.seek(h.next); return { t: h.t, b: x }; }, num = (p: { t: number; b: Bytes }) => { if (!MI[p.t]) { if (!p.b.length) return new Float64Array(); if (p.t >= 16 && p.t <= 18) return nums(p.b, p.t === 17 ? 'u2' : 'u1', le); throw new Error('damaged'); } return nums(p.b, MI[p.t], le); };
  const matrix = (r: Reader, end: number, depth: number): [string, Mat] => {
    if (depth > 60) throw new Error('damaged'); const none: [string, Mat] = ['', { cls: 'double', dims: [0, 0], a: new Float64Array() }]; if (r.pos >= end) return none; const f = num(part(r)), cls = CLS[Number(f[0]) & 255] ?? '?', flags = Number(f[0]) >> 8;
    if (cls === 'opaque') { const nm = ascii(part(r).b), kind = ascii(part(r).b), type = ascii(part(r).b); return [nm, { cls: type || kind, dims: [1, 1], note: `${type || 'object'}, which only MATLAB can read` }]; }
    const dims = [...num(part(r))].map(Number), name = ascii(part(r).b), n = count(dims); if (!(n >= 0) || dims.some(d => d < 0)) throw new Error('damaged'); const m: Mat = { cls, dims, bool: !!(flags & 2) };
    const sub = () => { const h = tag(r); if (h.t !== 14) throw new Error('damaged'); r.seek(h.at); const x = matrix(r, Math.min(h.at + h.n, r.b.length), depth + 1)[1]; r.seek(h.next); return x; };
    if (cls === 'cell') { m.cells = []; for (let i = 0; i < n && r.pos < end; i++) m.cells.push(sub()); }
    else if (cls === 'struct' || cls === 'object') { if (Number(f[0] as number) && (Number(f[0]) & 255) === 3) m.note = ascii(part(r).b); const w = Number(num(part(r))[0]), names = part(r).b, k = w ? Math.floor(names.length / w) : 0, keys = Array.from({ length: k }, (_, i) => new Reader(names, true, i * w).text(w)); m.fields = new Map(keys.map(x => [x, []])); for (let i = 0; i < n && k && r.pos < end; i++) for (const x of keys) m.fields.get(x)!.push(sub()); }
    else if (cls === 'char') { if (r.pos < end) { const p = part(r), s = p.t === 16 || p.t === 1 || p.t === 2 ? [...new TextDecoder().decode(p.b)] : p.t === 18 ? [...new TextDecoder(le ? 'utf-32le' : 'utf-16le').decode(p.b)] : [...new TextDecoder(le ? 'utf-16le' : 'utf-16be').decode(p.b)]; m.text = rows(s, dims[0] ?? 0, dims[1] ?? 0); } else m.text = []; }
    else if (cls === 'sparse') { const ir = num(part(r)), jc = num(part(r)), v = num(part(r)), d = dense(dims, plain(ir), plain(jc), v); if (d) m.a = d; else m.note = `mostly empty, ${v.length} values`; }
    else if (cls === 'function') { try { const x = sub(); m.text = [x.fields?.get('function_handle')?.[0].text?.[0] ?? 'function']; } catch { m.text = ['function']; } }
    else if (AS[cls]) { m.a = into(num(part(r)), cls); if (flags & 8 && r.pos < end) m.im = into(num(part(r)), cls); } else m.note = cls;
    return [name, m];
  };
  while (r.left >= 8) {
    const h = tag(r); if (h.t === 15) { try { const d = zlib(b.subarray(h.at, h.at + h.n)), q = new Reader(d, le), t = tag(q); if (t.t === 14) { const [n, m] = matrix(q, Math.min(t.at + t.n, d.length), 0); if (n) out.set(n, m); } } catch (e) { if (!out.size && h.at + h.n >= b.length) throw e; } r.seek(h.at + h.n); }
    else if (h.t === 14) { r.seek(h.at); const [n, m] = matrix(r, Math.min(h.at + h.n, b.length), 0); if (n) out.set(n, m); r.seek(h.next); } else if (!h.t && !h.n) break; else r.seek(h.next);
  }
  return out;
}
export function is4(h: Bytes): boolean | null { if (h.length < 21) return null; const v = new DataView(h.buffer, h.byteOffset, h.byteLength); for (const le of [true, false]) { const t = v.getInt32(0, le), m = v.getInt32(4, le), n = v.getInt32(8, le), i = v.getInt32(12, le), l = v.getInt32(16, le); if (t >= 0 && t < 5000 && t % 10 < 3 && Math.floor(t / 10) % 10 < 6 && Math.floor(t / 100) % 10 === 0 && (Math.floor(t / 1000) === (le ? 0 : 1) || t > 1999) && (t || h[20] > 32) && m >= 0 && n >= 0 && m < 1e8 && n < 1e8 && i >= 0 && i < 2 && l > 0 && l < 65 && 20 + l <= h.length && h[20 + l - 1] === 0 && /^[A-Za-z]\w*$/.test(ascii(h, 20, l - 1))) return le; } return null; }
export function mat4(b: Bytes): Vars {
  const le = is4(b); if (le === null) throw new Error('not MATLAB 4'); const r = new Reader(b, le), out: Vars = new Map(), W = ['f8', 'f4', 'i4', 'i2', 'u2', 'u1'];
  while (r.left >= 20) { const t = r.i32(), h = r.i32(), w = r.i32(), im = r.i32(), nl = r.i32(), ty = W[Math.floor(t / 10) % 10], kind = t % 10; if (!ty || h < 0 || w < 0 || nl < 1 || nl > 1000) break; const name = r.text(nl), n = h * w, k = n * +ty[1]; if (r.left < k) { if (!out.size) throw new Error('The numbers are missing.'); break; } const a = nums(r.bytes(k), ty, le), i2 = im && r.left >= k ? nums(r.bytes(k), ty, le) : undefined;
    if (kind === 1) out.set(name, { cls: 'char', dims: [h, w], text: rows(Array.from(a as Float64Array, c => String.fromCharCode(c)), h, w) }); else if (kind === 2 && h > 0 && w >= 3) { const v = plain(a), col = (c: number) => v.subarray(c * h, (c + 1) * h - 1), sh = [v[h - 1], v[2 * h - 1]], ok = sh[0] > 0 && sh[1] > 0 && sh[0] * sh[1] <= 25e6, m: Mat = { cls: 'sparse', dims: sh }; if (ok) { const o = new Float64Array(sh[0] * sh[1]), y = col(0), x = col(1), z = col(2); for (let i = 0; i < h - 1; i++) o[(x[i] - 1) * sh[0] + y[i] - 1] = z[i]; m.a = o; } out.set(name, m); } else out.set(name, { cls: 'double', dims: [h, w], a, im: i2 }); }
  return out;
}
/** 7.3: every struct is a group, every cell a list of references into #refs#. */
export function mat73(h: Hdf5): Vars {
  const kids = new Map<string, Node[]>(); for (const n of h.nodes.values()) if (n.path) { const p = n.path.slice(0, n.path.lastIndexOf('/')); (kids.get(p) ?? kids.set(p, []).get(p)!).push(n); } let budget = 2e5;
  const get = (n: Node, d = 0): Mat => {
    const cls = String(n.attrs.MATLAB_class ?? (n.group ? 'struct' : 'double')); if (budget-- < 0 || d > 40) return { cls, dims: [1, 1], note: 'more' };
    if (n.group) { if (n.attrs.MATLAB_sparse !== undefined) { const g = (k: string) => { const x = h.nodes.get(`${n.path}/${k}`); return x ? (x.load!(0, x.dims![0] ?? 1) as { a: Nums }).a : new Float64Array(); }, jc = plain(g('jc')), d = [Number(n.attrs.MATLAB_sparse), Math.max(0, jc.length - 1)]; return { cls: 'sparse', dims: d, a: dense(d, plain(g('ir')), jc, g('data')) ?? undefined }; }
      const list = kids.get(n.path) ?? [], arr = list.length && list.every(k => !k.group && k.type?.c === 7 && k.attrs.MATLAB_class === undefined); const fields = new Map(list.map(k => [k.path.slice(n.path.length + 1), arr ? refs(k, d) : [get(k, d + 1)]] as [string, Mat[]])); return { cls: 'struct', dims: arr ? [...list[0].dims!].reverse() : [1, 1], fields }; }
    const dims = [...n.dims!].reverse(), slow = n.dims![0] ?? 1; if (dims.length === 1) dims.push(1); if (n.attrs.MATLAB_empty) return { cls, dims: [0, 0], a: cls === 'cell' || cls === 'char' ? undefined : new Float64Array(), text: cls === 'char' ? [] : undefined }; if (cls === 'cell') return { cls, dims, cells: refs(n, d) };
    if (n.type?.c === 7) return { cls, dims, note: 'links' }; if (!AS[cls] && !['char', 'logical'].includes(cls)) return { cls, dims, note: `${cls}, which only MATLAB can read` }; bound(count(dims) * (n.type?.w ?? 8)); const v = n.load!(0, slow);
    if (cls === 'char' && v.k === 'num') return { cls, dims, text: rows(Array.from(plain(v.a) as Float64Array, c => String.fromCharCode(c)), dims[0], dims[1]) }; if (v.k !== 'num') return { cls, dims, text: v.k === 'text' ? v.a : undefined };
    if (v.cx) { const k = v.a.length / 2, re = new Float64Array(k), im = new Float64Array(k); for (let i = 0; i < k; i++) { re[i] = Number(v.a[i * 2]); im[i] = Number(v.a[i * 2 + 1]); } return { cls, dims, a: re, im }; } return { cls, dims, a: v.a, bool: cls === 'logical' };
  };
  const refs = (n: Node, d: number): Mat[] => { const v = n.load!(0, n.dims![0] ?? 1); return v.k === 'text' ? v.a.map(p => { const x = h.nodes.get(p === '/' ? '' : p); return x ? get(x, d + 1) : { cls: '?', dims: [0, 0] }; }) : []; };
  return new Map((kids.get('') ?? []).filter(n => !/^\/#/.test(n.path)).map(n => [n.path.slice(1), get(n)]));
}
/** Octave's own text file. */
export function octave(s: string): Vars {
  const l = s.split(/\r?\n/), out: Vars = new Map(); let i = 0; const head = (k: string) => { const m = new RegExp(`^#\\s*${k}:\\s*(.*)$`).exec(l[i] ?? ''); if (m) { i++; return m[1]; } return null; }, skip = () => { while (i < l.length && !l[i].trim()) i++; };
  const N = (x: string) => /^NA$/.test(x) ? NaN : /^-?Inf$/i.test(x) ? (x[0] === '-' ? -Infinity : Infinity) : +x, row = () => (l[i++] ?? '').trim().split(/\s+/).filter(Boolean), cx = (x: string) => x.slice(1, -1).split(',').map(N);
  const read = (d: number): Mat => {
    const type = head('type') ?? ''; if (d > 40) throw new Error('damaged'); const t = type.replace(/^global /, ''), isC = /^complex/.test(t);
    if (/scalar struct/.test(t)) { let nd = head('ndims'); if (nd !== null) i++; const n = +(head('length') ?? 0), fields = new Map<string, Mat[]>(); for (let k = 0; k < n && i < l.length; k++) { skip(); const nm = head('name') ?? ''; fields.set(nm, [read(d + 1)]); } return { cls: 'struct', dims: [1, 1], fields }; }
    if (/struct/.test(t)) { let dims = [1, 1]; if (head('ndims') !== null) dims = row().map(Number); const n = +(head('length') ?? 0), fields = new Map<string, Mat[]>(); for (let k = 0; k < n && i < l.length; k++) { skip(); const nm = head('name') ?? '', c = read(d + 1); fields.set(nm, c.cells ?? [c]); } return { cls: 'struct', dims, fields }; }
    if (t === 'cell') { let dims: number[]; if (head('ndims') !== null) dims = row().map(Number); else dims = [+(head('rows') ?? 0), +(head('columns') ?? 0)]; const cells: Mat[] = [], n = count(dims); while (cells.length < n && i < l.length) { skip(); if (head('name') === null) { i++; continue; } cells.push(read(d + 1)); } return { cls: 'cell', dims, cells }; }
    if (/string/.test(t)) { if (/^sq_/.test(t)) void 0; const n = +(head('elements') ?? 1), text: string[] = []; for (let k = 0; k < n; k++) { let m = +(head('length') ?? 0), q = m ? l[i++] ?? '' : ''; if (!m && l[i] === '') i++; while (q.length < m && i < l.length) q += '\n' + l[i++]; text.push(q); } return { cls: 'char', dims: [n, Math.max(0, ...text.map(x => x.length))], text }; }
    if (/range/.test(t)) { i++; const [a, b, c] = row().map(N), n = Math.max(0, Math.floor((b - a) / c * (1 + 1e-12)) + 1); bound(n * 8); return { cls: 'double', dims: [1, n], a: Float64Array.from({ length: n }, (_, k) => a + k * c) }; }
    if (/sparse/.test(t)) { const nz = +(head('nnz') ?? 0), h = +(head('rows') ?? 0), w = +(head('columns') ?? 0); if (h * w > 25e6) return { cls: 'sparse', dims: [h, w], note: `${nz} values` }; const a = new Float64Array(h * w); for (let k = 0; k < nz; k++) { const [y, x, v] = row(); a[(+x - 1) * h + +y - 1] = isC ? cx(v)[0] : N(v); } return { cls: 'sparse', dims: [h, w], a }; }
    if (/scalar|^bool$/.test(t)) { const x = row()[0] ?? '0'; if (isC) { const [a, b] = cx(x); return { cls: 'double', dims: [1, 1], a: Float64Array.of(a), im: Float64Array.of(b) }; } return { cls: 'double', dims: [1, 1], a: Float64Array.of(N(x)), bool: t === 'bool' }; }
    if (/matrix/.test(t)) { if (head('ndims') !== null) { const dims = row().map(Number), n = count(dims); bound(n * 8); const a = new Float64Array(n), im = isC ? new Float64Array(n) : undefined; for (let k = 0; k < n && i < l.length;) for (const x of row()) { if (k >= n) break; if (isC) [a[k], im![k]] = cx(x); else a[k] = N(x); k++; } return { cls: 'double', dims, a, im, bool: /bool/.test(t) }; } const h = +(head('rows') ?? 0), w = +(head('columns') ?? 0); if (h > l.length) throw new Error('damaged'); bound(h * w * 8); const a = new Float64Array(h * w), im = isC ? new Float64Array(h * w) : undefined; for (let y = 0; y < h; y++) row().forEach((v, x) => { if (x < w) { if (isC) [a[x * h + y], im![x * h + y]] = cx(v); else a[x * h + y] = N(v); } }); return { cls: 'double', dims: [h, w], a, im, bool: /bool/.test(t) }; }
    while (i < l.length && !/^# name:/.test(l[i])) i++; return { cls: t || '?', dims: [1, 1], note: t };
  };
  while (i < l.length) { const n = head('name'); if (n === null) { i++; continue; } out.set(n, read(0)); } if (!out.size) throw new Error('Nothing inside.'); return out;
}

const data = (m: Mat): Data => m.im ? { k: 'num', cx: true, a: (() => { const o = new Float64Array(m.a!.length * 2); for (let i = 0; i < m.a!.length; i++) { o[i * 2] = Number(m.a![i]); o[i * 2 + 1] = Number(m.im![i] ?? 0); } return o; })() } : { k: 'num', a: m.a!, bool: m.bool };
export function value(m: Mat, d = 0): Json {
  if (m.text) return m.text.length === 1 ? m.text[0] : m.text; if (m.note && !m.fields) return m.note; if (d > 30) return '…'; if (m.cells) return m.cells.slice(0, 2000).map(c => value(c, d + 1)); if (m.fields) { const one = (i: number) => Object.fromEntries([...m.fields!].map(([k, v]) => [k, v[i] ? value(v[i], d + 1) : null])), n = count(m.dims); return n === 1 ? one(0) : Array.from({ length: Math.min(n, 2000) }, (_, i) => one(i)); }
  if (!m.a) return `${m.dims.join(' × ')} ${m.cls}`; if (count(m.dims) > 24) return `${m.dims.join(' × ')} ${m.cls}`; const x = json(data(m)); return count(m.dims) ? x : [];
}
/** across: the first axis runs along the picture, as in IDL and Igor, not down it. */
export function vars(v: Vars, facts: Tree['facts'] = {}, across = false, up = false, extra?: (path: string) => Partial<Arr>): Tree {
  const arrays: Arr[] = [], groups: string[] = [], root: { [k: string]: Json } = {};
  const add = (path: string, m: Mat, d: number) => {
    if (arrays.length > 5000 || d > 12) return; if (m.a && count(m.dims)) { const x = data(m), sq = m.dims.length === 2 && (m.dims[0] === 1 || m.dims[1] === 1), shape = sq ? [count(m.dims)] : across ? [...m.dims].reverse() : m.dims, slow = across ? 0 : shape.length - 1, per = count(shape) / Math.max(1, shape[slow]) * (m.im ? 2 : 1), n = Math.min(count(shape), len(x)); if (n < count(shape)) return; const aa = (x as { a: Nums }).a; arrays.push({ path, shape, f: !across && shape.length > 1, up, ...extra?.(path), type: m.im ? 'complex numbers' : m.bool ? 'true or false' : NAMES[AS[m.cls]] ?? 'float64', size: aa.byteLength, load: (a, b) => ({ ...x, a: aa.slice(a * per, b * per) } as Data) }); return; }
    if (m.text) { arrays.push({ path, shape: [m.text.length], type: 'text', size: m.text.reduce((a, s) => a + s.length, 0), load: () => ({ k: 'text', a: m.text! }) }); return; }
    if (m.fields) { const n = count(m.dims); if (n === 1) { groups.push(path); for (const [k, x] of m.fields) if (x[0]) add(`${path}/${k}`, x[0], d + 1); return; } const flat = [...m.fields].filter(([, l]) => l.length === n && l.every(x => (x.a && count(x.dims) === 1) || (x.text && x.text.length < 2) || !count(x.dims))); if (n > 1 && flat.length === m.fields.size) { arrays.push({ path, shape: [n], type: 'table', size: n * flat.length * 8, load: () => ({ k: 'cols', n, cols: flat.map(([name, l]) => ({ name, data: { k: 'any', a: l.map(x => x.text ? x.text[0] ?? '' : x.a?.length ? json(data(x)) : null) } })) }) }); return; } if (n) { groups.push(path); for (let i = 0; i < Math.min(n, 200); i++) for (const [k, l] of m.fields) if (l[i]) add(`${path}/${i + 1}/${k}`, l[i], d + 1); } return; }
    if (m.cells) { const big = m.cells.some(c => c.a && count(c.dims) > 1 || c.cells || c.fields); if (!big && m.cells.length) { const h = m.dims[0], w = m.cells.length / h; arrays.push({ path, shape: h === 1 || w === 1 ? [m.cells.length] : m.dims, f: true, type: 'lists', size: m.cells.length, load: () => ({ k: 'any', a: m.cells!.map(c => value(c)) }) }); return; } groups.push(path); m.cells.slice(0, 1000).forEach((c, i) => add(`${path}/${i + 1}`, c, d + 1)); }
  };
  for (const [k, m] of v) { root[k] = value(m); add(k, m, 0); } return { arrays, groups, root, facts: { Variables: v.size, ...facts } };
}
