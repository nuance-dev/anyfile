import type { Opened, View } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';
import { bounds, type Pix } from './raster.ts';

/** a b c d x y: a point p lands on (a px + c py + x, b px + d py + y). */
export type M = [number, number, number, number, number, number];
export const mul = (p: M, q: M): M => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3], p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]];
export const inv = (m: M): M => { const k = 1 / (m[0] * m[3] - m[1] * m[2] || 1e-9); return [m[3] * k, -m[1] * k, -m[2] * k, m[0] * k, (m[2] * m[5] - m[3] * m[4]) * k, (m[1] * m[4] - m[0] * m[5]) * k]; };
export const RAD = Math.PI / 180;
/** Angle, lean and size in degrees and factors. */
export const place = (x: number, y: number, turn: number, sx = 1, sy = 1, lean = 0): M => [Math.cos(turn * RAD) * sx, Math.sin(turn * RAD) * sx, -Math.sin((turn + lean) * RAD) * sy, Math.cos((turn + lean) * RAD) * sy, x, y];
export const half = (a: number) => a - Math.round(a / 360) * 360;

/** One picture on bones. No triangles: four corners, starting top left, clockwise. */
export interface Draw { tex: Pix; xy: ArrayLike<number>; uv?: ArrayLike<number>; tri?: ArrayLike<number>; tint?: [number, number, number, number]; mix?: 'add' | 'multiply' | 'screen'; clip?: ArrayLike<number> }
export interface Clip { name: string; secs: number; at(t: number): Draw[] }
export interface Bone { name: string; m: M; length: number }
/** up: y grows upwards. */
export interface Rig { clips: Clip[]; bones: Bone[]; up: boolean; art: boolean; facts: Opened['facts'] }

