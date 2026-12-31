import type { Bytes, Opened, Page, View } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

export type Nums = Float64Array | Float32Array;
export interface Line { name?: string; x: Nums; y: Nums }
export interface Plot { title?: string; lines: Line[]; x?: string; y?: string; flip?: boolean; bars?: boolean }
export type Facts = NonNullable<Opened['facts']>;

export const f64 = (n: number, f: (i: number) => number) => { const o = new Float64Array(n); for (let i = 0; i < n; i++) o[i] = f(i); return o; };
/** n even steps from a to b. */
export const span = (n: number, a: number, b: number) => f64(n, i => n < 2 ? a : a + (b - a) * i / (n - 1));
export const cap = (n: number, max = 5e7) => { if (!(n >= 0 && n <= max)) throw new Error('This file is damaged.'); return Math.floor(n); };
export const need = <T>(v: T | null | undefined | false | 0 | '', why = 'There is no spectrum in this file.'): T => { if (!v) throw new Error(why); return v as T; };
export const chart = (p: Plot): View => { if (!p.lines.some(l => l.x.length && l.y.length)) throw new Error('There is no spectrum in this file.'); return { kind: 'chart', series: p.lines.map(l => ({ name: l.name || undefined, x: l.x, y: l.y })), x: p.x, y: p.y, flip: p.flip, bars: p.bars }; };
export const range = (y: ArrayLike<number>): [number, number] => { let a = Infinity, b = -Infinity; for (let i = 0; i < y.length; i++) { const v = y[i]; if (v < a) a = v; if (v > b) b = v; } return a > b ? [0, 1] : [a, b]; };
export const num = (v: number, d = 6) => Number.isFinite(v) ? String(+v.toPrecision(d)) : '';
export const nums = (s: string) => { const out: number[] = []; for (const t of s.split(/[\s,;]+/)) if (t) { const v = +t; if (!Number.isNaN(v)) out.push(v); } return out; };

const title = (q: Plot) => q.title?.replace(/\s+/g, ' ').trim().slice(0, 24).trim();
/** The plots of one file: the first is shown, a few more are a button away, many become sheets of paper. */
export function plots(all: Plot[], facts: Facts = {}): Opened {
  const p = all.filter(q => q.lines.some(l => l.x.length > 0 && l.y.length > 0)); if (!p.length) throw new Error('There is no spectrum in this file.');
  const view = chart(p[0]); if (p.length === 1) return { view, facts };
  if (p.length <= 4) return { view, facts, also: p.slice(1).map((q, i) => { const t = title(q); return { name: t && !p.some((o, j) => j <= i && title(o) === t) ? t : t ? `${t.slice(0, 21)} ${i + 2}` : `Spectrum ${i + 2}`, view: chart(q) }; }) };
  return { view: { kind: 'pages', count: p.length, size: [W, H] }, facts: { Spectra: p.length, ...facts }, page: i => figure(p[i]) };
}

