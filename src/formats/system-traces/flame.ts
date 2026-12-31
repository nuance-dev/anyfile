// Flame graphs and timelines, drawn. Deep zoom shows the names of small frames, so their letters are set small rather than left out.
import type { Cell, Opened, Page, View } from '../../core/types.ts';
import { count, esc, plural, sheet, took, type Facts, type Sheet } from './kit.ts';

export interface Frame { name: string; v: number; self: number; kids: Map<string, Frame> }
export const frame = (name: string): Frame => ({ name, v: 0, self: 0, kids: new Map() });
export class Stacks {
  root = frame(''); n = 0; private made = 0;
  /** Outermost first. */
  add(stack: string[], v: number) { if (!(v > 0)) return; let f = this.root; f.v += v; this.n++; for (let i = 0; i < stack.length && i < 2000; i++) { let k = f.kids.get(stack[i]); if (!k) { if (++this.made > 1e6) break; f.kids.set(stack[i], k = frame(stack[i])); } k.v += v; f = k; } f.self += v; }
}

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const warm = (s: string) => { const h = hash(s.replace(/[:(<[].*$/, '')); return `hsl(${14 + h % 34} ${88 - (h >> 6) % 14}% ${66 + (h >> 11) % 13}%)`; };
const COOL = ['#a9c8f5', '#b7dfc3', '#f7d794', '#f5b8a5', '#cdbdf0', '#a5dcdc', '#f2bcd3', '#d5dba0', '#c4cedb', '#f3c99b'];
export const cool = (s: string) => COOL[hash(s) % COOL.length];
export const FONT = 'font-family="-apple-system,BlinkMacSystemFont,Inter,Segoe UI,Roboto,Helvetica,Arial,sans-serif"';
const WIDE = .56, n2 = (n: number) => +n.toFixed(3);
/** One bar with as much of its name as fits. */
export function bar(x: number, y: number, w: number, h: number, name: string, fill: string): string {
  let s = `<rect x="${n2(x)}" y="${y}" width="${n2(Math.max(.05, w - Math.min(.6, w * .12)))}" height="${h - 1}" fill="${fill}"${w > 6 ? ' rx="1.5"' : ''}/>`; const size = Math.min(11.5, (w * .9) / (Math.min(name.length, 12) * WIDE)); if (size < .55 || !name) return s;
  const pad = Math.min(5, w * .05), fit = Math.floor((w - 2 * pad) / (size * WIDE)), t = name.length <= fit ? name : name.slice(0, Math.max(1, fit - 1)) + '…'; s += `<text x="${n2(x + pad)}" y="${n2(y + (h - 1) / 2 + size * .35)}"${size < 11.5 ? ` font-size="${n2(size)}"` : ''}>${esc(t)}</text>`; return s;
}

const H = 21;
export function flame(st: Stacks, say: string, paint: (s: string) => string = warm): Page {
  const root = st.root, tall = (f: Frame) => { let n = 0, on = [f]; while (on.length && n < 90) { n++; on = on.flatMap(k => [...k.kids.values()].filter(q => q.v > root.v * .004)); } return n; }, W = Math.round(Math.min(1500, Math.max(920, tall(root) * H * 1.7))); if (!(root.v > 0)) throw new Error('No samples were recorded'); const all: [Frame, number, number][] = []; let least = .12;
  const walk = () => { all.length = 0; const todo: [Frame, number, number][] = [[root, 0, 0]]; while (todo.length) { const t = todo.pop()!; all.push(t); if (all.length > 9000) return false; const [f, x, d] = t; let at = x; for (const k of [...f.kids.values()].sort((a, b) => b.v - a.v)) { const w = k.v / root.v * W; if (w >= least && d < 400) todo.push([k, at, d + 1]); at += w; } } return true; };
  while (!walk() && least < 20) least *= 1.8; const deep = Math.max(...all.map(a => a[2])) + 1, h = deep * H + 32;
  return { w: W + 32, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W + 32} ${h}" font-size="11.5" fill="#2a1a10" ${FONT}><rect width="100%" height="100%" fill="#fff"/><g transform="translate(16 16)">${all.map(([f, x, d]) => bar(x, d * H, f.v / root.v * W, H, d ? f.name : say, d ? paint(f.name) : '#e4e4e7')).join('')}</g></svg>` };
}
/** Where the time went, function by function. A function that calls itself is counted once. */
export function heaviest(st: Stacks, unit: (v: number) => Cell, label = 'Time'): Sheet {
  const by = new Map<string, [number, number]>(), open = new Map<string, number>(), get = (n: string) => { let g = by.get(n); if (!g) by.set(n, g = [0, 0]); return g; };
  const todo: (Frame | string)[] = [...st.root.kids.values()]; while (todo.length) { const f = todo.pop()!; if (typeof f === 'string') { open.set(f, open.get(f)! - 1); continue; } const g = get(f.name), o = open.get(f.name) ?? 0; g[0] += f.self; if (!o) g[1] += f.v; open.set(f.name, o + 1); todo.push(f.name, ...f.kids.values()); }
  const T = st.root.v, pc = (v: number) => +(v / T * 100).toFixed(1); return sheet('Functions', ['Function', `${label} in itself`, '%', `${label} with what it calls`, '% with calls'], [...by].sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1]).slice(0, 50000).map(([n, [s, t]]) => [n, unit(s), pc(s), unit(t), pc(t)]));
}
export interface Part { name?: string; stacks: Stacks; say: string; unit: (v: number) => Cell; label?: string; paint?: (s: string) => string }
export function flames(parts: Part[], facts: Facts, more: Opened['also'] = []): Opened {
  parts = parts.filter(p => p.stacks.root.v > 0); if (!parts.length) throw new Error('No samples were recorded'); const many = parts.length > 1;
  const sheets = parts.slice(0, 12).map(p => { const s = heaviest(p.stacks, p.unit, p.label); return many ? { ...s, name: p.name ?? s.name } : s; });
  return { view: { kind: 'boards', boards: parts.slice(0, 40).map((p, i) => ({ x: 0, y: 0, ...flame(p.stacks, p.say, p.paint), name: many ? p.name || `Part ${i + 1}` : undefined })) }, facts, also: [{ name: 'Functions', view: { kind: 'table' as const, sheets } }, ...more].slice(0, 3) };
}

