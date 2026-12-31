import type { Bytes } from '../../core/types.ts';
import { cmyk, css, Cmyk, Gray, hsb, makeSpace, PatternSpace, Rgb, type RGB, type Space } from './color.ts';
import { boxOf, type Clip, flip, inv, Layer, LEN, type M6, map, meet, mul, nextId, nm, type Path, rectPath, type Box } from './page.ts';
import { shade } from './shade.ts';
import { decodeJpeg, jpegInfo } from './jpeg.ts';
import { A85, Dct, Eexec, Feed, File, type Filter, Flate, Hex, Lzw, Predict, RunLength, SubFile } from './streams.ts';
import { Ccitt } from './ccitt.ts';
import { Arr, Dict, fail, isNum, lit, Mark, Name, nums, type Obj, PSError, real, Str, text, val, VM, exe } from './vm.ts';

export const S = 600 / 72;   // device dots per point: fine enough that programs which round to dots stay true
const D = Math.PI / 180;
export interface State { m: M6; p: Path; x: number; y: number; sx: number; sy: number; at: boolean; clip: Clip | null; sp: Space; c: number[]; pat: Dict | null; ink: string | null; lw: number; cap: number; join: number; miter: number; dash: number[]; off: number; font: Dict | null; flat: number; sa: boolean; tr: Obj; lo: number; kind: 0 | 1 }

export class Gfx {
  vm: VM; g: State; stack: State[] = []; page: Layer; glyphs = new Map<number, string>(); media: [number, number] = [612, 792]; base: M6 = [S, 0, 0, S, 0, 0]; bounds: Box; limit: Box;
  /** Called with every finished page. */
  onPage: (l: Layer, media: [number, number]) => void = () => {}; frozen = 0;   // frozen: inside a glyph whose colour is given from outside
  /** bounds: the paper. limit: how far outside it ink is still kept. */
  constructor(vm: VM, media: [number, number], bounds: Box, limit: Box) {
    this.vm = vm; this.media = media; this.bounds = bounds; this.limit = limit; this.page = new Layer(this.glyphs); this.g = this.start();
    vm.onSave = () => { this.push(); this.stack[this.stack.length - 1].kind = 1; return this.stack.length; }; vm.onRestore = n => { if (this.stack.length >= n) { this.g = this.stack[n - 1]; this.g.kind = 0; this.stack.length = n - 1; } }; ops(this);
  }
  start(): State { return { m: [...this.base], p: [], x: 0, y: 0, sx: 0, sy: 0, at: false, clip: null, sp: Gray, c: [0], pat: null, ink: '#000000', lw: 1, cap: 0, join: 0, miter: 10, dash: [], off: 0, font: null, flat: 1, sa: false, tr: null, lo: -1, kind: 0 }; }
  push() { if (this.stack.length > 4000) fail('limitcheck'); this.stack.push(this.g); this.g = { ...this.g, p: this.g.p.slice(), kind: 0 }; }
  pop() { const t = this.stack[this.stack.length - 1]; if (!t) return; if (t.kind === 1) { this.g = { ...t, p: t.p.slice(), kind: 0 }; return; } this.g = t; this.stack.pop(); }
  room(): Box { const b = this.limit; return [b[0] * S - 40, b[1] * S - 40, b[2] * S + 40, b[3] * S + 40]; }
  clipBox(): Box { return this.g.clip ? meet(this.g.clip.box, this.room()) : this.room(); }

