import { Reader, ascii, inflate } from '../../core/bytes.ts';
import type { Bytes, Cell, Json, Opened, View } from '../../core/types.ts';
import { DAY_MS, decoder, room, stamp, type Sheet } from './frame.ts';
import { bunzip2 } from './bzip2.ts';

/* R's own objects, as far as reading needs them. */
interface Obj { t: number; v: any; at?: Map<string, Obj>; object?: boolean }
const NIL: Obj = { t: 254, v: null }, NA_INT = -2147483648;
const latin = decoder('windows-1252'), utf = decoder('utf-8'), strict = new TextDecoder('utf-8', { fatal: true });

export async function unpack(b: Bytes): Promise<Bytes> {
  if (b[0] === 0x1f && b[1] === 0x8b) return inflate(b, 'gzip', 1.5e9); if (b[0] === 0x42 && b[1] === 0x5a && b[2] === 0x68) return bunzip2(b);
  if (b[0] === 0xfd && b[1] === 0x37 && b[2] === 0x7a) { const x = await import('xz-decompress'), Xz = x.XzReadableStream ?? (x as unknown as { default: typeof x }).default.XzReadableStream, s = new Xz(new Blob([b as BlobPart]).stream()); return new Uint8Array(await new Response(s as ReadableStream).arrayBuffer()); }
  if (b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd) return (await import('fzstd')).decompress(b as Uint8Array); return b;
}

/** Three ways to write the same stream: big-endian, native, and one value on each line. */
class Source {
  r: Reader; text: boolean; na = false;
  constructor(b: Bytes, at: number, kind: string) { this.r = new Reader(b, kind === 'B', at); this.text = kind === 'A'; }
  word() { const b = this.r.b; let p = this.r.pos; while (p < b.length && b[p] <= 32) p++; const s = p; while (p < b.length && b[p] > 32) p++; if (s === p) throw new RangeError('past the end'); this.r.pos = p; return ascii(b, s, p - s); }
  int() { if (!this.text) return this.r.i32(); const w = this.word(); return w === 'NA' ? NA_INT : parseInt(w); }
  num(): number | null { this.na = false; if (this.text) { const w = this.word(); return w === 'NA' ? null : w === 'Inf' ? Infinity : w === '-Inf' ? -Infinity : w === 'NaN' ? NaN : +w; } const p = this.r.pos, v = this.r.f64(); return v !== v && this.r.v.getUint32(this.r.le ? p : p + 4, this.r.le) === 1954 ? null : v; }
  raw(n: number): Bytes {
    if (!this.text) return this.r.bytes(n); const b = this.r.b; let p = this.r.pos; while (b[p] <= 32) p++; const out: number[] = [];
    while (out.length < n) { if (p >= b.length) throw new RangeError('past the end'); let c = b[p++]; if (c === 92) { c = b[p++]; if (c >= 48 && c < 56) { let v = c - 48; for (let k = 0; k < 2 && b[p] >= 48 && b[p] < 56; k++) v = v * 8 + b[p++] - 48; c = v; } else c = ({ n: 10, t: 9, v: 11, b: 8, r: 13, f: 12, a: 7 } as Record<string, number>)[String.fromCharCode(c)] ?? c; } out.push(c); } this.r.pos = p; return Uint8Array.from(out);
  }
  octets(n: number) { if (!this.text) return this.r.bytes(n).slice(); return Uint8Array.from({ length: n }, () => parseInt(this.word(), 16)); }
  count(size: number) { let n = this.int(); if (n === -1) n = this.int() * 2 ** 32 + (this.int() >>> 0); if (n < 0 || n * (this.text ? 1 : size) > this.r.left) throw new Error('This R file is damaged.'); return n; }
}

