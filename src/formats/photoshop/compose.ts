// Rebuilds the picture from its layers, for documents saved without the finished one.
import { Reader } from '../../core/bytes.ts';
import { blur, buf, distance, draw, soften, mode, NEUTRAL, type Buf } from './blend.ts';
import type { Colors } from './color.ts';
import { at, gradient, num, pattern, patterns, pct, rgb, shape, type Desc, type Paint, type Tile } from './desc.ts';
import { row, rows, type Doc, type Layer, type Mask } from './psd.ts';
import { adjust } from './adjust.ts';

type Box = { x: number; y: number; w: number; h: number };
interface Job { doc: Doc; col: Colors; missing: Set<string>; tiles?: Map<string, Tile>; light: number }
export const fits = (d: Doc) => d.w * d.h <= 40e6;
const meet = (a: Box, b: Box): Box => { const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y); return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) }; };
const grow = (b: Box, n: number): Box => ({ x: b.x - n, y: b.y - n, w: b.w + 2 * n, h: b.h + 2 * n });
const whole = (d: Doc): Box => ({ x: 0, y: 0, w: d.w, h: d.h });
const tiles = async (j: Job) => j.tiles ??= await patterns(j.doc, j.col.cmyk);

/** The layer's own pixels. */
async function pixels(j: Job, l: Layer, view: Box): Promise<Buf | null> {
  const w = l.right - l.left, h = l.bottom - l.top, { doc, col } = j; if (w <= 0 || h <= 0 || w * h > 3e8) return null; const b = meet({ x: l.left, y: l.top, w, h }, view); if (!b.w || !b.h) return null;
  const out = buf(b.x, b.y, b.w, b.h), line = new Uint8ClampedArray(w * 4), src = await Promise.all(Array.from({ length: col.planes + 1 }, (_, i) => { const c = l.chans.find(c => c.id === (i < col.planes ? i : -1)); return c && c.data.length > 2 ? rows(c.data, w, h, 1, doc.depth, doc.psb) : null; }));
  if (!src.slice(0, col.planes).some(Boolean)) return null; const rs = src.map(() => row(doc.depth, w)), al = rs[col.planes]; al.fill(255);
  for (let y = 0; y < b.h; y++) { src.forEach((s, i) => s?.read(0, y + b.y - l.top, rs[i])); col.convert(rs, w, line, 0); for (let x = 0; x < w; x++) line[x * 4 + 3] = al[x]; out.px.set(line.subarray((b.x - l.left) * 4, (b.x - l.left + b.w) * 4), y * b.w * 4); }
  return out;
}
const vectorOf = (l: Layer) => { const v = l.blocks.get('vmsk') ?? l.blocks.get('vsms'); return v && v.length >= 8 && !(v[7] & 4) ? v : null; };

