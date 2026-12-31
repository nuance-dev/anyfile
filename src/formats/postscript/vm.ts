import type { Bytes } from '../../core/types.ts';
import { A85, File, hexv } from './streams.ts';

/* Objects. Numbers and booleans are plain; a real with a whole value is boxed, so 2.0 still prints as 2.0. */
export class Name { readonly s: string; readonly x: boolean; constructor(s: string, x: boolean) { this.s = s; this.x = x; } }
export class Real { readonly v: number; constructor(v: number) { this.v = v; } }
export class Str { b: Uint8Array; x: boolean; constructor(b: Uint8Array, x = false) { this.b = b; this.x = x; } }
export class Arr { a: Obj[]; o: number; n: number; x: boolean; constructor(a: Obj[], x = false, o = 0, n = a.length) { this.a = a; this.o = o; this.n = n; this.x = x; } at(i: number) { return this.a[this.o + i]; } list() { return this.o === 0 && this.n === this.a.length ? this.a : this.a.slice(this.o, this.o + this.n); } }
export class Dict { m: Map<Key, Obj>; max: number; stamp = 0; tag?: unknown; constructor(max = 20, m = new Map<Key, Obj>()) { this.max = max; this.m = m; } get(k: Key) { return this.m.get(k); } }
export class Op { readonly n: string; readonly f: () => void; constructor(n: string, f: () => void) { this.n = n; this.f = f; } }
export class Mark { }
export class Save { readonly id: number; readonly gs: number; snaps: [Dict, Map<Key, Obj>, number][] = []; constructor(id: number, gs: number) { this.id = id; this.gs = gs; } }
export type Key = string | number | boolean | object;
export type Obj = number | boolean | null | Name | Real | Str | Arr | Dict | Op | Mark | Save | File;

export class PSError extends Error { readonly ps: string; constructor(ps: string, what = '') { super(what ? `${ps} in ${what}` : ps); this.ps = ps; } }
export class Halt extends Error { }
class Stop { }
export const fail = (n: string, what = ''): never => { throw new PSError(n, what); };

const lits = new Map<string, Name>(), exes = new Map<string, Name>();
export const lit = (s: string) => { let n = lits.get(s); if (!n) lits.set(s, n = new Name(s, false)); return n; };
export const exe = (s: string) => { let n = exes.get(s); if (!n) exes.set(s, n = new Name(s, true)); return n; };
export const MARK = new Mark();
export const latin = (b: Bytes) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };
export const bytesOf = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
export const real = (v: number): Obj => Number.isInteger(v) ? new Real(v) : v;
export const isNum = (o: Obj | undefined): o is number | Real => typeof o === 'number' || o instanceof Real;
export const val = (o: Obj | undefined): number => typeof o === 'number' ? o : o instanceof Real ? o.v : fail('typecheck');
export const key = (o: Obj): Key => o instanceof Name ? o.s : o instanceof Str ? latin(o.b) : o instanceof Real ? o.v : o instanceof Arr ? o.a : o === null ? fail('typecheck') : o;
export const unkey = (k: Key): Obj => typeof k === 'string' ? lit(k) : k as Obj;
export const text = (o: Obj | undefined): string => o instanceof Name ? o.s : o instanceof Str ? latin(o.b) : '';
export const nums = (o: Obj | undefined): number[] => o instanceof Arr ? o.list().map(val) : fail('typecheck');
export const numText = (v: number, isReal = !Number.isInteger(v)) => { if (!isReal) return String(v); if (!Number.isFinite(v)) return '0.0'; const a = Math.abs(v); let s = a !== 0 && (a < 1e-4 || a >= 1e6) ? v.toExponential(5).replace(/\.?0+e/, 'e').replace(/e([+-])(\d)$/, 'e$10$2') : String(+v.toPrecision(6)); if (!/[.e]/.test(s)) s += '.0'; return s; };

