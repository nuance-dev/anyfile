// What Windows does when it plays a metafile. WMF, EMF, clipboard and help pictures all end here.
import type { Bytes } from '../../core/types.ts';
import { letters } from './letters.ts';
import { at, hex, ID, mul, Path, Pen, size, turn, type M, type Pix, type Style } from './pen.ts';

export type Obj = { t: 'pen'; style: number; w: number; color: string; dash?: number[]; cap?: Style['cap']; join?: Style['join']; geo?: boolean } | { t: 'brush'; style: number; color: string; hatch?: number; pix?: Pix } | { t: 'font'; h: number; angle: number; bold: number; italic: boolean; under: boolean; strike: boolean; charset: number; name: string } | { t: 'pal'; c: number[][] } | { t: 'rgn'; r: number[][] } | { t: 'none' };
type P = Extract<Obj, { t: 'pen' }>; type B = Extract<Obj, { t: 'brush' }>; type F = Extract<Obj, { t: 'font' }>;
interface State { pen: P; brush: B; font: F; ink: string; paper: string; opaque: boolean; align: number; fillMode: number; rop: number; mode: number; wo: [number, number]; we: [number, number]; vo: [number, number]; ve: [number, number]; world: M; x: number; y: number; clip: string; miter: number; cw: boolean; extra: number; pal: number[][] | null }
const start = (): State => ({ pen: { t: 'pen', style: 0, w: 0, color: '#000000' }, brush: { t: 'brush', style: 0, color: '#ffffff' }, font: { t: 'font', h: -13, angle: 0, bold: 400, italic: false, under: false, strike: false, charset: 0, name: 'Arial' }, ink: '#000000', paper: '#ffffff', opaque: true, align: 0, fillMode: 1, rop: 13, mode: 1, wo: [0, 0], we: [1, 1], vo: [0, 0], ve: [1, 1], world: ID, x: 0, y: 0, clip: '', miter: 10, cw: false, extra: 0, pal: null });
const DASH: Record<number, number[]> = { 1: [3, 1], 2: [1, 1], 3: [3, 1, 1, 1], 4: [3, 1, 1, 1, 1, 1] }, FINE: Record<number, number[]> = { 1: [18, 6], 2: [3, 3], 3: [9, 6, 3, 6], 4: [9, 3, 3, 3, 3, 3] };
const BLEND: Record<number, string> = { 7: 'difference', 6: 'difference', 9: 'multiply', 15: 'screen', 8: 'multiply', 5: 'multiply' };

export class Gdi {
  s = start(); saved: State[] = []; pen = new Pen(); obj: Obj[] = []; bracket: Path | null = null; done: Path | null = null; hair = .3; blends = false; readonly base: M; unit: number;
  /** base: device pixels to the page. unit: one device pixel, on the page. */
  constructor(base: M, unit: number) { this.base = base; this.unit = unit; this.map(); }
  m: M = ID; compat: M = ID;
  map() { const s = this.s; let a = 1, d = 1, e = s.vo[0], f = s.vo[1]; if (s.mode !== 1) { a = s.ve[0] / (s.we[0] || 1); d = s.ve[1] / (s.we[1] || 1); if (s.mode === 7) { const k = Math.min(Math.abs(a), Math.abs(d)); a = Math.sign(a) * k; d = Math.sign(d) * k; } } e -= s.wo[0] * a; f -= s.wo[1] * d; const p: M = [a, 0, 0, d, e, f]; this.m = mul(this.base, mul(p, s.world)); this.compat = mul(this.base, mul([Math.abs(a), 0, 0, Math.abs(d), 0, 0], s.world)); }
  color(v: number) { if (v >>> 24 === 1) { const c = this.s.pal?.[v & 0xffff]; if (c) return hex(c[0], c[1], c[2]); } return hex(v & 255, v >> 8 & 255, v >> 16 & 255); }
  save() { this.saved.push({ ...this.s }); if (this.saved.length > 5000) throw new Error('too deep'); }
  restore(n: number) { let i = n < 0 ? this.saved.length + n : n - 1; if (i < 0 || i >= this.saved.length) return; this.s = this.saved[i]; this.saved.length = i; this.map(); }
  select(o?: Obj) { if (!o) return; if (o.t === 'pen') this.s.pen = o; else if (o.t === 'brush') this.s.brush = o; else if (o.t === 'font') this.s.font = o; else if (o.t === 'rgn') this.region(o.r, 5); }
  stock(i: number): Obj | undefined { const b = ['#ffffff', '#c0c0c0', '#808080', '#404040', '#000000']; return i < 5 ? { t: 'brush', style: 0, color: b[i] } : i === 5 ? { t: 'brush', style: 1, color: '' } : i === 6 || i === 7 ? { t: 'pen', style: 0, w: 0, color: i === 6 ? '#ffffff' : '#000000' } : i === 8 ? { t: 'pen', style: 5, w: 0, color: '' } : i >= 10 && i <= 17 ? { t: 'font', h: -13, angle: 0, bold: i === 13 ? 700 : 400, italic: false, under: false, strike: false, charset: 0, name: i === 10 || i === 11 || i === 16 ? 'Courier New' : 'Arial' } : undefined; }
  path() { return this.pen.path(this.m); }

