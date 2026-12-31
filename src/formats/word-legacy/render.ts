// The common model as one flowing document. Sizes, faces, spacing, tabs and tables are the file's own; only the page is endless.
import { esc } from '../../core/bytes.ts';
import type { Blobby, Opened } from '../../core/types.ts';
import { css as faceCss, unsign, wide } from './faces.ts';
import { isPara, wordsOf, type Block, type Box, type Chp, type Doc, type Item, type Line, type Pap, type Para, type Pic, type Row, type Tab } from './model.ts';

const n2 = (n: number) => String(+n.toFixed(2)), pt = (n: number) => n ? n2(n) + 'pt' : '0';
const STYLE: Record<string, string> = { single: 'solid', thick: 'solid', double: 'double', dot: 'dotted', dash: 'dashed', wave: 'solid', emboss: 'ridge', engrave: 'groove', inset: 'inset', outset: 'outset' };
const line = (l: Line) => `${n2(Math.max(l.style === 'double' ? 2.25 : .5, Math.min(8, l.w)))}pt ${STYLE[l.style] ?? 'solid'} ${l.color || 'currentColor'}`;
const same = (a?: Box, b?: Box) => JSON.stringify(a) === JSON.stringify(b);

type Props = Record<string, string>;
function chars(c: Chp): Props {
  const s = Math.max(1, Math.min(400, c.size)) * (c.script ? .66 : 1), deco = [c.u ? 'underline' : '', c.strike || c.twice ? 'line-through' : ''].filter(Boolean).join(' ');
  const p: Props = { 'font-family': faceCss(c.font), 'font-size': pt(s), 'font-weight': c.b ? '700' : '400', 'font-style': c.i ? 'italic' : 'normal', color: c.color || 'inherit', 'background-color': c.bg || '', 'text-decoration': deco ? deco + (c.u && c.u !== 'single' && c.u !== 'words' ? ` ${({ double: 'double', dot: 'dotted', dash: 'dashed', wave: 'wavy' } as Props)[c.u] ?? 'solid'}` : c.twice ? ' double' : '') : '', 'text-transform': c.caps ? 'uppercase' : '', 'font-variant-caps': c.small && !c.caps ? 'small-caps' : '', 'letter-spacing': c.gap ? pt(c.gap) : '', 'vertical-align': c.script ? (c.script === 1 ? 'super' : 'sub') : c.rise ? pt(c.rise) : '' };
  if (c.script || c.rise) p['line-height'] = '0'; if (c.outline) { p['-webkit-text-stroke'] = '.6px currentColor'; p['-webkit-text-fill-color'] = 'transparent'; } if (c.shadow) p['text-shadow'] = '.06em .06em .08em rgb(0 0 0 / .35)';
  return p;
}
const RESET: Props = { 'background-color': 'transparent', 'text-transform': 'none', 'font-variant-caps': 'normal', 'letter-spacing': 'normal', 'vertical-align': 'baseline', '-webkit-text-stroke': '0', '-webkit-text-fill-color': 'currentColor', 'text-shadow': 'none', 'line-height': 'inherit' };
const sheetKeys = ['font-family', 'font-size', 'font-weight', 'font-style', 'color'];

