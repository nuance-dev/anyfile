import { css, makeFn, makeSpace, type Fn, type RGB, type Space } from './color.ts';
import { type Gfx, S } from './gfx.ts';
import { type Box, boxOf, flipIn, inv, map, meet, type M6, mul, nextId, nm, rectPath } from './page.ts';
import { File } from './streams.ts';
import { Arr, Dict, fail, nums, Str, val } from './vm.ts';


/** Smooth colour. Straight and round blends stay blends; meshes and free functions become a fine picture. */
export function shade(G: Gfx, sh: Dict, m: M6, asPattern: boolean) {
  const vm = G.vm, type = val(sh.get('ShadingType')), sp = makeSpace(vm, sh.get('ColorSpace')), was = G.g.clip; if (sp.name === 'Pattern') fail('rangecheck');
  const fo = sh.get('Function'), fn = fo ? makeFn(vm, fo) : null, col = (t: number[]): RGB => sp.rgb(fn ? fn(t) : t); const area = () => G.g.clip ? G.clipBox() : G.bounds.map(v => v * S) as Box; let clip = area();
  const bg = sh.get('Background'); if (asPattern && bg instanceof Arr) G.page.fill(rectPath(clip), false, `fill="${css(sp.rgb(nums(bg)))}"`, G.g.clip);
  const bb = sh.get('BBox'); if (bb instanceof Arr) { G.clipTo(map(rectPath(nums(bb) as Box), m), false); clip = area(); }
  try {
    if (!(clip[2] > clip[0] && clip[3] > clip[1])) return;
    if (type === 2 || type === 3) {
      const c = nums(sh.get('Coords')), dom = sh.get('Domain') instanceof Arr ? nums(sh.get('Domain')) : [0, 1], ex = sh.get('Extend'), [e0, e1] = ex instanceof Arr ? ex.list().map(Boolean) : [false, false], N = 128;
      let st: [number, RGB][] = []; for (let i = 0; i <= N; i++) st.push([i / N, col([dom[0] + i / N * (dom[1] - dom[0])])]); if (type === 2 && c[0] === c[2] && c[1] === c[3]) return;
      let geo: string, r0 = 0, back = false, focus = 0;
      if (type === 2) geo = `x1="${nm(c[0])}" y1="${nm(c[1])}" x2="${nm(c[2])}" y2="${nm(c[3])}"`;
      else { let [x0, y0, a, x1, y1, b] = c; back = a > b; if (back) { [x0, y0, a, x1, y1, b] = [x1, y1, b, x0, y0, a]; st = st.map(([t, q]) => [1 - t, q] as [number, RGB]).reverse(); } if (b <= 0) return; const d = Math.hypot(x1 - x0, y1 - y0); r0 = a / b; if (d + a > b * 1.0001) return raster(G, m, clip, radial([x0, y0, a, x1, y1, b], back ? e1 : e0, back ? e0 : e1, t => at(st, t))); if (d > 1e-6 && a > 0) focus = a; else st = st.map(([t, q]) => [r0 + t * (1 - r0), q] as [number, RGB]); geo = `cx="${nm(x1)}" cy="${nm(y1)}" r="${nm(b)}" fx="${nm(x0)}" fy="${nm(y0)}"${focus ? ` fr="${nm(focus)}"` : ''}`; }
      const [f0, f1] = back ? [e1, e0] : [e0, e1], keep = st.filter(([t, q], i) => { if (!i || i === st.length - 1) return true; const [a, p] = st[i - 1], [b, n] = st[i + 1], k = (t - a) / (b - a || 1); return q.some((v, j) => Math.abs(v - (p[j] + k * (n[j] - p[j]))) > .8) || i % 16 === 0; });
      const stop = ([t, q]: [number, RGB], o = '') => `<stop offset="${nm(+t.toFixed(4))}" stop-color="${css(q)}"${o}/>`, none = ' stop-opacity="0"', id = nextId(), tag = type === 2 ? 'linearGradient' : 'radialGradient';
      G.page.defs.push(`<${tag} id="s${id}" gradientUnits="userSpaceOnUse" gradientTransform="${flipIn(m)}" ${geo}>${f0 || (type === 3 && !keep[0][0]) ? '' : stop([keep[0][0], keep[0][1]], none)}${keep.map(k => stop(k)).join('')}${f1 ? '' : stop([1, keep[keep.length - 1][1]], none)}</${tag}>`);
      G.page.fill(rectPath(clip), false, `fill="url(#s${id})"`, G.g.clip); return;
    }
    if (type === 1) { const d = sh.get('Domain') instanceof Arr ? nums(sh.get('Domain')) : [0, 1, 0, 1], M = sh.get('Matrix') instanceof Arr ? nums(sh.get('Matrix')) : [1, 0, 0, 1, 0, 0]; raster(G, mul(M, m), meet(clip, boxOf(map(rectPath([d[0], d[2], d[1], d[3]]), mul(M, m)))), (x, y) => x < d[0] || x > d[1] || y < d[2] || y > d[3] ? null : col([x, y])); return; }
    mesh(G, sh, m, clip, type, sp, fn);
  } finally { G.g.clip = was; }
}
const at = (st: [number, RGB][], t: number): RGB => { let i = 1; while (i < st.length - 1 && st[i][0] < t) i++; const [a, p] = st[i - 1], [b, q] = st[i], k = Math.min(1, Math.max(0, (t - a) / (b - a || 1))); return [p[0] + k * (q[0] - p[0]), p[1] + k * (q[1] - p[1]), p[2] + k * (q[2] - p[2])]; };
const radial = (c: number[], e0: boolean, e1: boolean, f: (t: number) => RGB) => { const [x0, y0, r0, x1, y1, r1] = c, dx = x1 - x0, dy = y1 - y0, dr = r1 - r0, a = dx * dx + dy * dy - dr * dr; return (x: number, y: number): RGB | null => { const px = x - x0, py = y - y0, b = px * dx + py * dy + r0 * dr, k = px * px + py * py - r0 * r0, ts: number[] = []; if (Math.abs(a) < 1e-9) { if (b) ts.push(k / (2 * b)); } else { const q = b * b - a * k; if (q < 0) return null; const s = Math.sqrt(q); ts.push((b + s) / a, (b - s) / a); ts.sort((u, v) => v - u); } for (const t of ts) { if (r0 + t * dr < 0) continue; if (t < 0) { if (e0) return f(0); continue; } if (t > 1) { if (e1) return f(1); continue; } return f(t); } return null; }; };

