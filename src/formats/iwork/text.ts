import type { Pb } from './iwa.ts';
import type { Block, Item, Label, Run } from './model.ts';
import type { Styles } from './styles.ts';

const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
export const roman = (n: number) => { let s = ''; for (const [v, r] of ROMAN) while (n >= v && s.length < 40) { s += r; n -= v; } return s; };
export const letters = (n: number) => { const c = String.fromCharCode(97 + (n - 1) % 26); return c.repeat(Math.min(8, Math.floor((n - 1) / 26) + 1)); };
const CJK = '〇一二三四五六七八九'; const cjk = (n: number) => n < 10 ? CJK[n] : n < 20 ? '十' + (n % 10 ? CJK[n % 10] : '') : n < 100 ? CJK[Math.floor(n / 10)] + '十' + (n % 10 ? CJK[n % 10] : '') : [...String(n)].map(d => CJK[+d]).join('');
/** kind: iWork's number type. Three endings for each: "1." "(1)" "1)". */
export function numeral(kind: number, n: number): string {
  if (kind === 48) return n <= 20 ? String.fromCodePoint(0x245f + n) : `(${n})`; const k = Math.floor(kind / 3), s = k === 0 ? String(n) : k === 1 ? roman(n).toUpperCase() : k === 2 ? roman(n) : k === 3 ? letters(n).toUpperCase() : k === 4 ? letters(n) : k === 5 || k === 10 || k === 11 ? cjk(n) : k === 6 ? String.fromCodePoint(0x3042 + (n - 1) * 2 % 80) : k === 7 ? String.fromCodePoint(0x30a2 + (n - 1) * 2 % 80) : String(n);
  return kind % 3 === 1 ? `(${s})` : kind % 3 === 2 ? `${s})` : k >= 5 && k <= 7 ? `${s}、` : `${s}.`;
}
/** Counts list items per level as the text goes by. */
export class Counter {
  private n: number[] = []; private last = '';
  next(level: number, key: string, start?: number) { if (key !== this.last && level === 0 && start !== undefined) this.n = []; this.last = key; this.n.length = Math.min(this.n.length, level + 1); while (this.n.length <= level) this.n.push(0); return this.n[level] = start !== undefined && start > 0 ? start : this.n[level] + 1; }
  tiers(level: number) { return this.n.slice(0, level + 1).map(v => v || 1); }
  stop() { this.n = []; this.last = ''; }
}

export interface Maker { item(id: number | undefined, inline: boolean): Item | undefined; anchored?: (id: number, at: number) => void; /** Words that only tell the writer what to type. */ hints?: boolean }
type Entry = [at: number, id: number | undefined];
const table = (s: Pb, k: number): Entry[] => (s.m(k)?.ms(1) ?? []).map(e => [e.n(1) ?? 0, e.ref(2)] as Entry).sort((a, b) => a[0] - b[0]);
/** Walks along a sorted table as the text goes forward. */
const cursor = <T>(t: [number, T][]) => { let i = -1; return (at: number): T | undefined => { while (i + 1 < t.length && t[i + 1][0] <= at) i++; return i < 0 ? undefined : t[i][1]; }; };

/** Text of one storage, or of a part of it: paragraphs with their styles, lists, links, notes and what stands in the line. */
export function read(st: Styles, s: Pb | undefined, mk: Maker, from = 0, to = Infinity, depth = 0): Block[] {
  if (!s || depth > 6) return []; const text = s.raw(3).map(v => new TextDecoder().decode(v as Uint8Array)).join(''); if (!text) return []; to = Math.min(to, text.length);
  const ps = table(s, 5); for (let i = 1; i < ps.length; i++) ps[i][1] ??= ps[i - 1][1]; const ls = table(s, 7); for (let i = 1; i < ls.length; i++) ls[i][1] ??= ls[i - 1][1];
  const cs = table(s, 8), at = new Map([...table(s, 9), ...table(s, 16)].map(e => [e[0], e[1]])), sf = table(s, 11), del = table(s, 22), data = (k: number) => (s.m(k)?.ms(1) ?? []).map(e => [e.n(1) ?? 0, [e.n(2) ?? 0, e.n(3) ?? 0]] as [number, number[]]);
  const pc = cursor(ps), lc = cursor(ls), lv = cursor(data(6)), starts = new Map(data(14).map(([a, v]) => [a, v[0]])), out: Block[] = [], count = new Counter();
  const cuts = [...new Set([...cs, ...sf, ...del].map(e => e[0]).concat([...at.keys()].flatMap(a => [a, a + 1])))].sort((a, b) => a - b); let ci = 0; const cc = cursor(cs), fc = cursor(sf), dc = cursor(del);
  for (let p = 0; p <= to;) {
    let e = p; while (e < text.length && !/[\n\u2029\u0004\u0005\f]/.test(text[e])) e++; const mark = text[e], pid = pc(p), level = Math.min(8, lv(p)?.[0] ?? 0), lid = lc(p), begin = p, para = st.para(pid), c = st.char(pid);
    const inside = e >= from && p < to, label = list(st, lid, level, count, starts.get(p)); /* The gap after a bullet is told in letters, not points. */ if (label) label.gap *= c.size ?? 12; if (inside && !(p >= text.length && out.length)) {
      const b: Block = { p: para, c, runs: [], at: p, label: begin < from ? undefined : label }; if (begin < from) b.p = { ...para, first: 0, before: 0 }; let q = Math.max(p, from); const end = Math.min(e, to);
      while (q < end) {
        while (ci < cuts.length && cuts[ci] <= q) ci++; const z = Math.min(end, cuts[ci] ?? end), own = st.char(cc(q)), f = st.s.get(fc(q)), gone = !!dc(q); let t = text.slice(q, z);
        const run: Run = { t: '', c: own }; if (gone) run.gone = true; if (f?.type === 2032 || f?.type === 2039) { const u = f.pb.s(2); if (u && /^(https?|mailto|tel|ftp):/i.test(u)) run.href = u; }
        const a = at.get(q); if (a && t.length) { attach(st, a, run, mk, depth, q); if (run.item || run.note || run.field || run.t) b.runs.push(run); t = t.slice(1).replace(/\ufffc/g, ''); q++; if (!t) continue; const more = { ...run, t, item: undefined, note: undefined, field: undefined }; b.runs.push(more); q = z; continue; }
        run.t = t.replace(/[\ufffc\u000e\u200b]/g, '').replace(/[\u2028\u000b]/g, '\n'); if (run.t) b.runs.push(run); q = z;
      }
      if (mark && /[\u0005\u0004\f]/.test(mark) && e < to) b.brk = true; out.push(b);
    }
    if (e >= text.length) break; p = e + 1; if (p >= to) break;
  }
  if (out.length > 1 && text.length <= to && !out[out.length - 1].runs.length && !out[out.length - 1].label && /[\n\u0004]$/.test(text)) out.pop();
  return out;
}