/* Scanner */
const CLS = new Uint8Array(256); for (const c of [0, 4, 9, 10, 12, 13, 26, 32]) CLS[c] = 1; for (const c of '()<>[]{}/%') CLS[c.charCodeAt(0)] = 2;
const EOF = Symbol('eof'), CLOSE = Symbol('}'); type Tok = Obj | typeof EOF | typeof CLOSE;
export { EOF };
const word = (f: File) => { let s = ''; for (;;) { const c = f.get(); if (c < 0) return s; const k = CLS[c]; if (k) { if (k === 2) f.back(); else if (c === 13 && f.peek() === 10) f.get(); return s; } s += String.fromCharCode(c); if (s.length > 1 << 16) fail('limitcheck'); } };
const number = (t: string): Obj | undefined => {
  const c = t.charCodeAt(0); if (!((c >= 48 && c <= 57) || c === 43 || c === 45 || c === 46)) return undefined; const v = +t;
  if (v === v) { if (/^[+-]?0[xob]/i.test(t) || /inf/i.test(t)) return undefined; if (/[.eE]/.test(t)) return Number.isInteger(v) ? new Real(v) : v; return Math.abs(v) > 2147483648 ? new Real(v) : v || 0; }
  const m = /^(\d{1,2})#([0-9a-z]+)$/i.exec(t); if (m) { const b = +m[1], n = parseInt(m[2], b); if (b >= 2 && b <= 36 && n === n) return n > 2147483647 && n <= 4294967295 ? n | 0 : n; }
  const d = /^([+-]?)[+-]+(\d*\.?\d*)$/.exec(t); return d && +d[2] === +d[2] && d[2] !== '' && d[2] !== '.' ? real(-+d[2]) : undefined;
};
function string(f: File) {
  const o: number[] = []; let depth = 1;
  for (;;) {
    let c = f.get(); if (c < 0) return fail('syntaxerror', 'string');
    if (c === 40) depth++; else if (c === 41) { if (--depth === 0) return new Str(new Uint8Array(o)); }
    else if (c === 13) { if (f.peek() === 10) f.get(); c = 10; }
    else if (c === 92) { c = f.get(); if (c === 13) { if (f.peek() === 10) f.get(); continue; } if (c === 10) continue; if (c >= 48 && c <= 55) { let v = c - 48; for (let i = 0; i < 2; i++) { const d = f.peek(); if (d < 48 || d > 55) break; v = v * 8 + d - 48; f.get(); } c = v & 255; } else c = c === 110 ? 10 : c === 114 ? 13 : c === 116 ? 9 : c === 98 ? 8 : c === 102 ? 12 : c; }
    o.push(c);
  }
}
function binary(f: File, t: number): Tok {
  const u8 = () => { const c = f.get(); return c < 0 ? fail('syntaxerror') : c; }, un = (n: number, le: boolean) => { let v = 0; const b = Array.from({ length: n }, u8); if (le) b.reverse(); for (const x of b) v = v * 256 + x; return v; }, sg = (n: number, le: boolean) => { const v = un(n, le), h = 2 ** (n * 8); return v >= h / 2 ? v - h : v; };
  const flt = (le: boolean) => { const d = new DataView(new ArrayBuffer(4)); d.setUint32(0, un(4, le)); return real(d.getFloat32(0)); };
  const arr = (rep: number, n: number): Obj[] => { const le = rep >= 128, r = rep & 127; return Array.from({ length: n }, () => r < 32 ? (r ? real(sg(4, le) / 2 ** r) : sg(4, le)) : r < 48 ? (r > 32 ? real(sg(2, le) / 2 ** (r - 32)) : sg(2, le)) : flt(le)); };
  switch (t) {
    case 132: return sg(4, false); case 133: return sg(4, true); case 134: return sg(2, false); case 135: return sg(2, true); case 136: return sg(1, false);
    case 137: { const r = u8(), a = arr(r, 1); return a[0]; } case 138: return flt(false); case 139: case 140: return flt(true); case 141: return u8() !== 0;
    case 142: return new Str(f.read(u8()).slice()); case 143: return new Str(f.read(un(2, false)).slice()); case 144: return new Str(f.read(un(2, true)).slice());
    case 149: { const r = u8(); return new Arr(arr(r, un(2, r >= 128))); }
    case 128: case 129: case 130: case 131: {
      const le = (t & 1) === 1, b = [t, u8()]; let top = b[1], total: number, head = 4; if (top) { total = un(2, le); } else { top = un(2, le); total = un(4, le); head = 8; } const d = f.read(total - head), v = new DataView(d.buffer, d.byteOffset, d.byteLength); if (d.length < total - head) fail('syntaxerror');
      const build = (at: number, n: number, depth: number): Obj[] => { if (depth > 20 || n > d.length / 8 + 1) fail('syntaxerror'); const out: Obj[] = []; for (let i = 0; i < n; i++) { const p = at + i * 8, k = d[p], ty = k & 127, x = k > 127, len = v.getUint16(p + 2, le), n4 = v.getInt32(p + 4, le); out.push(ty === 0 ? null : ty === 1 ? n4 : ty === 2 ? real(len ? n4 / 2 ** len : v.getFloat32(p + 4, le)) : ty === 3 ? (x ? exe : lit)(len === 0xffff || len === 0 ? fail('undefined') as never : latin(d.subarray(n4, n4 + len))) : ty === 4 ? n4 !== 0 : ty === 5 ? new Str(d.slice(n4, n4 + len), x) : ty === 9 ? new Arr(build(n4, len, depth + 1), x) : ty === 10 ? MARK : fail('syntaxerror')); } return out; };
      return new Arr(build(0, top, 0), true);
    }
  }
  return fail('syntaxerror');
}
export function scan(f: File, vm: VM, inside = 0): Tok {
  for (;;) {
    const c = f.get(); if (c < 0) return EOF; const k = CLS[c]; if (k === 1) continue;
    if (k === 0) { if (c >= 128 && c < 160 && vm.binary) return binary(f, c); f.back(); const t = word(f); return number(t) ?? exe(t); }
    switch (c) {
      case 37: { let d; while ((d = f.get()) >= 0 && d !== 10 && d !== 13 && d !== 12); if (d === 13 && f.peek() === 10) f.get(); continue; }
      case 47: { if (f.peek() === 47) { f.get(); return vm.lookup(word(f)); } return lit(word(f)); }
      case 40: return string(f);
      case 41: return fail('syntaxerror', ')');
      case 91: return exe('['); case 93: return exe(']');
      case 125: if (!inside) return fail('syntaxerror', '}'); return CLOSE;
      case 123: { if (inside > 400) fail('limitcheck'); const a: Obj[] = []; for (;;) { const t = scan(f, vm, inside + 1); if (t === EOF) return fail('syntaxerror', '{'); if (t === CLOSE) return new Arr(a, true); a.push(t as Obj); } }
      case 62: if (f.peek() === 62) { f.get(); return exe('>>'); } continue;
      case 60: {
        const n = f.peek(); if (n === 60) { f.get(); return exe('<<'); } if (n === 126) { f.get(); return new Str(new A85(f).all().slice()); }
        const o: number[] = []; let h = -1; for (;;) { const d = f.get(); if (d < 0) return fail('syntaxerror', '<'); if (d === 62) break; const v = hexv(d); if (v < 0) { if (CLS[d] === 1) continue; return fail('syntaxerror', '<'); } if (h < 0) h = v; else { o.push(h << 4 | v); h = -1; } } if (h >= 0) o.push(h << 4); return new Str(new Uint8Array(o));
      }
    }
  }
}

/* Execution stack */
interface Frame { t: 0 | 1 | 2 | 3; a?: Obj[]; i: number; e: number; f?: File; step?: () => void }   // 0 procedure, 1 file, 2 loop, 3 stopped
const mem = new WeakSet<object>();

