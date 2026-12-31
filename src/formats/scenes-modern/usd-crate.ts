// USD as programs keep it (.usdc, "crate"): tables of words, paths and fields, packed with LZ4. Big values are only unpacked when asked for.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { spec, type Arc, type Layer, type Prop, type Spec, type Val } from './usd-text.ts';

function lz4(b: Bytes, max: number): Uint8Array {
  const o = new Uint8Array(max); let i = 0, n = 0;
  while (i < b.length) { const t = b[i++]; let l = t >> 4; if (l === 15) for (let c = 255; c === 255;) { c = b[i++]; l += c; } if (!(n + l <= max)) throw new Error('damaged'); o.set(b.subarray(i, i + l), n); i += l; n += l; if (i >= b.length) break; const d = b[i] | b[i + 1] << 8; i += 2; let m = (t & 15) + 4; if (m === 19) for (let c = 255; c === 255;) { c = b[i++]; m += c; } if (!d || d > n || !(n + m <= max)) throw new Error('damaged'); for (let k = 0; k < m; k++, n++) o[n] = o[n - d]; }
  return o.subarray(0, n);
}
function unpack(b: Bytes, max: number): Uint8Array { max = Math.min(max, b.length * 256 + 64); if (max > 1 << 30) throw new Error('damaged'); if (!b[0]) return lz4(b.subarray(1), max); const r = new Reader(b, true, 1), o = new Uint8Array(max); let n = 0; for (let i = 0; i < b[0]; i++) { const p = lz4(r.bytes(r.i32()), max - n); o.set(p, n); n += p.length; } return o.subarray(0, n); }
/** Whole numbers: the usual step, two bits each saying how the step differs, then the steps that do. */
function ints(b: Bytes, n: number, wide = false): Float64Array | Int32Array {
  if (n > b.length * 1100 + 64) throw new Error('damaged'); const r = new Reader(unpack(b, (wide ? 8 : 4) + Math.ceil(n / 4) + n * (wide ? 8 : 4))), usual = wide ? r.i64() : r.i32(), codes = r.bytes(Math.ceil(n / 4)), o = wide ? new Float64Array(n) : new Int32Array(n); let v = 0;
  for (let i = 0; i < n; i++) { const c = codes[i >> 2] >> (i & 3) * 2 & 3; v += c === 0 ? usual : wide ? c === 1 ? r.i16() : c === 2 ? r.i32() : r.i64() : c === 1 ? r.i8() : c === 2 ? r.i16() : r.i32(); if (!wide) v |= 0; o[i] = v; } return o;
}
const K: Record<number, [number, 'h' | 'f' | 'd' | 'i']> = { 7: [1, 'h'], 8: [1, 'f'], 9: [1, 'd'], 13: [4, 'd'], 14: [9, 'd'], 15: [16, 'd'], 16: [4, 'd'], 17: [4, 'f'], 18: [4, 'h'], 19: [2, 'd'], 20: [2, 'f'], 21: [2, 'h'], 22: [2, 'i'], 23: [3, 'd'], 24: [3, 'f'], 25: [3, 'h'], 26: [3, 'i'], 27: [4, 'd'], 28: [4, 'f'], 29: [4, 'h'], 30: [4, 'i'], 56: [1, 'd'] };
const WIDTH = { h: 2, f: 4, d: 8, i: 4 };

