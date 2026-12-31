// Spreadsheets as they read on screen: every cell the way its number format shows it.
import type { Xml } from '../../core/bytes.ts';
import type { Cell, Page, View } from '../../core/types.ts';
import { Assets } from './assets.ts';
import { kids, type Pack } from './pack.ts';
import { len, Sheet, Styles } from './styles.ts';
import type { Ctx } from './words.ts';
import { shape } from './frame.ts';

const MOST = 4e6;
// Invalid repeat counts must never move the cursor backwards or enlarge the remaining budget.
const repeat = (raw: string | undefined, room: number) => {
  const n = Number(raw); return Math.min(room, Number.isInteger(n) && n > 0 ? n : 1);
};
const words = (x: Xml): string => { let s = ''; for (const k of x.kids) { if (typeof k === 'string') s += k.replace(/[\t\r\n ]+/g, ' '); else if (k.tag === 'text:s') s += ' '.repeat(Math.min(200, +(k.attr['text:c'] ?? 1) || 1)); else if (k.tag === 'text:tab') s += '\t'; else if (k.tag === 'text:line-break') s += '\n'; else if (!/^(office:annotation|draw:|text:note)/.test(k.tag)) s += words(k); } return s; };
export function value(x: Xml): Cell {
  const a = x.attr, p: string[] = []; for (const k of kids(x)) if (/^text:(p|h)$/.test(k.tag)) p.push(words(k).trim()); else if (k.tag === 'text:list') p.push(...k.all('text:p').map(q => words(q).trim())); const t = p.join('\n'), type = a['office:value-type'], v = a['office:value'];
  if (type === 'float' && v !== undefined && Number.isFinite(+v) && (!t || String(+v) === t)) return /^-?\d{16,}$/.test(v) ? v : +v; if (t) return t;
  if (type === 'boolean') return a['office:boolean-value'] === 'true'; if (type === 'date') return (a['office:date-value'] ?? '').replace('T', ' ') || null;
  if (type === 'time') {
    const m = /^(-?)PT(?=\d)(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)([.,]\d+)?S)?$/.exec(a['office:time-value'] ?? '');
    return m ? m[1] + m.slice(2, 5).map(n => (n ?? '0').padStart(2, '0')).join(':') + (m[5] ?? '') : null;
  }
  if (v !== undefined && v !== '') return Number.isFinite(+v) ? +v : v; return a['office:string-value'] ?? null;
}
export interface Tab { name: string; rows: Cell[][]; widths: number[]; el: Xml }
export function tabs(p: Pack): { tabs: Tab[]; hidden: number; cut: boolean } {
  const s = Styles.of(p).body, out: Tab[] = []; let hidden = 0, cells = 0, slots = 0, cut = false;
  for (const t of kids(p.body).filter(k => k.tag === 'table:table')) {
    const st = s.get('table', t.attr['table:style-name'], 'table'); if (st['table:display'] === 'false') { hidden++; continue; } const cols: { w: number; hide: boolean }[] = [], rows: Cell[][] = []; let last = 0, blank = 0, wide = 0;
    const walk = (x: Xml) => { for (const k of kids(x)) {
      if (cut) return; if (k.tag === 'table:table-column') { const n = repeat(k.attr['table:number-columns-repeated'], 16384 - cols.length), w = len(s.get('table-column', k.attr['table:style-name'], 'table-column')['style:column-width'], 85), hide = /collapse|filter/.test(k.attr['table:visibility'] ?? ''); for (let i = 0; i < n; i++) cols.push({ w, hide }); }
      else if (k.tag === 'table:table-row') {
        if (/collapse|filter/.test(k.attr['table:visibility'] ?? '')) continue; const row: Cell[] = []; let c = 0; for (const q of kids(k)) { if (!/^table:(covered-)?table-cell$/.test(q.tag)) continue; const n = repeat(q.attr['table:number-columns-repeated'], 16384 - c), v = q.tag === 'table:covered-table-cell' ? null : value(q); if (v !== null && v !== '') { cells += n; for (let i = 0; i < n; i++) { if (cols[c + i]?.hide) continue; row[c + i] = v; } if (cells > MOST) { cut = true; break; } } c += n; }
        if (cut) break;
        const n = repeat(k.attr['table:number-rows-repeated'], 1048576); if (!row.length) { blank += n; continue; } if (rows.length + blank >= 1048576) { cut = true; break; }
        // Count holes as well as values before turning sparse rows into dense arrays.
        if (slots + blank + row.length > MOST) { cut = true; break; }
        slots += blank; for (; blank > 0; blank--) rows.push([]); wide = Math.max(wide, row.length);
        for (let i = 0; i < n; i++) {
          if (rows.length >= 1048576 || slots + row.length > MOST) { cut = true; break; }
          slots += row.length; rows.push(row);
        } last = rows.length;
      } else if (/^table:(table-(columns|column-group|header-columns|rows|row-group|header-rows))$/.test(k.tag)) walk(k);
    } }; walk(t); rows.length = last;
    // Hidden columns leave no gap.
    const keep: number[] = []; for (let i = 0; i < wide; i++) if (!cols[i]?.hide) keep.push(i); const done = new Map<Cell[], Cell[]>();
    const flat = rows.map(r => {
      if (!r.length) return r;
      const had = done.get(r); if (had) return had;
      const q: Cell[] = []; for (const i of keep) { if (i >= r.length) break; q.push(r[i] ?? null); }
      done.set(r, q); return q;
    });
    out.push({ name: t.attr['table:name'] ?? '', rows: flat, widths: keep.map(i => Math.round(cols[i]?.w ?? 85)), el: t });
  } return { tabs: out, hidden, cut };
}
/** Charts, pictures and shapes that float over the cells, one page each. */
export async function floats(p: Pack, list: Tab[]): Promise<Page[]> {
  const s = Styles.of(p).body, pages: Page[] = [], assets = new Assets(true), found: { x: Xml; tab: string }[] = [];
  for (const t of list) { const go = (x: Xml, d: number) => { for (const k of kids(x)) { if (/^draw:(frame|g|custom-shape)$/.test(k.tag)) { if (found.length < 60) found.push({ x: k, tab: t.name }); } else if (d < 8 && k.tag.startsWith('table:')) go(k, d + 1); } }; go(t.el, 0); }
  await assets.load(p, found.map(f => f.x)); for (const { x, tab } of found) {
    const w = len(x.attr['svg:width']), h = len(x.attr['svg:height']); if (w < 40 || h < 40) continue; const sheet = new Sheet(), c: Ctx = { pack: p, styles: s, sheet, assets, deck: true, width: w, uid: { n: 0 }, notes: [], field: {}, counters: new Map(), changes: new Map(), seen: { comments: 0, missing: new Set() }, depth: 0 }, o = { x: len(x.attr['svg:x']), y: len(x.attr['svg:y']) }; if (x.attr['draw:transform']) continue; const html = shape(x, c, o); if (html) pages.push({ w, h, html: `<style>${sheet.css}</style>${html}`, name: x.attr['draw:name'] && !/^(Object|Chart|Objekt|Image|Graphics) ?\d*$/.test(x.attr['draw:name']) ? x.attr['draw:name'] : tab });
  } return pages;
}
export const table = (l: Tab[]): View => ({ kind: 'table', sheets: l.map(({ name, rows, widths }) => ({ name, rows, widths })) });
