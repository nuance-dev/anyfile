import { esc, type Xml } from '../../core/bytes.ts';
import { BLACK, color, hex, pct, type Color } from './color.ts';
import { isWide, signs, type Face, type Fonts } from './fonts.ts';
import { n2 } from './geom.ts';
import { fill, fillNode, relOf, stroke, type Scope, type Sheet } from './paint.ts';

/** What a run of letters looks like. */
export interface Look { size: number; face: Face; css: string; a: number; under: boolean; strike: boolean; space: number; rise: number; mark?: string; link?: string; line: string; caps: string; up: boolean }
interface Piece { t: string; k: Look; w: number; kind: 'word' | 'space' | 'tab' | 'break' }
interface Line { pieces: Piece[]; x: number; w: number; asc: number; h: number; gap: number; room: number; last: boolean; para: Para; bullet?: { t: string; k: Look; x: number; w: number; pic?: string } }
interface Para { align: string; marL: number; marR: number; indent: number; rtl: boolean; before: (h: number) => number; after: (h: number) => number; space: number; exact: number; tabs: { pos: number; algn: string }[]; lead: number }
export interface TextStyle {
  /** Where paragraph and run settings are looked up after the text itself, nearest first: a:lstStyle-like elements. */
  lists: (Xml | undefined)[];
  /** bodyPr, nearest first. */
  body: (Xml | undefined)[];
  /** Colour and font given by the shape's style or the table's style. */
  ink?: Color | null; font?: string; bold?: boolean; italic?: boolean;
}
export interface Env { sc: Scope; sh: Sheet; fonts: Fonts; page: { n: number; of: number }; jump(id: string, action: string, sc: Scope): string }
export interface Block { w: number; h: number; svg: string; tight: number }

const kid = (l: (Xml | undefined)[], t: string) => { for (const x of l) { const k = x?.one(t); if (k) return k; } }, att = (l: (Xml | undefined)[], k: string) => { for (const x of l) { const v = x?.attr[k]; if (v !== undefined) return v; } };
const emu = (v: string | undefined, d = 0) => { const n = parseFloat(v ?? ''); return Number.isFinite(n) ? n / 12700 : d; }, yes = (v?: string) => v === '1' || v === 'true' || v === 'on';
const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
export function count(type: string, n: number): string {
  const num = /^alpha/.test(type) ? String.fromCharCode(97 + (n - 1) % 26).repeat(Math.min(9, Math.ceil(n / 26))) : /^roman/.test(type) ? ROMAN.reduce(([s, r], [v, l]) => { while (r >= v) { s += l; r -= v; } return [s, r] as [string, number]; }, ['', Math.min(n, 3999)] as [string, number])[0] : /^circleNum/.test(type) && n <= 20 ? String.fromCharCode(0x2460 + n - 1) : /^(ea1|jpn)/.test(type) && n <= 10 ? '一二三四五六七八九十'[n - 1] : String(n);
  const c = /Uc/.test(type) ? num.toUpperCase() : num; return /ParenBoth$/.test(type) ? `(${c})` : /ParenR$/.test(type) ? `${c})` : /Period$/.test(type) ? `${c}.` : /Minus$/.test(type) ? `- ${c} -` : c;
}
export function typeface(name: string | undefined, sc: Scope, k: 'latin' | 'ea' | 'cs' = 'latin'): string { const m = /^\+(mj|mn)-(lt|ea|cs)$/.exec(name ?? ''); if (!m) return name ?? ''; const f = sc.theme.fonts[m[1]]; return f?.[m[2] === 'lt' ? 'latin' : m[2] as 'ea' | 'cs'] || (k === 'latin' ? f?.latin ?? '' : ''); }

