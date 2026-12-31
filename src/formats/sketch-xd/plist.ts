// Binary property lists, and the object graphs Mac programs keep in them.
import type { Bytes } from '../../core/types.ts';
export class Uid { readonly n: number; constructor(n: number) { this.n = n; } }
export type Obj = Record<string, any>;

export function bplist(b: Bytes): any {
  if (String.fromCharCode(...b.subarray(0, 6)) !== 'bplist') throw new Error('not a property list'); const v = new DataView(b.buffer, b.byteOffset, b.byteLength), t = b.length - 32, os = b[t + 6], rs = b[t + 7], count = v.getUint32(t + 12), top = v.getUint32(t + 20), table = v.getUint32(t + 28);
  const int = (p: number, n: number) => { let r = 0; for (let i = 0; i < n; i++) r = r * 256 + b[p + i]; return r; }; if (count > b.length || table > b.length) throw new Error('bad property list');
  const done = new Map<number, any>(), utf16 = new TextDecoder('utf-16be'), latin = new TextDecoder('latin1');
  const get = (i: number, d = 0): any => {
    if (done.has(i)) return done.get(i); if (i >= count || d > 400) throw new Error('bad property list'); let p = int(table + i * os, os); const c = b[p++], k = c >> 4; let n = c & 15, r: any;
    if (n === 15 && k >= 4) { const s = 1 << (b[p++] & 15); n = int(p, s); p += s; } if (n > b.length) throw new Error('bad property list');
    if (k === 0) r = c === 9 ? true : c === 8 ? false : null; else if (k === 1) { const s = 1 << n; r = s === 8 ? Number(v.getBigInt64(p)) : s > 8 ? int(p + 8, 8) : int(p, s); } else if (k === 2) r = n === 2 ? v.getFloat32(p) : v.getFloat64(p); else if (k === 3) r = v.getFloat64(p); else if (k === 4) r = b.subarray(p, p + n); else if (k === 5) r = latin.decode(b.subarray(p, p + n)); else if (k === 6) r = utf16.decode(b.subarray(p, p + n * 2)); else if (k === 8) r = new Uid(int(p, n + 1));
    else if (k === 10 || k === 12) { r = []; done.set(i, r); for (let j = 0; j < n; j++) r.push(get(int(p + j * rs, rs), d + 1)); } else if (k === 13) { r = {}; done.set(i, r); for (let j = 0; j < n; j++) r[get(int(p + j * rs, rs), d + 1)] = get(int(p + (n + j) * rs, rs), d + 1); }
    done.set(i, r); return r;
  }; return get(top);
}

/** The archived object graph as plain objects. Each keeps its class in $; arrays, dictionaries, strings and data become themselves. */
export function unarchive(b: Bytes): any {
  const p = bplist(b), objs = p.$objects as any[]; if (!Array.isArray(objs)) throw new Error('not an archive'); const made = new Map<number, any>();
  const val = (x: any): any => x instanceof Uid ? at(x.n) : Array.isArray(x) ? x.map(val) : x;
  const at = (i: number): any => {
    if (made.has(i)) return made.get(i); const o = objs[i]; if (o === '$null' || o === undefined) return null; if (typeof o !== 'object' || o === null || o instanceof Uint8Array) return o;
    const cls = o.$class instanceof Uid ? objs[o.$class.n]?.$classname ?? '' : '';
    if (/^NS(Mutable)?(Array|Set|OrderedSet)$/.test(cls)) { const r: any[] = []; made.set(i, r); if (o['NS.objects']) for (const x of o['NS.objects']) r.push(val(x)); else for (let j = 0; `NS.object.${j}` in o; j++) r.push(val(o[`NS.object.${j}`])); return r; }
    if (/^NS(Mutable)?Dictionary$/.test(cls)) { const r: Obj = {}; made.set(i, r); if (o['NS.keys']) o['NS.keys'].forEach((k: any, j: number) => { r[String(val(k))] = val(o['NS.objects'][j]); }); else for (let j = 0; `NS.key.${j}` in o; j++) r[String(val(o[`NS.key.${j}`]))] = val(o[`NS.object.${j}`]); return r; }
    if (/^NS(Mutable)?String$/.test(cls)) return typeof (o['NS.string'] ?? 0) === 'string' || o['NS.string'] instanceof Uid ? val(o['NS.string']) : new TextDecoder().decode(o['NS.bytes'] ?? new Uint8Array()); if (/^NS(Mutable)?Data$/.test(cls)) return val(o['NS.data'] ?? o['NS.bytes']);
    const r: Obj = { $: cls }; made.set(i, r); for (const k in o) if (k !== '$class') r[k] = val(o[k]); return r;
  };
  const top = p.$top ?? {}; return val(top.root ?? Object.values(top)[0]);
}
