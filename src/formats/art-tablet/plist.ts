import type { Bytes } from '../../core/types.ts';
export class Uid { readonly i: number; constructor(i: number) { this.i = i; } }
export type P = null | boolean | number | string | Uint8Array | Uid | Date | P[] | { [k: string]: P };
type Obj = { [k: string]: P };

/** Apple's binary property list. */
export function plist(b: Bytes): P {
  if (new TextDecoder().decode(b.subarray(0, 6)) !== 'bplist') throw new Error('not a property list');
  const v = new DataView(b.buffer, b.byteOffset, b.length), e = b.length - 32, os = b[e + 6], rs = b[e + 7], n = v.getUint32(e + 12), top = v.getUint32(e + 20), tab = v.getUint32(e + 28);
  const num = (p: number, s: number) => { let r = 0; while (s--) r = r * 256 + b[p++]; return r; }; if (!os || !rs || tab + n * os > b.length) throw new Error('damaged list');
  const seen = new Map<number, P>(); let depth = 0;
  const get = (i: number): P => {
    if (seen.has(i)) return seen.get(i)!; if (i >= n || depth > 200) throw new Error('damaged list'); let p = num(tab + i * os, os); const t = b[p] >> 4, l = b[p] & 15; p++; let r: P = null;
    const len = () => { if (l < 15) return l; const s = 1 << (b[p] & 15), c = num(p + 1, s); p += 1 + s; if (c > b.length) throw new Error('damaged list'); return c; };
    if (t === 0) r = l === 8 ? false : l === 9 ? true : null;
    else if (t === 1) { const s = 1 << l; r = s === 8 ? Number(v.getBigInt64(p)) : s === 16 ? Number(v.getBigInt64(p + 8)) : num(p, s); }
    else if (t === 2) r = l === 2 ? v.getFloat32(p) : v.getFloat64(p);
    else if (t === 3) r = new Date(v.getFloat64(p) * 1000 + 978307200000);
    else if (t === 4) { const c = len(); r = b.subarray(p, p + c) as Uint8Array; }
    else if (t === 5) { const c = len(); r = new TextDecoder('latin1').decode(b.subarray(p, p + c)); }
    else if (t === 6) { const c = len(); r = new TextDecoder('utf-16be').decode(b.subarray(p, p + c * 2)); }
    else if (t === 8) r = new Uid(num(p, l + 1));
    else if (t === 10 || t === 12) { const c = len(), a: P[] = []; seen.set(i, a); depth++; for (let k = 0; k < c; k++) a.push(get(num(p + k * rs, rs))); depth--; return a; }
    else if (t === 13) { const c = len(), o: Obj = {}; seen.set(i, o); depth++; for (let k = 0; k < c; k++) o[String(get(num(p + k * rs, rs)))] = get(num(p + (c + k) * rs, rs)); depth--; return o; }
    seen.set(i, r); return r;
  };
  return get(top);
}

const obj = (x: P | undefined): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x) && !(x instanceof Uint8Array) && !(x instanceof Uid) && !(x instanceof Date);
/** What NSKeyedArchiver wrote: objects that point at each other by number. Followed only as asked. */
export class Archive {
  private readonly all: P[]; readonly root: Node;
  constructor(b: Bytes) { const p = plist(b); if (!obj(p) || !Array.isArray(p.$objects) || !obj(p.$top)) throw new Error('not an archive'); this.all = p.$objects; this.root = this.node(p.$top.root ?? Object.values(p.$top)[0])!; if (!this.root) throw new Error('empty archive'); }
  at(x: P | undefined): P { let n = 0; while (x instanceof Uid && n++ < 8) x = this.all[x.i]; return x === undefined || x === '$null' ? null : x; }
  node(x: P | undefined) { const o = this.at(x); return obj(o) ? new Node(this, o) : null; }
}
export class Node {
  readonly a: Archive; readonly o: Obj; constructor(a: Archive, o: Obj) { this.a = a; this.o = o; }
  get cls() { const c = this.a.at(this.o.$class); return obj(c) ? String(this.a.at(c.$classname) ?? '') : ''; }
  get keys() { return Object.keys(this.o); }
  get(k: string): P { const x = this.a.at(this.o[k]); if (obj(x)) { if ('NS.string' in x) return this.a.at(x['NS.string']); if ('NS.data' in x) return this.a.at(x['NS.data']); } return x; }
  num(k: string, or = 0) { const x = this.get(k); return typeof x === 'number' && isFinite(x) ? x : typeof x === 'boolean' ? +x : or; }
  str(k: string) { const x = this.get(k); return typeof x === 'string' ? x : ''; }
  data(k: string) { const x = this.get(k); return x instanceof Uint8Array ? x : null; }
  node(k: string) { return this.a.node(this.o[k]); }
  list(k?: string): Node[] { const x = k === undefined ? this.o : this.a.at(this.o[k]), l = Array.isArray(x) ? x : obj(x) ? this.a.at(x['NS.objects']) : null; return Array.isArray(l) ? l.map(e => this.a.node(e)).filter((e): e is Node => !!e) : []; }
}
