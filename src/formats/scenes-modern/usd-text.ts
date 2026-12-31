// USD as people read it (.usda), and the shape both kinds of USD file are read into. Tuples and lists of tuples are flat lists of numbers: the type says how many belong together.
export type Val = number | string | boolean | null | number[] | string[] | ArrayLike<number> | { [k: string]: Val } | Val[];
export interface Prop { type: string; value?: () => Val; samples?: () => [number, () => Val][]; targets?: string[]; interp?: string; elem?: number }
export interface Arc { asset: string; path: string }
export interface Spec { name: string; how: 'def' | 'over' | 'class'; type: string; refs: Arc[]; payloads: Arc[]; inherits: string[]; pick: Record<string, string>; sets: Map<string, Map<string, Spec>>; props: Map<string, Prop>; kids: Spec[]; off?: boolean; kidOrder?: string[] }
export interface Layer { root: Spec; meta: Record<string, Val> }
export const spec = (name: string, how: Spec['how'] = 'def', type = ''): Spec => ({ name, how, type, refs: [], payloads: [], inherits: [], pick: {}, sets: new Map(), props: new Map(), kids: [] });

class Path { p: string; constructor(p: string) { this.p = p; } }
class Asset { a: string; constructor(a: string) { this.a = a; } }

export function parseText(s: string): Layer {
  let i = 0; const n = s.length, bad = (w: string): never => { throw new Error(`the scene is damaged near line ${s.slice(0, i).split('\n').length}: ${w}`); };
  const ws = () => { for (;;) { const c = s.charCodeAt(i); if (c <= 32 || c === 0x3b) i++; else if (c === 35) { i = s.indexOf('\n', i); if (i < 0) i = n; } else if (c === 47 && s[i + 1] === '*') { i = s.indexOf('*/', i); i = i < 0 ? n : i + 2; } else break; if (i >= n) break; } };
  const peek = (c: string) => { ws(); return s[i] === c; }, eat = (c: string) => { if (!peek(c)) return false; i++; return true; }, need = (c: string) => { if (!eat(c)) bad(`expected ${c}`); };
  const word = () => { ws(); const f = i; while (i < n) { const c = s.charCodeAt(i); if (c > 127 || (c >= 48 && c <= 58) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 46 || c === 45 || c === 43 || c === 33) i++; else break; } if (f === i) bad('expected a name'); return s.slice(f, i); };
  const str = () => { const q = s[i], long = s.startsWith(q.repeat(3), i); if (long) { const e = s.indexOf(q.repeat(3), i + 3), t = s.slice(i + 3, e < 0 ? n : e); i = e < 0 ? n : e + 3; return t; } let o = ''; for (i++; i < n && s[i] !== q; i++) { if (s[i] === '\\') { i++; o += s[i] === 'n' ? '\n' : s[i] === 't' ? '\t' : s[i]; } else o += s[i]; } i++; return o; };
  const number = /[+-]?(?:inf|nan|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/y;
  const numb = () => { number.lastIndex = i; const m = number.exec(s); if (!m) bad('expected a number'); i += m![0].length; const v = +m![0]; return Number.isNaN(v) ? /inf/.test(m![0]) ? m![0][0] === '-' ? -Infinity : Infinity : NaN : v; };
  const tuple = (o: number[]) => { need('('); while (!eat(')')) { if (i >= n) bad('cut short'); if (peek('(')) tuple(o); else o.push(numb()); eat(','); } };
  const val = (depth = 0): Val => {
    ws(); const c = s[i]; if (depth > 40) bad('too deep'); if (c === '"' || c === "'") return str(); if (c === '(') { const o: number[] = []; tuple(o); return o; } if (c === '@') { const long = s.startsWith('@@@', i), q = long ? '@@@' : '@', e = s.indexOf(q, i + q.length); if (e < 0) bad('cut short'); const a = s.slice(i + q.length, e); i = e + q.length; return new Asset(a) as unknown as Val; } if (c === '<') { const e = s.indexOf('>', i); if (e < 0) bad('cut short'); const p = s.slice(i + 1, e); i = e + 1; return new Path(p) as unknown as Val; }
    if (c === '{') return dict(depth + 1);
    if (c === '[') { i++; ws(); if (s[i] === '(' || /[\d+\-.]/.test(s[i] ?? '') || /(?:inf|nan)\b/y.test(s.slice(i, i + 4))) { const o: number[] = []; while (!eat(']')) { if (i >= n) bad('cut short'); if (s[i] === '(') tuple(o); else o.push(numb()); eat(','); } return o; } const o: Val[] = []; while (!eat(']')) { if (i >= n) bad('cut short'); o.push(val(depth + 1)); eat(','); } return o; }
    if (/[\d+\-.]/.test(c ?? '')) return numb(); const w = word(); return w === 'true' || w === 'True' ? true : w === 'false' || w === 'False' ? false : w === 'None' ? null : w === 'inf' ? Infinity : w === 'nan' ? NaN : w;
  };
  const dict = (depth = 0): { [k: string]: Val } => { need('{'); const o: { [k: string]: Val } = {}; while (!eat('}')) { if (i >= n) bad('cut short'); word(); if (s[i] === '[') i = s.indexOf(']', i) + 1; ws(); const k = s[i] === '"' || s[i] === "'" ? str() : word(); need('='); o[k] = plain(val(depth)); eat(','); } return o; };
  const plain = (v: Val): Val => v instanceof Asset ? v.a : v instanceof Path ? v.p : Array.isArray(v) && v.length && typeof v[0] === 'object' ? (v as Val[]).map(plain) : v;
  const paths = (v: Val): string[] => (Array.isArray(v) ? v as Val[] : [v]).map(x => x instanceof Path ? x.p : typeof x === 'string' ? x : '').filter(Boolean);
  const arcs = (): Arc[] => { const one = (): Arc | null => { ws(); let asset = '', path = ''; if (s[i] === '@') asset = (val() as unknown as Asset).a; ws(); if (s[i] === '<') path = (val() as unknown as Path).p; else if (!asset) { word(); return null; } if (peek('(')) skip(); return { asset, path }; }, o: Arc[] = []; if (eat('[')) while (!eat(']')) { if (i >= n) bad('cut short'); const a = one(); if (a) o.push(a); eat(','); } else { const a = one(); if (a) o.push(a); } return o; };
  /** Passes over a bracketed part, minding strings. */
  const skip = () => { ws(); const o = s[i], c = o === '(' ? ')' : o === '{' ? '}' : ']'; let d = 0; for (; i < n; i++) { const x = s[i]; if (x === '"' || x === "'") { str(); i--; } else if (x === '#') { i = s.indexOf('\n', i); if (i < 0) { i = n; return; } } else if (x === o) d++; else if (x === c && !--d) { i++; return; } } };
  const OPS = new Set(['prepend', 'append', 'add', 'delete', 'reorder']);
  const meta = (each: (k: string, op: string) => void) => { if (!eat('(')) return; while (!eat(')')) { if (i >= n) bad('cut short'); ws(); if (s[i] === '"' || s[i] === "'") { str(); eat(','); continue; } let k = word(), op = ''; if (OPS.has(k) && !peek('=')) { op = k; k = word(); } if (!eat('=')) { eat(','); continue; } each(k, op); eat(','); } };
  const primMeta = (p: Spec) => meta((k, op) => {
    if (k === 'references' || k === 'payload') { const a = arcs(); if (op !== 'delete') (k === 'payload' ? p.payloads : p.refs)[op === 'prepend' ? 'unshift' : 'push'](...a); } else if (k === 'inherits' || k === 'specializes') { const v = paths(val()); if (op !== 'delete') p.inherits.push(...v); } else if (k === 'variants') { for (const [a, b] of Object.entries(dict())) p.pick[a] = String(b); } else if (k === 'active') { if (val() === false) p.off = true; } else val();
  });
  const body = (p: Spec, depth: number) => {
    if (depth > 200) bad('too deep');
    while (!eat('}')) {
      if (i >= n) { if (depth) bad('cut short'); return; } let w = word();
      if (w === 'def' || w === 'over' || w === 'class') { ws(); let type = ''; if (s[i] !== '"' && s[i] !== "'") type = word(); ws(); const k = spec(str(), w, type); primMeta(k); need('{'); body(k, depth + 1); p.kids.push(k); continue; }
      if (w === 'variantSet') { ws(); const name = str(), m = new Map<string, Spec>(); need('='); need('{'); while (!eat('}')) { if (i >= n) bad('cut short'); ws(); const v = spec(str(), 'over'); primMeta(v); need('{'); body(v, depth + 1); m.set(v.name, v); } p.sets.set(name, m); continue; }
      let op = ''; if (w === 'reorder') { word(); need('='); val(); continue; } if (OPS.has(w)) { op = w; w = word(); } while (w === 'uniform' || w === 'custom' || w === 'varying' || w === 'config') w = word(); let type = w; if (s[i] === '[') { i += 2; type += '[]'; }
      let name = word(); if (name === 'uniform') name = word(); let tail = ''; const dot = name.lastIndexOf('.'); if (dot > 0) { tail = name.slice(dot + 1); name = name.slice(0, dot); } let q = p.props.get(name); if (!q) p.props.set(name, q = { type });
      if (eat('=')) { if (tail === 'timeSamples') { need('{'); const l: [number, () => Val][] = []; while (!eat('}')) { if (i >= n) bad('cut short'); ws(); const t = numb(); need(':'); const v = plain(val()); l.push([t, () => v]); eat(','); } q.samples = () => l; } else if (tail === 'connect' || type === 'rel') { const v = paths(val()); if (op !== 'delete') q.targets = v; } else if (tail) val(); else { const v = plain(val()); if (v !== null) q.value = () => v; } }
      const it = q; if (peek('(')) meta(k => { const v = val(); if (k === 'interpolation') it.interp = String(v); else if (k === 'elementSize') it.elem = +(v as number); });
    }
  };
  if (!s.startsWith('#usda')) bad('not a USD scene'); i = s.indexOf('\n'); if (i < 0) i = n; const root = spec(''), top: Record<string, Val> = {}; meta(k => { if (k === 'subLayers') top[k] = arcs().map(a => a.asset); else top[k] = plain(val()); }); ws(); if (i < n) body(root, 0); return { root, meta: top };
}