interface Mip { w: number; h: number; px: Float32Array }
const chains = new WeakMap<Pix, Mip[]>();
function mips(p: Pix): Mip[] {
  let c = chains.get(p); if (c) return c; const px = new Float32Array(p.rgba.length); for (let i = 0; i < px.length; i += 4) { const a = p.rgba[i + 3] / 255; px[i] = p.rgba[i] * a; px[i + 1] = p.rgba[i + 1] * a; px[i + 2] = p.rgba[i + 2] * a; px[i + 3] = p.rgba[i + 3]; }
  c = [{ w: p.w, h: p.h, px }]; for (let m = c[0]; m.w > 3 && m.h > 3 && c.length < 7; m = c[c.length - 1]) { const w = m.w + 1 >> 1, h = m.h + 1 >> 1, q = new Float32Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) { const x1 = Math.min(m.w - 1, x * 2 + 1), y1 = Math.min(m.h - 1, y * 2 + 1); q[(y * w + x) * 4 + k] = (m.px[(y * 2 * m.w + x * 2) * 4 + k] + m.px[(y * 2 * m.w + x1) * 4 + k] + m.px[(y1 * m.w + x * 2) * 4 + k] + m.px[(y1 * m.w + x1) * 4 + k]) / 4; } c.push({ w, h, px: q }); }
  chains.set(p, c); return c;
}
function mask(poly: ArrayLike<number>, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h), n = poly.length / 2; for (let y = 0; y < h; y++) { const xs: number[] = []; for (let i = 0; i < n; i++) { const j = (i + 1) % n, ay = poly[i * 2 + 1], by = poly[j * 2 + 1], c = y + .5; if (ay <= c !== by <= c) xs.push(poly[i * 2] + (c - ay) / (by - ay) * (poly[j * 2] - poly[i * 2])); } xs.sort((p, q) => p - q); for (let i = 0; i + 1 < xs.length; i += 2) out.fill(1, y * w + Math.max(0, Math.min(w, Math.ceil(xs[i] - .5))), y * w + Math.max(0, Math.min(w, Math.ceil(xs[i + 1] - .5)))); }
  return out;
}
const QUAD = [0, 1, 2, 0, 2, 3], ONE: [number, number, number, number] = [1, 1, 1, 1];
/** Paints textured triangles on see-through ground. Colours are premultiplied on the way. */
function render(list: Draw[], w: number, h: number, s: number, dx: number, dy: number, up: boolean, D: Float32Array): Uint8Array {
  D.fill(0); const ky = up ? -s : s, masks = new Map<ArrayLike<number>, Uint8Array>();
  for (const q of list) {
    const [tr, tg, tb, ta] = q.tint ?? ONE; if (ta <= 0) continue; const n = q.xy.length / 2, X = new Float64Array(n), Y = new Float64Array(n), U = new Float64Array(n), V = new Float64Array(n), W = q.tex.w, H = q.tex.h;
    for (let i = 0; i < n; i++) { X[i] = q.xy[i * 2] * s + dx; Y[i] = q.xy[i * 2 + 1] * ky + dy; if (q.uv) { U[i] = q.uv[i * 2] * W; V[i] = q.uv[i * 2 + 1] * H; } }
    let clip: Uint8Array | undefined; if (q.clip) { clip = masks.get(q.clip); if (!clip) masks.set(q.clip, clip = mask(Array.from(q.clip, (v, i) => i & 1 ? v * ky + dy : v * s + dx), w, h)); }
    if (!q.uv) {   // half a pixel more on every side lets the edge fade out
      const ax = (X[1] - X[0]) / W, ay = (Y[1] - Y[0]) / W, bx = (X[3] - X[0]) / H, by = (Y[3] - Y[0]) / H, e = .5 / Math.max(.05, Math.min(1, Math.sqrt(Math.abs(ax * by - ay * bx)))); [[-e, -e], [W + e, -e], [W + e, H + e], [-e, H + e]].forEach(([u, v], i) => { U[i] = u; V[i] = v; }); const x0 = X[0], y0 = Y[0]; for (let i = 0; i < 4; i++) { X[i] = x0 + ax * U[i] + bx * V[i]; Y[i] = y0 + ay * U[i] + by * V[i]; }
    }
    const tri = q.tri ?? QUAD, all = mips(q.tex), add = q.mix === 'add', other = q.mix === 'multiply' ? 1 : q.mix === 'screen' ? 2 : 0;
    for (let t = 0; t + 2 < tri.length; t += 3) {
      const a = tri[t], b = tri[t + 1], c = tri[t + 2], x1 = X[b] - X[a], y1 = Y[b] - Y[a], x2 = X[c] - X[a], y2 = Y[c] - Y[a], det = x1 * y2 - x2 * y1; if (!(Math.abs(det) > 1e-6)) continue;
      const u1 = U[b] - U[a], v1 = V[b] - V[a], u2 = U[c] - U[a], v2 = V[c] - V[a], lv = Math.max(0, Math.min(all.length - 1, Math.round(Math.log2(Math.abs((u1 * v2 - u2 * v1) / det) || 1) / 2 - .2))), m = all[lv], k = 1 / (1 << lv), mw = m.w, mh = m.h, T = m.px;
      const ux = (u1 * y2 - u2 * y1) / det * k, uy = (u2 * x1 - u1 * x2) / det * k, vx = (v1 * y2 - v2 * y1) / det * k, vy = (v2 * x1 - v1 * x2) / det * k, u0 = U[a] * k - .5, v0 = V[a] * k - .5;
      const top = Math.max(0, Math.ceil(Math.min(Y[a], Y[b], Y[c]) - .5)), end = Math.min(h, Math.ceil(Math.max(Y[a], Y[b], Y[c]) - .5));
      for (let y = top; y < end; y++) {
        let l = Infinity, r = -Infinity; const cy = y + .5; for (let e = 0; e < 3; e++) { const p = e === 0 ? a : e === 1 ? b : c, o = e === 0 ? b : e === 1 ? c : a; if (Y[p] <= cy === Y[o] <= cy) continue; const x = Y[p] < Y[o] ? X[p] + (cy - Y[p]) / (Y[o] - Y[p]) * (X[o] - X[p]) : X[o] + (cy - Y[o]) / (Y[p] - Y[o]) * (X[p] - X[o]); if (x < l) l = x; if (x > r) r = x; }
        const from = Math.max(0, Math.ceil(l - .5)), to = Math.min(w, Math.ceil(r - .5)); let u = u0 + (from + .5 - X[a]) * ux + (cy - Y[a]) * uy, v = v0 + (from + .5 - X[a]) * vx + (cy - Y[a]) * vy, d = (y * w + from) * 4;
        for (let x = from; x < to; x++, d += 4, u += ux, v += vx) {
          if (clip && !clip[d >> 2]) continue; const iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv; let R = 0, G = 0, B = 0, A = 0;
          for (let j = 0; j < 4; j++) { const px = iu + (j & 1), py = iv + (j >> 1); if (px < 0 || py < 0 || px >= mw || py >= mh) continue; const g = (j & 1 ? fu : 1 - fu) * (j >> 1 ? fv : 1 - fv), o = (py * mw + px) * 4; R += T[o] * g; G += T[o + 1] * g; B += T[o + 2] * g; A += T[o + 3] * g; }
          if (A <= .2) continue; R *= tr * ta; G *= tg * ta; B *= tb * ta; A *= ta; const f = 1 - A / 255;
          if (add) { D[d] += R; D[d + 1] += G; D[d + 2] += B; D[d + 3] += A * f + 0; continue; }
          if (other) { const da = D[d + 3] / 255, z = other === 1 ? (S: number, E: number) => S * E / 255 + S * (1 - da) + E * f : (S: number, E: number) => S + E - S * E / 255; D[d] = z(R, D[d]); D[d + 1] = z(G, D[d + 1]); D[d + 2] = z(B, D[d + 2]); D[d + 3] = A + D[d + 3] * f; continue; }
          D[d] = R + D[d] * f; D[d + 1] = G + D[d + 1] * f; D[d + 2] = B + D[d + 2] * f; D[d + 3] = A + D[d + 3] * f;
        }
      }
    }
  }
  const out = new Uint8Array(w * h * 4); for (let i = 0; i < out.length; i += 4) { const a = Math.min(255, D[i + 3]); if (a < .5) continue; const k = 255 / a; out[i] = Math.min(255, D[i] * k + .5); out[i + 1] = Math.min(255, D[i + 1] * k + .5); out[i + 2] = Math.min(255, D[i + 2] * k + .5); out[i + 3] = a + .5; }
  return out;
}