export class VM {
  s: Obj[] = []; sp = 0; es: Frame[] = []; ds: Dict[] = []; binary = false;
  sys = new Dict(1000); glob = new Dict(200); user = new Dict(400); status = new Dict(50); errors = new Dict(50); err = new Dict(20);
  saves: Save[] = []; private ids = 0; deadline = Infinity; private fuel = 4096; pause = false; trouble: string[] = [];
  /** What to do with a name nobody defined. */
  missing?: (n: string) => Obj | undefined; onSave?: () => number; onRestore?: (gs: number) => void;

  constructor() { this.ds = [this.sys, this.glob, this.user]; core(this); }

  push(o: Obj) { if (this.sp > 100000) fail('stackoverflow'); this.s[this.sp++] = o; }
  pop(): Obj { return this.sp > 0 ? this.s[--this.sp] : fail('stackunderflow'); }
  num(): number { const o = this.pop(); return typeof o === 'number' ? o : o instanceof Real ? o.v : fail('typecheck'); }
  int(): number { const o = this.pop(); return typeof o === 'number' && Number.isInteger(o) ? o : o instanceof Real ? o.v : fail('typecheck'); }
  bool(): boolean { const o = this.pop(); return typeof o === 'boolean' ? o : fail('typecheck'); }
  dict(): Dict { const o = this.pop(); return o instanceof Dict ? o : fail('typecheck'); }
  arr(): Arr { const o = this.pop(); return o instanceof Arr ? o : fail('typecheck'); }
  str(): Str { const o = this.pop(); return o instanceof Str ? o : fail('typecheck'); }
  file(): File { const o = this.pop(); return o instanceof File ? o : fail('typecheck'); }
  nums(n: number): number[] { const r = new Array<number>(n); for (let i = n - 1; i >= 0; i--) r[i] = this.num(); return r; }

  find(n: Key): Obj | undefined { for (let i = this.ds.length - 1; i >= 0; i--) { const v = this.ds[i].m.get(n); if (v !== undefined) return v; } return undefined; }
  lookup(n: string): Obj { const v = this.find(n); return v === undefined ? this.lost(n) : v; }
  private lost(n: string): Obj { const v = this.missing?.(n); return v === undefined ? fail('undefined', n) : v; }
  put(d: Dict, k: Key, v: Obj) { const top = this.saves[this.saves.length - 1]; if (top && d.stamp < top.id && !mem.has(d)) { top.snaps.push([d, new Map(d.m), d.stamp]); d.stamp = top.id; } d.m.set(k, v); }
  fresh(max = 20) { const d = new Dict(max); d.stamp = this.ids; return d; }
  keep(d: Dict) { mem.add(d); }
  def(n: string, f: () => void) { this.sys.m.set(n, new Op(n, f)); }

  save() { const s = new Save(++this.ids, this.onSave?.() ?? 0); this.saves.push(s); return s; }
  restore(s: Save) { const at = this.saves.indexOf(s); if (at < 0) fail('invalidrestore'); for (let i = this.saves.length - 1; i >= at; i--) for (const [d, m, st] of this.saves[i].snaps.reverse()) { d.m = m; d.stamp = st; } this.saves.length = at; this.onRestore?.(s.gs); }

  /** Runs an object that was fetched by name or given to exec. */
  exec(o: Obj) {
    if (o instanceof Op) { o.f(); return; }
    if (o instanceof Arr) { if (o.x) { if (o.n) this.es.push({ t: 0, a: o.a, i: o.o, e: o.o + o.n }); if (this.es.length > 20000) fail('execstackoverflow'); } else this.push(o); return; }
    if (o instanceof Name) { if (o.x) this.exec(this.lookup(o.s)); else this.push(o); return; }
    if (o instanceof Str && o.x) { this.es.push({ t: 1, f: new File(o.b), i: 0, e: 0 }); return; }
    this.push(o);
  }
  runFile(f: File) { this.es.push({ t: 1, f, i: 0, e: 0 }); }
  loop(step: () => void) { this.es.push({ t: 2, step, i: 0, e: 0 }); }
  done() { this.es.pop(); }
  /** Runs a procedure to its end before returning. */
  call(o: Obj, ...args: Obj[]) { for (const a of args) this.push(a); const b = this.es.length; if (b > 5000) fail('execstackoverflow'); this.exec(o); this.run(b); }

  run(base = 0) {
    const es = this.es;
    for (;;) {
      let sp = this.sp;
      try {
        while (es.length > base) {
          if (--this.fuel < 0) { this.fuel = 4096; if (performance.now() > this.deadline) throw new Halt('took too long'); }
          if (this.pause && !base) return; const f = es[es.length - 1]; sp = this.sp;
          if (f.t === 0) {
            const o = f.a![f.i++]; if (f.i >= f.e) es.pop();
            if (o instanceof Name && o.x) { const v = this.lookup(o.s); if (v instanceof Op) v.f(); else this.exec(v); } else if (o instanceof Op) o.f(); else this.s[this.sp++] = o === undefined ? null : o;
          } else if (f.t === 1) {
            const t = scan(f.f!, this); if (t === EOF) { const i = es.lastIndexOf(f); if (i >= 0) es.splice(i, 1); continue; }
            if (t instanceof Name && t.x) this.exec(t); else if (t instanceof Op) t.f(); else this.push(t as Obj);
          } else if (f.t === 2) f.step!(); else { es.pop(); this.push(false); }
        }
        return;
      } catch (e) {
        if (e instanceof Stop) { if (this.unwind(base)) continue; throw e; }
        const n = e instanceof PSError ? e.ps : e instanceof RangeError ? 'limitcheck' : e instanceof TypeError ? 'typecheck' : ''; if (!n) throw e; if (this.trouble.length < 50) this.trouble.push((e as Error).message);
        this.sp = Math.max(0, sp); this.err.m.set('newerror', true).set('errorname', lit(n)).set('command', lit(/ in (.*)$/.exec((e as Error).message)?.[1] ?? 'unknown')).set('ostack', new Arr(this.s.slice(0, this.sp)));
        const h = this.errors.m.get(n); if (h instanceof Arr && h.n) { this.push(this.err.m.get('command')!); es.push({ t: 0, a: h.a, i: h.o, e: h.o + h.n }); continue; }
        if (!es.some(f => f.t === 3)) throw e; if (this.unwind(base)) continue; throw new Stop();
      }
    }
  }
  private unwind(base: number) { const es = this.es; for (let i = es.length - 1; i >= base; i--) if (es[i].t === 3) { es.length = i; this.push(true); return true; } es.length = base; return false; }
  stop() { if (!this.es.some(f => f.t === 3)) fail('stopped'); throw new Stop(); }
  exit() { const es = this.es; for (let i = es.length - 1; i >= 0; i--) { if (es[i].t === 2) { es.length = i; return; } if (es[i].t === 3 || (es[i].t === 1 && i === 0)) break; } fail('invalidexit'); }
  stopped(o: Obj) { this.es.push({ t: 3, i: 0, e: 0 }); this.exec(o); }
  current(): File | undefined { for (let i = this.es.length - 1; i >= 0; i--) if (this.es[i].t === 1) return this.es[i].f; return undefined; }
  toMark() { let i = this.sp - 1; while (i >= 0 && !(this.s[i] instanceof Mark)) i--; return i < 0 ? fail('unmatchedmark') : i; }
}