export function parseCrate(b: Bytes): Layer {
  const r = new Reader(b, true, 8), v = r.u8() * 10000 + r.u8() * 100 + r.u8(); if (v < 400) throw new Error('This USD file is from before 2017, too old to read.');
  r.seek(16); const toc = r.i64(); r.seek(toc); const at = new Map<string, number>(); for (let i = 0, n = Math.min(r.u64(), 64); i < n; i++) { const k = r.text(16); at.set(k, r.i64()); r.skip(8); }
  const go = (k: string) => { const p = at.get(k); if (p === undefined) throw new Error('damaged'); r.seek(p); }, sane = (n: number) => { if (!(n >= 0 && n <= b.length * 300)) throw new Error('damaged'); return n; }, pack = (n: number) => ints(r.bytes(r.u64()), n) as Int32Array;
  go('TOKENS'); const nt = sane(r.u64()), full = r.u64(), raw = unpack(r.bytes(r.u64()), full), words: string[] = []; { const d = new TextDecoder(); for (let i = 0, s = 0; i < raw.length && words.length < nt; i++) if (!raw[i]) { words.push(d.decode(raw.subarray(s, i))); s = i + 1; } }
  go('STRINGS'); const strings = Array.from({ length: Math.min(sane(r.u64()), r.left / 4) }, () => words[r.u32()] ?? '');
  go('FIELDS'); const nf = sane(r.u64()), names = pack(nf), reps = new Reader(unpack(r.bytes(r.u64()), nf * 8));
  go('FIELDSETS'); const ns = sane(r.u64()), sets = pack(ns);
  go('PATHS'); const np = sane(r.u64()), ne = sane(r.u64()), pi = pack(ne), pw = pack(ne), pj = pack(ne), paths = new Array<string>(np).fill('');
  { const todo: [number, string][] = [[0, '']]; let left = ne * 2 + 4; while (todo.length) { let [i, up] = todo.pop()!; for (;;) { if (i >= ne || !left--) break; const k = pw[i], j = pj[i], w = words[Math.abs(k)] ?? '', p = !up ? '/' : k < 0 ? `${up}.${w}` : w[0] === '{' ? up + w : up === '/' ? `/${w}` : up.endsWith('}') ? up + w : `${up}/${w}`; paths[pi[i]] = p; const kid = j > 0 || j === -1, more = j >= 0; if (kid && more) todo.push([i + j, up]); if (kid) up = p; else if (!more) break; i++; } } }
  go('SPECS'); const nn = sane(r.u64()), sp = pack(nn), sf = pack(nn), st = pack(nn);

  const list = <T>(f: () => T) => { const n = r.u64(); if (!(n * 1 <= r.left)) throw new Error('damaged'); return Array.from({ length: n }, f); }, text = () => strings[r.u32()] ?? '', word = () => words[r.u32()] ?? '', path = () => paths[r.u32()] ?? '';
  const inside = <T>(f: () => T) => { const s = r.pos; r.seek(s + r.i64()); return f(); }, dict = (depth: number): { [k: string]: Val } => { const o: { [k: string]: Val } = {}; for (let i = 0, n = Math.min(r.u64(), 1e5); i < n; i++) { const k = text(); inside(() => { const p = r.pos; let x: Val = null; try { x = value(p, r, depth + 1); } catch { /* one entry less */ } r.seek(p + 8); o[k] = x; }); } return o; };
  const ops = <T>(f: () => T): T[] => { const h = r.u8(), got: Record<string, T[]> = {}; for (const [bit, k] of [[2, 'is'], [4, 'add'], [32, 'pre'], [64, 'post'], [8, 'del'], [16, 'order']] as const) if (h & bit) got[k] = list(f); return [...got.pre ?? [], ...got.is ?? [], ...got.add ?? [], ...got.post ?? []]; };
  const arc = (ref: boolean): Arc => { const asset = text(), p = path(); if (ref || v >= 800) r.skip(16); if (ref) dict(0); return { asset, path: p === '/' ? '' : p }; };
  const num = (q: Reader, t: 'h' | 'f' | 'd' | 'i') => t === 'h' ? q.f16() : t === 'f' ? q.f32() : t === 'd' ? q.f64() : q.i32(), wfirst = (o: number[] | Float32Array | Float64Array | Int32Array) => { for (let i = 0; i + 3 < o.length; i += 4) { const w = o[i + 3]; o[i + 3] = o[i + 2]; o[i + 2] = o[i + 1]; o[i + 1] = o[i]; o[i] = w; } return o; };
  function value(p: number, from: Reader = r, depth = 0): Val {
    if (depth > 20) return null; const lo = from.v.getUint32(p, true), hi = from.v.getUint32(p + 4, true), t = hi >> 16 & 255, off = lo + (hi & 0xffff) * 2 ** 32, arr = hi >>> 31, inl = hi >> 30 & 1, small = hi >> 29 & 1, k = K[t]; if (hi >> 28 & 1) return null;
    if (arr) {
      if (!off || inl) return []; r.seek(off); const n = v < 700 ? (v < 500 && r.skip(4), r.u32()) : r.u64(); if (!(n >= 0)) throw new Error('damaged'); const zip = small && n >= 16;
      if (t === 3 || t === 4 || t === 5 || t === 6) { const wide = t > 4; if (zip) return ints(r.bytes(r.u64()), n, wide); if (n * (wide ? 8 : 4) > r.left) throw new Error('damaged'); return Float64Array.from({ length: n }, () => wide ? r.i64() : t === 4 ? r.u32() : r.i32()); }
      if (t === 1 || t === 2) return r.bytes(n); if (t === 10 || t === 11 || t === 12) { if (n * 4 > r.left) throw new Error('damaged'); return Array.from({ length: n }, () => t === 10 ? text() : word()); }
      if (!k) return []; const [c, w] = k, m = n * c;
      if (zip && c === 1) { const how = r.u8(); if (how === 105) return Float32Array.from(ints(r.bytes(r.u64()), n)); if (how === 116) { const nl = r.u32(); if (nl > r.left) throw new Error('damaged'); const lut = Float64Array.from({ length: nl }, () => num(r, w)); return Float32Array.from(ints(r.bytes(r.u64()), n), i => lut[i]); } throw new Error('damaged'); }
      if (m * WIDTH[w] > r.left) throw new Error('damaged'); let o: Float32Array | Float64Array | Int32Array; if (w === 'f') o = new Float32Array(b.slice(r.pos, r.pos + m * 4).buffer); else { o = w === 'd' ? new Float64Array(m) : w === 'i' ? new Int32Array(m) : new Float32Array(m); for (let i = 0; i < m; i++) o[i] = num(r, w); } return t >= 16 && t <= 18 ? wfirst(o) : o;
    }
    if (inl) {
      const f = new DataView(new ArrayBuffer(8)); f.setUint32(0, lo, true); f.setUint32(4, hi & 0xffff, true); if (t === 1) return !!lo; if (t === 7) return new Reader(new Uint8Array(f.buffer)).f16(); if (t === 8 || t === 9 || t === 56) return f.getFloat32(0, true); if (t === 3 || t === 5) return f.getInt32(0, true); if (t === 10) return strings[lo] ?? ''; if (t === 11 || t === 12) return words[lo] ?? ''; if (t === 13 || t === 14 || t === 15) { const d = t - 11, o = new Array<number>(d * d).fill(0); for (let i = 0; i < d; i++) o[i * d + i] = f.getInt8(i); return o; }
      if (k) { const o = Array.from({ length: k[0] }, (_, i) => f.getInt8(i)); return t >= 16 && t <= 18 ? wfirst(o) as number[] : o; } if (t === 51) return null; return t === 31 || t === 45 ? {} : t >= 32 && t <= 41 || t === 50 ? [] : lo;
    }
    r.seek(off); if (k) { const o = Array.from({ length: k[0] }, () => num(r, k[1])); return k[0] === 1 ? o[0] : t >= 16 && t <= 18 ? wfirst(o) as number[] : o; } if (t === 5 || t === 6) return r.i64();
    if (t === 31) return dict(depth); if (t === 32) return ops(word); if (t === 33) return ops(text); if (t === 34) return ops(path); if (t === 35) return ops(() => arc(true)) as unknown as Val; if (t === 55) return ops(() => arc(false)) as unknown as Val; if (t === 47) return [arc(false)] as unknown as Val; if (t === 40) return list(path); if (t === 41) return list(word); if (t === 50) return list(text); if (t === 48) return list(() => r.f64());
    if (t === 45) { const o: Record<string, string> = {}; for (let i = 0, n = Math.min(r.u64(), 1e4); i < n; i++) { const a = text(); o[a] = text(); } return o; } if (t === 52) return inside(() => value(r.pos, r, depth + 1)); return null;
  }
  const lazy = (p: number) => { let x: Val | undefined; return () => x === undefined ? x = value(p, reps) : x; };
  const samples = (p: number) => { let l: [number, () => Val][] | undefined; return () => { if (l) return l; const off = reps.v.getUint32(p, true) + (reps.v.getUint32(p + 4, true) & 0xffff) * 2 ** 32; r.seek(off); r.seek(r.pos + r.i64()); const tp = r.pos, times = value(tp, r) as ArrayLike<number>; r.seek(tp + 8); r.seek(r.pos + r.i64()); const n = Math.min(r.u64(), times.length), first = r.pos; if (n * 8 > r.left) throw new Error('damaged'); return l = Array.from({ length: n }, (_, i): [number, () => Val] => { let x: Val | undefined; return [times[i], () => x === undefined ? x = value(first + i * 8, r) : x]; }); }; };

  const meta: Record<string, Val> = {}, root = spec(''), prims = new Map<string, Spec>([['/', root]]), get = (p: string): Spec => {
    const old = prims.get(p); if (old) return old; let s: Spec; if (p.endsWith('}')) { const c = p.lastIndexOf('{'), [set, pick] = p.slice(c + 1, -1).split('='), up = get(p.slice(0, c)); s = spec(pick, 'over'); if (!pick) return s; let m = up.sets.get(set); if (!m) up.sets.set(set, m = new Map()); m.set(pick, s); } else { const c = Math.max(p.lastIndexOf('/'), p.lastIndexOf('}')), up = get(p[c] === '}' ? p.slice(0, c + 1) : p.slice(0, c) || '/'); s = spec(p.slice(c + 1), 'over'); up.kids.push(s); } prims.set(p, s); return s;
  };
  for (let i = 0; i < nn; i++) {
    const p = paths[sp[i]], kind = st[i]; if (!p) continue; const f: [string, number][] = []; for (let k = sf[i]; k >= 0 && k < ns && sets[k] >= 0; k++) f.push([words[names[sets[k]]] ?? '', sets[k] * 8]); const one = (q: number) => { try { return value(q, reps); } catch { return null; } };
    if (kind === 7) for (const [k, q] of f) { if (k !== 'primChildren') meta[k] = one(q); }
    else if (kind === 6 || kind === 10) { const s = get(p); for (const [k, q] of f) { if (k === 'specifier') s.how = (['def', 'over', 'class'] as const)[one(q) as number] ?? 'def'; else if (k === 'typeName') s.type = String(one(q) ?? ''); else if (k === 'references') s.refs = one(q) as unknown as Arc[] ?? []; else if (k === 'payload') s.payloads = one(q) as unknown as Arc[] ?? []; else if (k === 'inheritPaths' || k === 'specializes') s.inherits.push(...one(q) as string[] ?? []); else if (k === 'variantSelection') s.pick = one(q) as Record<string, string> ?? {}; else if (k === 'active') s.off = one(q) === false; else if (k === 'primChildren') s.kidOrder = one(q) as string[] ?? undefined; } }
    else if (kind === 1 || kind === 8) { const c = p.lastIndexOf('/'), d = p.indexOf('.', Math.max(c, p.lastIndexOf('}'))); if (d < 0) continue; const o: Prop = { type: kind === 8 ? 'rel' : '' }; for (const [k, q] of f) { if (k === 'default') o.value = lazy(q); else if (k === 'timeSamples') o.samples = samples(q); else if (k === 'typeName') o.type = String(one(q)); else if (k === 'targetPaths' || k === 'connectionPaths') o.targets = one(q) as string[] ?? []; else if (k === 'interpolation') o.interp = String(one(q)); else if (k === 'elementSize') o.elem = one(q) as number; } get(p.slice(0, d)).props.set(p.slice(d + 1), o); }
  }
  for (const s of prims.values()) if (s.kidOrder && s.kids.length > 1) { const o = new Map(s.kidOrder.map((k, i) => [k, i])); s.kids.sort((a, b) => (o.get(a.name) ?? 1e9) - (o.get(b.name) ?? 1e9)); }
  return { root, meta };
}
