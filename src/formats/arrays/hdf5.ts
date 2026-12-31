// HDF5: groups like folders, datasets like files, numbers cut into packed blocks. Written from the published format specification.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Json } from '../../core/types.ts';
import { blosc, bunzip2, lz4, lzf, ready, unbitshuffle, unshuffle, zlib, zstd } from './codecs.ts';
import { bound, count, json, len, NAMES, nums, swap, type Arr, type Attrs, type Data, type Tree } from './model.ts';

export interface Type { c: number; w: number; le: boolean; t?: string; charset?: number; pad?: number; base?: Type; dims?: number[]; fields?: { name: string; at: number; type: Type }[]; names?: Map<string, string>; vstr?: boolean; ref?: number; bits?: [number, number, boolean] }
interface Msg { type: number; flags: number; at: number; size: number }
interface Filter { id: number; cd: number[] }
export interface Node { path: string; at: number; attrs: Attrs; group: boolean; type?: Type; dims?: number[]; msgs: Msg[]; load?: (a: number, b: number) => Data }
const NONE = Number.MAX_SAFE_INTEGER, log2 = (n: number) => Math.round(Math.log2(n)), wide = (n: number) => Math.floor(Math.log2(Math.max(1, n)) / 8) + 1;

export class Hdf5 {
  readonly b: Bytes; r: Reader; base = 0; O = 8; L = 8; root = 0; nodes = new Map<string, Node>(); where = new Map<number, string>(); links = new Map<string, string>(); heaps = new Map<number, Map<number, [number, number]>>(); outside = 0;
  constructor(b: Bytes) {
    this.b = b; let p = 0; const sig = (q: number) => b[q] === 0x89 && b[q + 1] === 72 && b[q + 2] === 68 && b[q + 3] === 70; while (p < b.length && !sig(p)) p = p ? p * 2 : 512; if (p >= b.length) throw new Error('not HDF5');
    const r = this.r = new Reader(b, true, p + 8), v = r.u8(); this.base = p;
    if (v < 2) { r.skip(4); this.O = r.u8(); this.L = r.u8(); r.skip(9); if (v === 1) r.skip(4); this.sizes(); const at = this.off(); this.base = at === p || at === 0 ? p : at; r.skip(this.O * 3); r.skip(this.O); this.root = this.off(); }
    else if (v < 4) { this.O = r.u8(); this.L = r.u8(); this.sizes(); r.skip(1); r.skip(this.O * 3); this.root = this.off(); } else throw new Error('A newer HDF5 than this can read.');
  }
  private sizes() { if (![2, 4, 8].includes(this.O) || ![2, 4, 8].includes(this.L)) throw new Error('damaged'); }
  private n(w: number) { const r = this.r; if (w === 1) return r.u8(); if (w === 2) return r.u16(); if (w === 4) return r.u32(); if (w === 8) { const lo = r.u32(), hi = r.u32(); return lo === 0xffffffff && hi === 0xffffffff ? NONE : hi * 2 ** 32 + lo; } let v = 0; for (let i = 0, m = 1; i < w; i++, m *= 256) v += r.u8() * m; return v; }
  off() { const v = this.n(this.O); return this.O < 8 && v === 2 ** (8 * this.O) - 1 ? NONE : v; }
  len() { return this.n(this.L); }
  go(at: number) { if (at === NONE || at + this.base > this.b.length) throw new Error('points past the end'); return this.r.seek(at + this.base); }
  private sign(s: string) { if (this.r.str(4) !== s) throw new Error(`no ${s} block`); }

  messages(at: number): Msg[] {
    const r = this.go(at), out: Msg[] = [], blocks: [number, number][] = []; let guard = 0;
    if (r.b[r.pos] === 1) {
      r.skip(2); const n = r.u16(); r.skip(4); const size = r.u32(); r.skip(4); blocks.push([r.pos, size]);
      while (blocks.length && guard++ < 1000) { const [p, s] = blocks.shift()!, e = Math.min(p + s, this.b.length); r.seek(p); while (r.pos + 8 <= e && out.length < n + 10000) { const type = r.u16(), size = r.u16(), flags = r.u8(); r.skip(3); const at = r.pos; if (type === 16) blocks.push([this.off() + this.base, this.len()]); else if (type) out.push({ type, flags, at, size }); r.seek(at + size); } }
    } else {
      this.sign('OHDR'); r.skip(1); const f = r.u8(); if (f & 32) r.skip(16); if (f & 16) r.skip(4); const size = this.n(1 << (f & 3)); blocks.push([r.pos, size]);
      while (blocks.length && guard++ < 1000) { const [p, s] = blocks.shift()!, e = Math.min(p + s, this.b.length); r.seek(p); while (r.pos + 4 <= e) { const type = r.u8(), size = r.u16(), flags = r.u8(); if (f & 4) r.skip(2); const at = r.pos; if (at + size > e) break; if (type === 16) { const o = this.off() + this.base, l = this.len(); blocks.push([o + 4, l - 8]); } else if (type) out.push({ type, flags, at, size }); r.seek(at + size); } }
    }
    return out;
  }
  /** A message can live somewhere else and be used by many. */
  private shared(m: Msg): Msg { if (!(m.flags & 2)) return m; const r = this.r.seek(m.at), v = r.u8(), t = r.u8(); if (v === 1) r.skip(6); if (v === 3 && t === 1) throw new Error('shared message heap'); const f = this.messages(this.off()).find(x => x.type === m.type); if (!f) throw new Error('lost shared message'); return this.shared(f); }

