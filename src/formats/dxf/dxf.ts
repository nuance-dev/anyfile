import type { Bytes, Input, Mesh, Opened, Page } from '../../core/types.ts';
import { ACI } from './aci.ts';
import { at, bulge, arc, canvas, DARK, dash, flat, type M, mapped, type Mark, move, mul, PAPER, type Path, patience, poly, rgbOf, Sheet, size, turn } from './draw.ts';
import { type Block, type Doc, Ent, read } from './dxf-read.ts';
import { type Family, hatch } from './hatch.ts';
import { type Face, width, write } from './letters.ts';
import { picture } from './picture.ts';
import { curve, nurbs, through } from './spline.ts';
import { face, line, paragraph, plain } from './text.ts';

type V3 = [number, number, number];
/** Three columns and a place. */
type T3 = readonly [number, number, number, number, number, number, number, number, number, number, number, number];
const I3: T3 = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], RAD = Math.PI / 180;
const by = (a: T3, b: T3): T3 => { const o: number[] = []; for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) o.push(a[r] * b[c * 3] + a[r + 3] * b[c * 3 + 1] + a[r + 6] * b[c * 3 + 2] + (c === 3 ? a[r + 9] : 0)); return o as unknown as T3; };
const to = (a: T3, p: number[]): V3 => [a[0] * p[0] + a[3] * p[1] + a[6] * (p[2] || 0) + a[9], a[1] * p[0] + a[4] * p[1] + a[7] * (p[2] || 0) + a[10], a[2] * p[0] + a[5] * p[1] + a[8] * (p[2] || 0) + a[11]];
const cross = (a: number[], b: number[]): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** The plane an entity lies on, found from its normal alone. */
function plane(n: V3): T3 { if (n[0] === 0 && n[1] === 0 && n[2] > 0) return I3; const z = unit(n), x = unit(Math.abs(z[0]) < 1 / 64 && Math.abs(z[1]) < 1 / 64 ? cross([0, 1, 0], z) : cross([0, 0, 1], z)), y = unit(cross(z, x)); return [...x, ...y, ...z, 0, 0, 0]; }
const normal = (e: Ent): V3 => { const n: V3 = [e.num(210), e.num(220), e.num(230, e.has(210) ? 0 : 1)]; return n[0] || n[1] || n[2] ? n : [0, 0, 1]; };

/** INSERT spacing rotates in the insertion plane, but only the block itself is scaled. */
function* placements(e: Ent, b: Block, t: T3, budget: { count: number }): Generator<T3> {
  const cols = Math.max(1, Math.trunc(e.num(70, 1))), rows = Math.max(1, Math.trunc(e.num(71, 1)));
  if (cols > 5000 || rows > 5000 || (budget.count += rows * cols) > 3e6) throw new Error('This drawing is too big to show.');
  const p = e.point(10), a = e.num(50) * RAD, C = Math.cos(a), S = Math.sin(a), dx = e.num(44), dy = e.num(45);
  const sx = e.num(41, 1) || 1, sy = e.num(42, 1) || 1, sz = e.num(43, 1) || 1;
  const offset: T3 = [1, 0, 0, 0, 1, 0, 0, 0, 1, -b.base[0], -b.base[1], -b.base[2]];
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const x = j * dx, y = i * dy;
    yield by(t, by([C * sx, S * sx, 0, -S * sy, C * sy, 0, 0, 0, sz, p[0] + x * C - y * S, p[1] + x * S + y * C, p[2]], offset));
  }
}

interface Ctx { t: T3; color: string; layer: string; ltype: string; lw: number; depth: number; path: Block[] }
interface Look { color: string; ltype: string; lw: number; layer: string; scale: number }

class Drawer {
  missed = new Map<string, number>(); faces = 0; shown = 0; private budget = { left: 400000 }; ltscale: number; private pd: number; private pdsize: number; readonly lwOn: boolean; private span = 0; count = 0;
  readonly d: Doc; readonly dark: boolean; readonly input: Input; paper = false; vp = 1; frozen = new Set<string>(); pictures: Map<string, string>;
  constructor(d: Doc, dark: boolean, input: Input, pictures: Map<string, string>) {
    this.d = d; this.dark = dark; this.input = input; this.pictures = pictures; const h = (k: string, c: number, v: number) => d.head.get(k)?.num(c, v) ?? v; this.ltscale = h('$LTSCALE', 40, 1) || 1; this.pd = h('$PDMODE', 70, 0); this.pdsize = h('$PDSIZE', 40, 0); this.lwOn = !!(h('$LWDISPLAY', 290, 0) || h('$LWDISPLAY', 70, 0));
    const a = d.head.get('$EXTMIN')?.point(10), b = d.head.get('$EXTMAX')?.point(10); if (a && b && b[0] > a[0] && b[1] > a[1] && b[0] - a[0] < 1e14) this.span = Math.max(b[0] - a[0], b[1] - a[1]);
  }
  aci = (n: number) => { n = Math.abs(n); return n === 7 || n === 0 || n > 255 ? this.dark ? '#ffffff' : '#000000' : n === 255 && !this.dark ? '#000000' : rgbOf(ACI[n]); };
  layer(n: string) { return this.d.layers.get(n.toLowerCase()); }
  look(e: Ent, c: Ctx): Look {
    const own = e.str(8, '0'), layer = own === '0' && c.depth ? c.layer : own, l = this.layer(layer); let color: string; const k = e.num(62, 256);
    if (e.has(420) && k !== 0) color = rgbOf(e.num(420) & 0xffffff); else if (k === 0) color = c.color; else if (k === 256) color = l ? l.rgb !== undefined ? rgbOf(l.rgb & 0xffffff) : this.aci(l.color) : this.aci(7); else color = this.aci(k);
    let lt = e.str(6, 'BYLAYER').toLowerCase(); if (lt === 'bylayer') lt = (l?.ltype ?? '').toLowerCase(); else if (lt === 'byblock') lt = c.ltype; let lw = e.num(370, -1); if (lw === -1) lw = l?.lw ?? -3; else if (lw === -2) lw = c.lw;
    return { color, ltype: lt, lw, layer, scale: e.num(48, 1) || 1 };
  }
  hidden(e: Ent, c: Ctx) { if (e.num(60) === 1) return true; const own = e.str(8, '0').toLowerCase(), layer = own === '0' && c.depth ? c.layer.toLowerCase() : own, l = this.d.layers.get(layer); return !!l?.off || this.frozen.has(layer) || (this.paper && (layer === 'defpoints' || !!l?.noplot)); }
  weight(lw: number) { if (this.paper) return lw >= 30 ? lw / 100 : 0; return this.lwOn && lw >= 30 ? -Math.min(6, 1 + (lw - 25) / 30) : 0; }
  miss(t: string) { this.missed.set(t, (this.missed.get(t) ?? 0) + 1); }
  face(name: string): { f: Face; wf: number; oblique: number; height: number; flags: number } {
    const s = this.d.styles.get(name.toLowerCase()) ?? this.d.styles.get(name) ?? this.d.styles.get('standard'); if (!s) return { f: { font: null }, wf: 1, oblique: 0, height: 0, flags: 0 }; const file = s.str(3), i = s.c.indexOf(1071), fl = i < 0 ? 0 : +s.v[i], j = s.c.indexOf(1000), fam = j < 0 ? '' : String(s.v[j]);
    return { f: face(fam && fam.toUpperCase() !== 'ACAD' ? `${fam}.ttf` : file, !!(fl & 0x2000000), !!(fl & 0x1000000)), wf: s.num(41, 1) || 1, oblique: s.num(50), height: s.num(40), flags: s.num(71) };
  }
  /** The flat map from an entity's own plane to the sheet. */
  flatten(t: T3, z = 0): M { return [t[0], t[1], t[3], t[4], t[6] * z + t[9], t[7] * z + t[10]]; }
  put(t: T3) { return (p: number[]): [number, number] => [t[0] * p[0] + t[3] * p[1] + t[6] * (p[2] || 0) + t[9], t[1] * p[0] + t[4] * p[1] + t[7] * (p[2] || 0) + t[10]]; }
  stroke(on: Sheet, p: Path, k: Look, w = 0) {
    this.shown++; const lt = k.ltype && k.ltype !== 'continuous' ? this.d.lines.get(k.ltype) : undefined, s = this.ltscale * k.scale * (this.paper ? 1 : this.vp);
    if (lt && lt.pat.length > 1) { const marks: Mark[] = lt.marks.filter(m => m.text).map(m => ({ at: m.at, draw: (g: M) => { const st = this.face(m.style || 'standard'), h = m.size * s * (st.height || 1); write(on, plain(m.text), mul(mul(g, move(m.x * s, m.y * s)), mul(turn(m.rot * RAD), [h, 0, 0, h, 0, 0])), st.f, k.color); } })); p = dash(p, lt.pat.map(x => x * s), marks); }
    on.line(p, k.color, w || this.weight(k.lw));
  }