const W = 900, H = 400, INK = '#1c1d21', SOFT = '#85878f', RULE = '#e9e9ec', HUES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#6a4ce2', '#008a17', '#ec4647'];
const step = (d: number, n: number) => { const r = d / n, p = 10 ** Math.floor(Math.log10(r)), m = r / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; };
const ticks = (a: number, b: number, n: number) => { const lo = Math.min(a, b), hi = Math.max(a, b), s = step(hi - lo || 1, n), out: number[] = []; for (let k = Math.ceil(lo / s - 1e-9); k * s <= hi + s * 1e-9 && out.length < 40; k++) out.push(k * s); return { at: out, s }; };
const label = (v: number, s: number) => { const a = Math.abs(v); if (a >= 1e6 || (a > 0 && s < 1e-4)) { const e = Math.floor(Math.log10(a) + 1e-9); return `${+(v / 10 ** e).toFixed(2)}e${e}`; } return v.toFixed(Math.max(0, Math.min(6, -Math.floor(Math.log10(s) + 1e-9)))).replace(/^-(0(\.0+)?)$/, '$1'); };
const text = (x: number, y: number, s: string, a = 'middle', c = SOFT, z = 12, more = '') => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${a}" fill="${c}" font-size="${z}"${more}>${esc(s)}</text>`;
const open = (w: number, h: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif"><rect width="${w}" height="${h}" fill="#fff"/>`;

/** One plot on paper. Peaks get their numbers when the plot is made of sticks. */
export function figure(p: Plot, w = W, h = H): Page {
  const L = p.y ? 94 : 74, R = w - 28, T = 52, B = h - 54; let [xa, xb] = range(p.lines.flatMap(l => range(l.x))), [ya, yb] = range(p.lines.flatMap(l => range(l.y)));
  if (p.bars || (ya > 0 && ya < yb * .35)) ya = Math.min(0, ya); if (xa === xb) { xa -= 1; xb += 1; } else if (p.bars) { const d = (xb - xa) * .03; xa -= d; xb += d; } if (ya === yb) yb = ya + 1; const pad = (yb - ya) * .09; yb += pad; if (ya < 0) ya -= pad * .5;
  const X = (v: number) => p.flip ? R - (v - xa) / (xb - xa) * (R - L) : L + (v - xa) / (xb - xa) * (R - L), Y = (v: number) => B - (v - ya) / (yb - ya) * (B - T), s = [open(w, h)];
  const yt = ticks(ya, yb, 5), xt = ticks(xa, xb, 8); for (const t of yt.at) s.push(`<path d="M${L} ${Y(t).toFixed(1)}H${R}" stroke="${RULE}"/>`, text(L - 10, Y(t) + 4, label(t, yt.s), 'end')); for (const t of xt.at) s.push(text(X(t), B + 20, label(t, xt.s)));
  if (p.y) s.push(text(0, 0, p.y, 'middle', SOFT, 12, ` transform="translate(20 ${(T + B) / 2}) rotate(-90)"`));
  if (p.x) s.push(text((L + R) / 2, h - 13, p.x)); if (p.title) s.push(text(L, 28, p.title.length > 100 ? `${p.title.slice(0, 99)}…` : p.title, 'start', INK, 15, ' font-weight="600"'));
  p.lines.forEach((l, k) => {
    const n = Math.min(l.x.length, l.y.length), c = HUES[k % 8];
    if (p.bars) {
      const col = new Map<number, number>(); for (let i = 0; i < n; i++) { const x = Math.round(X(l.x[i]) * 2) / 2, o = col.get(x); if (o === undefined || Math.abs(l.y[i]) > Math.abs(o)) col.set(x, l.y[i]); }
      const y0 = Y(0).toFixed(1); s.push(`<path d="${[...col].map(([x, y]) => `M${x} ${y0}V${Y(y).toFixed(1)}`).join('')}" stroke="${c}" stroke-width="1.4" fill="none"/>`);
      const o = Array.from({ length: n }, (_, i) => i).sort((a, b) => l.y[b] - l.y[a]).slice(0, 60), used: number[] = []; for (const i of o) { const x = X(l.x[i]); if (used.length > 11 || l.y[i] < yb * .04) break; if (used.some(u => Math.abs(u - x) < 46)) continue; used.push(x); s.push(text(x, Y(l.y[i]) - 6, num(Math.round(l.x[i] * 1e4) / 1e4, 8), 'middle', INK, 11)); }
    } else s.push(`<path d="${trace(l, n, X, Y, R - L)}" stroke="${c}" stroke-width="1.3" stroke-linejoin="round" fill="none"/>`);
    if (l.name && p.lines.length > 1 && k < 8) s.push(text(R, 28 + k * 16, l.name, 'end', c));
  });
  return { w, h, svg: `${s.join('')}</svg>`, name: p.title };
}

/** A line with no more than its lowest and highest point in every half pixel. */
function trace(l: Line, n: number, X: (v: number) => number, Y: (v: number) => number, px: number) {
  const k = Math.max(1, Math.floor(n / (px * 2))), out: string[] = []; let pen = 'M';
  const put = (i: number) => { const x = X(l.x[i]), y = Y(l.y[i]); if (!Number.isFinite(x + y)) { pen = 'M'; return; } out.push(`${pen}${x.toFixed(1)} ${y.toFixed(1)}`); pen = 'L'; };
  for (let i = 0; i < n; i += k) { if (k === 1) { put(i); continue; } let a = i, b = i; for (let j = i; j < Math.min(n, i + k); j++) { if (l.y[j] < l.y[a]) a = j; if (l.y[j] > l.y[b]) b = j; } put(Math.min(a, b)); if (a !== b) put(Math.max(a, b)); }
  return out.join('');
}

export interface Plane { z: Nums; w: number; h: number; x: [number, number]; y: [number, number]; xl?: string; yl?: string; title?: string }   // row 0 is y[0], drawn at the bottom unless y falls
/** Smaller, keeping the strongest value of every block. */
function shrink(p: Plane, mw: number, mh: number): Plane {
  const a = Math.ceil(p.w / mw), b = Math.ceil(p.h / mh); if (a < 2 && b < 2) return p; const w = Math.ceil(p.w / a), h = Math.ceil(p.h / b), z = new Float32Array(w * h);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const i = Math.floor(y / b) * w + Math.floor(x / a), v = p.z[y * p.w + x]; if (Math.abs(v) > Math.abs(z[i])) z[i] = v; } return { ...p, z, w, h };
}
function frame(p: Plane, w: number, h: number, body: string): Page {
  const L = 78, R = w - 30, T = p.title ? 52 : 28, B = h - 58, s = [open(w, h), `<svg x="${L}" y="${T}" width="${R - L}" height="${B - T}" viewBox="0 0 ${p.w} ${p.h}" preserveAspectRatio="none">${body}</svg>`, `<rect x="${L}" y="${T}" width="${R - L}" height="${B - T}" fill="none" stroke="#c9cad0"/>`];
  const xt = ticks(p.x[0], p.x[1], 8), yt = ticks(p.y[0], p.y[1], 7); for (const t of xt.at) { const x = L + (t - p.x[0]) / (p.x[1] - p.x[0]) * (R - L); s.push(`<path d="M${x.toFixed(1)} ${B}v5" stroke="#c9cad0"/>`, text(x, B + 20, label(t, xt.s))); }
  for (const t of yt.at) { const y = B - (t - p.y[0]) / (p.y[1] - p.y[0]) * (B - T); s.push(`<path d="M${L} ${y.toFixed(1)}h-5" stroke="#c9cad0"/>`, text(L - 10, y + 4, label(t, yt.s), 'end')); }
  if (p.xl) s.push(text((L + R) / 2, h - 14, p.xl)); if (p.yl) s.push(text(0, 0, p.yl, 'middle', SOFT, 12, ` transform="translate(20 ${(T + B) / 2}) rotate(-90)"`)); if (p.title) s.push(text(L, 30, p.title.slice(0, 100), 'start', INK, 15, ' font-weight="600"'));
  return { w, h, svg: `${s.join('')}</svg>`, name: p.title };
}

