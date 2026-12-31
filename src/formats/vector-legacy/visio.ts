// Visio. Three spellings (zip, plain XML, binary) of one idea: a shape is a small spreadsheet, and what it does not say comes from its master, then from its styles.
import { Xml, Zip, ascii, decodeText } from '../../core/bytes.ts';
import type { Bytes, Page } from '../../core/types.ts';
import { spline } from './cgm.ts';
import { dib } from './dib.ts';
import { letters } from './letters.ts';
import { Path, Pen, at, hex, hsb, inv, mix, move, mul, scale, turn, type M, type Pix, type Stop, type Style } from './pen.ts';
import { flow, write, type Para, type Run } from './words.ts';

export type Cells = Record<string, string>;
export interface Row { t?: string; del?: boolean; c: Cells }
export interface Geo { del?: boolean; whole?: boolean; c: Cells; rows: Map<number, Row> }
export type Bit = string | { cp?: number; pp?: number };
export interface Shape { id: number; type?: string; master?: number; inner?: number; ls?: number; fs?: number; ts?: number; del?: boolean; c: Cells; chars: Map<number, Cells>; paras: Map<number, Cells>; geos: Map<number, Geo>; stops: Map<number, Cells>; text?: Bit[]; kids: Shape[]; pic?: { kind: string; data: Bytes }; name?: string }
export interface Sheet { id: number; name?: string; back?: number; isBack?: boolean; c: Cells; layers: Map<number, Cells>; shapes: Shape[] }
export interface Doc { colors: string[]; fonts: Map<string, string>; styles: Map<number, Shape>; masters: Map<number, Sheet>; pages: Sheet[]; theme?: Theme }
export const shape = (id: number): Shape => ({ id, c: {}, chars: new Map(), paras: new Map(), geos: new Map(), stops: new Map(), kids: [] });
export const PALETTE = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff', '#800000', '#008000', '#000080', '#808000', '#800080', '#008080', '#c0c0c0', '#e6e6e6', '#cdcdcd', '#b3b3b3', '#9a9a9a', '#808080', '#666666', '#4d4d4d', '#333333', '#1a1a1a'];

