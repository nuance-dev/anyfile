import { esc } from '../../core/bytes.ts';
import type { Colour, P2, P3 } from './bits.ts';
import { clear, ink } from './colour.ts';
import { along, arc, bulged, cross, dashed, fitted, isArc, look, move, mul, on, ONE, plane, shaded, size, spline, spot, straight, swept, through, turn, unit, type M, type Step, type Way } from './curve.ts';
import type { Drawing, Ent, Rec } from './objects.ts';
import { face, known, letters, paragraphs, percent, width, type Face, type Run } from './text.ts';

/** What is handed down into a block: the place, and the looks its parts may take over. */
interface Down { m: M; color: Colour; layer: number; ltype: number; lscale: number; deep: number; attr?: boolean }
interface Op { k: 'line' | 'fill' | 'text' | 'image' | 'ray' | 'dot'; ink: string; band: number; box: Box; ways?: Way[]; width?: number; text?: string; alpha?: number; even?: boolean; paint?: string; href?: string; m?: number[]; both?: boolean; clip?: number }
type Box = [number, number, number, number];
const none = (): Box => [Infinity, Infinity, -Infinity, -Infinity], grow = (b: Box, x: number, y: number) => { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; }, sane = (v: number) => Math.abs(v) < 1e13;
export const DARK = '#212830';
/** Pictures that lie beside the drawing, by lower-case file name, as data links. */
export type Pictures = Map<string, string>;
export interface Solid { ways: number[][][] }

export class Scene {
  ops: Op[] = []; band = 0; steps = 0; full = false; missing = new Map<string, number>(); clips: number[][][] = []; private clip = -1; private paintN = 0; private defs = '';
  readonly d: Drawing; readonly paper: boolean; readonly pics: Pictures; readonly solids: Map<number, Solid>; private hiddenLayers = new Set<number>(); private zero = -1; private lts: number;
  constructor(d: Drawing, paper: boolean, pics: Pictures, solids: Map<number, Solid>, frozen: number[] = []) {
    this.d = d; this.paper = paper; this.pics = pics; this.solids = solids; for (const l of d.all('LAYER')) { if (l.off || l.frozen) this.hiddenLayers.add(l.h); if (l.name === '0') this.zero = l.h; } for (const h of frozen) this.hiddenLayers.add(h); this.lts = d.vars.ltscale || 1;
  }
  private get back() { return this.paper ? '#ffffff' : DARK; }

  /** A whole block: model, sheet or part. */
  block(h: number, down: Down) {
    const d = this.d, b = d.rec(h); if (!b || down.deep > 24) return; let list = d.ordered(h, b.owned, b.first); const sort = this.sorts.get(h); if (sort) list = [...list].sort((p, q) => (sort.get(p) ?? p) - (sort.get(q) ?? q));
    for (const k of list) { if (this.full) return; const e = d.ent(k); if (e) try { this.thing(e, down); } catch { this.miss(e.t); } }
  }
  private sortsOf: Map<number, Map<number, number>> | null = null;
  private get sorts() { if (!this.sortsOf) { this.sortsOf = new Map(); for (const s of this.d.all('SORTENTSTABLE')) if (s.order?.size) this.sortsOf.set(s.block, s.order); } return this.sortsOf; }
  private miss(t: string) { this.missing.set(t, (this.missing.get(t) ?? 0) + 1); }

  private layerOf(e: Ent, w: Down) { return e.layer === this.zero && w.layer ? w.layer : e.layer; }
  private tint(c: Colour, layer: number, w: Down): Colour { if (c.rgb === undefined && c.aci === 256) return this.d.rec(layer)?.color ?? { aci: 7 }; if (c.rgb === undefined && c.aci === 0) return w.color; return c; }
  private colour(e: Ent, layer: number, w: Down) { if (e.book) { const c = this.d.rec(e.book)?.color as Colour | undefined; if (c) return c; } return this.tint(e.color, layer, w); }
  private pattern(e: Ent, layer: number, w: Down): Rec | null { let h = e.lt === 3 ? e.ltype : e.lt === 1 ? w.ltype : e.lt === 2 ? 0 : this.d.rec(layer)?.ltype ?? 0; let r = h ? this.d.rec(h) : null; if (r?.name && /^by(layer|block)$/i.test(r.name)) { h = /layer/i.test(r.name) ? this.d.rec(layer)?.ltype ?? 0 : w.ltype; r = h ? this.d.rec(h) : null; } return r?.dashes?.length ? r : null; }