async function look(run: (Xml | undefined)[], st: TextStyle, env: Env, scale: number, box: { w: number; h: number }): Promise<Look> {
  const { sc, sh, fonts } = env, own = run.slice(0, 1), size = Math.max(1, Math.min(4000, +(att(run, 'sz') ?? 1800) / 100)) * scale;
  const tint = async (l: (Xml | undefined)[]) => { for (const x of l) { const f = fillNode(x); if (f) return f.is('noFill') ? { css: 'none', a: 1 } : fill(f, sc, sh, box); } return null; };
  // A colour on the run itself, then links, then what the shape's style says, then the inherited lists.
  const hl = kid(own, 'hlinkClick'), id = relOf(hl, 'id') ?? '', link = hl ? env.jump(id, hl.attr.action ?? '', sc) : ''; let c = await tint(own); const shape = run.slice(1, 3), rest = run.slice(3);   // paragraph defaults, then the shape's own list style
  if (link && !hl!.find('hlinkClr')) c = await fillOfScheme('hlink', sc); c ??= await tint(shape) ?? (st.ink ? { css: hex(st.ink), a: st.ink.a } : null) ?? await tint(rest) ?? { css: hex(sc.scheme.slots[sc.scheme.map.tx1 ?? 'dk1'] ?? BLACK), a: 1 };
  const lat = own[0]?.one('latin') ?? kid(shape, 'latin') ?? (st.font ? undefined : kid(rest, 'latin')), name = typeface(lat?.attr.typeface ?? st.font ?? '+mn-lt', sc) || 'Arial', eaName = typeface(kid(run, 'ea')?.attr.typeface ?? '+mn-ea', sc, 'ea');
  const b = own[0]?.attr.b ?? att(shape, 'b') ?? (st.bold === undefined ? att(rest, 'b') : String(+st.bold)), i = own[0]?.attr.i ?? att(shape, 'i') ?? (st.italic === undefined ? att(rest, 'i') : String(+st.italic)), base = pct(att(run, 'baseline')), u = att(run, 'u'), s = att(run, 'strike'), hi = own[0]?.one('highlight'), hc = hi && color(hi, sc.scheme), ln = kid(run, 'ln');
  const pen = ln ? await stroke(ln, undefined, sc, sh, box) : null, face = fonts.face(name, yes(b), yes(i), eaName), rule = fonts.rule(face); if (rule) sh.rules.add(rule);
  return { size: base ? size * .667 : size, face, css: c.css, a: c.a, under: !!u && u !== 'none' || !!link, strike: !!s && s !== 'noStrike', space: (+(att(run, 'spc') ?? 0) || 0) / 100 * scale, rise: base * size, mark: hc ? hex(hc) : undefined, link: link || undefined, line: pen ? pen.attr : '', caps: att(run, 'cap') ?? 'none', up: false };
}
async function fillOfScheme(k: string, sc: Scope) { const c = sc.scheme.slots[sc.scheme.map[k] ?? k]; return c ? { css: hex(c), a: 1 } : null; }

