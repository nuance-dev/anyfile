// Amazon Ion, binary.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { hex, loose, Obj, Plain, sane, type Val } from './value.ts';
import { decimal, several } from './plain.ts';

const SYSTEM = ['', '$ion', '$ion_1_0', '$ion_symbol_table', 'name', 'version', 'imports', 'symbols', 'max_id', '$ion_shared_symbol_table'];
class Sexp { a: Val[]; constructor(a: Val[]) { this.a = a; } }
export function ion(b: Bytes) {
  const r = new Reader(b, false); let syms: (string | null)[] = SYSTEM; if (hex(b.subarray(0, 4)) !== 'e00100ea') throw new Error('not Ion');
  const vu = () => { let v = 0; for (let i = 0; i < 9; i++) { const c = r.u8(); v = v * 128 + (c & 127); if (c & 128) return v; } throw new Error('not Ion'); }, vi = (): [number, boolean] => { let c = r.u8(); const neg = !!(c & 64); let v = c & 63; for (let i = 0; !(c & 128); i++) { if (i > 7) throw new Error('not Ion'); c = r.u8(); v = v * 128 + (c & 127); } return [neg ? -v : v, neg && !v]; };
  const mag = (n: number) => n ? BigInt('0x' + hex(r.bytes(n))) : 0n, signed = (n: number) => { if (!n) return 0n; const d = r.bytes(n).slice(), neg = d[0] & 128; d[0] &= 127; const v = BigInt('0x' + hex(d)); return neg ? -v : v; }, sym = (i: number) => syms[i] ?? `$${i}`;
  const stamp = (end: number) => {
    const [off, unknown] = vi(), p = (n: number, w = 2) => String(n).padStart(w, '0'), f: number[] = []; while (r.pos < end && f.length < 6) f.push(vu()); if (f.length < 4) return f.map((x, i) => p(x, i ? 2 : 4)).join('-'); let frac = ''; if (r.pos < end) { const [e] = vi(), c = signed(end - r.pos); if (e < 0 && e > -30) frac = c ? '.' + String(c).padStart(-e, '0').replace(/0+$/, '') : ''; }
    const d = new Date(Date.UTC(f[0], f[1] - 1, f[2], f[3], f[4] ?? 0, f[5] ?? 0) + off * 60000), t = d.toISOString(); return `${t.slice(0, 10)} ${t.slice(11, f.length > 5 ? 19 : 16)}${frac} ${unknown ? '' : off ? `${off < 0 ? '-' : '+'}${p(Math.floor(Math.abs(off) / 60))}:${p(Math.abs(off) % 60)}` : 'UTC'}`.trim();
  };
  const PAD = Symbol('pad'); type Got = Val | Sexp | typeof PAD; const real = (x: Got): Val => x instanceof Sexp ? x.a : x as Val;
  const one = (depth = 0): Got => {
    const c = r.u8(), t = c >> 4; let l = c & 15; if (l === 15 && t !== 15) return null; if (t === 1) return l === 1; if (l === 14 || t === 13 && l === 1) l = vu(); if (depth > 2000) throw new Error('not Ion'); if (l > r.left) throw new RangeError('cut'); const end = r.pos + l;
    switch (t) {
      case 0: r.seek(end); return PAD; case 2: return mag(l); case 3: return -mag(l); case 4: return l === 0 ? 0 : l === 4 ? +r.f32().toPrecision(7) : r.f64(); case 5: { if (!l) return new Plain('0'); const [e] = vi(); return new Plain(decimal(signed(end - r.pos), e)); } case 6: return stamp(end); case 7: { const i = Number(mag(l)); return i ? sym(i) : null; } case 8: return loose(r.bytes(l)); case 9: return loose(r.bytes(l)); case 10: return r.bytes(l);
      case 11: case 12: { const a: Val[] = []; while (r.pos < end) { const x = one(depth + 1); if (x !== PAD) a.push(real(x)); } if (r.pos !== end) throw new Error('not Ion'); return t === 12 ? new Sexp(a) : a; } case 13: { const o = new Obj(''); while (r.pos < end) { const k = sym(vu()), x = one(depth + 1); if (x !== PAD) o.f.push([k, real(x)]); } if (r.pos !== end) throw new Error('not Ion'); return o; }
      case 14: { const n = vu(), stop = r.pos + sane(n, r.left), names: string[] = []; while (r.pos < stop) names.push(sym(vu())); const v = real(one(depth + 1)); if (names[0] === '$ion_symbol_table' && !depth && v instanceof Obj) { table(v); return PAD; } if (v instanceof Obj && !v.is) { v.cls = names.join(' '); return v; } return new Obj(names.join(' '), [['value', v]]); }
    }
    throw new Error('not Ion');
  };
  const table = (o: Obj) => { const imp = o.get('imports'); let base: (string | null)[] = imp === '$ion_symbol_table' ? syms.slice() : SYSTEM.slice(); if (Array.isArray(imp)) for (const i of imp) if (i instanceof Obj) { const n = Number(i.get('max_id') ?? 0); base = base.concat(Array(sane(n, 1e6)).fill(null)); } const s = o.get('symbols'); if (Array.isArray(s)) for (const x of s) base.push(typeof x === 'string' ? x : null); syms = base; };
  const skip = () => { while (!r.end && b[r.pos] === 0xe0) { r.skip(4); syms = SYSTEM; } }; const out: Val[] = []; let cut = false;
  try { while (!r.end) { skip(); if (r.end) break; const x = one(); if (x !== PAD) out.push(real(x)); } } catch (e) { if (!out.length) throw e; cut = true; } if (!out.length) throw new Error('empty'); return { v: out.length === 1 ? out[0] : out as Val, n: out.length, cut };
}
export { several };