async function soft(j: Job, l: Layer, m: Mask, id: number, box: Box): Promise<Float32Array> {
  const out = new Float32Array(box.w * box.h).fill(m.back / 255), w = m.right - m.left, h = m.bottom - m.top, c = l.chans.find(c => c.id === id);
  if (c && w > 0 && h > 0 && w * h < 3e8 && c.data.length > 2) { const s = await rows(c.data, w, h, 1, j.doc.depth, j.doc.psb), b = meet({ x: m.left, y: m.top, w, h }, box), r = row(j.doc.depth, w); for (let y = 0; y < b.h; y++) { s.read(0, y + b.y - m.top, r); const o = (y + b.y - box.y) * box.w + b.x - box.x; for (let x = 0; x < b.w; x++) out[o + x] = r[x + b.x - m.left] / 255; } }
  if (m.invert) for (let i = 0; i < out.length; i++) out[i] = 1 - out[i]; return out;
}
/** Every mask on the layer as one coverage map. */
async function masks(j: Job, l: Layer, box: Box, vectorToo: boolean): Promise<Float32Array | null> {
  let out: Float32Array | null = null; const m = l.mask, v = vectorToo ? vectorOf(l) : null, mix = (c: Float32Array, density: number) => { if (density < 1) for (let i = 0; i < c.length; i++) c[i] = 1 - density * (1 - c[i]); if (out) for (let i = 0; i < c.length; i++) out[i] *= c[i]; else out = c; };
  const pad = Math.ceil(Math.max(m?.feather ?? 0, m?.vFeather ?? 0) * 3), big = pad ? grow(box, pad) : box, held = (c: Float32Array) => { if (!pad) return c; const { w, h } = j.doc; for (let y = 0; y < big.h; y++) { const v = Math.min(big.h - 1, Math.max(0, Math.min(h - 1, Math.max(0, y + big.y)) - big.y)); for (let x = 0; x < big.w; x++) { const u = Math.min(big.w - 1, Math.max(0, Math.min(w - 1, Math.max(0, x + big.x)) - big.x)); if (u !== x || v !== y) c[y * big.w + x] = c[v * big.w + u]; } } return c; }, trim = (c: Float32Array) => { if (!pad) return c; const o = new Float32Array(box.w * box.h); for (let y = 0; y < box.h; y++) o.set(c.subarray((y + pad) * big.w + pad, (y + pad) * big.w + pad + box.w), y * box.w); return o; };
  if (v) { const s = shape(v, 8, j.doc.w, j.doc.h, big); if (s) { const c = new Float32Array(s.cover.length); for (let i = 0; i < c.length; i++) c[i] = s.cover[i] / 255; if (v[7] & 1) for (let i = 0; i < c.length; i++) c[i] = 1 - c[i]; mix(trim(blur(held(c), big.w, big.h, m?.vFeather ?? 0)), m?.vDensity ?? 1); } }
  if (m) { const r = m.real && l.chans.some(c => c.id === -3) ? m.real : m, id = r === m ? -2 : -3; if (!r.off && !(r.rendered && v) && l.chans.some(c => c.id === id)) mix(trim(blur(held(await soft(j, l, r, id, big)), big.w, big.h, m.feather)), m.density); }
  return out;
}

function paintOf(j: Job, d: Desc, t: Map<string, Tile>, box: Box, own = false): Paint | null {
  if (d.Grad) { if (d.Grad.GrdF !== 'CstS') { j.missing.add('noise gradients'); return null; } return gradient(d, j.col, d.Algn === false ? whole(j.doc) : box); }
  if (d.Ptrn) { const p = t.get(d.Ptrn.Idnt); if (!p) { j.missing.add('a pattern'); return null; } const o = d.phase ?? {}; return pattern(p, pct(d.Scl), (own ? box.x : 0) + num(o.Hrzn), (own ? box.y : 0) + num(o.Vrtc), num(d.Angl) * Math.PI / 180); }
  if (d.Clr) { const c = rgb(d.Clr, j.col); return (_x, _y, o) => { o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = 255; }; } return null;
}
const spread = (p: Paint, b: Box): Buf => { const o = buf(b.x, b.y, b.w, b.h), t = new Float32Array(4); for (let y = 0, i = 0; y < b.h; y++) for (let x = 0; x < b.w; x++, i += 4) { p(b.x + x, b.y + y, t); o.px[i] = t[0]; o.px[i + 1] = t[1]; o.px[i + 2] = t[2]; o.px[i + 3] = t[3]; } return o; };
const bounds = (ls: number[][]): Box | null => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const l of ls) for (let i = 0; i < l.length; i += 2) { a = Math.min(a, l[i]); c = Math.max(c, l[i]); b = Math.min(b, l[i + 1]); d = Math.max(d, l[i + 1]); } return c >= a ? { x: a, y: b, w: c - a, h: d - b } : null; };