  thing(e: Ent, w: Down) {
    if (e.hidden) return; const layer = this.layerOf(e, w), insert = e.t === 'INSERT' || e.t === 'MINSERT' || e.t === 'TABLE'; if (this.hiddenLayers.has(layer) && !(insert && !this.d.rec(layer)?.frozen)) return;
    const c = this.colour(e, layer, w), paint = ink(c, this.paper), m = w.m, lt = this.pattern(e, layer, w), pen: Pen = { ink: paint, lt, scale: this.lts * e.lscale * w.lscale, alpha: e.alpha }; const flat = (z = 0) => mul(m, z ? mul(plane(e.n), move(0, 0, z)) : plane(e.n));
    const down = (mm: M): Down => ({ m: mm, color: c, layer, ltype: lt?.h ?? 0, lscale: w.lscale, deep: w.deep + 1 });
    switch (e.t) {
      case 'BLOCK': case 'ENDBLK': case 'SEQEND': case 'VERTEX': case 'VERTEX3': case 'FACE': case 'VIEWPORT': case 'LIGHT': case 'CAMERA': case 'ACDBPOINTCLOUD': return;
      case 'LINE': this.line(pen, [{ at: on(m, e.p), go: [on(m, e.q)] }]); return;
      case 'CIRCLE': this.line(pen, [through(flat(), arc(e.p, e.r, 0, 2 * Math.PI))]); return;
      case 'ARC': { let b = e.a1; while (b <= e.a0) b += 2 * Math.PI; this.line(pen, [through(flat(), arc(e.p, e.r, e.a0, b))]); return; }
      case 'ELLIPSE': { const v = cross(unit(e.n), e.d).map(x => x * e.ratio); let b = swept(e.a0, e.a1); if (b <= e.a0 + 1e-12) b += 2 * Math.PI; const s = { c: e.p, u: e.d, v, a: e.a0, b }; this.line(pen, [through(m, { at: spot(s, e.a0), go: [s] })]); return; }
      case 'POINT': this.point(pen, on(m, e.p)); return;
      case 'RAY': case 'XLINE': { const a = on(m, e.p), v = along(m, e.d); if (Math.hypot(v[0], v[1]) > 1e-12) this.push({ k: 'ray', ink: paint, band: this.band, box: none(), m: [a[0], a[1], v[0], v[1], e.t === 'RAY' ? 0 : 1] }); return; }
      case 'LWPOLYLINE': if (e.pts.length) this.poly(pen, flat(), e.pts, e.bulges, e.z, !!e.closed, e.width, e.widths, e.h); return;
      case 'POLYLINE': { const v = this.points(e).filter(p => !(p.flags & 16)); if (v.length) { const ws = v.map(p => [p.w0, p.w1]), same = ws.every(q => q[0] === ws[0][0] && q[1] === ws[0][0]); this.poly(pen, flat(), v.map(p => [p.p[0], p.p[1]]), v.map(p => p.bulge), e.z, !!(e.flags & 1), same ? ws[0][0] : 0, same ? undefined : ws, e.h); } return; }
      case 'POLYLINE3': { const v = this.points(e).filter(p => !(p.flags & 16)); if (v.length > 1) this.line(pen, [{ at: on(m, v[0].p), go: v.slice(1).map(p => on(m, p.p)), shut: !!(e.flags & 1) }]); return; }
      case 'MESH': { const v = this.points(e), smooth = v.some(p => p.flags & 64), q = smooth ? v.filter(p => !(p.flags & 16)) : v, a = smooth && e.flags & 4 ? e.dm : e.m, b = smooth && e.flags & 4 ? e.dk : e.k; if (a * b > q.length || a < 1 || b < 1) return; const ways: Way[] = [], P = (i: number, j: number) => on(m, q[i * b + j].p); for (let i = 0; i < a; i++) ways.push({ at: P(i, 0), go: Array.from({ length: b - 1 }, (_, j) => P(i, j + 1)), shut: !!(e.flags & 32) }); for (let j = 0; j < b; j++) ways.push({ at: P(0, j), go: Array.from({ length: a - 1 }, (_, i) => P(i + 1, j)), shut: !!(e.flags & 1) }); this.line({ ...pen, lt: null }, ways); return; }
      case 'PFACE': { const all = this.d.ordered(e.h, e.owned, e.first).map(h => this.d.ent(h)).filter((x): x is Ent => !!x), v = all.filter(x => x.t === 'VERTEX3'), ways: Way[] = []; for (const f of all) if (f.t === 'FACE') { const i = (f.v as number[]).filter(x => x); i.forEach((x, k) => { const a = v[Math.abs(x) - 1], b = v[Math.abs(i[(k + 1) % i.length]) - 1]; if (x > 0 && a && b) ways.push({ at: on(m, a.p), go: [on(m, b.p)] }); }); } this.line({ ...pen, lt: null }, ways); return; }
      case '3DFACE': { const p = (e.pts as P3[]).map(q => on(m, q)), ways: Way[] = []; for (let i = 0; i < 4; i++) { const a = p[i], b = p[(i + 1) % 4]; if (!(e.edges >> i & 1) && (a[0] !== b[0] || a[1] !== b[1])) ways.push({ at: a, go: [b] }); } this.line({ ...pen, lt: null }, ways); return; }
      case 'SOLID': { const f = flat(e.z), p = (e.pts as P2[]).map(q => on(f, q)); this.fill(paint, [[p[0], p[1], p[3], p[2]]], pen.alpha); return; }
      case 'SPLINE': { const p = spline(e as never).map(q => on(m, q)); if (p.length > 1) this.line(pen, [{ at: p[0], go: p.slice(1), shut: !!e.closed && !e.ctrl.length }]); return; }
      case 'HATCH': this.hatch(e, flat(e.z), pen, c); return;
      case 'TEXT': this.label(e, flat(e.z), pen); return;
      case 'ATTDEF': if (!w.attr && w.deep === 0) this.label({ ...e, s: e.tag }, flat(e.z), pen); else if (e.flags & 2 && !(e.flags & 1)) this.label(e, flat(e.z), pen); return;
      case 'ATTRIB': if (e.flags & 1 && this.d.vars.attmode !== 2) return; if (e.multi?.s) this.mtext(e.multi, m, pen, w, layer); else this.label(e, flat(e.z), pen); return;
      case 'MTEXT': this.mtext(e, m, pen, w, layer); return;
      case 'INSERT': case 'MINSERT': this.insert(e, flat(), down); return;
      case 'TABLE': if (e.block) this.insert(e, flat(), down); else if (e.graphic) this.proxy(e, m, pen); else this.miss(e.t); return;
      case 'LEADER': { const p = (e.pts as P3[]).map(q => on(m, q)); if (p.length < 2) return; const s = this.d.rec(e.style), k = (s?.arrow ?? 0) * (s?.scale || 1); this.line(pen, [{ at: p[0], go: e.curve ? fitted(p).slice(1) : p.slice(1) }]); if (e.arrow && k) this.arrow(paint, p[0], p[1], k * Math.hypot(m[0], m[1])); return; }
      case 'MLEADER': this.mleader(e, m, pen, w, layer, c); return;
      case 'MLINE': this.mline(e, m, pen, w, layer); return;
      case 'TOLERANCE': this.frame(e, m, pen); return;
      case 'IMAGE': case 'WIPEOUT': this.image(e, m, pen); return;
      case 'REGION': case 'PLANESURFACE': case 'EXTRUDEDSURFACE': case 'LOFTEDSURFACE': case 'REVOLVEDSURFACE': case 'SWEPTSURFACE': case 'NURBSURFACE': case 'SURFACE': { const ws = this.solids.get(e.h)?.ways ?? (e.wires ?? []).map((q: { pts: P3[]; m?: P3[]; scale: number }) => q.m ? q.pts.map(p => on(mul([...q.m![0], ...q.m![1], ...q.m![2], ...q.m![3]], size(q.scale || 1)), p)) : q.pts); if (!ws.length) { this.miss(e.t); return; } this.line({ ...pen, lt: null }, ws.filter((p: P3[]) => p.length > 1).map((p: P3[]) => ({ at: on(m, p[0]), go: p.slice(1).map(q => on(m, q)) }))); return; }
    }
    if (/^DIM\d$/.test(e.t)) { if (e.block && this.d.rec(e.block)) this.block(e.block, down(m)); else if (e.graphic) this.proxy(e, m, pen); else this.miss(e.t); return; }
    if (e.graphic) this.proxy(e, m, pen); else this.miss(e.t);
  }
  private points(e: Ent) { return this.d.ordered(e.h, e.owned, e.first).map(h => this.d.ent(h)).filter((x): x is Ent => !!x && (x.t === 'VERTEX' || x.t === 'VERTEX3')); }

