// Flash: values as ActionScript wrote them, in saved games and in calls to servers.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { loose, Obj, sane, type Val } from './value.ts';

class Amf {
  r: Reader; refs: Val[] = []; strs: string[] = []; objs: Val[] = []; traits: { cls: string; names: string[]; dyn: boolean; ext: boolean }[] = [];
  constructor(r: Reader) { this.r = r; }
  utf(n: number) { return loose(this.r.bytes(n)); }
  body(o: Obj) { const r = this.r; for (;;) { const k = this.utf(r.u16()); if (!k && r.b[r.pos] === 9) { r.skip(1); break; } o.f.push([k, this.zero()]); } return dense(o); }
  zero(): Val {
    const r = this.r, t = r.u8();
    switch (t) {
      case 0: return r.f64(); case 1: return !!r.u8(); case 2: return this.utf(r.u16()); case 3: { const o = new Obj(''); this.refs.push(o); return this.body(o); } case 5: case 6: case 13: return null; case 7: { const i = r.u16(); if (i >= this.refs.length) throw new Error('not AMF'); return this.refs[i]; }
      case 8: { r.skip(4); const o = new Obj(''); this.refs.push(o); return this.body(o); } case 10: { const n = sane(r.u32(), r.left), a: Val[] = []; this.refs.push(a); for (let i = 0; i < n; i++) a.push(this.zero()); return a; } case 11: { const d = new Date(r.f64()); r.skip(2); return d; } case 12: case 15: return this.utf(r.u32()); case 16: { const o = new Obj(this.utf(r.u16())); this.refs.push(o); return this.body(o); } case 17: return this.three();
    }
    throw new Error('not AMF');
  }
  u29() { let v = 0; for (let i = 0; i < 3; i++) { const c = this.r.u8(); v = v << 7 | c & 127; if (!(c & 128)) return v; } return (v << 8 | this.r.u8()) >>> 0; }
  str() { const n = this.u29(); if (!(n & 1)) { if (n >> 1 >= this.strs.length) throw new Error('not AMF'); return this.strs[n >> 1]; } const s = this.utf(n >> 1); if (s) this.strs.push(s); return s; }
  three(): Val {
    const r = this.r, t = r.u8(), back = (n: number) => { if (n >> 1 >= this.objs.length) throw new Error('not AMF'); return this.objs[n >> 1]; }, keep = <T extends Val>(v: T) => { this.objs.push(v); return v; };
    switch (t) {
      case 0: case 1: return null; case 2: return false; case 3: return true; case 4: { const n = this.u29(); return n >= 0x10000000 ? n - 0x20000000 : n; } case 5: return r.f64(); case 6: return this.str(); case 7: case 11: { const n = this.u29(); return n & 1 ? keep(this.utf(n >> 1)) : back(n); } case 8: { const n = this.u29(); return n & 1 ? keep(new Date(r.f64())) : back(n); } case 12: { const n = this.u29(); return n & 1 ? keep(r.bytes(n >> 1)) : back(n); }
      case 9: { const n = this.u29(); if (!(n & 1)) return back(n); const c = sane(n >> 1, r.left), o = keep(new Obj('')); o.list = []; for (let k = this.str(); k; k = this.str()) o.f.push([k, this.three()]); for (let i = 0; i < c; i++) o.list.push(this.three()); return o; }
      case 10: {
        const n = this.u29(); if (!(n & 1)) return back(n); let tr; if (!(n & 2)) { tr = this.traits[n >> 2]; if (!tr) throw new Error('not AMF'); } else { tr = { cls: this.str(), names: [] as string[], dyn: !!(n & 8), ext: !!(n & 4) }; for (let i = sane(n >> 4, r.left); i > 0; i--) tr.names.push(this.str()); this.traits.push(tr); }
        const o = keep(new Obj(tr.cls)); if (tr.ext) { const v = this.three(); if (/ArrayCollection|ObjectProxy|ArrayList/.test(tr.cls)) o.is = { v }; else o.f.push(['value', v]); return o; } for (const k of tr.names) o.f.push([k, this.three()]); if (tr.dyn) for (let k = this.str(); k; k = this.str()) o.f.push([k, this.three()]); return o;
      }
      case 13: case 14: case 15: { const n = this.u29(); if (!(n & 1)) return back(n); r.skip(1); const c = sane(n >> 1, r.left), a: Val[] = keep([]); for (let i = 0; i < c; i++) a.push(t === 13 ? r.i32() : t === 14 ? r.u32() : r.f64()); return a; } case 16: { const n = this.u29(); if (!(n & 1)) return back(n); r.skip(1); this.str(); const a: Val[] = keep([]); for (let i = sane(n >> 1, r.left); i > 0; i--) a.push(this.three()); return a; }
      case 17: { const n = this.u29(); if (!(n & 1)) return back(n); r.skip(1); const o = keep(new Obj('')); o.map = []; for (let i = sane(n >> 1, r.left); i > 0; i--) { const k = this.three(); o.map.push([k, this.three()]); } return o; }
    }
    throw new Error('not AMF');
  }
}
const dense = (o: Obj): Obj => { if (o.f.length && !o.cls && o.f.every(([k], i) => k === String(i))) o.is = { v: o.f.map(x => x[1]) }; return o; };

export function sol(b: Bytes) {
  const r = new Reader(b, false); r.skip(2); const end = Math.min(b.length, r.u32() + 6); if (r.str(4) !== 'TCSO') throw new Error('not a shared object'); r.skip(6); const name = loose(r.bytes(r.u16())); r.skip(3); const v = r.u8(), a = new Amf(r), out = new Map<Val, Val>(); let cut = false;
  try { while (r.pos < end) { let k: string; if (v === 3) k = a.str(); else { a.refs = []; k = loose(r.bytes(r.u16())); } out.set(k, v === 3 ? a.three() : a.zero()); r.skip(1); } } catch (e) { if (!out.size) throw e; cut = true; } return { v: out, name, cut };
}
export function amf(b: Bytes): Val {
  const r = new Reader(b, false), ver = r.u16(); if (ver !== 0 && ver !== 3) { const q = new Reader(b, false); const a = new Amf(q), x = b[0] > 5 ? a.three() : a.zero(); if (!q.end) throw new Error('not AMF'); return x; }
  const part = (nh: boolean) => { const o: Val[] = []; for (let i = sane(r.u16(), r.left); i > 0; i--) { const a = new Amf(r), k = a.utf(r.u16()), reply = nh ? (r.skip(1), '') : a.utf(r.u16()); r.skip(4); o.push(nh ? new Obj('', [['name', k], ['value', a.zero()]]) : new Obj('', [['to', k], ...reply && reply !== 'null' ? [['reply to', reply] as [string, Val]] : [], ['holds', a.zero()]])); } return o; };
  const h = part(true), m = part(false); return new Map<Val, Val>([...h.length ? [['headers', h] as [Val, Val]] : [], ['messages', m]]);
}
