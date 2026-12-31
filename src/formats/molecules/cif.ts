/** Rows of a CIF, whichever way they were stored: text or binary. */
export interface Cat { n: number; col(name: string): ArrayLike<string | number> | undefined }
export type Cif = Map<string, Cat>;
type Col = ArrayLike<string | number>;

/** Old CIF names have no dot ("_cell_length_a"); the new ones do ("_cell.length_a"). Old ones are kept under "" by their full name. */
export function textCif(s: string, block = 0): { name: string; data: Cif; blocks: number } {
  const loose = new Map<string, string[]>(), cats = new Map<string, Map<string, string[]>>(); let p = 0, seen = -1, name = '', blocks = 0, quoted = false; const N = s.length;
  const next = (): string | null => {
    quoted = false;
    for (;;) { while (p < N && s.charCodeAt(p) <= 32) p++; if (p >= N) return null; if (s[p] !== '#') break; const e = s.indexOf('\n', p); if (e < 0) { p = N; return null; } p = e; }
    const c = s[p]; if (c === ';' && (p === 0 || s[p - 1] === '\n' || s[p - 1] === '\r')) { let e = s.indexOf('\n;', p); if (e < 0) e = N; const t = s.slice(p + 1, e); p = e + 2; quoted = true; return t.trim(); }
    if (c === "'" || c === '"') { let e = p + 1; const eol = s.indexOf('\n', p), stop = eol < 0 ? N : eol; for (;;) { e = s.indexOf(c, e); if (e < 0 || e >= stop) { e = stop; break; } if (e + 1 >= N || s.charCodeAt(e + 1) <= 32) break; e++; } const t = s.slice(p + 1, e); p = e + 1; quoted = true; return t; }
    const b = p; while (p < N && s.charCodeAt(p) > 32) p++; return s.slice(b, p);
  };
  const key = (t: string) => /^(loop_|data_|save_|global_|stop_)/i.test(t), list = (tag: string): string[] => { const l = tag.toLowerCase(), d = l.indexOf('.'); if (d < 0) { let a = loose.get(l); if (!a) loose.set(l, a = []); return a; } const cat = l.slice(1, d), f = l.slice(d + 1); let m = cats.get(cat); if (!m) cats.set(cat, m = new Map()); let a = m.get(f); if (!a) m.set(f, a = []); return a; };
  let t = next(); const on = () => seen === block || seen < 0 && block === 0;
  while (t !== null) {
    if (!quoted && /^data_/i.test(t)) { seen++; blocks++; if (seen === block) name = t.slice(5); t = next(); continue; }
    if (!quoted && /^loop_$/i.test(t)) {
      const tags: string[] = []; t = next(); while (t !== null && !quoted && t[0] === '_') { tags.push(t); t = next(); } const cols = tags.map(g => on() ? list(g) : []); let i = 0;
      while (t !== null && (quoted || t[0] !== '_' && !key(t))) { if (cols.length) cols[i].push(t); i = i + 1 === cols.length ? 0 : i + 1; t = next(); } continue;
    }
    if (!quoted && t[0] === '_') { const tag = t; t = next(); if (t === null) break; if (!quoted && (t[0] === '_' || key(t))) continue; if (on()) list(tag).push(t); t = next(); continue; }
    t = next();
  }
  const out: Cif = new Map(); for (const [k, m] of cats) { let n = 0; for (const a of m.values()) n = Math.max(n, a.length); out.set(k, { n, col: f => m.get(f.toLowerCase()) }); } out.set('', { n: 1, col: f => loose.get(f) }); return { name, data: out, blocks };
}

/** MessagePack, the part that data files use. */
export function unpack(b: Uint8Array): any {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), td = new TextDecoder(); let p = 0, deep = 0;
  const need = (n: number) => { if (p + n > b.length) throw new RangeError('The file ends too early.'); const q = p; p += n; return q; }, str = (n: number) => { const q = need(n); return td.decode(b.subarray(q, q + n)); }, bin = (n: number) => { const q = need(n); return b.subarray(q, q + n); };
  const arr = (n: number) => { if (n > b.length - p) throw new RangeError('The file ends too early.'); const a: any[] = new Array(n); for (let i = 0; i < n; i++) a[i] = one(); return a; }, map = (n: number) => { if (n > b.length - p) throw new RangeError('The file ends too early.'); const o: Record<string, any> = Object.create(null); for (let i = 0; i < n; i++) { const k = String(one()); o[k] = one(); } return o; };
  const one = (): any => {
    if (++deep > 200) throw new Error('This file is damaged.'); try {
      const c = b[need(1)]; if (c < 0x80) return c; if (c < 0x90) return map(c & 15); if (c < 0xa0) return arr(c & 15); if (c < 0xc0) return str(c & 31); if (c >= 0xe0) return c - 256;
      switch (c) { case 0xc0: return null; case 0xc2: return false; case 0xc3: return true; case 0xc4: return bin(b[need(1)]); case 0xc5: return bin(v.getUint16(need(2))); case 0xc6: return bin(v.getUint32(need(4))); case 0xca: return v.getFloat32(need(4)); case 0xcb: return v.getFloat64(need(8)); case 0xcc: return b[need(1)]; case 0xcd: return v.getUint16(need(2)); case 0xce: return v.getUint32(need(4)); case 0xcf: return Number(v.getBigUint64(need(8))); case 0xd0: return v.getInt8(need(1)); case 0xd1: return v.getInt16(need(2)); case 0xd2: return v.getInt32(need(4)); case 0xd3: return Number(v.getBigInt64(need(8))); case 0xd9: return str(b[need(1)]); case 0xda: return str(v.getUint16(need(2))); case 0xdb: return str(v.getUint32(need(4))); case 0xdc: return arr(v.getUint16(need(2))); case 0xdd: return arr(v.getUint32(need(4))); case 0xde: return map(v.getUint16(need(2))); case 0xdf: return map(v.getUint32(need(4))); }
      throw new Error('This file is damaged.');
    } finally { deep--; }
  }; return one();
}

