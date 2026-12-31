// Sets type: paragraphs in, lines of SVG text out, flowing through any chain of frames and columns the way a page layout program does it.
import { esc } from '../../core/bytes.ts';
import { n2 } from './draw.ts';
import { wide, type Face } from './fonts.ts';

export interface Look { face: Face; size: number; lead: number; color: string; track?: number; rise?: number; sx?: number; under?: boolean; strike?: boolean; caps?: 'all' | 'small'; stroke?: string; strokeW?: number; op?: number; href?: string }   // lead 0: automatic
export interface Obj { w: number; h: number; svg: string; rise?: number; own?: boolean; float?: boolean }   // own: takes a line for itself; float: takes no room
export type Piece = { t: string; s: Look } | { box: Obj; s: Look };
export interface Rule { w: number; color: string; off: number; left: number; right: number; text?: boolean }
export interface Cell { col: number; span: number; rows: number; paras: Para[]; inset: [number, number, number, number]; fill?: string; edges: (Edge | null)[]; valign?: 'top' | 'center' | 'bottom' }   // inset and edges: top, left, bottom, right
export interface Edge { w: number; color: string; dash?: string }
export interface Table { cols: number[]; rows: { h: number; exact?: boolean; cells: Cell[] }[]; before?: number; after?: number }
export interface Para { pieces: Piece[]; align: 'left' | 'center' | 'right' | 'justify' | 'full'; first: number; left: number; right: number; before: number; after: number; auto?: number; tabs?: { at: number; align: 'left' | 'center' | 'right' | 'decimal'; fill?: string }[]; above?: Rule; below?: Rule; drop?: { lines: number; chars: number }; start?: 'column' | 'frame' | 'page'; shade?: string; table?: Table; last?: 'center' | 'right' }
/** hang: descenders of the last line may stick out below, only the baseline has to fit. */
export interface Frame { cols: { x: number; w: number }[]; top: number; bottom: number; page?: number; valign?: 'top' | 'center' | 'bottom' | 'justify'; first?: 'ascent' | 'cap' | 'lead' | 'line' | number; hang?: boolean; blocked?: (y0: number, y1: number) => [number, number][] }
export interface Set { svg: string[]; over: boolean; ends: number[] }

// Marks inside text that steer the flow.
export const COLUMN = '\ue001', FRAME = '\ue002', PAGE = '\ue003', INDENT = '\ue007', RIGHT = '\ue008';
interface Bit { t: string; s: Look; w: number }
interface Atom { k: 'word' | 'space' | 'tab' | 'br' | 'go' | 'box'; w: number; bits: Bit[]; box?: Obj; s: Look; go?: string }
const MIN = 9;

const span = (t: string, s: Look, k: number) => wide(t, s.face) * s.size * (s.sx ?? 1) * (s.face.own ? 1 : s.face.k * k) + (s.track ? s.track / 1000 * s.size * t.length : 0);
const lead = (s: Look, auto: number) => s.lead > 0 ? s.lead : s.size * auto;

function cut(p: Para, k: number): Atom[] {
  const out: Atom[] = []; let word: Atom | null = null; const close = () => { word = null; };
  const put = (t: string, s: Look) => { if (!t) return; const w = span(t, s, k); if (!word) out.push(word = { k: 'word', w: 0, bits: [], s }); word.bits.push({ t, s, w }); word.w += w; };
  const words = (t: string, s: Look) => {
    if (s.caps === 'small') { const lo = { ...s, caps: undefined, size: s.size * .72, lead: s.lead || s.size * (p.auto ?? 1.2) }, hi = { ...s, caps: undefined }; for (const m of t.matchAll(/(\p{Ll}+)|(\P{Ll}+)/gu)) words(m[1] ? m[1].toUpperCase() : m[2], m[1] ? lo : hi); return; }
    if (s.caps === 'all') { t = t.toUpperCase(); }
    for (const m of t.matchAll(/([\t\n\u2028\ue001-\ue003\ue007\ue008])|( +)|([\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef])|([^\s\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef\ue001-\ue008\u200b-]*[-\u2013\u2014\u200b]+)|([^ \t\n\u2028\ue001-\ue008\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef\u200b-]+)/g)) {
      if (m[1]) { close(); const c = m[1]; if (c === INDENT) continue; out.push(c === '\t' || c === RIGHT ? { k: 'tab', w: 0, bits: [], s, go: c === RIGHT ? c : undefined } : c === '\n' || c === '\u2028' ? { k: 'br', w: 0, bits: [], s } : { k: 'go', w: 0, bits: [], s, go: c }); }
      else if (m[2]) { close(); out.push({ k: 'space', w: span(m[2], s, k), bits: [{ t: m[2], s, w: span(m[2], s, k) }], s }); }
      else if (m[3]) { if (word && /[、。，．）」』】！？：；]/.test(m[3])) put(m[3], s); else { close(); put(m[3], s); } if (/[（「『【]/.test(m[3])) continue; }
      else if (m[4]) { put(m[4], s); close(); } else put(m[5].replace(/[\u00ad\ufeff\u0000-\u0008\u000b\u000c\u000e-\u001f\ue000-\ue0ff]/g, ''), s);
    }
  };
  for (const q of p.pieces) if ('box' in q) { close(); out.push({ k: 'box', w: q.box.float ? 0 : q.box.w, bits: [], box: q.box, s: q.s }); } else words(q.t, q.s);
  return out;
}

