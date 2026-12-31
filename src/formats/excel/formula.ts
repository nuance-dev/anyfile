// The arithmetic of the first spreadsheets. Their files keep the formulas and not the answers, so the sheet is worked out again.
export type Val = number | string;
export class Wrong extends Error {}
type Tok = { k: 'n' | 's' | 'c' | 'f' | 'o'; v: string };
const RE = /\s*(?:(\d+\.?\d*(?:e[-+]?\d+)?|\.\d+(?:e[-+]?\d+)?)|"([^"]*)"|(\$?[a-z]{1,2}\$?\d{1,5})(?![a-z(\d])|@?([a-z][a-z\d]*)|(\.{2,3}|<=|>=|<>|!=|==|\*\*|[-+*\/^%(),:?<>=&|~!#]))/iy;
export const place = (s: string): [number, number] => { const m = /^\$?([A-Z]{1,2})\$?(\d+)$/i.exec(s)!; let c = 0; for (const x of m[1].toUpperCase()) c = c * 26 + x.charCodeAt(0) - 64; return [+m[2], c - 1]; };
const RANK: Record<string, number> = { '|': 1, '&': 2, '=': 3, '==': 3, '<': 3, '>': 3, '<=': 3, '>=': 3, '<>': 3, '!=': 3, '#': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6, '^': 7, '**': 7 };
const n = (v: Val) => { if (typeof v === 'string') return 0; if (!Number.isFinite(v)) throw new Wrong('ERROR'); return v; };
const MATH: Record<string, (...a: number[]) => number> = { abs: Math.abs, int: Math.trunc, floor: Math.floor, ceil: Math.ceil, sqrt: Math.sqrt, exp: Math.exp, ln: Math.log, log: Math.log10, log10: Math.log10, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: (a, b) => Math.atan2(a, b), pow: Math.pow, rnd: Math.round, dtr: x => x * Math.PI / 180, rtd: x => x * 180 / Math.PI, hypot: Math.hypot, fabs: Math.abs, pi: () => Math.PI, true: () => 1, false: () => 0,
  round: (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d, pv: (p, r, t) => p * (1 - (1 + r) ** -t) / r, fv: (p, r, t) => p * ((1 + r) ** t - 1) / r, pmt: (p, r, t) => p * r / (1 - (1 + r) ** -t) };

/** flat: every sign weighs the same and the sum is done from left to right, as VisiCalc did. */
export function work(src: string, flat: boolean, cell: (r: number, c: number) => Val | undefined, named: (s: string) => string | undefined = () => undefined): Val {
  const t: Tok[] = []; RE.lastIndex = 0; for (let p = 0; p < src.length;) { RE.lastIndex = p; const m = RE.exec(src); if (!m) { if (!src.slice(p).trim()) break; throw new Wrong('ERROR'); } p = RE.lastIndex; t.push(m[1] ? { k: 'n', v: m[1] } : m[2] !== undefined ? { k: 's', v: m[2] } : m[3] ? { k: 'c', v: m[3] } : m[4] ? { k: 'f', v: m[4] } : { k: 'o', v: m[5] }); if (t.length > 5000) throw new Wrong('ERROR'); }
  let i = 0, deep = 0; const is = (v: string) => t[i]?.k === 'o' && t[i].v === v, eat = (v: string) => is(v) ? (i++, true) : false, need = (v: string) => { if (!eat(v)) throw new Wrong('ERROR'); };
  const between = (a: string, b: string) => { const [r1, c1] = place(a), [r2, c2] = place(b), out: (Val | undefined)[] = []; if ((Math.abs(r2 - r1) + 1) * (Math.abs(c2 - c1) + 1) > 2e5) throw new Wrong('ERROR'); for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) out.push(cell(r, c)); return out; };
  const list = () => { const out: (Val | undefined)[][] = []; if (!eat('(')) return out; if (eat(')')) return out; do { const a = t[i], s = t[i + 1], b = t[i + 2]; if (a?.k === 'c' && s?.k === 'o' && /^(\.{2,3}|:)$/.test(s.v) && b?.k === 'c') { i += 3; out.push(between(a.v, b.v)); } else if (a?.k === 'f' && named(a.v)?.includes(':')) { i++; const [x, y] = named(a.v)!.split(':'); out.push(between(x, y)); } else out.push([ask(0)]); } while (eat(',')); need(')'); return out; };
  function call(f: string): Val {
    const known = named(f); if (known) { const [r, c] = place(known); return cell(r, c) ?? 0; }
    f = f.toLowerCase(); const a = list(), all = a.flat(), nums = all.filter((x): x is number => typeof x === 'number').map(n), sum = nums.reduce((x, y) => x + y, 0), avg = sum / nums.length, first = (k: number) => n(a[k]?.[0] ?? 0);
    switch (f) {
      case 'sum': return sum; case 'min': return nums.length ? nums.reduce((x, y) => Math.min(x, y)) : 0; case 'max': return nums.length ? nums.reduce((x, y) => Math.max(x, y)) : 0; case 'count': return flat ? all.filter(x => x !== undefined).length : nums.length; case 'average': case 'avg': if (!nums.length) throw new Wrong('ERROR'); return avg; case 'prod': return nums.reduce((x, y) => x * y, 1);
      case 'stddev': case 'var': { if (nums.length < 2) return 0; const q = nums.reduce((x, y) => x + (y - avg) ** 2, 0) / (nums.length - 1); return f === 'var' ? q : Math.sqrt(q); }
      case 'npv': return (a[1] ?? []).reduce<number>((x, y, k) => x + n(y ?? 0) / (1 + first(0)) ** (k + 1), 0); case 'if': return n(a[0]?.[0] ?? 0) ? a[1]?.[0] ?? 0 : a[2]?.[0] ?? 0; case 'choose': return a[first(0)]?.[0] ?? 0; case 'and': return +nums.every(Boolean); case 'or': return +nums.some(Boolean); case 'not': return +!first(0);
      case 'error': case 'err': throw new Wrong('ERROR'); case 'na': throw new Wrong('NA'); case 'iserror': case 'isna': return 0;
    }
    const g = Object.hasOwn(MATH, f) ? MATH[f] : undefined; if (!g) throw new Wrong('?'); const v = g(...a.map(x => n(x[0] ?? 0))); if (!Number.isFinite(v)) throw new Wrong('ERROR'); return v;
  }
  function one(): Val {
    if (++deep > 200) throw new Wrong('ERROR'); try {
      const x = t[i++]; if (!x) throw new Wrong('ERROR'); if (x.k === 'n') return +x.v; if (x.k === 's') return x.v; if (x.k === 'f') return call(x.v);
      if (x.k === 'c') { const [r, c] = place(x.v); return cell(r, c) ?? 0; }
      if (x.v === '-') return -n(flat ? one() : ask(7)); if (x.v === '+') return one(); if (x.v === '~' || x.v === '!') return +!n(one()); if (x.v === '(') { const v = ask(0); need(')'); return v; } throw new Wrong('ERROR');
    } finally { deep--; }
  }
  function ask(min: number): Val {
    let a = one();
    for (;;) {
      const o = t[i]; if (o?.k !== 'o') break; if (o.v === '?' && min === 0) { i++; const y = ask(0); need(':'); const z = ask(0); a = n(a) ? y : z; continue; }
      const k = flat && RANK[o.v] ? 1 : RANK[o.v]; if (!k || k <= min && min > 0) break; i++; const b = flat ? one() : ask(k), x = o.v;
      if (x === '#') a = String(a) + String(b); else if (x === '=' || x === '==') a = +(a === b); else if (x === '<>' || x === '!=') a = +(a !== b); else { const p = n(a), q = n(b); a = x === '+' ? p + q : x === '-' ? p - q : x === '*' ? p * q : x === '/' ? p / q : x === '%' ? p % q : x === '^' || x === '**' ? p ** q : x === '<' ? +(p < q) : x === '>' ? +(p > q) : x === '<=' ? +(p <= q) : x === '>=' ? +(p >= q) : x === '&' ? +(!!p && !!q) : +(!!p || !!q); if (!Number.isFinite(a)) throw new Wrong('ERROR'); }
    } return a;
  }
  const v = ask(0); if (i < t.length) throw new Wrong('ERROR'); return v;
}

export interface Source { formula?: string; label?: string; format?: string }
/** Works out a whole sheet. A cell that needs itself is an error, not a loop. */
export function answers(cells: Map<string, Source>, flat: boolean, named?: (s: string) => string | undefined) {
  const done = new Map<string, Val>(), busy = new Set<string>();
  const get = (r: number, c: number): Val | undefined => {
    const k = `${r},${c}`, had = done.get(k); if (had !== undefined) { if (had === 'ERROR' || had === 'NA') { if (cells.get(k)?.formula) throw new Wrong(had); } return had; }
    const s = cells.get(k); if (!s) return undefined; if (s.formula === undefined) return s.label; if (busy.has(k) || busy.size > 400) throw new Wrong('ERROR'); busy.add(k);
    try { const v = work(s.formula, flat, get, named); done.set(k, v); return v; } catch (e) { const w = e instanceof Wrong ? e.message : 'ERROR'; done.set(k, w); throw new Wrong(w); } finally { busy.delete(k); }
  };
  const near = [...cells.keys()].map(k => k.split(',').map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]); for (const [r, c] of near) { try { get(r, c); } catch { /* shown as ERROR in the cell */ } } return (r: number, c: number) => done.get(`${r},${c}`);
}
