// ROOT, the files of particle physics. They carry the description of their own classes, so one general reader can follow it.
import { concat, Reader } from '../../core/bytes.ts';
import type { Bytes, Json } from '../../core/types.ts';
import { lz4, ready, zlib, zstd } from './codecs.ts';
import { bound, count, NAMES, nums, narrow, type Arr, type Attrs, type Axis, type Data, type Tree } from './model.ts';

type Any = { [k: string]: unknown; $?: string };
interface Elem { name: string; type: number; len: number; tname: string; title: string; kind: string; counter?: string; stl?: number; ctype?: number; base?: number }
interface Key { cls: string; name: string; title: string; at: number; n: number; head: number; size: number; cycle: number; path: string }
const BASIC: Record<number, string> = { 1: 'i1', 2: 'i2', 3: 'i4', 4: 'i8', 5: 'f4', 6: 'i4', 8: 'f8', 11: 'u1', 12: 'u2', 13: 'u4', 14: 'u8', 15: 'u4', 16: 'i8', 17: 'u8', 18: 'u1' }, ARR: Record<string, string> = { TArrayC: 'i1', TArrayS: 'i2', TArrayI: 'i4', TArrayL: 'i8', TArrayL64: 'i8', TArrayF: 'f4', TArrayD: 'f8' };
const VEC: Record<string, string> = { char: 'i1', bool: 'u1', short: 'i2', int: 'i4', float: 'f4', double: 'f8', long: 'i8', Long64_t: 'i8', 'unsigned char': 'u1', 'unsigned short': 'u2', 'unsigned int': 'u4', 'unsigned long': 'u8', Float_t: 'f4', Double_t: 'f8', Int_t: 'i4' };

