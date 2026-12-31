// A sheet drawn as it stands on screen: cells in their colours, with the charts and pictures in their places.
import { esc, type Xml } from '../../core/bytes.ts';
import type { View } from '../../core/types.ts';
import { Assets } from './assets.ts';
import { shape } from './frame.ts';
import { kids, type Pack } from './pack.ts';
import { value } from './sheet.ts';
import { align, boxCss, hue, len, n2, type Props, Sheet, Styles, textCss } from './styles.ts';
import type { Ctx } from './words.ts';

const MOST = 12000, FLOAT = /^draw:(frame|g|custom-shape|rect|line|ellipse|circle|polygon|polyline|path|connector|caption)$/;
interface Spot { r: number; c: number; w: number; h: number; x: Xml; st?: string }
/** Null when there is nothing to place, or too much to draw. */
export async function boards(p: Pack): Promise<View | null> {
  const s = Styles.of(p).body, assets = new Assets(true), list = kids(p.body).filter(k => k.tag === 'table:table' && s.get('table', k.attr['table:style-name'], 'table')['table:display'] !== 'false'), out: { name: string; cols: number[]; rows: number[]; spots: Spot[]; art: { x: Xml; r: number; c: number }[] }[] = []; let cells = 0, art = 0;
  for (const t of list) {
    const cols: { w: number; st?: string }[] = [], rows: number[] = [], spots: Spot[] = [], over: { x: Xml; r: number; c: number }[] = []; let spare = 0, useR = 0, useC = 0;
    const walk = (x: Xml): boolean => { for (const k of kids(x)) {
      if (k.tag === 'table:shapes') { for (const f of kids(k)) if (FLOAT.test(f.tag)) over.push({ x: f, r: -1, c: -1 }); }
      else if (k.tag === 'table:table-column') { const n = Math.min(+(k.attr['table:number-columns-repeated'] ?? 1) || 1, 1024 - cols.length), w = /collapse|filter/.test(k.attr['table:visibility'] ?? '') ? 0 : len(s.get('table-column', k.attr['table:style-name'], 'table-column')['style:column-width'], 85); for (let i = 0; i < n; i++) cols.push({ w, st: k.attr['table:default-cell-style-name'] }); }
      else if (k.tag === 'table:table-row') {
        const n = Math.min(+(k.attr['table:number-rows-repeated'] ?? 1) || 1, 1048576), h = /collapse|filter/.test(k.attr['table:visibility'] ?? '') ? 0 : len(s.get('table-row', k.attr['table:style-name'], 'table-row')['style:row-height'], 17), mine: Spot[] = []; let c = 0;
        for (const q of kids(k)) { if (!/^table:(covered-)?table-cell$/.test(q.tag)) continue; const m = Math.min(+(q.attr['table:number-columns-repeated'] ?? 1) || 1, 16384 - c), st = q.attr['table:style-name'] ?? k.attr['table:default-cell-style-name'], v = q.tag === 'table:table-cell' ? value(q) : null, full = v !== null && v !== '', props = st ? s.get('table-cell', st, 'table-cell') : {}, seen = !!hue(props['fo:background-color']) || Object.keys(props).some(a => /^fo:border/.test(a) && !/^(none|hidden)/.test(props[a]));
          for (const f of kids(q)) if (FLOAT.test(f.tag)) over.push({ x: f, r: rows.length + spare, c });
          if ((full || seen) && q.tag === 'table:table-cell' && m < 200) for (let i = 0; i < m; i++) { mine.push({ r: 0, c: c + i, w: Math.min(200, +(q.attr['table:number-columns-spanned'] ?? 1) || 1), h: Math.min(2000, +(q.attr['table:number-rows-spanned'] ?? 1) || 1), x: q, st }); if (full) useC = Math.max(useC, c + i + 1); } c += m; }
        if (!mine.length) { if (n > 2000) { spare += 0; continue; } for (let i = 0; i < n && rows.length < 4000; i++) rows.push(h); continue; } if ((cells += mine.length * n) > MOST || rows.length + n > 4000) return false;
        for (let i = 0; i < n; i++) { for (const q of mine) spots.push({ ...q, r: rows.length }); rows.push(h); } useR = rows.length;
      } else if (/^table:(table-(columns|column-group|header-columns|rows|row-group|header-rows))$/.test(k.tag) && !walk(k)) return false;
    } return true; }; if (!walk(t)) return null; art += over.length; if (art > 80) return null; rows.length = Math.max(useR, 0) || rows.length; while (cols.length < useC) cols.push({ w: 85 });
    for (const q of spots) q.st ??= cols[q.c]?.st; out.push({ name: t.attr['table:name'] ?? '', cols: cols.map(c => c.w), rows, spots, art: over });
  }
  if (!art) return null; await assets.load(p, out.flatMap(o => o.art.map(a => a.x))); const list2 = out.filter(o => o.spots.length || o.art.length);
  return { kind: 'boards', background: '#ffffff', boards: list2.map(o => {
    const X = [0], Y = [0]; for (const w of o.cols) X.push(X.at(-1)! + w); for (const h of o.rows) Y.push(Y.at(-1)! + h); const sheet = new Sheet(), at = (a: number[], i: number, or: number) => i < a.length ? a[i] : a.at(-1)! + (i - a.length + 1) * or, body: string[] = [], base: Props = { ...s.defaultOf('table-cell', 'text'), ...s.get('table-cell', 'Default', 'text') };
    let W = 0, H = at(Y, Math.max(0, ...o.spots.map(q => q.r + q.h)), 17); W = at(X, Math.max(0, ...o.spots.map(q => q.c + q.w)), 85); const own = textCss({ 'fo:font-size': '10pt', ...base }, s);
    for (const q of o.spots) {
      const l = at(X, q.c, 85), t = at(Y, q.r, 17), w = at(X, q.c + q.w, 85) - l, h = at(Y, q.r + q.h, 17) - t; if (w < 1 || h < 1) continue; const cell = s.get('table-cell', q.st, 'table-cell'), para = s.get('table-cell', q.st, 'paragraph'), v = value(q.x), num = /^(float|currency|percentage|date|time)$/.test(q.x.attr['office:value-type'] ?? q.x.attr['table:value-type'] ?? '') || typeof v === 'number', wrap = cell['fo:wrap-option'] === 'wrap', side = (cell['style:text-align-source'] !== 'value-type' ? align(para['fo:text-align']) : null) ?? (num ? 'right' : 'left'), va = cell['style:vertical-align'];
      const css = `position:absolute;box-sizing:border-box;display:flex;align-items:${va === 'top' ? 'flex-start' : va === 'middle' ? 'center' : 'flex-end'};justify-content:${side === 'right' ? 'flex-end' : side === 'center' ? 'center' : 'flex-start'};text-align:${side};white-space:${wrap ? 'pre-wrap' : 'pre'};padding:1px 3px;${num || wrap ? 'overflow:hidden;' : ''}${boxCss(cell, false)}${textCss(s.get('table-cell', q.st, 'text'), s)}`, edge = Object.keys(cell).some(a => /^fo:border/.test(a) && !/^(none|hidden)/.test(cell[a]));
      body.push(`<div class="${sheet.cls(css)}" style="left:${n2(l)}px;top:${n2(t)}px;width:${n2(w + (edge ? 1 : 0))}px;height:${n2(h + (edge ? 1 : 0))}px">${v === null ? '' : `<span>${esc(typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : v)}</span>`}</div>`);
    }
    for (const f of o.art) {
      const x = len(f.x.attr['svg:x'] ?? f.x.attr['svg:x1']), y = len(f.x.attr['svg:y'] ?? f.x.attr['svg:y1']), w = len(f.x.attr['svg:width']), h = len(f.x.attr['svg:height']), l = f.r < 0 ? 0 : at(X, f.c, 85), t = f.r < 0 ? 0 : at(Y, f.r, 17), c: Ctx = { pack: p, styles: s, sheet, assets, deck: true, width: w || 600, uid: { n: body.length * 100 }, notes: [], field: {}, counters: new Map(), changes: new Map(), seen: { comments: 0, missing: new Set() }, depth: 0 }, html = shape(f.x, c); if (!html) continue;
      body.push(`<div style="position:absolute;left:${n2(l)}px;top:${n2(t)}px">${html}</div>`); W = Math.max(W, l + x + w); H = Math.max(H, t + y + h);
    }
    W = Math.min(20000, Math.ceil(W + 24)); H = Math.min(60000, Math.ceil(H + 24)); while (X.at(-1)! < W) X.push(X.at(-1)! + 85); while (Y.at(-1)! < H) Y.push(Y.at(-1)! + 17); const grid = `${X.filter(v => v && v < W).map(v => `M${n2(v)} 0V${H}`).join('')}${Y.filter(v => v && v < H).map(v => `M0 ${n2(v)}H${W}`).join('')}`;
    return { x: 0, y: 0, w: W, h: H, page: o.name, html: `<style>.cells{position:absolute;inset:0;background:#fff;color:#000;line-height:1.2;overflow:hidden;${own}}p{margin:0}\n${sheet.css}</style><div class="cells"><svg width="${W}" height="${H}" style="position:absolute;left:0;top:0"><path d="${grid}" stroke="#e6e6e6" stroke-width=".75" fill="none"/></svg>${body.join('')}</div>` };
  }) };
}