  all(ents: Ent[], on: Sheet, c: Ctx) { for (const e of ents) { if (++this.count > 3e6) throw new Error('This drawing is too big to show.'); if (this.hidden(e, c)) { continue; } try { this.one(e, on, c); } catch (x) { if (x instanceof Error && /too big/.test(x.message)) throw x; this.miss(e.type); } } }
  one(e: Ent, on: Sheet, c: Ctx) {
    const k = this.look(e, c), n = normal(e), t = n[0] || n[1] || n[2] <= 0 ? by(c.t, plane(n)) : c.t, w = this.put(c.t);
    switch (e.type) {
      case 'LINE': { const th = e.num(39); this.stroke(on, [0, ...w(e.point(10)), 1, ...w(e.point(11))], k); if (th && (c.t[6] || c.t[7])) this.rise(on, [e.point(10), e.point(11)], n, th, w, k); return; }
      case 'CIRCLE': { const p = e.point(10), r = e.num(40); if (r > 0) this.stroke(on, mapped(arc(p[0], p[1], r, r, 0, 0, 2 * Math.PI), this.flatten(t, p[2])), k); return; }
      case 'ARC': { const p = e.point(10), r = e.num(40), a = e.num(50) * RAD; let s = (e.num(51, 360) * RAD - a) % (2 * Math.PI); if (s <= 1e-10) s += 2 * Math.PI; if (r > 0) this.stroke(on, mapped(arc(p[0], p[1], r, r, 0, a, s), this.flatten(t, p[2])), k); return; }
      case 'ELLIPSE': { const o = e.point(10), a = e.point(11), z = unit(n), b = cross(z, a).map(v => v * e.num(40, 1)), from = e.num(41), to_ = e.num(42, 2 * Math.PI); let s = to_ - from; if (s <= 1e-10) s += 2 * Math.PI; const [ox, oy] = w(o), [ax, ay] = w([o[0] + a[0], o[1] + a[1], o[2] + a[2]]), [bx, by_] = w([o[0] + b[0], o[1] + b[1], o[2] + b[2]]); this.stroke(on, mapped(arc(0, 0, 1, 1, 0, from, s), [ax - ox, ay - oy, bx - ox, by_ - oy, ox, oy]), k); return; }
      case 'POINT': return this.dot(on, w(e.point(10)), k);
      case 'LWPOLYLINE': return this.light(e, on, t, k);
      case 'POLYLINE': return this.heavy(e, on, c, t, k);
      case 'SPLINE': case 'HELIX': { const from = e.type === 'HELIX' ? e.after('AcDbSpline') : 0, s = from ? Object.assign(new Ent('SPLINE'), { c: e.c.slice(from, e.after('AcDbHelix') || undefined), v: e.v.slice(from, e.after('AcDbHelix') || undefined) }) : e; const p = this.spline(s, w); if (p.length) this.stroke(on, p, k); return; }
      case 'SOLID': case 'TRACE': { const p = [10, 11, 13, 12].filter(q => e.has(q)).map(q => e.point(q)), m = this.flatten(t, p[0]?.[2] ?? 0); if (p.length < 3) return; const q = mapped(poly(p.flatMap(v => [v[0], v[1]]), true), m); this.shown++; on.fill(q, k.color, false); on.line(q, k.color); return; }
      case '3DFACE': { const p = [10, 11, 12, 13].map(q => e.has(q) ? e.point(q) : e.point(12)), f = e.num(70), q: Path = []; this.faces++; p.forEach((a, i) => { const b = p[(i + 1) % 4]; if (!(f >> i & 1) && (a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2])) q.push(0, ...w(a), 1, ...w(b)); }); if (q.length) this.stroke(on, q, k); return; }
      case 'TEXT': case 'ATTRIB': return this.text(e, on, t, k, e.type === 'ATTRIB' && !!(e.num(70) & 1));
      case 'ATTDEF': if (!c.depth) this.text(e, on, t, k, false, e.str(2)); else if (e.num(70) & 2) this.text(e, on, t, k, false); return;
      case 'MTEXT': return this.mtext(e, on, t, c, k);
      case 'INSERT': return this.insert(e, on, c, t, k);
      case 'DIMENSION': case 'ARC_DIMENSION': case 'LARGE_RADIAL_DIMENSION': case 'ACAD_TABLE': { const b = this.d.blocks.get(e.str(2).toLowerCase()); if (!b?.ents.length) return e.type === 'DIMENSION' ? this.measure(e, on, t, k) : this.miss(e.type); let q = c.t; if (e.type === 'ACAD_TABLE') { const p = e.point(10), d = e.has(11) ? e.point(11) : [1, 0, 0], a = Math.atan2(d[1], d[0]); q = by(c.t, by([Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 1, ...p], [1, 0, 0, 0, 1, 0, 0, 0, 1, -b.base[0], -b.base[1], -b.base[2]])); } else if (e.has(12)) { const p = e.point(12); if (p[0] || p[1] || p[2]) q = by(c.t, [1, 0, 0, 0, 1, 0, 0, 0, 1, ...p]); } return this.block(b, on, { ...c, t: q }, k); }
      case 'HATCH': case 'MPOLYGON': return this.hatch(e, on, t, k);
      case 'LEADER': { const p = e.points(10); if (p.length < 2) return; this.stroke(on, e.num(72) ? through(p, w) : poly(p.flatMap(v => w(v))), k); if (e.num(71, 1)) { const s = this.dim(e.str(3), 41, '$DIMASZ', .18) * (this.dim(e.str(3), 40, '$DIMSCALE', 1) || 1); this.arrow(on, w(p[0]), w(p[1]), s * size(this.flatten(c.t)), k.color); } return; }
      case 'MULTILEADER': case 'MLEADER': return this.multi(e, on, c, k);
      case 'MLINE': return this.mline(e, on, w, k);
      case 'RAY': case 'XLINE': { const a = e.point(10), d = e.point(11), l = Math.max(this.span, 1000, Math.hypot(...a)) * 1e3, q = (s: number) => w([a[0] + d[0] * s, a[1] + d[1] * s, a[2] + d[2] * s]); this.endless.push([on, e.type === 'RAY' ? q(0) : q(-l), q(l), k]); return; }
      case 'TOLERANCE': return this.tolerance(e, on, t, k);
      case 'IMAGE': case 'WIPEOUT': return this.image(e, on, c, k);
      case 'MESH': return this.mesh(e, on, w, k);
      case 'VIEWPORT': case 'OLEFRAME': case 'SEQEND': case 'ACAD_PROXY_OBJECT': case 'LIGHT': case 'SUN': case 'CAMERA': return;
      default: this.miss(e.type);
    }
  }
  endless: [Sheet, [number, number], [number, number], Look][] = [];
  rise(on: Sheet, p: V3[], n: V3, th: number, w: (p: number[]) => [number, number], k: Look) { const u = unit(n), q = p.map(v => v.map((x, i) => x + u[i] * th)); this.stroke(on, [...poly(q.flatMap(v => w(v))), ...p.flatMap((v, i) => [0, ...w(v), 1, ...w(q[i])])], k); }
  dim(style: string, code: number, head: string, d: number) { const s = this.d.dims.get(style.toLowerCase()); return s?.has(code) ? s.num(code) : this.d.head.get(head)?.num(40, d) ?? d; }
  arrow(on: Sheet, a: [number, number], b: [number, number], s: number, color: string) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!(l > 0) || s > l || !(s > 0)) return; const x = (b[0] - a[0]) / l * s, y = (b[1] - a[1]) / l * s; on.fill([0, ...a, 1, a[0] + x - y / 6, a[1] + y + x / 6, 1, a[0] + x + y / 6, a[1] + y - x / 6, 3], color, false); }
  dot(on: Sheet, [x, y]: [number, number], k: Look) {
    this.shown++; const m = this.pd, s = (this.pdsize > 0 ? this.pdsize : (this.span || 100) * .02) / 2 * this.vp, p: Path = []; if (m === 1) return; if (!m || m > 100) { on.line([0, x, y, 1, x, y], k.color, -2); return; }
    const q = m & 7; if (q === 0) p.push(0, x, y, 1, x, y); if (q === 2) p.push(0, x - s, y, 1, x + s, y, 0, x, y - s, 1, x, y + s); if (q === 3) p.push(0, x - s, y - s, 1, x + s, y + s, 0, x - s, y + s, 1, x + s, y - s); if (q === 4) p.push(0, x, y, 1, x, y + s); if (m & 32) arc(x, y, s, s, 0, 0, 2 * Math.PI, p); if (m & 64) poly([x - s, y - s, x + s, y - s, x + s, y + s, x - s, y + s], true, p); on.line(p, k.color);
  }
  light(e: Ent, on: Sheet, t: T3, k: Look) {
    const v: { x: number; y: number; b: number; a: number; e: number }[] = []; let q: typeof v[0] | null = null; const cw = e.num(43); for (let i = 0; i < e.c.length; i++) { const c = e.c[i], n = +e.v[i]; if (c === 10) v.push(q = { x: n, y: 0, b: 0, a: cw, e: cw }); else if (q) { if (c === 20) q.y = n; else if (c === 42) q.b = n; else if (c === 40) q.a = n; else if (c === 41) q.e = n; else if (c === 210) q = null; } } this.trail(on, v, !!(e.num(70) & 1), this.flatten(t, e.num(38)), k);
  }
  /** A run of straight and round pieces, thin or with a width. */
  trail(on: Sheet, v: { x: number; y: number; b: number; a: number; e: number }[], closed: boolean, m: M, k: Look) {
    if (v.length < 2) { if (v.length) this.dot(on, at(m, v[0].x, v[0].y), k); return; } const n = closed ? v.length : v.length - 1, same = v.every((o, i) => i >= n || (Math.abs(o.a - v[0].a) < 1e-9 && Math.abs(o.e - v[0].a) < 1e-9));
    const p: Path = [0, v[0].x, v[0].y]; for (let i = 0; i < n; i++) { const a = v[i], b = v[(i + 1) % v.length]; bulge(a.x, a.y, b.x, b.y, a.b, p); } if (closed) p.push(3);
    if (same) { this.stroke(on, mapped(p, m), k, v[0].a > 0 ? v[0].a * size(m) : 0); return; }
    this.shown++; const f: Path = [], thin: Path = [];
    for (let i = 0; i < n; i++) { const a = v[i], b = v[(i + 1) % v.length], piece = bulge(a.x, a.y, b.x, b.y, a.b, [0, a.x, a.y]); if (!(a.a > 0) && !(a.e > 0)) { for (const z of piece) thin.push(z); continue; } const r = flat(piece, 6)[0]; if (!r) continue; const N = r.length / 2, L: number[] = [], R: number[] = []; for (let j = 0; j < N; j++) { const g = Math.max(0, j - 1) * 2, h = Math.min(N - 1, j + 1) * 2, dx = r[h] - r[g], dy = r[h + 1] - r[g + 1], l = Math.hypot(dx, dy) || 1, w = (a.a + (a.e - a.a) * j / (N - 1)) / 2; L.push(r[j * 2] - dy / l * w, r[j * 2 + 1] + dx / l * w); R.unshift(r[j * 2] + dy / l * w, r[j * 2 + 1] - dx / l * w); } poly([...L, ...R], true, f); }
    if (f.length) on.fill(mapped(f, m), k.color, false); if (thin.length) this.stroke(on, mapped(thin, m), k);
  }
  heavy(e: Ent, on: Sheet, c: Ctx, t: T3, k: Look) {
    const f = e.num(70), w = this.put(c.t);
    if (f & 64) { const pts: V3[] = [], q: Path = []; this.faces += e.sub.length; for (const v of e.sub) { const g = v.num(70); if (g & 64) pts.push(v.point(10)); else if (g & 128) { const a = [71, 72, 73, 74].map(x => v.num(x)).filter(x => x); a.forEach((x, i) => { const A = pts[Math.abs(x) - 1], B = pts[Math.abs(a[(i + 1) % a.length]) - 1]; if (x > 0 && A && B) q.push(0, ...w(A), 1, ...w(B)); }); } } if (q.length) this.stroke(on, q, k); return; }
    if (f & 16) { const M_ = f & 4 && e.num(73) ? e.num(73) : e.num(71), N = f & 4 && e.num(74) ? e.num(74) : e.num(72), p = e.sub.filter(v => !(f & 4) || !(v.num(70) & 16)).map(v => v.point(10)), q: Path = []; if (M_ * N > p.length || M_ < 1 || N < 1) return this.miss('POLYLINE'); this.faces += M_ * N; for (let i = 0; i < M_; i++) for (let j = 0; j < N; j++) { if (j + 1 < N || f & 32) q.push(0, ...w(p[i * N + j]), 1, ...w(p[i * N + (j + 1) % N])); if (i + 1 < M_ || f & 1) q.push(0, ...w(p[i * N + j]), 1, ...w(p[(i + 1) % M_ * N + j])); } this.stroke(on, q, k); return; }
    const vs = e.sub.filter(v => !(v.num(70) & 16)); if (f & 8) { const p = vs.map(v => v.point(10)); if (p.length > 1) this.stroke(on, poly(p.flatMap(v => w(v)), !!(f & 1)), k); return; }
    const da = e.num(40), de = e.num(41); this.trail(on, vs.map(v => ({ x: v.num(10), y: v.num(20), b: v.num(42), a: v.num(40, da), e: v.num(41, de) })), !!(f & 1), this.flatten(t, e.num(30)), k);
  }
  spline(e: Ent, w: (p: number[]) => [number, number]): Path { const c = e.points(10), deg = e.num(71, 3), closed = !!(e.num(70) & 1); if (c.length > 1) return curve(nurbs(deg, e.all(40).map(Number), c, e.has(41) ? e.all(41).map(Number) : undefined), w); const f = e.points(11); return f.length > 1 ? through(f, w, closed) : []; }
  text(e: Ent, on: Sheet, t: T3, k: Look, hidden: boolean, tag?: string) {
    if (hidden) return; const st = this.face(e.str(7, 'STANDARD')), h = e.num(40) || st.height || 1, s = tag ?? e.str(1), v = e.num(e.type === 'TEXT' ? 73 : 74), H = e.num(72), p = e.point(10), q = e.has(11) ? e.point(11) : p, ref = H || v ? q : p, g = e.num(71), wf = e.num(41, st.wf) || 1, ob = Math.tan(Math.max(-85, Math.min(85, e.num(51, st.oblique))) * RAD); if (!s.trim()) return; this.shown++;
    let rot = e.num(50) * RAD, kx = h * wf, hh = h; const base = this.flatten(t, p[2]), full = width(plain(s), st.f) || 1; let x = ref[0], y = ref[1];
    if (H === 3 || H === 5) { x = p[0]; y = p[1]; const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d > 0) { rot = Math.atan2(q[1] - p[1], q[0] - p[0]); kx = d / full; if (H === 3) hh = kx / wf; } }
    let dx = H === 1 || H === 4 ? -full * kx / 2 : H === 2 ? -full * kx : 0, dy = H === 4 || v === 2 ? -hh / 2 : v === 3 ? -hh : v === 1 ? hh * .3 : 0; const fx = g & 2 ? -1 : 1, fy = g & 4 ? -1 : 1; dx *= fx; dy *= fy;
    line(on, s, mul(base, mul(mul(move(x, y), turn(rot)), [kx * fx, 0, ob * hh * fy, hh * fy, dx, dy])), st.f, k.color);
  }
  mtext(e: Ent, on: Sheet, t: T3, c: Ctx, k: Look) {
    const st = this.face(e.str(7, 'STANDARD')), s = e.all(3).join('') + e.str(1), p = e.point(10); const a = e.num(50) * RAD, cut = e.c.indexOf(101); let m: M; this.shown++;
    if (e.has(11) && (e.num(11) || e.num(21) || e.num(31)) && e.c.lastIndexOf(11) < (cut < 0 ? 1e9 : cut) && !(e.has(50) && e.c.lastIndexOf(50, cut < 0 ? undefined : cut) > e.c.indexOf(11))) { const x = unit(e.point(11)), z = unit(normal(e)), y = cross(z, x), w = this.put(c.t), o = w(p), X = w([p[0] + x[0], p[1] + x[1], p[2] + x[2]]), Y = w([p[0] + y[0], p[1] + y[1], p[2] + y[2]]); m = [X[0] - o[0], X[1] - o[1], Y[0] - o[0], Y[1] - o[1], ...o]; }
    else { const w = this.put(c.t)(p), f = this.flatten(t); m = mul([f[0], f[1], f[2], f[3], ...w], turn(a)); }
    const fill = e.num(90), back = fill & 1 && !(fill & 2) ? e.has(421) ? rgbOf(e.num(421)) : this.aci(e.num(63, 7)) : fill & 2 ? this.dark ? DARK : PAPER : undefined; let columns; if (e.num(75) && e.num(76) > 1) { const hs = e.c.map((c, i) => c === 50 && i > e.c.indexOf(76) ? +e.v[i] : 0).filter(x => x > 0); columns = { width: e.num(48), gap: e.num(49), heights: hs.length ? hs : [e.num(46)] }; }
    if (cut > 0 && !columns) { const i = e.c.indexOf(71, cut), n = e.num(72, 0, cut); if (i > 0 && +e.v[i] > 0 && n > 1) columns = { width: e.num(44, 0, cut), gap: e.num(45, 0, cut), heights: e.num(74, 0, cut) ? e.c.map((c, j) => c === 46 && j > cut ? +e.v[j] : 0).filter(x => x > 0) : [e.num(46, 0, cut) || e.num(43, 0, cut)] }; }
    paragraph(on, s, m, { height: e.num(40) || st.height || 1, width: e.num(41), attach: Math.max(1, Math.min(9, e.num(71, 1))), face: st.f, wf: st.wf, oblique: st.oblique, color: k.color, spacing: e.num(44, 1, 0) > 4 ? 1 : e.num(44, 1), exact: e.num(73) === 2, back, columns: columns?.heights.length && columns.width > 0 ? columns : undefined, aci: this.aci });
  }
  insert(e: Ent, on: Sheet, c: Ctx, t: T3, k: Look) {
    const b = this.d.blocks.get(e.str(2).toLowerCase()); if (b) {
      if (b.flags & 4 && !b.ents.length) this.miss('XREF');
      const clip = this.clipOf(e);
      for (const m of placements(e, b, t, this)) {
        if (clip) { const s = new Sheet(on.root); this.block(b, s, { ...c, t: m }, k); on.clip(mapped(clip, this.flatten(m)), s); }
        else this.block(b, on, { ...c, t: m }, k);
      }
    } this.all(e.sub.filter(x => x.type === 'ATTRIB'), on, { ...c, layer: k.layer, color: k.color });
  }
  /** XCLIP: found through the insert's own dictionary. */
  clipOf(e: Ent): Path | null {
    const i = e.c.findIndex((c, i) => c === 102 && e.v[i] === '{ACAD_XDICTIONARY'); if (i < 0) return null; const o = this.d.objects, key = (h: string, n: string) => { const d = o.get(h.toUpperCase()); if (d?.type !== 'DICTIONARY') return ''; const j = d.c.findIndex((c, q) => c === 3 && String(d.v[q]).trim() === n); return j < 0 ? '' : String(d.v[j + 1]); }, f = o.get(key(key(String(e.v[i + 1]), 'ACAD_FILTER'), 'SPATIAL').toUpperCase()); if (f?.type !== 'SPATIAL_FILTER' || f.num(71, 1) === 0) return null;
    const p = f.points(10), q = p.length === 2 ? [p[0][0], p[0][1], p[1][0], p[0][1], p[1][0], p[1][1], p[0][0], p[1][1]] : p.flatMap(v => [v[0], v[1]]), m = f.all(40).map(Number).slice(-24); if (q.length < 6 || m.length < 24) return null;
    // The outline is kept in the clip's own plane: back through that plane, then through the block's inverse.
    const r = (o: number): T3 => [m[o], m[o + 4], m[o + 8], m[o + 1], m[o + 5], m[o + 9], m[o + 2], m[o + 6], m[o + 10], m[o + 3], m[o + 7], m[o + 11]], blk = r(0), cl = r(12), F = this.flatten(cl), d = F[0] * F[3] - F[1] * F[2]; if (!d) return null; const back: M = [F[3] / d, -F[1] / d, -F[2] / d, F[0] / d, (F[2] * F[5] - F[3] * F[4]) / d, (F[1] * F[4] - F[0] * F[5]) / d]; return mapped(mapped(poly(q, true), back), this.flatten(blk));
  }
  block(b: Block, on: Sheet, c: Ctx, k: Look) { if (c.depth > 24 || c.path.includes(b)) return; this.all(b.ents, on, { t: c.t, color: k.color, layer: k.layer, ltype: k.ltype, lw: k.lw, depth: c.depth + 1, path: [...c.path, b] }); }
  /** A dimension whose picture was not saved: its lines and number, plainly. */
  measure(e: Ent, on: Sheet, t: T3, k: Look) {
    const kind = e.num(70) & 7, m = this.flatten(t), P = (c: number) => { const p = e.point(c); return [p[0], p[1]] as [number, number]; }, s = this.dim(e.str(3), 40, '$DIMSCALE', 1) || 1, th = this.dim(e.str(3), 140, '$DIMTXT', .18) * s, as = this.dim(e.str(3), 41, '$DIMASZ', .18) * s; if (!e.has(10) || kind > 4 || kind === 2) return this.miss(e.type); const d = P(10); let a: [number, number], b: [number, number]; const extra: Path = [];
    if (kind < 2) { const p = P(13), q = P(14), ang = kind === 1 ? Math.atan2(q[1] - p[1], q[0] - p[0]) : e.num(50) * RAD, u = [Math.cos(ang), Math.sin(ang)], f = (z: number[]): [number, number] => { const g = (z[0] - d[0]) * u[0] + (z[1] - d[1]) * u[1]; return [d[0] + u[0] * g, d[1] + u[1] * g]; }; a = f(p); b = f(q); extra.push(0, ...p, 1, ...a, 0, ...q, 1, ...b); } else { a = d; b = P(15); }
    this.stroke(on, mapped([0, ...a, 1, ...b, ...extra], m), k); this.arrow(on, at(m, ...a), at(m, ...b), as * size(m), k.color); this.arrow(on, at(m, ...b), at(m, ...a), as * size(m), k.color);
    const l = e.num(42, -1) > 0 ? e.num(42) : Math.hypot(a[0] - b[0], a[1] - b[1]), n = `${kind === 4 ? 'R' : kind === 3 ? '%%c' : ''}${+l.toFixed(Math.max(0, Math.min(8, this.dim(e.str(3), 271, '$DIMDEC', 2))))}`, own = e.str(1).trim(), txt = own && own !== '<>' ? own.replace('<>', n) : n; let r = Math.atan2(b[1] - a[1], b[0] - a[0]); if (Math.cos(r) < -1e-6) r += Math.PI; const o = e.has(11) ? P(11) : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; paragraph(on, txt, mul(m, mul(move(o[0], o[1]), turn(r))), { height: th, width: 0, attach: 5, face: { font: null }, wf: 1, oblique: 0, color: k.color, spacing: 1, aci: this.aci });
  }
  hatch(e: Ent, on: Sheet, t: T3, k: Look) {
    const m = this.flatten(t, e.num(30)), p: Path = []; let i = e.c.indexOf(91) + 1; const n = Math.min(100000, e.num(91)), C = e.c, V = e.v.map(Number); if (!n) return; this.shown++;
    const next = (c: number, lim = 6) => { for (let j = i; j < Math.min(C.length, i + lim); j++) if (C[j] === c) { i = j + 1; return V[j]; } return NaN; };
    for (let l = 0; l < n && i < C.length; l++) {
      while (i < C.length && C[i] !== 92) i++; const flag = V[i++], q: Path = [];
      if (flag & 2) { const has = next(72), closed = next(73), cnt = Math.min(1e6, next(93)); const v: number[][] = []; for (let j = 0; j < cnt && i < C.length; j++) { const x = next(10), y = next(20); v.push([x, y, C[i] === 42 ? V[i++] : 0]); } if (v.length > 1) { q.push(0, v[0][0], v[0][1]); v.forEach((a, j) => { const b = v[(j + 1) % v.length]; if (j < v.length - 1 || closed || a[2]) bulge(a[0], a[1], b[0], b[1], has ? a[2] : 0, q); }); q.push(3); } }
      else {
        const cnt = Math.min(1e6, next(93)); for (let j = 0; j < cnt && i < C.length; j++) {
          const kind = next(72, 200), go = q.length > 0; if (Number.isNaN(kind)) break;
          if (kind === 1) { const a = [next(10), next(20), next(11), next(21)]; q.push(go ? 1 : 0, a[0], a[1], 1, a[2], a[3]); }
          else if (kind === 2 || kind === 3) { const cx = next(10), cy = next(20); let rx: number, ry: number, rot = 0; if (kind === 2) rx = ry = next(40); else { const ax = next(11), ay = next(21); rx = Math.hypot(ax, ay); ry = rx * next(40); rot = Math.atan2(ay, ax); } const a = next(50) * RAD, b = next(51) * RAD, ccw = next(73); let s = b - a; if (Math.abs(s) > 2 * Math.PI) s = Math.sign(s) * 2 * Math.PI; arc(cx, cy, rx, ry, rot, ccw ? a : -a, ccw ? s : -s, q, go); }
          else if (kind === 4) { const deg = next(94), rat = next(73), per = next(74), nk = Math.min(1e6, next(95)), nc = Math.min(1e6, next(96)), kn: number[] = [], pt: number[][] = [], wt: number[] = []; void per; for (let z = 0; z < nk; z++) kn.push(next(40)); for (let z = 0; z < nc; z++) { pt.push([next(10), next(20)]); if (rat && C[i] === 42) wt.push(V[i++]); } const g = curve(nurbs(deg, kn, pt, wt.length === pt.length ? wt : undefined), x => [x[0], x[1]], [], go); for (const x of g) q.push(x); }
        } if (q.length) q.push(3);
      }
      for (const x of q) p.push(x);
    }
    if (p.some(x => !Number.isFinite(x))) return this.miss('HATCH'); const r = mapped(p, m), clear = e.has(440) && e.num(440) >> 24 === 2 ? (e.num(440) & 255) / 255 : 1;
    if (e.num(450)) { const cs = e.all(421).map(Number); const a = cs[0] ?? 0x808080, b = cs[1] ?? a; return this.gradient(on, r, a, b, e.num(460), e.str(470), clear); } if (e.num(70) || e.str(2).toUpperCase() === 'SOLID') { on.fill(r, k.color, true, clear); return; }
    const fam: Family[] = []; let f: Family | null = null; i = e.c.indexOf(78); if (i > 0) for (; i < C.length; i++) { const c = C[i], v = V[i]; if (c === 53) fam.push(f = { angle: v * RAD, x: 0, y: 0, dx: 0, dy: 0, dash: [] }); else if (f) { if (c === 43) f.x = v; else if (c === 44) f.y = v; else if (c === 45) f.dx = v; else if (c === 46) f.dy = v; else if (c === 49) f.dash.push(v); else if (c === 98 || c === 47) break; } }
    if (!fam.length) { on.line(r, k.color); return this.miss('HATCH pattern'); } const s = new Sheet(on.root); if (hatch(s, p, fam, k.color, this.budget)) for (const o of s.items) { if ('line' in o) on.line(mapped(o.line, m), k.color); } else on.fill(r, k.color, true, .35);
  }
  gradient(on: Sheet, r: Path, a: number, b: number, angle: number, kind: string, alpha: number) {
    const c = new Sheet(); c.line(r, ''); const { x, y, r: X, b: Y } = c.box, s = new Sheet(on.root), N = 48, cx = (x + X) / 2, cy = (y + Y) / 2, R = Math.hypot(X - x, Y - y) / 2 * 1.01, mix = (t: number) => { const q = (n: number) => (a >> n & 255) + ((b >> n & 255) - (a >> n & 255)) * t; return `#${[16, 8, 0].map(n => Math.round(q(n)).toString(16).padStart(2, '0')).join('')}`; }, name = kind.toUpperCase(), swap = name.startsWith('INV'), T = (t: number) => mix(swap ? 1 - t : t);
    if (/SPHER|CURV/.test(name)) { s.fill([0, x, y, 1, X, y, 1, X, Y, 1, x, Y, 3], T(0)); for (let i = 1; i <= N; i++) { const q = R * (1 - i / (N + 1)); s.fill(arc(cx, cy, q, q, 0, 0, 2 * Math.PI), T(i / N)); } } else { const m = mul(move(cx, cy), turn(angle)); for (let i = 0; i < N; i++) { const t = i / (N - 1), u = -R + 2 * R * i / N; s.fill(mapped([0, u, -R, 1, u + 2 * R / N * 1.6, -R, 1, u + 2 * R / N * 1.6, R, 1, u, R, 3], m), T(/CYL/.test(name) ? 1 - Math.abs(2 * t - 1) : t), true); } } void alpha; on.clip(r, s);
  }
  multi(e: Ent, on: Sheet, c: Ctx, k: Look) {
    const w = this.put(c.t), z = size(this.flatten(c.t)); let mode = 0, last: V3 | null = null, dog: V3 | null = null, len = 0, lines: V3[][] = [], cur: V3[] = []; const ctx = new Ent('C'), out: V3[][] = []; let where = 0;
    for (let i = 0; i < e.c.length; i++) { const q = e.c[i], v = e.v[i]; if (q >= 300 && q < 310 && typeof v === 'string' && /\{\s*$/.test(v)) { mode = /CONTEXT/.test(v) ? 1 : /LEADER_LINE/.test(v) ? 3 : 2; if (mode === 2) { last = dog = null; lines = []; } if (mode === 3) cur = []; continue; } if (q >= 301 && q < 310 && String(v).trim() === '}') { if (mode === 3) { lines.push(cur); mode = 2; } else if (mode === 2) { for (const l of lines) out.push([...l, ...(last ? [last, ...(dog && len ? [[last[0] + dog[0] * len, last[1] + dog[1] * len, last[2]] as V3] : [])] : [])]); if (!lines.length && last) out.push([last]); mode = 1; } else if (mode === 1) { mode = 0; where = i; } continue; }
      if (mode === 1) { ctx.c.push(q); ctx.v.push(v); } else if (q === 10 || q === 11) { const p: V3 = [+v, +e.v[i + 1], +e.v[i + 2] || 0]; if (mode === 3 && q === 10) cur.push(p); else if (mode === 2) q === 10 ? last = p : dog = p; } else if (mode === 2 && q === 40) len = +v; }
    const kind = e.num(170, 1, where), s = ctx.num(140) * z; if (kind) for (const p of out) { if (p.length < 2) continue; this.stroke(on, kind === 2 ? through(p, w) : poly(p.flatMap(v => w(v))), k); this.arrow(on, w(p[0]), w(p[1]), s, k.color); }
    if (ctx.num(290) && ctx.has(304)) { const p = ctx.point(12), d = ctx.has(13) ? ctx.point(13) : [1, 0, 0], o = w(p), a = w([p[0] + d[0], p[1] + d[1], p[2] + d[2]]), st = this.face(`#${ctx.str(340)}`), ux = a[0] - o[0], uy = a[1] - o[1], mirror = c.t[0] * c.t[4] - c.t[1] * c.t[3] < 0 ? -1 : 1; this.shown++; const tc = ctx.num(90); paragraph(on, ctx.str(304), [ux, uy, -uy * mirror, ux * mirror, ...o], { height: ctx.num(41) || 1, width: ctx.num(43), attach: Math.max(1, Math.min(3, ctx.num(171, 1))), face: st.f, wf: st.wf, oblique: 0, color: tc >>> 24 === 0xc3 ? this.aci(tc & 255) : tc >>> 24 === 0xc2 ? rgbOf(tc & 0xffffff) : k.color, spacing: ctx.num(45, 1) || 1, aci: this.aci }); }
    else if (ctx.num(296)) { const name = this.d.records.get(ctx.str(341).toUpperCase()), b = name ? this.d.blocks.get(name) : undefined, q = ctx.all(47).map(Number); if (!b || q.length < 16) return this.miss('MULTILEADER'); this.block(b, on, { ...c, t: by(c.t, [q[0], q[4], q[8], q[1], q[5], q[9], q[2], q[6], q[10], q[3], q[7], q[11]]) }, k); const tags = b.ents.filter(x => x.type === 'ATTDEF'), vals = e.c.map((x, i) => x === 302 && i > where ? String(e.v[i]) : null).filter(x => x !== null); tags.forEach((a, i) => { if (vals[i]) { const o = new Ent('ATTRIB'); o.c = a.c.slice(); o.v = a.v.slice(); const j = o.c.indexOf(1); if (j >= 0) o.v[j] = vals[i]!; this.text(o, on, by(c.t, [q[0], q[4], q[8], q[1], q[5], q[9], q[2], q[6], q[10], q[3], q[7], q[11]]), k, false); } }); }
  }
  mline(e: Ent, on: Sheet, w: (p: number[]) => [number, number], k: Look) {
    const n = e.num(73); if (n < 1 || n > 32) return; const v: { p: V3; m: V3; o: number[] }[] = []; let cur: typeof v[0] | null = null, first = false; const N = e.c.length; for (let i = 0; i < N; i++) { const c = e.c[i], x = +e.v[i]; if (c === 11) v.push(cur = { p: [x, +e.v[i + 1] || 0, +e.v[i + 2] || 0], m: [0, 0, 0], o: [] }); else if (cur) { if (c === 13) cur.m = [x, +e.v[i + 1] || 0, +e.v[i + 2] || 0]; else if (c === 74) first = x > 0; else if (c === 41 && first) { cur.o.push(x); first = false; } } }
    const closed = !!(e.num(71) & 2), style = [...this.d.objects.values()].find(o => o.type === 'MLINESTYLE' && o.str(5).toUpperCase() === e.str(340).toUpperCase()), cs = style ? style.c.reduce<number[]>((a, c, i) => { if (c === 49) a.push(256); else if (c === 62 && a.length) a[a.length - 1] = +style.v[i]; return a; }, []) : [];
    for (let j = 0; j < n; j++) { const pts = v.filter(q => q.o[j] !== undefined).map(q => w(q.p.map((x, i) => x + q.m[i] * q.o[j]))); if (pts.length > 1) this.stroke(on, poly(pts.flat(), closed), { ...k, color: cs[j] && cs[j] !== 256 ? this.aci(cs[j]) : k.color }); }
  }
  tolerance(e: Ent, on: Sheet, t: T3, k: Look) {
    const G: Record<string, string> = { a: '\u2220', b: '\u27c2', c: '\u23e5', d: '\u2313', e: '\u25cb', f: '\u2225', g: '\u232d', h: '\u2197', i: '\u232f', j: '\u2316', k: '\u2312', l: '\u24c1', m: '\u24c2', n: '\u2300', p: '\u24c5', r: '\u25ce', s: '\u24c8', t: '\u2330', u: '\u23e4' }, h = this.dim(e.str(3), 140, '$DIMTXT', .18) * (this.dim(e.str(3), 40, '$DIMSCALE', 1) || 1), d = e.has(11) ? e.point(11) : [1, 0, 0], p = e.point(10), m = mul(this.flatten(t, p[2]), mul(move(p[0], p[1]), turn(Math.atan2(d[1], d[0])))); this.shown++;
    e.str(1).split(/\^J|\n/).forEach((r, i) => { let x = 0; const y = -i * h * 2; for (const cell of r.split('%%v')) { const s = plain(cell.replace(/\{\\Fgdt[^;]*;([^}]*)\}/gi, (_, q: string) => [...q].map(c => G[c.toLowerCase()] ?? c).join('')).replace(/[{}]/g, '')); if (!s) continue; const w = width(s, { font: null }) * h, W = Math.max(w + h, 2 * h); write(on, s, mul(m, [h, 0, 0, h, x + (W - w) / 2, y - h / 2]), { font: null }, k.color); on.line(mapped(poly([x, y - h, x + W, y - h, x + W, y + h, x, y + h], true), m), k.color); x += W; } });
  }
  image(e: Ent, on: Sheet, c: Ctx, k: Look) {
    const w = this.put(c.t), o = e.point(10), u = e.point(11), v = e.point(12), W = e.num(13), H = e.num(23), P = (x: number, y: number) => w([o[0] + u[0] * x + v[0] * y, o[1] + u[1] * x + v[1] * y, o[2] + u[2] * x + v[2] * y]), q = e.points(14), box = q.length === 2 ? [[q[0][0], q[0][1]], [q[1][0], q[0][1]], [q[1][0], q[1][1]], [q[0][0], q[1][1]]] : q, edge = poly((box.length > 2 ? box : [[-.5, -.5], [W - .5, -.5], [W - .5, H - .5], [-.5, H - .5]]).flatMap(p => P(p[0] + .5, H - p[1] - .5)), true); this.shown++;
    if (e.type === 'WIPEOUT') { on.fill(edge, this.dark ? DARK : PAPER); return; } const a = P(0, 0), b = P(W, 0), d = P(0, H), src = this.pictures.get(e.str(340).toUpperCase()); if (!src) { on.line(edge, k.color); return this.miss('IMAGE'); }
    const s = new Sheet(on.root); s.image(src, [b[0] - a[0], b[1] - a[1], d[0] - a[0], d[1] - a[1], a[0], a[1]]); on.clip(edge, s);
  }
  mesh(e: Ent, on: Sheet, w: (p: number[]) => [number, number], k: Look) { const p = e.points(10), f = e.c.indexOf(93), n = e.num(93), q: Path = []; let i = f + 1; this.faces += n; const end = i + n; while (i < end && i < e.c.length) { const m = +e.v[i++]; const a: V3[] = []; for (let j = 0; j < m && i < e.c.length; j++) { const v = p[+e.v[i++]]; if (v) a.push(v); } if (a.length > 1) q.push(...poly(a.flatMap(v => w(v)), true)); } if (q.length) this.stroke(on, q, k); }
  /** Endless lines end where everything else does. */
  finish() {
    for (const [on, a, b, k] of this.endless) {
      let { x, y, r, b: t } = on.box; if (!(r >= x)) { x = Math.min(a[0], b[0]); r = Math.max(a[0], b[0]); y = Math.min(a[1], b[1]); t = Math.max(a[1], b[1]); } const m = Math.max(r - x, t - y) * .02, dx = b[0] - a[0], dy = b[1] - a[1]; let s = 0, e = 1;
      for (const [d, lo, hi, o] of [[dx, x - m, r + m, a[0]], [dy, y - m, t + m, a[1]]]) { if (Math.abs(d) < 1e-300) { if (o < lo || o > hi) e = -1; continue; } const u = (lo - o) / d, v = (hi - o) / d; s = Math.max(s, Math.min(u, v)); e = Math.min(e, Math.max(u, v)); }
      if (e > s) this.stroke(on, [0, a[0] + dx * s, a[1] + dy * s, 1, a[0] + dx * e, a[1] + dy * e], k);
    } this.endless = [];
  }
}

