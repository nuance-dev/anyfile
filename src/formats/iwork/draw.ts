import type { Pb, Store } from './iwa.ts';
import { number } from './format.ts';
import { arrow, callout, corners, num, plus, rounded, type Block, type Chart, type Char, type Head, type Item, type TextBox } from './model.ts';
import { Styles, color } from './styles.ts';
import { Tables } from './tables.ts';
import { read, under, type Maker } from './text.ts';

const pt = (p: Pb | undefined): [number, number] => [p?.n(1) ?? 0, p?.n(2) ?? 0];
export function path(p: Pb | undefined, sx = 1, sy = 1, dx = 0, dy = 0): string {
  let d = ''; for (const e of p?.ms(1) ?? []) { const q = e.ms(2).map(pt).map(([x, y]) => `${num(x * sx + dx)} ${num(y * sy + dy)}`); switch (e.n(1)) { case 1: d += `M${q[0]}`; break; case 2: d += `L${q[0]}`; break; case 3: if (q[1]) d += `Q${q[0]} ${q[1]}`; break; case 4: if (q[2]) d += `C${q[0]} ${q[1]} ${q[2]}`; break; case 5: d += 'Z'; } } return d.replace(/Z(M[^A-Z]*)$/, 'Z').replace(/undefined/g, '0 0');
}
/** Outline of a shape in a box of w by h. */
export function outline(s: Pb | undefined, w: number, h: number): string {
  if (!s) return rounded(w, h, 0); const pp = s.m(3), sp = s.m(4), bz = s.m(5) ?? s.m(7)?.m(1), co = s.m(6), ed = s.m(8), size = (p: Pb | undefined): [number, number] => { const [a, b] = pt(p); return [a ? w / a : 1, b ? h / b : 1]; };
  if (pp) { const [x, y] = pt(pp.m(2)), [nw, nh] = pt(pp.m(3)), t = pp.n(1) ?? 0; if (t === 100) return corners(w, h, x, y); if (t === 200) return plus(w, h, x * (nw ? w / nw : 1), y * (nh ? h / nh : 1)); return arrow(w, h, x * (nw ? w / nw : 1), y, t === 10, t === 0); }
  if (sp) { const v = sp.n(2) ?? 0, t = sp.n(1) ?? 0; if (t === 1) return corners(w, h, v); if (t === 2) { const k = Math.min(w, v <= 1 ? v * w : v); return `M0 0H${num(w - k)}L${num(w)} ${num(h / 2)}L${num(w - k)} ${num(h)}H0L${num(k)} ${num(h / 2)}Z`; } return rounded(w, h, v); }
  if (co) { const [x, y] = pt(co.m(2)); return callout(w, h, x, y, co.n(3) ?? 10, co.n(4) ?? 0, co.b(5)); }
  if (ed) { const [sx, sy] = size(ed.m(2)); let d = ''; for (const sub of ed.ms(1)) { const n = sub.ms(1).map(q => [pt(q.m(1)), pt(q.m(2)), pt(q.m(3))].map(([x, y]) => `${num(x * sx)} ${num(y * sy)}`)); if (!n.length) continue; d += `M${n[0][1]}`; for (let i = 1; i < n.length; i++) d += `C${n[i - 1][2]} ${n[i][0]} ${n[i][1]}`; if (sub.b(2)) d += `C${n[n.length - 1][2]} ${n[0][0]} ${n[0][1]}Z`; } return d; }
  if (bz) { const [sx, sy] = size(bz.m(2)); return bz.m(3) ? path(bz.m(3), sx, sy) : rounded(w, h, 0); } return rounded(w, h, 0);
}

export class Draw implements Maker {
  readonly s: Store; readonly st: Styles; readonly tables: Tables; hints = false; anchored?: (id: number, at: number) => void; private deep = 0;
  constructor(st: Styles) { this.st = st; this.s = st.s; this.tables = new Tables(st, this); }