const MOST = 6e7;
function decode(d: any, enc: any[]): Col {
  let x: any = d; const room = (n: number) => { if (!(n >= 0 && n <= MOST)) throw new Error('This file is damaged.'); return n; };
  for (let i = enc.length - 1; i >= 0; i--) { const e = enc[i]; switch (e.kind) {
    case 'ByteArray': { const c = (x as Uint8Array).slice(), B = c.buffer; x = e.type === 1 ? new Int8Array(B) : e.type === 2 ? new Int16Array(B) : e.type === 3 ? new Int32Array(B) : e.type === 4 ? c : e.type === 5 ? new Uint16Array(B) : e.type === 6 ? new Uint32Array(B) : e.type === 32 ? new Float32Array(B) : new Float64Array(B); break; }
    case 'FixedPoint': { const o = new Float64Array(x.length); for (let k = 0; k < o.length; k++) o[k] = x[k] / e.factor; x = o; break; }
    case 'IntervalQuantization': { const o = new Float64Array(x.length), s = (e.max - e.min) / (e.numSteps - 1); for (let k = 0; k < o.length; k++) o[k] = e.min + s * x[k]; x = o; break; }
    case 'RunLength': { const o = new Int32Array(room(e.srcSize)); let q = 0; for (let k = 0; k + 1 < x.length; k += 2) { const z = Math.min(o.length, q + x[k + 1]); o.fill(x[k], q, z); q = z; } x = o; break; }
    case 'Delta': { const o = new Int32Array(x.length); let a = e.origin | 0; for (let k = 0; k < o.length; k++) o[k] = a += x[k]; x = o; break; }
    case 'IntegerPacking': { const o = new Int32Array(room(e.srcSize)), hi = e.isUnsigned ? (e.byteCount === 1 ? 255 : 65535) : e.byteCount === 1 ? 127 : 32767, lo = e.isUnsigned ? -1 : -hi - 1; let k = 0; for (let q = 0; q < o.length && k < x.length; q++) { let a = 0, t = x[k]; while (t === hi || t === lo) { a += t; t = x[++k]; } o[q] = a + (t ?? 0); k++; } x = o; break; }
    case 'StringArray': { const at = decode(e.offsets, e.offsetEncoding) as Int32Array, ix = decode(x, e.dataEncoding) as Int32Array, S: string[] = []; for (let k = 0; k + 1 < at.length; k++) S.push(e.stringData.slice(at[k], at[k + 1])); const o: string[] = new Array(ix.length); for (let k = 0; k < o.length; k++) o[k] = ix[k] < 0 ? '' : S[ix[k]] ?? ''; x = o; break; }
    default: throw new Error('This file is packed in a way that is not known.');
  } } return x;
}
export function binaryCif(b: Uint8Array): { name: string; data: Cif; blocks: number } {
  const f = unpack(b), bl = f?.dataBlocks?.[0]; if (!bl) throw new Error('There is nothing in this file.'); const data: Cif = new Map();
  for (const c of bl.categories ?? []) { const m = new Map<string, any>(c.columns.map((x: any) => [String(x.name).toLowerCase(), x])), done = new Map<string, Col>(); data.set(String(c.name).replace(/^_/, '').toLowerCase(), { n: c.rowCount, col: k => { k = k.toLowerCase(); let r = done.get(k); if (r) return r; const x = m.get(k); if (!x) return; r = decode(x.data.data, x.data.encoding); if (x.mask) { const w = decode(x.mask.data, x.mask.encoding); if (Array.from(w as ArrayLike<number>).some(v => v)) r = Array.from(r as ArrayLike<string | number>, (v, i) => w[i] ? '' : v); } done.set(k, r); return r; } }); }
  return { name: bl.header ?? '', data, blocks: f.dataBlocks.length };
}