  /* The pen */
  private push(o: Op) { if (!this.paper && (o.k === 'line' || o.k === 'text' || o.k === 'ray' || o.k === 'dot')) o.ink = clear(o.ink); if (this.clip >= 0) o.clip = this.clip; this.steps += (o.ways?.reduce((a, w) => a + w.go.length + 1, 0) ?? 1) + (o.text ? 4 : 0); if (this.steps > 3e6) this.full = true; this.ops.push(o); }
  private line(p: Pen, ways: Way[], width = 0) {
    const box = none(); let list = ways;
    if (p.lt && p.scale > 0) { list = []; const d = (p.lt.dashes as { d: number }[]).map(x => x.d * p.scale), marks = (p.lt.dashes as { text?: string; flag: number; scale: number; x: number; y: number; turn: number; style: number }[]), words = marks.some(q => q.text); for (const w of ways) { const each = p.whole ? [w] : pieces(w); for (const q of each) { const s = dashed(straight(q), d, words ? (i, x, y, a) => { const t = marks[i]; if (!t.text) return; const st = this.d.rec(t.style), g = letters(t.text), h = t.scale * p.scale * (st?.height || 1), A = a + (t.flag & 1 ? -a : 0) + t.turn, c = Math.cos(a), n = Math.sin(a), X = x + (t.x * c - t.y * n) * p.scale, Y = y + (t.x * n + t.y * c) * p.scale, cA = Math.cos(A) * h, sA = Math.sin(A) * h; for (const l of g.d) { const pt: number[][] = []; for (let k = 0; k < l.length; k += 2) pt.push([X + l[k] * cA - l[k + 1] * sA, Y + l[k] * sA + l[k + 1] * cA]); list.push({ at: pt[0], go: pt.slice(1) }); } } : undefined); if (s) for (const v of s) list.push({ at: v[0], go: v.slice(1) }); else list.push(q); } } }
    for (const w of list) measure(w, box); if (!box.every(sane)) return; this.push({ k: 'line', ink: p.ink, band: this.band, box, ways: list, width, alpha: p.alpha });
  }
  private fill(paint: string, loops: number[][][], alpha?: number, even = false, both = true, grad?: string) { const box = none(), ways = loops.filter(l => l.length > 2).map(l => ({ at: l[0], go: l.slice(1), shut: true })); if (!ways.length) return; for (const w of ways) measure(w, box); if (!box.every(sane)) return; this.band++; this.push({ k: 'fill', ink: paint, band: this.band++, box, ways, alpha, even, both, paint: grad }); }
  private arrow(paint: string, tip: number[], to: number[], k: number) { const dx = to[0] - tip[0], dy = to[1] - tip[1], l = Math.hypot(dx, dy); if (!(l > 0) || k > l * 2) return; const x = dx / l * k, y = dy / l * k; this.fill(paint, [[tip, [tip[0] + x - y / 6, tip[1] + y + x / 6], [tip[0] + x + y / 6, tip[1] + y - x / 6]]]); }
  private point(p: Pen, a: P3) { if (a.every(sane)) this.push({ k: 'dot', ink: p.ink, band: this.band, box: [a[0], a[1], a[0], a[1]], m: [a[0], a[1]] }); }
  private poly(pen: Pen, m: M, p: P2[], bulges: number[] | undefined, z: number, shut: boolean, width: number, widths: number[][] | undefined, h: number) {
    if (p.length < 2) { return; } const way = through(m, bulged(p, bulges, z, shut)); if (width > 0) { this.line(pen, [way], width * Math.hypot(m[0], m[1])); return; } if (!widths?.some(w => w[0] || w[1])) { this.line(pen, [way]); return; }
    const local = bulged(p, bulges, z, shut); let from = local.at; local.go.forEach((s, i) => { const w = widths[i] ?? [0, 0], q = straight({ at: from, go: [s] }, 24); from = q[q.length - 1]; if (!w[0] && !w[1]) { this.line(pen, [through(m, { at: q[0], go: q.slice(1) })]); return; } const l: number[][] = [], r: number[][] = []; q.forEach((a, k) => { const b = q[Math.min(k + 1, q.length - 1)], c = q[Math.max(k - 1, 0)], dx = b[0] - c[0], dy = b[1] - c[1], n = Math.hypot(dx, dy) || 1, g = (w[0] + (w[1] - w[0]) * k / (q.length - 1)) / 2; l.push(on(m, [a[0] - dy / n * g, a[1] + dx / n * g, z])); r.push(on(m, [a[0] + dy / n * g, a[1] - dx / n * g, z])); }); this.fill(pen.ink, [[...l, ...r.reverse()]], pen.alpha); });
  }

  private insert(e: Ent, f: M, down: (m: M) => Down) {
    const b = this.d.rec(e.block); if (b) {
      if (b.xref && !this.d.inside(b.h).length) this.miss('XREF'); const s = e.scale as P3, base = b.base ?? [0, 0, 0], nx = Math.max(1, e.cols || 1), ny = Math.max(1, e.rows || 1), clip = this.clipOf(e), was = this.clip;
      if (nx * ny < 1e5) for (let i = 0; i < nx && !this.full; i++) for (let j = 0; j < ny && !this.full; j++) { const m = mul(mul(mul(f, move(e.p[0], e.p[1], e.p[2])), turn(e.turn || 0)), mul(move(i * (e.dx || 0), j * (e.dy || 0)), mul(size(s[0], s[1], s[2]), move(-base[0], -base[1], -base[2])))); if (clip) { this.band++; this.clip = this.clips.push(clip.map(q => on(m, q)).map(q => [q[0], q[1]])) - 1; } this.block(e.block, down(m)); if (clip) { this.clip = was; this.band++; } }
    }
    if (e.attribs) for (const h of this.d.ordered(e.h, e.owned, e.first)) { const a = this.d.ent(h); if (a?.t === 'ATTRIB') this.thing(a, { ...down(f), m: this.world(down(f), f, e) }); }
  }
  /** Attributes stand in the space of the insert's owner, not in the turned plane. */
  private world(_: Down, f: M, e: Ent): M { const p = plane(e.n); if (p === ONE) return f; const inv = [p[0], p[3], p[6], p[1], p[4], p[7], p[2], p[5], p[8], 0, 0, 0]; return mul(f, inv); }
  private clipOf(e: Ent): number[][] | null {
    if (!e.xdic) return null; const f = this.d.rec(e.xdic)?.items?.ACAD_FILTER, s = f && this.d.rec(f)?.items?.SPATIAL, c = s && this.d.rec(s); if (!c?.pts || c.pts.length < 2 || c.inverse?.length !== 12 || c.clip?.length !== 12) return null; let p = c.pts as P2[]; if (p.length === 2) { const [a, b] = p; p = [a, [b[0], a[1]], b, [a[0], b[1]]]; }
    // The boundary was drawn in the world; two stored matrices bring it into the block. They are kept row by row.
    const rows = (q: number[]): M => [q[0], q[4], q[8], q[1], q[5], q[9], q[2], q[6], q[10], q[3], q[7], q[11]], fwd = invert(rows(c.clip)), inv = rows(c.inverse); if (!fwd) return null; return p.map(q => on(mul(inv, fwd), q));
  }

