// Handwriting to SVG, shared by every notebook here.
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

export interface Stroke {
  /** x, y, x, y ... */
  p: ArrayLike<number>;
  /** One width, or one for each point. */
  w: number | ArrayLike<number>;
  color?: string; alpha?: number; fill?: string; fillAlpha?: number; closed?: boolean; dash?: string; flat?: boolean; join?: string; under?: boolean; even?: boolean;
}
export const n2 = (v: number) => Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;

/** Relative moves keep long handwriting small. */
export function path(p: ArrayLike<number>, from = 0, to = p.length / 2, closed = false): string {
  if (to <= from) return ''; let x = Math.round(p[from * 2] * 100), y = Math.round(p[from * 2 + 1] * 100); if (!Number.isFinite(x + y)) return ''; let s = `M${x / 100} ${y / 100}`, any = false;
  for (let i = from + 1; i < to; i++) { const a = Math.round(p[i * 2] * 100), b = Math.round(p[i * 2 + 1] * 100); if ((a === x && b === y) || !Number.isFinite(a + b)) continue; s += `${any ? ' ' : 'l'}${(a - x) / 100} ${(b - y) / 100}`; any = true; x = a; y = b; }
  return any ? closed ? s + 'z' : s : s + 'h.01';
}
const STEP = Math.log(1.09);
export function stroke(s: Stroke): string {
  const n = s.p.length >> 1; if (!n) return ''; const color = s.color ?? '#000', at = `${s.flat ? '' : ' stroke-linecap="round"'}${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}`; let out = '', g = '';
  if (s.fill) out += `<path d="${path(s.p, 0, n, true)}" fill="${s.fill}"${s.fillAlpha !== undefined && s.fillAlpha < 1 ? ` fill-opacity="${n2(s.fillAlpha)}"` : ''}${s.even ? ' fill-rule="evenodd"' : ''} stroke="none"/>`;
  if (typeof s.w === 'number') { if (s.w > 0) g = `<path d="${path(s.p, 0, n, s.closed)}" stroke-width="${n2(s.w)}"/>`; }
  else {
    // Pressure: neighbouring points of nearly the same width are drawn together.
    const runs = new Map<number, string>(), q = (i: number) => { const w = (s.w as ArrayLike<number>)[Math.min(i, (s.w as ArrayLike<number>).length - 1)]; return w > 0.01 ? Math.round(Math.log(w) / STEP) : -99; };
    for (let i = 0; i < n;) { const k = q(i); let j = i + 1; while (j < n && q(j) === k) j++; if (k > -99) runs.set(k, (runs.get(k) ?? '') + path(s.p, i, Math.min(n, j + 1))); i = j; }
    for (const [k, d] of runs) g += `<path d="${d}" stroke-width="${n2(Math.exp(k * STEP))}"/>`;
  }
  return out + (g ? `<g fill="none" stroke="${color}" stroke-linejoin="${s.join ?? 'round'}"${at}${s.alpha !== undefined && s.alpha < 1 ? ` opacity="${n2(s.alpha)}"` : ''}>${g}</g>` : '');
}
export const strokes = (l: Stroke[]) => [...l.filter(s => s.under), ...l.filter(s => !s.under)].map(stroke).join('');

/** Uniform Catmull-Rom through the points, as many ink engines store it, sampled finely enough to look round. */
export function spline(p: ArrayLike<number>, w: number | ArrayLike<number>, steps = 4): { p: number[]; w: number | number[] } {
  const n = p.length >> 1, ow: number[] = [], out: number[] = []; if (n < 4) return { p: Array.from(p), w: typeof w === 'number' ? w : Array.from(w) };
  const c = (a: number, b: number, d: number, e: number, t: number) => .5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t), W = (i: number) => (w as ArrayLike<number>)[Math.min(i, (w as ArrayLike<number>).length - 1)];
  for (let i = 1; i < n - 2; i++) for (let k = 0; k < steps + +(i === n - 3); k++) { const t = k / steps, a = i * 2; out.push(c(p[a - 2], p[a], p[a + 2], p[a + 4], t), c(p[a - 1], p[a + 1], p[a + 3], p[a + 5], t)); if (typeof w !== 'number') ow.push(Math.max(0, c(W(i - 1), W(i), W(i + 1), W(i + 2), t))); }
  return { p: out, w: typeof w === 'number' ? w : ow };
}