  /* Path */
  move(x: number, y: number) { const g = this.g, m = g.m, X = m[0] * x + m[2] * y + m[4], Y = m[1] * x + m[3] * y + m[5]; this.moveD(X, Y); }
  moveD(X: number, Y: number) { const g = this.g, n = g.p.length; if (!Number.isFinite(X + Y)) fail('undefinedresult'); if (g.lo === 0) { g.p[n - 2] = X; g.p[n - 1] = Y; } else g.p.push(0, X, Y); g.lo = 0; g.x = g.sx = X; g.y = g.sy = Y; g.at = true; }
  private need(o: number) { const g = this.g; if (!g.at) fail('nocurrentpoint'); if (g.p.length > 6e6) fail('limitcheck'); if (g.lo === 3) g.p.push(0, g.x, g.y); g.lo = o; }
  /** Takes a ready path as the current one. */
  take(p: Path) { const g = this.g; g.p = p; g.lo = -1; g.at = p.length > 0; let sx = 0, sy = 0; for (let i = 0; i < p.length; i += LEN[p[i]]) { const o = p[i], n = LEN[o]; g.lo = o; if (o === 3) { g.x = sx; g.y = sy; } else { g.x = p[i + n - 2]; g.y = p[i + n - 1]; if (o === 0) { sx = g.x; sy = g.y; } } } g.sx = sx; g.sy = sy; }
  lineD(X: number, Y: number) { this.need(1); const g = this.g; if (!Number.isFinite(X + Y)) fail('undefinedresult'); g.p.push(1, X, Y); g.x = X; g.y = Y; }
  line(x: number, y: number) { const m = this.g.m; this.lineD(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]); }
  curve(a: number, b: number, c: number, d: number, e: number, f: number) { this.need(2); const g = this.g, m = g.m; if (!Number.isFinite(a + b + c + d + e + f)) fail('undefinedresult'); g.x = m[0] * e + m[2] * f + m[4]; g.y = m[1] * e + m[3] * f + m[5]; g.p.push(2, m[0] * a + m[2] * b + m[4], m[1] * a + m[3] * b + m[5], m[0] * c + m[2] * d + m[4], m[1] * c + m[3] * d + m[5], g.x, g.y); }
  close() { const g = this.g; if (!g.p.length || !g.at || g.lo === 3) return; g.p.push(3); g.lo = 3; g.x = g.sx; g.y = g.sy; }
  fresh() { const g = this.g; g.p = []; g.at = false; g.lo = -1; }
  arc(x: number, y: number, r: number, a: number, b: number, back: boolean) {
    if (back) { while (b > a) b -= 360; if (a - b > 7200) b = a - 360; } else { while (b < a) b += 360; if (b - a > 7200) b = a + 360; } const n = Math.max(1, Math.ceil(Math.abs(b - a) / 90 - 1e-9)), st = (b - a) / n * D, k = 4 / 3 * Math.tan(st / 4) * r; let t = a * D, X = x + r * Math.cos(t), Y = y + r * Math.sin(t);
    if (this.g.at) this.line(X, Y); else this.move(X, Y); if (a === b) return; for (let i = 0; i < n; i++) { const u = t + st, U = x + r * Math.cos(u), V = y + r * Math.sin(u); this.curve(X - k * Math.sin(t), Y + k * Math.cos(t), U + k * Math.sin(u), V - k * Math.cos(u), U, V); t = u; X = U; Y = V; }
  }
  here(): [number, number] { const g = this.g; if (!g.at) fail('nocurrentpoint'); const i = inv(g.m); if (!i) return fail('undefinedresult'); return [i[0] * g.x + i[2] * g.y + i[4], i[1] * g.x + i[3] * g.y + i[5]]; }

  /* Colour */
  setSpace(sp: Space) { if (this.frozen) return; const g = this.g; g.sp = sp; g.c = sp.init.slice(); g.pat = null; g.ink = null; }
  setColor(sp: Space, c: number[]) { if (this.frozen) return; const g = this.g; g.sp = sp; g.c = c; g.pat = null; g.ink = null; }
  ink(): string | null {   // null: no mark at all; '' : a pattern
    const g = this.g; if (g.pat) return ''; if (g.ink === null) { const r = g.sp.rgb(g.c); g.ink = css(g.tr ? this.transfer(r) : r); } return g.sp.none ? null : g.ink;
  }
  private transfer(r: RGB): RGB { const vm = this.vm, t = this.g.tr; const f = (v: number) => { try { const b = vm.sp; vm.call(t, v / 255); const o = vm.num(); vm.sp = b; return Math.round(Math.min(1, Math.max(0, o)) * 255); } catch (e) { if (e instanceof PSError) return v; throw e; } }; return [f(r[0]), f(r[1]), f(r[2])]; }
  /** The fill attribute for what is current, with any pattern put into the page. '' when it has to be painted by hand. */
  paint(): string | null {
    const k = this.ink(); if (k === null) return null; if (k) return `fill="${k}"`; const g = this.g, pat = g.pat!; if (val(pat.get('PatternType') ?? 1) === 2) return ''; const t = this.tile(pat); return t ? `fill="url(#p${t})"` : null;
  }
  private tiles = new WeakMap<Dict, Map<string, number>>();
  private tile(pat: Dict): number | null {
    const g = this.g, vm = this.vm, un = val(pat.get('PaintType') ?? 1) === 2, col = un && g.sp.base ? css(g.sp.base.rgb(g.c)) : '#000000', of = this.tiles.get(pat) ?? new Map<string, number>(); this.tiles.set(pat, of); const k = `${col}/${this.pageNo}/${this.depth}`; const had = of.get(k); if (had) return had;
    const m = nums(pat.get('#m')), bb = nums(pat.get('BBox')), xs = Math.abs(val(pat.get('XStep'))), ys = Math.abs(val(pat.get('YStep'))), z = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1; if (!xs || !ys || this.depth > 5) return null;
    const l = this.nest(() => { this.g = this.start(); this.g.m = [z, 0, 0, z, 0, 0]; if (un) { this.g.sp = Rgb; this.g.ink = col; this.frozen++; } try { this.clipTo(map(rectPath([bb[0], bb[1], bb[2], bb[3]]), this.g.m), false); vm.ds.push(pat); const n = vm.ds.length; vm.call(pat.get('PaintProc')!, pat); vm.ds.length = n - 1; } finally { if (un) this.frozen--; } });
    const id = nextId(); let body = l.body(); l.used.forEach(u => this.page.used.add(u)); this.page.defs.push(...l.defs); const w = bb[2] - bb[0], h = bb[3] - bb[1];
    if (w > xs * 1.02 || h > ys * 1.02) { const nx = Math.min(4, Math.ceil(w / xs) - 1), ny = Math.min(4, Math.ceil(h / ys) - 1), c: string[] = []; for (let i = -nx; i <= nx; i++) for (let j = -ny; j <= ny; j++) if (i || j) c.push(`<use href="#q${id}" x="${nm(i * xs * z)}" y="${nm(j * ys * z)}"/>`); body = `<g id="q${id}">${body}</g>${c.join('')}`; }
    this.page.defs.push(`<pattern id="p${id}" patternUnits="userSpaceOnUse" x="${nm(bb[0] * z)}" y="${nm(-bb[3] * z)}" width="${nm(xs * z)}" height="${nm(ys * z)}" patternTransform="${flip(mul([1 / z, 0, 0, 1 / z, 0, 0], m))}"><g transform="translate(${nm(-bb[0] * z)} ${nm(bb[3] * z)})">${body}</g></pattern>`); of.set(k, id); return id;
  }
  pageNo = 0; depth = 0; sized = true; declared = false; paper(w: number, h: number) { this.media = [w, h]; this.bounds = this.limit = [0, 0, w, h]; this.declared = true; }
  /** Draws somewhere else for a while. */
  nest(f: () => void): Layer { const page = this.page, g = this.g, n = this.stack.length; this.page = new Layer(this.glyphs); this.stack.push(g); this.depth++; this.g = { ...g, p: [], at: false, lo: -1, clip: null, kind: 0 }; try { f(); return this.page; } finally { this.page = page; this.stack.length = n; this.g = g; this.depth--; } }

  /* Marks */
  fill(eo: boolean, p = this.g.p) { if (!p.length) return; const a = this.paint(); if (a === null) return; if (a) this.page.fill(p, eo, a, this.g.clip); else { const c = this.g.clip; this.clipTo(p, eo); try { this.shading(this.g.pat!); } finally { this.g.clip = c; } } }
  shading(pat: Dict) { const m = nums(pat.get('#m')) as M6, sh = pat.get('Shading'); if (sh instanceof Dict) shade(this, sh, m, true); }
  stroke(p = this.g.p) {
    if (!p.length) return; const g = this.g, k = this.ink(); if (k === null) return; let a = `stroke="${k}"`; if (!k) { const t = val(g.pat!.get('PatternType') ?? 1) === 2 ? null : this.tile(g.pat!); if (t === null) { const o = this.outline(p), c = g.clip; this.clipTo(o, false); try { this.shading(g.pat!); } finally { g.clip = c; } return; } a = `stroke="url(#p${t})"`; }
    const m = g.m, sx = Math.hypot(m[0], m[1]), sy = Math.hypot(m[2], m[3]), z = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), even = Math.abs(sx - sy) <= Math.max(sx, sy) * .01 && Math.abs(m[0] * m[2] + m[1] * m[3]) <= sx * sy * .02, thin = g.lw * Math.max(sx, sy) < 2.2, at = even || thin || !z ? null : inv(m), u = at ? 1 : z || Math.max(sx, sy);
    const w = at ? g.lw : Math.max(2, g.lw * u), n = (v: number) => nm(Math.round(v * 100) / 100); let s = `fill="none" ${a} stroke-width="${at ? nm(w) : n(w)}"`; if (g.cap) s += ` stroke-linecap="${g.cap === 1 ? 'round' : 'square'}"`; if (g.join) s += ` stroke-linejoin="${g.join === 1 ? 'round' : 'bevel'}"`; else s += ` stroke-miterlimit="${nm(Math.max(1, g.miter))}"`;
    if (g.dash.length && g.dash.some(v => v > 0)) s += ` stroke-dasharray="${g.dash.map(v => nm(v * u)).join(' ')}"${g.off ? ` stroke-dashoffset="${nm(g.off * u)}"` : ''}`;
    this.page.stroke(p, s, g.lw * Math.max(sx, sy) / 2 + 1, g.clip, at ? { m, d: map(p, at) } : undefined);
  }
  clipTo(p: Path, eo: boolean) {
    const g = this.g; if (!p.length) { g.clip = { p: [], eo: false, up: null, box: [0, 0, -1, -1], rect: true, id: 0 }; return; } let b = boxOf(p); const rect = isRect(p, b); if (rect && g.clip?.rect) { b = meet(b, g.clip.box); g.clip = { p: rectPath(b), eo: false, up: g.clip.up, box: g.clip.up ? meet(b, g.clip.up.box) : b, rect: true, id: 0 }; if (!(b[2] >= b[0] && b[3] >= b[1])) g.clip.box = [0, 0, -1, -1]; return; }
    g.clip = { p: p.slice(), eo, up: g.clip, box: g.clip ? meet(b, g.clip.box) : b, rect, id: 0 };
  }
  /** The outline of a stroke, for clipping and for filling with something special. */
  outline(p: Path): Path {
    const g = this.g, i = inv(g.m); if (!i) return []; const h = Math.max(g.lw / 2, 1 / Math.max(Math.hypot(g.m[0], g.m[1]), 1e-9)), u = flatten(map(p, i), .1 / Math.max(1e-9, Math.hypot(g.m[0], g.m[1]))), out: Path = []; const poly = (q: number[]) => { let a = 0; for (let k = 0; k < q.length; k += 2) { const n = (k + 2) % q.length; a += q[k] * q[n + 1] - q[n] * q[k + 1]; } const l = q.length / 2; for (let k = 0; k < l; k++) { const j = a >= 0 ? k : l - 1 - k; out.push(k ? 1 : 0, q[j * 2], q[j * 2 + 1]); } out.push(3); };
    const disc = (x: number, y: number) => { const q: number[] = []; for (let k = 0; k < 16; k++) q.push(x + h * Math.cos(k * Math.PI / 8), y + h * Math.sin(k * Math.PI / 8)); poly(q); };
    const subs: { q: number[]; z: boolean }[] = []; for (let k = 0; k < u.length;) { const o = u[k]; if (o === 0) subs.push({ q: [u[k + 1], u[k + 2]], z: false }); else if (o === 1) subs[subs.length - 1]?.q.push(u[k + 1], u[k + 2]); else { const s = subs[subs.length - 1]; if (s) { s.z = true; subs.push({ q: [s.q[0], s.q[1]], z: false }); } } k += LEN[o]; }
    for (const { q, z } of subs) {
      if (q.length < 4) continue; const pts: number[] = [q[0], q[1]]; for (let k = 2; k < q.length; k += 2) if (Math.hypot(q[k] - pts[pts.length - 2], q[k + 1] - pts[pts.length - 1]) > 1e-9) pts.push(q[k], q[k + 1]); if (z && pts.length > 4 && Math.hypot(pts[0] - pts[pts.length - 2], pts[1] - pts[pts.length - 1]) < 1e-9) pts.length -= 2; const n = pts.length / 2; if (n < 2) { if (g.cap === 1) disc(q[0], q[1]); continue; }
      const dir: [number, number][] = [], segs = z ? n : n - 1; for (let k = 0; k < segs; k++) { const e = (k + 1) % n, dx = pts[e * 2] - pts[k * 2], dy = pts[e * 2 + 1] - pts[k * 2 + 1], l = Math.hypot(dx, dy); dir.push([dx / l, dy / l]); const [a, b] = dir[k]; let x0 = pts[k * 2], y0 = pts[k * 2 + 1], x1 = pts[e * 2], y1 = pts[e * 2 + 1]; if (g.cap === 2 && !z) { if (!k) { x0 -= a * h; y0 -= b * h; } if (k === segs - 1) { x1 += a * h; y1 += b * h; } } poly([x0 + b * h, y0 - a * h, x1 + b * h, y1 - a * h, x1 - b * h, y1 + a * h, x0 - b * h, y0 + a * h]); }
      if (g.cap === 1 && !z) { disc(pts[0], pts[1]); disc(pts[n * 2 - 2], pts[n * 2 - 1]); }
      for (let k = z ? 0 : 1; k < segs; k++) { const [a, b] = dir[(k + segs - 1) % segs], [c, d] = dir[k], x = pts[k * 2], y = pts[k * 2 + 1], cr = a * d - b * c, dot = a * c + b * d; if (Math.abs(cr) < 1e-6 && dot > 0) continue; if (g.join === 1) { if (dot < .98) disc(x, y); else poly([x, y, x + b * h * Math.sign(cr), y - a * h * Math.sign(cr), x + d * h * Math.sign(cr), y - c * h * Math.sign(cr)]); continue; } const s = Math.sign(cr) || 1, p1 = [x + b * h * s, y - a * h * s], p2 = [x + d * h * s, y - c * h * s], half = Math.sqrt(Math.max(0, (1 + dot) / 2)); if (g.join === 0 && half > 1e-6 && 1 / half <= g.miter) { const mx = (b + d) * s, my = -(a + c) * s, l = Math.hypot(mx, my) || 1; poly([x, y, p1[0], p1[1], x + mx / l * h / half, y + my / l * h / half, p2[0], p2[1]]); } else poly([x, y, p1[0], p1[1], p2[0], p2[1]]); }
    }
    return map(out, g.m);
  }

  finishPage(keep = false) { const l = this.page; this.onPage(l, this.media); if (!keep) { this.page = new Layer(this.glyphs); this.pageNo++; } }
  image(o: { w: number; h: number; bpc: number; m: ArrayLike<number>; sp: Space | null; decode?: number[]; src: Obj[]; smooth?: boolean; key?: number[]; mask?: { w: number; h: number; a: Uint8Array } }) {
    const { w, h, bpc, sp } = o, n = sp ? sp.n : 1, vm = this.vm, im = inv(o.m); if (!(w >= 0 && h >= 0) || ![1, 2, 4, 8, 12, 16].includes(bpc)) fail('rangecheck', 'image'); if (w * h > 1.2e8) fail('limitcheck', 'image'); if (!im) return; const g = this.g, m = mul(im, g.m), multi = o.src.length > 1, f = o.src[0];
    const usual = !o.decode || o.decode.every((v, i) => v === (i & 1)); if (!w || !h) return;
    if (f instanceof Dct && !multi && sp && (sp === Gray || sp === Rgb || (sp.n === 3 && !sp.range && sp.name !== 'DeviceN') || sp.name === 'CalGray') && bpc === 8 && usual && !o.key && !o.mask && !g.tr && !f.end) { const j = f.raw(), i = jpegInfo(j); if (i && i.w === w && i.h === h && i.n === n && f.std) { f.finish(); this.page.image({ w, h, jpeg: j, m, clip: g.clip, smooth: true }); return; } }
    const planes = multi ? n : 1, row = Math.ceil(w * bpc * (multi ? 1 : n) / 8), size = row * h, data: Uint8Array[] = [];
    for (let i = 0; i < planes; i++) data.push(new Uint8Array(size)); const got = new Array<number>(planes).fill(0);
    for (let dry = 0; got[planes - 1] < size && dry < 2;) { let any = false; for (let i = 0; i < planes; i++) { const s = o.src[i]; let b: Bytes; if (s instanceof File) b = s.read(size - got[i]); else if (s instanceof Str) b = s.b; else { vm.call(s); const r = vm.pop(); b = r instanceof Str ? r.b : fail('typecheck', 'image'); } if (b.length) { any = true; const c = b.subarray(0, size - got[i]); data[i].set(c, got[i]); got[i] += c.length; } } if (!any) dry = 2; }
    for (const s of o.src) if (s instanceof File && s.src) s.finish(); const rows = Math.min(h, Math.ceil(Math.min(...got) / row)); if (!rows) return;
    // Pictures finer than any screen are halved until they fit.
    const step = Math.max(1, Math.ceil(Math.sqrt(w * h / 2.4e7))), W = Math.floor(w / step), H = Math.floor(rows / step); if (!W || !H) return; const px = new Uint8ClampedArray(W * H * 4), mx = 2 ** bpc - 1; let dec = o.decode;
    if (!sp) {
      const on = dec && dec[0] === 1 ? 1 : 0, k = this.ink(); if (k === null) return; const c = k ? parseInt(k.slice(1), 16) : 0, cur = k === 'currentColor';
      if (!k || cur || (this.depth && w < 400)) { const p = trace(data[0], w, rows, row, on, m); if (k && !cur) this.page.fill(p, true, `fill="${k}"`, g.clip); else if (cur) this.page.fill(p, true, 'fill="currentColor"', g.clip); else this.fill(true, p); return; }
      if (step === 1) for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) { px[i] = c >> 16; px[i + 1] = c >> 8 & 255; px[i + 2] = c & 255; if ((data[0][y * row + (x >> 3)] >> 7 - (x & 7) & 1) === on) px[i + 3] = 255; }
      else for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) { let s = 0; for (let v = 0; v < step; v++) for (let u = 0; u < step; u++) { const X = x * step + u; if ((data[0][(y * step + v) * row + (X >> 3)] >> 7 - (X & 7) & 1) === on) s++; } px[i] = c >> 16; px[i + 1] = c >> 8 & 255; px[i + 2] = c & 255; px[i + 3] = s * 255 / (step * step); }
      this.page.image({ w: W, h: H, rgba: px, m: mul([step, 0, 0, step, 0, 0], m), clip: g.clip, smooth: true }); return;
    }
    const idx = sp.name === 'Indexed'; if (!dec && idx) dec = [0, mx]; if (!dec && sp.range) dec = sp.range.flat(); if (dec && dec.length < n * 2) dec = undefined;
    const get = (d: Uint8Array, r: number, i: number) => { if (bpc === 8) return d[r + i]; if (bpc === 1) return d[r + (i >> 3)] >> 7 - (i & 7) & 1; if (bpc === 4) return i & 1 ? d[r + (i >> 1)] & 15 : d[r + (i >> 1)] >> 4; if (bpc === 2) return d[r + (i >> 2)] >> 6 - 2 * (i & 3) & 3; if (bpc === 16) return d[r + 2 * i] << 8 | d[r + 2 * i + 1]; const p = r + (i * 3 >> 1); return i & 1 ? (d[p] & 15) << 8 | d[p + 1] : d[p] << 4 | d[p + 1] >> 4; };
    const c = new Array<number>(n), raw = new Array<number>(n), tr = g.tr ? Uint8Array.from({ length: 256 }, (_, i) => this.transfer([i, i, i])[0]) : null, lut = n === 1 && bpc <= 8 ? Array.from({ length: mx + 1 }, (_, i) => sp.rgb([dec ? dec[0] + i / mx * (dec[1] - dec[0]) : i / mx])) : null; let last = -1, lr: RGB = [0, 0, 0]; const fast = sp === Rgb && bpc === 8 && usual;
    for (let y = 0, i = 0; y < H; y++) { const r = y * step * row; for (let x = 0; x < W; x++, i += 4) {
      const X = x * step; let id = 0; for (let k = 0; k < n; k++) { const v = multi ? get(data[k], r, X) : get(data[0], r, X * n + k); raw[k] = v; id = id * 256 + v; }
      let q: RGB; if (fast) { px[i] = raw[0]; px[i + 1] = raw[1]; px[i + 2] = raw[2]; } else { if (lut) q = lut[raw[0]]; else if (id === last && n < 7) q = lr; else { for (let k = 0; k < n; k++) c[k] = dec ? dec[2 * k] + raw[k] / mx * (dec[2 * k + 1] - dec[2 * k]) : raw[k] / mx; q = sp === Cmyk || sp.name === 'CIEBasedDEFG' ? cmyk(c[0], c[1], c[2], c[3]) : sp.rgb(c); last = id; lr = q; } px[i] = q[0]; px[i + 1] = q[1]; px[i + 2] = q[2]; }
      if (tr) { px[i] = tr[px[i]]; px[i + 1] = tr[px[i + 1]]; px[i + 2] = tr[px[i + 2]]; }
      px[i + 3] = 255; if (o.key) { const t = o.key; if (raw.every((v, k) => t.length === n ? v === t[k] : v >= t[2 * k] && v <= t[2 * k + 1])) px[i + 3] = 0; } if (o.mask) px[i + 3] = o.mask.a[Math.min(o.mask.h - 1, Math.floor((y + .5) * step / h * o.mask.h)) * o.mask.w + Math.min(o.mask.w - 1, Math.floor((x + .5) / W * o.mask.w))];
    } }
    this.page.image({ w: W, h: H, rgba: px, m: mul([step, 0, 0, step, 0, 0], m), clip: g.clip, smooth: !!o.smooth });
  }
}