export const len = (t: string, k: Look) => { if (k.up) return [...t].length * k.size * 1.1; const w = k.face.wide(t) * k.size; return k.space ? w + k.space * [...t].length : w; };
const NOSTART = /[\u3001\u3002\uff0c\uff0e\uff01\uff1f\uff1a\uff1b\u300d\u300f\u3011\u3015\uff09\u3009\u300b\u30fc\u3041\u3043\u3045\u3047\u3049\u3063\u3083\u3085\u3087\u30a1\u30a3\u30a5\u30a7\u30a9\u30c3\u30e3\u30e5\u30e7%)\]},.!?:;]/, NOEND = /[\u300c\u300e\u3010\u3014\uff08\u3008\u300a(\[{]/;
function split(t: string, k: Look, out: Piece[]) {
  const add = (s: string, kind: Piece['kind'], look = k) => { if (s) out.push({ t: s, k: look, w: kind === 'tab' || kind === 'break' ? 0 : len(s, look), kind }); };
  const words = (s: string) => { if (k.caps === 'small') { for (const m of s.matchAll(/\p{Ll}+|[^\p{Ll}]+/gu)) add(/\p{Ll}/u.test(m[0]) ? m[0].toUpperCase() : m[0], 'word', /\p{Ll}/u.test(m[0]) ? { ...k, size: k.size * .8 } : k); } else add(k.caps === 'all' ? s.toUpperCase() : s, 'word'); };
  let w = ''; const flush = () => { words(w); w = ''; };
  for (const ch of t) { const c = ch.codePointAt(0)!; if (ch === '\t') { flush(); add(ch, 'tab'); } else if (ch === '\v' || ch === '\n' || ch === '\r') { flush(); if (ch !== '\r') add('\n', 'break'); } else if (ch === ' ' || c === 0x3000) { flush(); add(ch, 'space'); } else if (c < 0x1f000 && isWide(c)) { flush(); add(ch, 'word'); } else { w += ch; if ((ch === '-' || c === 0x2013 || c === 0x2014 || c === 0x200b) && w.length > 1) flush(); } } flush();
}
/** Whether a line may end between two neighbouring words. */
const may = (a: Piece, b: Piece) => { if (a.kind !== 'word' || b.kind !== 'word') return true; const x = a.t.at(-1)!, y = b.t[0]; if (NOSTART.test(y) || NOEND.test(x)) return false; return isWide(x.codePointAt(0)!) || isWide(b.t.codePointAt(0)!) || ((x === '-' || x === '\u2013' || x === '\u2014' || x === '\u200b') && a.t.length > 1); };

const LIMIT = 60000;
/** Widths from the tables know nothing of kerning, so words may stick out by a hair before they are moved. */
const slack = (w: number) => .05 + Math.min(1.5, w * .012);
/** Sets text into a width. h is only needed for columns. Drawn from 0,0 at the inside of the margins. */
export async function setText(tx: Xml, st: TextStyle, env: Env, width: number, height: number, opt: { wrap: boolean; scale?: number; less?: number; cols?: number; gap?: number; stack?: 'mixed' | 'upright' }): Promise<Block> {
  const scale = opt.scale ?? 1, cols = Math.max(1, Math.min(16, opt.cols ?? 1)), gap = opt.gap ?? 0, colW = cols > 1 ? (width - gap * (cols - 1)) / cols : width, lines: Line[] = [], nums = new Map<number, { t: string; n: number }>(); let room = LIMIT; const box = { w: width, h: height };
  const lists = [tx.one('lstStyle'), ...st.lists];
  for (const p of tx.of('p')) {
    const pp = p.one('pPr'), lvl = Math.max(0, Math.min(8, +(pp?.attr.lvl ?? 0) || 0)), chain = [pp, ...lists.map(l => l?.one(`lvl${lvl + 1}pPr`) ?? l?.one('defPPr'))], runs = chain.map(c => c?.one('defRPr'));
    const sp = (t: string) => { const s = kid(chain, t), q = s?.one('spcPct'), a = s?.one('spcPts'); return a ? { pts: +a.attr.val / 100 || 0 } : q ? { pct: pct(q.attr.val, 1) } : null; }, ls = sp('lnSpc'), be = sp('spcBef'), af = sp('spcAft'), less = opt.less ?? 0;
    const P: Para = { align: att(chain, 'algn') ?? 'l', marL: emu(att(chain, 'marL')), marR: emu(att(chain, 'marR')), indent: emu(att(chain, 'indent')), rtl: yes(att(chain, 'rtl')), space: Math.max(.2, (ls?.pct ?? 1) - less), exact: ls?.pts ?? 0, before: h => be?.pts !== undefined ? be.pts * scale : (be?.pct ?? 0) * h, after: h => af?.pts !== undefined ? af.pts * scale : (af?.pct ?? 0) * h, tabs: (kid(chain, 'tabLst')?.of('tab') ?? []).map(t => ({ pos: emu(t.attr.pos), algn: t.attr.algn ?? 'l' })).sort((a, b) => a.pos - b.pos), lead: 0 };
    const pieces: Piece[] = []; let first: Look | null = null, end: Look | null = null;
    for (const r of p.nodes) {
      const t = r.tag.slice(r.tag.indexOf(':') + 1); if (t !== 'r' && t !== 'fld' && t !== 'br' && t !== 'm') continue; const rp = r.one('rPr'), k = await look([rp, ...runs], st, env, scale, box); k.up = opt.stack === 'upright'; end = k;
      if (t === 'br') { pieces.push({ t: '\n', k, w: 0, kind: 'break' }); continue; } first ??= k; let s = t === 'm' ? r.all('t').map(x => x.text).join('') : r.one('t')?.text ?? ''; if (t === 'fld' && r.attr.type === 'slidenum') s = String(env.page.n);
      if (s.length > (room -= s.length)) s = s.slice(0, Math.max(0, room)); const sym = rp?.one('sym')?.attr.typeface, sign = signs(sym ?? k.face.name, s) ?? (sym ? null : s.replace(/[\uf020-\uf0ff]/g, c => signs('Wingdings', c)!)); split(sign ?? s, sign !== null && signs(k.face.name, 'a') ? { ...k, face: env.fonts.face('Segoe UI Symbol', k.face.bold, false) } : k, pieces);
    }
    end = first && pieces.length ? end! : await look([p.one('endParaRPr'), ...runs], st, env, scale, box); const lead = first ?? end;
    // Bullet
    const words = pieces.some(q => q.kind === 'word'), buNode = chain.map(c => c?.nodes.find(n => /:bu(None|Char|AutoNum|Blip)$/.test(n.tag))).find(Boolean); let bullet: Line['bullet'];
    if (buNode?.is('buAutoNum')) { const t = `${buNode.attr.type}|${buNode.attr.startAt ?? 1}`, had = nums.get(lvl), n = had?.t === t ? had.n + 1 : +(buNode.attr.startAt ?? 1) || 1; if (words) nums.set(lvl, { t, n }); for (const k of nums.keys()) if (k > lvl) nums.delete(k); if (words) bullet = { t: count(buNode.attr.type ?? 'arabicPeriod', n), k: lead, x: 0, w: 0 }; }
    else { for (const k of nums.keys()) if (k >= lvl) nums.delete(k); if (words && buNode?.is('buChar')) bullet = { t: [...buNode.attr.char ?? ''][0] ?? '\u2022', k: lead, x: 0, w: 0 }; else if (words && buNode?.is('buBlip')) { const to = env.sc.rels.get(relOf(buNode.one('blip')) ?? '')?.to, pic = to ? await env.sh.picture(to) : null; bullet = pic ? { t: '', k: lead, x: 0, w: lead.size * pic.w / Math.max(1, pic.h), pic: pic.uri } : { t: '\u2022', k: lead, x: 0, w: 0 }; } }
    if (bullet) {
      const pick = (...t: string[]) => chain.map(c => c?.nodes.find(n => t.includes(n.tag.slice(n.tag.indexOf(':') + 1)))).find(Boolean), bs = pick('buSzPct', 'buSzPts', 'buSzTx'), bc = pick('buClr', 'buClrTx'), bf = pick('buFont', 'buFontTx'), c = bc?.is('buClr') ? color(bc, env.sc.scheme) : null, fam = bf?.is('buFont') ? typeface(bf.attr.typeface, env.sc) : '', sg = fam ? signs(fam, bullet.t) : signs(lead.face.name, bullet.t);
      const size = (bs?.is('buSzPct') ? lead.size * Math.max(.25, Math.min(4, pct(bs.attr.val, 1))) : bs?.is('buSzPts') ? +bs.attr.val / 100 * scale : lead.size), face = sg !== null ? env.fonts.face('Segoe UI Symbol', false, false) : fam ? env.fonts.face(fam, buNode!.is('buAutoNum') && lead.face.bold, false) : lead.face;
      bullet.k = { ...lead, size, face, rise: 0, under: false, strike: false, link: undefined, mark: undefined, line: '', space: 0, ...(c ? { css: hex(c), a: c.a } : {}) }; if (sg !== null) bullet.t = sg; else bullet.t = bullet.t.replace(/[\uf020-\uf0ff]/g, x => signs('Wingdings', x)!); if (bullet.pic) bullet.w = Math.min(size * 3, bullet.w * size / lead.size); else bullet.w = len(bullet.t, bullet.k);
    }
    const start = Math.max(0, P.marL + P.indent), from = (one: boolean) => one ? bullet ? Math.max(P.marL, P.indent < 0 ? start + bullet.w : start + bullet.w + (P.marL > start ? 0 : bullet.k.size * .25)) : start : P.marL;
    // Lines
    const inner = opt.wrap ? Math.max(1, colW - P.marR) : 1e7; let one = true, cur: Piece[] = [], x = from(true); const x0 = () => from(one);
    const close = (last: boolean) => {
      let e = cur.length; while (e && cur[e - 1].kind === 'space') e--; const set = cur.slice(0, e), ks = set.length ? set.filter(q => q.kind !== 'break').map(q => q.k) : []; if (!ks.length) ks.push(cur[0]?.k ?? end!); let asc = 0, h = 0, desc = 0; for (const k of ks) { const z = k.rise ? k.size / .667 : k.size; asc = Math.max(asc, k.face.asc * z); desc = Math.max(desc, k.face.desc * z); } h = asc + desc; const full = P.exact ? P.exact * scale : h * P.space;
      const from0 = x0(); let w = 0; for (const q of set) w += q.w; const l: Line = { pieces: set, x: from0, w, asc: P.exact ? full - Math.min(desc, full * .25) : full - desc * Math.min(1, P.space), h: full, gap: 0, room: inner - from0, last, para: P }; if (one && bullet) { bullet.x = start; l.bullet = bullet; } if (one && lines.length) l.gap += P.before(h); if (last) P.lead = P.after(h); lines.push(l); cur = []; one = false; x = x0(); if (lines.length > 5000) throw new Error('too many lines');
    };
    for (let i = 0; i < pieces.length;) {
      const q = pieces[i]; if (q.kind === 'break') { cur.push(q); close(false); i++; continue; }
      if (q.kind === 'tab') { const s = P.tabs.find(t => t.pos > x + .01), to = s ? s.pos : (Math.floor(x / 72 + .001) + 1) * 72; let w = 0; if (s && s.algn !== 'l') { for (let j = i + 1; j < pieces.length && pieces[j].kind !== 'tab' && pieces[j].kind !== 'break'; j++) w += pieces[j].w; w *= s.algn === 'ctr' ? .5 : 1; } if (to > inner && cur.length && opt.wrap) { close(false); } else { q.w = Math.max(0, to - w - x); x += q.w; cur.push(q); } i++; continue; }
      if (q.kind === 'space') { cur.push(q); x += q.w; i++; continue; }
      let j = i + 1, w = q.w; while (j < pieces.length && !may(pieces[j - 1], pieces[j])) w += pieces[j++].w;
      if (x + w > inner + slack(w) && cur.some(c => c.kind !== 'space')) { close(false); continue; }
      if (x + w > inner + slack(w) * 3 && opt.wrap) { // longer than a line: break inside
        for (; i < j; i++) { const g = pieces[i]; let t = ''; for (const ch of g.t) { if (x + len(t + ch, g.k) > inner && (t || cur.length)) { if (t) cur.push({ ...g, t, w: len(t, g.k) }); close(false); t = ''; } t += ch; } if (t) { const z = len(t, g.k); cur.push({ ...g, t, w: z }); x += z; } } continue;
      }
      for (; i < j; i++) { cur.push(pieces[i]); x += pieces[i].w; }
    }
    if (cur.length || !pieces.length || pieces.at(-1)!.kind === 'break') close(true); else if (lines.length) lines.at(-1)!.last = true;
  }
  // Down the page, column by column.
  let y = 0, col = 0, max = 0, wide = 0, prev: Para | null = null; const out: string[] = [], widest = opt.wrap ? colW : lines.reduce((a, l) => Math.max(a, l.x + l.w + l.para.marR), 0);
  for (const l of lines) {
    if (prev && l.para !== prev) y += prev.lead; if (y) y += l.gap; prev = l.para; if (cols > 1 && y + l.h > height + .5 && col < cols - 1 && y > 0) { col++; y = 0; }
    const P = l.para, algn = P.rtl ? P.align === 'l' ? 'r' : P.align === 'r' ? 'l' : P.align : P.align, spare = (opt.wrap ? inner(l) : widest - l.x) - l.w, just = (algn === 'just' && !l.last || algn === 'dist') && spare > 0; let x = l.x + (algn === 'ctr' ? spare / 2 : algn === 'r' ? spare : 0) + col * (colW + gap); if (P.rtl && algn !== 'ctr') x -= algn === 'r' ? P.marL : 0; const by = y + l.asc;
    const spaces = just ? l.pieces.filter(q => q.kind === 'space').length : 0, more = spaces ? spare / spaces : 0; draw(l, x, by, more, out, opt.stack, l.para.rtl); wide = Math.max(wide, x + l.w - col * (colW + gap)); y += l.h; max = Math.max(max, y);
  }
  function inner(l: Line) { return Math.max(0, l.room); }
  return { w: widest, h: max, svg: out.join(''), tight: wide };
}

const same = (a: Look, b: Look) => a === b || (a.size === b.size && a.face === b.face && a.css === b.css && a.a === b.a && a.under === b.under && a.strike === b.strike && a.space === b.space && a.rise === b.rise && a.mark === b.mark && a.link === b.link && a.line === b.line);
export const attrs = (k: Look) => `font-family="${esc(k.face.css)}" font-size="${n2(k.size)}"${k.face.bold ? ' font-weight="700"' : ''}${k.face.italic ? ' font-style="italic"' : ''} fill="${k.css}"${k.a < 1 ? ` fill-opacity="${n2(k.a)}"` : ''}${k.under || k.strike ? ` text-decoration="${k.under ? 'underline' : ''}${k.under && k.strike ? ' ' : ''}${k.strike ? 'line-through' : ''}"` : ''}${k.space ? ` letter-spacing="${n2(k.space)}"` : ''}${k.line}`;
function draw(l: Line, x: number, y: number, more: number, out: string[], stack: 'mixed' | 'upright' | undefined, rtl: boolean) {
  const b = l.bullet; if (b) { const bx = x - l.x + b.x; out.push(b.pic ? `<image href="${b.pic}" x="${n2(bx)}" y="${n2(y - b.k.size * .8)}" width="${n2(b.w)}" height="${n2(b.k.size)}"/>` : `<text x="${n2(rtl ? x + l.w + l.x - b.x - b.w : bx)}" y="${n2(y)}" ${attrs(b.k)}>${esc(b.t)}</text>`); }
  type Seg = { t: string; k: Look; x: number; w: number }; const segs: Seg[] = []; let cx = x;
  for (const q of l.pieces) { if (q.kind === 'break') continue; const w = q.w + (q.kind === 'space' ? more : 0), p = segs.at(-1); if (q.kind === 'tab') segs.push({ t: '', k: q.k, x: cx, w }); else if (p && p.t && same(p.k, q.k)) { p.t += q.t; p.w += w; } else segs.push({ t: q.t, k: q.k, x: cx, w }); cx += w; }
  for (const s of segs) if (s.k.mark && s.w > 0) out.push(`<rect x="${n2(s.x)}" y="${n2(y - l.asc)}" width="${n2(s.w)}" height="${n2(l.h)}" fill="${s.k.mark}"/>`);
  const full = segs.filter(s => s.t); if (!full.length) return; const bidi = rtl || /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/.test(full.map(s => s.t).join(''));
  const span = (s: Seg, at: boolean) => { const inner = `<tspan${at ? ` x="${n2(s.x)}"` : ''} y="${n2(y - s.k.rise)}" ${attrs(s.k)}${more ? ` word-spacing="${n2(more)}"` : ''}${!s.k.face.own && !more && !bidi && s.t.trim() ? ` textLength="${n2(s.w - (s.k.space || 0))}" lengthAdjust="spacingAndGlyphs"` : ''}>${esc(s.t)}</tspan>`; return s.k.link ? `<a href="${esc(s.k.link)}">${inner}</a>` : inner; };
  if (stack) { // the whole block is turned by a quarter; letters that stand upright are turned back one by one
    for (const g of full) { let at = g.x, run = '', from = at; const put = () => { if (run) out.push(`<text x="${n2(from)}" y="${n2(y)}" xml:space="preserve" ${attrs(g.k)}>${esc(run)}</text>`); run = ''; }; for (const ch of g.t) { const w = len(ch, g.k); if (g.k.up || isWide(ch.codePointAt(0)!)) { put(); if (ch.trim()) out.push(`<text transform="translate(${n2(at + w / 2 + g.k.size * .36)} ${n2(y - l.asc + l.h / 2)}) rotate(-90)" text-anchor="middle" ${attrs(g.k)}>${esc(ch)}</text>`); } else { if (!run) from = at; run += ch; } at += w; } put(); } return;
  }
  if (bidi) out.push(`<text x="${n2(rtl ? x + l.w : x)}" y="${n2(y)}" direction="${rtl ? 'rtl' : 'ltr'}" unicode-bidi="embed" xml:space="preserve" style="white-space:pre">${full.map(s => span(s, false)).join('')}</text>`);
  else out.push(`<text y="${n2(y)}" xml:space="preserve" style="white-space:pre">${full.map(s => span(s, true)).join('')}</text>`);
}

const VERT = /^(vert|vert270|eaVert|wordArtVert|mongolianVert|wordArtVertRtl)$/;
/** Text inside a rectangle: margins, anchoring, columns, turning, and the shrinking PowerPoint worked out when it saved. */
export async function placeText(tx: Xml, st: TextStyle, env: Env, x: number, y: number, w: number, h: number, inset?: number[], anchorTo?: string): Promise<{ svg: string; need: number }> {
  const body = [tx.one('bodyPr'), ...st.body], [l, t, r, b] = inset ?? [emu(att(body, 'lIns'), 7.2), emu(att(body, 'tIns'), 3.6), emu(att(body, 'rIns'), 7.2), emu(att(body, 'bIns'), 3.6)]; const vert = att(body, 'vert') ?? 'horz', turned = VERT.test(vert);
  x += l; y += t; w = Math.max(1, w - l - r); h = Math.max(1, h - t - b); const W = turned ? h : w, H = turned ? w : h, wrap = (att(body, 'wrap') ?? 'square') !== 'none', auto = body.map(q => q?.nodes.find(n => /:(norm|sp|no)Autofit$/i.test(n.tag))).find(Boolean), norm = auto?.is('normAutofit') ? auto : undefined, warp = body.map(q => q?.one('prstTxWarp')).find(Boolean)?.attr.prst ?? 'textNoShape';
  const k = await setText(tx, st, env, W, H, { wrap: wrap && warp === 'textNoShape', scale: pct(norm?.attr.fontScale, 1), less: pct(norm?.attr.lnSpcReduction), cols: +(att(body, 'numCol') ?? 1) || 1, gap: emu(att(body, 'spcCol')), stack: /^(eaVert|mongolianVert)$/.test(vert) ? 'mixed' : /^wordArtVert/.test(vert) ? 'upright' : undefined }); if (!k.svg) return { svg: '', need: k.h + (turned ? 0 : t + b) };
  const a = anchorTo ?? att(body, 'anchor') ?? 't', dy = a === 'ctr' ? (H - k.h) / 2 : a === 'b' ? H - k.h : 0; let dx = 0; const algn = tx.of('p').map(p => p.one('pPr')?.attr.algn).find(Boolean) ?? att(st.lists.map(q => q?.one('lvl1pPr')), 'algn') ?? 'l';
  if (!wrap) dx = algn === 'ctr' || yes(att(body, 'anchorCtr')) ? (W - k.w) / 2 : algn === 'r' ? W - k.w : 0; else if (yes(att(body, 'anchorCtr'))) dx = Math.max(0, (W - k.tight) / 2) * (algn === 'l' ? 1 : 0);
  let move = `translate(${n2(x + dx)} ${n2(y + dy)})`; if (turned) move = vert === 'vert270' ? `translate(${n2(x)} ${n2(y + h)}) rotate(-90) translate(${n2(dx)} ${n2(dy)})` : `translate(${n2(x + w)} ${n2(y)}) rotate(90) translate(${n2(dx)} ${n2(dy)})`;
  if (warp !== 'textNoShape' && k.w > 1 && k.h > 1) move = `translate(${n2(x)} ${n2(y)}) scale(${(w / k.w).toFixed(4)} ${(h / k.h).toFixed(4)})`;   // WordArt fills its box
  const rot = (+(att(body, 'rot') ?? 0) || 0) / 60000; if (rot) move = `rotate(${n2(rot)} ${n2(x + w / 2)} ${n2(y + h / 2)}) ${move}`; return { svg: `<g transform="${move}">${k.svg}</g>`, need: k.h + (turned ? 0 : t + b) };
}