  space(at: number): number[] | null { const r = this.r.seek(at), v = r.u8(), n = r.u8(); r.skip(1); const kind = r.u8(); if (v === 1) r.skip(4); if (v === 2 && kind === 2) return null; if (n > 32) throw new Error('damaged'); return Array.from({ length: n }, () => this.len()); }
  type(d = 0): Type {
    if (d > 20) throw new Error('damaged'); const r = this.r, start = r.pos, cv = r.u8(), c = cv & 15, v = cv >> 4, bf = r.u24(), w = r.u32(), le = !(bf & 1), pad8 = (p: number) => { r.seek(p + Math.ceil((r.pos - p) / 8) * 8); };
    if (c === 0 || c === 4) { const off = r.u16(), prec = r.u16(), s = c === 0 && !!(bf & 8), std = [1, 2, 4, 8].includes(w), t = std ? (s ? 'i' : 'u') + w : undefined; return { c, w, le, t, bits: off || prec !== w * 8 || !std ? [off, prec, s] : undefined }; }
    if (c === 1) { r.skip(2); const prec = r.u16(); r.skip(8); return { c, w, le, t: [2, 4, 8].includes(w) ? 'f' + w : prec === 80 ? 'x' + w : undefined }; }
    if (c === 2) { r.skip(2); return { c, w, le, t: 'i' + w }; }
    if (c === 3) return { c, w, le: true, pad: bf & 15, charset: bf >> 4 & 15 };
    if (c === 5) { r.skip(bf & 255); return { c, w, le: true }; }
    if (c === 6) { const n = bf & 0xffff, fields: Type['fields'] = [], ow = wide(w); for (let i = 0; i < n; i++) { const p = r.pos, name = r.cstr(); if (v < 3) pad8(p); const at = v < 3 ? r.u32() : this.n(ow); let dims: number[] = []; if (v === 1) { const k = r.u8(); r.skip(11); dims = Array.from({ length: 4 }, () => r.u32()).slice(0, k); } let type = this.type(d + 1); if (dims.length) type = { c: 10, w: type.w * count(dims), le: true, base: type, dims }; fields.push({ name, at, type }); } return { c, w, le: true, fields }; }
    if (c === 7) return { c, w, le: true, ref: bf & 15 };
    if (c === 8) { const n = bf & 0xffff, base = this.type(d + 1), names = new Map<string, string>(), ns: string[] = []; for (let i = 0; i < n; i++) { const p = r.pos; ns.push(r.cstr()); if (v < 3) pad8(p); } for (let i = 0; i < n; i++) { const x = nums(r.bytes(base.w), base.t ?? 'u1', base.le)[0]; names.set(String(x), ns[i]); } return { c, w, le: base.le, t: base.t, base, names }; }
    if (c === 9) { const base = this.type(d + 1); return { c, w, le: true, base, vstr: (bf & 15) === 1, charset: bf >> 8 & 15 }; }
    if (c === 10) { const k = r.u8(); if (v < 3) r.skip(3); const dims = Array.from({ length: k }, () => r.u32()); if (v < 3) r.skip(4 * k); const base = this.type(d + 1); return { c, w, le: true, base, dims }; }
    if (c === 11) { const base = this.type(d + 1); return { c: 6, w, le: true, fields: [{ name: 'r', at: 0, type: base }, { name: 'i', at: base.w, type: base }] }; }
    throw new Error(`type class ${c} at ${start}`);
  }

  private heapObject(at: number, i: number): Bytes | null {
    if (!at || at === NONE) return null; let h = this.heaps.get(at);
    if (!h) { h = new Map(); const r = this.go(at); this.sign('GCOL'); r.skip(4); const e = r.pos - 8 + this.len(); while (r.pos + 8 + this.L <= Math.min(e, this.b.length)) { const k = r.u16(); r.skip(6); const n = this.len(); if (!k) break; h.set(k, [r.pos, n]); r.skip(Math.ceil(n / 8) * 8); } this.heaps.set(at, h); }
    const o = h.get(i); return o ? this.b.subarray(o[0], o[0] + o[1]) : null;
  }
  private name(a: number) { const p = this.where.get(a); return p === undefined ? '' : p || '/'; }