const isRect = (p: Path, b: Box) => { const e = .05; if (p.length < 12 || p.length > 17 || p[0] !== 0) return false; let n = 0, px = 0, py = 0; for (let i = 0; i < p.length; i += LEN[p[i]]) { const o = p[i]; if (o === 3) continue; if (o === 2 || (o === 0 && i)) return false; const x = p[i + 1], y = p[i + 2]; if (!((Math.abs(x - b[0]) < e || Math.abs(x - b[2]) < e) && (Math.abs(y - b[1]) < e || Math.abs(y - b[3]) < e))) return false; if (n && Math.abs(x - px) > e && Math.abs(y - py) > e) return false; px = x; py = y; n++; } return n >= 4; };
export function flatten(p: Path, tol = 1): Path { const o: Path = []; let x = 0, y = 0, sx = 0, sy = 0; for (let i = 0; i < p.length;) { const k = p[i]; if (k === 2) { const [a, b, c, d, e, f] = p.slice(i + 1, i + 7), dev = Math.max(Math.hypot(a - x, b - y), Math.hypot(c - a, d - b), Math.hypot(e - c, f - d)), n = Math.min(64, Math.max(2, Math.ceil(Math.sqrt(dev / tol)))); for (let j = 1; j <= n; j++) { const t = j / n, s = 1 - t; o.push(1, s * s * s * x + 3 * s * s * t * a + 3 * s * t * t * c + t * t * t * e, s * s * s * y + 3 * s * s * t * b + 3 * s * t * t * d + t * t * t * f); } x = e; y = f; } else if (k === 3) { o.push(3); x = sx; y = sy; } else { o.push(k, p[i + 1], p[i + 2]); x = p[i + 1]; y = p[i + 2]; if (k === 0) { sx = x; sy = y; } } i += LEN[k]; } return o; }