const ctx0 = (t: T3, dark: boolean): Ctx => ({ t, color: dark ? '#ffffff' : '#000000', layer: '0', ltype: '', lw: -3, depth: 0, path: [] });

/** The model as a solid thing, when it is made of faces. */
function solid(d: Doc, D: Drawer): { meshes: Mesh[]; deep: boolean } | null {
  const by_ = new Map<string, number[]>(), budget = { count: 0 }; let n = 0, lo = Infinity, hi = -Infinity, ox = 0, oy = 0, oz = 0, first = true;
  const face_ = (c: string, p: V3[]) => { if (n + 3 * (p.length - 2) > 6e6) throw new Error('This drawing is too big to show.'); let a = by_.get(c); if (!a) by_.set(c, a = []); for (let i = 1; i + 1 < p.length; i++) for (const v of [p[0], p[i], p[i + 1]]) { if (first) { [ox, oy, oz] = v; first = false; } a.push(v[0] - ox, v[1] - oy, v[2] - oz); if (v[2] < lo) lo = v[2]; if (v[2] > hi) hi = v[2]; n++; } };
  const go = (ents: Ent[], c: Ctx) => { for (const e of ents) { if (++budget.count > 3e6) throw new Error('This drawing is too big to show.'); if (D.hidden(e, c)) continue; const k = D.look(e, c), T = (p: V3) => to(c.t, p);
    if (e.type === '3DFACE') { const p = [10, 11, 12, 13].filter(q => e.has(q)).map(q => T(e.point(q))); face_(k.color, p); }
    else if (e.type === 'POLYLINE' && e.num(70) & 64) { const v: V3[] = []; for (const s of e.sub) { const g = s.num(70); if (g & 64) v.push(T(s.point(10))); else if (g & 128) { const p = [71, 72, 73, 74].map(q => v[Math.abs(s.num(q)) - 1]).filter(Boolean); if (p.length > 2) face_(s.has(62) && s.num(62) < 256 ? D.aci(s.num(62)) : k.color, p); } } }
    else if (e.type === 'POLYLINE' && e.num(70) & 16) { const f = e.num(70), M_ = f & 4 && e.num(73) || e.num(71), N = f & 4 && e.num(74) || e.num(72), p = e.sub.filter(v => !(f & 4) || !(v.num(70) & 16)).map(v => T(v.point(10))); if (M_ > 0 && N > 0 && M_ * N <= p.length) for (let i = 0; i < M_ - (f & 1 ? 0 : 1); i++) for (let j = 0; j < N - (f & 32 ? 0 : 1); j++) { const a = (i + 1) % M_, b = (j + 1) % N; face_(k.color, [p[i * N + j], p[i * N + b], p[a * N + b], p[a * N + j]]); } }
    else if (e.type === 'MESH') { const p = e.points(10).map(T), f = e.c.indexOf(93), end = f + 1 + e.num(93); let i = f + 1; while (f > 0 && i < end && i < e.c.length) { const m = +e.v[i++]; const a: V3[] = []; for (let j = 0; j < m && i < e.c.length; j++) { const v = p[+e.v[i++]]; if (v) a.push(v); } if (a.length > 2) face_(k.color, a); } }
    else if (e.type === 'INSERT' && c.depth < 24) {
      const b = d.blocks.get(e.str(2).toLowerCase()); if (!b || c.path.includes(b)) continue;
      const path = [...c.path, b];
      for (const t of placements(e, b, by(c.t, plane(normal(e))), budget)) {
        go(b.ents, { ...c, t, color: k.color, layer: k.layer, depth: c.depth + 1, path });
      }
    }
  } };
  go(d.model, ctx0(I3, true)); if (!n || !(hi - lo > 1e-9)) return null; const c = (s: string): [number, number, number] => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16) / 255) as [number, number, number];
  return { deep: true, meshes: [...by_].map(([k, p]) => ({ positions: new Float32Array(p), color: k === '#ffffff' ? [.82, .83, .85] : c(k) })) };
}