const equal = (a: Obj, b: Obj): boolean => {
  if (a === b) return true; if (isNum(a) && isNum(b)) return val(a) === val(b); if ((a instanceof Name || a instanceof Str) && (b instanceof Name || b instanceof Str)) return text(a) === text(b);
  return a instanceof Arr && b instanceof Arr && a.a === b.a && a.o === b.o && a.n === b.n;
};
const TYPE = (o: Obj) => typeof o === 'number' ? (Number.isInteger(o) ? 'integertype' : 'realtype') : typeof o === 'boolean' ? 'booleantype' : o === null ? 'nulltype' : o instanceof Real ? 'realtype' : o instanceof Name ? 'nametype' : o instanceof Str ? 'stringtype' : o instanceof Arr ? 'arraytype' : o instanceof Dict ? (o.tag === 'fid' ? 'fonttype' : 'dicttype') : o instanceof Op ? 'operatortype' : o instanceof Mark ? 'marktype' : o instanceof Save ? 'savetype' : 'filetype';
export const show = (o: Obj): string => typeof o === 'number' ? numText(o) : o instanceof Real ? numText(o.v, true) : typeof o === 'boolean' ? String(o) : o instanceof Name ? o.s : o instanceof Str ? latin(o.b) : o instanceof Op ? o.n : '--nostringval--';

