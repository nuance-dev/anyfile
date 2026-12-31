// Affinity Designer, Photo and Publisher, all versions. Curves, shapes, text and pixels are drawn from the document itself; the small picture that every file carries stands in for the parts that are not.
import type { Bytes, Input, Opened, Page } from '../../core/types.ts';
import { at, boxOf, data, hex, cmyk, ID, image, inv, lab, mul, n2, page, picture, png, type Mat, type Pic } from './draw.ts';
import { face, wide } from './fonts.ts';
import { Box, tree, type Node } from './serif.ts';
import { fit, RIGHT, type Frame, type Look, type Para } from './type.ts';

type Pt = [number, number];
interface Pix extends Pic { x?: number; y?: number }
interface Run { p: Pt[]; closed: boolean }   // point, two handles, point, ...
interface Paint { fill: string; op: number; defs: string; wedges?: string }
const BLEND: Record<number, string> = { 2: 'multiply', 5: 'screen' };
const line = (p: Pt[]): Pt[] => p.flatMap((q, i) => i ? [p[i - 1], q, q] : [q]);
const K = .5522847;
const oval = (x0: number, y0: number, x1: number, y1: number): Pt[] => { const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, a = (x1 - x0) / 2, b = (y1 - y0) / 2; return [[cx + a, cy], [cx + a, cy + b * K], [cx + a * K, cy + b], [cx, cy + b], [cx - a * K, cy + b], [cx - a, cy + b * K], [cx - a, cy], [cx - a, cy - b * K], [cx - a * K, cy - b], [cx, cy - b], [cx + a * K, cy - b], [cx + a, cy - b * K], [cx + a, cy]]; };
const m6 = (x: unknown): Mat => Array.isArray(x) && x.length === 6 && x.every(Number.isFinite) ? [x[0], x[3], x[1], x[4], x[2], x[5]] as Mat : ID;
const size = (m: Mat) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

function round(run: Run, corners: Map<number, number>): Run {
  const p = run.p, n = (p.length - 1) / 3; if (!corners.size || n < 2) return run; const same = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3, straight = (i: number) => { const [a, b, c, d] = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2], p[i * 3 + 3]]; return same(a, b) && same(c, d); }, loop = run.closed && same(p[0], p.at(-1)!);
  const cut = new Map<number, [Pt, Pt, Pt]>(); for (let i = 0; i < (loop ? n : n + 1); i++) {
    const r = corners.get(i * 3); if (!r || !loop && (i === 0 || i === n)) continue; const before = (i + n - 1) % n, after = i % n; if (!straight(before) || !straight(after)) continue; const o = p[i * 3], a = p[before * 3], b = p[after * 3 + 3], la = Math.hypot(a[0] - o[0], a[1] - o[1]), lb = Math.hypot(b[0] - o[0], b[1] - o[1]); if (!la || !lb) continue;
    const u: Pt = [(a[0] - o[0]) / la, (a[1] - o[1]) / la], v: Pt = [(b[0] - o[0]) / lb, (b[1] - o[1]) / lb], ang = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1]))); if (ang < .01 || ang > 3.13) continue; const t = Math.min(r / Math.tan(ang / 2), la / 2, lb / 2), k = 4 / 3 * Math.tan((Math.PI - ang) / 4) * Math.tan(ang / 2);
    cut.set(i, [[o[0] + u[0] * t, o[1] + u[1] * t], [o[0] + v[0] * t, o[1] + v[1] * t], [k, 0]]);
  }
  if (!cut.size) return run; const out: Pt[] = [], go = (...q: Pt[]) => out.push(...q); const first = cut.get(0); out.push(first ? first[1] : p[0]);
  for (let i = 0; i < n; i++) { const j = loop && i === n - 1 ? 0 : i + 1, c = cut.get(j), end = c ? c[0] : p[i * 3 + 3], from = out.at(-1)!; if (straight(i)) go(from, end, end); else go(p[i * 3 + 1], p[i * 3 + 2], end); if (c) { const o = p[i * 3 + 3], k = c[2][0], h = (q: Pt): Pt => [q[0] + (o[0] - q[0]) * k, q[1] + (o[1] - q[1]) * k]; go(h(c[0]), h(c[1]), c[1]); } }
  return { p: out, closed: run.closed };
}

class Drawer {
  pages: Page[] = []; missing = new Set<string>(); fonts = new Set<string>(); private uid = 0; private box: Box; private get: (o: any) => Node | null; doc: Node; private pre: string; private pics = new Map<Node, Promise<Pix | null>>(); private laid = new Map<Node, string>(); private chains = new Map<Node, { n: Node; m: Mat; b: Mat; no: number }[]>(); private no = 1; private small: { pic: Pic; box: number[] } | null = null; private depth: number; flat = false; count = 0; private low = new Set<string>();
  constructor(box: Box, t: ReturnType<typeof tree>, pre: string, depth: number) { this.box = box; this.get = t.get; this.doc = t.doc; this.pre = pre; this.depth = depth; }
  kids(n: Node, k = 'Chld'): Node[] { return (Array.isArray(n[k]) ? n[k] : []).map(this.get).filter(Boolean) as Node[]; }
  id() { return `${this.pre}${this.uid++}`; }