function parse(b: Bytes): Obj {
  let at = 0; if (/^RD[XAB][123]\n$/.test(ascii(b, 0, 5))) at = 5; const kind = String.fromCharCode(b[at]); if (!'XAB'.includes(kind) || b[at + 1] !== 10) throw new Error('not R');
  const s = new Source(b, at + 2, kind), ver = s.int(); s.int(); s.int(); let native = latin; if (ver === 3) { const n = s.int(), e = ascii(s.raw(n)).toLowerCase(); native = /utf-?8/.test(e) ? utf : /^(iso-?8859-1|latin1|cp1252|)$/.test(e) ? latin : decoder(e.replace(/^cp/, 'windows-')); } else if (ver !== 2) throw new Error('This R file is from a version that cannot be read.');
  const refs: Obj[] = []; let deep = 0;
  const attrs = (l: Obj) => { const m = new Map<string, Obj>(); for (const [k, v] of (l.v ?? []) as [string, Obj][]) m.set(k, v); return m; };
  const item = (): Obj => { if (++deep > 1500) throw new Error('This R object is nested too deeply.'); try { return node(s.int()); } finally { deep--; } };
  const wide = (n: number) => { if (n > 4e7) throw new Error('This R object is too large to show.'); };
  const node = (flags: number): Obj => {
    const t = flags & 255, has = !!(flags & 0x200), tag = !!(flags & 0x400), object = !!(flags & 0x100), fin = (v: any): Obj => { const o: Obj = { t, v, object }; if (has) o.at = attrs(item()); return o; };
    switch (t) {
      case 254: case 253: case 252: case 251: case 250: case 242: case 241: case 247: case 248: return { t: t === 254 ? 254 : t, v: null };
      case 255: { const i = flags >> 8 || s.int(); return refs[i - 1] ?? NIL; }
      case 1: { const c = item(), o = { t: 1, v: c.v ?? 'NA' }; refs.push(o); return o; }
      case 249: case 7 * 0 + 243: { s.int(); const n = s.int(), names: string[] = []; for (let i = 0; i < n; i++) names.push(item().v); const o = { t: 249, v: names[0] }; refs.push(o); return o; }
      case 4: { s.int(); const o: Obj = { t: 4, v: null }; refs.push(o); const encl = item(), frame = item(), hash = item(), a = item(); o.v = { frame, hash, encl }; if (a.t === 2) o.at = attrs(a); return o; }
      case 2: case 6: case 3: case 5: case 239: case 240: {
        const out: [string, Obj][] = []; let at0: Map<string, Obj> | undefined, f = flags, last = NIL; const type = t === 239 ? 6 : t === 240 ? 2 : t;
        for (;;) { const k = f & 255; if (k !== 2 && k !== 6 && k !== 240 && k !== 239 && !(k === t && !out.length)) { last = node(f); break; } if (f & 0x200 || k === 240 || k === 239) { const a = attrs(item()); if (!out.length) at0 = a; } const g = f & 0x400 ? item().v : ''; out.push([String(g ?? ''), item()]); if (type === 3 || type === 5) { last = item(); break; } f = s.int(); }
        void tag; if (type === 3) return { t: 3, v: { env: out[0]?.[1], tag: out[0]?.[0], body: last, args: null }, at: at0, object }; return { t: type, v: out, at: at0, object };
      }
      case 9: { const n = s.int(); if (n === -1) return { t, v: null }; const x = s.raw(n); if (flags & 0x8000) return { t, v: utf(x) }; if (flags & 0x4000) return { t, v: latin(x) }; let hi = false; for (let i = 0; i < x.length; i++) if (x[i] > 127) { hi = true; break; } if (!hi) return { t, v: ascii(x) }; try { return { t, v: strict.decode(x) }; } catch { return { t, v: native(x) }; } }
      case 10: case 13: { const n = s.count(4); wide(n); const v = new Int32Array(n); if (s.text || !s.r.le) for (let i = 0; i < n; i++) v[i] = s.int(); else for (let i = 0; i < n; i++) v[i] = s.r.i32(); return fin(v); }
      case 14: { const n = s.count(8); wide(n); const v: (number | null)[] = new Array(n); for (let i = 0; i < n; i++) v[i] = s.num(); return fin(v); }
      case 15: { const n = s.count(16); wide(n); const v: (string | null)[] = []; for (let i = 0; i < n; i++) { const a = s.num(), c = s.num(); v.push(a === null || c === null ? null : `${+a.toPrecision(7)}${c < 0 ? '-' : '+'}${+Math.abs(c).toPrecision(7)}i`); } return fin(v); }
      case 16: { const n = s.count(4); wide(n); const v: (string | null)[] = new Array(n); for (let i = 0; i < n; i++) v[i] = item().v; return fin(v); }
      case 19: case 20: { const n = s.count(4); wide(n); const v: Obj[] = []; for (let i = 0; i < n; i++) v.push(item()); return fin(v); }
      case 24: return fin(s.octets(s.count(1))); case 7: case 8: { const n = s.int(); return fin(ascii(s.raw(n))); } case 25: return fin(null);
      case 22: { const o: Obj = { t, v: null }; refs.push(o); item(); item(); if (has) o.at = attrs(item()); return o; } case 23: { const o: Obj = { t, v: null }; refs.push(o); if (has) o.at = attrs(item()); return o; }
      case 21: { const n = s.int(), reps: Obj[] = new Array(Math.min(Math.max(n, 0), 1e6)); const code = bytecode(reps); return fin(code); }
      case 238: return altrep(item(), item(), item());
    }
    throw new Error('This R file holds something that cannot be read.');
  };
  /* Compiled functions carry the code they were made from as their first constant. */
  const bytecode = (reps: Obj[]): Obj => { item(); const n = s.int(); if (n < 0 || n > 1e7) throw new Error('This R file is damaged.'); let first = NIL; for (let i = 0; i < n; i++) { const t = s.int(); let v: Obj; if (t === 21) v = bytecode(reps); else if (t === 6 || t === 2 || t === 244 || t === 243 || t === 240 || t === 239) v = lang(t, reps); else v = node(t === 21 ? 21 : (s.int())); if (!i) first = v; } return first; };
  const lang = (t: number, reps: Obj[]): Obj => {
    if (t === 243) return reps[s.int()] ?? NIL; if (t !== 6 && t !== 2 && t !== 244 && t !== 240 && t !== 239) return node(s.int());
    let pos = -1; if (t === 244) { pos = s.int(); t = s.int(); } let a: Obj | null = null; if (t === 240 || t === 239) { a = item(); t = t === 240 ? 2 : 6; } const o: Obj = { t, v: [] }; if (a) o.at = attrs(a); if (pos >= 0) reps[pos] = o; const g = item(), car = lang(s.int(), reps), cdr = lang(s.int(), reps); o.v = [[g.v ?? '', car], ...(Array.isArray(cdr.v) && (cdr.t === 2 || cdr.t === 6) ? cdr.v : [])]; return o;
  };
  const altrep = (info: Obj, state: Obj, a: Obj): Obj => {
    const cls = String((info.v?.[0]?.[1] as Obj | undefined)?.v ?? ''), first = (o: Obj): Obj => o.t === 2 ? o.v[0]?.[1] ?? NIL : o.t === 19 ? o.v[0] ?? NIL : o; let o: Obj;
    if (/^compact_(int|real)seq$/.test(cls)) { const [n, from, step] = state.v as number[]; wide(n); const v = cls === 'compact_intseq' ? new Int32Array(n) : new Array(n); for (let i = 0; i < n; i++) v[i] = from + i * step; o = { t: cls === 'compact_intseq' ? 13 : 14, v }; }
    else if (cls === 'deferred_string') { const x = first(state); o = { t: 16, v: Array.from(x.v as ArrayLike<number | null>, i => i === null || i === NA_INT ? null : String(i)) }; } else if (cls.startsWith('wrap_')) o = { ...first(state) }; else throw new Error('This R file holds something that cannot be read.');
    if (a.t === 2) o.at = new Map([...(o.at ?? []), ...attrs(a)]); return o;
  };
  return item();
}