/** Walks round the ink of a one-bit picture. Letters scanned into old fonts become shapes, with their stairs cut at the middle. */
export function trace(d: Uint8Array, w: number, h: number, row: number, on: number, m: ArrayLike<number>): Path {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && (d[y * row + (x >> 3)] >> 7 - (x & 7) & 1) === on, W = w + 1, seen = new Uint8Array(W * (h + 1)), out: Path = [];   // seen: an edge that starts here going down has been walked
  if (w * h > 4e6) return out; const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
  for (let y0 = 0; y0 < h; y0++) for (let x0 = 0; x0 < w; x0++) {
    if (!at(x0, y0) || at(x0, y0 - 1) || seen[y0 * W + x0] & 1) continue; const c: number[] = []; let x = x0, y = y0, k = 0;   // ink on the right hand
    do { if (k === 0) seen[y * W + x] |= 1; c.push(x, y); x += DX[k]; y += DY[k]; const ahead = k === 0 ? [at(x, y - 1), at(x, y)] : k === 1 ? [at(x, y), at(x - 1, y)] : k === 2 ? [at(x - 1, y), at(x - 1, y - 1)] : [at(x - 1, y - 1), at(x, y - 1)]; k = !ahead[1] ? k + 1 & 3 : ahead[0] ? k + 3 & 3 : k; } while (!(x === x0 && y === y0 && k === 0) && c.length < 4e6);
    const n = c.length / 2, big = n > 12, q: number[] = []; if (big) { for (let i = 0; i < n; i++) { const j = (i + 1) % n; q.push((c[i * 2] + c[j * 2]) / 2, (c[i * 2 + 1] + c[j * 2 + 1]) / 2); } } else q.push(...c);
    const l = q.length / 2; let first = true; for (let i = 0; i < l; i++) { const a = (i + l - 1) % l, b = (i + 1) % l; if (Math.abs((q[i * 2] - q[a * 2]) * (q[b * 2 + 1] - q[i * 2 + 1]) - (q[i * 2 + 1] - q[a * 2 + 1]) * (q[b * 2] - q[i * 2])) < 1e-9) continue; const X = q[i * 2], Y = q[i * 2 + 1]; out.push(first ? 0 : 1, m[0] * X + m[2] * Y + m[4], m[1] * X + m[3] * Y + m[5]); first = false; } if (!first) out.push(3);
  }
  return out;
}

