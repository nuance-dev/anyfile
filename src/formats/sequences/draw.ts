import { esc } from '../../core/bytes.ts';
export const FONT = "-apple-system,'Segoe UI',Inter,'Helvetica Neue',Arial,sans-serif", INK = '#1d1e22', SOFT = '#74767e', HAIR = '#dcdde2';
export const f1 = (n: number) => String(Math.round(n * 100) / 100);
/** How wide a line of text will roughly be. */
export const wide = (s: string, size = 12) => { let w = 0; for (const c of s) w += /[ilIj.,:;'|!()[\] ]/.test(c) ? .3 : /[A-Zmw@%]/.test(c) ? .7 : .55; return w * size; };
export const clip = (s: string, room: number, size = 12) => { if (wide(s, size) <= room) return s; let t = s; while (t && wide(t + '…', size) > room) t = t.slice(0, -1); return t ? t + '…' : ''; };
export const say = (x: number, y: number, s: string, o: { size?: number; fill?: string; anchor?: 'middle' | 'end'; weight?: number; italic?: boolean; turn?: number } = {}) => `<text x="${f1(x)}" y="${f1(y)}" font-size="${o.size ?? 12}" fill="${o.fill ?? INK}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${o.weight ? ` font-weight="${o.weight}"` : ''}${o.italic ? ' font-style="italic"' : ''}${o.turn ? ` transform="rotate(${f1(o.turn)} ${f1(x)} ${f1(y)})"` : ''}>${esc(s.replace(/[\x00-\x1f\ufffe\uffff]/g, '').replace(/ {2,}/g, '\u2003'))}</text>`;
export const svg = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f1(w)} ${f1(h)}" width="${f1(w)}" height="${f1(h)}" font-family="${FONT}"><rect width="100%" height="100%" fill="#fff"/>${body}</svg>`;
export const nice = (span: number, want: number) => { const r = span / Math.max(1, want), p = 10 ** Math.floor(Math.log10(r || 1)); return Math.max(1, ([1, 2, 5, 10].find(m => m * p >= r) ?? 10) * p); };
export const place = (n: number, step: number) => step >= 1e6 || n >= 1e7 && step >= 1e4 ? `${+(n / 1e6).toFixed(2)} Mb` : step >= 1000 ? `${+(n / 1000).toFixed(1).replace(/\.0$/, '')} kb` : n.toLocaleString('en');
export const safe = (c: string | undefined) => c && /^#[\da-f]{6}$/i.test(c) ? c : undefined;
/** Ink that reads on a colour. */
export const on = (c: string) => { const n = parseInt(c.slice(1), 16); return ((n >> 16) * .299 + (n >> 8 & 255) * .587 + (n & 255) * .114) > 150 ? INK : '#fff'; };

/** Pale colours get a line of their own shade, or they would vanish on white. */
const edge = (c: string) => { const n = parseInt(c.slice(1), 16), v = [n >> 16, n >> 8 & 255, n & 255]; return v[0] * .299 + v[1] * .587 + v[2] * .114 > 205 ? '#' + v.map(x => Math.round(x * .62).toString(16).padStart(2, '0')).join('') : undefined; };
const KIND: [RegExp, string][] = [[/^cds$/i, '#5a8dee'], [/gene|mrna|transcript/i, '#8fb3f4'], [/promoter|tata|-35|-10|enhancer|tf_bind/i, '#f2a03d'], [/terminator|polya/i, '#e5646a'], [/ori|replication/i, '#f3c948'], [/trna/i, '#3fb8a5'], [/rrna|ncrna|misc_rna|snrna|tmrna/i, '#a678dd'], [/primer/i, '#b06ad4'], [/exon/i, '#5a8dee'], [/utr|intron/i, '#b9cdf5'], [/ltr|repeat|mobile|transpos/i, '#c98d5a'], [/helix/i, '#e5646a'], [/strand|sheet/i, '#f3c948'], [/turn|coil/i, '#7fc9a2'], [/domain|region|motif/i, '#5a8dee'], [/bind|site|metal/i, '#f2a03d'], [/variant|mutagen|conflict|variation|snp/i, '#d977b4'], [/signal|transit|propep|peptide/i, '#3fb8a5'], [/regulat|rbs/i, '#e9a37a'], [/transmem|intramem/i, '#8c6fd6'], [/chain/i, '#9fb0c8']];
export const tint = (type: string) => KIND.find(([r]) => r.test(type))?.[1] ?? '#a9b2c0';

export interface Mark { from: number; to: number; parts?: [number, number][]; strand: number; type: string; name: string; color?: string; thick?: [number, number] }
/** Puts things that overlap on lanes of their own. */
export function lanes<T>(items: T[], at: (t: T) => [number, number], most = Infinity): { lane: number[]; count: number } { const ends: number[] = [], lane = items.map(t => { const [a, b] = at(t); let l = ends.findIndex(e => e <= a); if (l < 0) l = ends.length; if (l >= most) return -1; ends[l] = b; return l; }); return { lane, count: ends.length }; }

/** A ruler and the features under it, the way a genome browser sets them. Returns the drawing and what did not fit. */
export function track(marks: Mark[], from: number, to: number, o: { w?: number; title?: string; note?: string; most?: number; rows?: boolean } = {}): { svg: string; w: number; h: number; left: number } {
  const w = o.w ?? 1200, L = o.rows ? 150 : 28, R = 28, span = Math.max(1, to - from), k = (w - L - R) / span, X = (p: number) => L + (p - from) * k, body: string[] = []; let y = 30;
  if (o.title) { body.push(say(L, y + 4, clip(o.title, w - L - R, 17), { size: 17, weight: 600 })); y += 22; } if (o.note) { body.push(say(L, y + 2, clip(o.note, w - L - R, 12.5), { size: 12.5, fill: SOFT })); y += 22; }
  const step = nice(span, 9), top = y + 14; body.push(`<path d="M${L} ${top}H${w - R}" stroke="#b9bbc3" stroke-width="1"/>`); let grid = ''; for (let p = Math.ceil((from + 1) / step) * step; p <= to; p += step) { const x = X(p); body.push(`<path d="M${f1(x)} ${top}v-5" stroke="#b9bbc3"/>`, say(x, top - 9, place(p, step), { size: 11, fill: SOFT, anchor: 'middle' })); grid += `M${f1(x)} ${top}V@`; } y = top + 14;
  let left = 0; const H = 14, sets: [string, Mark[]][] = o.rows ? [...marks.reduce((m, a) => m.set(a.type, [...m.get(a.type) ?? [], a]), new Map<string, Mark[]>())] : [['', marks]];
  for (const [type, set] of sets) {
    const list = [...set].sort((a, b) => a.from - b.from || b.to - a.to), text = list.map(m => { const room = (m.to - m.from) * k, one = o.rows || !m.name ? '' : m.name; return { inside: !m.parts && !!m.name && wide(m.name, 10.5) + 14 < room, one }; });
    const { lane, count } = lanes(list, m => { const i = list.indexOf(m), t = text[i], a = X(m.from), b = Math.max(a + 2, X(m.to)); return [a, (t.inside || !t.one ? b : Math.max(b, a + wide(t.one, 11) + 4)) + (o.rows ? 1 : 7)]; }, o.most ?? 60);
    const high = o.rows ? 18 : list.some((_, i) => text[i].one && !text[i].inside) ? 32 : 20; if (o.rows) body.push(say(L - 14, y + 11, clip(type, L - 24, 12), { fill: SOFT, anchor: 'end' }));
    list.forEach((m, i) => { if (lane[i] < 0) { left++; return; } const t = text[i], out = high === 32, yy = y + lane[i] * high + (out ? 14 : 0), a = X(m.from), b = Math.max(a + 1.2, X(m.to)), c = safe(m.color) ?? tint(m.type); body.push(`<g><title>${esc([m.name, m.type, `${(m.from + 1).toLocaleString('en')} to ${m.to.toLocaleString('en')}`].filter(Boolean).join(', '))}</title>${shape(m, a, b, yy, H, c, X)}</g>`); if (t.inside) body.push(say((a + b) / 2, yy + 10.8, m.name, { size: 10.5, fill: on(c), anchor: 'middle' })); else if (t.one) body.push(say(Math.max(a, 2), yy - 3.5, t.one, { size: 11 })); });
    y += Math.max(1, count) * high + (o.rows ? 6 : 0);
  }
  const h = y + 24; return { w, h, left, svg: svg(w, h, `<path d="${grid.replaceAll('@', f1(h - 16))}" stroke="#f0f0f3" fill="none"/>${body.join('')}`) };
}
function shape(m: Mark, a: number, b: number, y: number, h: number, c: string, X: (p: number) => number): string {
  const mid = y + h / 2, e = edge(c), line = e && b - a > 3 ? ` stroke="${e}" stroke-width=".8"` : '';
  if (m.parts && m.parts.length) {
    let s = `<path d="M${f1(a)} ${f1(mid)}H${f1(b)}" stroke="${c}" stroke-width="1.2"/>`; if (m.strand && b - a > 24) { let d = ''; for (let x = a + 9; x < b - 5; x += Math.max(16, (b - a) / 60)) d += m.strand > 0 ? `M${f1(x - 2.5)} ${f1(mid - 3)}l3 3l-3 3` : `M${f1(x + 2.5)} ${f1(mid - 3)}l-3 3l3 3`; s += `<path d="${d}" stroke="${c}" stroke-width="1" fill="none" opacity=".75"/>`; }
    for (const [p, q] of m.parts.slice(0, 3000)) { const bits: [number, number, number][] = m.thick ? ([[p, Math.min(q, m.thick[0]), .5], [Math.max(p, m.thick[0]), Math.min(q, m.thick[1]), 1], [Math.max(p, m.thick[1]), q, .5]] as [number, number, number][]).filter(t => t[1] > t[0]) : [[p, q, 1]]; for (const [u, v, t] of bits) s += `<rect x="${f1(X(u))}" y="${f1(mid - h * t / 2)}" width="${f1(Math.max(1, X(v) - X(u)))}" height="${f1(h * t)}" rx="1.5" fill="${c}"${line}/>`; } return s;
  }
  const n = b - a, tip = m.strand ? Math.min(6, n) : 0; if (n < 4 || !tip) return `<rect x="${f1(a)}" y="${f1(y)}" width="${f1(n)}" height="${h}" rx="${n > 6 ? 3 : 0}" fill="${c}"${line}/>`;
  return `<path d="${m.strand > 0 ? `M${f1(a)} ${f1(y)}H${f1(b - tip)}L${f1(b)} ${f1(mid)}L${f1(b - tip)} ${f1(y + h)}H${f1(a)}Z` : `M${f1(b)} ${f1(y)}H${f1(a + tip)}L${f1(a)} ${f1(mid)}L${f1(a + tip)} ${f1(y + h)}H${f1(b)}Z`}" fill="${c}"${line}/>`;
}

/** A plasmid, drawn as the ring it is. */
export function ring(marks: Mark[], length: number, name: string): { svg: string; w: number; h: number } {
  const best = marks.length > 90 ? [...marks].sort((a, b) => (b.to - b.from) - (a.to - a.from)).slice(0, 90) : marks, labels = best.filter(m => m.name), rows = Math.ceil(labels.length / 2), R = Math.max(210, Math.min(700, rows * 8.5)), side = Math.min(250, Math.max(90, ...labels.map(l => wide(l.name, 12)))) + 60, W = 2 * (R + side), H = 2 * R + 130, cx = W / 2, cy = H / 2, T = 16;
  const ang = (p: number) => p / length * Math.PI * 2 - Math.PI / 2, at = (r: number, a: number) => `${f1(cx + r * Math.cos(a))} ${f1(cy + r * Math.sin(a))}`, body: string[] = [];
  for (const r of [R, R - 4]) body.push(`<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${r}" fill="none" stroke="#3a3c44" stroke-width="1.3"/>`);
  const ticks = nice(length, 10); for (let p = ticks; p <= length - ticks * .4; p += ticks) { const a = ang(p); body.push(`<path d="M${at(R, a)}L${at(R + 11, a)}" stroke="#8d8f98"/>`); }
  const sorted = [...marks].sort((a, b) => (b.to - b.from) - (a.to - a.from)), used: [number, number][][] = [], lane = new Map<Mark, number>();
  for (const m of sorted) { const segs: [number, number][] = m.to > length ? [[m.from, length], [0, m.to - length]] : m.parts && m.to - m.from > length / 4 ? m.parts : [[m.from, m.to]]; let l = 0; while (l < 7 && used[l]?.some(u => segs.some(s => s[0] < u[1] && u[0] < s[1]))) l++; (used[l] ??= []).push(...segs); lane.set(m, l); }
  const depth = used.length, step = Math.min(T + 5, (R - 95) / Math.max(1, depth)), thick = Math.min(T, step - 3), mid = (l: number) => R - 2 - l * step - (l ? 8 : 0);
  for (const m of sorted) {
    const l = lane.get(m)!, r = mid(l), c = safe(m.color) ?? tint(m.type), bits: [number, number][] = m.parts ?? [[m.from, m.to]], line = edge(c); if (m.parts && m.to - m.from <= length / 4) body.push(`<path d="M${at(r, ang(m.from))}A${f1(r)} ${f1(r)} 0 0 1 ${at(r, ang(m.to))}" fill="none" stroke="${c}" stroke-width="1.4"/>`);
    bits.forEach(([from, to], n) => { const point = m.strand > 0 ? n === bits.length - 1 : n === 0, a0 = ang(from), a1 = Math.max(a0 + .004, ang(to)), full = a1 - a0 > Math.PI * 2 - .001, A1 = full ? a0 + Math.PI * 2 - .002 : a1, tip = m.strand && point ? Math.min(11 / r, (A1 - a0) * .6) : 0, o = r + thick / 2, i = r - thick / 2, big = (x: number, y: number) => y - x > Math.PI ? 1 : 0;
    const arc = (s: number, e: number, out: number, inn: number) => m.strand > 0 ? `M${at(out, s)}A${f1(out)} ${f1(out)} 0 ${big(s, e - tip)} 1 ${at(out, e - tip)}L${at(r, e)}L${at(inn, e - tip)}A${f1(inn)} ${f1(inn)} 0 ${big(s, e - tip)} 0 ${at(inn, s)}Z` : m.strand < 0 ? `M${at(out, e)}A${f1(out)} ${f1(out)} 0 ${big(s + tip, e)} 0 ${at(out, s + tip)}L${at(r, s)}L${at(inn, s + tip)}A${f1(inn)} ${f1(inn)} 0 ${big(s + tip, e)} 1 ${at(inn, e)}Z` : `M${at(out, s)}A${f1(out)} ${f1(out)} 0 ${big(s, e)} 1 ${at(out, e)}L${at(inn, e)}A${f1(inn)} ${f1(inn)} 0 ${big(s, e)} 0 ${at(inn, s)}Z`;
    body.push(`<path d="${arc(a0, A1, o, i)}" fill="${c}" stroke="${line ?? '#fff'}" stroke-width=".8"><title>${esc(`${m.name || m.type}, ${(m.from + 1).toLocaleString('en')} to ${((m.to - 1) % length + 1).toLocaleString('en')}`)}</title></path>`); });
  }
  const centre = (m: Mark) => { if (!m.parts || m.to - m.from <= length / 4) return (m.from + m.to) / 2; const b = m.parts.reduce((x, y) => y[1] - y[0] > x[1] - x[0] ? y : x); return (b[0] + b[1]) / 2; };
  const sideOf = (m: Mark) => { const c = ang(centre(m)); return Math.cos(c) >= 0 ? 1 : -1; };
  for (const s of [1, -1]) {
    const set = labels.filter(m => sideOf(m) === s).map(m => { const a = ang(centre(m)); return { m, a, y: cy + (R + 26) * Math.sin(a) }; }).sort((p, q) => p.y - q.y), gap = Math.min(17, (H - 20) / Math.max(1, set.length)), y = set.map(e => e.y);
    for (let i = 1; i < y.length; i++) y[i] = Math.max(y[i], y[i - 1] + gap); const over = (y.at(-1) ?? 0) - (H - 14); if (over > 0) { y[y.length - 1] -= over; for (let i = y.length - 2; i >= 0; i--) y[i] = Math.min(y[i], y[i + 1] - gap); }
    // Push down only as far as needed, then centre each crowd on where it belongs.
    for (let turn = 0; turn < 40; turn++) for (let i = 0; i < y.length; i++) { const lo = i ? y[i - 1] + gap : 14, hi = i + 1 < y.length ? y[i + 1] - gap : H - 14; if (hi >= lo) y[i] = Math.min(hi, Math.max(lo, y[i] + (set[i].y - y[i]) * .5)); }
    set.forEach((e, i) => { const dy = y[i] - cy, reach = Math.abs(dy) < R + 20 ? Math.sqrt((R + 20) ** 2 - dy * dy) : 0, x = cx + s * Math.max(reach, Math.abs((R + 14) * Math.cos(e.a)) + 3, 14), c = safe(e.m.color) ?? tint(e.m.type); body.push(`<path d="M${at(R + 7, e.a)}L${at(R + 13, e.a)}L${f1(x)} ${f1(y[i])}h${s * 8}" fill="none" stroke="#b4b6be" stroke-width=".9"/><circle cx="${f1(x + s * 14)}" cy="${f1(y[i])}" r="3.2" fill="${c}"${edge(c) ? ` stroke="${edge(c)}" stroke-width=".8"` : ''}/>`, say(x + s * 21, y[i] + 4, clip(e.m.name, side - 45, 12), s < 0 ? { anchor: 'end' } : {})); });
  }
  const inner = 2 * (mid(depth - 1) - thick) * .82; let size = 24; while (size > 12 && wide(name, size) > inner) size--; body.push(say(cx, cy, clip(name, inner, size), { size, weight: 600, anchor: 'middle' }), say(cx, cy + 22, `${length.toLocaleString('en')} bp`, { size: 14, fill: SOFT, anchor: 'middle' }));
  return { svg: svg(W, H, body.join('')), w: W, h: H };
}