/** Contour lines, as every NMR program draws a plane. Levels start above the noise. */
export function contours(p0: Plane): View {
  const p = shrink(p0, 700, 700), { w, h, z } = p, k = Math.max(1, Math.floor(z.length / 40000)), s: number[] = []; let top = 0; for (let i = 0; i < z.length; i++) { const v = Math.abs(z[i]); if (v > top) top = v; if (i % k === 0 && Number.isFinite(v)) s.push(v); }
  if (!(top > 0)) throw new Error('This plane is empty.'); s.sort((a, b) => a - b); const noise = s[Math.floor(s.length * .6)] || 0; let base = Math.max(noise * 9, top * .012); if (base > top * .5) base = top * .25;
  const N = 11, f = Math.max(1.18, (top * .9 / base) ** (1 / N)), body: string[] = []; let budget = 260000;
  for (const sign of [1, -1]) for (let l = 0; l < N; l++) { const c = base * f ** l; if (c > top) break; const d: string[] = [];
    for (let y = 0; y < h - 1 && budget > 0; y++) for (let x = 0; x < w - 1; x++) {
      const i = y * w + x, a = z[i] * sign, b = z[i + 1] * sign, e = z[i + w + 1] * sign, g = z[i + w] * sign, m = (a > c ? 1 : 0) | (b > c ? 2 : 0) | (e > c ? 4 : 0) | (g > c ? 8 : 0); if (!m || m === 15) continue;
      const X = x + .5, V = h - y - .5, t = (u: number, v: number) => (c - u) / (v - u), S = () => `${(X + t(a, b)).toFixed(2)} ${V}`, E = () => `${X + 1} ${(V - t(b, e)).toFixed(2)}`, U = () => `${(X + t(g, e)).toFixed(2)} ${V - 1}`, Q = () => `${X} ${(V - t(a, g)).toFixed(2)}`; budget--;
      const seg = (u: string, v: string) => d.push(`M${u}L${v}`);
      if (m === 1 || m === 14) seg(Q(), S()); else if (m === 2 || m === 13) seg(S(), E()); else if (m === 4 || m === 11) seg(E(), U()); else if (m === 8 || m === 7) seg(U(), Q()); else if (m === 3 || m === 12) seg(Q(), E()); else if (m === 6 || m === 9) seg(S(), U()); else if (m === 5) { seg(Q(), S()); seg(E(), U()); } else { seg(S(), E()); seg(U(), Q()); }
    }
    if (d.length) body.push(`<path d="${d.join('')}" stroke="${sign > 0 ? `hsl(${212 + l * 4} 78% ${58 - l * 3}%)` : `hsl(${20 - l} 90% ${60 - l * 2}%)`}" fill="none" stroke-width=".9" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`);
  }
  return { kind: 'pages', pages: [frame(p, 900, 860, body.join(''))] };
}