const attrs = (s: Look) => `font-family="${esc(s.face.css)}" font-size="${n2(s.size)}"${s.face.weight !== 400 ? ` font-weight="${s.face.weight}"` : ''}${s.face.italic ? ' font-style="italic"' : ''} fill="${s.color}"${s.op !== undefined && s.op < 1 ? ` fill-opacity="${n2(s.op)}"` : ''}${s.stroke ? ` stroke="${s.stroke}" stroke-width="${n2(s.strokeW ?? 1)}"` : ''}${s.under || s.strike ? ` text-decoration="${[s.under && 'underline', s.strike && 'line-through'].filter(Boolean).join(' ')}"` : ''}`;
/** Text elements that share a look are wrapped once. */
class Ink {
  private out: string[] = []; private was = ''; private run: string[] = [];
  text(x: number, y: number, t: string, s: Look, k: number, gap = 0) {
    const f = (s.sx ?? 1) * (s.face.own ? 1 : s.face.k * k), a = attrs(s), ls = s.track ? ` letter-spacing="${n2(s.track / 1000 * s.size / f)}"` : '', ws = gap ? ` word-spacing="${n2(gap / f)}"` : '';
    if (a !== this.was) { this.flush(); this.was = a; } const el = `<text${Math.abs(f - 1) < .004 ? ` x="${n2(x)}" y="${n2(y)}"` : ` transform="matrix(${Math.round(f * 1e4) / 1e4} 0 0 1 ${n2(x)} ${n2(y)})"`}${ls}${ws}>${esc(t)}</text>`;
    this.run.push(s.href ? `<a href="${esc(s.href)}">${el}</a>` : el);
  }
  raw(s: string) { this.flush(); this.out.push(s); }
  private flush() { if (this.run.length) this.out.push(`<g ${this.was}>${this.run.join('')}</g>`); this.run = []; this.was = ''; }
  get s() { this.flush(); return this.out.join(''); }
}