  item(id: number | undefined, inline = false): Item | undefined {
    const o = this.s.get(id); if (!o || this.deep > 12) return; const d = under(o.pb); if (!d) return; const g = d.m(1)!, [x, y] = pt(g.m(1)), [w, h] = pt(g.m(2)), fl = g.n(3) ?? 3; if (![x, y, w, h].every(v => Number.isFinite(v) && Math.abs(v) < 1e6)) return;
    const base = { x: inline ? 0 : x, y: inline ? 0 : y, w: Math.abs(w), h: Math.abs(h) } as Item; const a = g.n(4) ?? 0; if (Math.abs(a) > .01) base.angle = a; if (fl & 4) base.flipX = true; if (fl & 8) base.flipY = true; const wrap = d.m(3); if (wrap && wrap.n(1)) base.wrap = wrap.n(4) ?? 12;
    const link = d.s(4); if (link && /^(https?|mailto):/i.test(link)) base.href = link; const alt = d.s(8); if (alt) base.alt = alt; this.deep++; try { const it = this.make(o.type, o.pb, base); if (it) { if (d.b(13) === false) it.below = this.words(d.ref(11)); if (d.b(12) === false && it.kind !== 'table' && it.kind !== 'chart') it.above = this.words(d.ref(10)); } return it; } finally { this.deep--; }
  }
  /** The title or the caption of an object. */
  private words(id: number | undefined): Block[] | undefined { let p = this.s.get(id)?.pb; for (let i = 0; p && i < 4; i++, p = p.m(1)) { const t = this.s.get(p.ref(4) ?? p.ref(2)); if (t?.type === 2001) { const b = read(this.st, t.pb, this); return b.some(x => x.runs.length) ? b : undefined; } } }
  private make(type: number, pb: Pb, b: Item): Item | undefined {
    const st = this.st, F = Styles.first;
    switch (type) {
      case 3008: { const items = pb.refs(2).flatMap(i => this.item(i) ?? []); return items.length ? { ...b, kind: 'group', items } as Item : undefined; }
      case 3005: case 3007: {
        const film = type === 3007, im = film ? [15, 16] : [15, 17, 11, 13, 12], look = st.chain(pb.ref(film ? 19 : 3), [1], [11]), it = { ...b, kind: 'pic' } as Item & { kind: 'pic' };
        for (const k of film ? im : [11, 13]) if ((it.pic = st.pics(pb.m(k)?.n(1), film ? undefined : pb.m(12)?.n(1)))) break; if (film) it.film = true; const l = F(look, p => p.m(1)); if (l) it.stroke = st.line(l); this.common(it, look.map(p => ({ op: p.n(2), sh: p.m(3), rf: p.m(4) })));
        const mask = film ? undefined : this.s.go(pb, 5); if (mask) { const g = under(mask)?.m(1), [x, y] = pt(g?.m(1)), [w, h] = pt(g?.m(2)); if (w > 0 && h > 0) { const src = mask.m(2), box = src?.m(5), d = outline(src, w, h), square = d === rounded(w, h, 0) || (box && /^M0 0L[\d.]+ 0L[\d.]+ [\d.]+L0 [\d.]+Z?$/.test(d)); it.crop = { x, y, w, h, d: square ? undefined : d }; } }
        return it.pic || film ? it : undefined;
      }
      case 6000: case 6007: { const t = this.tables.get(type === 6007 ? pb.m(1) ?? pb : pb); return t && { ...b, kind: 'table', table: t } as Item; }
      case 5021: { const c = this.chart(pb.m(10000)); return c && { ...b, kind: 'chart', chart: c } as Item; }
      case 2014: return;
    }
    let sh: Pb | undefined = pb, info: Pb | undefined; for (let i = 0; sh && i < 5 && !(sh.m(1) && under(sh.m(1)!) === sh.m(1) && sh.m(1)!.m(1)); i++) { info = sh; sh = sh.m(1); } if (!sh) return;
    const look = st.chain(sh.ref(2), [1, 1], [1, 11]).concat(st.chain(sh.ref(2), [1], [11]).filter(p => p.keys().every(k => k < 8) && p.raw(1).every(v => typeof v !== 'number'))), src = sh.m(3), it = { ...b, kind: 'shape', d: outline(src, b.w, b.h) } as Item & { kind: 'shape' };
    if (src?.b(1)) it.flipX = !it.flipX; if (src?.b(2)) it.flipY = !it.flipY; it.fill = st.fill(F(look, p => p.m(1))); const l = F(look, p => p.m(2)); if (l) it.stroke = st.line(l); this.common(it, look.map(p => ({ op: p.n(3), sh: p.m(4), rf: p.m(5) })));
    if (it.stroke) { const from = this.head(sh.m(4) ?? F(look, p => p.m(6))), to = this.head(sh.m(5) ?? F(look, p => p.m(7))); if (from) it.from = from; if (to) it.to = to; }
    const text = info && (this.s.go(info, 4) ?? this.s.go(this.s.go(info, 3), 1) ?? this.s.go(info, 2)); if (text) { const t = this.box(text, sh.ref(2)); if (t) it.text = t; } if (type === 2240) return; return it;
  }
  box(text: Pb, style: number | undefined): TextBox | undefined {
    const st = this.st, F = Styles.first, keep = this.anchored; this.anchored = undefined; let blocks; try { blocks = read(st, text, this); } finally { this.anchored = keep; } if (!blocks.some(b => b.runs.length)) return;
    const look = st.chain(style, [1, 1], [11]), p = F(look, q => q.b(5) ? null : q.m(6)), t: TextBox = { blocks, pad: p ? [p.n(2) ?? 0, p.n(3) ?? 0, p.n(4) ?? 0, p.n(1) ?? 0] : [0, 0, 0, 0], v: F(look, q => q.n(2)) ?? 0 }; if (F(look, q => q.b(1))) t.shrink = true; if (F(look, q => q.b(8))) t.upright = true;
    const col = F(look, q => q.b(3) ? null : q.m(4)), eq = col?.m(1), ne = col?.m(2); if (eq && (eq.n(1) ?? 1) > 1) { t.cols = Math.min(10, eq.n(1)!); t.gap = eq.n(2); } else if (ne?.ms(2).length) { t.cols = 1 + ne.ms(2).length; t.gap = ne.ms(2)[0].n(1); } return t;
  }
  private head(e: Pb | null | undefined): Head | undefined { if (!e || !e.m(1) || e.s(5) === 'none') return; const d = path(e.m(1)); if (!d) return; const [ex, ey] = pt(e.m(3)); return { d, filled: e.b(4) ?? true, ex, ey }; }
  private common(it: Item, look: { op?: number; sh?: Pb; rf?: Pb }[]) { const op = look.find(l => l.op !== undefined)?.op; if (op !== undefined && op < 1) it.opacity = Math.max(0, op); const sh = this.st.shadow(look.find(l => l.sh)?.sh); if (sh) it.shadow = sh; const rf = look.find(l => l.rf)?.rf?.n(1); if (rf) it.mirror = rf; }

