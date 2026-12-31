// OpenSCAD source to a tree of statements; expressions become functions ready to run.
export type Val = undefined | number | boolean | string | Val[] | Range | Fn;
export interface Range { from: number; by: number; to: number }
export interface Fn { params: Param[]; body: Expr; scope: Scope; self?: string }
export interface Param { name: string; value?: Expr }
export type Expr = (s: Scope) => Val;
type Many = (s: Scope, out: Val[]) => void;
export interface Arg { name?: string; value: Expr }
export type Stmt = { t: 'set'; name: string; value: Expr } | { t: 'fn'; name: string; params: Param[]; body: Expr } | { t: 'module'; name: string; params: Param[]; body: Stmt[] } | { t: 'call'; name: string; args: Arg[]; kids: Stmt[]; mark: string } | { t: 'if'; test: Expr; yes: Stmt[]; no: Stmt[]; mark: string } | { t: 'block'; body: Stmt[]; mark: string } | { t: 'file'; include: boolean; path: string };
export interface Module { params: Param[]; body: Stmt[]; scope: Scope }
/** Names are looked up outward through prototypes. $names follow the caller, everything else follows the source. */
export class Scope {
  vars: Record<string, Val>; fns: Record<string, Fn>; mods: Record<string, Module>; dyn: Record<string, Val>; kids?: { body: Stmt[]; scope: Scope }; color?: [number, number, number]; run: Run;
  constructor(run: Run, up?: Scope, caller = up) { this.run = run; this.vars = Object.create(up?.vars ?? null); this.fns = Object.create(up?.fns ?? null); this.mods = Object.create(up?.mods ?? null); this.dyn = Object.create(caller?.dyn ?? null); this.kids = caller?.kids; this.color = caller?.color; }
  get(n: string) { return n[0] === '$' ? this.dyn[n] : this.vars[n]; }
  set(n: string, v: Val) { if (n[0] === '$') this.dyn[n] = v; else this.vars[n] = v; }
  child() { return new Scope(this.run, this); }
}
export interface Run { tick(): void; fn(name: string, args: Val[], s: Scope): Val; log(s: string): void }
export const list = Array.isArray as (v: unknown) => v is Val[];
export const isRange = (v: Val): v is Range => typeof v === 'object' && !list(v) && 'by' in v;
export const isFn = (v: Val): v is Fn => typeof v === 'object' && !list(v) && 'params' in v;
export const truth = (v: Val) => list(v) ? v.length > 0 : isRange(v) || isFn(v) ? true : !!v;
export function* each(v: Val, run: Run): Iterable<Val> { if (list(v)) yield* v; else if (typeof v === 'string') yield* v; else if (isRange(v)) { const n = Math.floor((v.to - v.from) / v.by + 1e-9); if (n > 1e6) throw new Bad('This model takes too long to build.'); for (let i = 0; i <= n; i++) { run.tick(); yield v.from + i * v.by; } } else if (v !== undefined) yield v; }
const fix = (n: number) => { if (!Number.isFinite(n)) return Number.isNaN(n) ? 'nan' : n < 0 ? '-inf' : 'inf'; const s = String(+n.toPrecision(6)); return s === '-0' ? '0' : s; };
export const show = (v: Val, inside = false): string => v === undefined ? 'undef' : typeof v === 'number' ? fix(v) : typeof v === 'string' ? inside ? `"${v}"` : v : list(v) ? `[${v.map(x => show(x, true)).join(', ')}]` : isRange(v) ? `[${fix(v.from)} : ${fix(v.by)} : ${fix(v.to)}]` : isFn(v) ? 'function' : String(v);
export const same = (a: Val, b: Val): boolean => list(a) && list(b) ? a.length === b.length && a.every((x, i) => same(x, b[i])) : isRange(a) && isRange(b) ? a.from === b.from && a.by === b.by && a.to === b.to : a === b;

export function call(f: Fn, args: Arg[], s: Scope): Val { s.run.tick(); const n = new Scope(s.run, f.scope, s); if (f.self) n.vars[f.self] = f; bind(n, f.params, args, s); return f.body(n); }
export function bind(into: Scope, params: Param[], args: Arg[], from: Scope) {
  const got: Record<string, Val> = Object.create(null); let i = 0; for (const a of args) { const v = a.value(from), k = a.name ?? params[i++]?.name; if (k !== undefined) got[k] = v; }
  for (const p of params) if (!(p.name in got)) into.set(p.name, p.value?.(into)); for (const k in got) into.set(k, got[k]);
}

