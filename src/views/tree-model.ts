// The tree without the page: which row is what, however large the data. Only folded-out parts cost anything.
import type { Json } from '../core/types.ts';

export type Box = Json[] | { [k: string]: Json };
export interface Col { key: string; w: number; right: boolean }
/** Something folded out. It has n rows of its own, plus the rows of whatever is folded out inside it. */
export interface Node {
  id: number; v: Json; up: Node | null; at: number; depth: number; keys: string[] | null; n: number; rows: number;
  kids: Map<number, Node>; shut: Map<number, Node>; order: number[] | null; sums: number[];
  cols: Col[] | null; head: 0 | 1; keyw: number; pack: number; lines: string[] | null; cellw: number;
}
export interface Spot { nd: Node; i: number }   // i is -1 for the line of column names

export const isBox = (v: unknown): v is Box => !!v && typeof v === 'object';
const keyCache = new WeakMap<object, string[]>();
export const keysOf = (v: Box): string[] | null => { if (Array.isArray(v)) return null; let k = keyCache.get(v); if (!k) keyCache.set(v, k = Object.keys(v)); return k; };
export const count = (v: Box) => Array.isArray(v) ? v.length : keysOf(v)!.length;
export const child = (v: Json, i: number): Json => Array.isArray(v) ? v[i] : isBox(v) ? v[keysOf(v)![i]] : v;
const flat = (v: Json) => !isBox(v);
/** Up to n items spread over the whole. */
export const spread = (v: Box, n: number): Json[] => { const c = count(v), out: Json[] = []; for (let i = 0, s = Math.max(1, c / n); i < c && out.length < n; i += s) out.push(child(v, Math.floor(i))); return out; };

/** Many alike become a table: the names they share, or null when they are not alike. */
export function alike(v: Box): string[] | null {
  if (count(v) < 3) return null; const s = spread(v, 80);
  if (s.every(x => Array.isArray(x) && x.length > 1 && x.length <= 16 && x.length === (s[0] as Json[]).length && x.every(flat))) return (s[0] as Json[]).map((_, i) => String(i));
  if (!s.every(x => isBox(x) && !Array.isArray(x))) return null;
  const seen = new Map<string, number>(); let all = 0; for (const x of s) for (const k of keysOf(x as Box)!.slice(0, 200)) { seen.set(k, (seen.get(k) ?? 0) + 1); all++; }
  const keep = [...seen].filter(([, n]) => n >= s.length * .5), held = keep.reduce((a, [, n]) => a + n, 0); return keep.length > 1 && held >= all * .5 ? keep.map(([k]) => k) : null;
}

let ids = 0;
export const node = (v: Json, up: Node | null, at: number): Node => ({ id: ++ids, v, up, at, depth: up ? up.depth + 1 : 0, keys: isBox(v) ? keysOf(v) : null, n: 0, rows: 0, kids: new Map(), shut: new Map(), order: null, sums: [], cols: null, head: 0, keyw: 0, pack: 1, lines: null, cellw: 0 });

const sorted = (nd: Node) => { if (!nd.order) { nd.order = [...nd.kids.keys()].sort((a, b) => a - b); nd.sums = []; let s = 0; for (const i of nd.order) { nd.sums.push(s); s += nd.kids.get(i)!.rows; } } return nd.order; };
/** After anything inside changed size. */
export function recount(nd: Node, deep = false) { let r = nd.head + nd.n; for (const k of nd.kids.values()) { if (deep) recount(k, true); r += k.rows; } nd.rows = r; nd.order = null; }
export function bump(nd: Node | null) { for (; nd; nd = nd.up) recount(nd); }

/** Row number to place. */
export function locate(nd: Node, i: number): Spot {
  for (;;) {
    if (nd.head) { if (i === 0) return { nd, i: -1 }; i--; }
    const o = sorted(nd); let lo = 0, hi = o.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (o[m] + nd.sums[m] <= i) { k = m; lo = m + 1; } else hi = m - 1; }
    if (k < 0) return { nd, i }; const p = o[k] + nd.sums[k], c = nd.kids.get(o[k])!; if (i === p) return { nd, i: o[k] }; if (i > p + c.rows) return { nd, i: i - nd.sums[k] - c.rows }; i -= p + 1; nd = c;
  }
}
/** Place to row number. */
export function rowOf({ nd, i }: Spot): number {
  let r = 0; for (;;) { r += i + (i >= 0 ? nd.head : 1); const o = sorted(nd); let lo = 0, hi = o.length; while (lo < hi) { const m = (lo + hi) >> 1; if (o[m] < i) lo = m + 1; else hi = m; } if (lo) r += nd.sums[lo - 1] + nd.kids.get(o[lo - 1])!.rows; if (!nd.up) return r; r++; i = nd.at; nd = nd.up; }
}
export const pathOf = ({ nd, i }: Spot): number[] => { const p = i < 0 ? [] : [nd.lines ? 0 : i * nd.pack]; if (nd.lines) p.pop(); for (let n: Node | null = nd; n?.up; n = n.up) p.unshift(n.at * n.up.pack); return p; };
export function names(root: Json, path: ArrayLike<number>): (string | number)[] { const out: (string | number)[] = []; let v = root; for (let i = 0; i < path.length && isBox(v); i++) { const k = keysOf(v); out.push(k ? k[path[i]] : path[i]); v = child(v, path[i]); } return out; }
/** The way it would be written in code: users[3].name */
export const written = (p: (string | number)[]) => p.map((k, i) => typeof k === 'number' ? `[${k}]` : /^[\p{L}_$][\p{L}\d_$]*$/u.test(k) ? (i ? '.' : '') + k : `[${JSON.stringify(k)}]`).join('');
export const before = (a: ArrayLike<number>, b: ArrayLike<number>) => { for (let i = 0; i < a.length && i < b.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return a.length < b.length; };

/** Every place whose name or value holds the words, in reading order. Yields now and then so the window stays alive. */
export function* search(root: Json, re: RegExp): Generator<Uint32Array | null> {
  const st: { v: Box; k: string[] | null; n: number; i: number }[] = []; let work = 0; const push = (v: Box) => { const k = Array.isArray(v) ? null : Object.keys(v); st.push({ v, k, n: k ? k.length : (v as Json[]).length, i: 0 }); };
  if (!isBox(root)) { if (re.test(String(root))) yield new Uint32Array(0); return; } push(root);
  while (st.length) {
    const t = st[st.length - 1]; if (t.i >= t.n) { st.pop(); if (st.length) st[st.length - 1].i++; continue; }
    const k = t.k ? t.k[t.i] : '', x = t.k ? (t.v as Record<string, Json>)[k] : (t.v as Json[])[t.i], b = isBox(x);
    if (k && re.test(k) || !b && re.test(typeof x === 'string' ? x : String(x))) yield Uint32Array.from(st, s => s.i);
    if ((work += typeof x === 'string' ? 1 + (x.length >> 6) : 1) > 4000) { work = 0; yield null; }
    if (b && st.length < 4000) push(x); else t.i++;
  }
}
export default () => ({});