  /* Words */
  private style(h: number): Rec | null { return h ? this.d.rec(h) : null; }
  private faceOf(s: Rec | null): Face { const k = s?.eed?.find((x: string) => x && !/^Annotative/i.test(x)); return s ? face(s.font || '', k) : { stroke: true, family: 'Arial, Helvetica, sans-serif' }; }
  private label(e: Ent, m: M, p: Pen) {
    if (!e.s || !(Math.abs(e.height) > 0)) return; const st = this.style(e.style), f = this.faceOf(st), t = percent(e.s), h = Math.abs(e.height); let wide = e.wide || 1, w = width(t.s, f) * h, x = e.p[0], y = e.p[1], a = e.turn || 0; const ha = e.ha, va = e.va; let dx = 0, dy = 0, ax = 0;
    if (ha === 3 || ha === 5) { const X = e.q[0] - x, Y = e.q[1] - y, l = Math.hypot(X, Y); if (l > 0) { a = Math.atan2(Y, X); if (ha === 5 && w > 0) wide = l / w; else if (w > 0) { const k = l / (w * wide); this.words(mul(m, mul(move(x, y), turn(a))), 0, 0, [{ s: t.s, face: f, h: h * k, wide, slant: e.oblique || 0, gap: 1, under: t.under, over: t.over, strike: t.strike, up: 0, w: l, x: 0 }], 0, p, l); return; } } }
    else if (ha || va) { x = e.q[0]; y = e.q[1]; ax = ha === 1 || ha === 4 ? .5 : ha === 2 ? 1 : 0; dy = ha === 4 ? -h / 2 : va === 3 ? -h : va === 2 ? -h / 2 : va === 1 ? h * .3 : 0; } w *= wide; const flip = e.gen & 2 ? -1 : 1, down = e.gen & 4 ? -1 : 1;
    this.words(mul(mul(m, mul(move(x, y), turn(a))), size(flip, down, 1)), dx, dy, [{ s: t.s, face: f, h, wide, slant: e.oblique || 0, gap: 1, under: t.under, over: t.over, strike: t.strike, up: 0, w, x: 0 }], ax, p, ha === 5 ? w : 0);
  }
  private mtext(e: Ent, m0: M, p: Pen, w: Down, layer: number) {
    if (!e.s || !(e.height > 0)) return; const st = this.style(e.style), f = this.faceOf(st), z = unit(e.n), x = Math.hypot(...(e.x as P3)) > 1e-9 ? unit(e.x) : unit(plane(e.n)), y = cross(z, x), m = mul(m0, [...x, ...y, ...z, ...(e.p as P3)]), room = e.column > 0 ? e.column : e.width, h = e.height;
    const lines = paragraphs(e.s, f, h, st?.width || 1, st?.oblique || 0, room), gap = (e.gap > 0 ? e.gap : 1) * 5 / 3; let at = 0; const ys: number[] = []; lines.forEach((l, i) => { at -= i ? gap * (e.gapKind === 2 ? h : l.h) : l.h; ys.push(at); }); const tall = -at, a = e.attach || 1, col = (a - 1) % 3, row = Math.floor((a - 1) / 3), top = row === 0 ? 0 : row === 1 ? tall / 2 : tall, most = Math.max(...lines.map(l => l.w)), W = room > 0 ? room : most;
    if (e.back & 1 && lines.length) { const g = h * ((e.maskScale || 1.5) - 1), x0 = (col === 0 ? 0 : col === 1 ? -most / 2 : -most) - g, y0 = top + g; const box = [[x0, y0], [x0 + most + 2 * g, y0], [x0 + most + 2 * g, y0 - tall - 2 * g], [x0, y0 - tall - 2 * g]].map(q => on(m, q)); this.fill(e.back & 2 || !e.mask ? this.back : ink(this.tint(e.mask, layer, w), this.paper), [box], undefined, false, false); }
    // Several columns: a new one starts when the stated height is used up.
    const heights = e.columns as number[] | undefined; let c = 0, start = 0; lines.forEach((l, i) => { if (heights?.length && heights[c] > 0 && i > 0 && start - ys[i] > heights[c] * 1.02 && c < 50) { c++; start = ys[i] + l.h; } const k = l.align || col + 1, ax = k === 2 ? .5 : k === 3 ? 1 : 0, x0 = (col === 0 ? 0 : col === 1 ? -W / 2 : -W) + W * ax + c * (W + (e.gutter || 0)); this.words(m, x0, top + ys[i] - start, l.runs, ax, p, 0, r => r.color ? ink(this.tint(r.color, layer, w), this.paper) : p.ink); });
  }
  /** One line of words from x, y; `ax` says which part of it stands there: 0 its start, 1 its end. */
  private words(m: M, x: number, y: number, runs: Run[], ax: number, p: Pen, fit = 0, paint: (r: Run) => string = () => p.ink) {
    const total = runs.reduce((a, r) => Math.max(a, r.x + r.w), 0), x0 = x - total * ax; let ahead = '', first: Run | null = null; const box = none(); const mark = (r: Run) => { const ln = (dy: number) => this.line({ ink: paint(r), lt: null, scale: 1 }, [{ at: on(m, [x0 + r.x, y + r.up + dy * r.h]), go: [on(m, [x0 + r.x + r.w, y + r.up + dy * r.h])] }]); if (r.under) ln(-.22); if (r.over) ln(1.22); if (r.strike) ln(.45); };
    const flush = () => { if (!first) return; const r = first, X = ax && !runs.some(q => q.face.stroke && known(q.s) || q.frac) ? x : x0 + r.x, k = r.h / 71.6, tan = Math.tan(r.slant), a = along(m, [k * r.wide, 0]), b = along(m, [k * tan, k]), o = on(m, [X, y + r.up]); if (![...a, ...b, ...o].every(v => Number.isFinite(v)) || !box.every(sane)) { first = null; ahead = ''; return; } this.push({ k: 'text', ink: paint(r), band: this.band, box: [...box], text: ahead, m: [a[0], a[1], b[0], b[1], o[0], o[1], X === x && ax ? ax : 0, fit && r.w > 0 ? fit / (k * r.wide) : 0], alpha: p.alpha, paint: attrs(r.face) }); ahead = ''; first = null; box.splice(0, 4, ...none()); };
    for (const r of runs) {
      if (!r.s.trim()) { if (first) ahead += r.s; else if (r.under) mark(r); continue; } for (const q of [[r.x, 0], [r.x + r.w, 0], [r.x, r.h], [r.x + r.w, r.h]]) { const v = on(m, [x0 + q[0], y + r.up + q[1]]); grow(box, v[0], v[1]); }
      if (r.face.stroke && known(r.s)) { flush(); const g = letters(r.s, r.gap), t = Math.tan(r.slant), k = fit && g.w > 0 ? fit / g.w : r.h * r.wide, ways: Way[] = []; for (const l of g.d) { const q: number[][] = []; for (let i = 0; i < l.length; i += 2) q.push(on(m, [x0 + r.x + l[i] * k + l[i + 1] * r.h * t, y + r.up + l[i + 1] * r.h])); ways.push({ at: q[0], go: q.slice(1) }); } this.line({ ink: paint(r), lt: null, scale: 1, alpha: p.alpha }, ways); const a = along(m, [r.h / 71.6 * r.wide, 0]), b = along(m, [0, r.h / 71.6]), o = on(m, [x0 + r.x, y + r.up]); if ([...a, ...b, ...o].every(Number.isFinite) && box.every(sane)) this.push({ k: 'text', ink: 'none', band: this.band, box: [...box], text: esc(r.s), m: [a[0], a[1], b[0], b[1], o[0], o[1], 0, r.h * r.wide > 0 ? r.w / (r.h * r.wide) * 71.6 : 0], paint: '' }); box.splice(0, 4, ...none()); }
      else { const f: Run | null = first as Run | null; if (f && (r.frac || f.frac || r.h !== f.h || r.wide !== f.wide || r.slant !== f.slant)) flush(); if (!first) first = r; const F = first as Run; ahead += r === F ? esc(r.s) : `<tspan${paint(r) !== paint(F) ? ` fill="${paint(r)}"` : ''}${attrs(r.face) !== attrs(F.face) ? ` ${attrs(r.face)}` : ''}>${esc(r.s)}</tspan>`; }
      mark(r);
    }
    flush();
  }