  /* Charts keep their numbers with them, one row for each series. */
  private chart(c: Pb | undefined): Chart | undefined {
    if (!c) return; const st = this.st, t = c.n(1) ?? 1, kinds: Record<number, [Chart['type'], boolean?]> = { 1: ['column'], 2: ['bar'], 3: ['line'], 4: ['area'], 5: ['pie'], 6: ['column', true], 7: ['bar', true], 8: ['area', true], 9: ['scatter'], 10: ['column'], 11: ['column'], 12: ['column'], 13: ['bar'], 14: ['line'], 15: ['area'], 16: ['pie'], 17: ['column', true], 18: ['bar', true], 19: ['area', true], 20: ['column'], 21: ['bar'], 22: ['bubble'], 23: ['scatter'], 24: ['bubble'], 25: ['donut'], 26: ['donut'], 27: ['radar'] };
    const [type, stacked] = kinds[t] ?? ['column'], g = c.m(7); if (!g) return; let names = g.raw(2).map((_, i) => str(g, 2, i)), rows = g.raw(1).map((_, i) => str(g, 1, i)), vals = g.ms(3).map(r => r.ms(1).map(v => v.n(1) ?? v.n(4) ?? v.n(3) ?? v.n(2) ?? null)); if ((c.n(5) ?? 1) === 2) { const w = Math.max(0, ...vals.map(v => v.length)); vals = Array.from({ length: w }, (_, i) => vals.map(v => v[i] ?? null)); [names, rows] = [rows, names]; }
    if (!vals.length || vals.length > 400) return; const own = new Map((c.m(18)?.ms(2) ?? []).map(e => [e.n(1) ?? 0, e.ref(2)])), theme = c.refs(17), F = Styles.first, field = { column: 13, bar: 12, line: 48, area: 11, pie: 17, donut: 17, scatter: 53, bubble: 55, radar: 172 }[type];
    const tone = (i: number, k = field): string | undefined => { const ch = st.chain(own.get(i) ?? theme[i % Math.max(1, theme.length)], [1], [10000]), pick = (k: number, line: boolean) => { const m = F(ch, p => p.m(k)); if (!m) return; if (line) return color(m.m(1)); const f = st.fill(m); return f && ('color' in f ? f.color : 'stops' in f ? f.stops[Math.floor(f.stops.length / 2)][1] : undefined); }; return pick(k, k === 48 || k === 51 || k === 53 || k === 172) ?? pick(14, false) ?? pick(13, false) ?? pick(48, true); };
    const nons = st.chain(c.ref(10), [1], [10000]), chart: Chart = { type, stacked, names, c: {}, series: [], outer: true };
    if (type === 'scatter' || type === 'bubble') { const step = type === 'bubble' ? 3 : 2; for (let i = 0; i + 1 < vals.length; i += step) chart.series.push({ name: rows[i + 1] ?? '', xs: vals[i], values: vals[i + 1], color: tone(i / step) }); }
    else vals.forEach((v, i) => chart.series.push({ name: rows[i] ?? '', values: v, color: tone(i) })); if (t === 10 || t === 11) { const more = new Map((c.m(19)?.ms(2) ?? []).map(e => [e.n(1) ?? 0, e.ref(2)])); chart.mixed = chart.series.map((_, i) => { const k = F(st.chain(more.get(i), [1], [10000]), p => p.n(26)); return k === 3 || k === 2 || (k === undefined && i > 0) ? 'line' : 'column'; }); chart.series.forEach((s, i) => { if (chart.mixed![i] === 'line') s.color = tone(i, 51) ?? tone(i, 48); }); }
    const seen = (id: number | undefined) => st.chain(id, [1], [10000]), cat = seen(c.refs(16)[0]), val0 = seen(c.refs(14)[0]), kin = seen((c.m(19)?.ms(2) ?? []).find(e => !e.n(1))?.ref(2)), told = F(kin, p => p.b(type === 'column' || type === 'bar' ? 39 : type === 'line' ? 42 : 200)); if (told) { const f = F(kin, p => p.m(98)); chart.labels = v => number(v, f); }
    if (names.length === 1 && vals.length > 1 && !stacked && (type === 'column' || type === 'bar') && F(cat, p => p.b(12))) chart.each = true; if (F(cat, p => p.b(9)) === false) chart.names = []; const hole = F(nons, p => p.n(27)); if (type === 'donut' && hole && hole > .05 && hole < .98) chart.hole = hole;
    if (type === 'pie' || type === 'donut') chart.slice = { share: F(kin, p => p.b(44)) !== false, name: !!F(kin, p => p.b(31)), out: (F(kin, p => p.n(147)) ?? 0) > 88 }; const ax0 = (ch: Pb[], on: number, k: number) => F(ch, p => p.b(on)) ? F(ch, p => p.s(k)) || undefined : undefined, xt = ax0(cat, 13, 15), yt = ax0(val0, 14, 16); if (xt || yt) chart.axes = type === 'bar' ? { x: yt, y: xt } : { x: xt, y: yt };
    if (F(nons, p => p.b(21))) chart.title = F(nons, p => p.s(23)); if (F(nons, p => p.b(20))) { const f = c.m(3), [x, y] = pt(f?.m(1)), [w, h] = pt(f?.m(2)); chart.legend = { x, y, w, h, mid: true }; }
    const ps = c.refs(20), said = (id: number | undefined, ...k: number[]) => { const ch = st.chain(id, [1], [10000]); for (const f of k) { const v = F(ch, p => p.n(f)); if (v !== undefined && ps[v]) return st.char(ps[v]); } }, axis = said(c.ref(13) ?? c.refs(13)[0], 8, 7) ?? said(c.refs(15)[0], 6, 7), legend = said(c.ref(11), 2), look = type === 'pie' || type === 'donut' ? legend ?? axis : axis ?? legend; chart.tc = said(c.ref(9), 20);
    chart.c = look ? { font: look.font, size: look.size, color: look.color } : { size: 10 }; const val = c.refs(14).map(i => st.chain(i, [1], [10000])), edge = (k: number) => F(val[0] ?? [], p => p.m(k))?.n(1); chart.to = edge(17); chart.from = edge(18);
    const kept = c.m(10030)?.ms(1) ?? [], ax = (kept.find(e => e.m(1)?.n(1) === 2) ?? kept[0])?.m(2) ?? val.map(ch => F(ch, p => p.m(42) ?? p.m(2))).find(Boolean); if (ax && type !== 'pie' && type !== 'donut') chart.show = v => number(v, ax); return chart;
  }
}
const str = (g: Pb, k: number, i: number) => { const v = g.raw(k)[i]; return v instanceof Uint8Array ? new TextDecoder().decode(v) : ''; };
