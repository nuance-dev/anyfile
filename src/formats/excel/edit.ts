// Changing a workbook. The file is not written anew: only the changed cells, and the formulas that follow from them, are replaced in the parts they lie in. Charts, macros, styles and everything unknown stay as they were.
import type { WorkBook, WorkSheet } from '@e965/xlsx';
import { decodeText, Zip } from '../../core/bytes.ts';
import { SPAN } from './grid.ts';
import { rezip } from '../../core/rezip.ts';
import type { Bytes, Cell, Change, Editor } from '../../core/types.ts';
import { Err, refs, Sheets, type Ref, type Val } from '../tables-text/formula.ts';

type Raw = { t: string; v?: unknown; w?: string; z?: string | number; f?: string; F?: string };
type F = typeof import('numfmt');
/** Where a sheet of the view lies in the workbook: its name there, the sheet row of each row, and the first column. */
export interface Place { name: string; rows: number[]; left: number }
export interface Tools { F: F; value(q: Raw): Cell; /** Workbooks from old Macs count days from 1904. */ shift: number }
interface State { v: Val; f?: string }
interface Spot { from: number; to: number; tag: string; in: string }
interface Row { from: number; head: number; end: number; tag: string; shut: boolean; cells: Map<number, Spot> }
interface Part { path: string; xml: string; p: string; rows: Map<number, Row>; order: number[]; body: [number, number]; empty: boolean; locked: boolean; heads: { path: string; r: number; c: number; c2: number }[] }

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ''), text = (s: string) => esc(s).replace(/\r\n?/g, '\n');
/** Functions newer than the file format carry a mark in it, which nobody types. */
const NEW = new Set('ACOT ARABIC BASE BINOM.DIST BYCOL BYROW CEILING.MATH CHISQ.TEST CHOOSECOLS CHOOSEROWS COMBINA CONCAT CONFIDENCE.T COVARIANCE.P COVARIANCE.S CSC DAYS DECIMAL DROP EXPAND F.TEST FILTERXML FLOOR.MATH FORECAST.LINEAR FORMULATEXT HSTACK IFNA IFS ISFORMULA ISOWEEKNUM LAMBDA LET MAKEARRAY MAP MAXIFS MINIFS MODE.SNGL NORM.DIST NORM.INV NORM.S.DIST NORM.S.INV NUMBERVALUE PERCENTILE.EXC PERCENTILE.INC PERCENTRANK.INC QUARTILE.EXC QUARTILE.INC RANDARRAY RANK.AVG RANK.EQ REDUCE SCAN SEC SEQUENCE SHEET SHEETS SORTBY STDEV.P STDEV.S SWITCH T.DIST T.INV T.TEST TAKE TEXTAFTER TEXTBEFORE TEXTJOIN TEXTSPLIT TOCOL TOROW UNICHAR UNICODE UNIQUE VAR.P VAR.S VSTACK WRAPCOLS WRAPROWS XLOOKUP XMATCH XOR'.split(' '));
const marked = (f: string) => f.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|([A-Za-z_][\w.]*)(?=\()/g, (m, n?: string) => !n ? m : /^(FILTER|SORT)$/i.test(n) ? `_xlfn._xlws.${n}` : NEW.has(n.toUpperCase()) ? `_xlfn.${n}` : m);
const attr = (tag: string, n: string) => new RegExp(`\\s${n}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1], plain = (s: string) => s.replace(/&(lt|gt|quot|apos|amp|#x?[\da-f]+);/gi, (_, e: string) => e[0] === '#' ? String.fromCodePoint(/x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1)) : ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' } as Record<string, string>)[e]);
const letters = (c: number) => { let s = ''; for (c++; c; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s; }, number = (s: string) => { let n = 0; for (const c of s) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; }, address = (r: number, c: number) => letters(c) + (r + 1);
const place = (a: string): [number, number] => { const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(a); return m ? [+m[2] - 1, number(m[1])] : [-1, -1]; }, K = 16384, key = (s: number, r: number, c: number) => (s * 1048576 + r) * K + c;
const dateLike = (z: string, f: F) => z !== 'General' && f.isDateFormat(z);
const same = (a: Val, b: Val) => a === b || a instanceof Err && b instanceof Err && a.code === b.code;
// Allow rounding differences only when checking our calculator against the original cache.
// Even a one-unit change to a large balance must reach the file and dependent formulas.
const agrees = (a: Val, b: Val) => same(a, b) || typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)) || (a ?? '') === (b ?? '');
const CODES: Record<number, string> = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A', 43: '#GETTING_DATA' }, LINKS = /<(?:\w+:)?Relationship\b[^>]*>/g;

export async function workbook(bytes: Bytes, wb: WorkBook, places: Place[], { F, value, shift }: Tools): Promise<Editor> {
  const zip = new Zip(bytes), names = wb.SheetNames, lower = new Map(names.map((n, i) => [n.toLowerCase(), i])), utf = new TextEncoder(), read = async (p: string) => decodeText(await zip.read(p));
  if (zip.list().some(e => /^_xmlsignatures\//i.test(e.path))) throw new Error('This workbook is signed. A change would break the signature.');
  const beside = (at: string, to: string) => { if (to[0] === '/') return to.slice(1); const p = at.split('/').slice(0, -1); for (const x of to.split('/')) if (x === '..') p.pop(); else if (x !== '.') p.push(x); return p.join('/'); }, links = async (p: string) => { const at = p.replace(/([^/]+)$/, '_rels/$1.rels'); return zip.has(at) ? [...(await read(at)).matchAll(LINKS)].map(m => ({ id: attr(m[0], 'Id'), type: attr(m[0], 'Type') ?? '', to: beside(p, plain(attr(m[0], 'Target') ?? '')) })) : []; };
  const root = (await links('')).find(l => l.type.endsWith('/officeDocument'))?.to ?? 'xl/workbook.xml', book = await read(root), rel = await links(root), styles = rel.find(l => l.type.endsWith('/styles'))?.to, chain = rel.find(l => l.type.endsWith('/calcChain'))?.to, paths = new Map([...book.matchAll(/<(?:\w+:)?sheet\b[^>]*>/g)].map(m => [plain(attr(m[0], 'name') ?? ''), rel.find(l => l.id === attr(m[0], '\\w+:id'))?.to]));
  let look = styles && zip.has(styles) ? await read(styles) : ''; const old = look, parts = new Map<number, Part>();

  /* What is in the cells: the workbook as it was read, and over it what changed since. */
  const sheet = (s: number) => wb.Sheets[names[s]] as WorkSheet & { '!data'?: Raw[][]; '!protect'?: unknown; '!merges'?: { s: { r: number; c: number }; e: { r: number; c: number } }[] }, cell = (s: number, r: number, c: number) => sheet(s)?.['!data']?.[r]?.[c];
  const first = (s: number, r: number, c: number): State => { const q = cell(s, r, c); return { v: !q || q.v === undefined || q.v === null ? null : q.t === 'e' ? new Err(CODES[q.v as number] ?? '#VALUE!') : q.t === 'z' ? null : q.v as Val, f: q?.f }; };
  const now = new Map<number, State>(), wrote = new Set<number>(), dress = new Map<number, number>(), state = (s: number, r: number, c: number) => now.get(key(s, r, c)) ?? first(s, r, c), split = (k: number): [number, number, number] => { const c = k % K, n = (k - c) / K; return [Math.floor(n / 1048576), n % 1048576, c]; };
  const tall = new Map<number, [number, number]>(), extent = (s: number) => { let e = tall.get(s); if (!e) { const d = sheet(s)?.['!data'] ?? []; let w = 0; for (const r of d) if (r && r.length > w) w = r.length; tall.set(s, e = [d.length, w]); } return e; };
  const known = (wb.Workbook?.Names ?? []) as { Name: string; Ref: string; Sheet?: number }[], named = (n: string, s: number) => (known.find(x => x.Sheet === s && x.Name.toLowerCase() === n.toLowerCase()) ?? known.find(x => x.Sheet === undefined && x.Name.toLowerCase() === n.toLowerCase()))?.Ref;
  const mind = () => new Sheets({ get: (n, r, c) => state(lower.get(n.toLowerCase())!, r, c).v, size: n => extent(lower.get(n.toLowerCase())!), has: n => lower.has(n.toLowerCase()), name: (n, s) => named(n, lower.get(s.toLowerCase())!) });

  /* Which formulas look at which cells */
  type Rule = { refs: { s: number; r: Ref }[]; sure: boolean }; const rules = new Map<number, Rule>(), single = new Map<number, Set<number>>(), ranges = new Map<number, { s: number; r: Ref; k: number }[]>(), loose = new Set<number>(), trust = new Map<number, boolean>(), late = new Set<number>();
  const learn = (k: number, f: string) => { const [s] = split(k), g = refs(f, n => named(n, s)), l: Rule = { sure: g.sure, refs: [] }; for (const r of g.refs) { const at = r.sheet === undefined ? s : lower.get(r.sheet.toLowerCase()); if (at === undefined) { l.sure = false; continue; } l.refs.push({ s: at, r }); if (r.one) { const x = key(at, r.r, r.c); let u = single.get(x); if (!u) single.set(x, u = new Set()); u.add(k); } else { let u = ranges.get(at); if (!u) ranges.set(at, u = []); u.push({ s: at, r, k }); } } if (!l.sure) loose.add(k); rules.set(k, l); };
  const forget = (k: number) => { const l = rules.get(k); if (!l) return; for (const { s, r } of l.refs) if (r.one) single.get(key(s, r.r, r.c))?.delete(k); else ranges.set(s, ranges.get(s)!.filter(x => x.k !== k)); rules.delete(k); loose.delete(k); trust.delete(k); late.delete(k); };
  let formulas = 0; names.forEach((_, s) => sheet(s)?.['!data']?.forEach((row, r) => row?.forEach((q, c) => { if (q?.f) { formulas++; learn(key(s, r, c), q.f); } })));
  /** Everything that follows from these cells, each one after what it needs. What goes round in a circle comes out in `round`. */
  function follow(from: number[]) {
    const seen = new Set(from), need = new Map<number, number>(), next = new Map<number, number[]>(), line = [...from];
    for (let i = 0; i < line.length; i++) { const u = line[i], [s, r, c] = split(u), to = new Set(single.get(u)); for (const x of ranges.get(s) ?? []) if (r >= x.r.r && r <= x.r.r2 && c >= x.r.c && c <= x.r.c2) to.add(x.k); next.set(u, [...to]); for (const v of to) { need.set(v, (need.get(v) ?? 0) + 1); if (!seen.has(v)) { seen.add(v); line.push(v); } } if (line.length > 3e5) throw new Error('Too much depends on this cell to change it here.'); }
    const order: number[] = [], go = line.filter(k => !need.get(k)); for (let i = 0; i < go.length; i++) { order.push(go[i]); for (const v of next.get(go[i]) ?? []) { const n = need.get(v)! - 1; need.set(v, n); if (!n) go.push(v); } } return { order, round: line.filter(k => need.get(k)) };
  }
  const work = (m: Sheets, k: number): Val | undefined => { const [s, r, c] = split(k), f = state(s, r, c).f; try { const v = m.work(f!, names[s], r, c); return v === null ? 0 : v; } catch { return undefined; } };

  /* What a cell looks like */
  const xfs = () => { const b = /<(?:\w+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:\w+:)?cellXfs>/.exec(look)?.[1] ?? ''; return b.match(/<(?:\w+:)?xf\b(?:[^>]*\/>|[\s\S]*?<\/(?:\w+:)?xf>)/g) ?? []; }; let forms: string[] | null = null;
  const codes = () => forms ??= xfs().map(x => { const n = +(attr(/^<[^>]*>/.exec(x)![0], 'numFmtId') ?? 0), own = [...look.matchAll(/<(?:\w+:)?numFmt\b[^>]*>/g)].find(m => +attr(m[0], 'numFmtId')! === n); return own ? plain(attr(own[0], 'formatCode') ?? 'General') : n === 14 ? 'm/d/yyyy' : F.getFormatFromId(n) ?? 'General'; });
  /** The same look with another way to write numbers. */
  function restyle(s: number, code: string): number {
    const list = xfs(), have = codes(), base = list[s]; if (!base) return s; const rest = (x: string) => x.replace(/\s(numFmtId|applyNumberFormat)="[^"]*"/g, ''), twin = list.findIndex((x, i) => have[i] === code && rest(x) === rest(base)); if (twin >= 0) return twin;
    const p = /<(\w+:)?cellXfs\b/.exec(look)![1] ?? '', used = [...look.matchAll(/<(?:\w+:)?numFmt\b[^>]*>/g)].map(m => +attr(m[0], 'numFmtId')!); let id = code === 'm/d/yyyy' ? 14 : Array.from({ length: 49 }, (_, i) => i + 1).find(i => i !== 14 && F.getFormatFromId(i) === code) ?? 0;
    if (!id) { id = Math.max(163, ...used) + 1; const one = `<${p}numFmt numFmtId="${id}" formatCode="${esc(code)}"/>`; look = /<(?:\w+:)?numFmts\b/.test(look) ? look.replace(/<((?:\w+:)?)numFmts\b[^>]*?\/?>(?:([\s\S]*?)<\/(?:\w+:)?numFmts>)?/, (_, q, b = '') => `<${q}numFmts count="${used.length + 1}">${b}${one}</${q}numFmts>`) : look.replace(/(<(?:\w+:)?styleSheet\b[^>]*>)/, `$1<${p}numFmts count="1">${one}</${p}numFmts>`); }
    const clone = rest(base).replace(/^<((?:\w+:)?)xf\b/, `<$1xf numFmtId="${id}" applyNumberFormat="1"`); look = look.replace(/<((?:\w+:)?)cellXfs\b[^>]*>([\s\S]*?)<\/(?:\w+:)?cellXfs>/, (_, q, b) => `<${q}cellXfs count="${list.length + 1}">${b}${clone}</${q}cellXfs>`); forms = null; return list.length;
  }
  async function part(s: number): Promise<Part> {
    const had = parts.get(s); if (had) return had; const path = paths.get(names[s]); if (!path || !zip.has(path)) throw new Error('This sheet cannot be changed here.'); if (zip.entries.get(path)!.size > 1.2e8) throw new Error('This sheet is too big to change here.');
    const xml = await read(path), open = /<((?:\w+:)?)sheetData\s*(\/?)>/.exec(xml); if (!open) throw new Error('This sheet cannot be changed here.'); const p = open[1], from = open.index + open[0].length, to = open[2] ? from : xml.indexOf(`</${p}sheetData>`, from), rows = new Map<number, Row>(), order: number[] = [], RE = new RegExp(`<${p}row\\b[^>]*>|</${p}row>|<${p}c\\b[^>]*?(?:/>|>)`, 'g'), shut = `</${p}c>`; RE.lastIndex = from; let row: Row | null = null, r = -1, c = -1;
    for (let m; (m = RE.exec(xml)) && m.index < to;) { const g = m[0]; if (g[1] === '/') { row!.end = m.index; row = null; } else if (g.startsWith(`<${p}row`)) { r = +(attr(g, 'r') ?? r + 2) - 1; c = -1; const self = g.endsWith('/>'); row = { from: m.index, head: RE.lastIndex, end: RE.lastIndex, tag: g, shut: self, cells: new Map() }; rows.set(r, row); order.push(r); if (self) row = null; } else if (row) { const a = attr(g, 'r'); c = a ? place(a)[1] : c + 1; let inner = ''; if (!g.endsWith('/>')) { const z = xml.indexOf(shut, RE.lastIndex); inner = xml.slice(RE.lastIndex, z); RE.lastIndex = z + shut.length; } row.cells.set(c, { from: m.index, to: RE.lastIndex, tag: g, in: inner }); } }
    const heads: Part['heads'] = []; for (const l of await links(path)) if (l.type.endsWith('/table') && zip.has(l.to)) { const t = /<(?:\w+:)?table\b[^>]*>/.exec(await read(l.to))?.[0] ?? '', [a, b] = (attr(t, 'ref') ?? '').split(':').map(place); if (a && attr(t, 'headerRowCount') !== '0') heads.push({ path: l.to, r: a[0], c: a[1], c2: (b ?? a)[1] }); }
    const lock = /<(?:\w+:)?sheetProtection\b[^>]*>/.exec(xml)?.[0], o: Part = { path, xml, p, rows, order, body: open[2] ? [open.index, from] : [from, to], empty: !!open[2], locked: !!lock && /\ssheet="(1|true)"/.test(lock), heads }; parts.set(s, o); return o;
  }
  const styleOf = (p: Part, s: number, r: number, c: number) => { const own = dress.get(key(s, r, c)); if (own !== undefined) return own; const x = (r: number) => { const q = p.rows.get(r)?.cells.get(c); return q && +(attr(q.tag, 's') ?? 0); }; return x(r) ?? dress.get(key(s, r - 1, c)) ?? x(r - 1) ?? 0; };
  const codeOf = (s: number, r: number, c: number) => { const p = parts.get(s), q = cell(s, r, c); return p ? codes()[styleOf(p, s, r, c)] ?? 'General' : String(q?.z ?? 'General'); };
  const show = (s: number, r: number, c: number): Cell => { const { v, f } = state(s, r, c), z = codeOf(s, r, c); if (v === null) return f && now.has(key(s, r, c)) ? '=' + f : null; if (v instanceof Err) return v.code; return value({ t: typeof v === 'number' ? 'n' : typeof v === 'boolean' ? 'b' : 's', v, z }); };

  /** What a person typed, read the way a spreadsheet does, but careful: a code such as 007 or 1-2 stays text. */
  function typed(t: string, z: string): { st: State; z?: string } {
    if (t === '') return { st: { v: null } }; if (t[0] === '=' && t.length > 1) return { st: { v: null, f: t.slice(1).trim() } }; if (t[0] === "'") return { st: { v: t.slice(1) } }; if (z === '@') return { st: { v: t } }; if (/^(true|false)$/i.test(t)) return { st: { v: /^t/i.test(t) } }; const code = Object.values(CODES).find(e => e === t.toUpperCase()); if (code) return { st: { v: new Err(code) } };
    const s = t.trim(), day = dateLike(z, F); if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s) && !/^[-+]?0\d/.test(s) && s.replace(/\D/g, '').length < 16) return { st: { v: z.includes('%') ? +(+s / 100).toPrecision(15) : +s } };
    if (!/\d/.test(s) || /^0\d+$/.test(s) || /^\d{16,}$/.test(s)) return { st: { v: t } }; const dmy = day && z.toLowerCase().indexOf('d') < z.toLowerCase().search(/m/) && z.toLowerCase().includes('d'), got = F.parseValue(s, { locale: dmy ? 'en-GB' : 'en-US' }) as { value: unknown; format?: string; formatId?: number } | undefined, x = got && { v: got.value, z: got.format ?? (got.formatId === 14 ? 'm/d/yyyy' : got.formatId === undefined ? undefined : F.getFormatFromId(got.formatId) ?? undefined) }; if (!x || typeof x.v !== 'number' || !x.z && z === 'General') return { st: { v: t } };
    const when = F.isDateFormat(x.z ?? 'General'); if (when && !day && !/\d{4}|:/.test(s)) return { st: { v: t } }; const v = when && !SPAN.test(x.z ?? '') && Math.abs(x.v) >= 1 ? x.v - shift : x.v; return { st: { v }, z: z === 'General' ? x.z : undefined };
  }
  const seat = (l: { s: number; r: number; c: number }): [number, number, number] => { const p = places[l.s], n = p.rows.length; return [names.indexOf(p.name), l.r < n ? p.rows[l.r] : (n ? p.rows[n - 1] : -1) + l.r - n + 1, l.c + p.left]; };
  const back = places.map(p => ({ s: names.indexOf(p.name), rows: new Map(p.rows.map((r, i) => [r, i])), p })), tell = (ks: Iterable<number>): Change[] => { const o: Change[] = []; for (const k of ks) { const [s, r, c] = split(k), i = back.findIndex(b => b.s === s); if (i < 0) continue; const b = back[i], n = b.p.rows.length, y = b.rows.get(r) ?? (r > (b.p.rows[n - 1] ?? -1) ? n + r - (b.p.rows[n - 1] ?? -1) - 1 : -1); if (y < 0 || c < b.p.left) continue; o.push({ s: i, r: y, c: c - b.p.left, v: show(s, r, c), late: late.has(k) || undefined }); } return o; };
  type Step = { k: number; a?: State; b: State; za?: number; zb?: number }; const done: Step[][] = [], gone: Step[][] = [];
  function apply(l: Step[], undo: boolean): Change[] {
    const ks = l.map(x => x.k); for (const x of l) if (state(...split(x.k)).f) forget(x.k);
    for (const x of l) { const f = (undo ? x.a ?? first(...split(x.k)) : x.b).f; if (f) learn(x.k, f); }
    const { order, round } = follow([...new Set([...ks, ...loose])]), mine = new Set(ks), m = mind(); for (const k of [...order, ...round]) if (!mine.has(k) && !trust.has(k)) { const v = rules.get(k)?.sure ? work(m, k) : undefined; trust.set(k, v !== undefined && agrees(v, state(...split(k)).v)); }   // a formula that does not give what the file says is not understood well enough to work out again
    for (const x of l) { const st = undo ? x.a : x.b, z = undo ? x.za : x.zb; if (st) now.set(x.k, { ...st }); else now.delete(x.k); if (z === undefined) dress.delete(x.k); else dress.set(x.k, z); wrote.add(x.k); const [s, r, c] = split(x.k), e = extent(s); e[0] = Math.max(e[0], r + 1); e[1] = Math.max(e[1], c + 1); }
    const n = mind(); for (const k of order) { const rule = rules.get(k); if (!rule) { late.delete(k); continue; } const [s, r, c] = split(k), old = state(s, r, c), stale = rule.refs.some(x => x.r.one && late.has(key(x.s, x.r.r, x.r.c))) || [...late].some(q => { const [a, b, d] = split(q); return rule.refs.some(x => x.s === a && b >= x.r.r && b <= x.r.r2 && d >= x.r.c && d <= x.r.c2); }), v = (mine.has(k) ? rule.sure : trust.get(k)) && !stale ? work(n, k) : undefined; if (v === undefined) late.add(k); else { late.delete(k); if (!same(v, old.v) || mine.has(k)) now.set(k, { v, f: old.f }); } }
    for (const k of round) late.add(k); return tell(new Set([...ks, ...order, ...round]));
  }

  function patch(p: Part, s: number): string {
    const { xml } = p, by = new Map<number, Map<number, string | null>>(), cut: [number, number, string][] = [], shared = new Set<string>(), q = p.p; let grew = false;
    const put = (r: number, c: number, x: string | null) => { let m = by.get(r); if (!m) by.set(r, m = new Map()); m.set(c, x); }, body = (v: Val, f?: string): [string, string] => { const g = f === undefined ? '' : `<${q}f>${text(marked(f))}</${q}f>`; return v === null ? ['', g] : v instanceof Err ? [' t="e"', `${g}<${q}v>${esc(v.code)}</${q}v>`] : typeof v === 'boolean' ? [' t="b"', `${g}<${q}v>${+v}</${q}v>`] : typeof v === 'number' ? ['', `${g}<${q}v>${v}</${q}v>`] : f !== undefined ? [' t="str"', `${g}<${q}v>${text(v)}</${q}v>`] : [' t="inlineStr"', `<${q}is><${q}t xml:space="preserve">${text(v)}</${q}t></${q}is>`]; };
    const full = (r: number, c: number, v: Val, f?: string) => { const z = styleOf(p, s, r, c), [t, b] = body(v, f); return !b && !z ? null : `<${q}c r="${address(r, c)}"${z ? ` s="${z}"` : ''}${t}${b ? `>${b}</${q}c>` : '/>'}`; };
    for (const k of wrote) { const [a, r, c] = split(k); if (a !== s) continue; const { v, f } = state(s, r, c), was = p.rows.get(r)?.cells.get(c); if (was) { const g = new RegExp(`<${q}f\\b[^>]*t="shared"[^>]*>`).exec(was.in)?.[0]; if (g && attr(g, 'ref')) shared.add(attr(g, 'si') ?? ''); } put(r, c, now.has(k) ? full(r, c, v, f) : was ? xml.slice(was.from, was.to) : null); }
    for (const [k, { v }] of now) { const [a, r, c] = split(k), was = p.rows.get(r)?.cells.get(c); if (a !== s || wrote.has(k) || !was) continue; const f = new RegExp(`<${q}f\\b(?:[^>]*/>|[\\s\\S]*?</${q}f>)`).exec(was.in)?.[0] ?? '', [t, b] = body(v, ''); put(r, c, was.tag.replace(/\st="[^"]*"/, '').replace(/\s*\/?>$/, `${t}>`) + f + b.slice(b.indexOf(`</${q}f>`) + q.length + 4) + `</${q}c>`); }
    if (shared.size) for (const [r, row] of p.rows) for (const [c, x] of row.cells) { const g = x.in.includes('shared') && new RegExp(`<${q}f\\b[^>]*t="shared"[^>]*?(/>|>[\\s\\S]*?</${q}f>)`).exec(x.in); if (!g || !shared.has(attr(g[0], 'si') ?? '') || wrote.has(key(s, r, c)) && now.has(key(s, r, c))) continue; const own = first(s, r, c).f; if (own === undefined) continue; const at = by.get(r)?.get(c) ?? xml.slice(x.from, x.to); put(r, c, at.replace(g[0], () => `<${q}f>${text(marked(own))}</${q}f>`)); }
    const fresh: [number, string][] = []; for (const [r, m] of by) {
      const row = p.rows.get(r), cs = [...m].sort((a, b) => a[0] - b[0]); if (!row || row.shut) { const x = cs.map(c => c[1] ?? '').join(''); if (!x && !row) continue; grew = true; if (row) cut.push([row.from, row.head, row.tag.replace(/\sspans="[^"]*"/, '').replace(/\s*\/>$/, '>') + x + `</${q}row>`]); else fresh.push([r, `<${q}row r="${r + 1}">${x}</${q}row>`]); continue; }
      const have = [...row.cells].sort((a, b) => a[0] - b[0]); for (const [c, x] of cs) { const was = row.cells.get(c); if (was) cut.push([was.from, was.to, x ?? '']); else if (x) { const after = have.find(h => h[0] > c); cut.push([after ? after[1].from : row.end, after ? after[1].from : row.end, x]); if (/\sspans=/.test(row.tag)) { cut.push([row.from, row.head, row.tag.replace(/\sspans="[^"]*"/, '')]); row.tag = row.tag.replace(/\sspans="[^"]*"/, ''); } grew = true; } }
    }
    const sorted = p.order.slice().sort((a, b) => a - b); for (const [r, x] of fresh.sort((a, b) => a[0] - b[0])) { const next = sorted.find(n => n > r), at = next === undefined ? p.empty ? p.body[1] : p.body[1] : p.rows.get(next)!.from; cut.push([at, at, x]); }
    const out: string[] = []; let i = 0; cut.map((x, n) => [x, n] as const).sort((a, b) => a[0][0] - b[0][0] || a[0][1] - b[0][1] || a[1] - b[1]).forEach(([[a, b, x]]) => { out.push(xml.slice(i, a), x); i = b; }); out.push(xml.slice(i)); let o = out.join('');
    if (p.empty && fresh.length) o = o.replace(new RegExp(`<${q}sheetData\\s*/>((?:<${q}row[\\s\\S]*</${q}row>)?)`), `<${q}sheetData>$1</${q}sheetData>`); return grew ? o.replace(/<(?:\w+:)?dimension\b[^>]*\/>/, '') : o;
  }

  return {
    raw(vs, vr, vc) { const [s, r, c] = seat({ s: vs, r: vr, c: vc }), { v, f } = state(s, r, c), z = codeOf(s, r, c); if (f) return '=' + f; if (v === null) return ''; if (v instanceof Err) return v.code; if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'; if (typeof v === 'string') return /^[='']/.test(v) ? "'" + v : v; if (dateLike(z, F)) { const d = v + (/[dy]/i.test(z) ? shift : 0); return SPAN.test(z) ? F.format('[h]:mm:ss', v) : /[dy]/i.test(z) ? F.format(v % 1 ? 'yyyy-mm-dd hh:mm:ss' : 'yyyy-mm-dd', d) : F.format('hh:mm:ss', v); } return z.includes('%') ? `${+(v * 100).toPrecision(15)}%` : String(v); },
    async set(l) {
      const step: Step[] = []; for (const x of l) {
        const [s, r, c] = seat(x), p = await part(s), q = cell(s, r, c); if (p.locked) throw new Error('This sheet is protected.'); if (r < 0 || r > 1048575 || c > 16383) throw new Error('A sheet ends here.');
        const m = sheet(s)['!merges']?.find(m => r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c); if (m && (m.s.r !== r || m.s.c !== c)) { if (x.t === '') continue; throw new Error('This cell is part of a bigger one.'); } if (q?.F && q.F !== address(r, c) && q.F !== `${address(r, c)}:${address(r, c)}`) throw new Error('One formula fills several cells here.'); if (/<(?:\w+:)?f\b[^>]*t="dataTable"/.test(p.rows.get(r)?.cells.get(c)?.in ?? '')) throw new Error('One formula fills several cells here.');
        if (p.heads.some(h => h.r === r && c >= h.c && c <= h.c2)) throw new Error('This is the name of a column in an Excel table. Excel has to change it.');
        const k = key(s, r, c), had = state(s, r, c), z0 = styleOf(p, s, r, c), z = codes()[z0] ?? 'General', t = typed(x.t, z), z1 = t.z ? restyle(z0, t.z) : z0; if (!t.st.f && !had.f && same(t.st.v, had.v) || t.st.f !== undefined && t.st.f === had.f) continue; step.push({ k, a: now.get(k), b: t.st, za: dress.get(k), zb: z1 });
      } if (!step.length) return []; const out = apply(step, false); done.push(step); gone.length = 0; return out;
    },
    undo() { const l = done.pop(); if (!l) return null; gone.push(l); return apply(l, true); }, redo() { const l = gone.pop(); if (!l) return null; done.push(l); return apply(l, false); },
    save() {
      if (!done.length) return bytes.slice();
      const change = new Map<string, Bytes | null>(); let turned = false; for (const k of wrote) if (state(...split(k)).f !== first(...split(k)).f) turned = true;
      const pages = new Set([...wrote, ...now.keys()].map(k => split(k)[0])); return (async () => {
        for (const s of pages) { const p = await part(s); change.set(p.path, utf.encode(patch({ ...p, rows: new Map([...p.rows].map(([k, v]) => [k, { ...v }])) }, s))); } if (look !== old && styles) change.set(styles, utf.encode(look));
        let b = book; if (formulas || rules.size) { b = /<(?:\w+:)?calcPr\b/.test(b) ? b.replace(/<((?:\w+:)?)calcPr\b([^>]*?)(\/?)>/, (_, q, a, z) => `<${q}calcPr${a.replace(/\sfullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"${z}>`) : b.replace(/(<\/(?:(\w+):)?definedNames>|<\/(?:(\w+):)?sheets>(?![\s\S]*<\/(?:\w+:)?definedNames>))/, (m, _, x, y) => `${m}<${x ?? y ? (x ?? y) + ':' : ''}calcPr fullCalcOnLoad="1"/>`); change.set(root, utf.encode(b)); }
        if (turned && chain && zip.has(chain)) { change.set(chain, null); const at = root.replace(/([^/]+)$/, '_rels/$1.rels'); change.set(at, utf.encode((await read(at)).replace(LINKS, m => attr(m, 'Type')?.endsWith('/calcChain') ? '' : m))); change.set('[Content_Types].xml', utf.encode((await read('[Content_Types].xml')).replace(/<(?:\w+:)?Override\b[^>]*>/g, m => attr(m, 'PartName') === '/' + chain ? '' : m))); }
        return rezip(bytes, change);
      })();
    },
  };
}