  /* Larger things */
  private hatch(e: Ent, m: M, pen: Pen, c: Colour) {
    const loops: number[][][] = []; for (const p of e.paths) {
      if (e.style === 2 && !(p.flags & 17) && e.paths.length > 1 && e.paths.some((q: { flags: number }) => q.flags & 17)) continue; let q: number[][] = [];
      if (p.pts) q = p.pts.length ? straight(bulged(p.pts.map((v: number[]) => [v[0], v[1]]), p.pts.map((v: number[]) => v[2]), 0, true)) : []; else for (const s of p.segs) { let r: number[][]; if (s.t === 1) r = [s.a, s.b]; else if (s.t === 4) r = spline(s); else { const k = s.ccw ? 1 : -1, u = s.t === 2 ? [s.r, 0] : s.d, v = s.t === 2 ? [0, s.r] : [-s.d[1] * s.ratio, s.d[0] * s.ratio]; let b = swept(s.a0, s.a1); if (b <= s.a0) b += 2 * Math.PI; const A = { c: s.p, u, v: v.map((z: number) => z * k), a: s.a0, b }; r = straight({ at: spot(A, s.a0), go: [A] }); } if (q.length && r.length) { const z = q[q.length - 1], d = (t: number[]) => Math.hypot(t[0] - z[0], t[1] - z[1]); if (d(r[r.length - 1]) < d(r[0]) * .5) r = r.slice().reverse(); else if (q.length === 2 && Math.min(d(r[0]), d(r[r.length - 1])) > 1e-9) { const h = (t: number[]) => Math.hypot(t[0] - q[0][0], t[1] - q[0][1]); if (Math.min(h(r[0]), h(r[r.length - 1])) < Math.min(d(r[0]), d(r[r.length - 1])) * .5) { q.reverse(); if (h(r[r.length - 1]) < h(r[0])) r = r.slice().reverse(); } } } for (const t of r) q.push([t[0], t[1]]); }
      if (q.length > 2) loops.push(q);
    }
    if (!loops.length) return; const world = () => loops.map(l => l.map(p => on(m, p)));
    if (e.gradient && e.gradient.colors.length) { const g = e.gradient, col = (i: number) => { const k = g.colors[i]?.c; return k === undefined ? ink(c, this.paper) : `#${k.toString(16).padStart(6, '0')}`; }, a = col(0), b = g.colors.length > 1 ? col(1) : a, id = `g${this.paintN++}`, inv = /^INV/i.test(g.name), kind = g.name.replace(/^INV/i, ''), stops = (l: [number, string][]) => l.map(([o, s]) => `<stop offset="${o}" stop-color="${s}"/>`).join(''), [p, q] = inv ? [b, a] : [a, b];
      this.defs += /SPHER|CURVED/i.test(kind) ? `<radialGradient id="${id}">${stops([[0, q], [1, p]])}</radialGradient>` : `<linearGradient id="${id}" gradientTransform="rotate(${(-g.angle * 180 / Math.PI).toFixed(2)} .5 .5)">${stops(/CYL/i.test(kind) ? [[0, p], [.5, q], [1, p]] : [[0, p], [1, q]])}</linearGradient>`; this.fill(a, world(), pen.alpha, true, false, id); return; }
    if (e.solid) { this.fill(pen.ink, world(), pen.alpha, true, false); return; }
    const budget = { n: 60000 }, out: Way[] = []; for (const l of e.lines) { const s = shaded(loops, l, budget); if (!s) { this.fill(pen.ink, world(), .4, true, false); return; } for (const q of s) out.push({ at: on(m, q[0]), go: [on(m, q[1])] }); } this.line({ ...pen, lt: null }, out);
  }
  private mline(e: Ent, m: M, pen: Pen, w: Down, layer: number) {
    const st = this.d.rec(e.style), n = e.pts.length; if (!n) return; const k = e.pts[0].at.length, shut = !!(e.open & 2), row = (j: number) => e.pts.map((v: { p: P3; m: P3; at: number[][] }) => { const o = v.at[j]?.[0] ?? 0; return on(m, [v.p[0] + v.m[0] * o, v.p[1] + v.m[1] * o, v.p[2] + v.m[2] * o]); }) as P3[];
    for (let j = 0; j < k; j++) { const p = row(j), l = st?.lines?.[j]; if (p.length > 1) this.line({ ...pen, ink: l?.color ? ink(this.tint(l.color.aci === 256 ? e.color : l.color, layer, w), this.paper) : pen.ink }, [{ at: p[0], go: p.slice(1), shut }]); } if (k > 1 && !shut) { const a = row(0), b = row(k - 1), f = st?.flags ?? 0; if (f & 16) this.line(pen, [{ at: a[0], go: [b[0]] }]); if (f & 256) this.line(pen, [{ at: a[n - 1], go: [b[n - 1]] }]); }
  }
  private mleader(e: Ent, m: M, pen: Pen, w: Down, layer: number, c: Colour) {
    const lc = e.lineColor ? ink(this.tint(e.lineColor.aci === 0 && e.lineColor.rgb === undefined ? c : e.lineColor, layer, w), this.paper) : pen.ink, big = Math.hypot(m[0], m[1]);
    if (e.kind !== 0) for (const l of e.leaders) for (const q of l.lines) { const p = (q.pts as P3[]).map(v => on(m, v)), end = on(m, l.end); if (!p.length) continue; const all = [...p, end], go = e.kind === 2 ? fitted(all) : all; if (l.land && e.dogleg !== 0) go.push(on(m, [l.end[0] + l.dir[0] * l.land, l.end[1] + l.dir[1] * l.land, l.end[2] + l.dir[2] * l.land])); this.line({ ...pen, ink: lc }, [{ at: go[0], go: go.slice(1) }]); const head = this.d.rec(q.over & 32 && q.head ? q.head : e.head), k = (q.over & 16 && q.arrow ? q.arrow : e.arrow) * big; if (!(k > 0) || all.length < 2) continue; if (head?.name && !/^_?ClosedFilled$/i.test(head.name)) { if (!/^_?None$/i.test(head.name)) this.block(head.h, { m: mul(mul(move(all[0][0], all[0][1], all[0][2]), turn(Math.atan2(all[0][1] - all[1][1], all[0][0] - all[1][0]))), size(k)), color: c, layer, ltype: 0, lscale: 1, deep: w.deep + 1 }); } else this.arrow(lc, all[0], all[1], k); }
    if (e.text?.s) { const t = e.text as Ent, tc = t.color.aci === 0 && t.color.rgb === undefined ? c : this.tint(t.color, layer, w); this.mtext(t, m, { ...pen, ink: ink(tc, this.paper) }, w, layer); if (e.frame) { const f = this.faceOf(this.style(t.style)), l = paragraphs(t.s, f, t.height, 1, 0, t.width), W = Math.max(...l.map(q => q.w)), H = l.reduce((a, q, i) => a + (i ? q.h * 5 / 3 : q.h), 0), g = t.height * .5, col = (t.attach - 1) % 3, x0 = col === 0 ? 0 : col === 1 ? -W / 2 : -W, x = unit(t.x), y = cross(unit(t.n), x), q = mul(m, [...x, ...y, ...unit(t.n), ...(t.p as P3)]), b = [[x0 - g, g], [x0 + W + g, g], [x0 + W + g, -H - g], [x0 - g, -H - g]].map(v => on(q, v)); this.line({ ...pen, lt: null }, [{ at: b[0], go: b.slice(1), shut: true }]); } }
    else if (e.block) { const b = this.d.rec(e.block), s = e.bs as P3, base = b?.base ?? [0, 0, 0], mm = mul(mul(mul(m, plane(e.bn)), move(e.bp[0], e.bp[1], e.bp[2])), mul(turn(e.bturn || 0), size(s[0] || 1, s[1] || 1, s[2] || 1))), bc = e.bcolor ? this.tint(e.bcolor.aci === 0 && e.bcolor.rgb === undefined ? c : e.bcolor, layer, w) : c, dn: Down = { m: mul(mm, move(-base[0], -base[1], -base[2])), color: bc, layer, ltype: 0, lscale: 1, deep: w.deep + 1, attr: true }; this.block(e.block, dn); for (const l of e.labels ?? []) { const a = this.d.ent(l.def); if (a?.t === 'ATTDEF') this.label({ ...a, s: l.s }, mul(dn.m, plane(a.n)), { ...pen, ink: ink(this.colour(a, a.layer, dn), this.paper) }); } }
  }
  /** Geometric tolerances: rows of boxed signs. */
  private frame(e: Ent, m0: M, pen: Pen) {
    const st = this.d.rec(e.style), h = e.height || (st?.text || .18) * (st?.scale || 1), x = unit(e.x), y = cross(unit(e.n), x), m = mul(m0, [...x, ...y, ...unit(e.n), ...(e.p as P3)]), SIGN: Record<string, string> = { a: '\u2220', b: '\u27c2', c: '\u23e5', d: '\u2313', e: '\u25cb', f: '\u2225', g: '\u232d', h: '\u2197', i: '\u232f', j: '\u2316', k: '\u2312', l: '\u24c1', m: '\u24c2', n: '\u2300', p: '\u24c5', r: '\u25ce', s: '\u24c8', t: '\u2330', u: '\u23e4' }, f: Face = { stroke: false, family: 'Arial, Helvetica, sans-serif' }; let yy = 0;
    for (const row of String(e.s).split(/\^J|\n/)) { let xx = 0; if (!row.replace(/%%v/gi, '').trim()) continue; const cells = row.split(/%%v/i).map(t => percent(t.replace(/\{?\\Fgdt;(\w)\}?/gi, (_, k: string) => SIGN[k.toLowerCase()] ?? k).replace(/[{}]/g, '')).s); while (cells.length && !cells[cells.length - 1].trim()) cells.pop(); for (const t of cells) { if (!t) continue; const w = Math.max(2 * h, width(t, f) * h + h); const b = [[xx, yy - h], [xx + w, yy - h], [xx + w, yy + h], [xx, yy + h]].map(v => on(m, v)); this.line({ ...pen, lt: null }, [{ at: b[0], go: b.slice(1), shut: true }]); this.words(m, xx + w / 2, yy - h / 2, [{ s: t, face: f, h, wide: 1, slant: 0, gap: 1, up: 0, w: w - h, x: 0 }], .5, pen); xx += w; } yy -= 2 * h; }
  }
  private image(e: Ent, m: M, pen: Pen) {
    const [W, H] = e.size as P2, at = (x: number, y: number) => on(m, [0, 1, 2].map(i => e.p[i] + e.u[i] * x + e.w[i] * (H - y))); let q = (e.pts as P2[]).map(([x, y]) => [x + .5, y + .5]); if (q.length === 2) q = [[q[0][0], q[0][1]], [q[1][0], q[0][1]], [q[1][0], q[1][1]], [q[0][0], q[1][1]]]; if (q.length < 3 || !e.clip && e.t === 'IMAGE') q = [[0, 0], [W, 0], [W, H], [0, H]]; const edge = q.map(([x, y]) => at(x, y)); if (e.t === 'WIPEOUT') { this.fill(this.back, [edge], undefined, true, false); return; }
    const def = this.d.rec(e.def), name = String(def?.path ?? '').split(/[\\/]/).pop()!, href = this.pics.get(name.toLowerCase()); if (href && e.show & 1) { const o = at(0, 0), a = at(1, 0), b = at(0, 1), box = none(); for (const v of edge) grow(box, v[0], v[1]); if (box.every(sane)) { this.band++; const was = this.clip; if (e.clip) this.clip = this.clips.push(edge.map(v => [v[0], v[1]])) - 1; this.push({ k: 'image', ink: '', band: this.band++, box, href, m: [a[0] - o[0], a[1] - o[1], b[0] - o[0], b[1] - o[1], o[0], o[1], W, H], alpha: e.alpha }); this.clip = was; } return; }
    if (!href) this.miss('IMAGE'); this.line({ ...pen, lt: null }, [{ at: edge[0], go: edge.slice(1), shut: true }]); if (name) { const c = at(W / 2, H / 2), l = Math.hypot(edge[1][0] - edge[0][0], edge[1][1] - edge[0][1]), f: Face = { stroke: false, family: 'Arial, Helvetica, sans-serif' }, h = l * .7 / Math.max(8, width(name, f)); this.words(move(c[0], c[1]), 0, -h / 2, [{ s: name, face: f, h, wide: 1, slant: 0, gap: 1, up: 0, w: width(name, f) * h, x: 0 }], .5, pen); }
  }
  /** The picture other programs leave for things only they understand. */
  private proxy(e: Ent, m0: M, pen0: Pen) {
    const g = e.graphic!, v = new DataView(g.buffer, g.byteOffset, g.byteLength), ms: M[] = [m0]; let i = 8, pen: Pen = { ...pen0 }, filled = false, any = false; const P = (o: number): P3 => [v.getFloat64(o, true), v.getFloat64(o + 8, true), v.getFloat64(o + 16, true)], many = (o: number, n: number) => { if (n < 0 || n > 1e6 || o + n * 24 > g.length) throw new RangeError('bad count'); return Array.from({ length: n }, (_, k) => P(o + k * 24)); };
    if (g.length < 16) return this.miss(e.t); const total = v.getUint32(0, true); if (total !== g.length && v.getUint32(4, true) < 64 && total < g.length && total >= 8 && total % 4 === 0 && v.getUint32(4, true) > 0) i = 0;
    while (i + 8 <= g.length) {
      const n = v.getUint32(i, true), t = v.getUint32(i + 4, true), o = i + 8, m = ms[ms.length - 1], z = i + n; if (n < 8 || z > g.length) break;
      try { switch (t) {
        case 2: case 4: { const c = P(o), r = v.getFloat64(o + 24, true), nn = unit(P(o + 32)), s = t === 4 ? unit(P(o + 56)) : unit(plane(nn)), y = cross(nn, s), sw = t === 4 ? v.getFloat64(o + 80, true) : 2 * Math.PI, a = { c, u: s.map(q => q * r), v: y.map(q => q * r), a: 0, b: sw }; this.line(pen, [through(m, { at: spot(a, 0), go: [a] })]); any = true; break; }
        case 3: case 5: { const c = ring(P(o), P(o + 24), P(o + 48), t === 3); this.line(pen, [through(m, c)]); any = true; break; }
        case 6: case 32: { const p = many(o + 4, v.getUint32(o, true)).map(q => on(m, q)); if (p.length > 1) this.line(pen, [{ at: p[0], go: p.slice(1) }]); any = true; break; }
        case 7: { const p = many(o + 4, v.getUint32(o, true)).map(q => on(m, q)); if (filled) this.fill(pen.ink, [p], pen.alpha); else if (p.length > 1) this.line(pen, [{ at: p[0], go: p.slice(1), shut: true }]); any = true; break; }
        case 8: { const a = v.getUint32(o, true), b = v.getUint32(o + 4, true), p = many(o + 8, a * b).map(q => on(m, q)), ws: Way[] = []; for (let r = 0; r < a; r++) ws.push({ at: p[r * b], go: p.slice(r * b + 1, r * b + b) }); for (let c = 0; c < b; c++) ws.push({ at: p[c], go: Array.from({ length: a - 1 }, (_, r) => p[(r + 1) * b + c]) }); this.line({ ...pen, lt: null }, ws); any = true; break; }
        case 9: { const k = v.getUint32(o, true), p = many(o + 4, k).map(q => on(m, q)); let j = o + 4 + k * 24; const e1 = v.getUint32(j, true), ws: Way[] = [], fs: number[][][] = []; j += 4; const stop = j + e1 * 4; while (j < stop && j < z) { const c = Math.abs(v.getInt32(j, true)); j += 4; const f: number[][] = []; for (let q = 0; q < c && j < z; q++, j += 4) { const a = p[v.getUint32(j, true)]; if (a) f.push(a); } if (f.length > 1) { ws.push({ at: f[0], go: f.slice(1), shut: true }); fs.push(f); } } if (filled) for (const f of fs) this.fill(pen.ink, [f], pen.alpha); else this.line({ ...pen, lt: null }, ws); any = true; break; }
        case 10: case 11: case 36: case 38: { const p = P(o), nn = unit(P(o + 24)), x = unit(P(o + 48)), y = cross(nn, x), u = t > 30; let j = o + 72, h = 0, wd = 1, sl = 0, s = ''; const str = () => { const from = j; if (u) { while (j + 1 < z && v.getUint16(j, true)) j += 2; const r = new TextDecoder('utf-16le').decode(g.subarray(from, j)); j = from + (j - from + 2 + 3 & ~3); return r; } while (j < z && g[j]) j++; const r = this.d.c.text.decode(g.subarray(from, j)); j = from + (j - from + 1 + 3 & ~3); return r; }; if (t === 10 || t === 36) { h = v.getFloat64(j, true); wd = v.getFloat64(j + 8, true); sl = v.getFloat64(j + 16, true); j += 24; s = str(); } else { s = str(); j += 8; h = v.getFloat64(j, true); wd = v.getFloat64(j + 8, true); sl = v.getFloat64(j + 16, true); } if (h > 0 && s) { const f: Face = { stroke: true, family: 'Arial, Helvetica, sans-serif' }, q = percent(s).s; this.words(mul(m, [...x, ...y, ...nn, ...p]), 0, 0, [{ s: q, face: f, h, wide: wd || 1, slant: Math.abs(sl) < 1.4 ? sl : 0, gap: 1, up: 0, w: width(q, f) * h * (wd || 1), x: 0 }], 0, pen); any = true; } break; }
        case 14: { const c = v.getInt32(o, true); pen = { ...pen, ink: c === 256 || c === 0 ? pen0.ink : ink({ aci: c }, this.paper) }; break; } case 22: { const c = v.getUint32(o, true); pen = { ...pen, ink: c >>> 24 === 0xc0 || c >>> 24 === 0xc1 ? pen0.ink : c >>> 24 === 0xc3 ? ink({ aci: c & 255 }, this.paper) : `#${((g[o] << 16 | g[o + 1] << 8 | g[o + 2]) >>> 0).toString(16).padStart(6, '0')}` }; break; } case 20: filled = v.getUint32(o, true) === 1; break;
        case 29: case 30: { const q = Array.from({ length: 16 }, (_, k) => v.getFloat64(o + k * 8, true)); ms.push(mul(m, [q[0], q[4], q[8], q[1], q[5], q[9], q[2], q[6], q[10], q[3], q[7], q[11]])); break; } case 31: if (ms.length > 1) ms.pop(); break;
      } } catch { /* the next piece */ }
      i = z;
    }
    if (!any) this.miss(e.t);
  }