export function render(d: Doc, images: Record<string, Blobby>, facts: Opened['facts'] = {}): Opened {
  const names = new Map<string, string>(), rules: string[] = []; let marks = 0;
  const cls = (tag: string, body: string) => { if (!body) return ''; const k = tag + body; let c = names.get(k); if (!c) { names.set(k, c = tag + (names.size + 1).toString(36)); rules.push(`.doc .${c}{${body}}`); } return c; };
  const text = (p: Props) => Object.entries(p).filter(([, v]) => v !== '').map(([k, v]) => `${k}:${v}`).join(';');
  const less = (p: Props, q: Props) => { const o: Props = {}; for (const k of new Set([...Object.keys(p), ...Object.keys(q)])) { const v = p[k] ?? ''; if (v !== (q[k] ?? '')) { if (v) o[k] = v; else if (RESET[k]) o[k] = RESET[k]; } } return o; };
  const root = chars(d.base), cache = new Map<Chp, Props>(), of = (c: Chp) => { let p = cache.get(c); if (!p) cache.set(c, p = chars(c)); return p; };

  const pic = (p: Pic, max: number) => {
    let s = ''; const [t, r, b, l] = p.crop ?? [0, 0, 0, 0]; const w = p.w && p.w > max && !p.float ? max : p.w, h = p.w && w && p.h ? p.h * w / p.w : p.h; if (w) s += `width:${pt(w)};`; if (w && h) s += `aspect-ratio:${n2(w)}/${n2(h)};`;
    if (p.float === 'left') s += 'float:left;margin:3pt 12pt 6pt 0;'; else if (p.float === 'right') s += 'float:right;margin:3pt 0 6pt 12pt;'; else if (p.float === 'block') s += 'display:block;margin:6pt auto;';
    const img = `<img src="img:${esc(p.key)}" alt="${esc(p.alt ?? '')}"`;
    if (w && h && [t, r, b, l].some(v => Math.abs(v) > .004) && l + r < .98 && t + b < .98) { const W = w / (1 - l - r), H = h / (1 - t - b); return `<span style="display:inline-block;overflow:hidden;vertical-align:bottom;max-width:100%;height:${pt(h)};${s.replace(/aspect-ratio[^;]*;/, '')}">${img} style="width:${pt(W)};height:${pt(H)};max-width:none;margin:${pt(-t * H)} 0 0 ${pt(-l * W)}"></span>`; }
    return `${img} style="${s}">`;
  };

  /** One piece of a line: runs that share a style become one element. */
  const runs = (l: Item[], base: Props, max: number): string => {
    let out = '', buf = '', at: string | null = null, link: string | undefined; const flush = () => { if (!buf) return; let s = at ? `<span class="${at}">${buf}</span>` : buf; if (link) s = `<a href="${esc(link)}">${s}</a>`; out += s; buf = ''; };
    for (const i of l) {
      if ('t' in i) {
        if (i.c.hide) continue; let t = unsign(i.c.font, i.t).replace(/[\u0000-\u0008\u000b-\u001f\ufeff]/g, ''); if (!t) continue; const p = less(of(i.c), base); let k = cls('c', text(p)); const e = esc(t).replace(/\n/g, '<br>');
        if (i.c.ins || i.c.del) { flush(); at = k; link = i.link; const g = i.c.del ? 'del' : 'ins'; buf = `<${g}>${e}</${g}>`; flush(); continue; }
        if (k !== at || i.link !== link) { flush(); at = k; link = i.link; } buf += e; continue;
      }
      flush(); at = null; link = undefined;
      if ('pic' in i) { let s = pic(i.pic, max); if (i.c?.rise && !i.pic.float) s = s.replace('style="', `style="vertical-align:${pt(i.c.rise)};`); out += i.link ? `<a href="${esc(i.link)}">${s}</a>` : s; }
      else if ('note' in i) { const n = d.notes[i.note]; if (n) out += `<sup id="r${i.note}"><a role="doc-noteref" href="#fn${i.note}">${esc(n.label)}</a></sup>`; }
      else if ('mark' in i) { if (marks++ < 5000) out += `<a id="${esc('b-' + i.mark)}"></a>`; }
      else { const side = i.float === 'left' ? 'float:left;margin:4pt 12pt 8pt 0;' : i.float === 'right' ? 'float:right;margin:4pt 0 8pt 12pt;' : 'display:block;margin:6pt 0;'; out += `<span class="box" style="${side}${i.w ? `width:${pt(Math.min(i.w, max))};` : ''}${i.bg ? `background-color:${i.bg};` : ''}${i.line ? `border:${line(i.line)};` : ''}${i.bg || i.line ? 'padding:5pt 7pt;' : ''}">${blocks(i.side, i.w ?? max, 'span')}</span>`; }
    }
    flush(); return out;
  };

  /** Tabs. Each stretch of text gets a box that ends exactly at the next stop, so columns line up in any typeface. */
  const tabbed = (items: Item[], p: Pap, base: Props, max: number): string => {
    if (!items.some(i => 't' in i && i.t.includes('\t') && !i.c.hide)) return runs(items, base, max);
    const lines: { items: Item[]; tab?: Chp }[][] = [[{ items: [] }]];
    for (const i of items) { if (!('t' in i) || i.c.hide) { lines.at(-1)!.at(-1)!.items.push(i); continue; } for (const s of i.t.split(/([\t\n])/)) { const l = lines.at(-1)!; if (s === '\t') { l.at(-1)!.tab = i.c; l.push({ items: [] }); } else if (s === '\n') lines.push([{ items: [] }]); else if (s) l.at(-1)!.items.push({ ...i, t: s }); } }
    const width = (l: Item[]) => l.reduce((n, i) => n + ('t' in i ? wide(unsign(i.c.font, i.t), i.c.font, i.c.size * (i.c.script ? .66 : i.c.small ? .85 : 1), i.c.b) + (i.c.gap ?? 0) * i.t.length : 'pic' in i && !i.pic.float ? i.pic.w ?? 0 : 0), 0);
    const stops = p.tabs.filter(t => t.at > -2000 && t.at < 3000).sort((a, b) => a.at - b.at), hang = p.first < 0 ? p.left : null;
    return lines.map((l, li) => {
      let x = p.left + (li ? 0 : p.first), out = '';
      const next = (e: number): Tab => { const t = stops.find(t => t.at > e + .6); if (hang !== null && hang > e + .6 && (!t || t.at > hang)) return { at: hang, kind: 'l' }; return t ?? { at: (Math.floor((e + .6) / d.tab) + 1) * d.tab, kind: 'l' }; };
      for (let k = 0; k < l.length; k++) {
        const s = l[k], body = runs(s.items, base, max); if (!s.tab || k === l.length - 1) { out += body; continue; }
        const e = x + width(s.items), t = next(e), m = l[k + 1], rule = t.lead === '.' ? '1px dotted currentColor' : t.lead ? '1px solid currentColor' : s.tab.u ? `${s.tab.u === 'double' ? '3px double' : '1px solid'} currentColor` : '', fill = rule ? `<i style="border-bottom:${rule}"></i>` : '';
        const box = (w: number, a: string, b = '', f = fill) => `<span class="tab" style="width:${pt(w)}">${a ? `<span>${a}</span>` : ''}${f || (b ? '<i></i>' : '')}${b ? `<span>${b}</span>` : ''}</span>`;
        if (t.kind === 'l') { const w = t.at - x; out += fill ? box(w, body) : `<span class="t" style="min-width:${pt(w)}">${body}</span>`; x = t.at; continue; }
        const mw = width(m.items);
        if (t.kind === 'r' && t.at - x > 1) { const over = e + mw > t.at + 2; if (over) { out += body + ' '; x = e; continue; } out += box(Math.min(t.at, max + 400) - x - .4, body, runs(m.items, base, max)); x = t.at; if (m.tab) { l[k + 1] = { items: [], tab: m.tab }; } else k++; continue; }
        const lead = t.kind === 'c' ? mw / 2 : width(m.items.flatMap((i, n) => 't' in i && n === 0 ? [{ ...i, t: i.t.split(/[.,](?=\d*\D*$)/)[0] }] : [])), w = Math.max(e - x + 2, t.at - lead - x); out += fill ? box(w, body) : `<span class="t" style="min-width:${pt(w)}">${body}</span>`; x += w;
      }
      return out;
    }).join('<br>');
  };

  const shown = (c: Chp | undefined) => c && !c.hide;
  const para = (b: Para, max: number, above: number, tag: string, open: boolean, close: boolean): string => {
    const { p, items } = b; let best = b.end, most = 0; const tally = new Map<Chp, number>(); for (const i of items) if ('t' in i && shown(i.c)) { const n = (tally.get(i.c) ?? 0) + i.t.trim().length; tally.set(i.c, n); if (n > most) { most = n; best = i.c; } } best ??= d.base;
    const big: Chp = best.script || best.rise ? { ...best, script: undefined, rise: undefined } : best, own = of(big), all = items.every(i => !('t' in i) || !i.c.bg || i.c.bg === big.bg), base: Props = { ...own, 'background-color': all ? own['background-color'] : '' }; delete base['text-decoration']; delete base['background-color'];
    const mine: Props = less(base, tag === 'p' || tag === 'span' ? root : {}); for (const k of Object.keys(mine)) if (!sheetKeys.includes(k) && !mine[k]) delete mine[k];
    const s: Props = { ...mine }; if (p.align && p.align !== 'left') s['text-align'] = p.align; if (p.rtl) s.direction = 'rtl'; const L = Math.max(0, p.left), R = Math.max(0, Math.min(p.right, max * .7));
    if (L > max * .8) s['margin-left'] = pt(max * .5); else if (L) s['margin-left'] = pt(L); if (R) s['margin-right'] = pt(R); if (p.first) s['text-indent'] = pt(Math.max(p.first, -L)); if (above) s['margin-top'] = pt(above);
    if (typeof p.line === 'number' && p.line > 0) s['line-height'] = n2(1.17 * Math.min(6, p.line)); else if (p.line && typeof p.line === 'object') { const room = big.size * 1.05; s['line-height'] = pt(p.line.exact && !items.some(i => 'pic' in i) ? Math.max(p.line.pt, room) : Math.max(p.line.pt, big.size * 1.17)); }
    if (p.bg) { s['background-color'] = p.bg; } if (p.box) for (const [k, n] of [['t', 'top'], ['l', 'left'], ['b', 'bottom'], ['r', 'right']] as const) { const v = p.box[k]; if (v && (k === 't' ? open : k === 'b' ? close : true)) { s[`border-${n}`] = line(v); s[`padding-${n}`] = pt(Math.max(v.pad ?? 1, k === 'l' || k === 'r' ? 4 : 1)); } } if (p.bg && !p.box) s['padding-block'] = '1pt';
    if (p.drop) { s.float = 'left'; s['margin-right'] = '4pt'; s['line-height'] = '.82'; s['padding-top'] = '3pt'; delete s['text-indent']; } else if (p.frame?.w && p.frame.side !== 'none' && p.frame.w < max * .62) { s.float = p.frame.side; s.width = pt(p.frame.w); s.margin = p.frame.side === 'left' ? '3pt 12pt 6pt 0' : '3pt 0 6pt 12pt'; }
    let body = tabbed(items, p, base, max - L - R); if (!body.replace(/<a id="[^"]*"><\/a>/g, '')) body += '<br>'; else if (body.endsWith('<br>')) body += '<br>';
    const c = cls('p', text(s)); return `<${tag}${c ? ` class="${c}"` : ''}>${body}</${tag}>`;
  };

  const table = (rows: Row[], max: number): string => {
    const firstBody = rows.findIndex(r => !r.head);
    const cell = (row: number, attrs: string, content: string) => firstBody < 0 || row < firstBody
      ? `<th scope="col"${attrs}>${content}</th>` : `<td${attrs}>${content}</td>`;
    // Where any cell of any row begins or ends is a grid line.
    const X: number[] = []; for (const r of rows) { let x = r.left; X.push(x); for (const c of r.cells) X.push(x += Math.max(0, c.w)); } X.sort((a, b) => a - b); const g: number[] = []; for (const x of X) if (!g.length || x - g[g.length - 1] > 2.2) g.push(x);
    const col = (x: number) => { let a = 0; for (let i = 1; i < g.length; i++) if (Math.abs(g[i] - x) < Math.abs(g[a] - x)) a = i; return a; }, wideOf = g[g.length - 1] - g[0];
    if (!(wideOf > 4)) { const most = Math.max(...rows.map(r => r.cells.length)); return `<table>${rows.map((r, ri) => `<tr>${r.cells.map((c, i) => cell(ri, i === r.cells.length - 1 && r.cells.length < most ? ` colspan="${most - i}"` : '', blocks(c.blocks, max / most))).join('')}</tr>`).join('')}</table>`; }
    const spots = rows.map(r => { let x = r.left; return r.cells.map(c => { const a = col(x); x += Math.max(0, c.w); return { a, b: col(x), c }; }).filter(s => s.b > s.a); });
    const body = spots.map((l, ri) => {
      const r = rows[ri]; let at = 0, h = ''; for (const { a, b, c } of l) {
        if (a < at) continue; if (a > at) h += `<td colspan="${a - at}" class="gap"></td>`; at = b; if (c.down === 'more' && ri && spots[ri - 1].some(s => s.a === a && s.b === b && s.c.down)) continue;
        let down = 1; if (c.down) while (ri + down < rows.length && spots[ri + down].some(s => s.a === a && s.b === b && s.c.down === 'more')) down++;
        const s: Props = {}; if (c.bg) s['background-color'] = c.bg; if (c.v && c.v !== 'top') s['vertical-align'] = c.v; const last = down > 1 ? spots[ri + down - 1].find(s => s.a === a && s.b === b)!.c : c; for (const [k, n] of [['t', 'top'], ['l', 'left'], ['b', 'bottom'], ['r', 'right']] as const) { const v = (k === 'b' ? last : c).box?.[k]; if (v) s[`border-${n}`] = line(v); } const pad = c.pad ?? r.pad ?? 5.4; s.padding = `0 ${pt(Math.min(pad, 20))}`; const k = cls('d', text(s));
        h += cell(ri, `${b - a > 1 ? ` colspan="${b - a}"` : ''}${down > 1 ? ` rowspan="${down}"` : ''} class="${k}"`, blocks(c.blocks, g[b] - g[a] - 2 * pad));
      } return `<tr${r.h && r.h > 16 ? ` style="height:${pt(Math.min(r.h, 900))}"` : ''}>${h}</tr>`;
    });
    const f = rows[0], off = Math.max(0, f.left + (f.pad ?? 5.4)), fit = wideOf > max + 14 && wideOf < max * 1.7, k = fit ? (max + 10.8) / wideOf : 1;
    return `<table class="grid" style="width:${pt(wideOf * k)};${f.align === 'center' ? 'margin-inline:auto' : f.align === 'right' ? 'margin-left:auto' : off ? `margin-left:${pt(off)}` : ''}"><colgroup>${g.slice(1).map((x, i) => `<col style="width:${n2((x - g[i]) / wideOf * 100)}%">`).join('')}</colgroup><tbody>${body.join('')}</tbody></table>`;
  };

  let deep = 0;
  function blocks(l: Block[], max: number, tag = 'p'): string {
    if (++deep > 24) { deep--; return ''; } let out = '', after = 0, last: Para | null = null; const inCell = tag === 'p' && deep > 1;
    for (let i = 0; i < l.length; i++) {
      const b = l[i]; if ('rows' in b) { if (last && after) out += `<div style="height:${pt(after)}"></div>`; out += table(b.rows, max); after = 0; last = null; continue; } if ('rule' in b) { out += '<hr>'; after = 0; last = null; continue; }
      if (b.items.length && b.items.every(x => 't' in x && x.c.hide)) continue; if (inCell && i === l.length - 1 && i && !b.items.length && 'rows' in l[i - 1]) continue;
      if (deep === 1 && tag === 'p' && out.endsWith('<hr>') && !b.items.length && i + 1 < l.length) continue;
      if (b.p.newPage && deep === 1 && tag === 'p' && out && !out.endsWith('<hr>')) { out += '<hr>'; after = 0; last = null; }
      const nx = l[i + 1], ruled = (q: Block | null | undefined) => !!q && isPara(q) && !!b.p.box && same(q.p.box, b.p.box) && q.p.left === b.p.left, snug = last && b.p.snug !== undefined && last.p.snug === b.p.snug, open = !ruled(last), close = !ruled(nx), first = !last && !out;
      const lvl = tag === 'p' && b.p.level && deep === 1 && b.items.some(x => 't' in x && x.t.trim()) ? `h${Math.min(6, b.p.level)}` : tag; out += para(b, max, snug ? 0 : (first && deep === 1 ? 0 : b.p.before) + (last || !first ? after : 0), lvl, open, close); after = snug && nx && isPara(nx) && nx.p.snug === b.p.snug ? 0 : b.p.after; last = b.p.drop || b.p.frame?.w ? last : b;
    }
    deep--; return out;
  }

  const W = Math.max(300, Math.min(d.width, 760)), rubbish = (l?: Block[]) => { if (!l?.length) return true; const t = wordsOf(l).trim(); return /^[\s\-–—|.]*(page|seite|p\.|pagina|página)?[\s\-–—]*[\divxl]*\s*((of|von|\/|de|di|sur)\s*\d*)?[\s\-–—|.]*$/i.test(t) && !JSON.stringify(l).includes('"pic"'); };
  const trim = (l: Block[]) => { const empty = (b: Block) => isPara(b) && !b.p.box && b.items.every(i => 't' in i ? !i.t.trim() : 'mark' in i); while (l.length > 1 && empty(l[l.length - 1])) l.pop(); return l; };
  const main = blocks(trim(d.blocks), W), section = (kind: string, title: string) => { const l = d.notes.map((n, i) => ({ n, i })).filter(x => x.n.kind === kind); if (!l.length) return ''; return `<section role="doc-endnotes" class="notes">${title ? `<p class="kind">${title}</p>` : ''}${l.map(({ n, i }) => `<div id="fn${i}"><a role="doc-backlink" class="footnote-backref" href="#r${i}">${esc(n.label)}</a>${blocks(trim(n.blocks), W - 20)}</div>`).join('')}</section>`; };
  // The head belongs to the first page, whatever number was left in it.
  let told = false; const first = (l?: Block[]) => { for (const b of l ?? []) if ('items' in b) { told = false; for (const i of b.items) if ('page' in i && i.page) { i.t = told ? '' : '1'; told = true; } } else if ('rows' in b) for (const r of b.rows) for (const c of r.cells) first(c.blocks); }; first(d.head);
  const head = rubbish(d.head) ? '' : `<header>${blocks(trim(d.head!), W)}</header>`, foot = rubbish(d.foot) ? '' : `<footer>${blocks(trim(d.foot!), W)}</footer>`;
  const m = d.behind, mark = m ? `<div style="position:relative;height:0;z-index:-1"><svg aria-hidden="true" width="${pt(m.w)}" height="${pt(m.h)}" viewBox="0 0 ${m.w} ${m.h}" style="position:absolute;left:calc(50% - ${pt(m.w / 2)});top:${pt(Math.max(0, 300 - m.h / 2))};max-width:none;overflow:visible;transform:rotate(${Math.round(m.turn)}deg)"><text x="0" y="${m.h * .8}" font-size="${m.h}" textLength="${m.w}" lengthAdjust="spacingAndGlyphs" font-family="Calibri,Carlito,Arial,sans-serif" fill="${m.color ?? '#c0c0c0'}" fill-opacity="${m.alpha.toFixed(2)}">${esc(m.text)}</text></svg></div>` : '';
  const html = mark + head + main + section('foot', '') + section('end', '') + section('comment', 'Comments') + foot;
  const css = `.doc{max-width:${pt(W)};${sheetKeys.map(k => `${k}:${k === 'color' ? 'inherit' : root[k]}`).join(';')};line-height:1.17;hyphens:manual;text-wrap:wrap;font-variant-ligatures:none;hanging-punctuation:none}
.doc p,.doc h1,.doc h2,.doc h3,.doc h4,.doc h5,.doc h6{margin:0;line-height:1.17;letter-spacing:0;text-wrap:wrap;white-space:pre-wrap;font-variant-numeric:normal}
.doc span{white-space:pre-wrap}.doc table{font:inherit;line-height:inherit;font-variant-numeric:normal;margin:0}.doc .grid{table-layout:fixed;border-collapse:collapse}.doc td,.doc th{border:0;overflow-wrap:break-word}.doc th{font-weight:inherit;color:inherit;text-wrap:wrap;vertical-align:top;text-align:start}.doc .doc-wide{display:block;margin:-2px -24px;padding:2px 24px}.doc .t{display:inline-block;text-indent:0;text-align:start}.doc .tab{display:inline-flex;align-items:baseline;text-indent:0;max-width:100%}.doc .tab i{flex:1;min-width:0}.doc .box{text-indent:0;text-align:start;max-width:100%}.doc .box span[class^=p]{display:block}
.doc img{vertical-align:baseline;border-radius:0}.doc hr{margin:26pt 0;clear:both}.doc ins{text-decoration:underline;text-decoration-color:#2aa35f}.doc sup{font-size:.7em}
.doc header{margin-bottom:22pt;padding-bottom:8pt;opacity:.72}.doc footer{margin-top:26pt;padding-top:8pt;opacity:.72;clear:both}.doc .notes{margin-top:26pt;padding-top:10pt;clear:both;font-size:inherit}.doc .notes>div{position:relative;padding-left:20pt;margin-bottom:4pt}.doc .notes>div>a{position:absolute;left:0;text-decoration:none;font-size:.8em}.doc .kind{font-weight:700;margin-bottom:6pt}
${rules.join('\n')}`;
  if (!html.replace(/<br>/g, '').replace(/<(?!img|table|hr)[^>]*>/g, '').trim()) facts = { ...facts, Text: 'None' };
  if (d.lost?.length) facts = { ...facts, 'Not shown': [...new Set(d.lost)].join(', ') };
  return { view: { kind: 'doc', html, css, images }, facts };
}