const num = (v: Val): v is number => typeof v === 'number';
function add(a: Val, b: Val, k: number): Val { return num(a) && num(b) ? a + k * b : list(a) && list(b) ? Array.from({ length: Math.min(a.length, b.length) }, (_, i) => add(a[i], b[i], k)) : undefined; }
function mul(a: Val, b: Val): Val {
  if (num(a) && num(b)) return a * b; if (num(a) && list(b)) return b.map(x => mul(a, x)); if (list(a) && num(b)) return a.map(x => mul(x, b)); if (!list(a) || !list(b)) return undefined;
  if (list(a[0])) return a.map(r => mul(r, b)); if (list(b[0])) return b[0].map((_, j) => a.reduce<Val>((t, x, i) => add(t, mul(x, (b[i] as Val[])?.[j]), 1), 0)); return a.length === b.length ? a.reduce<Val>((t, x, i) => add(t, mul(x, b[i]), 1), 0) : undefined;
}
const div = (a: Val, b: Val): Val => num(b) ? num(a) ? a / b : list(a) ? a.map(x => div(x, b)) : undefined : num(a) && list(b) ? b.map(x => div(a, x)) : undefined;
const less = (a: Val, b: Val) => num(a) && num(b) || typeof a === 'string' && typeof b === 'string' ? a < b : typeof a === 'boolean' && typeof b === 'boolean' ? a < b : undefined;
const BIN: Record<string, [number, (a: Val, b: Val) => Val]> = {
  '==': [3, same], '!=': [3, (a, b) => !same(a, b)], '<': [4, less], '>': [4, (a, b) => less(b, a)], '<=': [4, (a, b) => { const l = less(b, a); return l === undefined ? l : !l; }], '>=': [4, (a, b) => { const l = less(a, b); return l === undefined ? l : !l; }],
  '|': [5, (a, b) => num(a) && num(b) ? a | b : undefined], '&': [6, (a, b) => num(a) && num(b) ? a & b : undefined], '<<': [7, (a, b) => num(a) && num(b) ? a * 2 ** b : undefined], '>>': [7, (a, b) => num(a) && num(b) ? Math.floor(a / 2 ** b) : undefined],
  '+': [8, (a, b) => add(a, b, 1)], '-': [8, (a, b) => add(a, b, -1)], '*': [9, mul], '/': [9, div], '%': [9, (a, b) => num(a) && num(b) ? a % b : undefined],
};
const pick = (a: Val, i: Val): Val => typeof i !== 'number' ? undefined : list(a) ? a[Math.trunc(i)] : typeof a === 'string' ? [...a][Math.trunc(i)] : isRange(a) ? [a.from, a.by, a.to][i] : undefined;

interface Token { k: 'num' | 'str' | 'id' | 'op' | 'file' | 'end'; v: string; at: number }
export class Bad extends Error {}
const line = (src: string, at: number) => src.slice(0, at).split('\n').length;
function tokens(src: string): Token[] {
  const re = /\s+|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|((?:use|include)\s*<([^>\n]*)>)|(0x[\da-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|"((?:[^"\\]|\\[\s\S])*)"|(\$?[A-Za-z_]\w*)|(<=|>=|==|!=|&&|\|\||<<|>>|[-+*\/%^<>=!?:;,.(){}[\]#&|])/y, out: Token[] = []; let m: RegExpExecArray | null;
  while (re.lastIndex < src.length) {
    const at = re.lastIndex; if (!(m = re.exec(src))) throw new Bad(`Line ${line(src, at)} of this model cannot be read.`);
    if (m[1]) out.push({ k: 'file', v: m[1], at }); else if (m[3]) out.push({ k: 'num', v: m[3], at }); else if (m[5]) out.push({ k: 'id', v: m[5], at }); else if (m[6]) out.push({ k: 'op', v: m[6], at });
    else if (m[0][0] === '"') out.push({ k: 'str', at, v: m[4].replace(/\\(x[0-7][\da-fA-F]|u[\da-fA-F]{4}|U[\da-fA-F]{6}|[\s\S])/g, (_, e: string) => /^[xuU]./.test(e) ? String.fromCodePoint(Math.min(0x10ffff, parseInt(e.slice(1), 16))) : ({ n: '\n', t: '\t', r: '\r' } as Record<string, string>)[e] ?? e) });
  }
  out.push({ k: 'end', v: '', at: src.length }); return out;
}

