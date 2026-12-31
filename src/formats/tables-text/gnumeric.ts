// Gnumeric: XML, usually gzipped. Numbers come with their format, formulas without their result.
import { Xml } from '../../core/bytes.ts';
import type { Cell, Opened } from '../../core/types.ts';
import { Err, format, Sheets, type Val } from './formula.ts';
import { count, table, type Sheet, type Source } from './text.ts';

interface Raw { v?: Val; f?: string; from?: [number, number]; fmt?: string; state?: 0 | 1 | 2; dead?: boolean }
interface Page { name: string; cells: Map<number, Raw>; h: number; w: number; widths: number[]; styles: { r: number; c: number; r2: number; c2: number; f: string }[]; names: Map<string, string> }
const W = 16384;
export function gnumeric(src: Source): Opened {
  const book = Xml.parse(src.text).find('Workbook'); if (!book) throw new Error('This is not a Gnumeric workbook'); const pages: Page[] = [], by = new Map<string, Page>(), nameList = (x?: Xml) => new Map((x?.of('Name') ?? []).map(n => [(n.one('name')?.text ?? '').toLowerCase(), n.one('value')?.text ?? ''])), names = nameList(book.one('Names'));
  for (const s of book.one('Sheets')?.of('Sheet') ?? []) {
    const p: Page = { name: s.one('Name')?.text ?? `Sheet ${pages.length + 1}`, cells: new Map(), h: 0, w: 0, widths: [], styles: [], names: nameList(s.one('Names')) }, shared = new Map<string, { f: string; at: [number, number] }>();
    for (const r of s.one('Styles')?.of('StyleRegion') ?? []) { const f = r.one('Style')?.attr.Format; if (f && f !== 'General') p.styles.push({ r: +r.attr.startRow, c: +r.attr.startCol, r2: +r.attr.endRow, c2: +r.attr.endCol, f }); }
    for (const c of s.one('Cells')?.of('Cell') ?? []) {
      const r = +c.attr.Row, k = +c.attr.Col, t = c.text, type = +(c.attr.ValueType ?? 0), id = c.attr.ExprID; if (!(r >= 0 && r < 1 << 24 && k >= 0 && k < W)) continue; const o: Raw = { fmt: c.attr.ValueFormat };
      if (type) o.v = type === 20 ? /true/i.test(t) : type === 30 || type === 40 ? +t : type === 50 ? new Err(t) : type === 10 ? null : t; else if (id && !t) { const e = shared.get(id); if (!e) continue; o.f = e.f; o.from = e.at; } else if (/^=./.test(t)) { o.f = t.slice(1); if (id) shared.set(id, { f: o.f, at: [r, k] }); } else o.v = t === '' ? null : Number.isFinite(+t) && t.trim() ? +t : t;
      p.cells.set(r * W + k, o); p.h = Math.max(p.h, r + 1); p.w = Math.max(p.w, k + 1);
    }
    const wide = +(s.one('Cols')?.attr.DefaultSizePts ?? 48); for (const c of s.one('Cols')?.of('ColInfo') ?? []) for (let i = 0, n = Math.min(+(c.attr.Count ?? 1), W); i < n; i++) if (+c.attr.No + i < p.w) p.widths[+c.attr.No + i] = c.attr.Hidden === '1' ? 0 : Math.round(+c.attr.Unit * 4 / 3) + 20; for (let i = 0; i < p.w; i++) p.widths[i] ??= Math.round(wide * 4 / 3) + 20;
    pages.push(p); by.set(p.name.toLowerCase(), p);
  }
  let left = 0, done = 0, depth = 0; const shape = (p: Page, r: number, c: number) => p.styles.find(s => r >= s.r && r <= s.r2 && c >= s.c && c <= s.c2)?.f;
  const calc = new Sheets({ has: s => by.has(s.toLowerCase()), size: s => { const p = by.get(s.toLowerCase())!; return [p.h, p.w]; }, name: (n, s) => by.get(s.toLowerCase())?.names.get(n.toLowerCase()) ?? names.get(n.toLowerCase()), get: (s, r, c) => { const p = by.get(s.toLowerCase())!, x = p.cells.get(r * W + c); return x ? value(p, x, r, c) : null; } });
  /** A formula that cannot be worked out spoils every formula that needs it, so none of them shows a wrong number. */
  function value(p: Page, x: Raw, r: number, c: number): Val { if (x.f === undefined || x.state === 2) { if (x.dead) throw new Error('unknown'); return x.v ?? null; } if (x.state === 1 || depth > 400) throw new Error('loop'); x.state = 1; depth++; try { x.v = calc.work(x.f, p.name, r, c, x.from); x.state = 2; return x.v; } catch (e) { const deep = e instanceof Error && e.message === 'loop' && depth > 1; x.state = deep ? 0 : 2; x.dead = !deep; throw e; } finally { depth--; } }
  const sheets = pages.map((p): Sheet => {
    const h = Math.min(p.h, Math.ceil(6e6 / Math.max(1, p.w))), rows: Cell[][] = Array.from({ length: h }, () => []);
    for (const [k, x] of p.cells) { const r = Math.floor(k / W), c = k % W; if (r >= h) continue; let v: Val; if (x.f !== undefined) { try { v = value(p, x, r, c); done++; } catch { left++; v = null; rows[r][c] = '=' + x.f; continue; } if (v === null) v = 0; } else v = x.v ?? null; const f = x.fmt && x.fmt !== 'General' ? x.fmt : shape(p, r, c); rows[r][c] = v instanceof Err ? v.code : typeof v === 'number' ? f ? format(v, f) : +v.toPrecision(15) : typeof v === 'boolean' ? v ? 'TRUE' : 'FALSE' : v; }
    for (const r of rows) for (let c = 0; c < r.length; c++) if (r[c] === undefined) r[c] = null; return { name: p.name, rows, header: false, widths: p.widths };
  });
  const ver = book.one('Version')?.attr.Full; if (!sheets.length) throw new Error('This workbook has no sheets'); const o = table(sheets.some(s => s.rows.length) ? sheets.filter((s, i) => s.rows.length || !i) : [{ name: sheets[0].name, rows: [['']], header: false }], { Sheets: pages.length, Formulas: done + left ? count(done + left) : undefined, 'Shown as formulas': left || undefined, 'Written by': ver ? `Gnumeric ${ver}` : undefined }, src, 'xml'); return o;
}