/** Fill layers and shapes usually carry their pixels too. When they do not: colour, gradient or pattern inside an outline, with a line around it. */
async function filled(j: Job, l: Layer, view: Box, bare: boolean): Promise<Buf | null> {
  const f = at(l.blocks.get('SoCo') ?? l.blocks.get('GdFl') ?? l.blocks.get('PtFl') ?? l.blocks.get('vscg'), l.blocks.has('SoCo') || l.blocks.has('GdFl') || l.blocks.has('PtFl') ? 4 : 8); if (!f) return null;
  const v = vectorOf(l), t = await tiles(j), st = at(l.blocks.get('vstk'), 4), lw = st?.strokeEnabled ? num(st.strokeStyleLineWidth, 1) * (st.strokeStyleLineWidth?.unit === '#Pnt' || st.strokeStyleLineWidth?.unit === '#Rlt' ? (num(st.strokeStyleResolution, 72)) / 72 : 1) : 0;
  let b = view, frame: Box = whole(j.doc), lines: number[][] = []; if (v) { const s = shape(v, 8, j.doc.w, j.doc.h, { x: 0, y: 0, w: 1, h: 1 }); if (s) { lines = s.lines; const q = bounds(lines); if (q && !(v[7] & 1)) { frame = q; b = meet(view, grow({ x: Math.floor(q.x), y: Math.floor(q.y), w: Math.ceil(q.w) + 1, h: Math.ceil(q.h) + 1 }, Math.ceil(lw) + 1)); } } } if (!b.w || !b.h) return null;
  const p = paintOf(j, f, t, frame, l.blocks.has('vscg')); if (!p) return null; if (bare) return spread(p, view); const out = spread(p, b); if (!v) return out;
  const s = shape(v, 8, j.doc.w, j.doc.h, b); if (!s) return out; const on = st?.fillEnabled !== false, inv = v[7] & 1; for (let i = 0; i < s.cover.length; i++) out.px[i * 4 + 3] = on ? out.px[i * 4 + 3] * (inv ? 255 - s.cover[i] : s.cover[i]) / 255 : 0;
  if (lw > 0 && st) { const q = st.strokeStyleContent ? paintOf(j, st.strokeStyleContent, t, frame, true) : null; if (q) { const a = new Float32Array(s.cover.length), al = String(st.strokeStyleLineAlignment), io = al.endsWith('Inside') ? 0 : al.endsWith('Outside') ? 1 : 0.5; if (Array.isArray(st.strokeStyleLineDashSet) && st.strokeStyleLineDashSet.length) j.missing.add('dashed lines'); for (let i = 0; i < a.length; i++) a[i] = s.cover[i] / 255; const c = line(a, b, lw * io, lw * (1 - io)); draw(out, spread(q, b), mode(st.strokeStyleBlendMode), pct(st.strokeStyleOpacity), c); } }
  return out;
}
/** A band around the edge of a shape: `o` pixels out, `i` pixels in. */
function line(a: Float32Array, b: Box, o: number, i: number) { const d = distance(a, b.w, b.h), c = new Float32Array(a.length), cut = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v; for (let k = 0; k < c.length; k++) c[k] = Math.min(o ? cut(o + 0.5 - d[k]) : a[k], i ? cut(i + 0.5 + d[k]) : 1 - a[k]); return c; }

const hold = (m: Float32Array | null, box: Box, w?: { b: Box; a: Float32Array }) => { if (!w) return m; const o = new Float32Array(box.w * box.h); for (let y = 0; y < box.h; y++) for (let x = 0; x < box.w; x++) { const u = x + box.x - w.b.x, v = y + box.y - w.b.y; if (u >= 0 && v >= 0 && u < w.b.w && v < w.b.h) o[y * box.w + x] = w.a[v * w.b.w + u] * (m ? m[y * box.w + x] : 1); } return o; };
interface Fx { kind: string; d: Desc }
const KINDS: [string, string][] = [['DrSh', 'dropShadowMulti'], ['OrGl', ''], ['IrSh', 'innerShadowMulti'], ['IrGl', ''], ['patternFill', ''], ['GrFl', 'gradientFillMulti'], ['SoFi', 'solidFillMulti'], ['FrFX', 'frameFXMulti'], ['ChFX', ''], ['ebbl', '']];
function effects(l: Layer): Fx[] {
  const d = at(l.blocks.get('lmfx') ?? l.blocks.get('lfx2') ?? l.blocks.get('lfxs'), 8); if (!d || d.masterFXSwitch === false) return []; const out: Fx[] = [];
  for (const [one, many] of KINDS) for (const e of (Array.isArray(d[many]) && d[many].length ? [...d[many]].reverse() : d[one] ? [d[one]] : []) as Desc[]) if (e.enab && e.present !== false) out.push({ kind: one, d: e }); return out;
}