function ops(G: Gfx) {
  const vm = G.vm, op = (n: string, f: () => void) => vm.def(n, f), num = () => vm.num(), many = (...v: number[]) => v.forEach(x => vm.push(real(x)));
  const setM = (a: Arr, m: ArrayLike<number>) => { if (a.n < 6) fail('rangecheck'); for (let i = 0; i < 6; i++) a.a[a.o + i] = real(m[i]); vm.push(new Arr(a.a, a.x, a.o, 6)); }, mat = (a: Arr): M6 => { if (a.n !== 6) fail('rangecheck'); return nums(a) as M6; };
  op('gsave', () => G.push()); op('grestore', () => G.pop()); op('grestoreall', () => { while (G.stack.length && G.stack[G.stack.length - 1].kind === 0) G.stack.pop(); G.pop(); }); op('initgraphics', () => { const f = G.g.font, c = G.g.clip; G.g = G.start(); G.g.font = f; if (G.depth) G.g.clip = c; });
  op('gstate', () => { const d = vm.fresh(); d.tag = { ...G.g, p: G.g.p.slice() }; vm.push(d); }); op('currentgstate', () => { const d = vm.dict(); d.tag = { ...G.g, p: G.g.p.slice() }; vm.push(d); }); op('setgstate', () => { const d = vm.dict(), t = d.tag as State; if (t?.m) G.g = { ...t, p: t.p.slice(), kind: 0 }; });
  op('matrix', () => vm.push(new Arr([1, 0, 0, 1, 0, 0].map(real)))); op('identmatrix', () => setM(vm.arr(), [1, 0, 0, 1, 0, 0])); op('currentmatrix', () => setM(vm.arr(), G.g.m)); op('defaultmatrix', () => setM(vm.arr(), G.base)); op('initmatrix', () => { G.g.m = [...G.base]; }); op('setmatrix', () => { G.g.m = mat(vm.arr()); });
  op('concat', () => { G.g.m = mul(mat(vm.arr()), G.g.m); }); op('concatmatrix', () => { const c = vm.arr(), b = mat(vm.arr()), a = mat(vm.arr()); setM(c, mul(a, b)); }); op('invertmatrix', () => { const b = vm.arr(), a = mat(vm.arr()); setM(b, inv(a) ?? fail('undefinedresult', 'invertmatrix')); });
  const withArr = (n: string, k: number, f: (v: number[]) => M6) => { op(n, () => { const o = vm.pop(); if (o instanceof Arr) setM(o, f(vm.nums(k))); else { vm.sp++; G.g.m = mul(f(vm.nums(k)), G.g.m); } }); };
  withArr('translate', 2, v => [1, 0, 0, 1, v[0], v[1]]); withArr('scale', 2, v => [v[0], 0, 0, v[1], 0, 0]); withArr('rotate', 1, v => { const r = (v[0] % 360 + 360) % 360, c = r === 90 || r === 270 ? 0 : r === 180 ? -1 : Math.cos(r * D), s = r === 180 ? 0 : r === 90 ? 1 : r === 270 ? -1 : Math.sin(r * D); return [c, s, -s, c, 0, 0]; });
  const xf = (n: string, back: boolean, dist: boolean) => op(n, () => { const o = vm.pop(); let m: ArrayLike<number> = G.g.m; if (o instanceof Arr) m = mat(o); else vm.sp++; const [x, y] = vm.nums(2); if (back) m = inv(m) ?? fail('undefinedresult', n); many(m[0] * x + m[2] * y + (dist ? 0 : m[4]), m[1] * x + m[3] * y + (dist ? 0 : m[5])); });
  xf('transform', false, false); xf('dtransform', false, true); xf('itransform', true, false); xf('idtransform', true, true);

  op('newpath', () => G.fresh()); op('currentpoint', () => many(...G.here())); op('moveto', () => { const [x, y] = vm.nums(2); G.move(x, y); }); op('lineto', () => { const [x, y] = vm.nums(2); G.line(x, y); }); op('curveto', () => { const v = vm.nums(6); G.curve(v[0], v[1], v[2], v[3], v[4], v[5]); }); op('closepath', () => G.close());
  const rel = (dx: number, dy: number): [number, number] => { const m = G.g.m; if (!G.g.at) fail('nocurrentpoint'); return [G.g.x + m[0] * dx + m[2] * dy, G.g.y + m[1] * dx + m[3] * dy]; };
  op('rmoveto', () => { const [x, y] = vm.nums(2); G.moveD(...rel(x, y)); }); op('rlineto', () => { const [x, y] = vm.nums(2); G.lineD(...rel(x, y)); }); op('rcurveto', () => { const v = vm.nums(6), [x, y] = G.here(); G.curve(v[0] + x, v[1] + y, v[2] + x, v[3] + y, v[4] + x, v[5] + y); });
  op('arc', () => { const v = vm.nums(5); G.arc(v[0], v[1], v[2], v[3], v[4], false); }); op('arcn', () => { const v = vm.nums(5); G.arc(v[0], v[1], v[2], v[3], v[4], true); });
  const arct = () => { const [x1, y1, x2, y2, r] = vm.nums(5), [x0, y0] = G.here(), a = Math.atan2(y0 - y1, x0 - x1), b = Math.atan2(y2 - y1, x2 - x1); let t = b - a; while (t > Math.PI) t -= 2 * Math.PI; while (t < -Math.PI) t += 2 * Math.PI; const h = Math.abs(t) / 2, tn = Math.tan(h); if (!(tn > 1e-9) || Math.abs(t) > Math.PI - 1e-6 || !r) { G.line(x1, y1); return [x1, y1, x1, y1]; } const l = r / tn, ax = x1 + l * Math.cos(a), ay = y1 + l * Math.sin(a), bx = x1 + l * Math.cos(b), by = y1 + l * Math.sin(b), q = r / Math.sin(h), cx = x1 + q * Math.cos(a + t / 2), cy = y1 + q * Math.sin(a + t / 2); G.arc(cx, cy, r, Math.atan2(ay - cy, ax - cx) / D, Math.atan2(by - cy, bx - cx) / D, t > 0); return [ax, ay, bx, by]; };
  op('arct', () => { arct(); }); op('arcto', () => many(...arct()));
  op('flattenpath', () => G.take(flatten(G.g.p))); op('reversepath', () => { const subs: number[][] = [], z: boolean[] = [], p = flatten(G.g.p); for (let i = 0; i < p.length; i += LEN[p[i]]) if (p[i] === 0) { subs.push([p[i + 1], p[i + 2]]); z.push(false); } else if (p[i] === 1) subs[subs.length - 1].push(p[i + 1], p[i + 2]); else z[z.length - 1] = true; G.take(subs.flatMap((s, k) => { const o: number[] = []; for (let i = s.length - 2; i >= 0; i -= 2) o.push(o.length ? 1 : 0, s[i], s[i + 1]); if (z[k]) o.push(3); return o; })); });
  op('strokepath', () => G.take(G.outline(G.g.p))); op('ustrokepath', () => { upath(vm.pop()); G.take(G.outline(G.g.p)); });
  op('pathbbox', () => { if (!G.g.p.length) fail('nocurrentpoint', 'pathbbox'); const i = inv(G.g.m) ?? fail('undefinedresult'), b = boxOf(G.g.p); many(...boxOf(map(rectPath(b), i))); });
  op('clippath', () => { const c = G.g.clip; G.take(c ? (c.rect ? rectPath(meet(c.box, G.room())) : c.p.slice()) : rectPath(G.bounds.map(v => v * S) as Box)); });
  op('pathforall', () => { const [m, l, c, z] = [vm.pop(), vm.pop(), vm.pop(), vm.pop()].reverse(), i = inv(G.g.m) ?? fail('undefinedresult'), p = map(G.g.p, i); let k = 0; vm.loop(() => { if (k >= p.length) return vm.done(); const o = p[k], n = LEN[o]; for (let j = 1; j < n; j++) vm.push(real(p[k + j])); k += n; vm.exec([m, l, c, z][o]); }); });
  op('setbbox', () => { vm.nums(4); }); op('ucache', () => { }); op('ucachestatus', () => { vm.push(new Mark()); });
  op('clip', () => G.clipTo(G.g.p, false)); op('eoclip', () => G.clipTo(G.g.p, true)); op('initclip', () => { G.g.clip = null; }); op('clipsave', () => { }); op('cliprestore', () => { });
  op('fill', () => { G.fill(false); G.fresh(); }); op('eofill', () => { G.fill(true); G.fresh(); }); op('stroke', () => { G.stroke(); G.fresh(); });
  op('erasepage', () => { if (!G.depth) { G.page = new Layer(G.glyphs); } }); op('showpage', () => { if (G.depth) return; G.finishPage(); vm.pause = true; const f = G.g.font; G.g = { ...G.start(), kind: 0 }; G.g.font = f; }); op('copypage', () => { if (G.depth) return; G.finishPage(true); });

  /* Rectangles and user paths */
  const numbers = (o: Obj): number[] => { if (o instanceof Arr) return nums(o); if (o instanceof Str) { const b = o.b, v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (b[0] !== 149) fail('typecheck'); const r = b[1], le = r > 127, k = r & 127, n = v.getUint16(2, le), out: number[] = []; for (let i = 0; i < n; i++) out.push(k < 32 ? v.getInt32(4 + i * 4, le) / 2 ** k : k < 48 ? v.getInt16(4 + i * 2, le) / 2 ** (k - 32) : v.getFloat32(4 + i * 4, le)); return out; } return fail('typecheck'); };
  const rects = (): Path => { const o = vm.pop(); let v: number[]; if (isNum(o)) { vm.sp++; v = vm.nums(4); } else v = numbers(o); const p: Path = []; for (let i = 0; i + 3 < v.length; i += 4) { const [x, y, w, h] = v.slice(i, i + 4); p.push(0, x, y, 1, x + w, y, 1, x + w, y + h, 1, x, y + h, 3); } return map(p, G.g.m); };
  op('rectfill', () => G.fill(false, rects())); op('rectclip', () => { G.clipTo(rects(), false); G.fresh(); }); op('rectstroke', () => { const o = vm.pop(); let m: M6 | null = null; if (o instanceof Arr && o.n === 6 && vm.sp >= 1 && (isNum(vm.s[vm.sp - 1]) ? vm.sp >= 4 : vm.s[vm.sp - 1] instanceof Arr || vm.s[vm.sp - 1] instanceof Str)) m = mat(o); else vm.sp++; const p = rects(), was = G.g.m; if (m) G.g.m = mul(m, was); G.stroke(p); G.g.m = was; });
  const UOP = ['setbbox', 'moveto', 'rmoveto', 'lineto', 'rlineto', 'curveto', 'rcurveto', 'arc', 'arcn', 'arct', 'closepath', 'ucache'], UN = [4, 2, 2, 2, 2, 6, 6, 5, 5, 5, 0, 0], sysOp = (n: string) => { const o = vm.sys.m.get(n); vm.exec(o!); };
  const upath = (o: Obj, keep = false) => { if (!keep) G.fresh(); if (!(o instanceof Arr)) fail('typecheck'); const a = o as Arr; if (a.n === 2 && (a.at(0) instanceof Arr || a.at(0) instanceof Str) && a.at(1) instanceof Str) { const v = numbers(a.at(0)); let i = 0, rep = 1; for (const c of (a.at(1) as Str).b) { if (c > 32) { rep = c - 32; continue; } for (let k = 0; k < rep; k++) { for (let j = 0; j < UN[c]; j++) vm.push(real(v[i++] ?? 0)); if (UOP[c]) sysOp(UOP[c]); } rep = 1; } return; } for (const x of a.list()) { if (isNum(x)) vm.push(x); else if (UOP.includes(x instanceof Name ? x.s : (x as { n?: string }).n ?? '')) sysOp(x instanceof Name ? x.s : (x as { n: string }).n); else fail('typecheck', 'upath'); } };
  op('uappend', () => upath(vm.pop(), true)); const uop = (n: string, f: () => void) => op(n, () => { const o = vm.pop(); G.push(); upath(o); f(); G.pop(); }); uop('ufill', () => G.fill(false)); uop('ueofill', () => G.fill(true)); op('ustroke', () => { let o = vm.pop(), m: M6 | null = null; const below = vm.s[vm.sp - 1]; if (o instanceof Arr && o.n === 6 && o.list().every(isNum) && vm.sp && below instanceof Arr) { m = mat(o); o = vm.pop(); } G.push(); upath(o); if (m) G.g.m = mul(m, G.g.m); G.stroke(); G.pop(); });
  op('upath', () => { const c = vm.bool(), b = boxOf(G.g.p), i = inv(G.g.m) ?? fail('undefinedresult'), a: Obj[] = c ? [exe('ucache')] : []; if (!G.g.p.length) fail('nocurrentpoint'); a.push(...boxOf(map(rectPath(b), i)).map(real), exe('setbbox')); const p = map(G.g.p, i); for (let k = 0; k < p.length; k += LEN[p[k]]) { for (let j = 1; j < LEN[p[k]]; j++) a.push(real(p[k + j])); a.push(exe(['moveto', 'lineto', 'curveto', 'closepath'][p[k]])); } vm.push(new Arr(a, true)); });
  for (const n of ['infill', 'ineofill', 'instroke']) op(n, () => { const o = vm.pop(); if (isNum(o)) vm.pop(); vm.push(false); }); for (const n of ['inufill', 'inueofill', 'inustroke']) op(n, () => { vm.pop(); const o = vm.pop(); if (isNum(o)) vm.pop(); vm.push(false); });

  /* Pen */
  op('setlinewidth', () => { G.g.lw = Math.abs(num()); }); op('currentlinewidth', () => many(G.g.lw)); op('setlinecap', () => { G.g.cap = vm.int(); }); op('currentlinecap', () => vm.push(G.g.cap)); op('setlinejoin', () => { G.g.join = vm.int(); }); op('currentlinejoin', () => vm.push(G.g.join)); op('setmiterlimit', () => { G.g.miter = num(); }); op('currentmiterlimit', () => many(G.g.miter));
  op('setdash', () => { const o = num(), a = nums(vm.arr()); if (a.some(v => v < 0)) fail('rangecheck', 'setdash'); G.g.dash = a.length % 2 && a.length > 1 ? [...a, ...a] : a; G.g.off = o; }); op('currentdash', () => { vm.push(new Arr(G.g.dash.map(real))); many(G.g.off); });
  op('setflat', () => { G.g.flat = num(); }); op('currentflat', () => many(G.g.flat)); op('setstrokeadjust', () => { G.g.sa = vm.bool(); }); op('currentstrokeadjust', () => vm.push(G.g.sa)); op('setsmoothness', () => { num(); }); op('currentsmoothness', () => many(.02));

  /* Colour */
  op('setgray', () => G.setColor(Gray, [num()])); op('setrgbcolor', () => G.setColor(Rgb, vm.nums(3))); op('setcmykcolor', () => G.setColor(Cmyk, vm.nums(4))); op('sethsbcolor', () => { const v = vm.nums(3); G.setColor(Rgb, hsb(v[0], v[1], v[2])); });
  const rgb = (): RGB => { const g = G.g; return g.pat ? [0, 0, 0] : g.sp.rgb(g.c).map(v => v / 255) as RGB; };
  op('currentgray', () => { const g = G.g; if (g.sp === Gray) return many(g.c[0]); const [a, b, c] = rgb(); many(.3 * a + .59 * b + .11 * c); }); op('currentrgbcolor', () => { const g = G.g; many(...(g.sp === Rgb ? g.c : rgb())); });
  op('currentcmykcolor', () => { const g = G.g; if (g.sp === Cmyk) return many(...g.c); if (g.sp === Gray) return many(0, 0, 0, 1 - g.c[0]); const [a, b, c] = rgb(), k = 1 - Math.max(a, b, c); many(1 - a - k, 1 - b - k, 1 - c - k, k); }); op('currenthsbcolor', () => { const [r, g, b] = rgb(), mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); let h = 0; if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; many(h / 6, mx ? d / mx : 0, mx); });
  op('setcolorspace', () => { const o = vm.pop(); G.setSpace(makeSpace(vm, o)); }); op('currentcolorspace', () => { const s = G.g.sp.src; vm.push(s instanceof Arr ? s : new Arr([s])); });
  op('setcolor', () => { const g = G.g, sp = g.sp; if (sp.name === 'Pattern') { const d = vm.dict(); const c = sp.base && val(d.get('PaintType') ?? 1) === 2 ? vm.nums(sp.base.n) : []; if (!G.frozen) { g.pat = d; g.c = c; g.ink = null; } return; } const c = vm.nums(sp.n); if (!G.frozen) { g.c = c; g.ink = null; g.pat = null; } }); op('currentcolor', () => { many(...G.g.c); if (G.g.pat) vm.push(G.g.pat); });
  op('setpattern', () => { const d = vm.dict(), g = G.g, b = g.sp.name === 'Pattern' ? g.sp.base : g.sp, c = val(d.get('PaintType') ?? 1) === 2 && b ? (isNum(vm.s[vm.sp - 1]) && g.sp.name === 'Pattern' ? vm.nums(b.n) : g.c) : []; if (G.frozen) return; g.sp = PatternSpace(b); g.c = c; g.pat = d; g.ink = null; });
  op('makepattern', () => { const m = mat(vm.arr()), d = vm.dict(), n = vm.fresh(d.max + 4); n.m = new Map(d.m); n.m.set('#m', new Arr(mul(m, G.g.m).map(real))).set('Implementation', null); vm.push(n); }); op('execform', () => { const d = vm.dict(); G.push(); const n = G.stack.length; G.g.m = mul(nums(d.get('Matrix')), G.g.m); const b = nums(d.get('BBox')); G.clipTo(map(rectPath(b as Box), G.g.m), false); G.fresh(); vm.call(d.get('PaintProc')!, d); G.stack.length = n; G.pop(); });
  op('shfill', () => { const d = vm.dict(); shade(G, d, G.g.m, false); });
  op('settransfer', () => { const o = vm.pop(); G.g.tr = o instanceof Arr && o.n ? o : null; if (!G.frozen) G.g.ink = null; }); op('currenttransfer', () => vm.push(G.g.tr ?? new Arr([], true))); op('setcolortransfer', () => { const o = vm.pop(); vm.pop(); vm.pop(); vm.pop(); G.g.tr = o instanceof Arr && o.n ? o : null; if (!G.frozen) G.g.ink = null; }); op('currentcolortransfer', () => { for (let i = 0; i < 4; i++) vm.push(G.g.tr ?? new Arr([], true)); });
  const keep: Record<string, Obj[]> = { screen: [60, 45, new Arr([exe('exch'), exe('pop')], true)], colorscreen: [], blackgeneration: [new Arr([], true)], undercolorremoval: [new Arr([], true)], colorrendering: [vm.fresh()], halftone: [vm.fresh()], overprint: [false], halftonephase: [0, 0] }; keep.colorscreen = [...keep.screen, ...keep.screen, ...keep.screen, ...keep.screen]; (keep.halftone[0] as Dict).m.set('HalftoneType', 1).set('Frequency', 60).set('Angle', 45).set('SpotFunction', new Arr([exe('exch'), exe('pop')], true)); (keep.colorrendering[0] as Dict).m.set('ColorRenderingType', 1);
  // Printers walk the screen's cell when it is set, and some programs count their pattern's dots as it happens.
  const cell = (p: Obj) => { if (!(p instanceof Arr) || p.n < 4) return; const b = vm.sp; try { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { vm.push((x + .5) / 4 - 1); vm.push((y + .5) / 4 - 1); vm.call(p); vm.sp = b; } } catch (e) { if (!(e instanceof PSError)) throw e; } vm.sp = b; };
  for (const [n, v] of Object.entries(keep)) { op(`set${n}`, () => { const o: Obj[] = []; for (let i = 0; i < v.length; i++) o.unshift(vm.pop()); keep[n] = o; if (n === 'screen') cell(o[2]); }); op(`current${n}`, () => { for (const o of keep[n]) vm.push(o); }); }

  /* Pictures */
  const src = (o: Obj): Obj[] => o instanceof Arr && !o.x ? o.list() : [o];
  op('image', () => {
    const o = vm.pop(); if (!(o instanceof Dict)) { const m = nums(vm.arr()), [w, h, b] = vm.nums(3); G.image({ w, h, bpc: b, m, sp: Gray, src: [o] }); return; }
    const get = (d: Dict, k: string) => d.get(k), type = val(get(o, 'ImageType') ?? 1);
    const base = (d: Dict) => ({ w: val(get(d, 'Width')), h: val(get(d, 'Height')), bpc: val(get(d, 'BitsPerComponent') ?? 1), m: nums(get(d, 'ImageMatrix')), decode: d.get('Decode') instanceof Arr ? nums(d.get('Decode')) : undefined, smooth: d.get('Interpolate') === true, src: src(get(d, 'DataSource') ?? null) });
    if (G.g.sp.name === 'Pattern') return fail('undefined', 'image');
    if (type === 3) {
      const dd = o.get('DataDict') as Dict, md = o.get('MaskDict') as Dict, it = val(o.get('InterleaveType')), a = base(dd), b = { ...base(md), bpc: val(md.get('BitsPerComponent') ?? 1) }, inv1 = b.decode ? b.decode[0] === 1 : false, n = G.g.sp.n, al = new Uint8Array(b.w * b.h), row = Math.ceil(b.w * b.bpc / 8), bitsAt = (d: Bytes, x: number) => b.bpc === 8 ? d[x] : d[x >> 3] >> 7 - (x & 7) & 1; if (b.w * b.h > 6e7 || a.w * a.h > 6e7) fail('limitcheck');
      const next = (s: Obj) => { let q: Bytes = new Uint8Array(0), at = 0; return (k: number) => { const out = new Uint8Array(k); let i = 0; if (s instanceof File) { out.set(s.read(k)); return out; } while (i < k) { if (at >= q.length) { if (s instanceof Str) q = s.b; else { vm.call(s); q = vm.str().b.slice(); } at = 0; if (!q.length) break; } const c = q.subarray(at, at + k - i); out.set(c, i); i += c.length; at += c.length; } return out; }; };
      const rd = next(a.src[0]), drow = Math.ceil(a.w * a.bpc * n / 8), line = (y: number, d: Bytes) => { for (let x = 0; x < b.w; x++) al[y * b.w + x] = (bitsAt(d, x) !== 0) === inv1 ? 255 : 0; };
      if (it === 3) { const mr = next(b.src[0]); const d = rd(drow * a.h); for (let y = 0; y < b.h; y++) line(y, mr(row)); G.image({ ...a, src: [new Str(d)], sp: G.g.sp, mask: { w: b.w, h: b.h, a: al } }); }
      else if (it === 2) { const d = new Uint8Array(drow * a.h), per = b.h / a.h; let my = 0; for (let y = 0; y < a.h; y++) { if (per >= 1) for (let k = 0; k < per; k++) line(my++, rd(row)); else if (y % Math.round(1 / per) === 0) line(my++, rd(row)); d.set(rd(drow), y * drow); } G.image({ ...a, src: [new Str(d)], sp: G.g.sp, mask: { w: b.w, h: b.h, a: al } }); }
      else { const bp = a.bpc === 12 ? 12 : a.bpc, unit = bp * (n + 1), sr = Math.ceil(a.w * unit / 8), d = new Uint8Array(drow * a.h); if (bp !== 8) fail('rangecheck', 'image'); for (let y = 0; y < a.h; y++) { const q = rd(sr); for (let x = 0; x < a.w; x++) { al[y * a.w + x] = (q[x * (n + 1)] !== 0) === inv1 ? 255 : 0; for (let k = 0; k < n; k++) d[y * drow + x * n + k] = q[x * (n + 1) + k + 1]; } } G.image({ ...a, src: [new Str(d)], sp: G.g.sp, mask: { w: a.w, h: a.h, a: al } }); }
      for (const s of [...a.src, ...b.src]) if (s instanceof File && s.src) s.finish(); return;
    }
    const a = base(o), mk = o.get('MaskColor'); G.image({ ...a, sp: G.g.sp, key: type === 4 && mk instanceof Arr ? nums(mk) : undefined });
  });
  op('imagemask', () => { const o = vm.pop(); if (o instanceof Dict) { G.image({ w: val(o.get('Width')), h: val(o.get('Height')), bpc: 1, m: nums(o.get('ImageMatrix')), sp: null, decode: o.get('Decode') instanceof Arr ? nums(o.get('Decode')) : undefined, src: [src(o.get('DataSource') ?? null)[0]] }); return; } const m = nums(vm.arr()), on = vm.pop(), [w, h] = vm.nums(2); G.image({ w, h, bpc: 1, m, sp: null, decode: on === true || (isNum(on) && val(on) !== 0) ? [1, 0] : [0, 1], src: [o] }); });
  op('colorimage', () => { const n = vm.int(), multi = vm.bool(); if (![1, 3, 4].includes(n)) fail('rangecheck', 'colorimage'); const s: Obj[] = []; for (let i = 0; i < (multi ? n : 1); i++) s.unshift(vm.pop()); const m = nums(vm.arr()), [w, h, b] = vm.nums(3); G.image({ w, h, bpc: b, m, sp: n === 1 ? Gray : n === 3 ? Rgb : Cmyk, src: s }); });

  /* Filters */
  op('filter', () => {
    const n = text(vm.pop()); let p = new Dict(); if (n === 'SubFileDecode') { const o = vm.pop(); let count: number, eod: Bytes; if (o instanceof Dict) { p = o; count = val(p.get('EODCount') ?? 0); eod = p.get('EODString') instanceof Str ? (p.get('EODString') as Str).b : new Uint8Array(); } else { eod = o instanceof Str ? o.b : fail('typecheck', 'filter'); count = vm.int(); if (vm.s[vm.sp - 1] instanceof Dict) vm.pop(); } vm.push(new SubFile(from(vm.pop()), count, eod.slice())); return; }
    if (vm.s[vm.sp - 1] instanceof Dict && vm.sp > 1) p = vm.dict(); if (/Encode$/.test(n)) { while (isNum(vm.s[vm.sp - 1])) vm.pop(); vm.pop(); vm.push(new File()); return; } const s = from(vm.pop()), g = (k: string, d: number) => { const v = p.get(k); return isNum(v) ? val(v) : typeof v === 'boolean' ? +v : d; }; let f: Filter;
    switch (n) {
      case 'ASCIIHexDecode': f = new Hex(s); break; case 'ASCII85Decode': f = new A85(s); break; case 'RunLengthDecode': f = new RunLength(s); break; case 'LZWDecode': f = new Lzw(s, g('EarlyChange', 1)); break; case 'FlateDecode': f = new Flate(s); break;
      case 'DCTDecode': f = new Dct(s, b => decodeJpeg(b, p.m.has('ColorTransform') ? g('ColorTransform', 1) : undefined).data); (f as Dct).std = g('ColorTransform', 1) !== 0; break; case 'CCITTFaxDecode': f = new Ccitt(s, { k: g('K', 0), columns: g('Columns', 1728), rows: g('Rows', 0), black1: !!g('BlackIs1', 0), align: !!g('EncodedByteAlign', 0), eol: !!g('EndOfLine', 0) }); break;
      case 'ReusableStreamDecode': { let d: File = s; const fl = p.get('Filter'), pr = p.get('DecodeParms'); const list = fl instanceof Arr ? fl.list() : fl ? [fl] : [], ps = pr instanceof Arr ? pr.list() : [pr ?? null]; list.forEach((x, i) => { vm.push(d); if (ps[i] instanceof Dict) vm.push(ps[i]!); vm.push(x); vm.exec(vm.sys.m.get('filter')!); d = vm.file(); }); const b = d.all().slice(); if (d !== s) d.finish(); vm.push(new File(b)); return; }
      case 'EexecDecode': f = new Eexec(s); break; default: return fail('undefined', n);
    }
    vm.push((n === 'LZWDecode' || n === 'FlateDecode') && g('Predictor', 1) > 1 ? new Predict(f, g('Predictor', 1), g('Colors', 1), g('BitsPerComponent', 8), g('Columns', 1)) : f);
  });
  const from = (o: Obj): File => o instanceof File ? o : o instanceof Str ? new File(o.b) : o instanceof Arr ? new Feed(() => { vm.call(o); const r = vm.pop(); return r instanceof Str ? r.b.slice() : new Uint8Array(); }) : fail('typecheck', 'filter');

  op('eexec', () => { const f = new Eexec(from(vm.pop())); vm.ds.push(vm.sys); vm.loop(() => { vm.done(); if (vm.ds[vm.ds.length - 1] === vm.sys && vm.ds.length > 3) vm.ds.pop(); }); vm.runFile(f); });

  /* The machine it thinks it prints on */
  const size = (d: Dict) => { const s = d.get('PageSize'); if (s instanceof Arr && s.n === 2) { const [w, h] = nums(s); if (w > 0 && h > 0 && w < 2e4 && h < 2e4) { if (G.sized) G.paper(w, h); } } };
  const dev = vm.fresh(); dev.m.set('PageSize', new Arr(G.media.map(real))).set('HWResolution', new Arr([600, 600].map(real))).set('ProcessColorModel', lit('DeviceCMYK')).set('Policies', vm.fresh()).set('Duplex', false).set('NumCopies', null).set('Install', new Arr([], true)).set('OutputDevice', lit('screen')).set('Separations', false).set('Margins', new Arr([0, 0])).set('ImagingBBox', null).set('Orientation', 0);
  op('currentpagedevice', () => { dev.m.set('PageSize', new Arr(G.media.map(real))); const d = vm.fresh(); d.m = new Map(dev.m); vm.push(d); });
  op('setpagedevice', () => { const d = vm.dict(); for (const [k, v] of d.m) if (k !== 'Install' && k !== 'BeginPage' && k !== 'EndPage') dev.m.set(k, v); if (d.m.has('PageSize')) size(d); if (!G.depth) { const f = G.g.font; G.g = { ...G.start(), kind: 0 }; G.g.font = f; } });
  for (const [n, w, h] of [['letter', 612, 792], ['lettersmall', 612, 792], ['a4', 595, 842], ['a4small', 595, 842], ['a3', 842, 1191], ['a5', 420, 595], ['b4', 729, 1032], ['b5', 516, 729], ['legal', 612, 1008], ['ledger', 1224, 792], ['11x17', 792, 1224], ['tabloid', 792, 1224], ['note', 0, 0]] as [string, number, number][]) { op(n, () => { if (w && G.sized) G.paper(w, h); G.g.clip = null; }); if (w) vm.status.m.set(`${n}tray`, vm.sys.m.get(n)!); }
  const st = vm.status.m; for (const [k, v] of [['product', new Str(new Uint8Array([80, 83]))], ['revision', 1], ['resolution', 600], ['jobname', new Str(new Uint8Array(0))], ['ramsize', 16e6], ['pagecount', 100], ['manualfeed', false], ['waittimeout', 0], ['manualfeedtimeout', 0], ['defaulttimeouts', 0], ['duplexmode', false], ['tumble', false], ['printername', new Str(new Uint8Array(0))], ['papersize', lit('letter')], ['buildtime', 0], ['byteorder', false], ['realformat', new Str(new Uint8Array([73, 69, 69, 69]))]] as [string, Obj][]) st.set(k, v);
  for (const n of ['setduplexmode', 'settumble', 'setpapertray', 'setjobtimeout', 'setprintername', 'setmargins', 'setdoidlefonts', 'setdostartpage', 'sethardwareiomode', 'setsoftwareiomode', 'setresolution', 'setuserdiskpercent']) st.set(n, new Arr([exe('pop')], true)); st.set('setpageparams', new Arr([exe('pop'), exe('pop'), exe('pop'), exe('pop')], true)).set('checkpassword', new Arr([exe('pop'), false], true)).set('exitserver', new Arr([exe('pop')], true));
  op('exitserver', () => { vm.pop(); }); op('nulldevice', () => { }); op('setcachelimit', () => { num(); }); op('setcacheparams', () => { vm.sp = vm.toMark(); }); op('currentcacheparams', () => { vm.push(new Mark()); vm.push(0); vm.push(1250); vm.push(100000); }); op('cachestatus', () => { for (let i = 0; i < 7; i++) vm.push(0); }); op('setucacheparams', () => { vm.sp = vm.toMark(); });
  op('settrapparams', () => { vm.dict(); }); op('settrapzone', () => { G.fresh(); }); op('currenttrapparams', () => vm.push(vm.fresh())); op('framedevice', () => { vm.pop(); vm.pop(); vm.pop(); vm.pop(); });
}