/** Paints a box pixel by pixel. */
function raster(G: Gfx, m: M6, box: Box, f: (x: number, y: number) => RGB | null) { const i = inv(m); if (!i || !(box[2] > box[0] && box[3] > box[1])) return; const c = canvas(box); for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) { const X = box[0] + (x + .5) * c.z, Y = box[3] - (y + .5) * c.z, q = f(i[0] * X + i[2] * Y + i[4], i[1] * X + i[3] * Y + i[5]); if (q) { const o = (y * c.w + x) * 4; c.px[o] = q[0]; c.px[o + 1] = q[1]; c.px[o + 2] = q[2]; c.px[o + 3] = 255; } } G.page.image({ w: c.w, h: c.h, rgba: c.px, m: c.m, clip: G.g.clip, smooth: true }); }
function canvas(b: Box) { const z = Math.max(3, Math.max(b[2] - b[0], b[3] - b[1]) / 1100), w = Math.max(1, Math.ceil((b[2] - b[0]) / z)), h = Math.max(1, Math.ceil((b[3] - b[1]) / z)); return { z, w, h, px: new Uint8ClampedArray(w * h * 4), m: [z, 0, 0, -z, b[0], b[3]] as M6 }; }


function mesh(G: Gfx, sh: Dict, m: M6, clip: Box, type: number, sp: Space, fn: Fn | null) {
  type V = [number, number, ...number[]]; const ds = sh.get('DataSource'), nc = fn ? 1 : sp.n, tris: V[][] = [], P = (x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const list = ds instanceof Arr ? nums(ds) : null, b = ds instanceof Str ? ds.b : ds instanceof File ? ds.all(1 << 26) : null, bc = val(sh.get('BitsPerCoordinate') ?? 8), bk = val(sh.get('BitsPerComponent') ?? 8), bf = val(sh.get('BitsPerFlag') ?? 8), dec = sh.get('Decode') instanceof Arr ? nums(sh.get('Decode')) : [];
  let k = 0, bit = 0; const take = (n: number) => { let v = 0; while (n > 0) { const f = 8 - (bit & 7), g = Math.min(f, n); v = v * 2 ** g + (b![bit >> 3] >> f - g & (1 << g) - 1); bit += g; n -= g; } return v; }, more = () => list ? k < list.length : b !== null && bit + bc * 2 <= b.length * 8, D = (i: number, n: number) => dec[2 * i] + take(n) / (2 ** n - 1) * (dec[2 * i + 1] - dec[2 * i]);
  const flag = () => list ? list[k++] : take(bf) & 3, pt = (): [number, number] => { if (list) { k += 2; return P(list[k - 2], list[k - 1]); } const x = D(0, bc), y = D(1, bc); return P(x, y); }, colr = () => { const c: number[] = []; for (let i = 0; i < nc; i++) c.push(list ? list[k++] : D(i + 2, bk)); return c; }, pad = () => { if (!list) bit = bit + 7 & ~7; };
  if (type === 4) { let a: V[] = []; while (more() && tris.length < 4e5) { const f = flag(), v = [...pt(), ...colr()] as V; pad(); if (f === 0 || a.length < 3) { const t = [v]; for (let i = 0; i < 2 && more(); i++) { flag(); t.push([...pt(), ...colr()] as V); pad(); } if (t.length < 3) break; a = t; } else a = f === 1 ? [a[1], a[2], v] : [a[0], a[2], v]; tris.push(a); } }
  else if (type === 5) { const w = val(sh.get('VerticesPerRow')); let up: V[] = []; if (w < 2) return; while (more() && tris.length < 4e5) { const r: V[] = []; while (r.length < w && more()) { r.push([...pt(), ...colr()] as V); pad(); } if (r.length < w) break; for (let i = 0; up.length && i < w - 1; i++) tris.push([up[i], up[i + 1], r[i]], [up[i + 1], r[i + 1], r[i]]); up = r; } }
  else if (type === 6 || type === 7) {
    let p: [number, number][] = [], c: number[][] = [], n = 0; const full = type === 6 ? 12 : 16;
    while (more() && n++ < 2e4) {
      const f = flag(); let q: [number, number][] = [], d: number[][] = []; if (f && p.length) { const o = f * 3; q = [p[o], p[o + 1], p[o + 2], p[(o + 3) % 12]]; d = [c[f], c[(f + 1) % 4]]; } while (q.length < full) { if (!more()) return paint(); q.push(pt()); } while (d.length < 4) d.push(colr()); pad(); p = q; c = d;
      // Twelve points go round the edge; a tensor patch also gives the four inside.
      const g: [number, number][][] = [[q[0], q[1], q[2], q[3]], [q[11], q[0], q[0], q[4]], [q[10], q[0], q[0], q[5]], [q[9], q[8], q[7], q[6]]]; if (type === 7) { g[1][1] = q[12]; g[1][2] = q[13]; g[2][2] = q[14]; g[2][1] = q[15]; }
      else { const h = (a: number, b: number, e: number, i: number, j: number, r: number, s: number, t: number): [number, number] => { const v = (z: 0 | 1) => (-4 * g[a][b][z] + 6 * (g[a][e][z] + g[i][b][z]) - 2 * (g[a][j][z] + g[r][b][z]) + 3 * (g[r][e][z] + g[i][j][z]) - g[s][t][z]) / 9; return [v(0), v(1)]; }; const t11 = h(0, 0, 1, 1, 3, 3, 3, 3), t12 = h(0, 3, 2, 1, 0, 3, 3, 0), t21 = h(3, 0, 1, 2, 3, 0, 0, 3), t22 = h(3, 3, 2, 2, 0, 0, 0, 0); g[1][1] = t11; g[1][2] = t12; g[2][1] = t21; g[2][2] = t22; }
      const bx = boxOf(q.flatMap(z => [0, z[0], z[1]])), N = Math.max(4, Math.min(24, Math.ceil(Math.max(bx[2] - bx[0], bx[3] - bx[1]) / 40))), B = (t: number) => { const s = 1 - t; return [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]; }, gr: V[][] = [];
      for (let i = 0; i <= N; i++) { const bu = B(i / N), r: V[] = []; for (let j = 0; j <= N; j++) { const bv = B(j / N), u = i / N, v = j / N; let x = 0, y = 0; for (let a = 0; a < 4; a++) for (let e = 0; e < 4; e++) { const w = bu[a] * bv[e]; x += w * g[a][e][0]; y += w * g[a][e][1]; } r.push([x, y, ...d[0].map((_, z) => (1 - u) * ((1 - v) * d[0][z] + v * d[1][z]) + u * (v * d[2][z] + (1 - v) * d[3][z]))] as V); } gr.push(r); }
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) tris.push([gr[i][j], gr[i][j + 1], gr[i + 1][j]], [gr[i][j + 1], gr[i + 1][j + 1], gr[i + 1][j]]);
    }
  } else fail('rangecheck', 'ShadingType');
  paint();
  function paint() {
    let bx: Box = [Infinity, Infinity, -Infinity, -Infinity]; for (const t of tris) for (const v of t) { bx[0] = Math.min(bx[0], v[0]); bx[1] = Math.min(bx[1], v[1]); bx[2] = Math.max(bx[2], v[0]); bx[3] = Math.max(bx[3], v[1]); } bx = meet(bx, clip); if (!(bx[2] > bx[0] && bx[3] > bx[1])) return; const c = canvas(bx), memo = new Map<number, RGB>();
    const colour = (v: number[]): RGB => { if (!fn) return sp.rgb(v); const k = Math.round(v[0] * 4096); let r = memo.get(k); if (!r) memo.set(k, r = sp.rgb(fn(v))); return r; };
    for (const [p, q, r] of tris) {
      const x = [p, q, r].map(v => (v[0] - bx[0]) / c.z), y = [p, q, r].map(v => (bx[3] - v[1]) / c.z), ar = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]); if (!ar) continue; const ya = Math.max(0, Math.floor(Math.min(...y))), yb = Math.min(c.h - 1, Math.ceil(Math.max(...y))), xa = Math.max(0, Math.floor(Math.min(...x))), xb = Math.min(c.w - 1, Math.ceil(Math.max(...x))), e = -.6 / Math.sqrt(Math.abs(ar) + 1);
      for (let Y = ya; Y <= yb; Y++) for (let X = xa; X <= xb; X++) { const u = X + .5, v = Y + .5, w1 = ((u - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (v - y[0])) / ar, w2 = ((x[1] - x[0]) * (v - y[0]) - (u - x[0]) * (y[1] - y[0])) / ar, w0 = 1 - w1 - w2; if (w0 < e || w1 < e || w2 < e) continue; const cc: number[] = []; for (let i = 2; i < p.length; i++) cc.push(w0 * p[i] + w1 * q[i] + w2 * r[i]); const g = colour(cc), o = (Y * c.w + X) * 4; c.px[o] = g[0]; c.px[o + 1] = g[1]; c.px[o + 2] = g[2]; c.px[o + 3] = 255; }
    }
    G.page.image({ w: c.w, h: c.h, rgba: c.px, m: c.m, clip: G.g.clip, smooth: true });
  }
}