/** `within`: how far a clipped layer may reach. */
async function one(j: Job, dst: Buf, l: Layer, clipped: Layer[], within?: { b: Box; a: Float32Array }) {
  const { doc } = j, fx = effects(l), reach = Math.ceil(fx.reduce((m, { d }) => Math.max(m, num(d.Sz) + num(d.blur) + num(d.Dstn)), 0)) + (fx.length ? 2 : 0), view = grow(whole(doc), Math.min(reach, 600)); let src: Buf | null, isFill = false, loose = false;
  if (l.kids) {
    const m = await masks(j, l, whole(doc), true); if (l.blend === 'pass' && !clipped.length && !fx.length) { if (l.opacity * l.fill >= 0.999 && !m) return list(j, dst, l.kids); const c: Buf = { ...dst, px: dst.px.slice() }; await list(j, c, l.kids); const o = l.opacity * l.fill, d = dst.px; for (let i = 0; i < d.length; i += 4) { const k = o * (m ? m[i / 4] : 1); if (!k) continue; const a = d[i + 3], e = c.px[i + 3], n = a + (e - a) * k; if (n) for (let q = 0; q < 3; q++) d[i + q] = (d[i + q] * a * (1 - k) + c.px[i + q] * e * k) / n; d[i + 3] = n; } return; }
    src = buf(view.x, view.y, view.w, view.h); await list(j, src, l.kids);
  } else {
    const has = [...l.blocks.keys()], fn = await adjust(l, j.col, j.missing); if (fn) { const m = hold(await masks(j, l, dst, true), dst, within); if (!l.opacity) return; const s: Buf = { ...dst, px: dst.px.slice() }; fn(s.px); for (let i = 3; i < s.px.length; i += 4) s.px[i] = 255; draw(dst, s, l.blend, l.opacity * l.fill, m, true); for (const c of clipped) { const a = new Float32Array(dst.w * dst.h); for (let i = 0; i < a.length; i++) a[i] = dst.px[i * 4 + 3] / 255 * (m ? m[i] : 1); await one(j, dst, c, [], { b: dst, a }); } return; } if (fn === false) return;
    isFill = has.some(k => k === 'SoCo' || k === 'GdFl' || k === 'PtFl' || k === 'vscg'); loose = isFill && !!l.mask && (l.mask.vDensity < 1 || l.mask.vFeather > 0 || l.mask.feather > 0); src = loose ? null : await pixels(j, l, view); if (!src && isFill) src = await filled(j, l, view, loose); if (!src) return;
  }
  const m = hold(await masks(j, l, src, !isFill || loose), src, within), n = src.w * src.h, a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = src.px[i * 4 + 3] / 255 * (m ? m[i] : 1);
  const edge = isFill && !loose && fx.length && at(l.blocks.get('vstk'), 4)?.fillEnabled !== false ? vectorOf(l) : null, body = edge && shape(edge, 8, doc.w, doc.h, src); if (body) for (let i = 0; i < n; i++) { const s = body.cover[i] / 255 * (m ? m[i] : 1); if (s > 0.02) { src.px[i * 4 + 3] = Math.min(255, a[i] / s * 255); a[i] = Math.max(a[i], s); } }   // effects follow the outline even where the fill is clear
  const how = l.blend === 'pass' ? 'norm' : l.blend, px = src.px, apart = l.blocks.get('clbl')?.[0] === 0, simple = !fx.length && (!clipped.length || apart), neutral = NEUTRAL[how];
  const under = async (b: Box, a: Float32Array) => { if (apart) for (const c of clipped) await one(j, dst, c, [], { b, a: l.opacity < 1 ? a.map(v => v * l.opacity) : a }); };
  if (simple) { let o = l.opacity * l.fill; if (neutral !== undefined && l.fill < 1) { for (let i = 0; i < px.length; i++) if (i % 4 < 3) px[i] = neutral + (px[i] - neutral) * l.fill; o = l.opacity; } draw(dst, src, how, o, m); await under(src, a); return; }
  // Shadows and glows need room around the shape.
  const b = reach ? meet(grow(src, reach), view) : { x: src.x, y: src.y, w: src.w, h: src.h }, A = new Float32Array(b.w * b.h), I = buf(b.x, b.y, b.w, b.h), t = fx.some(f => f.d.Ptrn) || fx.length ? await tiles(j) : new Map<string, Tile>();
  for (let y = 0; y < src.h; y++) { const o = (y + src.y - b.y) * b.w + src.x - b.x; if (y + src.y < b.y || y + src.y >= b.y + b.h) continue; for (let x = 0; x < src.w; x++) { if (x + src.x < b.x || x + src.x >= b.x + b.w) continue; A[o + x] = a[y * src.w + x]; I.px.set(px.subarray((y * src.w + x) * 4, (y * src.w + x) * 4 + 3), (o + x) * 4); I.px[(o + x) * 4 + 3] = (body ? src.px[(y * src.w + x) * 4 + 3] : 255) * l.fill; } }
  const flat = (d: Desc): Buf => { const p = paintOf(j, { Clr: d.Clr }, t, b)!; return spread(p, b); }, shift = (s: Float32Array, dx: number, dy: number, edge: number) => { dx = Math.round(dx); dy = Math.round(dy); const o = new Float32Array(s.length).fill(edge); for (let y = 0; y < b.h; y++) { const v = y - dy; if (v < 0 || v >= b.h) continue; for (let x = 0; x < b.w; x++) { const u = x - dx; if (u >= 0 && u < b.w) o[y * b.w + x] = s[v * b.w + u]; } } return o; };
  const halo = (d: Desc, inside: boolean, move: boolean) => { const size = num(d.blur), ck = num(d.Ckmt) / 100, ang = (d.uglg ? j.light : num(d.lagl, 120)) * Math.PI / 180, dist = move ? num(d.Dstn) : 0, s = new Float32Array(A.length); for (let i = 0; i < s.length; i++) s[i] = inside ? 1 - A[i] : A[i]; const hard = size * ck, gain = move ? 1 : 0.5 / Math.max(0.01, num(d.Inpr, 50) / 100); if (d.GlwT === 'PrBL' && !move) { const q = distance(s, b.w, b.h); for (let i = 0; i < s.length; i++) s[i] = Math.max(0, Math.min(1, (size + 0.5 - q[i]) / (size - hard + 1) * gain)); return s; }
    if (hard > 0.5) { const q = distance(s, b.w, b.h); for (let i = 0; i < s.length; i++) s[i] = Math.max(0, Math.min(1, hard + 0.5 - q[i])); } soften(s, b.w, b.h, size * (1 - ck)); if (!move) for (let i = 0; i < s.length; i++) s[i] = Math.min(1, s[i] * 2 * gain); return shift(s, -Math.cos(ang) * dist, Math.sin(ang) * dist, inside ? 1 : 0); };
  for (const { kind, d } of fx) if (kind === 'DrSh' || kind === 'OrGl') { const s = halo(d, false, kind === 'DrSh'); if (d.layerConceals !== false || kind === 'OrGl') for (let i = 0; i < s.length; i++) s[i] *= 1 - A[i] * (1 - l.fill); if (!d.Clr) { j.missing.add('a glow'); continue; } draw(dst, flat(d), mode(d.Md), pct(d.Opct) * l.opacity, s); }
  if (clipped.length && !apart) { for (const c of clipped) await one(j, clipBase(I), c, []); unclip(I, l.fill); }
  let q: Box | null = null; const area = () => { if (q) return q; let x0 = b.w, y0 = b.h, x1 = -1, y1 = -1; for (let y = 0, i = 0; y < b.h; y++) for (let x = 0; x < b.w; x++, i++) if (A[i] > 0.004) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return q = { x: b.x + x0, y: b.y + y0, w: Math.max(1, x1 - x0 + 1), h: Math.max(1, y1 - y0 + 1) }; };
  const order = ['patternFill', 'GrFl', 'SoFi', 'IrGl', 'IrSh'];
  for (const k of order) for (const { kind, d } of fx) if (kind === k) { if (k === 'IrGl' || k === 'IrSh') { if (!d.Clr) { j.missing.add('a glow'); continue; } const s = halo(d, true, k === 'IrSh'); if (k === 'IrGl' && d.glwS === 'SrcC') for (let i = 0; i < s.length; i++) s[i] = 1 - s[i]; draw(I, flat(d), mode(d.Md), pct(d.Opct), s); } else { const p = paintOf(j, d, t, area()); if (p) draw(I, spread(p, b), mode(d.Md), pct(d.Opct)); } }
  for (const { kind } of fx) if (kind === 'ebbl') j.missing.add('bevels'); else if (kind === 'ChFX') j.missing.add('satin');
  let fade = l.opacity; if (neutral !== undefined && l.fill < 1 && !fx.length) { for (let i = 0; i < I.px.length; i += 4) { for (let c = 0; c < 3; c++) I.px[i + c] = neutral + (I.px[i + c] - neutral) * l.fill; I.px[i + 3] = 255; } fade = l.opacity; }
  draw(dst, I, how, fade, A); await under(b, A);
  for (const { kind, d } of fx) if (kind === 'FrFX') { const w = num(d.Sz), s = d.Styl, c = line(A, b, s === 'InsF' ? 0 : s === 'CtrF' ? w / 2 : w, s === 'OutF' ? 0 : s === 'CtrF' ? w / 2 : w), e = area(), o = s === 'InsF' ? 0 : s === 'CtrF' ? w / 2 : w, p = paintOf(j, d, t, { x: e.x - o, y: e.y - o, w: e.w + 2 * o, h: e.h + 2 * o }); if (p) draw(dst, spread(p, b), mode(d.Md), pct(d.Opct) * l.opacity, c); }
}
/** Clipped layers see an opaque base; its own edge is put back afterwards. */
const clipBase = (b: Buf) => { for (let i = 3; i < b.px.length; i += 4) b.px[i] = 255; return b; };
const unclip = (b: Buf, fill: number) => { if (fill < 1) for (let i = 3; i < b.px.length; i += 4) b.px[i] = 255 * fill; };