/** The look a Visio 2013 file names instead of colours. */
class Theme {
  private clr = new Map<string, string>(); private vary: string[][]; private fills: Xml[]; private lines: Xml[]; private fonts: Xml[]; private styles: { fill: number; line: number; font: number }[][]; font = '';
  constructor(x: Xml) {
    for (const k of x.find('clrScheme')?.nodes ?? []) { const c = this.color(k.nodes[0], ''); if (c) this.clr.set(k.tag.replace(/^\w+:/, ''), c); } const bk = x.find('bkgnd'); if (bk) this.clr.set('bk', this.color(bk.nodes[0], ''));
    this.vary = x.all('variationClrScheme').map(s => s.nodes.map(v => this.color(v.nodes[0], ''))); const f = x.find('fmtScheme'); this.fills = f?.find('fillStyleLst')?.nodes ?? []; this.lines = f?.find('lnStyleLst')?.nodes ?? []; this.fonts = x.find('fontStyles')?.nodes ?? [];
    this.styles = x.all('variationStyleScheme').map(s => s.nodes.map(v => ({ fill: +v.attr.fillIdx, line: +v.attr.lineIdx, font: +v.attr.fontIdx }))); this.font = x.find('minorFont')?.find('latin')?.attr.typeface ?? '';
  }
  pick(n: number, v: number) { return (n >= 100 && n < 107 ? this.vary[v]?.[n - 100] : this.clr.get(['dk1', 'lt1', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'bk'][n >= 200 ? n - 200 : n])) ?? '#5b9bd5'; }
  color(x: Xml | undefined, ph: string): string {
    if (!x) return ph; let c = x.is('srgbClr') ? '#' + x.attr.val.toLowerCase() : x.is('sysClr') ? '#' + (x.attr.lastClr ?? 'ffffff').toLowerCase() : x.is('schemeClr') ? x.attr.val === 'phClr' ? ph : this.clr.get({ tx1: 'dk1', tx2: 'dk2', bg1: 'lt1', bg2: 'lt2' }[x.attr.val] ?? x.attr.val) ?? ph : ph; if (!/^#[\da-f]{6}$/.test(c)) return ph;
    for (const k of x.nodes) { const v = +k.attr.val / 1e5; if (k.is('tint')) c = mix('#ffffff', c, v); else if (k.is('shade')) c = mix('#000000', c, v); else if (k.is('lumMod') || k.is('lumOff') || k.is('satMod')) { const [h, s, l] = hsl(c); c = k.is('satMod') ? unhsl(h, Math.min(1, s * v), l) : unhsl(h, s, k.is('lumMod') ? l * v : l + v); } } return c;
  }
  private style(m: number, v: number, k: 'fill' | 'line' | 'font') { return m >= 100 ? (this.styles[v]?.[m - 100]?.[k] ?? 1) : m; }
  fill(m: number, ph: string, v: number): string | { stops: Stop[]; angle: number } | null { const f = this.fills[this.style(m, v, 'fill') - 1]; if (!m) return null; if (!f) return ph; if (f.is('gradFill')) return { stops: f.all('gs').map(g => [+g.attr.pos / 1e5, this.color(g.nodes[0], ph)]), angle: +(f.find('lin')?.attr.ang ?? 0) / 6e4 }; return f.is('noFill') ? null : this.color(f.nodes[0], ph); }
  line(m: number, ph: string, v: number): { color: string | null; w: number } { const l = this.lines[this.style(m, v, 'line') - 1]; if (!m || !l) return { color: m ? ph : null, w: 1 / 96 }; const f = l.nodes[0]; return { color: f?.is('noFill') ? null : this.color(f?.is('gradFill') ? f.find('gs')?.nodes[0] : f?.nodes[0], ph), w: +(l.attr.w ?? 9525) / 914400 }; }
  words(m: number, ph: string, v: number) { const f = this.fonts[this.style(m, v, 'font') - 1]; return f ? this.color(f.find('color')?.nodes[0], ph) : ph; }
}
const hsl = (c: string) => { const n = parseInt(c.slice(1), 16), r = (n >> 16) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255, a = Math.max(r, g, b), z = Math.min(r, g, b), l = (a + z) / 2, d = a - z; return [d ? 60 * (a === r ? ((g - b) / d + 6) % 6 : a === g ? (b - r) / d + 2 : (r - g) / d + 4) : 0, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l]; };
const unhsl = (h: number, s: number, l: number) => { l = Math.max(0, Math.min(1, l)); const v = l + s * Math.min(l, 1 - l); return hsb(h, v ? 2 * (1 - l / v) : 0, v); };

const over = (a: Map<number, Cells>, b: Map<number, Cells>) => { const o = new Map(a); for (const [k, v] of b) o.set(k, { ...a.get(k), ...v }); return o; };
const num = (c: Cells, k: string, d = 0) => { const v = parseFloat(c[k]); return Number.isFinite(v) ? v : d; };
const LINE = /^(Line|BeginArrow|EndArrow|Rounding|CompoundType)/, FILL = /^(Fill|Shdw|ShapeShdw)/;
const DASH: Record<number, number[]> = { 2: [6, 3], 3: [1, 3], 4: [6, 3, 1, 3], 5: [6, 3, 1, 3, 1, 3], 6: [6, 3, 6, 3, 1, 3], 7: [14, 2, 6, 2], 8: [14, 2, 6, 2, 6, 2], 9: [3, 2], 10: [1, 2], 11: [3, 2, 1, 2], 12: [3, 2, 1, 2, 1, 2], 13: [3, 2, 3, 2, 1, 2], 14: [7, 2, 3, 2], 15: [7, 2, 3, 2, 3, 2], 16: [12, 6], 17: [1, 6], 18: [12, 6, 1, 6], 19: [12, 6, 1, 6, 1, 6], 20: [12, 6, 12, 6, 1, 6], 21: [28, 4, 12, 4], 22: [28, 4, 12, 4, 12, 4], 23: [2, 2] };

type Seg = { o: 'M' | 'L' | 'C'; p: number[] };
class Drawer {
  pen = new Pen(); d: Doc; k = 1; page!: Sheet; private hidden = new Set<string>(); private pics = new Map<Bytes, Pix | null>();
  constructor(d: Doc) { this.d = d; }
  color(v: string | undefined, d: string): string { if (v === undefined) return d; const h = /^#([\da-f]{6})/i.exec(v); if (h) return '#' + h[1].toLowerCase(); const m = /RGB\((\d+),\s*(\d+),\s*(\d+)\)/i.exec(v); if (m) return hex(+m[1], +m[2], +m[3]); const n = parseInt(v); return Number.isFinite(n) ? this.d.colors[n] ?? PALETTE[n] ?? d : d; }
  private chain(id: number | undefined, k: 'ls' | 'fs' | 'ts', ok: (n: string) => boolean, out: Cells, chars?: Map<number, Cells>, paras?: Map<number, Cells>, n = 0) {
    const s = id === undefined ? undefined : this.d.styles.get(id); if (!s || n > 12) return; if (s[k] !== id) this.chain(s[k], k, ok, out, chars, paras, n + 1); for (const c in s.c) if (ok(c)) out[c] = s.c[c];
    if (chars && s.chars.size) chars.set(0, { ...chars.get(0), ...s.chars.values().next().value }); if (paras && s.paras.size) paras.set(0, { ...paras.get(0), ...s.paras.values().next().value });
  }
  /** Everything a shape says or inherits. */
  full(s: Shape, m?: Shape): Shape {
    const c: Cells = {}, chars = new Map<number, Cells>(), paras = new Map<number, Cells>(), ls = s.ls ?? m?.ls, fs = s.fs ?? m?.fs, ts = s.ts ?? m?.ts;
    this.chain(ts, 'ts', n => !LINE.test(n) && !FILL.test(n), c, chars, paras); this.chain(fs, 'fs', n => FILL.test(n) || /^QuickStyle(Fill|Shadow|Eff)/.test(n), c); this.chain(ls, 'ls', n => LINE.test(n) || /^QuickStyleLine/.test(n), c); Object.assign(c, m?.c, s.c); let geos = s.geos;
    if (m) { geos = new Map(m.geos); for (const [k, g] of s.geos) { const b = m.geos.get(k); if (!b || g.whole) { geos.set(k, g); continue; } const rows = new Map(b.rows); for (const [i, r] of g.rows) { const q = b.rows.get(i); rows.set(i, { t: r.t ?? q?.t, del: r.del, c: r.t && q?.t && r.t !== q.t ? r.c : { ...q?.c, ...r.c } }); } geos.set(k, { del: g.del, c: { ...b.c, ...g.c }, rows }); } }
    const all = (own: Map<number, Cells>, mine: Map<number, Cells> | undefined, base: Map<number, Cells>) => { const z = base.get(0) ?? {}, o = new Map<number, Cells>(), l = over(mine ?? new Map(), own); for (const [k, v] of l) o.set(k, { ...z, ...v }); if (!o.size) o.set(0, z); return o; };
    return { ...s, type: s.type ?? m?.type, c, geos, chars: all(s.chars, m?.chars, chars), paras: all(s.paras, m?.paras, paras), stops: over(m?.stops ?? new Map(), s.stops), text: s.text ?? m?.text, pic: s.pic ?? m?.pic, kids: s.kids.length ? s.kids : m?.kids ?? [] };
  }
  private find(l: Shape[], id: number): Shape | undefined { for (const s of l) { if (s.id === id) return s; const f = this.find(s.kids, id); if (f) return f; } }

  sheet(p: Sheet, back = false) {
    this.page = p; this.k = 72 * num(p.c, 'PageScale', 1) / (num(p.c, 'DrawingScale', 1) || 1); if (!(this.k > 0)) this.k = 72; const h = num(p.c, 'PageHeight', 11) * this.k, w = num(p.c, 'PageWidth', 8.5) * this.k;
    if (p.back !== undefined && !back) { const b = this.d.pages.find(q => q.id === p.back); if (b && b !== p) { const k = this.k; this.sheet(b, true); this.page = p; this.k = k; } }
    this.hidden = new Set([...p.layers].filter(([, l]) => l.Visible === '0').map(([k]) => String(k))); const m = mul(move(0, h), scale(this.k, -this.k)); for (const s of p.shapes) this.draw(s, m, undefined); return [0, 0, w, h] as [number, number, number, number];
  }
  draw(raw: Shape, up: M, mine: Shape[] | undefined, depth = 0) {
    if (raw.del || depth > 40) return; let ms = mine, m: Shape | undefined; if (raw.master !== undefined) { const q = this.d.masters.get(raw.master)?.shapes; ms = q; m = raw.inner !== undefined && q ? this.find(q, raw.inner) : q?.[0]; } else if (raw.inner !== undefined && mine) m = this.find(mine, raw.inner);
    const s = this.full(raw, m), c = s.c; if (s.type === 'Guide') return; const on = c.LayerMember?.split(';').filter(Boolean); if (on?.length && on.every(l => this.hidden.has(l))) return;
    const W = num(c, 'Width'), H = num(c, 'Height'); let M = mul(up, move(num(c, 'PinX'), num(c, 'PinY'))); const a = num(c, 'Angle'), fx = num(c, 'FlipX'), fy = num(c, 'FlipY'); if (a) M = mul(M, turn(a)); if (fx || fy) M = mul(M, scale(fx ? -1 : 1, fy ? -1 : 1)); M = mul(M, move(-num(c, 'LocPinX', W / 2), -num(c, 'LocPinY', H / 2)));
    const mode = s.kids.length ? num(c, 'DisplayMode', 1) : 1, part = (f: () => void) => { try { f(); } catch (e) { if (/too large/.test(String(e))) throw e; } };
    if (mode !== 2 && mode !== 0) part(() => this.body(s, M, W, H)); for (const k of s.kids) this.draw(k, M, ms, depth + 1); if (mode === 2) part(() => this.body(s, M, W, H)); if (c.HideText !== '1') part(() => this.words(s, M, W, H, fx !== 0, fy !== 0));
  }
  private quick(s: Shape, k: string) { const t = this.d.theme!, p = this.page.c, pick = (n: string) => { const v = num(s.c, n, 65534); return v === 65534 ? num(p, n, 0) : v; }; return { t, ph: t.pick(num(s.c, `QuickStyle${k}Color`, 100), pick('VariationColorIndex') % 65534), m: num(s.c, `QuickStyle${k}Matrix`, 100), v: pick('VariationStyleIndex') % 65534 }; }

  private body(s: Shape, M: M, W: number, H: number) {
    const c = s.c, th = this.d.theme, k = this.k; let cover: Seg[] = [], edge: Seg[] = []; const loose: Seg[] = [];
    for (const [, g] of [...s.geos].sort((a, b) => a[0] - b[0])) { if (g.del || g.c.NoShow === '1') continue; const [q, inf] = this.geo(g, W, H); if (g.c.NoFill !== '1' && !inf) cover = cover.concat(q); if (g.c.NoLine !== '1') if (inf) loose.push(...q); else edge = edge.concat(q); }
    if (s.pic) this.pic(s, M, W, H); if (!cover.length && !edge.length && !loose.length) return;
    let w = num(c, 'LineWeight', .01), stroke: string | null = null, so = 1 - num(c, 'LineColorTrans'); const lp = c.LinePattern === 'Themed' ? 1 : num(c, 'LinePattern', 1), dim = c.LinePattern === '254' ? 1 : lp;
    if (dim > 0) { if (c.LineColor === 'Themed' && th) { const q = this.quick(s, 'Line'), l = q.t.line(q.m, q.ph, q.v); stroke = l.color; if (c.LineWeight === 'Themed') w = l.w; } else stroke = this.color(c.LineColor, '#000000'); }
    // Line weights are paper sizes, whatever the scale of the drawing.
    const lw = Math.max(w * 72, .35), rnd = num(c, 'Rounding') , path = (l: Seg[], m = M) => { const p = this.pen.path(m); for (const g of rnd > 0 ? round(l, rnd) : l) g.o === 'M' ? p.to(g.p[0], g.p[1]) : g.o === 'L' ? p.line(g.p[0], g.p[1]) : p.curve(g.p[0], g.p[1], g.p[2], g.p[3], g.p[4], g.p[5]); return p; };
    if (cover.length) {
      const p = path(shut(cover)), f = this.fill(s, p, M); const sp = num(c, 'ShdwPattern'), show = c.ShdwPattern === 'Themed' ? 0 : sp;
      if (show && f) { const ox = num(c, 'ShapeShdwOffsetX') || num(this.page.c, 'ShdwOffsetX', .125), oy = num(c, 'ShapeShdwOffsetY') || num(this.page.c, 'ShdwOffsetY', -.125); this.pen.draw(path(shut(cover), mul(move(ox * k, -oy * k), M)), { fill: this.color(c.ShdwForegnd, '#808080'), fo: 1 - num(c, 'ShdwForegndTrans'), rule: 'evenodd' }); }
      if (f) this.pen.draw(p, { ...f, rule: 'evenodd' });
    }
    if (!stroke || so <= 0) return; const st: Style = { fill: null, stroke, so, w: lw, dash: DASH[dim]?.map(v => v * Math.max(lw, .7)), cap: num(c, 'LineCap') === 0 && !DASH[dim] ? 'round' : num(c, 'LineCap') === 1 ? 'butt' : 'butt', join: 'round' };
    if (edge.length) { const b = num(c, 'BeginArrow'), e = num(c, 'EndArrow'); const cut = b || e ? this.heads(edge, M, b, e, num(c, 'BeginArrowSize', 2), num(c, 'EndArrowSize', 2), lw, stroke, so) : edge; this.pen.draw(path(cut), st); } if (loose.length) this.pen.draw(path(loose), st, false);
  }
  private fill(s: Shape, p: Path, M: M): Style | null {
    const c = s.c, th = this.d.theme, fo = 1 - num(c, 'FillForegndTrans'), themed = c.FillForegnd === 'Themed' && th; let fg = this.color(c.FillForegnd, '#ffffff'); const bg = this.color(c.FillBkgnd, '#000000'), n = c.FillPattern === 'Themed' ? 1 : num(c, 'FillPattern', 1), x0 = p.x0, y0 = p.y0, x1 = p.x1, y1 = p.y1, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = x1 - x0 || 1, h = y1 - y0 || 1;
    if (c.FillGradientEnabled === '1' && s.stops.size > 1) { const st = [...s.stops.entries()].sort((a, b) => a[0] - b[0]).map(([, v]): Stop => [num(v, 'GradientStopPosition'), this.color(v.GradientStopColor === 'Themed' && th ? this.quick(s, 'Fill').ph : v.GradientStopColor, fg), 1 - num(v, 'GradientStopColorTrans')]).sort((a, b) => a[0] - b[0]); const dir = num(c, 'FillGradientDir'); return { fill: dir > 0 && dir < 13 ? this.pen.radial([1, 5, 9].includes(dir) ? x1 : [2, 6, 10].includes(dir) ? x0 : dir === 3 || dir === 7 ? cx : dir % 2 ? x0 : x1, cy, Math.hypot(w, h) * .6, st) : this.slope(x0, y0, x1, y1, -num(c, 'FillGradientAngle'), st) }; }
    if (themed) { const q = this.quick(s, 'Fill'), f = q.t.fill(q.m, q.ph, q.v); if (f === null || n === 0) return null; if (typeof f !== 'string') return { fill: this.slope(x0, y0, x1, y1, f.angle * Math.PI / 180, f.stops), fo }; fg = f; }
    if (n <= 0) return null; if (n === 1 || n > 40) return { fill: fg, fo }; const bo = 1 - num(c, 'FillBkgndTrans'), back = bo > .02 ? bg : null;
    if (n < 25) { const a: Record<number, number[]> = { 2: [45], 3: [0, 90], 4: [45, 135], 5: [135], 6: [0], 7: [90], 13: [90], 14: [0], 15: [135], 16: [45], 17: [0, 90], 18: [45, 135], 19: [90], 20: [0], 21: [135], 22: [45], 23: [0, 90], 24: [45, 135] }; if (a[n]) return { fill: this.pen.hatch(fg, a[n], n < 13 ? 6 : 3.6, n < 19 ? .6 : 1.2, back) }; return { fill: mix(bg, fg, [.75, .5, .25, .125, .0625][(n - 8) % 5]), fo }; }
    const S = (a: string, ao: number, b: string, bo: number, two = false): Stop[] => two ? [[0, a, ao], [.5, b, bo], [1, a, ao]] : [[0, a, ao], [1, b, bo]], lin = (deg: number, r = false, two = false) => this.slope(x0, y0, x1, y1, deg * Math.PI / 180, r ? S(bg, bo, fg, fo, two) : S(fg, fo, bg, bo, two)), rad = (x: number, y: number) => this.pen.radial(x, y, Math.max(Math.hypot(x - x0, y - y0), Math.hypot(x1 - x, y1 - y)) * (x === cx ? 1 : .8), S(fg, fo, bg, bo));
    const g: Record<number, () => string> = { 25: () => lin(0), 26: () => lin(0, true, true), 27: () => lin(0, true), 28: () => lin(90), 29: () => lin(90, true, true), 30: () => lin(90, true), 31: () => rad(x0, y0), 32: () => rad(x1, y0), 33: () => rad(x1, y1), 34: () => rad(x0, y1), 35: () => rad(cx, cy), 36: () => rad(x0, y0), 37: () => rad(x1, y0), 38: () => rad(x1, y1), 39: () => rad(x0, y1), 40: () => rad(cx, cy) }; return { fill: g[n]() };
  }
  /** A gradient that reaches the corners, at an angle clockwise from the right. */
  private slope(x0: number, y0: number, x1: number, y1: number, a: number, s: Stop[]) { const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, C = Math.cos(a), S = Math.sin(a), r = (Math.abs((x1 - x0) * C) + Math.abs((y1 - y0) * S)) / 2 || 1; return this.pen.linear(cx - r * C, cy - r * S, cx + r * C, cy + r * S, s); }

  private geo(g: Geo, W: number, H: number): [Seg[], boolean] {
    const out: Seg[] = []; let x = 0, y = 0, inf = false, sp: { p: number[]; k: number[]; last: number; d: number } | null = null; const lines = (f: (p: Path) => void) => { const t = new Path(undefined, 6); f(t); for (const m of t.d.matchAll(/([MLC])([^MLCZ]*)/g)) { const p = m[2].trim().split(' ').map(Number); if (m[1] !== 'M' || !out.length) out.push({ o: m[1] as 'M', p }); } };
    const endSpline = () => { if (!sp) return; const { p, k, last, d } = sp, n = p.length / 2; while (k.length < n + d + 1) k.push(last); lines(f => { spline(f, p, k, p.filter((_, i) => !(i & 1)).map(() => 1), d, k[0], last); }); sp = null; };
    for (const [, r] of [...g.rows].sort((a, b) => a[0] - b[0])) {
      if (r.del) continue; const c = r.c, t = r.t ?? 'LineTo', rel = t.startsWith('Rel'), u = rel ? W : 1, v = rel ? H : 1, X = num(c, 'X') * u, Y = num(c, 'Y') * v, A = num(c, 'A'), B = num(c, 'B'), C = num(c, 'C'), D = num(c, 'D', 1); if (sp && t !== 'SplineKnot') endSpline();
      if (t === 'MoveTo' || t === 'RelMoveTo') out.push({ o: 'M', p: [X, Y] }); else if (t === 'LineTo' || t === 'RelLineTo') out.push({ o: 'L', p: [X, Y] });
      else if (t === 'ArcTo') { const dx = X - x, dy = Y - y, l = Math.hypot(dx, dy); if (l < 1e-9 || Math.abs(A) < 1e-6) out.push({ o: 'L', p: [X, Y] }); else through(out, x, y, (x + X) / 2 + dy / l * A, (y + Y) / 2 - dx / l * A, X, Y, 0, 1); }
      else if (t === 'EllipticalArcTo' || t === 'RelEllipticalArcTo') through(out, x, y, A * u, B * v, X, Y, C, D || 1);
      else if (t === 'Ellipse') { const e = [A - X, B - Y, C - X, D - Y], q = .5522847498, P = (a: number, b: number) => [X + a * e[0] + b * e[2], Y + a * e[1] + b * e[3]]; out.push({ o: 'M', p: P(1, 0) }, { o: 'C', p: [...P(1, q), ...P(q, 1), ...P(0, 1)] }, { o: 'C', p: [...P(-q, 1), ...P(-1, q), ...P(-1, 0)] }, { o: 'C', p: [...P(-1, -q), ...P(-q, -1), ...P(0, -1)] }, { o: 'C', p: [...P(q, -1), ...P(1, -q), ...P(1, 0)] }); }
      else if (t === 'InfiniteLine') { const l = Math.hypot(A - X, B - Y) || 1, e = 200 / l; out.push({ o: 'M', p: [X - (A - X) * e, Y - (B - Y) * e] }, { o: 'L', p: [X + (A - X) * e, Y + (B - Y) * e] }); inf = true; }
      else if (t === 'RelCubBezTo') out.push({ o: 'C', p: [A * u, B * v, C * u, num(c, 'D') * v, X, Y] }); else if (t === 'RelQuadBezTo') out.push({ o: 'C', p: [x + (A * u - x) * 2 / 3, y + (B * v - y) * 2 / 3, X + (A * u - X) * 2 / 3, Y + (B * v - Y) * 2 / 3, X, Y] });
      else if (t === 'SplineStart') sp = { p: [x, y, X, Y], k: [B, A], last: C, d: Math.max(1, Math.min(9, Math.round(D))) }; else if (t === 'SplineKnot' && sp) { sp.p.push(X, Y); sp.k.push(A); }
      else if (t === 'PolylineTo') { const n = args(c.A); for (let i = 2; i + 1 < n.length; i += 2) out.push({ o: 'L', p: [n[i] * (n[0] ? 1 : W), n[i + 1] * (n[1] ? 1 : H)] }); out.push({ o: 'L', p: [X, Y] }); }
      else if (t === 'NURBSTo') { const n = args(c.E), p = [x, y], kn = [C], we = [D]; for (let i = 4; i + 3 < n.length; i += 4) { p.push(n[i] * (n[2] ? 1 : W), n[i + 1] * (n[3] ? 1 : H)); kn.push(n[i + 2]); we.push(n[i + 3]); } p.push(X, Y); kn.push(A, n[0]); we.push(B || 1); const d = Math.max(1, Math.min(9, n[1] || 3)), z = p.length / 2; while (kn.length < z + d + 1) kn.push(n[0]); if (z > d && n.length > 3) lines(f => { spline(f, p, kn, we, d, kn[0], n[0]); }); out.push({ o: 'L', p: [X, Y] }); }
      if (t !== 'Ellipse' && t !== 'InfiniteLine') { x = X; y = Y; }
    }
    endSpline(); if (out.length && out[0].o !== 'M') out.unshift({ o: 'M', p: [0, 0] }); return [out, inf];
  }

  /** Arrow heads are drawn here, and the line is cut back to where they begin. */
  private heads(l: Seg[], M: M, b: number, e: number, bs: number, es: number, lw: number, color: string, so: number): Seg[] {
    const first = l[0], last = l[l.length - 1]; if (l.length < 2 || l.slice(1).some(s => s.o === 'M')) return l; const E = last.p.slice(-2), S = first.p; if (Math.hypot(E[0] - S[0], E[1] - S[1]) < 1e-6) return l; const out = l.map(s => ({ o: s.o, p: [...s.p] })), back = inv(M), K = [.6, .8, 1, 1.35, 1.8, 2.6, 3.6];
    const one = (n: number, z: number, tip: number[], from: number[]) => {
      const T = at(M, tip[0], tip[1]), F = at(M, from[0], from[1]), len = Math.hypot(T[0] - F[0], T[1] - F[1]) || 1, s = (6.2 + lw * 2.2) * (K[z] ?? 1), L = Math.min(s, len), m: M = [(T[0] - F[0]) / len, (T[1] - F[1]) / len, -(T[1] - F[1]) / len, (T[0] - F[0]) / len, T[0], T[1]], p = this.pen.path(m), h = s * .36, open = { fill: null, stroke: color, so, w: lw, join: 'miter' as const }, solid = { fill: color, fo: so, stroke: color, so, w: Math.min(lw, .5), join: 'miter' as const }, hollow = { fill: '#ffffff', stroke: color, so, w: lw, join: 'miter' as const }; let cut = 0;
      if ([1, 3, 12, 45].includes(n)) this.pen.draw(p.to(-s * .85, -h * 1.1).line(0, 0).line(-s * .85, h * 1.1), open);
      else if ([14, 15, 16, 17, 18, 19].includes(n)) { this.pen.draw(p.to(0, 0).line(-s, -h).line(-s, h).close(), hollow); cut = L; }
      else if (n === 10 || n === 20 || n === 42) { this.pen.draw(p.ellipse(-(n === 10 ? 0 : s * .35), 0, s * .35), n === 10 ? solid : hollow); cut = n === 10 ? 0 : s * .7; } else if (n === 11 || n === 21) { this.pen.draw(p.rect(-s * .35, -s * .35, s * .7, s * .7), n === 11 ? solid : hollow); cut = s * .35; } else if (n === 22) { this.pen.draw(p.to(0, 0).line(-s * .6, -h).line(-s * 1.2, 0).line(-s * .6, h).close(), hollow); cut = s * 1.2; }
      else if (n === 9 || n === 23) this.pen.draw(p.to(-s * .4, h * 1.2).line(s * .4, -h * 1.2), open); else if (n >= 24 && n <= 31) { const foot = n === 27 || n === 28 || n === 29, r = s * .3; if (foot) p.to(0, -h * 1.2).line(-s, 0).line(0, h * 1.2); if (n === 24 || n === 25 || n === 28 || n === 26) p.to(-s * (foot ? 1.15 : .5), -h * 1.2).line(-s * (foot ? 1.15 : .5), h * 1.2); if (n === 25) p.to(-s * .85, -h * 1.2).line(-s * .85, h * 1.2); this.pen.draw(p, open); if (n === 29 || n === 30 || n === 31) this.pen.draw(this.pen.path(m).ellipse(-s - r, 0, r), hollow); }
      else if (n === 5 || n === 6 || n === 8) { this.pen.draw(p.to(0, 0).line(-s, -h).line(-s * .72, 0).line(-s, h).close(), solid); cut = L * .72; } else { this.pen.draw(p.to(0, 0).line(-s, -h).line(-s, h).close(), solid); cut = L * .9; }
      if (!cut) return tip; return at(back, T[0] - m[0] * Math.min(cut, len * .98), T[1] - m[1] * Math.min(cut, len * .98));
    };
    const far = (list: Seg[], tip: number[], z: number) => { const T = at(M, tip[0], tip[1]), r = (6.2 + lw * 2.2) * (K[z] ?? 1) * .8; let last = tip; for (const g of list) for (let i = g.p.length - 2; i >= 0; i -= 2) { const q = at(M, g.p[i], g.p[i + 1]), d = Math.hypot(q[0] - T[0], q[1] - T[1]); if (d > 1e-3) last = g.p.slice(i, i + 2); if (d > r) return last; } return last; };
    const near = (g: Seg, tip: number[], r: number[]) => { const a = at(M, tip[0], tip[1]), b = at(M, r[0], r[1]), c = at(M, ...(g.p.slice(-2) as [number, number])); return Math.hypot(c[0] - a[0], c[1] - a[1]) <= Math.hypot(b[0] - a[0], b[1] - a[1]) + 1e-6; };
    if (e > 0) { const r = one(e, es, E, far([...l].reverse(), E, es)); while (out.length > 2 && out[out.length - 1].o === 'L' && near(out[out.length - 2], E, r)) out.pop(); out[out.length - 1].p.splice(-2, 2, ...r); }
    if (b > 0) { const r = one(b, bs, S, far(l.slice(1).map(g => ({ o: g.o, p: g.p.length > 2 ? [g.p[4], g.p[5], g.p[2], g.p[3], g.p[0], g.p[1]] : g.p })), S, bs)); while (out.length > 2 && out[1].o === 'L' && near(out[1], S, r)) out.splice(1, 1); out[0].p = [...r]; } return out;
  }

  private pic(s: Shape, M: M, W: number, H: number) {
    const c = s.c, { kind, data } = s.pic!; let p = this.pics.get(data); if (p === undefined) { try { p = picture(data); } catch { p = null; } this.pics.set(data, p); } if (!p) return; const w = num(c, 'ImgWidth', W) || W, h = num(c, 'ImgHeight', H) || H, x = num(c, 'ImgOffsetX'), y = num(c, 'ImgOffsetY'), crop = x < -1e-3 || y < -1e-3 || w > W + 1e-3 || h > H + 1e-3; if (crop) { this.pen.push(); this.pen.cut(this.pen.path(M).rect(0, 0, W, H)); } this.pen.image(p, mul(M, [w, 0, 0, -h, x, y + h]), 1 - num(c, 'Transparency')); if (crop) this.pen.pop();
  }

  private words(s: Shape, M: M, W: number, H: number, fx: boolean, fy: boolean) {
    if (!s.text?.some(t => typeof t === 'string' && t.trim())) return; const c = s.c, k = this.k, th = this.d.theme; let cp = s.chars.keys().next().value ?? 0, pp = s.paras.keys().next().value ?? 0; const paras: Para[] = []; let runs: Run[] = [], bg: string | null = null;
    const tw = num(c, 'TxtWidth', W), hh = num(c, 'TxtHeight', H);
    const end = (nl = false) => { if (!runs.length && !nl) return; const q = s.paras.get(pp) ?? s.paras.values().next().value ?? {}, sl = num(q, 'SpLine', -1.2), al = num(q, 'HorzAlign', 1), size = runs[0]?.size ?? num(s.chars.get(cp) ?? {}, 'Size', 1 / 9) * 72; if (!runs.length) runs.push({ ...style(''), t: '' }); paras.push({ runs, align: al === 1 ? 'middle' : al === 2 ? 'end' : al === 3 ? 'justify' : 'start', left: num(q, 'IndLeft') * k, right: num(q, 'IndRight') * k, first: num(q, 'IndFirst') * k, before: num(q, 'SpBefore') * 72, after: num(q, 'SpAfter') * 72, lead: z => sl > 0 ? sl * 72 : -sl * z || z * 1.2, bullet: num(q, 'Bullet') > 0 ? ['', '•', '○', '▪', '□', '❖', '➢', '✓'][num(q, 'Bullet')] ?? '•' : undefined, tab: size * 4 }); runs = []; };
    const style = (t: string): Run => {
      const q = s.chars.get(cp) ?? s.chars.values().next().value ?? {}, st = num(q, 'Style'), pos = num(q, 'Pos'), raw = (q.Font === 'Themed' || q.Font === undefined ? th?.font : /^\d+$/.test(q.Font) ? this.d.fonts.get(q.Font) : q.Font) ?? 'Arial'; let size = num(q, 'Size', 1 / 9) * 72, fill = this.color(q.Color, '#000000'); if (q.Color === 'Themed' && th) { const z = this.quick(s, 'Font'); fill = th.words(z.m, z.ph, z.v); }
      const cs = num(q, 'Case'); if (cs === 1) t = t.toUpperCase(); const up = pos === 1 ? size * .33 : pos === 2 ? -size * .15 : 0; if (pos === 1 || pos === 2) size *= .65; return { t: letters(t, raw), size, font: raw, bold: !!(st & 1), italic: !!(st & 2), under: !!(st & 4), strike: q.Strikethru === '1', fill, fo: 1 - num(q, 'ColorTrans'), up: up || undefined };
    };
    for (const b of s.text) { if (typeof b !== 'string') { if (b.cp !== undefined) cp = b.cp; if (b.pp !== undefined) { if (runs.some(r => r.t)) end(); pp = b.pp; } continue; } const p = b.replace(/\r\n?/g, '\n').replace(/[\u2028\v]/g, '\u0001').split('\n'); p.forEach((t, i) => { if (t) runs.push(style(t.replace(/\u0001/g, '\n'))); if (i < p.length - 1) end(true); }); } end();
    while (paras.length && !paras[paras.length - 1].runs.some(r => r.t.trim())) paras.pop(); if (!paras.length) return; const T = num(c, 'TextBkgnd'); if (/^#/.test(c.TextBkgnd ?? '')) bg = this.color(c.TextBkgnd, '#ffffff'); else if (T > 0 && T < 255) bg = this.color(String(T - 1), '#ffffff');
    // Text never reads backwards, however its shape was flipped.
    let m = mul(M, move(num(c, 'TxtPinX', W / 2), num(c, 'TxtPinY', H / 2))); const ta = num(c, 'TxtAngle'); if (ta) m = mul(m, turn(ta)); if (fx) m = mul(m, scale(-1, 1)); if (fy) m = mul(m, scale(1, -1)); if (m[0] * m[3] - m[1] * m[2] > 0) m = mul(m, scale(-1, 1)); m = mul(m, move(-num(c, 'TxtLocPinX', tw / 2), -num(c, 'TxtLocPinY', hh / 2))); m = mul(m, move(0, hh)); m = mul(m, scale(1 / k, -1 / k)); let w = tw * k, h = hh * k;
    if (num(c, 'TextDirection') === 1) { m = mul(m, [0, 1, -1, 0, w, 0]); [w, h] = [h, w]; } const l = num(c, 'LeftMargin') * 72, r = num(c, 'RightMargin') * 72, t = num(c, 'TopMargin') * 72, b = num(c, 'BottomMargin') * 72, room = Math.max(w - l - r, 1), f = flow(paras, room), va = num(c, 'VerticalAlign', 1), y = va === 0 ? t : va === 2 ? h - b - f.h : t + (h - t - b - f.h) / 2;
    if (bg && f.lines.length) { const x0 = Math.min(...f.lines.map(q => q.align === 'middle' ? q.x - q.w / 2 : q.align === 'end' ? q.x - q.w : q.x)); this.pen.draw(this.pen.path(m).rect(l + x0 - 1, y, f.w + 2, f.h), { fill: bg, fo: 1 - num(c, 'TextBkgndTrans') }); } write(this.pen, mul(m, move(l, y)), f.lines);
  }
}
const args = (s = '') => (/\(([^)]*)\)/.exec(s)?.[1] ?? '').split(/[,;]\s*/).map(Number).map(v => Number.isFinite(v) ? v : 0);
const shut = (l: Seg[]) => l;
/** The arc from one point to another that passes a third, on an ellipse turned by a and r times as long as it is high. */
function through(out: Seg[], x0: number, y0: number, xm: number, ym: number, x1: number, y1: number, a: number, r: number) {
  const C = Math.cos(a), S = Math.sin(a), u = (x: number, y: number) => [(x * C + y * S) / r, -x * S + y * C], [ax, ay] = u(x0, y0), [bx, by] = u(xm, ym), [cx, cy] = u(x1, y1), d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by)); if (Math.abs(d) < 1e-9) { out.push({ o: 'L', p: [x1, y1] }); return; }
  const A = ax * ax + ay * ay, B = bx * bx + by * by, D = cx * cx + cy * cy, X = (A * (by - cy) + B * (cy - ay) + D * (ay - by)) / d, Y = (A * (cx - bx) + B * (ax - cx) + D * (bx - ax)) / d, R = Math.hypot(ax - X, ay - Y), s = Math.atan2(ay - Y, ax - X), n = (v: number) => (v % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI), mid = n(Math.atan2(by - Y, bx - X) - s), end = n(Math.atan2(cy - Y, cx - X) - s) || 2 * Math.PI, sw = mid <= end ? end : end - 2 * Math.PI;
  const k = Math.ceil(Math.abs(sw) / (Math.PI / 2) - 1e-6) || 1, st = sw / k, h = 4 / 3 * Math.tan(st / 4), P = (p: number, q: number) => { const e = (X + p * R) * r, f = Y + q * R; return [e * C - f * S, e * S + f * C]; };
  for (let i = 0; i < k; i++) { const p = s + i * st, q = p + st, c0 = Math.cos(p), s0 = Math.sin(p), c1 = Math.cos(q), s1 = Math.sin(q); out.push({ o: 'C', p: [...P(c0 - h * s0, s0 + h * c0), ...P(c1 + h * s1, s1 - h * c1), ...(i === k - 1 ? [x1, y1] : P(c1, s1))] }); }
}
/** Cuts the corners between straight lines. */
function round(l: Seg[], r: number): Seg[] {
  const out: Seg[] = []; let i = 0; while (i < l.length) {
    let j = i + 1; while (j < l.length && l[j].o !== 'M') j++; const s = l.slice(i, j), e = (n: number) => s[n].p.slice(-2), n = s.length - 1, closed = n > 2 && Math.hypot(e(0)[0] - e(n)[0], e(0)[1] - e(n)[1]) < 1e-6; i = j;
    const cut = (p: number[], c: number[], q: number[]) => { const a = Math.hypot(p[0] - c[0], p[1] - c[1]), b = Math.hypot(q[0] - c[0], q[1] - c[1]); if (a < 1e-9 || b < 1e-9) return null; const cos = ((p[0] - c[0]) * (q[0] - c[0]) + (p[1] - c[1]) * (q[1] - c[1])) / a / b, th = Math.acos(Math.max(-1, Math.min(1, cos))); if (th > 3.1 || th < .02) return null; const t = Math.min(r / Math.tan(th / 2), a / 2, b / 2), A = [c[0] + (p[0] - c[0]) / a * t, c[1] + (p[1] - c[1]) / a * t], B = [c[0] + (q[0] - c[0]) / b * t, c[1] + (q[1] - c[1]) / b * t], k = .55; return { A, B, s: { o: 'C' as const, p: [A[0] + (c[0] - A[0]) * k, A[1] + (c[1] - A[1]) * k, B[0] + (c[0] - B[0]) * k, B[1] + (c[1] - B[1]) * k, B[0], B[1]] } }; };
    const wrap = closed && s[1].o === 'L' && s[n].o === 'L' ? cut(e(n - 1), e(0), e(1)) : null; out.push(wrap ? { o: 'M', p: wrap.B } : s[0]);
    for (let q = 1; q <= n; q++) { if (s[q].o !== 'L') { out.push(s[q]); continue; } const z = q < n && s[q + 1].o === 'L' ? cut(e(q - 1), e(q), e(q + 1)) : null; if (z) out.push({ o: 'L', p: z.A }, z.s); else if (q === n && wrap) out.push({ o: 'L', p: wrap.A }, wrap.s); else out.push(s[q]); }
  } return out;
}
const nested = new Map<Bytes, Page>();
function picture(d: Bytes): Pix | null {
  const p = nested.get(d); if (p?.svg) return { w: p.w, h: p.h, blob: { type: 'image/svg+xml', data: new TextEncoder().encode(p.svg) } }; const t = d[0] === 0x89 ? 'png' : d[0] === 0xff && d[1] === 0xd8 ? 'jpeg' : ascii(d, 0, 3) === 'GIF' ? 'gif' : ''; if (t) return { w: 100, h: 100, blob: { type: `image/${t}`, data: d } }; if (d[0] === 0x42 && d[1] === 0x4d) return dib(d.subarray(14)); return d[0] === 40 ? dib(d) : null;
}
/** Metafiles inside have readers of their own, which take their time. */
async function ready(d: Doc) {
  const go = async (l: Shape[]) => { for (const s of l) { const b = s.pic?.data; if (b && b.length > 44 && !nested.has(b)) { try { if (ascii(b, 40, 4) === ' EMF') nested.set(b, await (await import('./emf.ts')).emf(b)); else if ((b[0] === 0xd7 && b[1] === 0xcd) || (b[0] === 1 && b[2] === 9)) nested.set(b, await (await import('./wmf.ts')).wmf(b, { w: num(s.c, 'Width', 1), h: num(s.c, 'Height', 1) })); } catch { /* left out */ } } await go(s.kids); } }; for (const p of [...d.pages, ...d.masters.values()]) await go(p.shapes);
}
export async function paint(d: Doc, stencil = false): Promise<Page[]> {
  await ready(d); const out: Page[] = []; let list = d.pages.filter(p => !p.isBack); if (!list.length) list = d.pages; const bare = !stencil && !list.some(p => p.shapes.length); if (stencil || bare) list = d.masters.size ? [...d.masters.values()] : list; const own = new Set(d.masters.values());
  for (const p of list.slice(0, 500)) { const w = new Drawer(d); try { const box = w.sheet(p); out.push(own.has(p) ? await w.pen.page(null, p.name) : await w.pen.page(box, p.name, 1, '#ffffff')); } catch (e) { if (list.length === 1) throw e; } } nested.clear(); if (bare) out.sort((a, b) => b.svg!.length - a.svg!.length); return out;
}