class Buf {
  r: Reader; refs = new Map<number, unknown>(); f: File; shift: number;
  constructor(f: File, b: Bytes, shift: number) { this.f = f; this.r = new Reader(b, false); this.shift = shift; }
  get at() { return this.r.pos + this.shift; }
  str() { let n = this.r.u8(); if (n === 255) n = this.r.i32(); return this.r.text(Math.max(0, n)); }
  /** Version, and where the object ends when it says so. */
  ver() { const r = this.r, p = r.pos, a = r.u32(); if (a & 0x40000000) { const end = p + 4 + (a & 0x3fffffff), v = r.u16(); if (!v) r.skip(4); return { v, end }; } r.seek(p); return { v: r.u16(), end: -1 }; }
  tobject() { const r = this.r, v = r.u16(); if (v & 0x4000) r.skip(4); r.skip(4); const bits = r.u32(); if (bits & 16) r.skip(2); return bits; }
  named(): { name: string; title: string } { const h = this.ver(); this.tobject(); const o = { name: this.str(), title: this.str() }; if (h.end > 0) this.r.seek(h.end); return o; }
  any(depth = 0): unknown {
    const r = this.r, beg = this.at, p0 = r.pos, n = r.u32(); let tag = n, start = 0, counted = false; if (n & 0x40000000 && n !== 0xffffffff) { counted = true; start = this.at; tag = r.u32(); } const end = counted ? p0 + 4 + (n & 0x3fffffff) : -1;
    if (!(tag & 0x80000000)) { if (!tag) return null; const o = this.refs.get(tag); if (o === undefined && end > 0) r.seek(end); return typeof o === 'string' ? null : o ?? null; }
    let cls: string; if (tag === 0xffffffff) { cls = r.cstr(); this.refs.set(counted ? start + 2 : this.refs.size + 1, cls); } else { const c = this.refs.get((tag & 0x7fffffff) >>> 0); if (typeof c !== 'string') { if (end > 0) { r.seek(end); return null; } throw new Error('damaged'); } cls = c; }
    const o: Any = { $: cls }; this.refs.set(counted ? beg + 2 : this.refs.size + 1, o); try { this.object(cls, o, depth + 1); } catch (e) { if (end < 0) throw e; } if (end > 0) r.seek(end); return o;
  }
  list(o: Any, depth: number) { const h = this.ver(); this.tobject(); o.name = this.str(); const n = this.r.i32(), items: unknown[] = []; for (let i = 0; i < n && this.r.left > 0; i++) { items.push(this.any(depth)); this.str(); } o.items = items; if (h.end > 0) this.r.seek(h.end); }
  object(cls: string, o: Any, depth = 0, bare = false): Any {
    if (depth > 60) throw new Error('damaged'); const r = this.r; if (cls === 'TObject') { this.tobject(); return o; } if (cls === 'TNamed') return Object.assign(o, this.named()); if (cls === 'TString') { o.s = this.str(); return o; } if (cls === 'TDatime') { r.skip(4); return o; }
    if (ARR[cls]) { const n = r.i32(), t = ARR[cls]; o.a = nums(r.bytes(n * +t[1]), t, false); return o; }
    if (cls === 'TList' || cls === 'THashList' || cls === 'TSortedList') { this.list(o, depth); return o; }
    if (cls === 'TObjArray') { const h = this.ver(); if (h.v > 2) this.tobject(); if (h.v > 1) o.name = this.str(); const n = r.i32(); r.skip(4); const items: unknown[] = []; for (let i = 0; i < n && r.left > 0; i++) items.push(this.any(depth)); o.items = items; if (h.end > 0) r.seek(h.end); return o; }
    if (cls === 'TBasket') throw new Error('held elsewhere'); const h = this.ver(), vs = this.f.classes.get(cls); void bare; if (!vs) { if (h.end < 0) throw new Error(`no description of ${cls}`); r.seek(h.end); return o; }
    const es = vs.get(h.v) ?? [...vs.values()].pop()!; try { for (const e of es) this.member(e, o, depth); } catch (x) { if (h.end < 0) throw x; } if (h.end > 0) r.seek(h.end); return o;
  }
  private num(t: number, n: number, title: string): ArrayLike<number | bigint> | null {
    const r = this.r; if (BASIC[t]) return nums(r.bytes(n * +BASIC[t][1]), BASIC[t], false); if (t !== 9 && t !== 19) return null; const m = /\[([^,\]]+),([^,\]]+)(?:,(\d+))?\]/.exec(title), pi = (s: string) => { const x = s.replace(/twopi|2pi|2\*pi/i, String(2 * Math.PI)).replace(/pi/i, String(Math.PI)).split('/'); return +x[0] / (x[1] ? +x[1] : 1); }, o = new Float64Array(n);
    const lo = m ? pi(m[1]) : 0, hi = m ? pi(m[2]) : 0, bits = m?.[3] ? +m[3] : 32; if (m && lo !== hi) { const k = (bits < 32 ? 2 ** bits : 0xffffffff) / (hi - lo); for (let i = 0; i < n; i++) o[i] = r.u32() / k + lo; return o; } const nb = m?.[3] ? +m[3] : t === 19 ? 12 : 0; if (!nb) return nums(r.bytes(n * 4), 'f4', false) as Float32Array; for (let i = 0; i < n; i++) { const e = r.u8(), f = r.u16(), v = new DataView(new ArrayBuffer(4)); v.setUint32(0, (e << 23) | ((f & (2 ** (nb + 1) - 1)) << (23 - nb))); o[i] = v.getFloat32(0) * (f >> (nb + 1) & 1 ? -1 : 1); } return o;
  }
  private member(e: Elem, o: Any, depth: number) {
    const r = this.r, t = e.type; if (e.kind === 'TStreamerBase' || t === 0) { if (e.name === 'TObject') { o.bits = this.tobject(); return; } if (e.name === 'TNamed') { Object.assign(o, this.named()); return; } this.object(e.name, o, depth + 1); return; }
    if (t < 20 && t !== 7) { const a = this.num(t, 1, e.title); if (a) { const v = a[0]; o[e.name] = typeof v === 'bigint' ? Number(v) : v; return; } } if (t === 7) { const n = r.i32(); o[e.name] = r.text(Math.max(0, n)); return; }
    if (t > 20 && t < 40) { o[e.name] = this.num(t - 20, e.len, e.title); return; } if (t > 40 && t < 60) { const n = Number(o[e.counter ?? ''] ?? 0) * Math.max(1, e.len), f = r.u8(); if (f || n) { if (n > r.left) throw new Error('damaged'); o[e.name] = f ? this.num(t - 40, n, e.title) : null; } return; }
    const cls = e.tname.replace(/\*+$/, '').trim(); if (t === 65) { o[e.name] = this.str(); return; } if (t === 66) { o[e.name] = this.tobject(); return; } if (t === 67) { o[e.name] = this.named(); return; } if (t === 61 || t === 62 || t === 63 || t === 68) { o[e.name] = this.object(cls, { $: cls }, depth + 1); return; } if (t === 64 || t === 69) { o[e.name] = this.any(depth + 1); return; }
    if (t > 80 && t < 90 && (t === 81 || t === 82)) { o[e.name] = Array.from({ length: e.len }, () => this.object(cls, { $: cls }, depth + 1)); return; } if (t === 84 || t === 89) { o[e.name] = Array.from({ length: e.len }, () => this.any(depth + 1)); return; }
    if (t === 365 || (t === 500 && cls === 'string') || (t === 300 && e.stl === 365)) { if (cls === 'string' || cls === 'std::string') { const h = this.ver(); o[e.name] = this.str(); if (h.end > 0) r.seek(h.end); return; } }
    const h = this.ver(); if (h.end < 0) throw new Error('cannot go on'); const v = /^vector<([\w ]+)>$/.exec(cls); if (v && VEC[v[1]]) { const n = r.i32(); if (n >= 0 && n * +VEC[v[1]][1] <= r.left) o[e.name] = nums(r.bytes(n * +VEC[v[1]][1]), VEC[v[1]], false); } r.seek(h.end);
  }
}
export class File {
  b: Bytes; classes = new Map<string, Map<number, Elem[]>>(); keys: Key[] = []; dirs: string[] = [];
  constructor(b: Bytes) { this.b = b; }
  private key(at: number, path = ''): Key & { next: number } { const r = new Reader(this.b, false, at), n = r.i32(), v = r.i16(), size = r.i32(); r.skip(4); const head = r.i16(), cycle = r.i16(), seek = v > 1000 ? r.i64() : r.i32(); r.skip(v > 1000 ? 8 : 4); const s = () => { let k = r.u8(); if (k === 255) k = r.i32(); return r.text(k); }; const cls = s(), name = s(), title = s(); return { cls, name, title, at: seek, n, head, size, cycle, path, next: r.pos }; }
  unpack(d: Bytes, size: number): Bytes {
    if (d.length >= size) return d.subarray(0, size); bound(size); const o = new Uint8Array(size); let p = 0, q = 0; while (p + 9 <= d.length && q < size) { const t = String.fromCharCode(d[p], d[p + 1]), c = d[p + 3] | d[p + 4] << 8 | d[p + 5] << 16, u = d[p + 6] | d[p + 7] << 8 | d[p + 8] << 16, x = d.subarray(p + 9, p + 9 + c); if (q + u > size) throw new Error('damaged'); if (t === 'ZL') o.set(zlib(x, u), q); else if (t === 'L4') o.set(lz4(x.subarray(8), u), q); else if (t === 'ZS') o.set(zstd(x, u), q); else throw new Error(t === 'XZ' ? 'Packed with LZMA, which is not supported yet.' : 'Packed in an unusual way.'); p += 9 + c; q += u; } if (q < size) throw new Error('damaged'); return o;
  }
  data(k: { at: number; n: number; head: number; size: number }) { return this.unpack(this.b.subarray(k.at + k.head, k.at + k.n), k.size); }
  read(k: Key): Any { return new Buf(this, this.data(k), k.head).object(k.cls, { $: k.cls }); }
  basket(at: number) { const k = this.key(at), r = new Reader(this.b, false, k.next); r.skip(2 + 4 + 4); const n = r.i32(), last = r.i32(); return { n, border: last - k.head, d: this.data({ ...k, at }) }; }
  async open() {
    await ready(); const r = new Reader(this.b, false, 4), v = r.i32(), big = v >= 1000000, off = () => big ? r.i64() : r.i32(), begin = r.i32(); off(); off(); r.skip(8); const nn = r.i32(); r.skip(1 + 4); const info = off(); if (new Reader(this.b).str(4) !== 'root') throw new Error('not ROOT');
    if (info > 0) try { const k = this.key(info), b = new Buf(this, this.data({ ...k, at: info }), k.head); this.streamers(b); } catch { /* simple things can still be read */ }
    const seen = new Set<number>(), dir = (at: number, path: string, depth: number) => { if (seen.has(at) || depth > 20) return; seen.add(at); const r = new Reader(this.b, false, at), v = r.i16(); r.skip(8 + 8); const o = () => v > 1000 ? r.i64() : r.i32(); o(); o(); const ks = o(); if (!ks) return; const h = this.key(ks); let p = ks + h.head; const n = new Reader(this.b, false, p).i32(); p += 4; for (let i = 0; i < Math.min(n, 1e5) && p < this.b.length; i++) { const k = this.key(p, path); p = k.next; if (/^TDirectory/.test(k.cls)) { this.dirs.push(path + k.name); dir(k.at + k.head, path + k.name + '/', depth + 1); } else this.keys.push(k); } };
    dir(begin + nn, '', 0); return this;
  }
  private streamers(b: Buf) {
    // The description of a description is fixed, so it is read by hand.
    const r = b.r, el = (): Elem | null => { const beg = b.at, p0 = r.pos, n = r.u32(), end = p0 + 4 + (n & 0x3fffffff), start = b.at, tag = r.u32(); let cls: string; if (tag === 0xffffffff) { cls = r.cstr(); b.refs.set(start + 2, cls); } else if (tag & 0x80000000) cls = String(b.refs.get((tag & 0x7fffffff) >>> 0)); else { r.seek(end); return null; } b.refs.set(beg + 2, {}); const e: Elem = { name: '', type: 0, len: 0, tname: '', title: '', kind: cls }; b.ver(); const h = b.ver(); Object.assign(e, b.named()); e.type = r.i32(); r.skip(4); e.len = r.i32(); r.skip(4 + 20); e.tname = b.str(); if (h.end > 0) r.seek(h.end); if (cls === 'TStreamerBase') e.base = r.i32(); if (cls === 'TStreamerBasicPointer' || cls === 'TStreamerLoop') { r.i32(); e.counter = b.str(); } if (cls === 'TStreamerSTL') { e.stl = r.i32(); e.ctype = r.i32(); } r.seek(end); return e; };
    b.ver(); b.tobject(); b.str(); const n = r.i32();
    for (let i = 0; i < n; i++) {
      const beg = b.at, p0 = r.pos, c = r.u32(), end = p0 + 4 + (c & 0x3fffffff), start = b.at, tag = r.u32(); let cls = ''; if (tag === 0xffffffff) { cls = r.cstr(); b.refs.set(start + 2, cls); } else if (tag & 0x80000000) cls = String(b.refs.get((tag & 0x7fffffff) >>> 0)); b.refs.set(beg + 2, {});
      if (cls === 'TStreamerInfo') { b.ver(); const nm = b.named(); r.skip(4); const v = r.i32(), a0 = b.at, ap = r.pos, ac = r.u32(), as = b.at, at = r.u32(); if (at === 0xffffffff) { b.refs.set(as + 2, r.cstr()); } b.refs.set(a0 + 2, {}); void ap; void ac; b.ver(); b.tobject(); b.str(); const k = r.i32(); r.skip(4); const es: Elem[] = []; for (let j = 0; j < k; j++) { const e = el(); if (e) es.push(e); } let m = this.classes.get(nm.name); if (!m) this.classes.set(nm.name, m = new Map()); m.set(v, es); } r.seek(end); b.str();
    }
  }
}
const N = (v: unknown) => typeof v === 'number' ? v : 0, S = (v: unknown) => typeof v === 'string' ? v : '', tex = (s: string) => s.replace(/#(mu|pi|gamma|eta|phi|theta|sigma|Delta|tau|nu|chi|alpha|beta|psi|Lambda|lambda|rho|Sigma|Omega|omega)/g, (_, g: string) => ({ mu: 'μ', pi: 'π', gamma: 'γ', eta: 'η', phi: 'φ', theta: 'θ', sigma: 'σ', Delta: 'Δ', tau: 'τ', nu: 'ν', chi: 'χ', alpha: 'α', beta: 'β', psi: 'ψ', Lambda: 'Λ', lambda: 'λ', rho: 'ρ', Sigma: 'Σ', Omega: 'Ω', omega: 'ω' })[g]!).replace(/#(?:it|bf|rm|font\[\d+\]|splitline)\{([^}]*)\}/g, '$1').replace(/_\{([^}]*)\}/g, '$1').replace(/\^\{([^}]*)\}/g, (_, x: string) => /^[-+\d]+$/.test(x) ? [...x].map(c => c === '-' ? '⁻' : c === '+' ? '⁺' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[+c]).join('') : x);
const f64 = (v: unknown): Float64Array => v && typeof v === 'object' && 'length' in v ? Float64Array.from(v as ArrayLike<number>, Number) : new Float64Array();
export async function root(b: Bytes): Promise<Tree> {
  const f = await new File(b).open(), arrays: Arr[] = [], other: string[] = [], best = new Map<string, Key>(); for (const k of f.keys) { const p = k.path + k.name, o = best.get(p); if (!o || k.cycle > o.cycle) best.set(p, k); } let lost = '';
  const axis = (a: Any): Axis => { const n = N(a.fNbins), lo = N(a.fXmin), hi = N(a.fXmax), e = f64((a.fXbins as Any)?.a ?? (a.a as unknown)), at = Float64Array.from({ length: n }, (_, i) => e.length === n + 1 ? (e[i] + e[i + 1]) / 2 : lo + (i + .5) * (hi - lo) / n); return { name: tex(S(a.title)) || S(a.name).replace(/axis$/, ''), at }; };
  /** Anything with bins is a histogram and anything with points is a graph, whatever its class is called. */
  const add = (path: string, o: Any, depth = 0): boolean => {
    const cls = S(o.$);
    if (o.fXaxis && o.a) {
      const dim = Math.max(1, N(o.fDimension) || +(/^TH(\d)/.exec(cls)?.[1] ?? (cls === 'TProfile2D' ? 2 : 1))), ax = [axis(o.fXaxis as Any), axis(o.fYaxis as Any), axis(o.fZaxis as Any)].slice(0, dim), raw = f64(o.a), n = ax.map(a => a.at!.length), out = new Float64Array(bound(count(n) * 8) / 8), ent = f64((o.fBinEntries as Any)?.a), nx = n[0] + 2, ny = (n[1] ?? 0) + 2; if (raw.length < n.reduce((a, x) => a * (x + 2), 1)) throw new Error('damaged');
      for (let z = 0, q = 0; z < (n[2] ?? 1); z++) for (let y = 0; y < (n[1] ?? 1); y++) for (let x = 0; x < n[0]; x++, q++) { const p = x + 1 + (dim > 1 ? (y + 1) * nx : 0) + (dim > 2 ? (z + 1) * nx * ny : 0); out[q] = ent.length ? (ent[p] ? raw[p] / ent[p] : 0) : raw[p]; }
      const shape = [...n].reverse(), per = count(shape.slice(1)), yt = tex(S((o.fYaxis as Any)?.title)); arrays.push({ path, shape, type: 'float64', size: out.length * 8, label: (dim === 1 && yt) || tex(S(o.title)) || undefined, attrs: { Title: tex(S(o.title)), Entries: N(o.fEntries) }, kind: dim === 1 ? 'bars' : 'image', up: true, axes: () => [...ax].reverse(), load: (a, e) => ({ k: 'num', a: out.slice(a * per, e * per) }) }); return true;
    }
    if (o.fX && o.fY && N(o.fNpoints)) { const n = N(o.fNpoints), x = f64(o.fX).subarray(0, n), y = f64(o.fY).subarray(0, n); arrays.push({ path, shape: [y.length], type: 'float64', size: n * 16, label: tex(S(o.title)) || undefined, kind: 'line', axes: () => [{ name: 'x', at: x }], load: (a, e) => ({ k: 'num', a: y.slice(a, e) }) }); return true; }
    let any = false; if (depth < 4) for (const l of [o, o.fPrimitives, o.fHists, o.fGraphs] as Any[]) for (const x of (l?.items as Any[] | undefined) ?? []) if (x && typeof x === 'object' && add(`${path}/${S(x.name) || S(x.$)}`, x, depth + 1)) any = true; return any;
  };
  for (const [path, k] of best) {
    try {
      if (/^T(Tree|Ntuple|NtupleD|Chain)$/.test(k.cls)) branches(f, f.read(k), path, arrays); else if (/^T(ProcessID|StreamerInfo)$/.test(k.cls)) continue; else { const o = f.read(k); if (k.cls === 'TObjString') { const s = S(o.fString) || S(o.s); arrays.push({ path, shape: [1], type: 'text', size: k.size, load: () => ({ k: 'text', a: [s] }) }); } else if (ARR[k.cls]) { const a = o.a as Float64Array; arrays.push({ path, shape: [a.length], type: NAMES[ARR[k.cls]], size: a.byteLength, load: (x, y) => ({ k: 'num', a: a.slice(x, y) }) }); } else if (!add(path, o)) other.push(`${path} (${k.cls})`); }
    } catch (e) { lost ||= (e as Error).message; other.push(`${path} (${k.cls})`); }
  }
  if (!arrays.length) { if (!other.length) throw new Error('Nothing inside.'); return { arrays, root: { Contents: other }, facts: { Note: lost || 'Nothing here that can be drawn' } }; } return { arrays, groups: f.dirs, attrs: other.length ? { 'Not shown': other } : {}, main: arrays.find(a => a.kind === 'bars' || a.kind === 'image' || a.kind === 'line')?.path };
}
/** A tree is a table kept column by column, each column cut into packed baskets. */
function branches(f: File, t: Any, path: string, out: Arr[]) {
  const cols: Arr[] = [], total = N(t.fEntries), walk = (bs: unknown, pre: string, depth: number) => {
    for (const x of ((bs as Any)?.items as Any[] | undefined) ?? []) {
      if (!x || depth > 8 || cols.length > 3000) continue; const kids = (x.fBranches as Any)?.items as unknown[] | undefined, name = S(x.name).replace(/\/$/, ''), leaves = ((x.fLeaves as Any)?.items as Any[] | undefined)?.filter(Boolean) ?? []; if (kids?.length) { walk(x.fBranches, pre, depth + 1); continue; } const seeks = f64(x.fBasketSeek), first = f64(x.fBasketEntry), nb = Math.min(seeks.length, N(x.fWriteBasket)), n = N(x.fEntries); if (!leaves.length || !n) continue; const jag = N(x.fEntryOffsetLen) > 0, st = N(x.fStreamerType), vec = /^vector<([\w ]+)>$/.exec(S(x.fClassName));
      const kind = (l: Any): string | null => { const u = !!l.fIsUnsigned; switch (l.$) { case 'TLeafF': return 'f4'; case 'TLeafD': return 'f8'; case 'TLeafI': return u ? 'u4' : 'i4'; case 'TLeafS': return u ? 'u2' : 'i2'; case 'TLeafB': return u ? 'u1' : 'i1'; case 'TLeafL': case 'TLeafG': return u ? 'u8' : 'i8'; case 'TLeafO': return 'b1'; case 'TLeafC': return 'text'; case 'TLeafElement': { const s = st % 20; return vec && VEC[vec[1]] ? VEC[vec[1]] : st > 0 && st < 60 && BASIC[s] ? (s === 18 ? 'b1' : BASIC[s]) : null; } default: return null; } };
      const l = leaves.map(l => ({ name: S(l.name), t: kind(l), n: Math.max(1, N(l.fLen)) })); if (l.some(q => !q.t)) continue; const w = l.reduce((a, q) => a + (q.t === 'text' ? 0 : +q.t![1]) * q.n, 0), short = pre + name.replace(/^.*\.(?=[^.]*$)/, m => m), p = `${path}/${short.replace(/\//g, '\u2215')}`, memo = new Map<number, ReturnType<File['basket']>>(), basket = (i: number) => { let k = memo.get(i); if (!k) { if (!seeks[i]) throw new Error('The numbers are missing.'); k = f.basket(seeks[i]); if (memo.size > 40) memo.clear(); memo.set(i, k); } return k; };
      if (!jag && !vec) { const get = (a: number, e: number): Data => { const parts: Bytes[] = []; for (let i = 0; i < nb; i++) { const s = first[i], z = i + 1 < nb ? first[i + 1] : n; if (z <= a || s >= e) continue; const k = basket(i); parts.push(k.d.subarray((Math.max(a, s) - s) * w, (Math.min(e, z) - s) * w)); } const d = concat(parts); if (l.length === 1) return { k: 'num', a: nums(d, l[0].t === 'b1' ? 'u1' : l[0].t!, false), bool: l[0].t === 'b1' }; let o = 0; const m = Math.floor(d.length / w); return { k: 'cols', n: m, cols: l.map(q => { const lw = +q.t![1] * q.n, c = new Uint8Array(m * lw); for (let i = 0; i < m; i++) c.set(d.subarray(i * w + o, i * w + o + lw), i * lw); o += lw; return { name: q.name, data: { k: 'num', a: nums(c, q.t === 'b1' ? 'u1' : q.t!, false) } as Data }; }) }; };
        cols.push({ path: p, shape: l.length === 1 && l[0].n > 1 ? [n, l[0].n] : [n], type: l.length > 1 ? 'table' : l[0].t === 'b1' ? 'true or false' : NAMES[l[0].t!], size: n * w, load: get }); continue; }
      if (l.length > 1) continue; const lt = l[0].t!; cols.push({ path: p, shape: [n], type: lt === 'text' ? 'text' : 'lists', size: N(x.fTotBytes), load: (a, e) => { const o: Json[] = []; for (let i = 0; i < nb; i++) { const s = first[i], z = i + 1 < nb ? first[i + 1] : n; if (z <= a || s >= e) continue; const k = basket(i), r = new Reader(k.d, false, k.border + 4), off = Array.from({ length: z - s }, () => r.left >= 4 ? r.i32() : 0), base = off[0]; for (let j = Math.max(a, s); j < Math.min(e, z); j++) { const x0 = off[j - s] - base, x1 = j + 1 < z ? off[j + 1 - s] - base : k.border; let d = k.d.subarray(x0, x1); if (lt === 'text') { o.push(new Reader(d).text(d.length).slice(d[0] === d.length - 1 ? 1 : 0)); continue; } if (vec) d = d.subarray(10); o.push(Array.from(nums(d, lt === 'b1' ? 'u1' : lt, false) as Float64Array, lt === 'f4' ? narrow : Number)); } } return lt === 'text' ? { k: 'text', a: o as string[] } : { k: 'any', a: o }; } });
    }
  };
  walk(t.fBranches, '', 0); if (!cols.length) throw new Error('no plain columns'); const flat = cols.filter(c => c.type !== 'table' && c.shape.length === 1 && c.shape[0] === total).slice(0, 200); if (flat.length > 1) out.push({ path: `${path}/All`, shape: [total], type: 'table', size: flat.reduce((a, c) => a + c.size, 0), label: S(t.title) || undefined, load: async (a, e) => ({ k: 'cols', n: e - a, cols: await Promise.all(flat.map(async c => ({ name: c.path.slice(path.length + 1), data: await c.load(a, e) }))) }) }); out.push(...cols.map(c => flat.includes(c) ? { ...c, kind: /^(int|uint|float)/.test(c.type) ? 'spread' as const : 'aside' as const } : c));
}
export type { Attrs };