const ASC = .73, DESC = .22;
/** k squeezes stand-in typefaces, so that text which fitted its frames when it was made still fits. */
export function compose(paras: Para[], frames: Frame[], k = 1): Set {
  const svg: string[] = frames.map(() => ''), ends = frames.map(() => 0); let fi = 0, ci = 0, base = NaN, ink = new Ink(), under = new Ink(), end = 0, over = false, lines = 0;
  const F = () => frames[fi], top = () => F().top;
  const seal = () => {   // this column is done
    const f = F(); let dy = 0; if (end && f.valign && f.valign !== 'top' && f.valign !== 'justify') dy = Math.max(0, f.bottom - end) / (f.valign === 'center' ? 2 : 1); const s = under.s + ink.s;
    svg[fi] += dy > .01 ? `<g transform="translate(0 ${n2(dy)})">${s}</g>` : s; ends[fi] = Math.max(ends[fi], end); ink = new Ink(); under = new Ink(); end = 0; base = NaN; lines = 0;
  };
  const next = (how?: string) => { seal(); if (!how || how === COLUMN) { if (++ci < F().cols.length) return true; } const was = F().page; ci = 0; do fi++; while (how === PAGE && fi < frames.length && frames[fi].page === was && was !== undefined); if (fi < frames.length) return true; over = true; return false; };
  const segments = (y0: number, y1: number, x0: number, x1: number): [number, number][] => {
    let free: [number, number][] = [[x0, x1]]; for (const [a, b] of F().blocked?.(y0, y1) ?? []) free = free.flatMap(([p, q]) => b <= p || a >= q ? [[p, q] as [number, number]] : [[p, a], [b, q]] as [number, number][]); return free.filter(([p, q]) => q - p > MIN);
  };
  if (!frames.length) return { svg, over: paras.length > 0, ends };

  for (let pi = 0; pi < paras.length && !over; pi++) {
    const p = paras[pi], auto = p.auto ?? 1.2; if (p.start && (end || ci || fi) && !(p.start === 'column' && !end)) if (!next(p.start === 'page' ? PAGE : p.start === 'frame' ? FRAME : COLUMN)) break;
    if (p.table) { if (!table(p.table)) break; continue; }
    const atoms = cut(p, k), last = p.pieces.at(-1)?.s ?? atoms[0]?.s; if (!last) continue; let i = 0, line = 0, gapped = false, dw = 0, dl = 0;
    if (p.drop && p.drop.lines > 1 && atoms[0]?.k === 'word') {
      const chars = Math.max(1, p.drop.chars); let left = chars; const bits: Bit[] = []; while (left > 0 && atoms[0]?.k === 'word') { const a = atoms[0], b = a.bits[0], g = [...b.t], h = g.slice(0, left).join(''); left -= Math.min(left, g.length); bits.push({ ...b, t: h }); b.t = g.slice(h.length).join(''); a.w -= b.w; b.w = b.t ? span(b.t, b.s, k) : 0; a.w += b.w; if (!b.t) a.bits.shift(); if (!a.bits.length) atoms.shift(); }
      const s = bits[0].s, L = lead(s, auto), S = ((p.drop.lines - 1) * L + s.size * .72) / .72; if (base + L * (p.drop.lines + .2) + p.before > F().bottom) { if (!next()) break; }
      const y = (Number.isNaN(base) ? top() + first(s.size, L) : base + p.before + L) + (p.drop.lines - 1) * L; let x = F().cols[ci].x + p.left + p.first; const x0 = x; for (const b of bits) { const q = { ...b.s, size: S * (b.s.size / s.size) }; ink.text(x, y, b.t, q, k); x += span(b.t, q, k); } dw = x - x0 + s.size * .08; dl = p.drop.lines;
    }
    if (!atoms.length) atoms.push({ k: 'word', w: 0, bits: [], s: last });
    let guard = 0;
    while (i < atoms.length || (i === atoms.length && atoms[i - 1]?.k === 'br' && line > 0 && atoms[i - 1].bits.length === 0 && false)) {
      if (guard++ > 200000) throw new Error('text does not settle');
      if (atoms[i].k === 'go') { const g = atoms[i++].go; if (!next(g)) break; gapped = false; continue; }
      const f = F(), c = f.cols[ci], s0 = atoms[i].s, L0 = lead(s0, auto), isTop = Number.isNaN(base), sb = line === 0 && !isTop && !gapped ? p.before : 0;
      const y0 = isTop ? top() : base + sb + L0 - s0.size * ASC, indent = p.left + (line === 0 ? p.first : 0) + (line < dl ? dw - (line === 0 ? p.first : 0) : 0), X0 = c.x + Math.max(0, indent), X1 = c.x + c.w - p.right;
      let seg = f.blocked ? segments(y0, y0 + L0, X0, X1) : [[X0, Math.max(X0 + MIN, X1)] as [number, number]];
      const need = Math.min(atoms[i].k === 'word' ? atoms[i].w : 0, c.w * .5); if (f.blocked) { seg = seg.filter(([a, b]) => b - a >= Math.max(MIN, need)); if (!seg.length) { if (isTop) { base = top() - L0 + 4; if (base + 4 > f.bottom) { if (!next()) break; } lines = 1; } else base += 4; if (base > f.bottom && !next()) break; continue; } }
      /* fill */
      const placed: { a: Atom; x: number; bits: Bit[] }[] = []; let ended = false, mx = 0, ml = 0, tall = 0, j = i; const runs: { from: number; to: number; x0: number; x1: number; w: number; tab: number }[] = [];
      for (const [a, b] of seg) {
        let x = a, fromTab = placed.length, spaces = 0; const from = placed.length;
        while (j < atoms.length) {
          const t = atoms[j]; if (t.k === 'br' || t.k === 'go') { ended = true; if (t.k === 'br') { mx ||= t.s.size; ml ||= lead(t.s, auto); j++; } break; }
          if (t.k === 'space') { placed.push({ a: t, x, bits: t.bits }); x += t.w; spaces += t.w; mx = Math.max(mx, t.s.size); ml = Math.max(ml, lead(t.s, auto)); j++; continue; }
          if (t.k === 'tab') {
            const rel = x - c.x; let stop = t.go === RIGHT ? { at: b - c.x, align: 'right' as const, fill: undefined } : p.tabs?.find(q => q.at > rel + .5); if (!stop && rel < p.left - .5) stop = { at: p.left, align: 'left' }; if (stop && rel < p.left - .5 && stop.at > p.left && line === 0) stop = { at: p.left, align: 'left' }; stop ??= { at: (Math.floor((rel + .5) / 36) + 1) * 36, align: 'left' };
            let nx = c.x + stop.at; if (stop.align !== 'left') { let w = 0; for (let q = j + 1; q < atoms.length && atoms[q].k !== 'tab' && atoms[q].k !== 'br'; q++) { if (stop.align === 'decimal') { const m = /[.,]/.exec(atoms[q].bits.map(z => z.t).join('')); if (m) { w += span(atoms[q].bits.map(z => z.t).join('').slice(0, m.index), atoms[q].s, k); break; } } w += atoms[q].w; } nx -= stop.align === 'center' ? w / 2 : w; if (nx < x) nx = x; }
            if (nx > b + .5) { if (placed.length > from) { if (stop.align === 'left') { j++; break; } nx = x; } else nx = x; }
            if (stop.fill && nx > x) { const fw = span(stop.fill, t.s, k) || 3, cnt = Math.min(400, Math.floor((nx - x) / fw)); if (cnt > 0) placed.push({ a: t, x: nx - cnt * fw, bits: [{ t: stop.fill.repeat(cnt), s: t.s, w: cnt * fw }] }); }
            x = nx; j++; fromTab = placed.length; spaces = 0; mx = Math.max(mx, t.s.size); ml = Math.max(ml, lead(t.s, auto)); continue;
          }
          const slack = p.align === 'justify' || p.align === 'full' ? spaces * .2 : 0;
          if (x + t.w > b + slack + .05) {
            if (placed.length > from || t.k === 'box') { if (placed.length > from || seg.length > 1) break; }
            else if (x > a + .5 && t.w <= X1 - X0) break; else if (t.w > b - x) {   // a word wider than the column is broken where it must
              if (seg.length > 1 && t.w < X1 - X0) break;
              let w = 0; const head: Bit[] = [], rest: Bit[] = []; for (const q of t.bits) { let h = ''; if (!rest.length) for (const ch of q.t) { const cw = span(ch, q.s, k); if (w + cw > b - x && (h || head.length)) break; h += ch; w += cw; } if (h) head.push({ t: h, s: q.s, w: span(h, q.s, k) }); if (h.length < q.t.length) { const r = q.t.slice(h.length); rest.push({ t: r, s: q.s, w: span(r, q.s, k) }); } }
              if (rest.length) atoms.splice(j, 1, { ...t, bits: head, w: head.reduce((n, q) => n + q.w, 0) }, { ...t, bits: rest, w: rest.reduce((n, q) => n + q.w, 0) });
            }
          }
          const u = atoms[j]; placed.push({ a: u, x, bits: u.bits }); x += u.w; if (u.box) { if (!u.box.float) { tall = Math.max(tall, u.box.h - (u.box.rise ?? 0)); } mx ||= u.s.size; ml ||= lead(u.s, auto); } for (const q of u.bits) { mx = Math.max(mx, q.s.size); ml = Math.max(ml, lead(q.s, auto)); } if (!u.bits.length && !u.box) { mx ||= u.s.size; ml ||= lead(u.s, auto); } j++; if (u.box?.own) { ended ||= j >= atoms.length; break; }
        }
        let e = placed.length; while (e > from && placed[e - 1].a.k === 'space') e--; const w = e > from ? placed[e - 1].x + placed[e - 1].a.w : a; runs.push({ from, to: e, x0: a, x1: b, w: w - a, tab: Math.min(fromTab, e) }); if (ended || j >= atoms.length) break;
      }
      if (j === i) { if (guard > 1e5) break; if (atoms[i].k === 'box') { if (!next()) break; continue; } j = i + 1; }
      /* where it sits */
      let L = Math.max(ml, tall > mx * ASC ? tall + Math.max(0, ml - mx * ASC) : 0); if (!L) L = L0; const by = isTop ? top() + (tall > mx ? tall : first(mx, ml)) : base + sb + L, low = f.hang ? -mx * .04 : mx * (DESC - .1);
      if (by + low > f.bottom && !(isTop && !lines && fi === frames.length - 1 && ci === f.cols.length - 1 && by - mx * .4 < f.bottom)) { if (!next()) break; gapped = true; continue; }
      const lastLine = ended || j >= atoms.length;
      if (line === 0 && p.above) rule(p.above, by, c, p, runs[0]); if (p.shade) under.raw(`<rect x="${n2(c.x + p.left)}" y="${n2(by - mx * .8 - (line ? L - mx : 0))}" width="${n2(c.w - p.left - p.right)}" height="${n2(mx * 1.05 + (line ? L - mx : 0))}" fill="${p.shade}"/>`);
      for (const r of runs) {
        const free = r.x1 - r.x0 - r.w; let dx = 0, gap = 0, al = p.align as string; if (al === 'justify') al = lastLine ? p.last ?? 'left' : 'full'; if (al === 'center') dx = free / 2; else if (al === 'right') dx = free; if (dx < 0) dx = 0;
        if (al === 'full') { let n = 0; for (let q = r.tab; q < r.to; q++) if (placed[q].a.k === 'space') n += placed[q].bits[0].t.length; if (n && free < r.w * .6) gap = free / n; }
        let g: { x: number; t: string; s: Look } | null = null, add = 0; const flush = () => { if (g && g.t.trim()) ink.text(g.x, by - (g.s.rise ?? 0), g.t.replace(/ +$/, '').replace(/ {2,}/g, m => '\u00a0'.repeat(m.length)), g.s, k, gap); g = null; };
        for (let q = r.from; q < r.to; q++) { const a = placed[q]; if (a.a.box) { flush(); ink.raw(`<g transform="translate(${n2(a.x + dx + add)} ${n2(by - (a.a.box.rise ?? 0) - a.a.box.h)})">${a.a.box.svg}</g>`); continue; } let x = a.x + dx + add; for (const b of a.bits) { if (a.a.k === 'space' && (!g || (g as { s: Look }).s !== b.s)) { flush(); x += b.w; continue; } if (g && (g as { s: Look }).s === b.s && q !== r.tab) (g as { t: string }).t += b.t; else { flush(); g = { x, t: b.t, s: b.s }; } x += b.w; } if (a.a.k === 'space' && q >= r.tab) add += gap * a.bits[0].t.length; }
        flush();
      }
      base = by; end = by + mx * DESC; lines++; line++; i = j; gapped = false; if (i >= atoms.length && p.below) rule(p.below, by, c, p, runs[0]);
    }
    if (!over) { if (!Number.isNaN(base)) { base += p.after; } }
  }
  if (!over || fi < frames.length) seal();
  return { svg, over, ends };

  function first(size: number, L: number) { const o = F().first ?? 'ascent'; return typeof o === 'number' ? Math.max(o, 0) : o === 'cap' ? size * .7 : o === 'lead' ? L : o === 'line' ? size * .905 + Math.max(0, L - size * 1.15) / 2 : size * ASC; }
  function rule(r: Rule, y: number, c: { x: number; w: number }, p: Para, run?: { x0: number; w: number }) { const a = r.text && run ? run.x0 + r.left : c.x + p.left + r.left, b = r.text && run ? run.x0 + run.w - r.right : c.x + c.w - p.right - r.right; under.raw(`<path d="M${n2(a)} ${n2(y + r.off)}H${n2(b)}" stroke="${r.color}" stroke-width="${n2(r.w)}"/>`); }
  function table(t: Table): boolean {
    const xs = [0]; for (const w of t.cols) xs.push(xs.at(-1)! + w); const n = t.cols.length;
    const inside = t.rows.map(r => r.cells.map(c => { const w = xs[Math.min(n, c.col + c.span)] - xs[Math.min(n, c.col)] - c.inset[1] - c.inset[3], s = compose(c.paras, [{ cols: [{ x: 0, w: Math.max(MIN, w) }], top: 0, bottom: 1e5 }], k); return { s: s.svg[0], h: s.ends[0] + c.inset[0] + c.inset[2] }; }));
    const hs = t.rows.map((r, i) => Math.max(r.h, r.exact ? 0 : r.cells.reduce((m, c, j) => c.rows === 1 ? Math.max(m, inside[i][j].h) : m, 0)));
    t.rows.forEach((r, i) => r.cells.forEach((c, j) => { if (c.rows > 1) { const e = Math.min(hs.length, i + c.rows); let h = 0; for (let q = i; q < e; q++) h += hs[q]; if (inside[i][j].h > h && !r.exact) hs[e - 1] += inside[i][j].h - h; } }));
    let y = Number.isNaN(base) ? top() : end + (t.before ?? 0);
    for (let i = 0; i < t.rows.length; i++) {
      if (y + hs[i] > F().bottom + 1 && !(y === top() && hs[i] > F().bottom - top())) { end = y; if (!next()) return false; y = top(); }
      const x0 = F().cols[ci].x; let lines = '';
      t.rows[i].cells.forEach((c, j) => {
        let h = 0; for (let q = i; q < Math.min(hs.length, i + c.rows); q++) h += hs[q]; const a = x0 + xs[Math.min(n, c.col)], b = x0 + xs[Math.min(n, c.col + c.span)], q = inside[i][j], dy = c.valign === 'center' ? (h - q.h) / 2 : c.valign === 'bottom' ? h - q.h : 0;
        if (c.fill) under.raw(`<rect x="${n2(a)}" y="${n2(y)}" width="${n2(b - a)}" height="${n2(h)}" fill="${c.fill}"/>`); if (q.s) ink.raw(`<g transform="translate(${n2(a + c.inset[1])} ${n2(y + c.inset[0] + Math.max(0, dy))})">${q.s}</g>`);
        const L = [[a, y, b, y], [a, y, a, y + h], [a, y + h, b, y + h], [b, y, b, y + h]]; c.edges.forEach((e, z) => { if (e && e.w > 0) lines += `<path d="M${n2(L[z][0])} ${n2(L[z][1])}L${n2(L[z][2])} ${n2(L[z][3])}" stroke="${e.color}" stroke-width="${n2(e.w)}"${e.dash ? ` stroke-dasharray="${e.dash}"` : ''}/>`; });
      });
      if (lines) ink.raw(lines); y += hs[i]; end = y; base = y - 2;
    }
    base = y + (t.after ?? 0); end = y; return true;
  }
}