const DIRECT = /^(XForm|XForm1D|TextXForm|Line|Fill|TextBlock|Misc|Foreign|PageProps|Group|LayerMem|Image|StyleProp|Protection|Help|PageLayout|PrintProps)$/;
const int = (s: string | undefined) => { const n = parseInt(s ?? ''); return Number.isFinite(n) ? n : undefined; };
/** Shapes of both XML spellings. */
function shapes(x: Xml | undefined, rel: (id: string) => Bytes | undefined): Shape[] {
  return (x?.of('Shape') ?? []).map(e => {
    const a = e.attr, s: Shape = { ...sheet(e), id: +a.ID, type: a.Type, master: int(a.Master), inner: int(a.MasterShape), del: a.Del === '1' }; const t = e.one('Text'); if (t) s.text = bits(t); s.kids = shapes(e.one('Shapes'), rel);
    const f = e.one('ForeignData'); if (f) { const r = f.find('Rel'), id = r && Object.entries(r.attr).find(([k]) => /(^|:)id$/.test(k))?.[1], data = id ? rel(id) : raw64(f.text); if (data?.length) s.pic = { kind: a.ForeignType ?? f.attr.ForeignType ?? '', data }; } return s;
  });
}
const raw64 = (s: string) => { try { const b = atob(s.replace(/[^A-Za-z\d+/=]/g, '')); return Uint8Array.from(b, c => c.charCodeAt(0)); } catch { return undefined; } };
const bits = (t: Xml): Bit[] => t.kids.map(k => typeof k === 'string' ? k : k.is('cp') ? { cp: +(k.attr.IX ?? 0) } : k.is('pp') ? { pp: +(k.attr.IX ?? 0) } : k.is('fld') ? k.text : '');
function sheet(e: Xml): Shape {
  const s = shape(+(e.attr.ID ?? 0)); s.ls = int(e.attr.LineStyle); s.fs = int(e.attr.FillStyle); s.ts = int(e.attr.TextStyle); const cell = (x: Xml, c: Cells) => { const n = x.attr.N, v = x.attr.V; if (n && v !== undefined) c[n] = /^(NURBS|POLYLINE)/.test(x.attr.F ?? '') ? x.attr.F : v; }, old = (x: Xml) => { const c: Cells = {}; for (const k of x.nodes) c[k.tag] = /^(NURBS|POLYLINE)/.test(k.attr.F ?? '') ? k.attr.F : k.text.trim(); return c; };
  for (const x of e.nodes) {
    const t = x.tag; if (t === 'Cell') cell(x, s.c);
    else if (t === 'Section') { const n = x.attr.N; if (n === 'Geometry') { const g: Geo = { del: x.attr.Del === '1', c: {}, rows: new Map() }; for (const k of x.nodes) if (k.tag === 'Cell') cell(k, g.c); else if (k.tag === 'Row') { const c: Cells = {}; for (const q of k.of('Cell')) cell(q, c); g.rows.set(+k.attr.IX, { t: k.attr.T, del: k.attr.Del === '1', c }); } s.geos.set(+(x.attr.IX ?? 0), g); } else { const m = n === 'Character' ? s.chars : n === 'Paragraph' ? s.paras : n === 'FillGradient' ? s.stops : null; if (m) for (const r of x.of('Row')) { const c: Cells = {}; for (const q of r.of('Cell')) cell(q, c); m.set(+(r.attr.IX ?? 0), c); } } }
    else if (t === 'Char') s.chars.set(+(x.attr.IX ?? 0), old(x)); else if (t === 'Para') s.paras.set(+(x.attr.IX ?? 0), old(x)); else if (t === 'Geom') { const g: Geo = { del: x.attr.Del === '1', c: {}, rows: new Map() }; x.nodes.forEach((k, i) => { if (k.attr.IX === undefined) g.c[k.tag] = k.text.trim(); else g.rows.set(+k.attr.IX || i, { t: k.tag, del: k.attr.Del === '1', c: old(k) }); }); s.geos.set(+(x.attr.IX ?? 0), g); }
    else if (DIRECT.test(t)) Object.assign(s.c, old(x));
  } return s;
}
function page(e: Xml, l: Shape[]): Sheet { const q = e.one('PageSheet'), layers = new Map<number, Cells>(); for (const x of q?.nodes ?? []) if (x.tag === 'Layer') layers.set(+(x.attr.IX ?? 0), Object.fromEntries(x.nodes.map(k => [k.tag, k.text]))); else if (x.attr.N === 'Layer') for (const r of x.of('Row')) layers.set(+r.attr.IX, Object.fromEntries(r.nodes.map(k => [k.attr.N, k.attr.V]))); return { id: +(e.attr.ID ?? 0), name: e.attr.Name ?? e.attr.NameU, back: int(e.attr.BackPage), isBack: /^(1|true)$/.test(e.attr.Background ?? ''), c: q ? sheet(q).c : {}, layers, shapes: l }; }
function frame(root: Xml): Doc { const d: Doc = { colors: [], fonts: new Map(), styles: new Map(), masters: new Map(), pages: [] }; for (const c of root.one('Colors')?.nodes ?? []) d.colors[+c.attr.IX] = (c.attr.RGB ?? '').toLowerCase(); for (const f of root.one('FaceNames')?.nodes ?? []) d.fonts.set(f.attr.ID, f.attr.Name ?? f.attr.NameU); for (const s of root.one('StyleSheets')?.nodes ?? []) d.styles.set(+s.attr.ID, sheet(s)); return d; }