export const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export const base64 = (b: Bytes) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
export const unbase64 = (s: string) => { const t = atob(s.replace(/[^A-Za-z0-9+/]/g, '')), o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; };
/** What kind of picture these bytes are, if any. */
export const mime = (b: Bytes) => { const h = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x); return h(0, 0x89, 0x50, 0x4e, 0x47) ? 'image/png' : h(0, 0xff, 0xd8) ? 'image/jpeg' : h(0, 0x47, 0x49, 0x46) ? 'image/gif' : h(8, 0x57, 0x45, 0x42, 0x50) ? 'image/webp' : h(0, 0x42, 0x4d) ? 'image/bmp' : h(4, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76) ? 'image/avif' : h(4, 0x66, 0x74, 0x79, 0x70, 0x68) ? 'image/heic' : h(0, 0x25, 0x50, 0x44, 0x46) ? 'application/pdf' : /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg/.test(new TextDecoder('latin1').decode(b.subarray(0, 1000))) ? 'image/svg+xml' : ''; };
export const picture = (b: Bytes, x: number, y: number, w: number, h: number, more = '') => { const t = mime(b); return t.startsWith('image/') ? `<image x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" preserveAspectRatio="none"${more} href="data:${t};base64,${base64(b)}"/>` : ''; };

/** Lines of text; y is the first baseline. */
export const text = (s: string, x: number, y: number, size: number, o: { color?: string; font?: string; lead?: number; more?: string } = {}) => `<text x="${n2(x)}" y="${n2(y)}" font-size="${n2(size)}" font-family="${esc(o.font ?? 'Helvetica, Arial, sans-serif')}" fill="${o.color ?? '#000'}" xml:space="preserve"${o.more ?? ''}>${s.split('\n').map((l, i) => i || s.includes('\n') ? `<tspan x="${n2(x)}" y="${n2(y + i * size * (o.lead ?? 1.2))}">${esc(l) || ' '}</tspan>` : esc(l)).join('')}</text>`;

export const rules = (w: number, h: number, o: { top?: number; gap: number; left?: number; color?: string; lw?: number; cols?: boolean; dots?: number }) => {
  const c = o.color ?? '#c9d3e0', top = o.top ?? o.gap, left = o.left ?? o.gap; let d = ''; if (!(o.gap > 2)) return '';
  if (o.dots) { for (let y = top; y < h; y += o.gap) for (let x = left; x < w; x += o.gap) d += `M${n2(x)} ${n2(y)}h.01`; return `<path d="${d}" stroke="${c}" stroke-width="${o.dots}" stroke-linecap="round"/>`; }
  for (let y = top; y < h; y += o.gap) d += `M0 ${n2(y)}H${n2(w)}`; if (o.cols) for (let x = left; x < w; x += o.gap) d += `M${n2(x)} 0V${n2(h)}`; return `<path d="${d}" stroke="${c}" stroke-width="${o.lw ?? .6}" fill="none"/>`;
};
export const svg = (w: number, h: number, body: string, o: { paper?: string; box?: [number, number, number, number]; name?: string } = {}): Page => { const [x, y, bw, bh] = o.box ?? [0, 0, w, h]; return { w, h, name: o.name, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n2(x)} ${n2(y)} ${n2(bw)} ${n2(bh)}">${o.paper ? `<rect x="${n2(x)}" y="${n2(y)}" width="${n2(bw)}" height="${n2(bh)}" fill="${o.paper}"/>` : ''}${body}</svg>` }; };

/** Smallest box around strokes, with room for the pen. */
export function bounds(l: Iterable<Stroke>, pad = 0): [number, number, number, number] | null {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const s of l) { const w = (typeof s.w === 'number' ? s.w : 0) / 2; for (let i = 0; i + 1 < s.p.length; i += 2) { const x = s.p[i], y = s.p[i + 1]; if (!Number.isFinite(x + y)) continue; if (x - w < a) a = x - w; if (x + w > c) c = x + w; if (y - w < b) b = y - w; if (y + w > d) d = y + w; } }
  return a <= c ? [a - pad, b - pad, c - a + 2 * pad, d - b + 2 * pad] : null;
}
/** Free ink with no page of its own gets a sheet that fits it. */
export function sheet(l: Stroke[], o: { paper?: string; width?: number; margin?: number } = {}): Page {
  const b0 = bounds(l); if (!b0) throw new Error('no ink'); const m = Math.max(b0[2], b0[3], 1e-6) * (o.margin ?? .08), k = (o.width ?? 900) / (b0[2] + 2 * m), W = o.width ?? 900, H = Math.max((b0[3] + 2 * m) * k, W * .3), oy = (H - b0[3] * k) / 2;
  const t = l.map(s => ({ ...s, w: typeof s.w === 'number' ? s.w * k : Array.from(s.w, v => v * k), p: Array.from({ length: s.p.length }, (_, i) => i & 1 ? (s.p[i] - b0[1]) * k + oy : (s.p[i] - b0[0] + m) * k) }));
  return svg(W, H, strokes(t), { paper: o.paper });
}