  /* The sheet */
  bounds(): Box | null { const b = none(); for (const o of this.ops) if (o.box[0] <= o.box[2]) { grow(b, o.box[0], o.box[1]); grow(b, o.box[2], o.box[3]); } return b[0] <= b[2] ? b : null; }
  /** Everything drawn so far, inside a box of the world. */
  svg(box: Box, o: { id?: string; inner?: boolean; k: number }): string {
    const { k } = o, id = o.id ?? '', X = (x: number) => Math.round((x - box[0]) * k), Y = (y: number) => Math.round((box[3] - y) * k), out: string[] = [], tall = box[3] - box[1], pd = this.d.vars.pdmode ?? 0, ps = this.d.vars.pdsize ?? 0; let lines = new Map<string, string[]>(), band = -1, clip: number | undefined; const N = (v: number) => +v.toPrecision(7);
    const draw = (w: Way) => {
      let x = X(w.at[0]), y = Y(w.at[1]), s = `M${x} ${y}`; for (const g of w.go) if (isArc(g)) {
        const [cx, cy] = g.c, ux = g.u[0], uy = g.u[1], vx = g.v[0], vy = g.v[1], r = Math.hypot(ux, uy), sweep = g.b - g.a; if (Math.abs(r - Math.hypot(vx, vy)) < 1e-6 * r && Math.abs(ux * vx + uy * vy) < 1e-6 * r * r) { const R = N(r * k); if (R < 1) { const e = spot(g, g.b); x = X(e[0]); y = Y(e[1]); s += `L${x} ${y}`; continue; } const parts = Math.abs(sweep) > Math.PI * 1.5 ? 2 : 1, ccw = (ux * vy - uy * vx) * sweep > 0 ? 0 : 1; for (let i = 1; i <= parts; i++) { const e = spot(g, g.a + sweep * i / parts); x = X(e[0]); y = Y(e[1]); s += `A${R} ${R} 0 ${Math.abs(sweep) / parts > Math.PI + 1e-9 ? 1 : 0} ${ccw} ${x} ${y}`; } }
        else { const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 4))), d = sweep / n, h = 4 / 3 * Math.tan(d / 4); for (let i = 0; i < n; i++) { const a = g.a + d * i, b = a + d, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), pt = (p: number, q: number) => `${X(cx + ux * p + vx * q)} ${Y(cy + uy * p + vy * q)}`; s += `C${pt(ca - h * sa, sa + h * ca)} ${pt(cb + h * sb, sb - h * cb)} ${pt(cb, sb)}`; } const e = spot(g, g.b); x = X(e[0]); y = Y(e[1]); }
      } else { const a = X(g[0]), b = Y(g[1]); if (a === x && b === y && w.go.length > 1) continue; s += `l${a - x} ${b - y}`; x = a; y = b; } return w.shut ? s + 'z' : s;
    };
    const flush = () => { for (const [q, d] of lines) out.push(`<path ${q} d="${d.join('')}"/>`); lines = new Map(); }, add = (q: string, d: string) => { const l = lines.get(q); if (l) l.push(d); else lines.set(q, [d]); }, fade = (q: Op) => q.alpha !== undefined && q.alpha < 1 ? ` opacity="${N(q.alpha)}"` : '';
    const seen = (b: Box) => b[0] <= box[2] && b[2] >= box[0] && b[1] <= box[3] && b[3] >= box[1];
    for (const q of this.ops) {
      if (q.k !== 'ray' && !seen(q.box)) continue; if (q.band !== band || q.clip !== clip) { flush(); band = q.band; } if (q.clip !== clip) { if (clip !== undefined) out.push('</g>'); if (q.clip !== undefined) out.push(`<g clip-path="url(#${id}c${q.clip})">`); clip = q.clip; }
      switch (q.k) {
        case 'line': { const d = q.ways!.map(draw).join(''); add(`stroke="${q.ink}"${fade(q)} vector-effect="non-scaling-stroke"`, d); if (q.width && q.width * k > 1) add(`stroke="${q.ink}"${fade(q)} stroke-width="${N(q.width * k)}" stroke-linecap="butt" stroke-linejoin="miter"`, d); break; }
        case 'fill': { const d = q.ways!.map(draw).join(''); out.push(`<path fill="${q.paint ? `url(#${id}${q.paint})` : q.ink}"${q.even ? ' fill-rule="evenodd"' : ''}${fade(q)}${q.both ? ` stroke="${q.ink}" vector-effect="non-scaling-stroke"` : ''} d="${d}"/>`); break; }
        case 'text': { const m = q.m!; flush(); out.push(`<text ${q.ink === 'none' ? 'fill="none" stroke="none"' : `fill="${q.ink}" stroke="none"`}${fade(q)} font-size="100"${q.paint ? ` ${q.paint}` : ''} transform="matrix(${[m[0] * k, -m[1] * k, -m[2] * k, m[3] * k].map(N).join(' ')} ${X(m[4])} ${Y(m[5])})"${m[6] ? ` text-anchor="${m[6] === 1 ? 'end' : 'middle'}"` : ''}${m[7] > 0 ? ` textLength="${N(m[7])}" lengthAdjust="spacingAndGlyphs"` : ''} xml:space="preserve">${q.text}</text>`); break; }
        case 'image': { const m = q.m!; out.push(`<image href="${q.href}" width="${m[6]}" height="${m[7]}" preserveAspectRatio="none"${fade(q)} transform="matrix(${[m[0] * k, -m[1] * k, m[2] * k, -m[3] * k].map(N).join(' ')} ${X(m[4])} ${Y(m[5])})"/>`); break; }
        case 'ray': { const [x, y, dx, dy, both] = q.m!; let a = both ? -Infinity : 0, b = Infinity; for (const [p, v, lo, hi] of [[x, dx, box[0], box[2]], [y, dy, box[1], box[3]]]) { if (Math.abs(v) < 1e-300) { if (p < lo || p > hi) b = -Infinity; } else { const s = (lo - p) / v, t = (hi - p) / v; a = Math.max(a, Math.min(s, t)); b = Math.min(b, Math.max(s, t)); } } if (b > a) add(`stroke="${q.ink}" vector-effect="non-scaling-stroke"`, `M${X(x + dx * a)} ${Y(y + dy * a)}L${X(x + dx * b)} ${Y(y + dy * b)}`); break; }
        case 'dot': { const [x, y] = q.m!, s = (ps > 0 ? ps : (ps < 0 ? -ps / 100 : .05) * tall * .25) / 2, f = pd & 31, L = (a: number, b: number, c: number, e: number) => `M${X(x + a * s)} ${Y(y + b * s)}L${X(x + c * s)} ${Y(y + e * s)}`; let d = ''; if (f === 0) d = `M${X(x)} ${Y(y)}h0`; else if (f === 2) d = L(-2, 0, 2, 0) + L(0, -2, 0, 2); else if (f === 3) d = L(-1.41, -1.41, 1.41, 1.41) + L(-1.41, 1.41, 1.41, -1.41); else if (f === 4) d = L(0, 0, 0, 1); if (pd & 32) d += draw(arc([x, y], s, 0, 2 * Math.PI)); if (pd & 64) d += L(-1, -1, 1, -1) + L(1, -1, 1, 1) + L(1, 1, -1, 1) + L(-1, 1, -1, -1); if (d) add(`stroke="${q.ink}" vector-effect="non-scaling-stroke"${f === 0 ? ' stroke-width="1.6"' : ''}`, d); }
      }
    }
    flush(); if (clip !== undefined) out.push('</g>'); const defs = this.defs.replace(/id="g/g, `id="${id}g`) + this.clips.map((c, i) => `<clipPath id="${id}c${i}"><path d="${draw({ at: c[0], go: c.slice(1), shut: true })}"/></clipPath>`).join(''), body = `${defs ? `<defs>${defs}</defs>` : ''}<g fill="none" stroke-width="1" stroke-linecap="round" stroke-linejoin="round">${out.join('')}</g>`;
    return o.inner ? body : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round((box[2] - box[0]) * k)} ${Math.round((box[3] - box[1]) * k)}">${body}</svg>`;
  }
}
interface Pen { ink: string; lt: Rec | null; scale: number; alpha?: number; whole?: boolean }
const attrs = (f: Face) => `font-family="${f.family}"${f.bold ? ' font-weight="700"' : ''}${f.italic ? ' font-style="italic"' : ''}`;
/** Each side of a path takes up its dashes anew. */
function pieces(w: Way): Way[] { if (w.go.length < 2 && !w.shut || w.go.length > 200) return [w]; const o: Way[] = []; let at = w.at; const go: Step[] = w.shut ? [...w.go, w.at] : w.go; for (const s of go) { o.push({ at, go: [s] }); at = isArc(s) ? spot(s, s.b) : s; } return o; }
function measure(w: Way, b: Box) { grow(b, w.at[0], w.at[1]); for (const s of w.go) if (isArc(s)) { if (Math.abs(s.b - s.a) >= 2 * Math.PI - 1e-9) { const x = Math.hypot(s.u[0], s.v[0]), y = Math.hypot(s.u[1], s.v[1]); grow(b, s.c[0] - x, s.c[1] - y); grow(b, s.c[0] + x, s.c[1] + y); } else for (const p of straight({ at: spot(s, s.a), go: [s] }, 12)) grow(b, p[0], p[1]); } else grow(b, s[0], s[1]); }
function invert(m: M): M | null { const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = -(b * i - c * h), C = b * f - c * e, det = a * A + d * B + g * C; if (!(Math.abs(det) > 1e-300)) return null; const q = [A, B, C, -(d * i - f * g), a * i - c * g, -(a * f - c * d), d * h - e * g, -(a * h - b * g), a * e - b * d].map(v => v / det), t = along([...q, 0, 0, 0], [m[9], m[10], m[11]]); return [...q, -t[0], -t[1], -t[2]]; }
function ring(a: P3, b: P3, c: P3, whole: boolean): Way { const u = b.map((v, i) => v - a[i]), v = c.map((q, i) => q - a[i]), n = cross(u, v), nn = n[0] ** 2 + n[1] ** 2 + n[2] ** 2; if (!(nn > 0)) return { at: a, go: [b, c] }; const uu = u[0] ** 2 + u[1] ** 2 + u[2] ** 2, vv = v[0] ** 2 + v[1] ** 2 + v[2] ** 2, p = cross(n, u), q = cross(v, n), o = a.map((x, i) => x + (p[i] * vv + q[i] * uu) / (2 * nn)), r0 = a.map((x, i) => x - o[i]), y = cross(unit(n), r0), ang = (z: P3) => { const d = z.map((x, i) => x - o[i]), k = Math.atan2(d[0] * y[0] + d[1] * y[1] + d[2] * y[2], d[0] * r0[0] + d[1] * r0[1] + d[2] * r0[2]); return k < 0 ? k + 2 * Math.PI : k; }; return { at: a, go: [{ c: o, u: r0, v: y, a: 0, b: whole ? 2 * Math.PI : ang(c) }] }; }
export type { Box, Down };