const LONG = 640, MOST = 80;
function film(c: Clip, up: boolean): View | null {
  const secs = Math.min(c.secs, MOST / 15), n = c.secs > 0 ? Math.max(2, Math.min(MOST, Math.round(secs * 30))) : 1, poses = Array.from({ length: n }, (_, i) => c.at(secs * i / n)); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of poses) for (const q of p) if (!q.tint || q.tint[3] > .01) for (let i = 0; i < q.xy.length; i += 2) { let x = q.xy[i], y = q.xy[i + 1]; if (q.clip) { let a = Infinity, b = -Infinity, e = Infinity, f = -Infinity; for (let j = 0; j < q.clip.length; j += 2) { a = Math.min(a, q.clip[j]); b = Math.max(b, q.clip[j]); e = Math.min(e, q.clip[j + 1]); f = Math.max(f, q.clip[j + 1]); } x = Math.max(a, Math.min(b, x)); y = Math.max(e, Math.min(f, y)); } if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (!(x1 > x0 && y1 > y0) || !Number.isFinite(x1 - x0 + y1 - y0)) return null; const s = Math.min(2, LONG / Math.max(x1 - x0, y1 - y0)), w = Math.max(1, Math.ceil((x1 - x0) * s) + 4), h = Math.max(1, Math.ceil((y1 - y0) * s) + 4), D = new Float32Array(w * h * 4);
  const shots = poses.map(p => render(p, w, h, s, 2 - x0 * s, up ? h - 2 + y0 * s : 2 - y0 * s, up, D)), [bx, by, bw, bh] = bounds(shots, w, h), ms = secs * 1000 / n;
  const frames = shots.map(r => { if (bw === w && bh === h) return { rgba: r, ms }; const o = new Uint8Array(bw * bh * 4); for (let y = 0; y < bh; y++) o.set(r.subarray(((y + by) * w + bx) * 4, ((y + by) * w + bx + bw) * 4), y * bw * 4); return { rgba: o, ms }; });
  return { kind: 'image', w: bw, h: bh, rgba: frames[0].rgba, ...(n > 1 ? { frames } : {}) };
}
/** Bones alone, when the pictures are not at hand. */
function bare(r: Rig): View {
  const f = r.up ? -1 : 1, pts = r.bones.map(b => ({ x: b.m[4], y: b.m[5] * f, u: b.m[4] + b.m[0] * b.length, v: (b.m[5] + b.m[1] * b.length) * f, name: b.name })), xs = pts.flatMap(p => [p.x, p.u]), ys = pts.flatMap(p => [p.y, p.v]), lo = [Math.min(...xs), Math.min(...ys)], big = Math.max(1, Math.max(...xs) - lo[0], Math.max(...ys) - lo[1]), pad = big * .08, w = Math.max(...xs) - lo[0] + pad * 2, h = Math.max(...ys) - lo[1] + pad * 2, k = big / 100;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${lo[0] - pad} ${lo[1] - pad} ${w} ${h}"><rect x="${lo[0] - pad}" y="${lo[1] - pad}" width="${w}" height="${h}" fill="#fff"/>${pts.map((p, i) => { const dx = p.u - p.x, dy = p.v - p.y, l = Math.hypot(dx, dy), t = Math.min(k * 1.6, l * .14), c = `hsl(${i * 47 % 360} 55% 60%)`; return `<g><title>${esc(p.name)}</title>${l > k ? `<path d="M${p.x} ${p.y}L${p.x + dx * .14 - dy / l * t} ${p.y + dy * .14 + dx / l * t}L${p.u} ${p.v}L${p.x + dx * .14 + dy / l * t} ${p.y + dy * .14 - dx / l * t}Z" fill="${c}" fill-opacity=".85"/>` : ''}<circle cx="${p.x}" cy="${p.y}" r="${k * .8}" fill="#fff" stroke="${c}" stroke-width="${k * .4}"/></g>`; }).join('')}</svg>`;
  return { kind: 'boards', boards: [{ x: 0, y: 0, w, h, svg }] };
}
const LIKE = [/^(walk|run)(ing)?$/i, /walk|run/i, /fly|swim|move|gallop|dance/i, /idle|stand|wait|loop/i];
export function perform(r: Rig): Opened {
  const real = r.clips.filter(c => c.secs > 0), order = [...LIKE.flatMap(l => real.filter(c => l.test(c.name))), ...real, ...r.clips], names = r.clips.map(c => c.name).filter(Boolean), facts: Opened['facts'] = { ...r.facts, Animations: names.length ? names.slice(0, 12).join(', ') + (names.length > 12 ? `, ${names.length - 12} more` : '') : undefined };
  if (r.art) for (const c of new Set(order)) { const view = film(c, r.up); if (view) return { view, facts: { ...facts, Playing: names.length > 1 ? c.name : undefined } }; }
  if (!r.bones.length) throw new Error('nothing to show'); return { view: bare(r), facts: { ...facts, Pictures: r.art ? undefined : 'Not next to this file' } };
}