export interface Leaf { w: number; h: number; draw(): Page | Promise<Page> }
/** Pages are drawn when they are looked at. */
export async function book(l: Leaf[], facts: Opened['facts'] = {}): Promise<Opened> {
  if (!l.length) throw new Error('no pages'); if (l.length > 4000) l = l.slice(0, 4000); if (l.length > 1) facts = { Pages: l.length, ...facts };
  if (l.length === 1) return { view: { kind: 'pages', pages: [await l[0].draw()] }, facts };
  return { view: { kind: 'pages', count: l.length, size: [l[0].w, l[0].h] }, page: i => l[i].draw(), facts };
}

/** Schema-less protobuf: field number to its values. */
export type Pb = Map<number, (number | Bytes)[]>;
export function pb(b: Bytes): Pb {
  const m: Pb = new Map(), v = new DataView(b.buffer, b.byteOffset, b.byteLength); let i = 0;
  const vi = () => { let r = 0, k = 1, c; do { if (i >= b.length) throw new RangeError('past the end'); c = b[i++]; r += (c & 127) * k; k *= 128; } while (c & 128); return r; };
  while (i < b.length) { const t = vi(), f = Math.floor(t / 8), w = t & 7; let x: number | Bytes; if (!f) throw new Error('bad field'); if (w === 0) x = vi(); else if (w === 5) { x = v.getFloat32(i, true); i += 4; } else if (w === 1) { x = v.getFloat64(i, true); i += 8; } else if (w === 2) { const n = vi(); if (i + n > b.length) throw new RangeError('past the end'); x = b.subarray(i, i + n); i += n; } else throw new Error('bad wire'); const a = m.get(f); a ? a.push(x) : m.set(f, [x]); }
  return m;
}
export const pn = (m: Pb, f: number, d = 0) => { const v = m.get(f)?.[0]; return typeof v === 'number' ? v : d; };
export const pbytes = (m: Pb, f: number) => { const v = m.get(f)?.[0]; return typeof v === 'object' ? v : undefined; };
export const psub = (m: Pb, f: number) => { const v = pbytes(m, f); return v && pb(v); };
export const pall = (m: Pb, f: number) => (m.get(f) ?? []).filter((v): v is Bytes => typeof v === 'object');
export const pstr = (m: Pb, f: number) => { const v = pbytes(m, f); return v ? new TextDecoder().decode(v) : ''; };
/** Packed or repeated numbers. kind: v(arint), z(igzag), f(loat32). */
export function nums(m: Pb, f: number, kind: 'v' | 'z' | 'f'): number[] {
  const out: number[] = [], z = (r: number) => kind === 'z' ? r % 2 ? -(r + 1) / 2 : r / 2 : r;
  for (const x of m.get(f) ?? []) { if (typeof x === 'number') { out.push(z(x)); continue; } if (kind === 'f') { const d = new DataView(x.buffer, x.byteOffset, x.byteLength); for (let i = 0; i + 4 <= x.length; i += 4) out.push(d.getFloat32(i, true)); continue; } for (let i = 0; i < x.length;) { let r = 0, k = 1, c; do { c = x[i++]; r += (c & 127) * k; k *= 128; } while (c & 128 && i < x.length); out.push(z(r)); } }
  return out;
}
/** Pixel size of a picture, 0 when unknown. */
export function dims(b: Bytes): [number, number] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); try {
    const t = mime(b); if (t === 'image/png') return [v.getUint32(16), v.getUint32(20)]; if (t === 'image/gif') return [v.getUint16(6, true), v.getUint16(8, true)]; if (t === 'image/bmp') return [v.getInt32(18, true), Math.abs(v.getInt32(22, true))];
    if (t === 'image/jpeg') for (let i = 2; i + 9 < b.length;) { if (b[i] !== 255) { i++; continue; } const m = b[i + 1]; if (m === 255) { i++; continue; } if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [v.getUint16(i + 7), v.getUint16(i + 5)]; if ((m >= 0xd0 && m <= 0xd9) || m === 1 || !m) { i += 2; continue; } i += 2 + v.getUint16(i + 2); }
  } catch { /* cut short */ } return [0, 0];
}