type Stop = [number, number, number]; const PAPER: Stop[] = [[255, 255, 255], [222, 236, 250], [150, 196, 240], [62, 130, 220], [60, 60, 170], [40, 16, 84]], FIRE: Stop[] = [[6, 5, 20], [52, 16, 104], [138, 34, 106], [212, 72, 66], [250, 150, 40], [252, 248, 180]];
const ramp = (s: Stop[], t: number): Stop => { const v = Math.min(1, Math.max(0, t || 0)) * (s.length - 1), i = Math.min(s.length - 2, Math.floor(v)), f = v - i; return [0, 1, 2].map(k => s[i][k] + (s[i + 1][k] - s[i][k]) * f) as Stop; };
export function paint(z: Nums, low: number, high: number, curve = .5, dark = true) { const o = new Uint8ClampedArray(z.length * 4), lut = Array.from({ length: 256 }, (_, i) => ramp(dark ? FIRE : PAPER, i / 255)); for (let i = 0; i < z.length; i++) { const t = Math.max(0, Math.min(1, (z[i] - low) / (high - low || 1))) ** curve, c = lut[Math.round(t * 255) || 0]; o[i * 4] = c[0]; o[i * 4 + 1] = c[1]; o[i * 4 + 2] = c[2]; o[i * 4 + 3] = 255; } return o; }

/** Measured values as colour, with axes. */
export async function heat(p0: Plane, curve = .4): Promise<View> {
  const p = shrink(p0, 1400, 1000), s: number[] = [], k = Math.max(1, Math.floor(p.z.length / 60000)); for (let i = 0; i < p.z.length; i += k) if (Number.isFinite(p.z[i])) s.push(p.z[i]); s.sort((a, b) => a - b); const lo = s[Math.floor(s.length * .02)] ?? 0, hi = Math.max(s[Math.floor(s.length * .9995)] ?? 1, range(p.z)[1] * .25), rgba = paint(p.z, lo, hi, curve, false);
  const url = await png(p.w, p.h, rgba); return { kind: 'pages', pages: [frame(p, 1000, 700, `<image href="${url}" width="${p.w}" height="${p.h}" preserveAspectRatio="none"/>`)] };
}
/** Rows are flipped here: paper has its origin at the bottom. */
async function png(w: number, h: number, rgba: Uint8ClampedArray) {
  const { zlibSync } = await import('fflate'), raw = new Uint8Array((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0, o = y * (w * 3 + 1) + 1, i = (h - 1 - y) * w * 4; x < w; x++, i += 4) { raw[o++] = rgba[i]; raw[o++] = rgba[i + 1]; raw[o++] = rgba[i + 2]; }
  const crc = (b: Uint8Array) => { let c = -1; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; }, chunk = (t: string, d: Uint8Array) => { const o = new Uint8Array(d.length + 12), v = new DataView(o.buffer); v.setUint32(0, d.length); for (let i = 0; i < 4; i++) o[4 + i] = t.charCodeAt(i); o.set(d, 8); v.setUint32(d.length + 8, crc(o.subarray(4, d.length + 8))); return o; };
  const head = new Uint8Array(13), hv = new DataView(head.buffer); hv.setUint32(0, w); hv.setUint32(4, h); head[8] = 8; head[9] = 2; let s = ''; for (const b of [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlibSync(raw)), chunk('IEND', new Uint8Array())]) for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return `data:image/png;base64,${btoa(s)}`;
}