/** Everything that is about data, not about marks on paper. */
function core(vm: VM) {
  const op = (n: string, f: () => void) => vm.def(n, f), s = vm.s, D = Math.PI / 180;
  const need = (n: number) => { if (vm.sp < n) fail('stackunderflow'); };
  const math = (n: string, f: (a: number, b: number) => number) => op(n, () => { need(2); const b = s[vm.sp - 1], a = s[vm.sp - 2]; if (typeof a === 'number' && typeof b === 'number') { const r = f(a, b); s[--vm.sp - 1] = Number.isInteger(r) && (!Number.isInteger(a) || !Number.isInteger(b)) ? new Real(r) : r; } else { const r = f(val(a), val(b)); s[--vm.sp - 1] = real(r); } });
  math('add', (a, b) => a + b); math('sub', (a, b) => a - b); math('mul', (a, b) => a * b); for (const d of ['', '.']) { math(`${d}max`, Math.max); math(`${d}min`, Math.min); }
  op('div', () => { const b = vm.num(), a = vm.num(); if (!b) fail('undefinedresult', 'div'); vm.push(real(a / b)); });
  op('idiv', () => { const b = vm.int(), a = vm.int(); if (!b) fail('undefinedresult', 'idiv'); vm.push(Math.trunc(a / b) || 0); });
  op('mod', () => { const b = vm.int(), a = vm.int(); if (!b) fail('undefinedresult', 'mod'); vm.push(a % b || 0); });
  const one = (n: string, f: (a: number) => number) => op(n, () => { need(1); const a = s[vm.sp - 1]; if (typeof a === 'number') { const r = f(a); s[vm.sp - 1] = Number.isInteger(r) && !Number.isInteger(a) ? new Real(r) : r; } else s[vm.sp - 1] = new Real(f(val(a))); });
  one('neg', a => -a || 0); one('abs', Math.abs); one('ceiling', Math.ceil); one('floor', Math.floor); one('round', a => Math.floor(a + .5)); one('truncate', Math.trunc);
  const re = (n: string, f: (a: number) => number) => op(n, () => vm.push(real(f(vm.num()))));
  re('sqrt', a => a < 0 ? fail('rangecheck', 'sqrt') : Math.sqrt(a)); re('ln', a => a <= 0 ? fail('rangecheck', 'ln') : Math.log(a)); re('log', a => a <= 0 ? fail('rangecheck', 'log') : Math.log10(a));
  const right = (a: number) => (a % 360 + 360) % 360; re('sin', a => { a = right(a); return a === 0 || a === 180 ? 0 : a === 90 ? 1 : a === 270 ? -1 : Math.sin(a * D); }); re('cos', a => { a = right(a); return a === 90 || a === 270 ? 0 : a === 0 ? 1 : a === 180 ? -1 : Math.cos(a * D); });
  op('atan', () => { const b = vm.num(), a = vm.num(); if (!a && !b) fail('undefinedresult', 'atan'); let r = Math.atan2(a, b) / D; if (r < 0) r += 360; vm.push(real(Math.abs(r - Math.round(r)) < 1e-12 ? Math.round(r) : r)); });
  op('exp', () => { const b = vm.num(), a = vm.num(), r = a ** b; if (r !== r) fail('undefinedresult', 'exp'); vm.push(real(r)); });
  let seed = 1; op('rand', () => { seed = seed * 16807 % 2147483647; vm.push(seed); }); op('srand', () => { seed = Math.abs(vm.int()) % 2147483646 || 1; }); op('rrand', () => vm.push(seed));

  op('pop', () => { vm.pop(); }); op('exch', () => { need(2); const t = s[vm.sp - 1]; s[vm.sp - 1] = s[vm.sp - 2]; s[vm.sp - 2] = t; }); op('dup', () => { need(1); vm.push(s[vm.sp - 1]); });
  op('copy', () => {
    const o = vm.pop(); if (isNum(o)) { const n = val(o); if (n < 0) fail('rangecheck', 'copy'); need(n); for (let i = 0, b = vm.sp - n; i < n; i++) vm.push(s[b + i]); return; }
    const a = vm.pop(); if (o instanceof Arr && a instanceof Arr) { if (o.n < a.n) fail('rangecheck', 'copy'); const l = a.a.slice(a.o, a.o + a.n); for (let i = 0; i < l.length; i++) o.a[o.o + i] = l[i]; vm.push(new Arr(o.a, o.x, o.o, a.n)); }
    else if (o instanceof Str && a instanceof Str) { if (o.b.length < a.b.length) fail('rangecheck', 'copy'); o.b.set(a.b); vm.push(new Str(o.b.subarray(0, a.b.length), o.x)); }
    else if (o instanceof Dict && a instanceof Dict) { for (const [k, v] of [...a.m]) vm.put(o, k, v); vm.push(o); } else fail('typecheck', 'copy');
  });
  op('index', () => { const n = vm.int(); if (n < 0) fail('rangecheck', 'index'); need(n + 1); vm.push(s[vm.sp - 1 - n]); });
  op('roll', () => { let j = vm.int(); const n = vm.int(); if (n < 0) fail('rangecheck', 'roll'); need(n); if (n < 2) return; j = (j % n + n) % n; if (!j) return; const b = vm.sp - n; if (n === 3) { const x = s[b], y = s[b + 1], z = s[b + 2]; if (j === 1) { s[b] = z; s[b + 1] = x; s[b + 2] = y; } else { s[b] = y; s[b + 1] = z; s[b + 2] = x; } return; } const t = s.slice(b, vm.sp); for (let i = 0; i < n; i++) s[b + (i + j) % n] = t[i]; });
  op('clear', () => { vm.sp = 0; }); op('count', () => vm.push(vm.sp)); op('mark', () => vm.push(MARK)); op('[', () => vm.push(MARK)); op('<<', () => vm.push(MARK));
  op('cleartomark', () => { vm.sp = vm.toMark(); }); op('counttomark', () => vm.push(vm.sp - 1 - vm.toMark()));
  op(']', () => { const m = vm.toMark(), a = s.slice(m + 1, vm.sp); vm.sp = m; vm.push(new Arr(a)); });
  op('>>', () => { const m = vm.toMark(), d = vm.fresh(vm.sp - m >> 1); if ((vm.sp - m - 1) % 2) fail('rangecheck', '>>'); for (let i = m + 1; i < vm.sp; i += 2) d.m.set(key(s[i]), s[i + 1]); vm.sp = m; vm.push(d); });

  const size = (max: number) => { const n = vm.int(); return n < 0 ? fail('rangecheck') : n > max ? fail('limitcheck') : n; };
  vm.sys.m.set('QUIET', true).set('=string', new Str(new Uint8Array(128))); let spent = 0; const room = (n: number, w: number) => { if (n * w >= 4096 && (spent += n * w) > 1.5e9) throw new Halt('memory'); return n; };
  op('array', () => vm.push(new Arr(new Array(room(size(4e6), 8)).fill(null)))); op('packedarray', () => { const n = size(4e6); need(n); const a = s.slice(vm.sp - n, vm.sp); vm.sp -= n; vm.push(new Arr(a)); });
  op('string', () => vm.push(new Str(new Uint8Array(room(size(6e7), 1))))); op('dict', () => vm.push(vm.fresh(size(1e6))));
  op('length', () => { const o = vm.pop(); vm.push(o instanceof Str ? o.b.length : o instanceof Arr ? o.n : o instanceof Dict ? o.m.size : o instanceof Name ? o.s.length : fail('typecheck', 'length')); });
  op('maxlength', () => { const d = vm.dict(); vm.push(Math.max(d.max, d.m.size)); });
  op('get', () => {
    const k = vm.pop(), o = vm.pop(); if (o instanceof Dict) { const v = o.m.get(key(k)); vm.push(v === undefined ? o.tag === 'soft' ? new Arr([], true) : fail('undefined', show(k)) : v); return; }
    const i = val(k); if (o instanceof Arr) vm.push(i >= 0 && i < o.n ? o.a[o.o + i] : fail('rangecheck', 'get')); else if (o instanceof Str) vm.push(i >= 0 && i < o.b.length ? o.b[i] : fail('rangecheck', 'get')); else fail('typecheck', 'get');
  });
  op('put', () => { const v = vm.pop(), k = vm.pop(), o = vm.pop(); if (o instanceof Dict) { vm.put(o, key(k), v); return; } const i = val(k); if (o instanceof Arr) { if (i < 0 || i >= o.n) fail('rangecheck', 'put'); o.a[o.o + i] = v; } else if (o instanceof Str) { if (i < 0 || i >= o.b.length) fail('rangecheck', 'put'); o.b[i] = val(v); } else fail('typecheck', 'put'); });
  op('getinterval', () => { const n = vm.int(), i = vm.int(), o = vm.pop(); if (n < 0 || i < 0) fail('rangecheck', 'getinterval'); if (o instanceof Arr) { if (i + n > o.n) fail('rangecheck', 'getinterval'); vm.push(new Arr(o.a, o.x, o.o + i, n)); } else if (o instanceof Str) { if (i + n > o.b.length) fail('rangecheck', 'getinterval'); vm.push(new Str(o.b.subarray(i, i + n), o.x)); } else fail('typecheck', 'getinterval'); });
  op('putinterval', () => { const v = vm.pop(), i = vm.int(), o = vm.pop(); if (i < 0) fail('rangecheck', 'putinterval'); if (o instanceof Arr && v instanceof Arr) { if (i + v.n > o.n) fail('rangecheck', 'putinterval'); const l = v.a.slice(v.o, v.o + v.n); for (let k = 0; k < l.length; k++) o.a[o.o + i + k] = l[k]; } else if (o instanceof Str && v instanceof Str) { if (i + v.b.length > o.b.length) fail('rangecheck', 'putinterval'); o.b.set(v.b, i); } else fail('typecheck', 'putinterval'); });
  op('astore', () => { const a = vm.arr(); need(a.n); vm.sp -= a.n; for (let i = 0; i < a.n; i++) a.a[a.o + i] = s[vm.sp + i]; vm.push(a); }); op('aload', () => { const a = vm.arr(); for (let i = 0; i < a.n; i++) vm.push(a.at(i)); vm.push(a); });
  op('forall', () => {
    const p = vm.pop(), o = vm.pop(); let i = 0;
    if (o instanceof Arr) vm.loop(() => { if (i >= o.n) vm.done(); else { vm.push(o.a[o.o + i++]); vm.exec(p); } });
    else if (o instanceof Str) vm.loop(() => { if (i >= o.b.length) vm.done(); else { vm.push(o.b[i++]); vm.exec(p); } });
    else if (o instanceof Dict) { const l = [...o.m]; vm.loop(() => { if (i >= l.length) vm.done(); else { const [k, v] = l[i++]; vm.push(unkey(k)); vm.push(v); vm.exec(p); } }); } else fail('typecheck', 'forall');
  });

  op('def', () => { const v = vm.pop(), k = vm.pop(); vm.put(vm.ds[vm.ds.length - 1], key(k), v); });
  op('begin', () => { const d = vm.dict(); if (vm.ds.length > 1000) fail('dictstackoverflow'); vm.ds.push(d); }); op('end', () => { if (vm.ds.length <= 3) fail('dictstackunderflow'); vm.ds.pop(); });
  op('load', () => { const k = vm.pop(), v = vm.find(key(k)); vm.push(v === undefined ? vm.lookup(text(k)) : v); });
  op('store', () => { const v = vm.pop(), k = key(vm.pop()); for (let i = vm.ds.length - 1; i >= 0; i--) if (vm.ds[i].m.has(k)) { vm.put(vm.ds[i], k, v); return; } vm.put(vm.ds[vm.ds.length - 1], k, v); });
  op('known', () => { const k = vm.pop(), d = vm.dict(); vm.push(d.m.has(key(k))); }); op('undef', () => { const k = vm.pop(), d = vm.dict(); vm.put(d, key(k), null); d.m.delete(key(k)); });
  op('where', () => { const k = key(vm.pop()); for (let i = vm.ds.length - 1; i >= 0; i--) if (vm.ds[i].m.has(k)) { vm.push(vm.ds[i]); vm.push(true); return; } vm.push(false); });
  op('currentdict', () => vm.push(vm.ds[vm.ds.length - 1])); op('countdictstack', () => vm.push(vm.ds.length)); op('cleardictstack', () => { vm.ds.length = 3; });
  op('dictstack', () => { const a = vm.arr(); vm.ds.forEach((d, i) => { a.a[a.o + i] = d; }); vm.push(new Arr(a.a, a.x, a.o, vm.ds.length)); });
  const sys = vm.sys.m; sys.set('systemdict', vm.sys).set('userdict', vm.user).set('globaldict', vm.glob).set('shareddict', vm.glob).set('statusdict', vm.status).set('errordict', vm.errors).set('$error', vm.err).set('true', true).set('false', false).set('null', null).set('languagelevel', 3); vm.keep(vm.sys); vm.keep(vm.err);
  sys.set('version', new Str(bytesOf('3015'))).set('product', new Str(bytesOf('PostScript'))).set('revision', 1).set('serialnumber', 0); vm.err.m.set('newerror', false).set('errorname', null).set('command', null).set('recordstacks', false).set('binary', false);

  op('eq', () => { const b = vm.pop(), a = vm.pop(); vm.push(equal(a, b)); }); op('ne', () => { const b = vm.pop(), a = vm.pop(); vm.push(!equal(a, b)); });
  const cmp = (n: string, f: (a: number | string, b: number | string) => boolean) => op(n, () => { const b = vm.pop(), a = vm.pop(); if (a instanceof Str && b instanceof Str) vm.push(f(latin(a.b), latin(b.b))); else vm.push(f(val(a), val(b))); });
  cmp('lt', (a, b) => a < b); cmp('le', (a, b) => a <= b); cmp('gt', (a, b) => a > b); cmp('ge', (a, b) => a >= b);
  const bit = (n: string, f: (a: number, b: number) => number, g: (a: boolean, b: boolean) => boolean) => op(n, () => { const b = vm.pop(), a = vm.pop(); if (typeof a === 'boolean' && typeof b === 'boolean') vm.push(g(a, b)); else vm.push(f(val(a), val(b))); });
  bit('and', (a, b) => a & b, (a, b) => a && b); bit('or', (a, b) => a | b, (a, b) => a || b); bit('xor', (a, b) => a ^ b, (a, b) => a !== b);
  op('not', () => { const a = vm.pop(); vm.push(typeof a === 'boolean' ? !a : ~val(a)); }); op('bitshift', () => { const n = vm.int(), a = vm.int(); vm.push(Math.abs(n) > 31 ? 0 : n >= 0 ? a << n : a >>> -n); });

  op('exec', () => vm.exec(vm.pop())); op('if', () => { const p = vm.pop(); if (vm.bool()) vm.exec(p); }); op('ifelse', () => { const q = vm.pop(), p = vm.pop(); vm.exec(vm.bool() ? p : q); });
  op('for', () => { const p = vm.pop(), end = vm.num(), io = vm.pop(), so = vm.pop(), inc = val(io); let v = val(so); const whole = typeof so === 'number' && Number.isInteger(so) && typeof io === 'number' && Number.isInteger(io); if (!inc) { fail('rangecheck', 'for'); } let n = 0; const v0 = v; vm.loop(() => { if (inc > 0 ? v > end : v < end) vm.done(); else { vm.push(whole ? v : real(v)); v = v0 + inc * ++n; vm.exec(p); } }); });
  op('repeat', () => { const p = vm.pop(); let n = vm.int(); if (n < 0) fail('rangecheck', 'repeat'); vm.loop(() => { if (n-- <= 0) vm.done(); else vm.exec(p); }); }); op('loop', () => { const p = vm.pop(); vm.loop(() => vm.exec(p)); });
  op('exit', () => vm.exit()); op('stop', () => vm.stop()); op('stopped', () => vm.stopped(vm.pop())); op('countexecstack', () => vm.push(vm.es.length)); op('execstack', () => { const a = vm.arr(); vm.push(new Arr(a.a, false, a.o, 0)); }); op('quit', () => { throw new Halt('quit'); });

  op('type', () => vm.push(exe(TYPE(vm.pop()))));
  op('cvx', () => { const o = vm.pop(); vm.push(o instanceof File ? new Op('file', () => vm.runFile(o)) : cvx(o)); }); op('cvlit', () => { const o = vm.pop(); vm.push(o instanceof Name ? lit(o.s) : o instanceof Arr ? new Arr(o.a, false, o.o, o.n) : o instanceof Str ? new Str(o.b) : o); });
  op('xcheck', () => { const o = vm.pop(); vm.push(o instanceof Op || ((o instanceof Name || o instanceof Arr || o instanceof Str) && o.x)); });
  for (const n of ['executeonly', 'noaccess', 'readonly']) op(n, () => need(1)); for (const n of ['rcheck', 'wcheck']) op(n, () => { vm.pop(); vm.push(true); });
  const parse = (b: Uint8Array) => { const t = scan(new File(b), vm); return isNum(t as Obj) ? t as number | Real : fail('typecheck'); };
  op('cvi', () => { const o = vm.pop(); vm.push(Math.trunc(val(o instanceof Str ? parse(o.b) : o)) || 0); }); op('cvr', () => { const o = vm.pop(); vm.push(real(val(o instanceof Str ? parse(o.b) : o))); }); op('cvn', () => { const o = vm.str(); vm.push((o.x ? exe : lit)(latin(o.b))); });
  const into = (t: string, o: Str) => { if (t.length > o.b.length) fail('rangecheck', 'cvs'); o.b.set(bytesOf(t)); vm.push(new Str(o.b.subarray(0, t.length))); };
  op('cvs', () => { const o = vm.str(); into(show(vm.pop()), o); }); op('cvrs', () => { const o = vm.str(), r = vm.int(), v = vm.pop(); into(r === 10 ? show(v) : (Math.trunc(val(v)) >>> 0).toString(r).toUpperCase(), o); });
  op('bind', () => { const p = vm.pop(), seen = new Set<Obj[]>(), go = (a: Arr) => { if (seen.has(a.a)) return; seen.add(a.a); for (let i = 0; i < a.n; i++) { const o = a.a[a.o + i]; if (o instanceof Name && o.x) { const v = vm.find(o.s); if (v instanceof Op) a.a[a.o + i] = v; } else if (o instanceof Arr && o.x) go(o); } }; if (p instanceof Arr) go(p); vm.push(p); });

  op('anchorsearch', () => { const k = vm.str(), o = vm.str(), n = k.b.length; if (n <= o.b.length && k.b.every((c, i) => c === o.b[i])) { vm.push(new Str(o.b.subarray(n))); vm.push(new Str(o.b.subarray(0, n))); vm.push(true); } else { vm.push(o); vm.push(false); } });
  op('search', () => { const k = vm.str(), o = vm.str(), i = latin(o.b).indexOf(latin(k.b)), n = k.b.length; if (i >= 0) { vm.push(new Str(o.b.subarray(i + n))); vm.push(new Str(o.b.subarray(i, i + n))); vm.push(new Str(o.b.subarray(0, i))); vm.push(true); } else { vm.push(o); vm.push(false); } });
  op('token', () => { const o = vm.pop(), f = o instanceof File ? o : o instanceof Str ? new File(o.b) : fail('typecheck', 'token'), t = scan(f, vm); if (t === EOF) { vm.push(false); return; } if (o instanceof Str) vm.push(new Str(o.b.subarray(f.pos))); vm.push(t as Obj); vm.push(true); });

  op('save', () => vm.push(vm.save())); op('restore', () => { const o = vm.pop(); if (!(o instanceof Save)) fail('typecheck', 'restore'); vm.restore(o as Save); });
  op('setglobal', () => { vm.bool(); }); op('currentglobal', () => vm.push(false)); op('setshared', () => { vm.bool(); }); op('currentshared', () => vm.push(false)); op('gcheck', () => { vm.pop(); vm.push(false); }); op('scheck', () => { vm.pop(); vm.push(false); });
  op('vmstatus', () => { vm.push(vm.saves.length); vm.push(100000); vm.push(16000000); }); op('vmreclaim', () => { vm.int(); }); op('setvmthreshold', () => { vm.int(); }); op('realtime', () => vm.push(Math.round(performance.now()))); op('usertime', () => vm.push(Math.round(performance.now())));
  op('setpacking', () => { vm.bool(); }); op('currentpacking', () => vm.push(false)); op('setobjectformat', () => { vm.binary = vm.int() !== 0; }); op('currentobjectformat', () => vm.push(vm.binary ? 1 : 0)); const internal = new Dict(50); op('internaldict', () => { vm.int(); vm.push(internal); });
  op('startjob', () => { vm.pop(); vm.pop(); vm.push(false); }); op('setuserparams', () => { vm.dict(); }); op('currentuserparams', () => { const d = vm.fresh(); for (const [k, v] of Object.entries({ MaxPatternItem: 20000, MaxPatternCache: 100000, MaxFormItem: 100000, MaxUPathItem: 5000, MaxScreenItem: 48000, MaxFontItem: 12500, MaxSuperScreen: 1016, MinFontCompress: 1250, MaxOpStack: 100000, MaxDictStack: 1000, MaxExecStack: 10000, MaxLocalVM: 1e8, VMReclaim: 0, VMThreshold: 1e6, IdiomRecognition: false, AccurateScreens: false, HalftoneMode: 0 })) d.m.set(k, v); vm.push(d); }); op('setsystemparams', () => { vm.dict(); }); op('currentsystemparams', () => vm.push(vm.fresh()));
  op('defineuserobject', () => { const o = vm.pop(), i = vm.int(); const had = vm.user.m.get('UserObjects'), a = had instanceof Arr ? had : new Arr([]); vm.user.m.set('UserObjects', a); if (i < 0 || i > 65535) fail('rangecheck'); while (a.a.length <= i) a.a.push(null); a.a[i] = o; a.n = a.a.length; });
  op('execuserobject', () => { const i = vm.int(), a = vm.user.m.get('UserObjects'); vm.exec(a instanceof Arr && i < a.n ? a.at(i) : fail('rangecheck')); }); op('undefineuserobject', () => { vm.int(); });

  op('currentfile', () => { const f = vm.current() ?? new File(); vm.push(f); }); op('closefile', () => vm.file().close()); op('flushfile', () => { const f = vm.file(); while (f.read(65536).length); }); op('flush', () => { }); op('resetfile', () => { vm.file(); }); op('status', () => { const o = vm.pop(); vm.push(o instanceof File ? o.open : false); });
  op('bytesavailable', () => { const f = vm.file(); vm.push(f.end > f.pos ? f.end - f.pos : -1); }); op('fileposition', () => vm.push(vm.file().pos)); op('setfileposition', () => { const p = vm.int(), f = vm.file(); if (p < 0 || p > f.end) fail('ioerror'); f.pos = p; });
  op('read', () => { const c = vm.file().get(); if (c < 0) vm.push(false); else { vm.push(c); vm.push(true); } });
  op('readstring', () => { const o = vm.str(), b = vm.file().read(o.b.length); o.b.set(b); vm.push(new Str(o.b.subarray(0, b.length))); vm.push(b.length === o.b.length); });
  op('readhexstring', () => { const o = vm.str(), f = vm.file(); let n = 0, h = -1; while (n < o.b.length) { const c = f.get(); if (c < 0) break; const v = hexv(c); if (v < 0) continue; if (h < 0) h = v; else { o.b[n++] = h << 4 | v; h = -1; } } vm.push(new Str(o.b.subarray(0, n))); vm.push(n === o.b.length); });
  op('readline', () => { const o = vm.str(), f = vm.file(); let n = 0, ok = false; for (;;) { const c = f.get(); if (c < 0) break; if (c === 10 || c === 13) { if (c === 13 && f.peek() === 10) f.get(); ok = true; break; } if (n >= o.b.length) fail('rangecheck', 'readline'); o.b[n++] = c; } vm.push(new Str(o.b.subarray(0, n))); vm.push(ok); });
  op('file', () => { const m = vm.str(), n = latin(vm.str().b); if (/^r/.test(latin(m.b)) && /^%(stdin|lineedit|statementedit)/.test(n)) vm.push(vm.current() ?? new File()); else if (/^%(stdout|stderr)/.test(n)) vm.push(new File()); else fail('undefinedfilename', 'file'); });
  op('run', () => { vm.str(); fail('undefinedfilename', 'run'); }); op('deletefile', () => { vm.str(); fail('undefinedfilename'); }); op('renamefile', () => { vm.str(); vm.str(); fail('undefinedfilename'); }); op('filenameforall', () => { vm.pop(); vm.pop(); vm.pop(); });
  op('write', () => { vm.int(); vm.file(); }); for (const n of ['writestring', 'writehexstring']) op(n, () => { vm.str(); vm.file(); }); op('writeobject', () => { vm.int(); vm.pop(); vm.file(); }); op('printobject', () => { vm.int(); vm.pop(); }); for (const n of ['print', '=', '==', '=print', '===']) op(n, () => { vm.pop(); }); for (const n of ['stack', 'pstack', 'prompt']) op(n, () => { });
  op('echo', () => { vm.pop(); }); op('handleerror', () => { vm.err.m.set('newerror', false); }); op('executive', () => { }); vm.errors.m.set('handleerror', new Arr([], true)); for (const e of 'dictfull dictstackoverflow dictstackunderflow execstackoverflow interrupt invalidaccess invalidexit invalidfileaccess invalidfont invalidrestore ioerror limitcheck nocurrentpoint rangecheck stackoverflow stackunderflow syntaxerror timeout typecheck undefined undefinedfilename undefinedresource undefinedresult unmatchedmark unregistered VMerror configurationerror'.split(' ')) vm.errors.m.set(e, new Op(e, () => { vm.pop(); vm.stop(); }));
}
export const cvx = (o: Obj): Obj => { if (o instanceof Name) return exe(o.s); if (o instanceof Arr) return new Arr(o.a, true, o.o, o.n); if (o instanceof Str) return new Str(o.b, true); return o; };