function list(st: Styles, id: number | undefined, level: number, count: Counter, start: number | undefined): Label | undefined {
  const chain = st.chain(id, [1], []), get = <T>(f: (p: Pb) => T | undefined) => { for (const p of chain) { const v = f(p); if (v !== undefined) return v; } }, kind = get(p => p.has(11) ? p.ns(11)[level] ?? 0 : undefined) ?? 0;
  if (!kind) { if (chain.length && level === 0) count.stop(); return; } const gap = get(p => p.has(12) ? p.ns(12)[level] : undefined) ?? 1, ind = get(p => p.has(13) ? p.ns(13)[level] : undefined) ?? 0, geo = get(p => p.has(14) ? p.ms(14)[level] : undefined), size = geo?.n(1), l: Label = { at: ind, gap };
  if (size !== undefined && Math.abs(size - 1) > .01) l.size = size; const col = get(p => p.b(20) ? null : p.m(21)); if (col) { const k = st.fill({ m: (n: number) => n === 1 ? col : undefined } as unknown as Pb); if (k && 'color' in k) l.color = k.color; }
  if (kind === 3) { const n = count.next(level, String(id), start), t = get(p => p.has(15) ? p.ns(15)[level] : undefined) ?? 0; l.text = get(p => p.has(25) ? !!p.ns(25)[level] : undefined) ? count.tiers(level).join('.') + '.' : numeral(t, n); }
  else if (kind === 2) l.text = get(p => p.has(16) ? p.raw(16).map(v => new TextDecoder().decode(v as Uint8Array))[level] : undefined) ?? '•';
  else { const pic = st.pics(get(p => p.has(17) ? p.ms(17)[level] : undefined)?.m(3)?.n(1)); if (pic) l.pic = pic; else l.text = '•'; } return l;
}

function attach(st: Styles, id: number, run: Run, mk: Maker, depth: number, at: number) {
  const o = st.s.get(id); if (!o) return;
  if (o.type === 2003) { const d = o.pb.ref(1), inner = st.s.get(d)?.pb; let w: Pb | undefined = inner; for (let i = 0; w && i < 5 && !w.m(1)?.m(1); i++) w = w.m(1); const wrap = inner && under(inner)?.m(3), line = !wrap || wrap.b(6) !== false; if (!line && mk.anchored && d) { mk.anchored(d, at); return; } run.item = mk.item(d, true); return; }
  if (o.type === 2008) { run.note = read(st, st.s.go(o.pb, 2), mk, 0, Infinity, depth + 1); run.t = o.pb.s(3) ?? ''; return; }
  if (o.type === 2004 || o.type === 2007 || o.type === 2009 || o.type === 2043 || o.type === 2010) { const t = o.type === 2043 ? o.pb.m(1) : o.pb, kind = t?.n(2), said = o.pb.s(3) ?? t?.s(1); if (kind === 0) run.field = 'page'; else if (kind === 1) run.field = 'pages'; else if (said) run.t = said; return; }
  if (o.type >= 3000 && o.type < 7000) run.item = mk.item(id, true);
}
/** The drawable part that every shape, picture, table and chart carries inside. */
export function under(p: Pb): Pb | undefined { let d: Pb | undefined = p; for (let i = 0; d && i < 6; i++) { const g = d.m(1); if (g && g.m(1)?.has(1) && g.m(2) && g.m(1)!.keys().every(k => k < 3) && typeof g.raw(3)[0] !== 'object') return d; d = g; } }
