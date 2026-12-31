// Text cut into cells by a character: which character, which quotes, which line is the header, and the reading itself.
import type { Cell, Opened } from '../../core/types.ts';
import { editor } from './edit.ts';
import { CELLS, count, notes, table, type Facts, type Sheet, type Source } from './text.ts';

export interface Dialect { d: string; q?: string; esc?: boolean }
/** Reads rows from `from` until `most` cells or `lines` rows. Stray quotes are common in real files, so a quote only counts when it closes properly. */
export function rows(t: string, { d, q = '"', esc }: Dialect, from = 0, most = CELLS, lines = Infinity, mark = false, spans?: number[][]): { rows: string[][]; at: number } {
  const D = d === ' ' ? 32 : d.charCodeAt(0), Q = q ? q.charCodeAt(0) : -1, out: string[][] = [], n = t.length, gaps = d === ' '; let i = from, cells = 0, lost = 0, row: string[] = [], where: number[] = [];
  const end = (c: number) => c === D || c === 10 || c === 13 || c !== c;
  while (i < n && out.length < lines && cells < most) {
    if (gaps) while (t.charCodeAt(i) === 32 || t.charCodeAt(i) === 9) i++;
    const began = i; let c = t.charCodeAt(i), cell: string | undefined, s = i; if (c === 32 && Q > 0 && !gaps) { while (t.charCodeAt(s) === 32) s++; if (t.charCodeAt(s) !== Q) s = i; else c = Q; }
    if (c === Q) {
      let e = s + 1, twice = false, odd = false; const line = lost > 3 ? ((x: number) => x < 0 ? n : x)(t.indexOf('\n', s)) : n;
      for (;;) {
        e = t.indexOf(q, e); if (e < 0 || e >= line) { e = -1; lost++; break; }
        if (esc && t.charCodeAt(e - 1) === 92) {
          let b = e - 1; while (b > s + 1 && t.charCodeAt(b - 1) === 92) b--;
          if ((e - b) % 2) { e++; continue; }
        }
        if (t.charCodeAt(e + 1) === Q) { twice = true; e += 2; continue; }
        let a = e + 1; if (!gaps) while (t.charCodeAt(a) === 32) a++; if (end(t.charCodeAt(a)) || gaps && t.charCodeAt(a) === 9) { cell = t.slice(s + 1, e); if (odd && /[\n\r]/.test(cell)) { cell = undefined; break; } i = a; break; } odd = true; e++;
      }
      if (cell !== undefined) { if (twice) cell = cell.replaceAll(q + q, q); if (esc) cell = cell.replace(/\\(["'\\])/g, '$1'); if (mark) cell = '\0' + cell; }
    }
    if (cell === undefined) { let e = i; if (gaps) for (; e < n; e++) { const k = t.charCodeAt(e); if (k === 32 || k === 9 || k === 10 || k === 13) break; } else for (; e < n; e++) { const k = t.charCodeAt(e); if (k === D || k === 10 || k === 13) break; } cell = t.slice(i, e); i = e; if (gaps) while (t.charCodeAt(i) === 32 || t.charCodeAt(i) === 9) i++; }
    row.push(cell); if (spans) where.push(began, i); c = t.charCodeAt(i); if (c === D && !gaps) { i++; if (i < n) continue; row.push(''); if (spans) where.push(n, n); } else if (gaps && c === c && c !== 10 && c !== 13) continue;
    if (c === 13 && t.charCodeAt(i + 1) === 10) i++; if (c === 10 || c === 13) i++; if (row.length > 1 || row[0] !== '') { out.push(row); spans?.push(where); cells += row.length; } row = []; where = [];
  }
  if (row.length) { out.push(row); spans?.push(where); } return { rows: out, at: i };
}

const NUM = /^[-+(]?\s?[$€£¥₹]?\s?[-+]?(\d{1,3}([,.' \u00a0\u202f]\d{3})+|\d+)?([.,]\d*)?(e[-+]?\d+)?\s?[%€$£]?\)?$/i, DATE = /^(\d{4}[-/.]\d{1,2}([-/.]\d{1,2})?|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[- ][A-Za-z]{3}[- ]\d{2,4})([T ]\d{1,2}:\d{2}(:\d{2}([.,]\d+)?)?\s?(Z|[AP]M|[-+]\d{2}:?\d{2})?)?$|^\d{1,2}:\d{2}(:\d{2}([.,]\d+)?)?$/i, NONE = /^(|na|n\/a|nan|null|none|nil|-+|\.|\?|true|false|yes|no|inf|-inf)$/i;
export const isNum = (s: string) => s.length < 40 && /\d/.test(s) && NUM.test(s.trim()); export const isDate = (s: string) => s.length < 40 && DATE.test(s.trim()); const isNone = (s: string) => s.length < 6 && NONE.test(s.trim());
const NAMES: Record<string, string> = { ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'vertical bar', ' ': 'space', ':': 'colon', '^': 'caret', '~': 'tilde', '\x01': 'control-A', '\x1f': 'unit separator', '¦': 'broken bar', '§': 'section sign' };
const mode = (n: number[]) => { const m = new Map<number, number>(); for (const x of n) m.set(x, (m.get(x) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [0, 0]; };

// A literal backslash may precede a closing quote or a pair of quotes.
// In the latter case even a newline can still be part of the field.
function backslashQuotes(head: string, cut: boolean): boolean {
  if (!head.includes('\\"')) return false;
  let needsCloser = false;
  for (const m of head.matchAll(/("+)[ ]*/g)) {
    const slash = head[m.index - 1] === '\\';
    if (m[1].length % 2 === 0) { needsCloser ||= slash; continue; }
    if (!slash && !needsCloser) continue;
    const next = head[m.index + m[0].length];
    if (next && !',;\t|\r\n'.includes(next)) return true;
    needsCloser = false;
  }
  // A final \" followed by the closing quote leaves no separate closer.
  return needsCloser && !cut;
}

/** Tries each separator and keeps the one whose cells look most like cells: even rows, and nothing left inside that wants cutting. */
export function sniff(t: string, hope: string[], from = 0): Dialect & { score: number; cols: number } {
  const head = t.slice(from, from + 65536), cut = head.length < t.length - from, esc = backslashQuotes(head, cut) && !/[^\\]""[^,;\t|\r\n]/.test(head), single = !head.includes('"') && (head.match(/(^|[,;\t|])'[^'\n]*'(?=[,;\t|\r\n])/gm)?.length ?? 0) > 5; let best = { d: hope[0], score: 0, cols: 1 };
  const test = (d: string, plus: number) => {
    const r = rows(head, { d, esc, q: single ? "'" : '"' }, 0, 20000, 300, true).rows; if (cut && r.length > 1) r.pop(); const c = r.map(x => x.length), [k, m] = mode(c); if (k < 2) return; const first = Math.max(0, c.findIndex(x => x >= k * .6)), n = r.length - first, even = Math.min(1, m / n); let good = 0, all = 0; const other = [',', ';', '\t', '|'].filter(x => x !== d);
    for (const x of r) for (const v of x) { all++; good += v[0] === '\0' || isNone(v) || isNum(v) || isDate(v) ? 1 : other.some(o => v.includes(o)) ? v.includes(';') || v.includes('\t') || v.includes('|') ? .1 : .6 : .93; }
    const score = even ** 2 * (good / all) * (1 + Math.min(4, Math.log2(k)) * .12) * plus * (r.length < 2 ? .8 : 1); if (score > best.score) best = { d, score, cols: k };
  };
  for (const d of [',', ';', '\t', '|']) test(d, hope.includes(d) ? 1.15 : 1); if (best.cols < 2 || best.score < .5) for (const d of ['\x01', '\x1f', '^', '~', '¦', '§', ':', ' ']) test(d, d === ' ' || d === ':' ? .8 : .95);
  return { ...best, esc, q: single ? "'" : '"' };
}

/** Is the first row the names of the columns? */
export function headed(r: Cell[][], lean = true): boolean {
  const h = r[0]?.map(v => String(v ?? '').trim()); if (!h || r.length < 2) return false; const full = h.filter(Boolean); if (full.length < Math.max(1, h.length * .5) || new Set(full).size < full.length * .8) return false;
  const body = r.slice(1, 200), num = h.map((_, c) => { let a = 0, b = 0; for (const x of body) { const v = String(x[c] ?? ''); if (isNone(v)) continue; b++; if (isNum(v) || isDate(v)) a++; } return b ? a / b : -1; }), nums = full.filter(v => isNum(v) || isDate(v));
  if (nums.length > 2 && nums.every(isDate) && !isDate(h[0]) && !isNum(h[0]) && h.every((v, c) => !isDate(v) || body.every(x => !isDate(String(x[c] ?? ''))))) return true;
  if (nums.length) { // Years, months or steps across the top, after at least one word.
    const n = nums.map(Number), up = n.length > 2 && n.every((x, i) => !i || x > n[i - 1]) && (n.every(x => Number.isInteger(x) && x > 1700 && x < 2200) || n.every((x, i) => !i || x - n[i - 1] === n[1] - n[0])); return up && (!isNum(h[0]) && !isDate(h[0]) || h[0] === '') && !isNum(String(r[1][0] ?? 'x')) || nums.length <= full.length * .1 && num.filter(x => x > .8).length > h.length * .3;
  }
  if (num.some(x => x > .8)) return true; if (full.some(v => v.length > 80)) return false;
  for (let c = 0; c < h.length; c++) if (h[c] && body.some(x => String(x[c] ?? '').trim() === h[c])) return false; return lean;
}

/** Counts the rows that were not read, without building them. */
function countRest(t: string, i: number, q: string) { let n = 0, open = false, any = false; const Q = q.charCodeAt(0); for (; i < t.length; i++) { const c = t.charCodeAt(i); if (c === Q) open = !open; else if (c === 10 && !open) { if (any) n++; any = false; } else if (c > 32) any = true; } return n + (any ? 1 : 0); }

export function cut(src: Source, hope: string[], lang: string | undefined, opt: { from?: number; notes?: string[]; dialect?: Dialect; header?: boolean; name?: string; facts?: Facts; strict?: boolean; extra?: Sheet[] } = {}): Opened {
  const t = src.text; let i = opt.from ?? (t.charCodeAt(0) === 0xfeff ? 1 : 0); const said = opt.notes ?? []; let dia = opt.dialect, hash = '';
  const sep = /^"?sep=(.)"?\r?\n/i.exec(t.slice(i, i + 12)); if (sep) { dia ??= { d: sep[1] }; i += sep[0].length; }
  for (let k = 0; k < 2000 && t[i] === '#' && !/^#[a-z]+[^\s]*[+\w]*,/i.test(t.slice(i, i + 60)); k++) { let e = t.indexOf('\n', i); if (e < 0) e = t.length; hash = t.slice(i, e).trimEnd(); said.push(hash.replace(/^#+ ?/, '')); i = e + 1; }
  const look = dia ? { ...dia, score: 1, cols: 2 } : sniff(t, hope, i); if (opt.strict && look.cols < 2) throw new Error('No columns were found'); if (look.cols < 2) look.d = hope[0];
  let { rows: r, at } = rows(t, look, i); if (!r.length && !said.length) throw new Error('This table is empty'); const [wide] = mode(r.slice(0, 300).map(x => x.length)), every = r.slice(), start = i;
  // Column names behind a # belong to the table, a title above the header does not.
  let lifted: string[] | null = null; if (hash) { const h = rows(hash.replace(/^#+ ?/, ''), look).rows[0]; if (h && h.length === wide && wide > 1 && !headed(r, false)) { r.unshift(lifted = h.map(x => x.trim())); said.pop(); opt.header ??= true; } }
  let top = 0; if (wide > 2) while (top < Math.min(20, r.length - 2)) { const f = r[top].filter(x => x.trim()).length; if (f > Math.max(1, wide / 3) || r[top].length > wide) break; top++; } if (top && r[top].filter(x => x.trim()).length >= wide * .6) for (const x of r.splice(0, top)) said.push(x.filter(Boolean).join('   '));
  if (look.d !== ' ' && wide > 1) { let a = 0, b = 0; for (const x of r.slice(0, 200)) for (let c = 1; c < x.length; c++) if (x[c]) { b++; if (x[c][0] === ' ') a++; } if (a > b * .8) for (const x of r) for (let c = 0; c < x.length; c++) x[c] = x[c].trim(); }
  // HXL: a row of #tags stands right under the names; a row of group headings may stand above them.
  const tag = r.slice(0, 25).findIndex(x => x.filter(v => /^#[a-z]\w*( *\+[a-z]\w*)*$/i.test(v.trim())).length > 1 && x.every(v => !v.trim() || v.trim()[0] === '#')); if (tag >= 0) { if (tag > 1) for (const x of r.splice(0, tag - 1)) said.push(x.filter(v => v.trim()).join('   ')); opt.header ??= true; }
  const lock = +(r[0] === lifted), hdr = opt.header ?? headed(r); if (wide > 1 && r.every(x => x.length <= wide && !x[wide - 1])) for (const x of r) x.length = Math.min(x.length, wide - 1); if (hdr) r[0] = r[0].map(x => x.trim());
  let left = at < t.length ? countRest(t, at, look.q ?? '"') : 0; if (src.rest) { let n = 0; for (let k = 0; k < src.rest.length; k++) if (src.rest[k] === 10) n++; left += n; }
  const n = r.length - (hdr ? 1 : 0), cols = r.reduce((a, x) => Math.max(a, x.length), 0);
  const o = table([{ name: opt.name ?? 'Table', rows: r, header: hdr, total: left ? n + left : undefined }, ...(opt.extra ?? []), ...notes(said)], { ...opt.facts, Rows: src.rest ? `about ${count(+(n + left).toPrecision(3))}` : count(n + left), Columns: count(cols), Separator: cols > 1 ? NAMES[look.d] ?? look.d : undefined }, src, lang);
  // Only what is on the screen from the first row to the last can be changed.
  const first = every.length - r.length; if (src.raw && !left && !opt.extra && look.d !== ' ' && r.length && every[every.length - 1] === r[r.length - 1]) o.edit = editor(t, src.raw, look, start, first, lock); return o;
}