export async function dxf(b: Bytes, input: Input): Promise<Opened> {
  patience.dashes = 400000; const d = read(b), pics = new Map<string, string>(); for (const o of d.objects.values()) if (o.type === 'IMAGEDEF') { const p = await picture(input, o.str(1)); if (p) pics.set(o.str(5).toUpperCase(), p); }
  const pages: (Page & { x: number; y: number; page?: string })[] = [], D = new Drawer(d, true, input, pics); const later = new Map<number, () => Page>();
  if (d.model.length) { const s = new Sheet(); D.all(d.model, s, ctx0(I3, true)); D.finish(); if (!s.empty) pages.push({ ...s.page({ name: 'Model' }), x: 0, y: 0 }); }
  for (const l of sheets(d)) { const i = pages.length; let first: Page; try { if (!l.box && !pages.length || !l.box) { first = layout(d, l, input, pics); if (!first.svg) continue; } else first = { w: 1600 * l.box.w / Math.max(l.box.w, l.box.h), h: 1600 * l.box.h / Math.max(l.box.w, l.box.h), name: l.name }; } catch { continue; } if (first.svg === undefined) later.set(i, () => layout(d, l, input, pics)); pages.push({ ...first, x: 0, y: 0 }); }
  const f = D.faces > 0 ? solid(d, D) : null; if (!pages.length && !f) throw new Error('This drawing is empty.'); if (pages.length > 1) for (const p of pages) p.page = p.name; else if (pages.length) delete pages[0].name;
  if (pages.length && !pages[0].svg) { const p = later.get(0)!(); Object.assign(pages[0], p); }
  const gone = [...D.missed].filter(([k]) => NAMES[k]).map(([k, n]) => `${n} ${NAMES[k][n === 1 ? 0 : 1]}`).join(', '), year = VERSION[d.version], units = UNITS[d.head.get('$INSUNITS')?.num(70) ?? 0], facts = { 'Saved for': year && `AutoCAD ${year}`, Layers: d.layers.size > 1 ? d.layers.size : undefined, Units: units, 'Not shown': gone || undefined };
  const flatView = pages.length ? { ...canvas([]), boards: pages } : null, page = (i: number) => later.get(i)?.() ?? pages[i];
  if (f && (!flatView || D.faces > (D.shown - D.faces) * .5)) { const view = { kind: 'mesh' as const, meshes: f.meshes, up: 'z' as const }; return { view, facts, also: flatView ? [{ name: 'Drawing', view: flatView }] : undefined, page }; }
  if (!flatView) throw new Error('This drawing is empty.'); return { view: flatView, facts, page, also: f ? [{ name: '3D', view: { kind: 'mesh', meshes: f.meshes, up: 'z' } }] : undefined };
}
const NAMES: Record<string, [string, string]> = { '3DSOLID': ['solid', 'solids'], REGION: ['region', 'regions'], BODY: ['solid', 'solids'], SURFACE: ['surface', 'surfaces'], EXTRUDEDSURFACE: ['surface', 'surfaces'], LOFTEDSURFACE: ['surface', 'surfaces'], REVOLVEDSURFACE: ['surface', 'surfaces'], SWEPTSURFACE: ['surface', 'surfaces'], PLANESURFACE: ['surface', 'surfaces'], IMAGE: ['picture kept in another file', 'pictures kept in other files'], XREF: ['linked drawing', 'linked drawings'], DIMENSION: ['dimension', 'dimensions'], ACAD_PROXY_ENTITY: ['object from an add-on', 'objects from an add-on'], OLE2FRAME: ['embedded document', 'embedded documents'], SHAPE: ['shape', 'shapes'], 'HATCH pattern': ['hatch', 'hatches'], HATCH: ['hatch', 'hatches'] };
const VERSION: Record<string, string> = { AC1004: '9', AC1006: '10', AC1009: '11 and 12', AC1012: '13', AC1014: '14', AC1015: '2000', AC1018: '2004', AC1021: '2007', AC1024: '2010', AC1027: '2013', AC1032: '2018' };
const UNITS: Record<number, string> = {
  1: 'inches', 2: 'feet', 3: 'miles', 4: 'millimetres', 5: 'centimetres', 6: 'metres', 7: 'kilometres',
  8: 'microinches', 9: 'mils', 10: 'yards', 11: 'angstroms', 12: 'nanometres', 13: 'microns', 14: 'decimetres',
  15: 'decametres', 16: 'hectometres', 17: 'gigametres', 18: 'astronomical units', 19: 'light years', 20: 'parsecs',
  21: 'US survey feet', 22: 'US survey inches', 23: 'US survey yards', 24: 'US survey miles',
};