export function parse(src: string): Stmt[] {
  const t = tokens(src); let i = 0;
  const fail = (): never => { throw new Bad(`Line ${line(src, t[i].at)} of this model cannot be read.`); };
  const is = (v: string) => (t[i].k === 'op' || t[i].k === 'id') && t[i].v === v, eat = (v: string) => is(v) && !!++i, need = (v: string) => { if (!eat(v)) fail(); }, id = () => t[i].k === 'id' ? t[i++].v : fail();
  const args = (): Arg[] => { need('('); const o: Arg[] = []; while (!eat(')')) { if (eat(',')) continue; if (t[i].k === 'id' && t[i + 1].v === '=' && t[i + 1].k === 'op') { const name = t[i].v; i += 2; o.push({ name, value: expr() }); } else o.push({ value: expr() }); if (!is(')')) need(','); } return o; };
  const params = (): Param[] => { need('('); const o: Param[] = []; while (!eat(')')) { if (eat(',')) continue; o.push({ name: id(), value: eat('=') ? expr() : undefined }); if (!is(')')) need(','); } return o; };
  const lets = (a: Arg[], s: Scope) => { const n = s.child(); for (const x of a) if (x.name) n.set(x.name, named(x.value(n), x.name)); return n; };
  const expr = (): Expr => {
    if (is('function')) { i++; const p = params(), body = expr(); return scope => ({ params: p, body, scope }); }
    if (is('let') && t[i + 1].v === '(') { i++; const a = args(), e = expr(); return s => e(lets(a, s)); }
    if ((is('assert') || is('echo')) && t[i + 1].v === '(') { const echo = t[i++].v === 'echo', a = args(), e = /^[)\],;:}]$/.test(t[i].v) && t[i].k === 'op' ? undefined : expr(); return s => { const v = a.map(x => x.value(s)); if (!echo && !truth(v[0])) throw new Bad(v[1] === undefined ? 'This model stops itself: a check in it failed.' : `This model stops itself: ${show(v[1])}`); return e?.(s); }; }
    const c = or(); if (!eat('?')) return c; const y = expr(); need(':'); const n = expr(); return s => truth(c(s)) ? y(s) : n(s);
  };
  const or = (): Expr => { let a = and(); while (eat('||')) { const l = a, r = and(); a = s => truth(l(s)) || truth(r(s)); } return a; };
  const and = (): Expr => { let a = binary(3); while (eat('&&')) { const l = a, r = binary(3); a = s => truth(l(s)) && truth(r(s)); } return a; };
  const binary = (p: number): Expr => { let a = unary(); for (;;) { const o = t[i].k === 'op' ? BIN[t[i].v] : undefined; if (!o || o[0] < p) return a; i++; const l = a, r = binary(o[0] + 1), f = o[1]; a = s => f(l(s), r(s)); } };
  const unary = (): Expr => { if (eat('-')) { const e = unary(); return s => mul(-1, e(s)); } if (eat('+')) return unary(); if (eat('!')) { const e = unary(); return s => !truth(e(s)); } return power(); };
  const power = (): Expr => { const a = post(); if (!eat('^')) return a; const b = unary(); return s => { const x = a(s), y = b(s); return num(x) && num(y) ? x ** y : undefined; }; };
  const post = (): Expr => {
    let name = t[i].k === 'id' ? t[i].v : '', e = atom();
    for (;;) {
      if (is('(')) { const a = args(), f = e, n = name; name = ''; e = s => { const v = f(s); if (isFn(v)) return call(v, a, s); if (!n) return undefined; const u = s.fns[n]; return u ? call(u, a, s) : s.run.fn(n, a.map(x => x.value(s)), s); }; }
      else if (eat('[')) { const x = expr(), a = e; need(']'); name = ''; e = s => pick(a(s), x(s)); }
      else if (eat('.')) { const k = 'xyz'.indexOf(id()), a = e; name = ''; e = s => pick(a(s), k); } else return e;
    }
  };
  const atom = (): Expr => {
    const k = t[i++]; if (k.k === 'num') { const v = Number(k.v); return () => v; } if (k.k === 'str') return () => k.v;
    if (k.k === 'id') { if (k.v === 'true') return () => true; if (k.v === 'false') return () => false; if (k.v === 'undef') return () => undefined; const n = k.v; return s => s.get(n); }
    if (k.v === '(') { const e = expr(); need(')'); return e; }
    if (k.v === '[') {
      if (eat(']')) return () => []; const parts: Many[] = [], first = item(); if (first.one && eat(':')) { const a = first.one, b = expr(), c = eat(':') ? expr() : undefined; need(']'); return s => { const x = a(s), y = b(s), z = c?.(s); return num(x) && num(y) && (!c || num(z)) ? { from: x, by: c ? y : 1, to: c ? z as number : y } : undefined; }; }
      parts.push(first.many); while (eat(',')) if (!is(']')) parts.push(item().many); need(']'); return s => { const o: Val[] = []; for (const p of parts) p(s, o); return o; };
    } i--; return fail();
  };
  const item = (): { many: Many; one?: Expr } => {
    if (is('(') && t[i + 1].k === 'id' && /^(for|if|each|let)$/.test(t[i + 1].v)) { const back = i; i++; const x = item(); if (!x.one && eat(')')) return x; i = back; }
    if (eat('each')) { const x = item(); return { many: (s, o) => { const l: Val[] = []; x.many(s, l); for (const v of l) for (const y of each(v, s.run)) o.push(y); } }; }
    if (eat('if')) { need('('); const c = expr(); need(')'); const y = item().many, n = eat('else') ? item().many : undefined; return { many: (s, o) => truth(c(s)) ? y(s, o) : n?.(s, o) }; }
    if (is('let') && t[i + 1].v === '(') { const back = i; i++; const a = args(), x = item(); if (x.one) { i = back; const one = expr(); return { one, many: (s, o) => { o.push(one(s)); } }; } return { many: (s, o) => x.many(lets(a, s), o) }; }
    if (is('for')) {
      i++; need('('); const set = (): Arg[] => { const o: Arg[] = []; while (!is(';') && !is(')')) { if (eat(',')) continue; const name = id(); need('='); o.push({ name, value: expr() }); } return o; }, a = set();
      if (eat(';')) { const c = expr(); need(';'); const next = set(); need(')'); const x = item().many; return { many: (s, o) => { for (let n = lets(a, s); truth(c(n)); n = lets(next, n)) { s.run.tick(); x(n, o); } } }; }
      need(')'); const x = item().many; return { many: (s, o) => loop(a, s, n => x(n, o)) };
    }
    const one = expr(); return { one, many: (s, o) => { o.push(one(s)); } };
  };
  const body = (): Stmt[] => { if (eat(';')) return []; if (!eat('{')) return stmt(); const o: Stmt[] = []; while (!eat('}')) { if (t[i].k === 'end') fail(); o.push(...stmt()); } return o; };
  const stmt = (): Stmt[] => {
    if (eat(';')) return []; if (is('{')) return [{ t: 'block', body: body(), mark: '' }];
    if (t[i].k === 'file') { const v = t[i++].v; return [{ t: 'file', include: v[0] === 'i', path: v.slice(v.indexOf('<') + 1, -1) }]; }
    let mark = ''; while (t[i].k === 'op' && '#%*!'.includes(t[i].v)) mark += t[i++].v;
    if (is('{')) return [{ t: 'block', body: body(), mark }];
    if (eat('module')) { const name = id(), p = params(); return [{ t: 'module', name, params: p, body: body() }]; }
    if (is('function') && t[i + 1].k === 'id') { i++; const name = id(), p = params(); need('='); const e = expr(); eat(';'); return [{ t: 'fn', name, params: p, body: e }]; }
    if (eat('if')) { need('('); const test = expr(); need(')'); const yes = body(); return [{ t: 'if', test, yes, no: eat('else') ? body() : [], mark }]; }
    const name = id(); if (eat('=')) { const value = expr(); eat(';'); return [{ t: 'set', name, value }]; }
    const a = args(); return [{ t: 'call', name, args: a, kids: body(), mark }];
  };
  const out: Stmt[] = []; while (t[i].k !== 'end') if (!eat('}')) out.push(...stmt()); return out;
}
/** A function kept in a variable can call itself by that name. */
export const named = (v: Val, name: string): Val => typeof v === 'object' && isFn(v) && !v.self ? { ...v, self: name } : v;
export function loop(a: Arg[], s: Scope, f: (s: Scope) => void, k = 0) { if (k === a.length) return f(s); for (const v of each(a[k].value(s), s.run)) { s.run.tick(); const n = s.child(); if (a[k].name) n.set(a[k].name!, v); loop(a, n, f, k + 1); } }