export async function vdx(b: Bytes, stencil: boolean): Promise<Page[]> {
  const root = Xml.parse(decodeText(b)).find('VisioDocument'); if (!root) throw new Error('not a Visio document'); const d = frame(root), none = () => undefined;
  for (const m of root.one('Masters')?.of('Master') ?? []) d.masters.set(+m.attr.ID, page(m, shapes(m.one('Shapes'), none))); for (const p of root.one('Pages')?.of('Page') ?? []) d.pages.push(page(p, shapes(p.one('Shapes'), none))); return paint(d, stencil);
}
export async function vsdx(b: Bytes, stencil: boolean): Promise<Page[]> {
  const z = new Zip(b), root = Xml.parse(await z.text('visio/document.xml')).find('VisioDocument'); if (!root) throw new Error('not a Visio document'); const d = frame(root);
  const rels = async (p: string) => { const m = new Map<string, string>(), i = p.lastIndexOf('/'), f = `${p.slice(0, i)}/_rels/${p.slice(i + 1)}.rels`; if (z.has(f)) for (const r of Xml.parse(await z.text(f)).all('Relationship')) { const o = r.attr.Target.startsWith('/') ? [] : p.slice(0, i).split('/'); for (const s of r.attr.Target.split('/')) if (s === '..') o.pop(); else if (s && s !== '.') o.push(s); m.set(r.attr.Id, o.join('/')); } return m; };
  const theme = z.list().find(e => /theme\/theme\d*\.xml$/.test(e.path)); if (theme) try { d.theme = new Theme(Xml.parse(await z.text(theme.path))); } catch { /* plain colours */ }
  const part = async (dir: 'masters' | 'pages', tag: string) => { const f = `visio/${dir}/${dir}.xml`, out: Sheet[] = []; if (!z.has(f)) return out; const r = await rels(f); for (const e of Xml.parse(await z.text(f)).all(tag)) { const id = Object.entries(e.one('Rel')?.attr ?? {}).find(([k]) => /(^|:)id$/.test(k))?.[1], p = id ? r.get(id) : undefined; let l: Shape[] = []; if (p && z.has(p)) { const pr = await rels(p), data = new Map<string, Bytes>(); for (const [k, v] of pr) if (/media\//.test(v) && z.has(v)) try { data.set(k, await z.read(v)); } catch { /* left out */ } l = shapes(Xml.parse(await z.text(p)).nodes.find(n => /Contents$/.test(n.tag))?.one('Shapes'), i => data.get(i)); } out.push(page(e, l)); } return out; };
  for (const m of await part('masters', 'Master')) d.masters.set(m.id, m); d.pages = await part('pages', 'Page'); return paint(d, stencil);
}