/** Sets the text; when it runs over with a stand-in typeface, tries again a little narrower until it fits. */
export function fit(paras: Para[], frames: Frame[], max = .8): Set {
  const a = compose(paras, frames); if (!a.over || !frames.length || paras.every(p => p.pieces.every(q => q.s.face.own) && !p.table)) return a;
  for (let k = .97; k >= max - .001; k -= .03) { const b = compose(paras, frames, k); if (!b.over) return b; } return paras.length > 400 ? a : compose(paras, frames, .92);
}
/** The same, but no word is ever left out: what still runs over is set smaller, and at last it leaves the frame. */
export function whole(paras: Para[], frames: Frame[], max?: number): Set {
  const a = fit(paras, frames, max); if (!a.over || !frames.length) return a; const less = (m: number) => paras.map(p => ({ ...p, before: p.before * m, after: p.after * m, pieces: p.pieces.map(q => 's' in q && q.s ? { ...q, s: { ...q.s, size: q.s.size * m, lead: q.s.lead * m } } : q) }) as Para);
  if (paras.length <= 400) for (let m = .95; m > .64; m -= .05) { const b = compose(less(m), frames, .92); if (!b.over) return b; }
  const end = frames.at(-1)!; return compose(less(.8), [...frames.slice(0, -1), { ...end, bottom: 1e5, valign: 'top' }], .92);
}