  decode(b: Bytes, t: Type, n: number): Data {
    if (n * t.w > b.length) n = Math.floor(b.length / t.w); b = b.subarray(0, n * t.w); const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), num = (p: number, w: number) => { let v = 0; for (let i = w - 1; i >= 0; i--) v = v * 256 + b[p + i]; return v; };
    if (t.c === 8 && t.names) { const a = this.decode(b, t.base!, n) as Extract<Data, { k: 'num' }>, bool = t.names.size === 2 && [...t.names.values()].join().toUpperCase() === 'FALSE,TRUE'; if (bool) return { ...a, bool: true }; const s = new Array<string>(n); for (let i = 0; i < n; i++) s[i] = t.names.get(String(a.a[i])) ?? String(a.a[i]); return { k: 'text', a: s }; }
    if (t.bits && (t.c === 0 || t.c === 4)) { const [off, prec, sg] = t.bits, o = new Float64Array(n), x = t.le ? b : swap(b, t.w); for (let i = 0; i < n; i++) { let v = 0n; for (let j = t.w - 1; j >= 0; j--) v = v << 8n | BigInt(x[i * t.w + j]); v >>= BigInt(off); v = sg ? BigInt.asIntN(prec, v) : BigInt.asUintN(prec, v); o[i] = Number(v); } return { k: 'num', a: o }; }
    if (t.t?.[0] === 'x') { const o = new Float64Array(n); for (let i = 0; i < n; i++) { const e = dv.getUint16(i * t.w + 8, true); o[i] = (e & 0x8000 ? -1 : 1) * Number(dv.getBigUint64(i * t.w, true)) * 2 ** ((e & 0x7fff) - 16446); } return { k: 'num', a: o }; }
    if (t.t) return { k: 'num', a: nums(b, t.t, t.le) };
    if (t.c === 3) { const e = new TextDecoder(t.charset ? 'utf-8' : 'utf-8'), a = new Array<string>(n); for (let i = 0; i < n; i++) { let s = b.subarray(i * t.w, (i + 1) * t.w); const z = s.indexOf(0); if (z >= 0) s = s.subarray(0, z); a[i] = t.pad === 2 ? e.decode(s).trimEnd() : e.decode(s); } return { k: 'text', a }; }
    if (t.c === 6) { const f = t.fields!; if (f.length === 2 && f.every(x => x.type.t?.[0] === 'f' && x.type.t === f[0].type.t) && /^r(eal)?,i(mag|mg)?$/i.test(f.map(x => x.name).join())) return { k: 'num', a: nums(b, f[0].type.t!, f[0].type.le), cx: true }; return { k: 'cols', n, cols: f.map(x => { const w = x.type.w, o = new Uint8Array(w * n); for (let i = 0; i < n; i++) o.set(b.subarray(i * t.w + x.at, i * t.w + x.at + w), i * w); return { name: x.name, data: this.decode(o, x.type, n) }; }) }; }
    if (t.c === 10) return this.decode(b, t.base!, n * count(t.dims!));
    if (t.c === 9) { const O = this.O, a: Json[] = [], e = new TextDecoder(); let sum = 0; for (let i = 0; i < n; i++) { const p = i * t.w, k = dv.getUint32(p, true), at = num(p + 4, O), ix = dv.getUint32(p + 4 + O, true), x = k ? this.heapObject(at, ix) : null; if (t.vstr) { const z = x?.indexOf(0) ?? -1; a.push(x ? e.decode(z >= 0 ? x.subarray(0, z) : x.subarray(0, k)) : ''); } else if (!x) a.push([]); else { sum += k; a.push(sum > 2e6 ? `${k} values` : [json(this.decode(x, t.base!, k), 1e5)].flat() as Json[]); } } return t.vstr ? { k: 'text', a: a as string[] } : { k: 'any', a }; }
    if (t.c === 7) return { k: 'text', a: Array.from({ length: n }, (_, i) => t.ref === 0 ? this.name(num(i * t.w, this.O)) : 'region') };
    const a: Json[] = []; for (let i = 0; i < Math.min(n, 1e5); i++) a.push([...b.subarray(i * t.w, i * t.w + Math.min(24, t.w))].map(x => x.toString(16).padStart(2, '0')).join(' ')); return { k: 'any', a };
  }

  attribute(m: Msg): [string, Json] | null {
    m = this.shared(m); const r = this.r.seek(m.at), v = r.u8(), f = r.u8(), nn = r.u16(), tn = r.u16(), sn = r.u16(); if (v === 3) r.skip(1); const pad = (n: number) => v === 1 ? Math.ceil(n / 8) * 8 : n, p = r.pos, name = r.text(nn), tp = p + pad(nn), sp = tp + pad(tn), dp = sp + pad(sn);
    try { let t: Type; if (f & 1 && v > 1) { const x = this.shared({ type: 3, flags: 2, at: tp, size: tn }); this.r.seek(x.at); t = this.type(); } else { this.r.seek(tp); t = this.type(); } const s = this.space(sp); if (!s) return [name, null]; const n = count(s); if (n * t.w > 65536 * 16) return [name, `${n} values`]; const d = this.decode(this.b.subarray(dp, dp + n * t.w), t, n); return [name, len(d) ? json(d, 500) : null]; } catch { return [name, null]; }
  }

  /** Runs through a version 2 B-tree, giving each record. */
  private *tree2(at: number): Generator<number> {
    const r = this.go(at); this.sign('BTHD'); r.skip(2); const size = r.u32(), rec = r.u16(), depth = r.u16(); r.skip(2); const root = this.off(), nroot = r.u16(), pack = (s: number) => Math.floor(s / rec), most = [pack(size - 10)], widths = [wide(most[0])], sums = [most[0]]; if (root === NONE || !rec || depth > 12) return;
    for (let d = 1; d <= depth; d++) { const ptr = this.O + widths[0] + (d > 1 ? wide(sums[d - 1]) : 0); most[d] = Math.floor((size - 10 - ptr) / (rec + ptr)); sums[d] = most[d] * (sums[d - 1] + 1) + sums[d - 1]; }
    // The count beside each child pointer is as wide as the largest count that level can hold.
    const kid = (d: number) => wide(most[d]); let budget = 5e6; const self = this;
    function* walk(at: number, n: number, d: number): Generator<number> { const q = self.go(at); self.sign(d ? 'BTIN' : 'BTLF'); q.skip(2); const p = q.pos; for (let i = 0; i < n; i++) { if (budget-- < 0) return; yield p + i * rec; } if (d) { q.seek(p + n * rec); const c: [number, number][] = []; for (let i = 0; i <= n; i++) { const a = self.off(), k = self.n(kid(d - 1)); if (d > 1) self.n(wide(sums[d - 1])); c.push([a, k]); } for (const [a, k] of c) yield* walk(a, k, d - 1); } }
    yield* walk(root, nroot, depth);
  }
  private heap(at: number): (id: number) => number | null {
    const r = this.go(at); this.sign('FRHP'); r.skip(1); r.u16(); const filt = r.u16(), maxm = r.skip(1).u32(); r.skip(this.L + this.O + this.L + this.O + this.L * 8); const width = r.u16(), start = this.len(), maxd = this.len(), bits = r.u16(); r.skip(2); const root = this.off(), rows = r.u16(); if (filt) throw new Error('packed heap');
    const ow = Math.ceil(bits / 8), lw = Math.min(wide(maxd), wide(maxm)), dr = log2(maxd) - log2(start) + 2, blocks: [number, number, number][] = [];
    const size = (i: number) => i < 2 ? start : start * 2 ** (i - 1);
    const walk = (at: number, rows: number, from: number, depth: number) => { if (at === NONE || depth > 12 || blocks.length > 1e5) return; const r = this.go(at); this.sign('FHIB'); r.skip(1 + this.O + ow); const kids: [number, number, number][] = []; let p = from; for (let i = 0; i < rows; i++) for (let j = 0; j < width; j++) { const a = this.off(); if (a !== NONE) kids.push([a, p, i]); p += size(i); } for (const [a, p, i] of kids) if (i < dr) blocks.push([a, p, size(i)]); else walk(a, log2(size(i)) - log2(start * width) + 1, p, depth + 1); };
    if (root !== NONE) { if (rows) walk(root, rows, 0, 0); else blocks.push([root, 0, start]); }
    return id => { this.r.seek(id); const k = this.r.u8() >> 4 & 3; if (k === 2) return id + 1; if (k) return null; const o = this.n(ow); this.n(lw); const b = blocks.find(b => o >= b[1] && o < b[1] + b[2]); return b ? b[0] + this.base + o - b[1] : null; };
  }

  private link(at: number): { name: string; at?: number; to?: string; out?: boolean } {
    const r = this.r.seek(at); r.skip(1); const f = r.u8(), t = f & 8 ? r.u8() : 0; if (f & 4) r.skip(8); if (f & 16) r.skip(1); const n = this.n(1 << (f & 3)), name = r.text(n); if (t === 0) return { name, at: this.off() }; if (t === 1) return { name, to: r.text(r.u16()) }; return { name, out: true };
  }
  private children(ms: Msg[]): ReturnType<Hdf5['link']>[] {
    const out: ReturnType<Hdf5['link']>[] = [], r = this.r;
    for (const m of ms) {
      if (m.type === 6) out.push(this.link(m.at));
      if (m.type === 2) { r.seek(m.at + 1); const f = r.u8(); if (f & 1) r.skip(8); const h = this.off(), t = this.off(); if (h !== NONE && t !== NONE) { const get = this.heap(h); for (const p of [...this.tree2(t)]) { const a = get(p + 4); if (a) out.push(this.link(a)); } } }
      if (m.type === 17) {
        r.seek(m.at); const t = this.off(), h = this.off(); this.go(h); this.sign('HEAP'); r.skip(4 + this.L * 2); const names = this.off() + this.base, seen = new Set<number>();
        const walk = (at: number) => { if (seen.has(at) || seen.size > 1e5) return; seen.add(at); this.go(at); const s = r.str(4); if (s === 'TREE') { r.skip(2); const n = r.u16(); r.skip(this.O * 2 + this.L); const k: number[] = []; for (let i = 0; i < n; i++) { k.push(this.off()); r.skip(this.L); } k.forEach(walk); } else if (s === 'SNOD') { r.skip(2); const n = r.u16(), e = r.pos, w = this.O * 2 + 24; for (let i = 0; i < n; i++) { r.seek(e + i * w); const no = this.off(), a = this.off(), c = r.u32(); r.skip(4); const so = r.u32(), name = r.seek(names + no).cstr(); if (c === 2) out.push({ name, to: r.seek(names + so).cstr() }); else out.push({ name, at: a }); } } };
        walk(t);
      }
    }
    return out;
  }

  /** Walks everything once. */
  async open() {
    await ready(); const todo: [string, number][] = [['', this.root]]; let lost = 0;
    while (todo.length && this.nodes.size < 50000) {
      const [path, at] = todo.shift()!; if (this.where.has(at)) { if (path && !this.links.has(path)) this.links.set(path, this.where.get(at)!); continue; } this.where.set(at, path);
      let ms: Msg[]; try { ms = this.messages(at); } catch (e) { if (!path) throw e; lost++; continue; }
      const nd: Node = { path, at, attrs: {}, group: !ms.some(m => m.type === 8), msgs: ms }; this.nodes.set(path, nd); if (!nd.group || !ms.some(m => m.type === 3)) { try { if (nd.group) for (const k of this.children(ms)) { const p = path + '/' + k.name; if (k.at !== undefined) todo.push([p, k.at]); else if (k.to) this.links.set(p, k.to[0] === '/' ? k.to : path + '/' + k.to); else this.outside++; } } catch { lost++; } }
      if (!nd.group) try { this.dataset(nd); } catch { lost++; this.nodes.delete(path); }
    }
    for (const nd of this.nodes.values()) for (const m of nd.msgs) try { if (m.type === 12) { const a = this.attribute(m); if (a) nd.attrs[a[0]] = a[1]; } if (m.type === 21) { const r = this.r.seek(m.at + 1), f = r.u8(); if (f & 1) r.skip(2); const h = this.off(), t = this.off(); if (h !== NONE && t !== NONE) { const get = this.heap(h); for (const p of [...this.tree2(t)]) { const a = get(p); if (a) { const x = this.attribute({ type: 12, flags: 0, at: a, size: 0 }); if (x) nd.attrs[x[0]] = x[1]; } } } } } catch { /* an unreadable note costs only itself */ }
    if (this.nodes.size < 2 && lost) throw new Error('This file is damaged.'); return this;
  }

  private dataset(nd: Node) {
    const get = (t: number) => { const m = nd.msgs.find(m => m.type === t); return m && this.shared(m); }, tm = get(3), sm = get(1), lm = get(8), fm = get(11), r = this.r; if (!tm || !sm || !lm) throw new Error('incomplete');
    r.seek(tm.at); const t = nd.type = this.type(); const dims = this.space(sm.at); if (!dims) { nd.dims = [0]; nd.load = () => ({ k: 'any', a: [] }); return; } nd.dims = dims;
    let fill: Bytes | null = null; const fv = get(5); if (fv) { r.seek(fv.at); const v = r.u8(); if (v < 3) { r.skip(2); const d = r.u8(); if (v === 1 || d) { const n = r.u32(); if (n === t.w) fill = r.bytes(n).slice(); } } else { const f = r.u8(); if (f & 32) { const n = r.u32(); if (n === t.w) fill = r.bytes(n).slice(); } } }
    const filters: Filter[] = []; if (fm) { r.seek(fm.at); const v = r.u8(), n = r.u8(); if (v === 1) r.skip(6); for (let i = 0; i < n; i++) { const id = r.u16(), nl = v === 1 || id >= 256 ? r.u16() : 0; r.skip(2); const k = r.u16(); r.skip(v === 1 ? Math.ceil(nl / 8) * 8 : nl); const cd = Array.from({ length: k }, () => r.u32()); if (v === 1 && k & 1) r.skip(4); filters.push({ id, cd }); } }
    r.seek(lm.at); const v = r.u8(); let cls: number, at = NONE, size = 0, chunk: number[] = [], index = 0, inline = 0, extra: number[] = [];
    if (v < 3) { const n = r.u8(); cls = r.u8(); r.skip(5); if (cls) at = this.off(); const d = Array.from({ length: n }, () => r.u32()); if (cls === 2) chunk = d.slice(0, dims.length); if (!cls) { size = r.u32(); inline = r.pos; } if (cls === 1) size = count(dims) * t.w; }
    else { cls = r.u8(); if (cls === 0) { size = r.u16(); inline = r.pos; } else if (cls === 1) { at = this.off(); size = this.len(); } else if (cls === 2 && v === 3) { const n = r.u8(); at = this.off(); chunk = Array.from({ length: n }, () => r.u32()).slice(0, -1); } else if (cls === 2) { const f = r.u8(), n = r.u8(), w = r.u8(); chunk = Array.from({ length: n }, () => this.n(w)).slice(0, -1); index = r.u8(); if (index === 1 && f & 2) extra = [this.len(), r.u32()]; else if (index === 3) extra = [r.u8()]; else if (index === 4) extra = Array.from({ length: 5 }, () => r.u8()); else if (index === 5) r.skip(6); at = this.off(); } else throw new Error('Kept in other files.'); }
    if (nd.msgs.some(m => m.type === 7)) throw new Error('Kept in other files.');
    const n = dims.length, per = count(dims.slice(1)), blank = (k: number) => { const o = new Uint8Array(bound(k * t.w)); if (fill && fill.some(x => x)) for (let i = 0; i < k; i++) o.set(fill, i * t.w); return o; };
    if (cls < 2) { nd.load = (a, b) => { const k = n ? (b - a) * per : 1, p = inline || (at === NONE ? 0 : at + this.base), s = a * per * t.w; if (!p) return this.decode(blank(k), t, k); return this.decode(this.b.subarray(p + s, Math.min(p + s + k * t.w, p + size)), t, k); }; return; }
    if (chunk.length !== n || chunk.some(c => !(c > 0)) || count(chunk) * t.w > 2e9) throw new Error('damaged');
    let list: [number[], number, number, number][] | null = null; const bytes = count(chunk) * t.w, grid = dims.map((d, i) => Math.ceil(d / chunk[i])), place = (i: number) => { const o = new Array<number>(n); for (let k = n - 1; k >= 0; k--) { o[k] = i % grid[k] * chunk[k]; i = Math.floor(i / grid[k]); } return o; };
    nd.load = (a, b) => {
      const rows = b - a, out = blank(rows * per); list ??= at === NONE ? [] : this.chunks(at, v === 3 || v < 3 ? 0 : index, n, bytes, extra, filters.length > 0, chunk, place, count(grid)); const stride = new Array<number>(n).fill(1); for (let k = n - 2; k >= 0; k--) stride[k] = stride[k + 1] * dims[k + 1]; const w = t.w;
      for (const [o, p, s, mask] of list) {
        if (o[0] >= b || o[0] + chunk[0] <= a || o.some((x, k) => x >= dims[k])) continue; if (p + this.base + s > this.b.length) continue; let d: Bytes = this.b.subarray(p + this.base, p + this.base + s);
        for (let k = filters.length - 1; k >= 0; k--) if (!(mask >> k & 1)) d = this.undo(d, filters[k], bytes, w);
        const lens = chunk.map((c, k) => Math.min(c, dims[k] - o[k])), run = lens[n - 1] * w, ix = new Array<number>(n).fill(0); let cs = 1; const cst = new Array<number>(n); for (let k = n - 1; k >= 0; k--) { cst[k] = cs; cs *= chunk[k]; }
        for (;;) { let q = 0, g = 0; for (let k = 0; k < n - 1; k++) { q += ix[k] * cst[k]; g += (o[k] + ix[k] - (k ? 0 : a)) * stride[k]; } if (n === 1) { const s0 = Math.max(0, a - o[0]), e0 = Math.min(lens[0], b - o[0]); if (e0 > s0) out.set(d.subarray(s0 * w, e0 * w), (o[0] + s0 - a) * w); break; } const row = o[0] + ix[0]; if (row >= a && row < b) out.set(d.subarray(q * w, q * w + run), (g + o[n - 1]) * w); let k = n - 2; while (k >= 0 && ++ix[k] >= lens[k]) ix[k--] = 0; if (k < 0) break; }
      }
      return this.decode(out, t, rows * per);
    };
  }
  private undo(d: Bytes, f: Filter, n: number, w: number): Bytes {
    switch (f.id) {
      case 1: return zlib(d, n); case 2: return unshuffle(d, f.cd[0] || w); case 3: return d.subarray(0, d.length - 4); case 307: return bunzip2(d, n); case 32000: return lzf(d, f.cd[2] || n); case 32001: return blosc(d); case 32015: return zstd(d, n);
      case 32004: { const v = new DataView(d.buffer, d.byteOffset, d.byteLength), all = Number(v.getBigUint64(0)), bs = v.getUint32(8), o = new Uint8Array(Math.min(n, all)); let p = 12, q = 0; while (q < o.length) { const c = v.getUint32(p), k = Math.min(bs, o.length - q); p += 4; o.set(c === k ? d.subarray(p, p + c) : lz4(d.subarray(p, p + c), k), q); p += c; q += k; if (!k) break; } return o; }
      case 32008: { const el = f.cd[2] || w, how = f.cd[4] ?? 0; if (!how) { const o = new Uint8Array(d.length), bs = Math.max(128, (f.cd[3] || Math.floor(8192 / el)) & ~7) * el; for (let q = 0; q < d.length; q += bs) o.set(unbitshuffle(d.subarray(q, Math.min(d.length, q + bs)), el), q); return o; } const v = new DataView(d.buffer, d.byteOffset, d.byteLength), all = Math.min(n, Number(v.getBigUint64(0))), bs = v.getUint32(8), o = new Uint8Array(all); let p = 12, q = 0; while (q < all && bs) { let k = Math.min(bs, all - q); if (k < bs) k -= k % (8 * el); if (!k) { o.set(d.subarray(p, p + all - q), q); break; } const c = v.getUint32(p); p += 4; const x = d.subarray(p, p + c); o.set(unbitshuffle(how === 3 ? zstd(x, k) : lz4(x, k), el), q); p += c; q += k; } return o; }
      case 6: return scaleoffset(d, f.cd, n); default: throw new Error(f.id === 4 ? 'Packed with SZIP, which is not supported yet.' : `Packed in an unusual way (${f.id}).`);
    }
  }
  private chunks(at: number, index: number, rank: number, bytes: number, extra: number[], packed: boolean, chunk: number[], place: (i: number) => number[], total: number): [number[], number, number, number][] {
    const out: [number[], number, number, number][] = [], r = this.r;
    if (index === 0) { const seen = new Set<number>(), walk = (p: number) => { if (seen.has(p) || out.length > 3e6) return; seen.add(p); this.go(p); this.sign('TREE'); r.skip(1); const lv = r.u8(), n = r.u16(); r.skip(this.O * 2); const kids: number[] = []; for (let i = 0; i < n; i++) { const s = r.u32(), m = r.u32(), o: number[] = []; for (let k = 0; k < rank; k++) o.push(this.n(8)); r.skip(8); const a = this.off(); if (lv) kids.push(a); else out.push([o, a, s, m]); } kids.forEach(walk); }; walk(at); return out; }
    if (index === 1) return [[new Array<number>(rank).fill(0), at, extra[0] ?? bytes, extra[1] ?? 0]];
    if (index === 2) { for (let i = 0; i < Math.min(total, 3e6); i++) out.push([place(i), at + i * bytes, bytes, 0]); return out; }
    const item = (i: number, w: number) => { const a = this.off(); let s = bytes, m = 0; if (w > this.O) { s = this.n(w - this.O - 4); m = r.u32(); } if (a !== NONE && i < total) out.push([place(i), a, s, m]); };
    if (index === 3) {
      this.go(at); this.sign('FAHD'); r.skip(2); const w = r.u8(), bits = r.u8(), n = Math.min(this.len(), 3e6), d = this.off(); if (d === NONE) return out; this.go(d); this.sign('FADB'); r.skip(2 + this.O); const page = 2 ** bits; if (n <= page) { for (let i = 0; i < n; i++) item(i, w); return out; }
      const pages = Math.ceil(n / page), map = r.bytes(Math.ceil(pages / 8)); r.skip(4); const p = r.pos; for (let k = 0; k < pages; k++) { if (!(map[k >> 3] >> (7 - (k & 7)) & 1)) continue; r.seek(p + k * (page * w + 4)); for (let i = k * page; i < Math.min(n, (k + 1) * page); i++) item(i, w); } return out;
    }
    if (index === 4) {
      this.go(at); this.sign('EAHD'); r.skip(2); const w = r.u8(), mb = r.u8(), ib = r.u8(), dm = r.u8(), sm = r.u8(), pb = r.u8(); r.skip(this.L * 4); const top = this.len(); this.len(); const ip = this.off(), aw = Math.ceil(mb / 8), pg = 2 ** pb; if (ip === NONE) return out; const nsb = 1 + mb - log2(dm), direct = 2 * (sm - 1), first = 2 * log2(sm); let i = 0;
      this.go(ip); this.sign('EAIB'); r.skip(2 + this.O); for (; i < ib; i++) item(i, w); const dbl = Array.from({ length: direct }, () => this.off()), sbl = Array.from({ length: Math.max(0, nsb - first) }, () => this.off()), els = (u: number) => 2 ** Math.ceil(u / 2) * dm, blocks = (u: number) => 2 ** Math.floor(u / 2);
      const data = (a: number, n: number, map: Bytes | null, k0: number) => { if (a !== NONE) { this.go(a); this.sign('EADB'); r.skip(2 + this.O + aw); if (n <= pg) for (let k = 0; k < n; k++) item(i + k, w); else { r.skip(4); const p = r.pos, np = n / pg; for (let q = 0; q < np; q++) { const z = k0 * np + q; if (map && !(map[z >> 3] >> (7 - (z & 7)) & 1)) continue; r.seek(p + q * (pg * w + 4)); for (let k = 0; k < pg; k++) item(i + q * pg + k, w); } } } i += n; };
      let k = 0; for (let u = 0; u < first && i < top; u++) for (let j = 0; j < blocks(u) && k < direct; j++) data(dbl[k++], els(u), null, 0);
      for (let u = first; u < nsb && i < top; u++) { const a = sbl[u - first], n = els(u), c = blocks(u); if (a === NONE || a === undefined) { i += n * c; continue; } this.go(a); this.sign('EASB'); r.skip(2 + this.O + aw); const np = n > pg ? n / pg : 0, map = np ? r.bytes(c * Math.ceil(np / 8)) : null, l = Array.from({ length: c }, () => this.off()); for (let j = 0; j < c && i < top; j++) data(l[j], n, map ? map.subarray(j * Math.ceil(np / 8)) : null, 0); } return out;
    }
    if (index === 5) { const rec = [...this.tree2(at)]; this.go(at); r.skip(5); const kind = r.u8(); r.skip(4); const rw = r.u16(); for (const p of rec) { r.seek(p); const a = this.off(); let s = bytes, m = 0; if (kind === 11) { s = this.n(rw - this.O - 4 - 8 * rank); m = r.u32(); } out.push([chunk.map(c => this.n(8) * c), a, s, m]); } return out; }
    void packed; throw new Error('unknown chunk index');
  }
  follow(p: string) { for (let i = 0; i < 9 && this.links.has(p); i++) p = this.links.get(p)!; return p; }
}
/** Whole numbers kept as their distance from the smallest, in as few bits as they need. */
function scaleoffset(d: Bytes, cd: number[], n: number): Uint8Array {
  const [how, factor, count, cls, w, sign, order] = cd, v = new DataView(d.buffer, d.byteOffset, d.byteLength), bits = v.getUint32(0, true), mw = d[4], min = mw === 8 ? v.getBigInt64(5, true) : BigInt(v.getInt32(5, true)), o = new Uint8Array(n), ov = new DataView(o.buffer); if (order) throw new Error('Packed in an unusual way.');
  let p = (5 + 16) * 8; const real = cls === 1, full = bits >= w * 8; if (full) { o.set(d.subarray(21, 21 + n)); return o; } const b64 = new DataView(new ArrayBuffer(8)); b64.setBigInt64(0, min, true); const low = real ? (w === 4 ? b64.getFloat32(0, true) : b64.getFloat64(0, true)) : 0, miss = (1n << BigInt(bits)) - 1n; void how; void sign;
  for (let i = 0; i < count; i++) { let x = 0n; for (let k = 0; k < bits; k++) { x = x << 1n | BigInt((d[p >> 3] ?? 0) >> (7 - (p & 7)) & 1); p++; } if (real) { const f = x === miss && bits ? NaN : Number(x) / 10 ** (factor | 0) + low; if (w === 4) ov.setFloat32(i * 4, f, true); else ov.setFloat64(i * 8, f, true); } else { const y = x + min; if (w === 1) ov.setInt8(i, Number(BigInt.asIntN(8, y))); else if (w === 2) ov.setInt16(i * 2, Number(BigInt.asIntN(16, y)), true); else if (w === 4) ov.setInt32(i * 4, Number(BigInt.asIntN(32, y)), true); else ov.setBigInt64(i * 8, BigInt.asIntN(64, y), true); } }
  return o;
}

export const words = (t: Type): string => t.names && t.names.size === 2 ? 'true or false' : t.c === 3 || t.vstr || t.c === 8 ? 'text' : t.c === 6 ? (t.fields!.length === 2 && /^r/i.test(t.fields![0].name) && /^i/i.test(t.fields![1].name) ? 'complex numbers' : 'table') : t.c === 10 ? words(t.base!) : t.c === 9 ? 'lists' : t.c === 7 ? 'links' : t.c === 5 ? 'bytes' : NAMES[t.t ?? ''] ?? 'numbers';
export function tree(h: Hdf5): Tree {
  const arrays: Arr[] = [], groups: string[] = [], root = h.nodes.get('')!;
  for (const nd of h.nodes.values()) {
    if (nd.group) { if (nd.path) groups.push(nd.path.slice(1)); continue; } const t = nd.type!, inner = t.c === 10 ? t.dims! : [];
    arrays.push({ path: nd.path.slice(1), shape: [...nd.dims!, ...inner], type: words(t), size: count(nd.dims!) * t.w, attrs: nd.attrs, load: (a, b) => nd.load!(a, b) });
  }
  return { arrays, groups, attrs: root.attrs };
}