/** The window that shows the paper itself. */
const whole = (e: Ent, i: number) => e.type === 'VIEWPORT' && (e.num(69) === 1 || (e.num(69) === 0 && i < 3 && Math.abs(e.num(12) - e.num(10)) + Math.abs(e.num(22) - e.num(20)) + Math.abs(e.num(45) - e.num(41)) < 1e-6));
interface Lay { name: string; ents: Ent[]; box: { x: number; y: number; w: number; h: number } | null }
/** The paper sheets of a file, in tab order, those with something on them. */
function sheets(d: Doc): Lay[] {
  const out: Lay[] = []; for (const l of [...d.layouts].sort((a, b) => a.num(71, 0, a.after('AcDbLayout')) - b.num(71, 0, b.after('AcDbLayout')))) {
    const i = l.after('AcDbLayout'), name = l.str(1, '', i), hs = l.c.map((c, j) => c === 330 && j > i ? String(l.v[j]).toUpperCase() : '').filter(Boolean), rec = hs.map(h => d.records.get(h)).find(n => n?.startsWith('*')) ?? ''; if (/^model$/i.test(name) || rec.startsWith('*model')) continue;
    const ents = [...(rec === '*paper_space' ? d.paper : []), ...(d.blocks.get(rec)?.ents ?? [])], real = ents.filter((e, i) => !whole(e, i)); if (!real.length || !real.some(e => e.type !== 'VIEWPORT') && !d.model.length) continue;
    let w = l.num(44), h = l.num(45); const inch = l.num(72) === 0, k = inch ? 25.4 : 1, rot = l.num(73), lft = l.num(40), bot = l.num(41); if (rot & 1) [w, h] = [h, w]; const s = l.num(142, 1) / (l.num(143, 1) || 1) || 1; const m = [[lft, bot], [bot, l.num(42)], [l.num(42), l.num(43)], [l.num(43), lft]][rot & 3];
    out.push({ name, ents, box: w > 1 && h > 1 && w < 1e5 && h < 1e5 && l.num(72) < 2 ? { x: -m[0] / k / s, y: -m[1] / k / s, w: w / k / s, h: h / k / s } : null });
  }
  if (!out.length && d.paper.some(e => e.type !== 'VIEWPORT')) out.push({ name: 'Layout', ents: d.paper, box: null }); return out.slice(0, 200);
}
function layout(d: Doc, l: Lay, input: Input, pics: Map<string, string>): Page {
  const s = new Sheet(), P = new Drawer(d, false, input, pics); P.paper = true;
  for (const [i, e] of l.ents.entries()) {
    if (e.type !== 'VIEWPORT' || whole(e, i) || e.num(90) & 0x20000 || P.hidden(Object.assign(new Ent('X'), { c: [], v: [] }), ctx0(I3, false))) continue; const c = e.point(10), w = e.num(40), h = e.num(41), H = e.num(45); if (!(w > 0) || !(h > 0) || !(H > 0) || !d.model.length) continue;
    const dir: V3 = e.has(16) ? e.point(16) : [0, 0, 1], tg = e.point(17), k = h / H, a = -e.num(51) * RAD, pl = plane(dir[0] || dir[1] || dir[2] ? dir : [0, 0, 1]), inv: T3 = [pl[0], pl[3], pl[6], pl[1], pl[4], pl[7], pl[2], pl[5], pl[8], 0, 0, 0], C = Math.cos(a) * k, S = Math.sin(a) * k;
    const t = by([k, 0, 0, 0, k, 0, 0, 0, k, c[0] - e.num(12) * k, c[1] - e.num(22) * k, 0], by([C / k, -S / k, 0, S / k, C / k, 0, 0, 0, 1, 0, 0, 0], by(inv, [1, 0, 0, 0, 1, 0, 0, 0, 1, -tg[0], -tg[1], -tg[2]])));
    const V = new Drawer(d, false, input, pics); V.paper = true; V.vp = k; if (d.head.get('$PSLTSCALE')?.num(70, 1) === 0) V.ltscale *= k; V.frozen = new Set(e.all(331).concat(e.all(341)).map(x => layerBy(d, String(x)))); const on = new Sheet(s); V.all(d.model, on, ctx0(t, false)); V.finish(); let edge: Path = poly([c[0] - w / 2, c[1] - h / 2, c[0] + w / 2, c[1] - h / 2, c[0] + w / 2, c[1] + h / 2, c[0] - w / 2, c[1] + h / 2], true);
    const own = e.num(90) & 0x10000 && l.ents.find(x => x.str(5).toUpperCase() === e.str(340).toUpperCase()); if (own) { const q = new Sheet(); P.one(own, q, ctx0(I3, false)); const i = q.items[0]; if (i && 'line' in i) edge = i.line; } s.clip(edge, on);
  }
  P.all(l.ents, s, ctx0(I3, false)); P.finish(); const b = l.box; if (!b && s.empty) return { w: 0, h: 0 };
  let box: [number, number, number, number] | undefined; if (b) { box = [b.x, b.y, b.x + b.w, b.y + b.h]; } return s.page({ name: l.name, paper: PAPER, under: PAPER, box, margin: b ? 0 : .03 });
}
const names = new WeakMap<Doc, Map<string, string>>();
function layerBy(d: Doc, h: string) { let m = names.get(d); if (!m) { m = new Map(); for (const [n, l] of d.layers) m.set(l.h, n); names.set(d, m); } return m.get(h.toUpperCase()) ?? ''; }