  colour(o: any): { c: string; op: number } | null {
    const n = this.get(o), v = n?._col as number[] | undefined; if (!n || !v) { const inner = n && this.get(n.Colr ?? n.Col ?? n.Base); return inner ? this.colour(inner) : null; }
    switch (n.$) {
      case 'RGBA': return { c: hex(v[0] * 255, v[1] * 255, v[2] * 255), op: v[3] };
      case 'HSLA': { const [h, s, l] = v, f = (k: number) => { const q = (k + h * 12) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(q - 3, 9 - q, 1))); }; return { c: hex(f(0), f(8), f(4)), op: v[3] }; }
      case 'CMYK': return { c: hex(...cmyk(v[0], v[1], v[2], v[3])), op: v[4] ?? 1 };
      case 'LABA': return { c: hex(...lab(v[0] / 655.35, (v[1] - 32768) / 256, (v[2] - 32768) / 256)), op: v[3] / 65535 };
      case 'GRAY': case 'Gray': case 'GREY': return { c: hex(v[0] * 255, v[0] * 255, v[0] * 255), op: v[1] ?? 1 };
    } return null;
  }
  /** m takes the gradient from the object to the page. */
  paint(o: any, m: Mat, area?: number[]): Paint | null {
    const d = this.get(o), f = this.get(d?.FDeF); if (!f || f.$ === 'FilN') return null; if (f.$ === 'FilS') { const c = this.colour(f.Colr); if (!c) { this.missing.add('some colours'); return null; } return { fill: c.c, op: c.op, defs: '' }; }
    if (f.$ !== 'FilG') { this.missing.add('some fills'); return null; }
    const g = this.get(f.Grad), cols = (g?.Cols ?? []).map((c: any) => this.colour(c)), pos = (g?.Posn ?? []) as number[][]; if (!cols.length || cols.some((c: any) => !c)) { this.missing.add('some fills'); return null; }
    const M = mul(m, m6(d!.FDeX)), id = this.id(), mix = (a: { c: string; op: number }, b: { c: string; op: number }, t: number) => { const p = parseInt(a.c.slice(1), 16), q = parseInt(b.c.slice(1), 16), k = (s: number) => (p >> s & 255) * (1 - t) + (q >> s & 255) * t; return { c: hex(k(16), k(8), k(0)), op: a.op * (1 - t) + b.op * t }; };
    const stops: { at: number; c: { c: string; op: number } }[] = []; cols.forEach((c: any, i: number) => { const [a, mid] = pos[i] ?? [i / Math.max(1, cols.length - 1), .5]; stops.push({ at: a, c }); const next = pos[i + 1]; if (next && cols[i + 1] && Math.abs(mid - .5) > .01 && mid > 0 && mid < 1) stops.push({ at: a + (next[0] - a) * mid, c: mix(c, cols[i + 1], .5) }); });
    if (f.Type === 3 && area) {   // around a point: thin slices
      const n = 240, R = 3 * Math.max(...[[0, 1], [2, 1], [0, 3], [2, 3]].map(([i, j]) => { const q = at(inv(M), area[i], area[j]); return Math.hypot(q[0], q[1]); })), pick = (t: number) => { let i = stops.findIndex(s => s.at >= t); if (i < 0) return stops.at(-1)!.c; if (!i) return stops[0].c; const a = stops[i - 1], b = stops[i]; return mix(a.c, b.c, (t - a.at) / (b.at - a.at || 1)); }; let s = '';
      for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI, b = (i + 1.6) / n * 2 * Math.PI, c = pick((i + .5) / n), [p, q, r] = [at(M, 0, 0), at(M, Math.cos(a) * R, Math.sin(a) * R), at(M, Math.cos(b) * R, Math.sin(b) * R)]; s += `<path d="M${n2(p[0])} ${n2(p[1])}L${n2(q[0])} ${n2(q[1])}L${n2(r[0])} ${n2(r[1])}Z" fill="${c.c}"${c.op < 1 ? ` fill-opacity="${n2(c.op)}"` : ''}/>`; }
      return { fill: 'none', op: 1, defs: '', wedges: s };
    }
    if (f.Type > 2) { this.missing.add('some fills'); return null; }
    const inner = stops.map(s => `<stop offset="${n2(Math.max(0, Math.min(1, s.at)))}" stop-color="${s.c.c}"${s.c.op < 1 ? ` stop-opacity="${n2(s.c.op)}"` : ''}/>`).join(''), tr = ` gradientUnits="userSpaceOnUse" gradientTransform="matrix(${M.map(v => Number(v.toFixed(5))).join(' ')})"`;
    return { fill: `url(#${id})`, op: 1, defs: f.Type ? `<radialGradient id="${id}" cx="0" cy="0" r="1"${tr}>${inner}</radialGradient>` : `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"${tr}>${inner}</linearGradient>` };
  }

  outline(n: Node): Run[] | null {
    if (n.$ === 'PCrv') {
      const raw = n.Crvs?.Data as any[]; if (!raw) return null; const runs: Run[] = []; let from = 0; const c = n.Crvs.CnrD as any[] | undefined, corners = new Map<number, number>(); if (c && Array.isArray(c[0])) (c[0] as number[]).forEach((i, k) => { if (c[2]?.[k] === 1) corners.set(i, c[1]?.[k] ?? 0); });
      for (let i = 1; i + 1 < raw.length; i += 2) {
        const all = raw[i + 1] as Uint8Array[]; if (!Array.isArray(all) || all.some(b => b.length < 18)) return null; let a = 0, z = all.length; while (a < z && all[a][17]) a++; while (z > a && all[z - 1][17]) z--;   // handles that point nowhere
        const p = all.slice(a, z).map(b => { const v = new DataView(b.buffer, b.byteOffset, 16); return [v.getFloat64(0, true), v.getFloat64(8, true)] as Pt; }); if (p.length % 3 !== 1) { if (p.length) return null; from += all.length; continue; }
        const run = { p, closed: !!raw[i] }, own = new Map<number, number>(); for (const [k, r] of corners) if (k >= from + a && k < from + z) own.set(k - from - a, r); runs.push(own.size ? round(run, own) : run); from += all.length;
      } return runs;
    }
    const s = this.get(n.Shpe), b = n.ShpB as number[]; if (!s || !b) return null; const [x0, y0, x1, y1] = b, w = x1 - x0, h = y1 - y0, whole = (p: Pt[]): Run[] => [{ p, closed: true }];
    if (s.$ === 'ShpE') return whole(oval(x0, y0, x1, y1));
    if (s.$ === 'ShNR') {
      const run = { p: line([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]), closed: true }, one = s.Lock !== 0, kinds = s.CTyp as number[] | undefined, c = new Map<number, number>(); if (!kinds || !Array.isArray(s.ShCR)) return [run];
      for (let i = 0; i < 4; i++) { const k = kinds[one ? 0 : i], v = s.ShCR[one ? 0 : i] * (s.AbSz ? 1 : Math.min(Math.abs(w), Math.abs(h))); if (k === 4) continue; if (k !== 0) return null; if (v > 0) c.set(i * 3, v); } return [round(run, c)];
    }
    if (s.$ === 'ShPi' && (s.AngE - s.AngS) % (2 * Math.PI) === 0) { const r = [{ p: oval(x0, y0, x1, y1), closed: true }], i = Math.max(0, Math.min(1, s.IRad ?? 0)); if (i) { const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; r.push({ p: oval(cx - w / 2 * i, cy - h / 2 * i, cx + w / 2 * i, cy + h / 2 * i).reverse(), closed: true }); } return r; }
    return null;
  }
  d(runs: Run[], m: Mat) {
    return runs.map(r => { const q = r.p.map(p => at(m, p[0], p[1])); let s = `M${n2(q[0][0])} ${n2(q[0][1])}`; for (let i = 1; i + 2 < q.length; i += 3) { const [a, b, c] = [q[i], q[i + 1], q[i + 2]]; const o = q[i - 1], flat = Math.hypot(a[0] - o[0], a[1] - o[1]) < 1e-6 && Math.hypot(b[0] - c[0], b[1] - c[1]) < 1e-6; s += flat ? `L${n2(c[0])} ${n2(c[1])}` : `C${n2(a[0])} ${n2(a[1])} ${n2(b[0])} ${n2(b[1])} ${n2(c[0])} ${n2(c[1])}`; } return s + (r.closed ? 'Z' : ''); }).join('');
  }

  /** Where the drawing is not understood, that part of the stored picture is shown. */
  stand(b: [number, number][], what: string): string {
    this.missing.add(what); if (!this.small || this.no !== 1) return ''; this.low.add(what); const { pic, box } = this.small, q = boxOf(b), id = this.id(); if (!(q.x1 > q.x0 && q.y1 > q.y0)) return ''; return `<clipPath id="${id}"><path d="M${n2(q.x0)} ${n2(q.y0)}H${n2(q.x1)}V${n2(q.y1)}H${n2(q.x0)}Z"/></clipPath><g clip-path="url(#${id})">${image(pic, box[0], box[1], box[2] - box[0], box[3] - box[1])}</g>`;
  }

  strokes(n: Node, d: string, runs: Run[], m: Mat, base: Mat, area: number[]): string {
    const lines = this.kids(n, 'LILn'), inks = n.LIFl ?? []; let s = ''; lines.forEach((l, i) => {
      const st = this.get(l.LDeL), raw = st?.Data as Bytes | undefined; if (!st || !raw || raw.length < 11 || !raw[10] || !(st.Wght > 0)) return; const p = this.paint(inks[i] ?? inks[0], m, area); if (!p) return; if (raw[10] === 3) this.missing.add('brush strokes'); const w = st.Wght * (l.LDSc ? size(m) : size(base)), side = runs.every(r => r.closed) ? l.LDSa : 0, id = this.id(), dash = raw[10] === 2 ? [2, 2] : null; if (dash) this.missing.add('dashes');
      const el = `<path d="${d}" fill="none" stroke="${p.fill === 'none' ? '#000' : p.fill}" stroke-width="${n2(side ? w * 2 : w)}"${raw[8] === 2 ? ' stroke-linecap="round"' : raw[8] === 1 ? ' stroke-linecap="square"' : ''}${raw[9] === 2 ? ' stroke-linejoin="round"' : raw[9] === 1 ? ' stroke-linejoin="bevel"' : ''}${p.op < 1 ? ` stroke-opacity="${n2(p.op)}"` : ''}${dash ? ` stroke-dasharray="${dash.map(v => n2(Math.max(.1, v * w))).join(' ')}"` : ''}`;
      if (!side) { s += `${p.defs}${el}/>`; return; } const [x0, y0, x1, y1] = area, o = w * 2 + 5, clip = side === 1 ? d : `M${n2(x0 - o)} ${n2(y0 - o)}H${n2(x1 + o)}V${n2(y1 + o)}H${n2(x0 - o)}Z${d}`; s += `${p.defs}<clipPath id="${id}"><path d="${clip}" clip-rule="evenodd"/></clipPath>${el} clip-path="url(#${id})"/>`;
    }); return s;
  }

  async bitmap(o: any, mask = false): Promise<Pix | null> { const n = this.get(o); if (!n) return null; let p = this.pics.get(n); if (!p) this.pics.set(n, p = this.pixels(n, mask).catch(() => null)); return p; }
  async pixels(n: Node, mask: boolean): Promise<Pix | null> {
    if (n.$ === 'EmbR') { return n.Cach ? this.bitmap(n.Cach) : null; }
    const w = n.BmpW, h = n.BmpH, f = n.Frmt; if (!(w > 0 && h > 0 && w <= 60000 && h <= 60000)) return null;
    if (typeof n.Bckg === 'string' && n.Bckg) { const d = await this.box.part(n.Bckg); if (d) for (let i = 0; i < Math.min(400, d.length - 8); i++) if (d[i] === 0xff && d[i + 1] === 0xd8 && d[i + 2] === 0xff || d[i] === 0x89 && d[i + 1] === 0x50 && d[i + 2] === 0x4e && d[i + 3] === 0x47) { const p = await picture(d.subarray(i)); if (p) return { ...p, w, h }; } }
    const across = f === 1 || f === 7 ? 128 : 256, planes = f === 0 || f === 1 ? 4 : f === 4 ? 5 : f === 6 || f === 7 ? 1 : 0; if (!planes) return null;
    // Smaller copies are kept too. A linked picture has only those, and an area bigger than the picture may be set aside with nothing in it.
    let grid: { st: number[]; list: Node[] }[] = [], cols = 0, rows = 0, W = 0, H = 0, level = 0, c0 = 0, r0 = 0, c1 = 0, r1 = 0; for (; level < 12; level++) {
      W = Math.max(1, w >> level); H = Math.max(1, h >> level); const key = (a: string, big: string, c: number) => level ? `${a}${String.fromCharCode(level)}${c}` : `${big}${c}`; cols = n[key('MW', 'TWi', 1)] ?? Math.ceil(W / across); rows = n[key('MH', 'THi', 1)] ?? Math.ceil(H / 256); if (cols * rows > 2e6) continue;
      grid = Array.from({ length: planes }, (_, c) => ({ st: (n[key('MT', 'Sta', c + 1)] ?? []) as number[], list: this.kids(n, key('MI', 'Idx', c + 1)) })); if (!grid[0].st.length) return null; if (grid.some(g => g.st.includes(5))) continue;
      c0 = cols; r0 = rows; c1 = r1 = 0; const a = grid[planes - 1].st; for (let i = 0; i < a.length; i++) if (a[i] > 1 || mask) { const x = i % cols, y = Math.floor(i / cols); c0 = Math.min(c0, x); r0 = Math.min(r0, y); c1 = Math.max(c1, x + 1); r1 = Math.max(r1, y + 1); } if (c1 <= c0) return null; if ((c1 - c0) * (r1 - r0) * across * 256 <= 9e6) break;
    }
    if (level > 11) return null; const X0 = c0 * across, Y0 = r0 * 256; W = Math.min(W, c1 * across) - X0; H = Math.min(H, r1 * 256) - Y0; if (!(W > 0 && H > 0)) return null; const rgba = new Uint8Array(W * H * 4), got: Uint8Array[] = []; let any = 0;
    for (const { st, list } of grid) {
      let k = 0; const out = new Uint8Array(W * H); got.push(out); for (let i = 0; i < cols * rows && i < st.length; i++) {
        const s = st[i], b = s === 4 ? list[k++] : null; if (s !== 4 && s !== 2) continue; const X = i % cols * across - X0, Y = Math.floor(i / cols) * 256 - Y0; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const t = typeof b?.Data === 'string' ? await this.box.tile(b.Data) : null; if (s === 4 && !t) continue; any++;
        for (let y = 0; y < 256 && Y + y < H; y++) for (let x = 0, e = Math.min(across, W - X), o = (Y + y) * W + X; x < e; x++) out[o + x] = t ? t[y * across + x] : 255;
      }
    }
    if (!any) return null; if (planes === 1) { const a = got[0]; for (let i = 0; i < a.length; i++) { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = a[i]; rgba[i * 4 + 3] = 255; } } else if (planes === 4) for (let i = 0; i < W * H; i++) for (let c = 0; c < 4; c++) rgba[i * 4 + c] = got[c][i]; else for (let i = 0, q = i * 4; i < W * H; q = ++i * 4) { const a = got[4][i]; if (!a) continue; const [r, g, b] = cmyk(got[0][i] / 255, got[1][i] / 255, got[2][i] / 255, got[3][i] / 255); rgba[q] = r; rgba[q + 1] = g; rgba[q + 2] = b; rgba[q + 3] = a; }
    const z = 1 << level; return { href: data('image/png', await png(W, H, rgba)), w: W * z, h: H * z, x: X0 * z, y: Y0 * z };
  }
  put(p: Pix, at0: Mat) { const m = p.x || p.y ? mul(at0, [1, 0, 0, 1, p.x ?? 0, p.y ?? 0]) : at0, [a, b, c, d, e, f] = m; return Math.abs(b) + Math.abs(c) < 1e-9 && a > 0 && d > 0 ? image(p, e, f, p.w * a, p.h * d) : `<g transform="matrix(${[a, b, c, d].map(v => Number(v.toFixed(6))).join(' ')} ${n2(e)} ${n2(f)})">${image(p, 0, 0, p.w, p.h)}</g>`; }
  async mask(n: Node, m: Mat): Promise<string | null> { const p = await this.bitmap(n.Bitm, true); if (!p) return null; const id = this.id(); return `<mask id="${id}" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000">${this.put(p, mul(m, m6(n.Xfrm)))}</mask>|${id}`; }

  async many(list: Node[], m: Mat, base: Mat): Promise<string> {
    let s = ''; for (const n of list) { if (n.Visi === 0) continue; if (n.$ === 'MRst') { const k = await this.mask(n, m); if (k) { const [def, id] = k.split('|'); s = `${def}<g mask="url(#${id})">${s}</g>`; } else this.missing.add('some masks'); continue; } s += await this.node(n, m, base); if (s.length > 1.5e8) break; } return s;
  }
  async node(n: Node, up: Mat, base: Mat): Promise<string> {
    if (n.Visi === 0 || ++this.count > 60000) return ''; const m = mul(up, m6(n.Xfrm)); let s = '', clip = '';
    if (n.$ === 'Grup' || n.$ === 'MPIN' || n.$ === 'Scop') s = await this.many(this.kids(n), m, base);
    else if (n.$ === 'ShpN' || n.$ === 'PCrv') {
      const runs = this.outline(n), b = n.ShpB as number[] | undefined; if (!runs) { if (b) s = this.stand([at(m, b[0], b[1]), at(m, b[2], b[1]), at(m, b[2], b[3]), at(m, b[0], b[3])], 'some shapes'); else this.missing.add('some shapes'); }
      else if (runs.length) {
        const d = this.d(runs, m), q = boxOf(runs.flatMap(r => r.p.map(p => at(m, p[0], p[1])))), area = [q.x0, q.y0, q.x1, q.y1], even = runs.length > 1 ? ' fill-rule="evenodd"' : ''; clip = d; for (const f of n.BFFl ?? (n.BFil ? [n.BFil] : [])) { const p = this.paint(f, m, area); if (!p) continue; if (p.wedges) { const id = this.id(); s += `<clipPath id="${id}"><path d="${d}"${even.replace('fill', 'clip')}/></clipPath><g clip-path="url(#${id})">${p.wedges}</g>`; } else s += `${p.defs}<path d="${d}" fill="${p.fill}"${p.op < 1 ? ` fill-opacity="${n2(p.op)}"` : ''}${even}/>`; }
        if (n.FOpc < 1 && s) s = `<g opacity="${n2(n.FOpc)}">${s}</g>`; s += this.strokes(n, d, runs, m, base, area);
      }
    }
    else if (n.$ === 'TxtA' || n.$ === 'TxtF') s = this.words(n, m, base);
    else if (n.$ === 'ImgN' || n.$ === 'Rstr') { const p = await this.bitmap(n.Bitm); if (p) { s = this.put(p, m); if (n.$ === 'ImgN') clip = this.d([{ p: line([[0, 0], [p.w, 0], [p.w, p.h], [0, p.h], [0, 0]]), closed: true }], m); else if (this.kids(n).length) { const id = this.id(); s = `<mask id="${id}" style="mask-type:alpha" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000">${s}</mask>${s}<g mask="url(#${id})">${await this.many(this.kids(n), m, base)}</g>`; } } else { const b = this.get(n.Bitm); if (n.$ === 'ImgN' && b?.BmpW) s = this.stand([at(m, 0, 0), at(m, b.BmpW, 0), at(m, b.BmpW, b.BmpH), at(m, 0, b.BmpH)], 'some pictures'); } }
    else if (n.$ === 'EmbN') s = await this.nested(n, m);
    else { this.flat = true; this.missing.add('adjustments and filters'); return ''; }
    const inside = n.$ === 'Rstr' || n.$ === 'Grup' || n.$ === 'MPIN' || n.$ === 'Scop' ? [] : this.kids(n); if (inside.length) { const t = await this.many(inside, m, base); if (t) { if (clip) { const id = this.id(); s += `<clipPath id="${id}"><path d="${clip}"/></clipPath><g clip-path="url(#${id})">${t}</g>`; } else s += t; } }
    for (const a of this.kids(n, 'AdCh')) {
      if (a.Visi === 0) continue; if (a.$ === 'MRst') { const k = await this.mask(a, m); if (k) { const [def, id] = k.split('|'); s = `${def}<g mask="url(#${id})">${s}</g>`; } else this.missing.add('some masks'); }
      else if (a.$ === 'ShpN' || a.$ === 'PCrv') { const runs = this.outline(a), am = mul(m, m6(a.Xfrm)); if (runs?.length) { const id = this.id(); s = `<clipPath id="${id}"><path d="${this.d(runs, am)}"${runs.length > 1 ? ' clip-rule="evenodd"' : ''}/></clipPath><g clip-path="url(#${id})">${s}</g>`; } else { const b = a.ShpB as number[] | undefined; if (b) s = this.stand([at(am, b[0], b[1]), at(am, b[2], b[1]), at(am, b[2], b[3]), at(am, b[0], b[3])], 'some shapes'); } } else { this.flat = true; this.missing.add('adjustments and filters'); }
    }
    if (!s) return ''; if (this.kids(n, 'FiEf').some(e => e.Enab)) this.missing.add('shadows and glows'); const mix = n.Blnd ? BLEND[n.Blnd] : ''; if (n.Blnd && !mix) { this.missing.add('some blending'); this.flat = true; }
    return n.Opac < 1 || mix ? `<g${n.Opac < 1 ? ` opacity="${n2(n.Opac)}"` : ''}${mix ? ` style="mix-blend-mode:${mix}"` : ''}>${s}</g>` : s;
  }

  /** Another document inside this one; it hangs from its middle. */
  async nested(n: Node, m: Mat): Promise<string> {
    const r = this.get(n.Bitm), e = this.get(r?.EmCn), f = e?.EmbC; if (typeof f === 'string' && f && this.depth < 3) {
      const raw = await this.box.part(f); if (raw) { let o = -1; for (let i = 0; i < Math.min(64, raw.length - 4); i++) if (raw[i] === 0 && raw[i + 1] === 0xff && raw[i + 2] === 0x4b && raw[i + 3] === 0x41) { o = i; break; } if (o >= 0) try { const d = await load(raw.subarray(o), `${this.id()}n`, this.depth + 1), k = await d.spread(n.SIdx || 0, n.AIdx ? r!.EmAr : ''); if (k) { const [w, h] = [k.box[2] - k.box[0], k.box[3] - k.box[1]]; if (d.missing.has('some pictures') && this.small && this.no === 1) return this.stand([at(m, -w / 2, -h / 2), at(m, w / 2, -h / 2), at(m, w / 2, h / 2), at(m, -w / 2, h / 2)], 'placed files'); d.missing.forEach(x => this.missing.add(x)); d.fonts.forEach(x => this.fonts.add(x)); const [x0, y0, x1, y1] = k.box, M = mul(m, [1, 0, 0, 1, -(x0 + x1) / 2, -(y0 + y1) / 2]), id = this.id(); return `<clipPath id="${id}"><path d="M${n2(x0)} ${n2(y0)}H${n2(x1)}V${n2(y1)}H${n2(x0)}Z"/></clipPath><g transform="matrix(${M.map(v => Number(v.toFixed(5))).join(' ')})"><g clip-path="url(#${id})">${k.svg}</g></g>`; } } catch { /* shown from the small picture */ } }
    }
    const c = this.get(r?.Cach), b = r?.ChBB as number[] | undefined, p = c && await this.bitmap(c); if (p && b) { const w = b[2] - b[0], h = b[3] - b[1]; return this.put({ ...p, w, h }, mul(m, [1, 0, 0, 1, -w / 2, -h / 2])); }
    const w = c?.BmpW, h = c?.BmpH; if (w && h) return this.stand([at(m, -w / 2, -h / 2), at(m, w / 2, -h / 2), at(m, w / 2, h / 2), at(m, -w / 2, h / 2)], 'placed files'); this.missing.add('placed files'); return '';
  }

  paras(story: Node, k: number, no: string): Para[] {
    const out: Para[] = []; let counter = 0; for (const bl of this.kids(story, 'Blok')) {
      const g = bl.Glyp, chars: string[] = []; if (!g) continue; const add = (t: string) => { for (const c of t) chars.push(c); }; if (typeof g.Utf8 === 'string') add(g.Utf8); else for (const x of g.Mixd ?? []) { for (const q of x.Glys ?? []) { const y = this.get(q); chars.push(y?.$ === 'PgNG' ? no : '\u200b'); } add(x.Utf8 ?? ''); }
      const runs = (bl.GAtt?.Runs ?? []) as { Indx: number; Item: any }[], pr = (bl.PAtt?.Runs ?? []) as { Indx: number; Item: any }[]; if (!runs.length || chars.length > 4e6) continue; const cache = new Map<Node, Look>(); let r = 0, q = 0, cur: Para | null = null, buf = '', look: Look | null = null, skip = false;
      const flush = () => { if (buf && look && cur) cur.pieces.push({ t: buf, s: look }); buf = ''; };
      for (let i = 0; i < chars.length; i++) {
        while (r < runs.length - 1 && i >= runs[r].Indx) { flush(); r++; look = null; } while (q < pr.length - 1 && i >= pr[q].Indx) q++;
        if (!look) { const a = this.get(runs[r].Item); if (a) { look = cache.get(a) ?? null; if (!look) cache.set(a, look = this.look(a, k)); } } if (!cur) { cur = this.para(this.get(pr[q]?.Item), k); if (skip) cur.start = 'frame'; skip = false; const li = this.get(this.get(pr[q]?.Item)?.Objs?.[1]); if (li?.$ === 'LisA' && li.Type && look && i < chars.length - 1) { const mark = li.Type === 1 ? String(li.BulS?.Utf8 ?? '\u2022\t') : `${++counter}.\t`; cur.pieces.push({ t: mark, s: look }); if (cur.first === 0 && cur.left) cur.first = -cur.left; } else counter = 0; out.push(cur); }
        const c = chars[i]; if (c === '\u0000' && i === chars.length - 1) break; if (c === '\u2029' || c === '\n' || c === '\r' || c === '\f') { skip = c === '\f'; if (!cur.pieces.length && !buf && look) cur.pieces.push({ t: '\u200b', s: look }); flush(); if (look && !cur.pieces.length) cur.pieces.push({ t: '\u200b', s: look }); cur = null; continue; } buf += c;
      } flush(); if (cur && !cur.pieces.length && look && out.length > 1) out.pop();
    } return out;
  }
  look(a: Node, k: number): Look { const f = a.DFnt ?? {}, D = (a.Doub ?? []) as number[], fill = this.get(a.Objs?.[0]), p = this.colourOf(fill); const post = String(f.Post ?? ''), name = String(f.Famy || post || 'Helvetica'); if (f.Famy) this.fonts.add(f.Famy); const dash = post.split('-')[1] ?? ''; return { face: face(name, dash.replace(/([a-z])([A-Z])/g, '$1 $2'), f.Wegt >= 600, !!f.Ital), size: Math.max(.1, (D[0] || 12) * k), lead: 0, color: p?.c ?? '#000000', op: p ? p.op : 0 }; }
  colourOf(d: Node | null) { const f = this.get(d?.FDeF); if (!f || f.$ === 'FilN') return null; return this.colour(f.$ === 'FilG' ? this.get(f.Grad)?.Cols?.[0] : f.Colr); }
  para(a: Node | null, k: number): Para {
    const I = (a?.Ints ?? []) as number[], D = ((a?.Doub ?? []) as number[]).map(v => v * k), tabs = (this.get(a?.Objs?.[0])?.Stop ?? []) as Node[], align = (['left', 'center', 'right', 'justify', 'justify', 'justify', 'full'] as const)[I[0]] ?? 'left';
    const p: Para = { pieces: [], align, first: (D[4] || 0) - (D[2] || 0), left: D[2] || 0, right: D[3] || 0, before: D[5] || 0, after: D[6] || 0, auto: 1.17, last: I[0] === 4 ? 'center' : I[0] === 5 ? 'right' : undefined }; if (I[1] && D[1] > 0) (p as Para & { exact?: number }).exact = D[1]; const stops = tabs.filter(t => t.Type !== 3 || t.Posn > 0).map(t => ({ at: t.Posn * k, align: (['left', 'center', 'right', 'decimal'] as const)[t.Type] ?? 'left', fill: t.LStr?.Utf8 || undefined })); if (stops.length) p.tabs = stops; if (tabs.some(t => t.Type === 3 && !(t.Posn > 0))) (p as Para & { end?: string }).end = tabs.find(t => t.Type === 3)?.LStr?.Utf8 || ' '; return p;
  }
  ready(list: Para[], w: number): Para[] {
    let after = 0; for (const p of list as (Para & { exact?: number; end?: string })[]) { const room = p.before; p.before = Math.max(0, room - after); after = p.after; if (p.exact) for (const q of p.pieces) q.s = { ...q.s, lead: p.exact }; if (p.end) p.tabs = [{ at: w, align: 'right', fill: p.end.trim() || undefined }]; } return list;
  }
  words(n: Node, m: Mat, base: Mat): string {
    const story = this.get(n.StSt), fr = this.get(n.TxtH), b = fr?.FrmB as number[] | undefined; if (!story || !fr || !b) return ''; const g = (m: Mat, s: string) => s ? `<g transform="matrix(${m.map(v => Number(v.toFixed(5))).join(' ')})">${s}</g>` : '';
    if (n.$ === 'TxtA') {
      const list = this.paras(story, 1, String(this.no)); if (list.length === 1 && fr.ArtA !== 2) { const all = list[0].pieces.reduce((w, q) => 't' in q ? w + wide(q.t, q.s.face) * q.s.size : w, 0), W = b[2] - b[0], k = W / all; if (k > .5 && k < 1.6) for (const q of list[0].pieces) if (!q.s.face.own) q.s = { ...q.s, face: { ...q.s.face, k } }; }
      const a = list[0]?.align ?? 'left', x = a === 'right' ? b[0] - 1e5 : a === 'center' ? b[0] - 1e5 : b[0], w = a === 'center' ? 2e5 + b[2] - b[0] : 1e5 + b[2] - b[0]; for (const p of list) if (p.align === 'justify' || p.align === 'full') p.align = 'left'; const F: Frame = { cols: [{ x, w }], top: b[1], bottom: b[1] + 1e6, first: Math.max(1, fr.ArtV || 1) }; return g(m, fit(list, [F]).svg[0]);
    }
    if (!this.laid.has(n)) {
      const chain = this.chains.get(story) ?? [{ n, m, b: base, no: this.no }], k = size(base) || 1; const frames = chain.map(c => { const t = this.get(c.n.TxtH), q = (t?.FrmB ?? b) as number[], sx = Math.hypot(c.m[0], c.m[1]), sy = Math.abs(c.m[0] * c.m[3] - c.m[1] * c.m[2]) / (sx || 1), [pl, pt, pr, pb] = ((t?.Padd as number[]) ?? [0, 0, 0, 0]).map(v => v * k), W = (q[2] - q[0]) * sx - pl - pr, H = (q[3] - q[1]) * sy - pb, cw = (t?.ColW as number[]) ?? [1], gw = (t?.GutW as number[]) ?? [], N = Math.max(1, cw.length), gaps = gw.slice(0, N - 1).reduce((a, v) => a + v * k, 0), sum = cw.reduce((a, v) => a + v, 0) || 1; let x = pl; const cols = cw.map((v, i) => { const w = Math.max(1, (W - gaps) * v / sum), o = { x, w }; x += w + (gw[i] ?? 0) * k; return o; }); return { cols, top: pt, bottom: H, first: 'ascent', hang: true, page: c.no, valign: (['top', 'center', 'bottom', 'justify'] as const)[t?.Algn ?? 0] } as Frame; });
      const r = fit(this.ready(this.paras(story, k, String(chain[0].no)), frames[0].cols[0].w), frames, .75); chain.forEach((c, i) => { const q = (this.get(c.n.TxtH)?.FrmB ?? b) as number[], o = at(c.m, q[0], q[1]), sx = Math.hypot(c.m[0], c.m[1]) || 1, R: Mat = [c.m[0] / sx, c.m[1] / sx, -c.m[1] / sx, c.m[0] / sx, o[0], o[1]]; this.laid.set(c.n, r.svg[i] ? g(R, r.svg[i]) : ''); }); if (!this.laid.has(n)) this.laid.set(n, '');
    }
    return this.laid.get(n)!;
  }

  area(s: Node): number[] { const r = this.get(s.SpMd)?.PagR as Node[] | undefined; if (r?.length) { const b = r.map(p => p.rctp as number[]).filter(Boolean); if (b.length) return [Math.min(...b.map(q => q[0])), Math.min(...b.map(q => q[1])), Math.max(...b.map(q => q[2])), Math.max(...b.map(q => q[3]))]; } return s.SprB ?? [0, 0, 0, 0]; }
  gather(n: Node, up: Mat, base: Mat, no: number) { if (n.Visi === 0) return; const m = mul(up, m6(n.Xfrm)); if (n.$ === 'TxtF') { const s = this.get(n.StSt); if (s) { const l = this.chains.get(s) ?? []; l.push({ n, m, b: base, no }); this.chains.set(s, l); } } for (const c of this.kids(n)) this.gather(c, m, base, no); }
  spreads() { return this.kids(this.doc).filter(n => n.$ === 'Sprd'); }
  async spread(i: number, art: string): Promise<{ svg: string; box: number[] } | null> {
    const s = this.spreads()[i]; if (!s) return null; let box = this.area(s), list = this.kids(s); if (art) { const a = list.find(n => n.MiID === art); if (!a) return null; list = [a]; const b = a.ShpB as number[] | undefined, m = m6(a.Xfrm); if (b) { const q = boxOf([at(m, b[0], b[1]), at(m, b[2], b[3])]); box = [q.x0, q.y0, q.x1, q.y1]; } } if (!this.chains.size) this.collect(); this.no = i + 2; return { svg: await this.many(list, ID, ID), box };
  }
  collect() { let no = 1; for (const s of this.spreads()) { for (const n of this.kids(s)) this.gather(n, ID, ID, no); no += s.PagC || 1; } }
  async run(small: Pic | null): Promise<void> {
    this.collect(); let first = 1; for (const [i, s] of this.spreads().slice(0, 3000).entries()) {
      const box = this.area(s), w = box[2] - box[0], h = box[3] - box[1], pages = s.PagC || 1; if (!(w > 0 && h > 0)) continue; this.no = first; this.small = !i && small ? { pic: small, box } : null; this.flat = false; const paper = this.colour(s.BgrC); let t = await this.many(this.kids(s), ID, ID); if (this.flat && this.small) t = image(this.small.pic, box[0], box[1], w, h); else if (!s.SprT && paper && paper.op > 0) t = `<path d="M${n2(box[0])} ${n2(box[1])}h${n2(w)}v${n2(h)}h${n2(-w)}Z" fill="${paper.c}"/>${t}`;
      this.pages.push({ w, h, svg: page(w, h, t, `${n2(box[0])} ${n2(box[1])} ${n2(w)} ${n2(h)}`), name: pages > 1 ? `${first}\u2013${first + pages - 1}` : String(first) }); first += pages;
    } this.no = first - 1;
  }
  get total() { return this.no; }
}

async function load(b: Bytes, pre: string, depth: number) { const box = await new Box(b).ready(), d = await box.part('doc.dat'); if (!d) throw new Error('the file is cut short'); return new Drawer(box, tree(d), pre, depth); }

export async function open(input: Input): Promise<Opened> {
  const b = input.bytes; let small: Pic | null = null; for (let i = b.length - 24; i > Math.max(0, b.length - 4e6); i--) if (b[i] === 0x89 && b[i + 1] === 0x50 && b[i + 2] === 0x4e && b[i + 3] === 0x47 && b[i + 4] === 0x0d) { small = await picture(b.subarray(i)); break; }
  const d = await load(b, 'a', 0); await d.run(small); if (!d.pages.length) throw new Error('there is nothing to show in it'); const gone = [...d.missing], p = d.pages[0], fonts = [...d.fonts].filter(f => !/^\./.test(f));
  return { view: { kind: 'pages', pages: d.pages }, facts: { Pages: d.total > 1 ? d.total : undefined, Size: `${Math.round(p.w)} \u00d7 ${Math.round(p.h)}`, Fonts: fonts.length ? fonts.slice(0, 6).join(', ') : undefined, 'Not exact': gone.length ? gone.join(', ') : undefined } };
}