/* From objects to what R would print */
const strs = (o?: Obj): (string | null)[] | null => o && o.t === 16 ? o.v : null, classes = (o: Obj) => strs(o.at?.get('class')) ?? [], is = (o: Obj, c: string) => classes(o).includes(c), atomic = (o: Obj) => [10, 13, 14, 15, 16, 24].includes(o.t), len = (o: Obj): number => o.v?.length ?? 0;
function cells(o: Obj, max = Infinity): Cell[] {
  const n = Math.min(len(o), max), out: Cell[] = new Array(n), v = o.v;
  if (o.t === 19 || o.t === 20) { for (let i = 0; i < n; i++) out[i] = brief(v[i]); return out; }
  const levels = is(o, 'factor') ? strs(o.at?.get('levels')) : null; if (levels) { for (let i = 0; i < n; i++) out[i] = v[i] === NA_INT ? null : levels[v[i] - 1] ?? null; return out; }
  const day = is(o, 'Date'), when = is(o, 'POSIXct'), hms = is(o, 'hms') || is(o, 'difftime') || is(o, 'ITime'), zone = when ? strs(o.at?.get('tzone'))?.[0] || 'UTC' : '';
  if (is(o, 'integer64')) { const d = new DataView(new ArrayBuffer(8)); for (let i = 0; i < n; i++) { d.setFloat64(0, v[i] ?? NaN); const x = d.getBigInt64(0); out[i] = x === -(2n ** 63n) ? null : x < 9007199254740992n && x > -9007199254740992n ? Number(x) : String(x); } return out; }
  let local: Intl.DateTimeFormat | null = null; if (when && zone !== 'UTC' && zone !== 'GMT') try { local = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'medium' }); } catch { /* an unknown zone reads as UTC */ }
  let plainDay = when; if (when) for (let i = 0; i < n; i++) if (v[i] !== null && v[i] % 86400) { plainDay = false; break; }
  for (let i = 0; i < n; i++) { let x = v[i]; if (x === null || (o.t === 13 || o.t === 10) && x === NA_INT) { out[i] = null; continue; } if (o.t === 10) { out[i] = !!x; continue; } if (o.t === 24) { out[i] = (x as number).toString(16).padStart(2, '0'); continue; } if (day) x = stamp(Math.floor(x) * DAY_MS, 'yyyy-MM-dd') ?? x; else if (when) x = local && !plainDay && Math.abs(x) < 8e12 ? local.format(x * 1000) : stamp(x * 1000, plainDay ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm:ss') ?? x; else if (hms && typeof x === 'number' && is(o, 'hms')) x = `${String(Math.floor(x / 3600)).padStart(2, '0')}:${String(Math.floor(x % 3600 / 60)).padStart(2, '0')}:${String(Math.floor(x % 60)).padStart(2, '0')}`; out[i] = x !== x ? 'NaN' : x; }
  return out;
}
const brief = (o: Obj): Cell => { if (o.t === 254) return null; if (atomic(o)) { const c = cells(o, 21); return len(o) === 1 ? c[0] : c.slice(0, 20).map(x => x ?? 'NA').join(', ') + (len(o) > 20 ? ', …' : ''); } const s = sheet('', o, false); if (s) return `${s.total ?? s.rows.length - 1} × ${s.rows[0].length} table`; return typeof show(o) === 'string' ? (show(o) as string).slice(0, 300) : `list of ${len(o)}`; };

const YEAR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Anything that prints as rows and columns. */
function sheet(name: string, o: Obj, lone: boolean): Sheet | null {
  const dim = o.at?.get('dim'), names = strs(o.at?.get('names'));
  if (o.t === 19 && (is(o, 'data.frame') || o.at?.has('row.names') && names)) {
    const cols: { n: string; v: Cell[] }[] = [], rn = o.at?.get('row.names'), first = (o.v as Obj[]).map(c => { const d = c.at?.get('dim'); return d && atomic(d) ? d.v[0] : is(c, 'data.frame') ? len(c.v[0] ?? NIL) : is(c, 'POSIXlt') ? len(c.v[0]) : len(c); }), n = first.length ? Math.max(...first) : 0, read = room(n, Math.max(1, len(o)));
    (o.v as Obj[]).forEach((c, i) => { const nm = names?.[i] ?? `V${i + 1}`, s = is(c, 'data.frame') || c.at?.get('dim')?.v?.length === 2 ? sheet('', c, false) : null; if (s) s.rows[0].forEach((h, j) => cols.push({ n: `${nm}.${h}`, v: s.rows.slice(1).map(r => r[j]) })); else cols.push({ n: nm, v: is(c, 'POSIXlt') ? lt(c) : cells(c, read) }); });
    const rows = strs(rn), own = rows && rows.length === n && rows.some((r, i) => r !== String(i + 1)); if (own) cols.unshift({ n: '', v: rows }); const out: Cell[][] = [cols.map(c => c.n)]; for (let i = 0; i < read; i++) out.push(cols.map(c => c.v[i] ?? null));
    return { name, header: true, rows: out, ...(read < n ? { total: n } : {}) };
  }
  if (atomic(o) && dim && dim.v.length === 2) {
    const [r, c] = dim.v as [number, number], v = cells(o), dn = o.at?.get('dimnames'), rn = dn?.v ? strs(dn.v[0]) : null, cn = dn?.v ? strs(dn.v[1]) : null, read = room(r, c); if (r * c !== v.length || c > 20000) return null; const out: Cell[][] = [[...(rn ? [''] : []), ...Array.from({ length: c }, (_, j) => cn?.[j] ?? `[,${j + 1}]`)]];
    for (let i = 0; i < read; i++) { const row: Cell[] = rn ? [rn[i]] : []; for (let j = 0; j < c; j++) row.push(v[i + j * r]); out.push(row); } return { name, header: true, rows: out, ...(read < r ? { total: r } : {}) };
  }
  const tsp = o.at?.get('tsp'); if (atomic(o) && tsp?.v?.length === 3 && !dim) {
    const [from, , f] = tsp.v as number[], v = cells(o); if (f === 12 || f === 4) { const heads = f === 12 ? YEAR : ['Qtr1', 'Qtr2', 'Qtr3', 'Qtr4'], y0 = Math.floor(from + 1e-6), off = Math.round((from - y0) * f), rows: Cell[][] = [['', ...heads]]; for (let i = -off; i < v.length; i += f) rows.push([String(y0 + (i + off) / f), ...heads.map((_, j) => v[i + j] ?? null)]); return { name, header: true, rows }; }
    return { name, header: true, rows: [['Time', name || 'Value'], ...v.map((x, i): Cell[] => [+(from + i / f).toPrecision(10), x])] };
  }
  if (lone && atomic(o) && len(o) > 1 && (!dim || dim.v.length === 1)) { const v = cells(o, 2e6), nm = names ?? strs(o.at?.get('dimnames')?.v?.[0]); return { name, header: true, rows: [nm ? ['Name', 'Value'] : [name || 'Value'], ...v.map((x, i): Cell[] => nm ? [nm[i] ?? '', x] : [x])], ...(len(o) > v.length ? { total: len(o) } : {}) }; }
  return null;
}
const lt = (o: Obj): Cell[] => { const [s, m, h, d, mo, y] = (o.v as Obj[]).map(x => x.v as number[]); return Array.from(y, (_, i) => y[i] === NA_INT ? null : stamp(Date.UTC(1900 + y[i], mo[i % mo.length], d[i % d.length], h[i % h.length], m[i % m.length], s[i % s.length]), 'yyyy-MM-dd HH:mm:ss')); };

/* Code back to text */
const RANK: Record<string, number> = { '<-': 1, '=': 1, '<<-': 1, '~': 3, '||': 4, '|': 4, '&&': 5, '&': 5, '==': 7, '!=': 7, '<': 7, '>': 7, '<=': 7, '>=': 7, '+': 8, '-': 8, '*': 9, '/': 9, ':': 11, '^': 13, $: 15, '@': 15, '::': 16, ':::': 16 };
const sym = (s: string) => /^[A-Za-z.][\w.]*$/.test(s) ? s : `\`${s}\``, quote = (s: string | null) => s === null ? 'NA' : JSON.stringify(s);
function code(o: Obj, ind = '', depth = 0): string {
  if (depth > 200) return '…'; const go = (x: Obj) => code(x, ind, depth + 1), args = (l: [string, Obj][]) => l.map(([k, v]) => v.t === 251 ? k ? `${sym(k)} = ` : '' : (k ? `${sym(k)} = ` : '') + go(v)).join(', ');
  if (o.t === 254) return 'NULL'; if (o.t === 1) return sym(o.v); if (o.t === 21) return go(o.v); if (o.t === 7 || o.t === 8) return o.v; if (o.t === 3) return closure(o); if (o.t === 249) return `<environment: ${o.v}>`; if (o.t === 4 || o.t === 253 || o.t === 242) return '<environment>';
  if (atomic(o)) { const v = Array.from(o.v as ArrayLike<any>).slice(0, 50).map(x => x === null || x === NA_INT ? 'NA' : o.t === 16 ? quote(x) : o.t === 10 ? x ? 'TRUE' : 'FALSE' : o.t === 13 ? `${x}L` : String(x)); return v.length === 1 ? v[0] : v.length ? `c(${v.join(', ')})` : `${({ 10: 'logical', 13: 'integer', 14: 'numeric', 16: 'character' } as Record<number, string>)[o.t] ?? 'raw'}(0)`; }
  if (o.t === 6) {
    const l = o.v as [string, Obj][], f = l[0][1], a = l.slice(1), n = f.t === 1 ? f.v as string : '', x = (i: number) => a[i] ? go(a[i][1]) : '', deeper = (i: number) => code(a[i][1], `${ind}    `, depth + 1);
    if (n === '{') return a.length ? `{\n${a.map((_, i) => `${ind}    ${deeper(i)}`).join('\n')}\n${ind}}` : '{\n' + ind + '}'; if (n === '(') return `(${x(0)})`; if (n === 'if') return `if (${x(0)}) ${x(1)}${a[2] ? `${a[1][1].t === 6 && a[1][1].v[0][1].v === '{' ? ' ' : `\n${ind}`}else ${x(2)}` : ''}`; if (n === 'for') return `for (${x(0)} in ${x(1)}) ${x(2)}`; if (n === 'while') return `while (${x(0)}) ${x(1)}`; if (n === 'repeat') return `repeat ${x(0)}`; if (n === 'break' || n === 'next') return n;
    if (n === 'function') { const g = a[0]?.[1]; return `function(${g?.t === 2 ? args(g.v).replace(/ = (?=,|$)/g, '') : ''}) ${x(1)}`; } if (n === '[') return `${x(0)}[${args(a.slice(1))}]`; if (n === '[[') return `${x(0)}[[${args(a.slice(1))}]]`;
    if ((n in RANK || /^%.*%$/.test(n)) && a.length === 2) { const r = RANK[n] ?? 10, side = (i: number) => { const y = a[i][1], m = y.t === 6 && y.v.length === 3 && y.v[0][1].t === 1 ? RANK[y.v[0][1].v] ?? (/^%.*%$/.test(y.v[0][1].v) ? 10 : 99) : 99; return m < r || m === r && i && r > 1 ? `(${x(i)})` : x(i); }, tight = r > 9 && n in RANK; return `${side(0)}${tight ? n : ` ${n} `}${side(1)}`; } if (/^[-+!~?]$/.test(n) && a.length === 1) return n + x(0);
    return `${f.t === 1 ? sym(n) : f.t === 3 ? `(${go(f)})` : go(f)}(${args(a)})`;
  }
  if (o.t === 2 || o.t === 19 || o.t === 20) { const l: [string, Obj][] = o.t === 2 ? o.v : (o.v as Obj[]).map((v, i) => [strs(o.at?.get('names'))?.[i] ?? '', v]); return `list(${args(l.slice(0, 100))})`; } return `<${o.t === 25 ? 'S4 object' : o.t === 22 ? 'pointer' : 'object'}>`;
}
function closure(o: Obj): string { const lines = srcref(o); if (lines) return lines; const tag = o.v.args as Obj | null; const f = tag?.t === 2 ? (tag.v as [string, Obj][]).map(([k, v]) => v.t === 251 ? sym(k) : `${sym(k)} = ${code(v)}`).join(', ') : ''; return `function(${f}) ${code(o.v.body)}`; }
/** When R kept the source text, that is the best picture of a function. */
function srcref(o: Obj): string | null {
  const s = o.at?.get('srcref'); if (!s || s.t !== 13 || s.v.length < 6) return null; const env = s.at?.get('srcfile'); if (env?.t !== 4) return null; const vars = envVars(env), l = strs(vars.get('lines')), [a, , b] = s.v as number[], [, , , , c, d] = s.v as number[]; if (!l) return null; const all = l.length === 1 ? (l[0] ?? '').split('\n') : l.map(x => x ?? ''), cut = all.slice(a - 1, b); if (!cut.length) return null; cut[cut.length - 1] = [...cut[cut.length - 1]].slice(0, d).join(''); cut[0] = [...cut[0]].slice(c - 1).join(''); return cut.join('\n');
}
const envVars = (e: Obj): Map<string, Obj> => { const m = new Map<string, Obj>(), add = (l?: Obj) => { if (l?.t === 2) for (const [k, v] of l.v) m.set(k, v); }; add(e.v?.frame); if (e.v?.hash?.t === 19) for (const b of e.v.hash.v) add(b); return m; };

/** For the tree: what is left when nothing prints as a table. */
function show(o: Obj, depth = 0, seen = new Set<Obj>()): Json {
  if (o.t === 254) return null; if (o.t === 5) return '<promise>'; if ([1, 3, 6, 7, 8, 21].includes(o.t)) return code(o); if (seen.has(o) || depth > 40) return '…';
  if (atomic(o)) { const d = o.at?.get('dim'); if (d?.v?.length === 2) { const t = sheet('', o, false); if (t && t.rows.length <= 200) return t.rows.slice(1).map(r => Object.fromEntries(r.map((x, i) => [String(t.rows[0][i] || 'row'), x as Json]))); } const n = len(o), v = cells(o, 1000) as Json[], nm = strs(o.at?.get('names')); if (nm && n > 0 && n <= 1000) return Object.fromEntries(v.map((x, i) => [uniq(nm, i), x])); if (n === 1) return v[0]; return n > 1000 ? [...v, `… ${n - 1000} more`] : v; }
  const next = new Set(seen).add(o); if (o.t === 19 || o.t === 20) { if (is(o, 'data.frame')) { const s = sheet('', o, false)!; return s.rows.slice(1, 201).map(r => Object.fromEntries(r.map((x, i) => [String(s.rows[0][i] || 'row'), x as Json]))); } if (is(o, 'POSIXlt')) return lt(o); const nm = strs(o.at?.get('names')), v = (o.v as Obj[]).slice(0, 5000).map(x => show(x, depth + 1, next)); return nm ? Object.fromEntries(v.map((x, i) => [uniq(nm, i), x])) : v; }
  if (o.t === 2) return Object.fromEntries((o.v as [string, Obj][]).map(([k, v], i) => [k || String(i + 1), show(v, depth + 1, next)])); if (o.t === 4) return Object.fromEntries([...envVars(o)].map(([k, v]) => [k, show(v, depth + 1, next)])); if (o.t === 25) return Object.fromEntries([...(o.at ?? [])].map(([k, v]) => [k, show(v, depth + 1, next)])); return `<${o.t === 249 ? o.v : 'object'}>`;
}
const uniq = (nm: (string | null)[], i: number) => { const k = nm[i]; return k ? nm.indexOf(k) === i ? k : `${k} (${i + 1})` : String(i + 1); };

export async function rdata(b: Bytes, name: string): Promise<Opened> {
  const x = await unpack(b), top = parse(x), many = /^RD/.test(ascii(x, 0, 2)); let objs: [string, Obj][] = many && top.t === 2 ? top.v : [['', top]]; const sheets: Sheet[] = [], rest: [string, Obj][] = [];
  if (!many && top.t === 19 && !sheet('', top, true) && len(top) && (top.v as Obj[]).every(o => sheet('', o, false))) { const nm = strs(top.at?.get('names')); objs = (top.v as Obj[]).map((o, i) => [nm?.[i] || `Table ${i + 1}`, o]); }
  if (!objs.length) throw new Error('This R file is empty.'); objs = objs.filter(([k]) => k !== '.Random.seed' || objs.length === 1);
  for (const [k, o] of objs) { const s = sheet(k || name.replace(/\.[^.]*$/, ''), o, true); if (s && s.rows[0].length) sheets.push(s); else rest.push([k, o]); }
  const tree = (l: [string, Obj][]): View => { const fns = l.every(([, o]) => o.t === 3); if (fns) return { kind: 'text', lang: 'r', text: l.map(([k, o]) => (k ? `${sym(k)} <- ` : '') + closure(o)).join('\n\n') + '\n' }; return { kind: 'tree', root: l.length === 1 && !l[0][0] ? show(l[0][1]) : Object.fromEntries(l.map(([k, o]) => [k, show(o)])) }; };
  const facts = { ...(many ? { Objects: objs.length } : {}), ...(sheets.length === 1 && !rest.length ? { Rows: sheets[0].total ?? sheets[0].rows.length - 1, Columns: sheets[0].rows[0].length } : {}) };
  if (!sheets.length) return { view: tree(rest), facts }; return { view: { kind: 'table', sheets }, facts, ...(rest.length ? { also: [{ name: 'Other objects', view: tree(rest) }] } : {}) };
}