const MONTH = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Every maker writes the day its own way. All that is written with strokes here comes from programs that put the month first. */
export const when = (s: string): string => {
  const t = s.trim(), put = (y: number, m: number, d: number) => m > 0 && m < 13 && d > 0 && d < 32 ? `${y < 70 ? y + 2000 : y < 100 ? y + 1900 : y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : t; let m = /^(\d{4})[-/.](\d\d?)[-/.](\d\d?)/.exec(t); if (m) return put(+m[1], +m[2], +m[3]);
  m = /^(\d\d?)\/(\d\d?)\/(\d{4}|\d\d)\b/.exec(t); if (m) return put(+m[3], +m[1], +m[2]); m = /^(\d\d?)[- ]([a-z]{3})[a-z]*[- ,]+(\d{4}|\d\d)\b/i.exec(t); if (m) return put(+m[3], MONTH.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  m = /^(?:[a-z]{3},? )?([a-z]{3})[a-z]* +(\d\d?),? (?:[\d:]+ )?(\d{4})\b/i.exec(t); return m ? put(+m[3], MONTH.indexOf(m[1].toLowerCase()) + 1, +m[2]) : t;
};
const LOW = '₀₁₂₃₄₅₆₇₈₉', small = (s: string, to: string) => s.replace(/\d/g, d => to[+d]);
const say = (k: string, v: string) => {
  const t = v.replace(/\s+/g, ' ').trim(); if (k === 'Date' || k === 'Recorded') return when(t); if (k === 'Instrument') return /^(instrument model|unknown|none|n\.i\.g\.|n\/a)$/i.test(t) ? '' : t.replace(/^\d+ \(([^)]+)\)$/, '$1').replace(/_SN\w*( \[\d+\])?$/, '');
  if (k === 'Detector' || k === 'Signal') return t.replace(/^\w+ \w, Sig=(\d+),.*$/, 'Absorption at $1 nm'); if (k === 'Kind') return t === t.toUpperCase() ? (/^(NMR|EPR|ESR|UV)\b/.exec(t)?.[0] ?? t[0] ?? '') + t.slice(/^(NMR|EPR|ESR|UV)\b/.exec(t)?.[0].length ?? 1).toLowerCase() : t;
  if (k === 'Nucleus' || k === 'Nuclei') return t.replace(/\b(?:([A-Z][a-z]?)(\d+)|(\d+)([A-Z][a-z]?))\b/g, (_, a, b, c, d) => small(b ?? c, '⁰¹²³⁴⁵⁶⁷⁸⁹') + (a ?? d)); if (k === 'Solvent') return small(t.replace(/^cdcl3$/i, 'CDCl3').replace(/^(\w+)[- _]?d(\d)$/i, '$1-d$2'), LOW); if (k === 'Formula') return small(t.replace(/ /g, ''), LOW);
  if (k === 'Sample') return t.split(/\s*;\s*/).filter(Boolean).join(', '); if (k === 'Name' || k === 'Title') return /^\S+\.(sp|spa|spg|spc)$/i.test(t) ? '' : t; return k === 'Experiment' ? t.replace(/\.experiment$/i, '') : t;
};
/** An empty value is dropped, so facts stay few. */
export const facts = (o: Record<string, string | number | undefined | null | false>): Facts => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? say(k, v).slice(0, 120) : v]).filter(([, v]) => v !== undefined && v !== null && v !== false && v !== '' && !Number.isNaN(v))) as Facts;
export const latin = (b: Bytes) => new TextDecoder('latin1').decode(b);