/* Timelines */
export interface Slice { t: number; d: number; name: string; depth: number }
export interface Lane { name: string; group?: string; slices: Slice[]; marks?: { t: number; name: string }[]; line?: { t: number; v: number }[] }
/** Puts bars that overlap below one another. */
export function nest(s: { t: number; d: number; name: string }[]): Slice[] { s.sort((a, b) => a.t - b.t || b.d - a.d); const ends: number[] = [], out: Slice[] = []; for (const x of s) { while (ends.length && ends[ends.length - 1] <= x.t + 1e-9) ends.pop(); out.push({ ...x, depth: ends.length }); ends.push(x.t + x.d); } return out; }
const step = (span: number, n: number) => { const r = span / n, p = 10 ** Math.floor(Math.log10(r)), m = r / p; return p * (m > 5 ? 10 : m > 2 ? 5 : m > 1 ? 2 : 1); };
/** Times in milliseconds. */
export function timeline(lanes: Lane[], facts: Facts, also?: Opened['also']): Opened {
  lanes = lanes.filter(l => l.slices.length || l.marks?.length || l.line?.length); if (!lanes.length) throw new Error('Nothing was recorded'); let a = Infinity, z = -Infinity;
  for (const l of lanes) { for (const s of l.slices) { a = Math.min(a, s.t); z = Math.max(z, s.t + s.d); } for (const s of l.marks ?? []) { a = Math.min(a, s.t); z = Math.max(z, s.t); } for (const s of l.line ?? []) { a = Math.min(a, s.t); z = Math.max(z, s.t); } } if (!(z > a)) z = a + 1;
  const high = lanes.slice(0, 400).reduce((h, l) => h + Math.max(26, Math.min(60, l.slices.reduce((m, s) => Math.max(m, s.depth), -1) + 1) * 18 + 6, l.line?.length ? 46 : 0), 60), L = 190, TW = Math.round(Math.min(1700, Math.max(1000, high * 1.7 - L))), k = TW / (z - a), X = (t: number) => L + (t - a) * k; let y = 34, body = '', group: string | undefined, left = 26000, hid = 0;
  const cut = (s: string, n: number) => s.length > n ? s.slice(0, n - 1) + '…' : s;
  for (const l of lanes.slice(0, 400)) {
    if (l.group !== undefined && l.group !== group) { group = l.group; y += 8; body += `<text x="14" y="${y + 14}" font-weight="600" font-size="12.5" fill="#1c1c1f">${esc(cut(group, 90))}</text>`; y += 24; }
    const deep = l.slices.reduce((m, s) => Math.max(m, s.depth), -1) + 1, rows = Math.min(deep, 60), h = Math.max(20, rows * 18 + (l.marks?.length ? 12 : 0), l.line?.length ? 40 : 0); body += `<rect x="0" y="${y - 3}" width="${L + TW + 14}" height="${h + 6}" fill="#f7f7f8"/><rect x="${L}" y="${y - 3}" width="${TW}" height="${h + 6}" fill="#fff"/><text x="14" y="${y + 12}" fill="#6b6c70">${esc(cut(l.name, 27))}</text>`;
    if (l.line?.length) { const top = Math.max(...l.line.map(p => p.v), 1e-9); let d = '', pts = l.line; if (pts.length > 3000) { const every = Math.ceil(pts.length / 3000); pts = pts.filter((_, i) => i % every === 0); } pts.forEach((p, i) => { const yy = n2(y + 38 - p.v / top * 34); d += i ? `H${n2(X(p.t))}V${yy}` : `M${n2(X(p.t))} ${y + 38}V${yy}`; }); body += `<path d="${d}H${L + TW}V${y + 38}Z" fill="#a9c8f5"/><text x="14" y="${y + 28}" font-size="10" fill="#a4a5a9">up to ${esc(count(top))}</text>`; }
    // Bars too thin to see are joined, so that a busy stretch still shows as busy.
    const till = new Float64Array(rows).fill(-1); for (const s of l.slices) { if (s.depth >= rows) { hid++; continue; } const x = X(s.t), w = Math.max(.12, s.d * k); if (w < .4 && x < till[s.depth] + .25 || left <= 0) { hid++; continue; } till[s.depth] = x + w; left--; body += bar(x, y + s.depth * 18, w, 18, s.name, cool(s.name)); }
    let last = -9; for (const m of l.marks ?? []) { const x = X(m.t), yy = y + rows * 18; if (x - last < 1) continue; last = x; body += `<path d="M${n2(x)} ${yy}l3.5 6-3.5 6-3.5-6z" fill="#e2603c"/>`; } y += h + 9;
  }
  const st = step(z - a, 10); let ticks = ''; for (let t = 0; t <= z - a + 1e-9; t += st) { const x = n2(L + t * k); ticks += `<path d="M${x} 24V${y}" stroke="#000" stroke-opacity=".08"/><text x="${x > L + TW - 40 ? x - 4 : x + 4}" y="18" font-size="10.5" fill="#8b8c90"${x > L + TW - 40 ? ' text-anchor="end"' : ''}>${esc(took(t))}</text>`; } const w = L + TW + 14, h = y + 8;
  return { view: { kind: 'boards', boards: [{ x: 0, y: 0, w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-size="11.5" fill="#22252b" ${FONT}><rect width="100%" height="100%" fill="#fff"/>${body}${ticks}</svg>` }] } as View, facts: { Length: took(z - a), ...facts, 'Not drawn': hid > 0 && lanes.length ? plural(hid, 'tiny event') : undefined }, also };
}