  style(fill: boolean, line: boolean): Style {
    const s = this.s, p = s.pen, b = s.brush, o: Style = { miter: s.miter, rule: s.fillMode === 1 ? 'evenodd' : 'nonzero' };
    if (fill && b.style !== 1) { const u = this.unit; if (b.pix) o.fill = this.pen.tile(b.pix, b.pix.w * u, b.pix.h * u); else if (b.style === 2) o.fill = this.pen.hatch(b.color, [[0], [90], [135], [45], [0, 90], [45, 135]][b.hatch ?? 0] ?? [45], Math.max(8 * u, 2.5), Math.max(u, .35), s.opaque ? s.paper : null); else o.fill = b.color; }
    if (line && (p.style & 15) !== 5) { const k = size(this.m); o.stroke = p.color; o.w = Math.max(this.hair, p.w * k); const c = p.dash && (p.style & 15) === 7 ? p.dash.map(v => v * k) : p.w * k <= this.unit * 1.01 ? FINE[p.style & 15]?.map(v => v * Math.max(this.unit, o.w!)) : DASH[p.style & 15]?.map(v => v * o.w!); if (c) o.dash = c; o.cap = p.cap ?? (p.geo || c ? 'butt' : 'round'); o.join = p.join ?? (p.geo ? 'miter' : 'round'); }
    const r = s.rop; if (r === 1 || r === 16) { const c = r === 1 ? '#000000' : '#ffffff'; if (o.fill) o.fill = c; if (o.stroke) o.stroke = c; } else if (r === 11) { o.fill = o.stroke = null; } else if (r === 6) { if (o.fill) o.fill = '#ffffff'; if (o.stroke) o.stroke = '#ffffff'; } if (BLEND[r]) { o.blend = BLEND[r]; this.blends = true; }
    return o;
  }
  draw(p: Path, fill = true, line = true) { if (this.bracket) { this.join(p); return; } this.pen.clip = this.s.clip; this.pen.draw(p, this.style(fill, line)); }
  private join(p: Path) { const b = this.bracket!; b.d += p.d; b.empty &&= p.empty; b.x0 = Math.min(b.x0, p.x0); b.y0 = Math.min(b.y0, p.y0); b.x1 = Math.max(b.x1, p.x1); b.y1 = Math.max(b.y1, p.y1); }
  lineTo(x: number, y: number) { const s = this.s; if (this.bracket) { this.follow().line(x, y); } else this.draw(this.path().to(s.x, s.y).line(x, y), false); s.x = x; s.y = y; }
  /** The path being collected, standing at the current point. */
  follow() { const b = this.bracket!; b.m = this.m; if (b.empty || b.px !== this.s.x || b.py !== this.s.y) b.to(this.s.x, this.s.y); return b; }
  round(x0: number, y0: number, x1: number, y1: number, kind: 'ellipse' | 'arc' | 'pie' | 'chord' | 'arcto', a: [number, number, number, number] = [0, 0, 0, 0]) {
    if (x0 > x1) [x0, x1] = [x1, x0]; if (y0 > y1) [y0, y1] = [y1, y0]; const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2; if (kind === 'ellipse') return this.draw(this.path().ellipse(cx, cy, rx, ry));
    const an = (x: number, y: number) => Math.atan2((y - cy) * (rx || 1), (x - cx) * (ry || 1)), up = this.m[0] * this.m[3] - this.m[1] * this.m[2] < 0; let s = an(a[0], a[1]), w = an(a[2], a[3]) - s; const pos = this.s.cw !== up; // counter-clockwise on paper is the usual way
    if (pos ? w <= 0 : w >= 0) w += pos ? Math.PI * 2 : -Math.PI * 2;
    if (kind === 'arcto') { const px = cx + rx * Math.cos(s), py = cy + ry * Math.sin(s); this.lineTo(px, py); }
    const p = this.path().arc(cx, cy, rx, ry, s, w); if (kind === 'pie') p.line(cx, cy).close(); else if (kind === 'chord') p.close(); if (kind === 'arcto') { this.s.x = cx + rx * Math.cos(s + w); this.s.y = cy + ry * Math.sin(s + w); } this.draw(p, kind === 'pie' || kind === 'chord');
  }
  /** Rectangles, in logical units, as a clip. mode: 1 and, 2 or, 3 xor, 4 minus, 5 replace. */
  region(r: number[][], mode: number, m = this.m) { const p = this.pen.path(m); for (const [a, b, c, d] of r) p.rect(a, b, c - a, d - b); this.cut(p, 'nonzero', mode); }
  cut(p: Path, rule: string, mode: number) { const s = this.s; if (mode === 4 || mode === 3) { const q = this.pen.path(); q.rect(-1e5, -1e5, 2e5, 2e5); q.d += p.d; s.clip = this.pen.cut(q, 'evenodd', s.clip); } else if (mode === 1) s.clip = this.pen.cut(p, rule, s.clip); else if (mode === 2) { if (s.clip) s.clip = ''; } else s.clip = this.pen.cut(p, rule); }
  text(x: number, y: number, t: string, dx: number[] | null, flags = 0, box?: number[], glyphs = false) {
    const s = this.s, f = s.font, m = this.m; if (box && flags & 2) { const p = this.path().rect(box[0], box[1], box[2] - box[0], box[3] - box[1]); this.pen.clip = s.clip; this.pen.draw(p, { fill: s.paper }); } if (glyphs) return; if (s.align & 1) { x = s.x; y = s.y; }
    // Text is never mirrored by the map, only by the world.
    const [px, py] = at(m, x, y); let c = this.compat; if (c[0] * c[3] - c[1] * c[2] < 0) c = [c[0], c[1], -c[2], -c[3], 0, 0]; let em = Math.abs(f.h) || 12; if (f.h > 0) em /= 1.15; const n = t.length, wide = dx?.length ? dx.slice(0, n).reduce((a, b) => a + b, 0) : 0, h = s.align & 6;
    let ox = h === 6 ? wide ? -wide / 2 : 0 : h === 2 ? -wide : 0; const oy = (s.align & 24) === 24 ? 0 : s.align & 8 ? -em * .21 : em * .905, M = mul([1, 0, 0, 1, px, py], mul([c[0], c[1], c[2], c[3], 0, 0], mul(turn(-f.angle / 1800 * Math.PI), [1, 0, 0, 1, ox, oy])));
    let xs: number[] | undefined; if (dx?.length) { xs = []; let q = 0; for (let i = 0; i < n; i++) { const code = t.charCodeAt(i); if (!(code >= 0xdc00 && code < 0xe000)) xs.push(q); q += dx[i] ?? em * .5; } if (/[\u0590-\u08ff\u0900-\u0dff]/.test(t)) xs = undefined; }
    let old = ''; if (box && flags & 4) { old = s.clip; const p = this.path().rect(box[0], box[1], box[2] - box[0], box[3] - box[1]); s.clip = this.pen.cut(p, 'nonzero', s.clip); }
    this.pen.clip = s.clip; if (s.opaque && !(flags & 2) && wide && s.paper !== '#ffffff') this.pen.draw(this.pen.path(M).rect(0, -em * .905, wide, em * 1.117), { fill: s.paper });
    this.pen.text(M, letters(t, f.name), { size: em, font: f.name, bold: f.bold >= 600, italic: f.italic, under: f.under, strike: f.strike, fill: s.ink, xs, anchor: xs || !h ? 'start' : h === 6 ? 'middle' : 'end', length: !xs && wide ? wide : undefined }); if (box && flags & 4) s.clip = old;
    if (s.align & 1) { const w = wide || n * em * .5; s.x += w; }
  }
  /** Puts a picture, or a flat colour when there is none, the way the raster code asks. */
  blt(x: number, y: number, w: number, h: number, rop: number, pix?: Pix, src?: [number, number, number, number]) {
    rop >>>= 0; this.pen.clip = this.s.clip; if (rop === 0x00aa0029) return; const rect = () => this.path().rect(x, y, w, h);
    if (rop === 0x42) return this.pen.draw(rect(), { fill: '#000000' }); if (rop === 0xff0062) return this.pen.draw(rect(), { fill: '#ffffff' }); if (rop === 0x550009) { this.blends = true; return this.pen.draw(rect(), { fill: '#ffffff', blend: 'difference' }); }
    if (!pix) { const st = this.style(true, false); st.blend = ''; if (rop === 0x5a0049) st.blend = 'difference'; else if (rop === 0xa000c9) st.blend = 'multiply'; else if (rop === 0xfa0089) st.blend = 'screen'; if (st.blend) this.blends = true; return this.pen.draw(rect(), st); }
    const blend = rop === 0x8800c6 ? 'multiply' : rop === 0xee0086 ? 'screen' : rop === 0x660046 ? 'difference' : rop === 0xc000ca ? 'multiply' : ''; if (blend) this.blends = true; if (rop === 0x330008 && pix.rgba) { const q = pix.rgba.slice(); for (let i = 0; i < q.length; i++) if ((i & 3) < 3) q[i] = 255 - q[i]; pix = { ...pix, rgba: q }; }
    if (src) pix = crop(pix, src); this.pen.image(pix, mul(this.m, [w, 0, 0, h, x, y]), 1, blend);
  }
}
/** Part of a picture. A negative width or height is a mirror. */
export function crop(p: Pix, [x, y, w, h]: [number, number, number, number]): Pix {
  if (!p.rgba || (x === 0 && y === 0 && w === p.w && h === p.h)) return p; const fx = w < 0, fy = h < 0; if (fx) { x += w; w = -w; } if (fy) { y += h; h = -h; } x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h); if (!(w > 0 && h > 0 && w * h < 6e7)) return p; if (w > p.w * 4 || h > p.h * 4) return p;
  const o = new Uint8ClampedArray(w * h * 4); for (let j = 0; j < h; j++) { const sy = y + (fy ? h - 1 - j : j); if (sy < 0 || sy >= p.h) continue; for (let i = 0; i < w; i++) { const sx = x + (fx ? w - 1 - i : i); if (sx < 0 || sx >= p.w) continue; const a = (sy * p.w + sx) * 4, b = (j * w + i) * 4; o[b] = p.rgba[a]; o[b + 1] = p.rgba[a + 1]; o[b + 2] = p.rgba[a + 2]; o[b + 3] = p.rgba[a + 3]; } } return { w, h, rgba: o };
}
export const short = (b: Bytes, z = 0) => { const n = b.indexOf(0, z); return b.subarray(z, n < 0 ? b.length : n); };