async function list(j: Job, dst: Buf, ls: Layer[]) {
  for (let i = 0; i < ls.length; i++) { const l = ls[i], clipped: Layer[] = []; while (i + 1 < ls.length && ls[i + 1].clip) { i++; if (!ls[i].hidden) clipped.push(ls[i]); } if (l.hidden || !l.opacity) continue; await one(j, dst, l, clipped); }
}
const job = (doc: Doc, col: Colors, missing = new Set<string>()): Job => { const g = doc.res.get(1037); return { doc, col, missing, light: g && g.length >= 4 ? new Reader(g, false).i32() : 120 }; };

export async function compose(doc: Doc, col: Colors, missing: Set<string>, only: Layer[] = doc.layers) {
  const out = buf(0, 0, doc.w, doc.h), { raw } = col; await list(job(doc, raw ? { ...col, convert: raw } : col, missing), out, only);
  if (raw) { const n = doc.w, r = [0, 1, 2].map(() => new Uint8Array(n)); for (let y = 0; y < doc.h; y++) { const o = y * n * 4; for (let x = 0; x < n; x++) for (let c = 0; c < 3; c++) r[c][x] = out.px[o + x * 4 + c]; col.convert(r, n, out.px, o); } }
  return { w: doc.w, h: doc.h, rgba: out.px, step: 1 };
}
/** One layer by itself, cut to its own size. */
export async function picture(doc: Doc, col: Colors, l: Layer): Promise<Buf> { const b = await pixels(job(doc, col), l, { x: l.left, y: l.top, w: l.right - l.left, h: l.bottom - l.top }); if (!b) throw new Error('empty layer'); return b; }
