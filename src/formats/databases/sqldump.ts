import { decodeText } from '../../core/bytes.ts';
import type { Cell, Input, Opened } from '../../core/types.ts';
import { blob, CAP, exact, tables, type Sheet } from './kit.ts';
import { named, split } from './sqlite.ts';

/** A table's name without the schema everybody has, and what follows it. */
const last = (s: string) => { let [n, rest] = named(s); while (rest[0] === '.') { const [m, r] = named(rest.slice(1)); n = `${n}.${m}`; rest = r; } return [n.replace(/^(public|dbo|main)\./i, ''), rest] as const; };
const bytes = (h: string) => blob(Uint8Array.from(h.match(/../g) ?? [], x => parseInt(x, 16)));
const ESC: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', 0: '\0', Z: '\x1a', f: '\f', v: '\v' };
/** The tables that a script of CREATE, INSERT and COPY would make. Nothing is run. */
export class Dump {
  sheets = new Map<string, Sheet & { rows: Cell[][] }>(); over = false; private s: string; private p = 0; private slash: boolean; private loose: boolean;
  constructor(s: string, slash = /mysql|mariadb|phpmyadmin|`/i.test(s.slice(0, 20000))) {
    this.s = s; this.slash = slash; this.loose = /^GO\s*$/m.test(s.slice(0, 1e6)) || /^INSERT\s+(INTO\s+)?\[/m.test(s.slice(0, 1e6)); /* SQL Server needs no semicolons */ const word = /\S/g;
    while (this.p < s.length) {
      word.lastIndex = this.p; const m = word.exec(s); if (!m) break; const p = this.p = m.index, two = s.substr(p, 2);
      if (two === '--' || s[p] === '#') { this.p = this.eol(p); continue; } if (s[p] === '\\') { this.p = this.eol(p); continue; } if (two === '/*') { if (s[p + 2] === '!') { this.p = s.indexOf(' ', p); if (this.p < 0) break; continue; } const e = s.indexOf('*/', p); this.p = e < 0 ? s.length : e + 2; continue; }
      if (s[p] === ';' || two === '*/') { this.p += s[p] === ';' ? 1 : 2; continue; }
      const w = s.substr(p, 60).toLowerCase(); let q: RegExpExecArray | null;
      if (/^(insert|replace)\s/.test(w)) this.insert(); else if (/^copy\s/.test(w)) this.copy();
      else if (/^create\s/.test(w) && (q = /^create\s+(?:global\s+|local\s+)?(?:temporary\s+|temp\s+|unlogged\s+|foreign\s+|cached\s+|memory\s+|column\s+)?table\s+(?:if\s+not\s+exists\s+)?/i.exec(s.substr(p, 200)))) { const open = s.indexOf('(', p + q[0].length), e = this.loose && open > 0 ? this.close(open) : this.end(p), body = s.slice(p + q[0].length, e); this.p = e + 1; const [n, rest] = last(body); this.create(n, rest); }
      else this.p = this.loose ? this.eol(p) : this.end(p) + 1;
    }
  }
  private eol(p: number) { const e = this.s.indexOf('\n', p); return e < 0 ? this.s.length : e + 1; }
  /** The end of a quoted run that starts at p. */
  private quote(p: number) { const { s } = this, c = s[p], slash = this.slash && c !== '`' || c === "'" && /[eE]/.test(s[p - 1] ?? '') && !/\w/.test(s[p - 2] ?? ''); for (let i = p + 1; i < s.length; i++) { if (slash && s[i] === '\\') i++; else if (s[i] === c) { if (s[i + 1] === c) i++; else return i; } } return s.length; }
  /** The next ; that is not inside quotes, comments or a dollar-quoted body. */
  private end(p: number): number {
    const { s } = this, re = /['"`;]|--|\/\*|\$\w*\$/g; re.lastIndex = p; let m; while ((m = re.exec(s))) { const t = m[0]; if (t === ';') return m.index; if (t === '--') re.lastIndex = this.eol(m.index); else if (t === '/*') { const e = s.indexOf('*/', m.index); if (e < 0) break; re.lastIndex = e + 2; } else if (t[0] === '$') { const e = s.indexOf(t, m.index + t.length); if (e < 0) continue; re.lastIndex = e + t.length; } else re.lastIndex = this.quote(m.index) + 1; } return s.length;
  }
  private close(p: number) { const { s } = this; for (let d = 0, i = p; i < s.length; i++) { const c = s[i]; if (c === "'" || c === '"') i = this.quote(i); else if (c === '(') d++; else if (c === ')' && !--d) return i + 1; } return s.length; }
  create(name: string, rest: string) {
    if (!name || /^sqlite_/.test(name) || rest[0] !== '(' || this.sheets.has(name)) return; let d = 0, e = 0; for (; e < rest.length; e++) { const c = rest[e]; if (c === "'" || c === '"' || c === '`') { const z = rest.indexOf(c, e + 1); if (z < 0) break; e = z; } else if (c === '(') d++; else if (c === ')' && !--d) break; }
    const cols = split(rest.slice(1, e)).map(x => named(x)).filter(([n, , q]) => q || !/^(constraint|primary|unique|check|foreign|key|index|fulltext|spatial|exclude|like|period|--.*)$/i.test(n)).map(([n]) => n); if (cols.length) this.sheets.set(name, { name, header: true, rows: [cols], total: 1 });
  }
  private sheet(name: string, cols: string[] | null, n: number) {
    let s = this.sheets.get(name); if (!s) this.sheets.set(name, s = { name, header: true, rows: [cols ?? Array.from({ length: n }, (_, i) => `Column ${i + 1}`)], total: 1 }); const head = s.rows[0] as string[]; if (!cols) return { s, at: null };
    const at = cols.map(c => { let i = head.indexOf(c); if (i < 0) i = head.findIndex(h => h.toLowerCase() === c.toLowerCase()); if (i < 0) i = head.push(c) - 1; return i; }); return { s, at: at.every((x, i) => x === i) ? null : at };
  }
  private put(t: { s: Sheet; at: number[] | null }, row: Cell[]) { t.s.total!++; if (t.s.rows.length > CAP) { this.over = true; return; } if (t.at) { const r: Cell[] = new Array(t.s.rows[0].length).fill(null); t.at.forEach((c, i) => { r[c] = row[i] ?? null; }); t.s.rows.push(r); } else t.s.rows.push(row); }
  private ws() { const { s } = this; for (;;) { const c = s.charCodeAt(this.p); if (c <= 32) this.p++; else if (c === 45 && s[this.p + 1] === '-') this.p = this.eol(this.p); else if (c === 47 && s[this.p + 1] === '*') { const e = s.indexOf('*/', this.p); this.p = e < 0 ? s.length : e + 2; } else return; if (this.p >= s.length) return; } }
  private insert() {
    const { s } = this, from = this.p, m = /^(?:insert|replace)\s+(?:low_priority\s+|delayed\s+|high_priority\s+|ignore\s+|or\s+\w+\s+)*(?:into\s+)?/i.exec(s.substr(from, 120)); if (!m) { this.p = this.end(from) + 1; return; } this.p += m[0].length;
    const v = /\bvalues?\b|\bselect\b|;/gi; let k; v.lastIndex = this.p; for (;;) { k = v.exec(s); if (!k) break; const q = /["`\[']/.exec(s.slice(this.p, k.index)); if (!q || !/["`'\[]/.test(s.slice(this.p, k.index)) || balanced(s.slice(this.p, k.index))) break; } if (!k || !/^value/i.test(k[0])) { this.p = this.loose ? this.eol(from) : this.end(from) + 1; return; }
    const [name, rest] = last(s.slice(this.p, k.index)), list = /^\(([\s\S]*)\)/.exec(rest.trim()), cols = list ? split(list[1]).map(x => named(x)[0]) : null; this.p = v.lastIndex; let t: { s: Sheet; at: number[] | null } | null = null;
    for (;;) { this.ws(); if (s[this.p] !== '(') break; this.p++; const row: Cell[] = []; for (;;) { row.push(this.value()); this.ws(); const c = s[this.p++]; if (c === ')' || c === undefined) break; if (c !== ',') throw new Error('odd value'); } if (!/^sqlite_/.test(name)) { t ??= this.sheet(name, cols, row.length); this.put(t, row); } this.ws(); if (s[this.p] !== ',') break; this.p++; }
    if (!this.loose) this.p = this.end(this.p) + 1;
  }
  private value(): Cell {
    this.ws(); const { s } = this; let p = this.p, m; const lead = /^(?:[nNeEbBxX]|_\w+\s*)(?=')/.exec(s.substr(p, 24))?.[0] ?? ''; p += lead.length;
    if (s[p] === "'" || s[p] === '"') { const e = this.quote(p); let t = s.slice(p + 1, e); this.p = e + 1; if (/^x$/i.test(lead)) return bytes(t); if (t.includes(s[p] + s[p])) t = t.replaceAll(s[p] + s[p], s[p]); if ((this.slash || /^e$/i.test(lead)) && t.includes('\\')) t = t.replace(/\\([\s\S])/g, (_, c) => ESC[c] ?? c); this.tail(); return /^\\x([0-9a-f]{2})+$/.test(t) ? bytes(t.slice(2)) : t; }
    if (s[p] === '0' && /[xX]/.test(s[p + 1]) && (m = /^0x([0-9a-f]*)/i.exec(s.slice(p, p + 2e6)))) { this.p = p + m[0].length; return bytes(m[1]); }
    const from = p; let d = 0; for (; p < s.length; p++) { const c = s[p]; if (c === "'" || c === '"') p = this.quote(p); else if (c === '(') d++; else if (c === ')') { if (!d--) break; } else if (c === ',' && !d) break; } this.p = p; const t = s.slice(from, p).trim();
    if (/^null$/i.test(t)) return null; if (/^true$/i.test(t)) return true; if (/^false$/i.test(t)) return false; if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return exact(t); const c = /^(?:cast|to_date|to_timestamp|date|timestamp|convert)\b[^']*'((?:[^']|'')*)'/i.exec(t); return c ? c[1] : t;
  }
  private tail() { const m = /^\s*::\s*[\w ."[\]]+(\(\d+(,\d+)?\))?/.exec(this.s.substr(this.p, 80)); if (m) this.p += m[0].length; }
  /** Data rows of PostgreSQL's COPY, tab separated, up to "\." */
  private copy() {
    const { s } = this, e = this.end(this.p), head = s.slice(this.p + 5, e), m = /^([\s\S]*?)\s+from\s+stdin/i.exec(head); this.p = e + 1; if (!m) return; const [name, rest] = last(m[1]), list = /^\(([\s\S]*)\)/.exec(rest.trim()), cols = list ? split(list[1]).map(x => named(x)[0]) : null;
    this.p = this.eol(this.p); let t: { s: Sheet; at: number[] | null } | null = cols ? this.sheet(name, cols, cols.length) : null; while (this.p < s.length) { const z = this.eol(this.p), l = s.slice(this.p, z).replace(/\r?\n$/, ''); this.p = z; if (l === '\\.') break; const row = fields(l); t ??= this.sheet(name, cols, row.length); this.put(t, row); }
  }
}
const balanced = (s: string) => (s.match(/["`]/g)?.length ?? 0) % 2 === 0;
const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?$/;
/** One line of COPY data. */
export function fields(l: string): Cell[] {
  return l.split('\t').map(x => { if (x === '\\N') return null; if (x.startsWith('\\\\x') && /^\\\\x([0-9a-f]{2})*$/.test(x)) return bytes(x.slice(3)); if (x.includes('\\')) x = x.replace(/\\(x[0-9a-f]{1,2}|[0-7]{1,3}|[\s\S])/g, (_, c) => c.length > 1 || /[0-7]/.test(c) ? String.fromCharCode(c[0] === 'x' ? parseInt(c.slice(1), 16) : parseInt(c, 8)) : ESC[c] ?? c); return x === 't' ? true : x === 'f' ? false : NUMBER.test(x) ? exact(x) : x; });
}
export function sqldump({ bytes: b }: Input): Opened {
  const s = decodeText(b).replace(/^\ufeff/, ''), d = new Dump(s), from = /\b(?:PostgreSQL|MySQL|MariaDB|SQLite|phpMyAdmin|HSQLDB|Oracle(?! Corp)|SQL Server|Firebird)\b/i.exec(s.slice(0, 3000).replace(/copyright.*/gi, ''))?.[0].replace(/^mysql$/i, 'MySQL') ?? (/^PRAGMA foreign_keys/m.test(s.slice(0, 400)) ? 'SQLite' : undefined), text = { kind: 'text' as const, text: s, lang: 'sql' };
  if (![...d.sheets.values()].some(x => x.rows.length > 1)) return { view: text, facts: { Tables: d.sheets.size || undefined, From: from }, also: d.sheets.size ? [{ name: 'Tables', view: { kind: 'table', sheets: [...d.sheets.values()] } }] : undefined };
  return tables([...d.sheets.values()], { From: from }, [{ name: 'Source', view: text }]);
}
