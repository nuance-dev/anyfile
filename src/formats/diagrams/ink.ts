// Drawing without a DOM: measured text, shapes, arrow heads, and the page they end up on.
import { decodeText, esc } from '../../core/bytes.ts';
import type { Bytes, Page } from '../../core/types.ts';

export const SANS = `-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,'Helvetica Neue',Arial,sans-serif`, MONO = `ui-monospace,'SF Mono','Cascadia Code','JetBrains Mono',Menlo,Consolas,'DejaVu Sans Mono',monospace`;
export const num = (v: number) => Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '0';
export const N = (v: unknown, d = 0) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '')); return Number.isFinite(n) ? n : d; };

/* Text */
/** The file as text with plain line ends. Endless runs of nothing are cut short: no diagram has them, and they make the patterns below crawl. */
export const plainText = (b: Bytes): string => decodeText(b).replace(/\r\n?/g, '\n').replace(/[ \t]{300,}/g, ' ').replace(/\n{60,}/g, '\n\n').trimEnd();
const W: number[] = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
/** Width in the usual sans, a hair generous so that text never touches its box. */
export function width(s: string, size: number, o: { b?: boolean; font?: string } = {}): number {
  const mono = o.font && /mono|courier|consol|menlo|code/i.test(o.font); let w = 0;
  for (const c of s) { const k = c.codePointAt(0)!; w += k > 0x2e7f && k < 0xfb00 || k > 0x1f000 ? 1000 : mono ? 602 : k >= 32 && k < 127 ? W[k - 32] + (k > 96 ? 12 : 0) : k < 32 || k >= 0x300 && k < 0x370 || k === 0x200b || k === 0xfe0f ? 0 : k > 0x2000 && k < 0x2070 ? 600 : 580; }
  return w * size / 1000 * (o.b && !mono ? 1.065 : 1) * 1.015;
}
export interface Run { t: string; b?: boolean; i?: boolean; u?: boolean; s?: boolean; size?: number; color?: string; font?: string; up?: number; align?: string }
export interface Line { runs: Run[]; w: number; h: number; align?: string }
export interface Type { size: number; font?: string; b?: boolean; i?: boolean; u?: boolean; color?: string; lh?: number; halo?: string }
const joined = (a: Run, b: Run) => a.b === b.b && a.i === b.i && a.u === b.u && a.s === b.s && a.size === b.size && a.color === b.color && a.font === b.font && a.up === b.up;
/** Breaks text into lines. A newline in a run always breaks; max adds breaks between words, and inside a word too long to fit. */
export function flow(text: string | Run[], type: Type, max = Infinity): Line[] {
  const runs = typeof text === 'string' ? [{ t: text }] : text, lh = type.lh ?? 1.28, out: Line[] = []; let line: Line = { runs: [], w: 0, h: 0 };
  const end = () => { while (line.runs.length) { const r = line.runs[line.runs.length - 1], t = r.t.replace(/[ \t]+$/, ''); line.w -= width(r.t, r.size ?? type.size, { b: r.b ?? type.b, font: r.font ?? type.font }) - width(t, r.size ?? type.size, { b: r.b ?? type.b, font: r.font ?? type.font }); r.t = t; if (t) break; line.runs.pop(); } if (!line.h) line.h = type.size * lh; out.push(line); line = { runs: [], w: 0, h: 0 }; };
  const put = (r: Run, t: string, w: number) => { const q = { ...r, t }, p = line.runs[line.runs.length - 1]; if (p && joined(p, q)) p.t += t; else line.runs.push(q); line.w += w; line.h = Math.max(line.h, (r.size ?? type.size) * lh); if (r.align) line.align = r.align; };
  for (const r of runs) {
    const o = { b: r.b ?? type.b, font: r.font ?? type.font }, size = r.size ?? type.size;
    r.t.replace(/\r/g, '').split('\n').forEach((part, i) => {
      if (i) end(); if (r.align) line.align = r.align; if (max === Infinity) { if (part) put(r, part, width(part, size, o)); return; }
      for (let word of part.match(/[\u2e80-\ufaff]|[^\s\u2e80-\ufaff-]+-(?=\w)|[^\s\u2e80-\ufaff]+?(?:-(?=\w)|\s+|(?=[\u2e80-\ufaff])|$)|\s+/g) ?? []) {
        const w = width(word.trimEnd(), size, o); if (line.w && line.w + w > max + .5) end();
        const reach = Math.ceil(max / size * 6) + 4; while (word.length > 1 && width(word.length > reach ? word.slice(0, reach) : word.trimEnd(), size, o) > max + .5) { let n = 1, at = width(word[0], size, o); while (n < word.length && (at += width(word[n], size, o)) <= max) n++; if (n > 1 && /[\ud800-\udbff]/.test(word[n - 1])) n--; put(r, word.slice(0, n), width(word.slice(0, n), size, o)); end(); word = word.slice(n); }
        if (!line.w && !word.trim() && out.length && !(r.font && r.font === MONO)) continue; put(r, word, width(word, size, o));
      }
    });
  }
  end(); return out;
}
export const extent = (l: Line[]) => ({ w: l.reduce((a, x) => Math.max(a, x.w), 0), h: l.reduce((a, x) => a + x.h, 0) });
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '\u00a9', reg: '\u00ae', trade: '\u2122', mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', bull: '\u2022', middot: '\u00b7', rarr: '\u2192', larr: '\u2190', uarr: '\u2191', darr: '\u2193', harr: '\u2194', laquo: '\u00ab', raquo: '\u00bb', lsaquo: '\u2039', rsaquo: '\u203a', times: '\u00d7', deg: '\u00b0', euro: '\u20ac', rsquo: '\u2019', lsquo: '\u2018', ldquo: '\u201c', rdquo: '\u201d', check: '\u2713' };
export const unent = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e: string) => e[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, /x/i.test(e[1]) ? parseInt(e.slice(2), 16) : +e.slice(1)) || 32) : ENT[e] ?? m);
export const css = (s: string): Record<string, string> => Object.fromEntries((s ?? '').split(';').map(p => { const i = p.indexOf(':'); return i < 0 ? ['', ''] : [p.slice(0, i).trim().toLowerCase(), p.slice(i + 1).trim()]; }).filter(([k]) => k));
/** The little HTML people put in labels. */
export function html(src: string, base = 12): Run[] {
  const out: Run[] = [], stack: { tag: string; r: Omit<Run, 't'> }[] = [{ tag: '', r: {} }]; let last = 0, m: RegExpExecArray | null, fresh = true, list = 0; const re = /<!--[\s\S]*?-->|<(\/?)([a-z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)\/?>/gi;
  const top = () => stack[stack.length - 1].r, text = (t: string) => { t = unent(t.replace(/[ \t\r\n]+/g, ' ')); if (fresh) t = t.replace(/^ +/, ''); if (t) { out.push({ t, ...top() }); fresh = false; } }, br = (force = false) => { if (force || !fresh) { out.push({ t: '\n', ...top() }); fresh = true; } };
  while ((m = re.exec(src))) {
    text(src.slice(last, m.index)); last = re.lastIndex; const tag = m[2]?.toLowerCase(); if (!tag) continue; const block = /^(div|p|li|ul|ol|h\d|tr|table|hr|pre|blockquote)$/.test(tag);
    if (/^(style|script|title)$/.test(tag) && !m[1]) { const e = src.toLowerCase().indexOf(`</${tag}`, last); last = re.lastIndex = e < 0 ? src.length : e; continue; }
    if (tag === 'br') { br(true); continue; } if (block) br(); if (/^t[dh]$/.test(tag) && m[1]) text(' \u00a0 ');
    if (m[1]) { for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; break; } if (/^[uo]l$/.test(tag)) list--; continue; }
    if (/^(hr|img|input|wbr|col)$/.test(tag)) continue; const r = { ...top() }, a: Record<string, string> = {}; for (const x of m[3].matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) a[x[1].toLowerCase()] = unent(x[2] ?? x[3] ?? x[4]); const st = css(a.style ?? '');
    if (/^(b|strong|th)$/.test(tag)) r.b = true; if (/^(i|em)$/.test(tag)) r.i = true; if (/^(u|ins)$/.test(tag)) r.u = true; if (/^(s|strike|del)$/.test(tag)) r.s = true; if (/^h[1-6]$/.test(tag)) { r.b = true; r.size = base * [2, 1.5, 1.17, 1, .83, .67][+tag[1] - 1]; } if (/^(code|pre|kbd|tt)$/.test(tag)) r.font = MONO; if (/^su[bp]$/.test(tag)) { r.up = tag === 'sup' ? .4 : -.2; r.size = (r.size ?? base) * .75; }
    if (a.color) r.color = color(a.color); if (tag === 'font' && a.size) r.size = [10, 13, 16, 18, 24, 32, 48][Math.min(7, Math.max(1, N(a.size, 3))) - 1]; const al = st['text-align'] ?? a.align; if (al) r.align = al;
    if (st.color) r.color = color(st.color); if (st['font-size']) { const v = st['font-size'], n = parseFloat(v); if (n > 0) r.size = /pt$/.test(v) ? n * 4 / 3 : /em$/.test(v) ? n * base : /%$/.test(v) ? n * base / 100 : n; } if (/bold|[6-9]00/.test(st['font-weight'] ?? '')) r.b = true; else if (/normal|400/.test(st['font-weight'] ?? '')) r.b = false; if (st['font-style'] === 'italic') r.i = true; if (/underline/.test(st['text-decoration'] ?? st['text-decoration-line'] ?? '')) r.u = true; if (/line-through/.test(st['text-decoration'] ?? '')) r.s = true;
    if (/^[uo]l$/.test(tag)) list++; if (tag === 'li') { out.push({ t: `${'\u2003'.repeat(Math.max(0, list - 1))}\u2022 `, ...r }); fresh = true; } stack.push({ tag, r });
  }
  text(src.slice(last)); while (out.length && !out[out.length - 1].t.trim()) out.pop(); return out;
}
/** Bold, italic, code and links the way Markdown writes them, on lines kept as they are. */
export function marks(s: string, r: Omit<Run, 't'> = {}): Run[] {
  const out: Run[] = []; let last = 0; for (const m of s.matchAll(/\*\*\*(.+?)\*\*\*|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|`([^`\n]+)`|!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|!?\[([^\]]*)\]\(([^)\s]*)[^)]*\)|(?<![\w*])\*([^*\s](?:[^*\n]*[^*\s])?)\*(?![\w*])|(?<!\w)_([^_\s](?:[^_\n]*[^_\s])?)_(?!\w)|==(.+?)==/g)) {
    if (m.index > last) out.push({ ...r, t: s.slice(last, m.index) }); last = m.index + m[0].length;
    if (m[1]) out.push({ ...r, t: m[1], b: true, i: true }); else if (m[2] ?? m[3]) out.push(...marks(m[2] ?? m[3], { ...r, b: true })); else if (m[4]) out.push({ ...r, t: m[4], s: true }); else if (m[5]) out.push({ ...r, t: m[5], font: MONO }); else if (m[6]) out.push({ ...r, t: m[7] ?? m[6], color: '#7852ee' }); else if (m[8] !== undefined) out.push({ ...r, t: m[8] || m[9], color: '#7852ee' }); else if (m[10] ?? m[11]) out.push({ ...r, t: m[10] ?? m[11], i: true }); else if (m[12]) out.push({ ...r, t: m[12] });
  }
  if (last < s.length) out.push({ ...r, t: s.slice(last) }); return out;
}

/* Colour */
const HEX = /^#?([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;
/** A colour that is safe to put in an attribute, or the fallback. */
export const color = (c: unknown, d = '#000'): string => { const s = String(c ?? '').trim(); if (HEX.test(s)) return s[0] === '#' ? s : /^\d{3}$/.test(s) || /[\da-f]{6}/i.test(s) ? `#${s}` : d; return /^[a-z]+$/i.test(s) || /^(rgba?|hsla?)\([\d\s.,%/deg-]+\)$/i.test(s) ? s : d; };
const NAMED: Record<string, string> = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', gray: '#808080', grey: '#808080', lightgray: '#d3d3d3', lightgrey: '#d3d3d3', lightblue: '#add8e6', lightyellow: '#ffffe0', lightgreen: '#90ee90', pink: '#ffc0cb', navy: '#000080', purple: '#800080', teal: '#008080', maroon: '#800000', darkblue: '#00008b', darkgreen: '#006400', darkred: '#8b0000', steelblue: '#4682b4', brown: '#a52a2a', darkorange: '#ff8c00', royalblue: '#4169e1', crimson: '#dc143c', indigo: '#4b0082', darkgray: '#a9a9a9', darkslategray: '#2f4f4f', dodgerblue: '#1e90ff', tomato: '#ff6347' };
export function rgb(c: string): [number, number, number] | null { let s = (NAMED[c.toLowerCase()] ?? c).replace('#', ''); if (/^[\da-f]{3,4}$/i.test(s)) s = [...s].map(x => x + x).join(''); if (/^[\da-f]{6}/i.test(s)) return [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16)) as [number, number, number]; const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(c); return m ? [+m[1], +m[2], +m[3]] : null; }
export const luma = (c: string) => { const v = rgb(c); return v ? (v[0] * .299 + v[1] * .587 + v[2] * .114) / 255 : 1; };
export const on = (fill: string, dark = '#1f2328') => fill !== 'none' && luma(fill) < .55 ? '#fff' : dark;
export const mix = (a: string, b: string, k: number) => { const x = rgb(a), y = rgb(b); return x && y ? `#${x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')}` : a; };

/* Shapes */
export interface Box { x: number; y: number; w: number; h: number }
export interface Look { fill?: string; stroke?: string; width?: number; dash?: string; opacity?: number; r?: number; shadow?: boolean }
export const look = (l: Look) => `fill="${esc(l.fill ?? 'none')}"${l.stroke && l.stroke !== 'none' ? ` stroke="${esc(l.stroke)}" stroke-width="${num(l.width ?? 1)}"${l.dash ? ` stroke-dasharray="${esc(l.dash)}"` : ''}` : ''}${l.opacity !== undefined && l.opacity < 1 ? ` opacity="${num(l.opacity)}"` : ''}`;
const P = (p: number[]) => { let d = ''; for (let i = 0; i < p.length; i += 2) d += `${i ? 'L' : 'M'}${num(p[i])} ${num(p[i + 1])}`; return `${d}Z`; };
export type Shape = 'rect' | 'round' | 'stadium' | 'circle' | 'ellipse' | 'double' | 'diamond' | 'hexagon' | 'lean' | 'leanback' | 'trapezoid' | 'invtrapezoid' | 'cylinder' | 'queue' | 'subroutine' | 'document' | 'documents' | 'cloud' | 'note' | 'folder' | 'component' | 'flag' | 'step' | 'callout' | 'triangle' | 'invtriangle' | 'octagon' | 'pentagon' | 'star' | 'cube' | 'person' | 'actor' | 'card' | 'internal' | 'none' | 'text' | 'dot' | 'bull' | 'bar' | 'house' | 'delay' | 'display' | 'manual' | 'plaque' | 'cross' | 'left' | 'right' | 'both' | 'up' | 'down' | 'parcel' | 'half' | 'drop' | 'artifact' | 'interface' | 'arrowright' | 'arrowleft';
/** Path data for the outline, plus lines drawn inside it. */
export function outline(s: Shape, x: number, y: number, w: number, h: number, r = 8): [string, string?] {
  const X = x + w, Y = y + h, cx = x + w / 2, cy = y + h / 2, n = num, rr = (a: number, b: number, c: number, d: number, q: number) => { q = Math.max(0, Math.min(q, c / 2, d / 2)); return q ? `M${n(a + q)} ${n(b)}h${n(c - 2 * q)}a${n(q)} ${n(q)} 0 0 1 ${n(q)} ${n(q)}v${n(d - 2 * q)}a${n(q)} ${n(q)} 0 0 1 ${n(-q)} ${n(q)}h${n(2 * q - c)}a${n(q)} ${n(q)} 0 0 1 ${n(-q)} ${n(-q)}v${n(2 * q - d)}a${n(q)} ${n(q)} 0 0 1 ${n(q)} ${n(-q)}z` : `M${n(a)} ${n(b)}h${n(c)}v${n(d)}h${n(-c)}z`; }, el = (a: number, b: number, q: number, z: number) => `M${n(a - q)} ${n(b)}a${n(q)} ${n(z)} 0 1 0 ${n(2 * q)} 0a${n(q)} ${n(z)} 0 1 0 ${n(-2 * q)} 0z`;
  const k = Math.min(w * .25, h * .5, 24);
  switch (s) {
    case 'round': return [rr(x, y, w, h, r)]; case 'stadium': return [rr(x, y, w, h, h / 2)]; case 'circle': { const q = Math.min(w, h) / 2; return [el(cx, cy, q, q)]; } case 'ellipse': return [el(cx, cy, w / 2, h / 2)]; case 'double': { return [el(cx, cy, w / 2, h / 2), el(cx, cy, w / 2 - 4, h / 2 - 4)]; } case 'dot': case 'bull': return [el(cx, cy, w / 2, h / 2)];
    case 'diamond': return [P([cx, y, X, cy, cx, Y, x, cy])]; case 'hexagon': return [P([x + k, y, X - k, y, X, cy, X - k, Y, x + k, Y, x, cy])]; case 'octagon': { const q = Math.min(w, h) * .29; return [P([x + q, y, X - q, y, X, y + q, X, Y - q, X - q, Y, x + q, Y, x, Y - q, x, y + q])]; }
    case 'lean': return [P([x + k, y, X, y, X - k, Y, x, Y])]; case 'leanback': return [P([x, y, X - k, y, X, Y, x + k, Y])]; case 'trapezoid': return [P([x + k, y, X - k, y, X, Y, x, Y])]; case 'invtrapezoid': return [P([x, y, X, y, X - k, Y, x + k, Y])]; case 'manual': return [P([x, y + h * .25, X, y, X, Y, x, Y])];
    case 'cylinder': { const q = Math.min(h * .16, w * .22, 16); return [`M${n(x)} ${n(y + q)}a${n(w / 2)} ${n(q)} 0 0 1 ${n(w)} 0v${n(h - 2 * q)}a${n(w / 2)} ${n(q)} 0 0 1 ${n(-w)} 0z`, `M${n(x)} ${n(y + q)}a${n(w / 2)} ${n(q)} 0 0 0 ${n(w)} 0`]; }
    case 'queue': { const q = Math.min(w * .16, h * .22, 14); return [`M${n(x + q)} ${n(y)}h${n(w - 2 * q)}a${n(q)} ${n(h / 2)} 0 0 1 0 ${n(h)}h${n(2 * q - w)}a${n(q)} ${n(h / 2)} 0 0 1 0 ${n(-h)}z`, `M${n(X - q)} ${n(y)}a${n(q)} ${n(h / 2)} 0 0 0 0 ${n(h)}`]; }
    case 'subroutine': return [rr(x, y, w, h, 0), `M${n(x + 8)} ${n(y)}v${n(h)}M${n(X - 8)} ${n(y)}v${n(h)}`]; case 'internal': return [rr(x, y, w, h, 0), `M${n(x + 10)} ${n(y)}v${n(h)}M${n(x)} ${n(y + 10)}h${n(w)}`];
    case 'document': { const q = Math.min(h * .14, 14); return [`M${n(x)} ${n(y)}h${n(w)}v${n(h - q)}c${n(-w * .25)} ${n(-q * 1.9)} ${n(-w * .35)} ${n(-q)} ${n(-w * .5)} 0s${n(-w * .25)} ${n(q * 1.7)} ${n(-w * .5)} 0z`]; } case 'documents': { const a = outline('document', x, y + 8, w - 8, h - 8)[0]; return [`${a}M${n(x + 4)} ${n(y + 8)}v-4h${n(w - 8)}v${n(h - 16)}h-4M${n(x + 8)} ${n(y + 4)}v-4h${n(w - 8)}v${n(h - 16)}h-4`]; }
    case 'cloud': { const u = (a: number, b: number) => `${n(x + a * w)} ${n(y + b * h)}`; return [`M${u(.25, .25)}C${u(.05, .25)} ${u(0, .5)} ${u(.16, .55)}C${u(0, .66)} ${u(.18, .9)} ${u(.31, .8)}C${u(.4, 1)} ${u(.7, 1)} ${u(.8, .8)}C${u(1, .8)} ${u(1, .6)} ${u(.875, .5)}C${u(1, .3)} ${u(.8, .1)} ${u(.625, .2)}C${u(.5, .05)} ${u(.3, .05)} ${u(.25, .25)}z`]; }
    case 'note': { const q = Math.min(12, w / 3, h / 3); return [P([x, y, X - q, y, X, y + q, X, Y, x, Y]), `M${n(X - q)} ${n(y)}v${n(q)}h${n(q)}`]; } case 'card': { const q = Math.min(14, w / 3, h / 3); return [P([x + q, y, X, y, X, Y, x, Y, x, y + q])]; }
    case 'folder': { const q = Math.min(w * .4, 60), z = Math.min(12, h * .25); return [`M${n(x)} ${n(y)}h${n(q)}l6 ${n(z)}H${n(X)}V${n(Y)}H${n(x)}z`, `M${n(x)} ${n(y + z)}h${n(q + 6)}`]; } case 'component': return [rr(x, y, w, h, 3), `M${n(X - 22)} ${n(y + 7)}h12v13h-12zM${n(X - 25)} ${n(y + 9.5)}h6v3h-6zM${n(X - 25)} ${n(y + 14.5)}h6v3h-6z`]; case 'artifact': return [rr(x, y, w, h, 3), `M${n(X - 20)} ${n(y + 6)}h7l4 4v11h-11zM${n(X - 13)} ${n(y + 6)}v4h4`];
    case 'flag': return [P([x, y, X, y, X, Y, x, Y, x + k * .7, cy])]; case 'step': return [P([x, y, X - k, y, X, cy, X - k, Y, x, Y, x + k, cy])]; case 'pentagon': return [P([x, y, X - k, y, X, cy, X - k, Y, x, Y])]; case 'house': return [P([cx, y, X, y + h * .35, X, Y, x, Y, x, y + h * .35])];
    case 'callout': { const z = Y - Math.min(h * .28, 22); return [P([x, y, X, y, X, z, x + w * .5 + 14, z, x + w * .5 - 8, Y, x + w * .5 - 8, z, x, z])]; } case 'triangle': return [P([cx, y, X, Y, x, Y])]; case 'invtriangle': return [P([x, y, X, y, cx, Y])]; case 'right': return [P([x, y, X, cy, x, Y])]; case 'left': return [P([X, y, x, cy, X, Y])];
    case 'star': { const p: number[] = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i & 1 ? .382 : 1; p.push(cx + Math.cos(a) * q * w / 2, cy + Math.sin(a) * q * h / 2); } return [P(p)]; }
    case 'cube': { const q = Math.min(12, w / 5, h / 5); return [P([x, y + q, x + q, y, X, y, X, Y - q, X - q, Y, x, Y]), `M${n(x)} ${n(y + q)}H${n(X - q)}V${n(Y)}M${n(X - q)} ${n(y + q)}L${n(X)} ${n(y)}`]; }
    case 'actor': { const q = Math.min(w / 2, h / 5), a = Math.min(w / 2, h * .28); return [el(cx, y + q, q, q), `M${n(cx)} ${n(y + 2 * q)}V${n(y + h * .68)}M${n(cx - a)} ${n(y + h * .48)}H${n(cx + a)}M${n(cx - a * .85)} ${n(Y)}L${n(cx)} ${n(y + h * .68)}L${n(cx + a * .85)} ${n(Y)}`]; }
    case 'person': { const q = Math.min(w * .24, h * .22), b = y + q * 1.62; return [`${rr(x, b, w, Y - b, Math.min(26, w * .18))}M${n(cx - q)} ${n(y + q)}a${n(q)} ${n(q)} 0 1 1 ${n(2 * q)} 0a${n(q)} ${n(q)} 0 1 1 ${n(-2 * q)} 0z`]; } case 'delay': return [`M${n(x)} ${n(y)}h${n(w - h / 2)}a${n(h / 2)} ${n(h / 2)} 0 0 1 0 ${n(h)}H${n(x)}z`]; case 'display': return [`M${n(x)} ${n(cy)}L${n(x + k)} ${n(y)}H${n(X - k)}a${n(k)} ${n(h / 2)} 0 0 1 0 ${n(h)}H${n(x + k)}z`]; case 'bar': return [rr(x, y, w, h, Math.min(w, h) / 2)];
    case 'interface': return [el(cx, cy, Math.min(w, h) / 2, Math.min(w, h) / 2)]; case 'cross': { const a = w / 3, b = h / 3; return [P([x + a, y, X - a, y, X - a, y + b, X, y + b, X, Y - b, X - a, Y - b, X - a, Y, x + a, Y, x + a, Y - b, x, Y - b, x, y + b, x + a, y + b])]; }
    case 'both': case 'parcel': { const a = Math.min(k * 1.2, w / 3), b = h * .25; return [P([x, cy, x + a, y, x + a, y + b, X - a, y + b, X - a, y, X, cy, X - a, Y, X - a, Y - b, x + a, Y - b, x + a, Y])]; } case 'arrowright': case 'arrowleft': { const a = Math.min(w * .45, h * .55), b = h * .25, f = s === 'arrowleft' ? (v: number) => x + X - v : (v: number) => v; return [P([f(X), cy, f(X - a), y, f(X - a), y + b, f(x), y + b, f(x), Y - b, f(X - a), Y - b, f(X - a), Y])]; } case 'up': { const a = Math.min(h * .45, w / 2), b = w * .25; return [P([cx, y, X, y + a, X - b, y + a, X - b, Y, x + b, Y, x + b, y + a, x, y + a])]; } case 'down': { const a = Math.min(h * .45, w / 2), b = w * .25; return [P([cx, Y, X, Y - a, X - b, Y - a, X - b, y, x + b, y, x + b, Y - a, x, Y - a])]; }
    case 'half': return [`M${n(x)} ${n(y)}h${n(w / 2)}a${n(w / 2)} ${n(h / 2)} 0 0 1 0 ${n(h)}H${n(x)}z`]; case 'drop': return [`M${n(cx)} ${n(y)}C${n(cx + w * .1)} ${n(y + h * .25)} ${n(X)} ${n(y + h * .4)} ${n(X)} ${n(y + h * .68)}a${n(w / 2)} ${n(h * .32)} 0 0 1 ${n(-w)} 0C${n(x)} ${n(y + h * .4)} ${n(cx - w * .1)} ${n(y + h * .25)} ${n(cx)} ${n(y)}z`]; case 'plaque': { const q = Math.min(12, w / 4, h / 4); return [`M${n(x + q)} ${n(y)}H${n(X - q)}a${n(q)} ${n(q)} 0 0 0 ${n(q)} ${n(q)}V${n(Y - q)}a${n(q)} ${n(q)} 0 0 0 ${n(-q)} ${n(q)}H${n(x + q)}a${n(q)} ${n(q)} 0 0 0 ${n(-q)} ${n(-q)}V${n(y + q)}a${n(q)} ${n(q)} 0 0 0 ${n(q)} ${n(-q)}z`]; }
    case 'none': case 'text': return ['']; default: return [rr(x, y, w, h, 0)];
  }
}

/* Lines */
export type Pt = [number, number];
export type Head = 'none' | 'arrow' | 'open' | 'tri' | 'diamond' | 'odiamond' | 'dot' | 'odot' | 'cross' | 'bar' | 'one' | 'many' | 'zeroone' | 'zeromany' | 'onemany' | 'oneone' | 'half' | 'plus' | 'block';
const REACH: Record<Head, number> = { none: 0, arrow: 8, open: 1, tri: 13, diamond: 17, odiamond: 17, dot: 7, odot: 8, cross: 0, bar: 0, one: 0, many: 0, zeroone: 0, zeromany: 0, onemany: 0, oneone: 0, half: 0, plus: 12, block: 8 };
/** An arrow head with its tip at p, pointing along (dx, dy). */
export function head(kind: Head, p: Pt, dx: number, dy: number, stroke: string, w: number, back = '#fff', scale = 1): string {
  if (kind === 'none') return ''; const l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, s = scale * (1 + Math.max(0, w - 1.5) * .28), at = (a: number, b: number): Pt => [p[0] - ux * a * s - uy * b * s, p[1] - uy * a * s + ux * b * s], poly = (q: Pt[], fill: string) => `<path d="${P(q.flat())}" fill="${fill}" stroke="${stroke}" stroke-width="${num(w)}" stroke-linejoin="round"/>`, line = (...q: Pt[][]) => `<path d="${q.map(a => a.map((v, i) => `${i ? 'L' : 'M'}${num(v[0])} ${num(v[1])}`).join('')).join('')}" fill="none" stroke="${stroke}" stroke-width="${num(w)}" stroke-linecap="round" stroke-linejoin="round"/>`, ring = (a: number, r: number, fill: string) => { const c = at(a, 0); return `<circle cx="${num(c[0])}" cy="${num(c[1])}" r="${num(r * s)}" fill="${fill}" stroke="${stroke}" stroke-width="${num(w)}"/>`; };
  switch (kind) {
    case 'arrow': return `<path d="${P([p, at(9.5, 4.4), at(7.6, 0), at(9.5, -4.4)].flat())}" fill="${stroke}"/>`; case 'block': return `<path d="${P([p, at(9, 4.2), at(9, -4.2)].flat())}" fill="${stroke}"/>`; case 'half': return line([at(8, -4.5), p]); case 'open': return line([at(9, 4.8), p, at(9, -4.8)]); case 'tri': return poly([p, at(13, 7), at(13, -7)], back);
    case 'diamond': return poly([p, at(8.5, 4.8), at(17, 0), at(8.5, -4.8)], stroke); case 'odiamond': return poly([p, at(8.5, 4.8), at(17, 0), at(8.5, -4.8)], back); case 'dot': return ring(4, 3.6, stroke); case 'odot': return ring(4.5, 4, back); case 'plus': return ring(6, 6, back) + line([at(0, 0), at(12, 0)], [at(6, 6), at(6, -6)]);
    case 'cross': return line([at(12, 4.5), at(3, -4.5)], [at(12, -4.5), at(3, 4.5)]); case 'bar': case 'one': return line([at(8, 5.5), at(8, -5.5)]); case 'oneone': return line([at(7, 5.5), at(7, -5.5)], [at(11, 5.5), at(11, -5.5)]); case 'many': return line([at(0, 6), at(11, 0), at(0, -6)]); case 'onemany': return line([at(0, 6), at(11, 0), at(0, -6)], [at(14, 5.5), at(14, -5.5)]);
    case 'zeroone': return ring(15, 4, back) + line([at(7, 5.5), at(7, -5.5)]); case 'zeromany': return ring(15.5, 4, back) + line([at(0, 6), at(11, 0), at(0, -6)]);
  }
}
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]), lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
/** Splits a cubic at t and keeps the part before it. */
function before(p: Pt[], t: number): Pt[] { const a = lerp(p[0], p[1], t), b = lerp(p[1], p[2], t), c = lerp(p[2], p[3], t), d = lerp(a, b, t), e = lerp(b, c, t); return [p[0], a, d, lerp(d, e, t)]; }
export const cubic = (p: Pt[], t: number): Pt => { const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t; return [a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0], a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1]]; };
function trimEnd(p: Pt[], by: number, curved: boolean): Pt[] {
  if (!by || p.length < 2) return p; const end = p[p.length - 1];
  if (!curved) { p = p.slice(); while (p.length > 2 && dist(p[p.length - 2], end) < by) p.splice(p.length - 2, 1); const a = p[p.length - 2], l = dist(a, end); p[p.length - 1] = l > by ? lerp(a, end, 1 - by / l) : lerp(a, end, .5); return p; }
  while (p.length > 4 && dist(p[p.length - 4], end) < by) { p = [...p.slice(0, -4), p[p.length - 4]]; } const s = p.slice(-4); let lo = 0, hi = 1; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; dist(cubic(s, m), end) > by ? lo = m : hi = m; } return [...p.slice(0, -4), ...before(s, lo)];
}
export interface Wire { stroke: string; width?: number; dash?: string; head?: Head; tail?: Head; r?: number; curved?: boolean; back?: string; opacity?: number; scale?: number }
/** A line with its heads. Curved points are cubic segments sharing their ends; straight ones get rounded corners. */
export function wire(pts: Pt[], o: Wire): string {
  if (pts.length < 2) return ''; const w = o.width ?? 1.4, k = o.scale ?? 1, h = o.head ?? 'none', t = o.tail ?? 'none', s = k * (1 + Math.max(0, w - 1.5) * .28); let p = pts; const curved = !!o.curved && pts.length >= 4 && (pts.length - 1) % 3 === 0, end = pts[pts.length - 1], start = pts[0];
  p = trimEnd(p, REACH[h] * s, curved); const e = p[p.length - 1]; let dx = end[0] - e[0], dy = end[1] - e[1]; if (Math.hypot(dx, dy) < .01) { const q = aim(p); dx = q[0]; dy = q[1]; }
  p = trimEnd(p.slice().reverse(), REACH[t] * s, curved).reverse(); const b = p[0]; let ex = start[0] - b[0], ey = start[1] - b[1]; if (Math.hypot(ex, ey) < .01) { const q = aim(p.slice().reverse()); ex = q[0]; ey = q[1]; }
  return `<g${o.opacity !== undefined && o.opacity < 1 ? ` opacity="${num(o.opacity)}"` : ''}><path d="${trace(p, curved, o.r ?? 6)}" fill="none" stroke="${o.stroke}" stroke-width="${num(w)}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''} stroke-linejoin="round"${o.dash ? '' : ' stroke-linecap="round"'}/>${head(h, end, dx, dy, o.stroke, w, o.back, k)}${head(t, start, ex, ey, o.stroke, w, o.back, k)}</g>`;
}
function aim(p: Pt[]): Pt { const e = p[p.length - 1]; for (let i = p.length - 2; i >= 0; i--) if (dist(p[i], e) > .5) return [e[0] - p[i][0], e[1] - p[i][1]]; return [1, 0]; }
export function trace(p: Pt[], curved = false, r = 0): string {
  let d = `M${num(p[0][0])} ${num(p[0][1])}`; if (curved) { for (let i = 1; i + 2 < p.length; i += 3) d += `C${num(p[i][0])} ${num(p[i][1])} ${num(p[i + 1][0])} ${num(p[i + 1][1])} ${num(p[i + 2][0])} ${num(p[i + 2][1])}`; return d; }
  for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], c = p[i + 1]; if (!c || r <= 0) { d += `L${num(b[0])} ${num(b[1])}`; continue; } const q = Math.min(r, dist(a, b) / 2, dist(b, c) / 2); if (q < .5) { d += `L${num(b[0])} ${num(b[1])}`; continue; } const u = lerp(b, a, q / dist(a, b)), v = lerp(b, c, q / dist(b, c)); d += `L${num(u[0])} ${num(u[1])}Q${num(b[0])} ${num(b[1])} ${num(v[0])} ${num(v[1])}`; }
  return d;
}
/** Cubic segments through every point. */
export function smooth(p: Pt[], k = .5): Pt[] { if (p.length < 3) return p.length === 2 ? [p[0], lerp(p[0], p[1], 1 / 3), lerp(p[0], p[1], 2 / 3), p[1]] : p; const out: Pt[] = [p[0]]; for (let i = 0; i < p.length - 1; i++) { const a = p[i - 1] ?? p[i], b = p[i], c = p[i + 1], d = p[i + 2] ?? c; out.push([b[0] + (c[0] - a[0]) * k / 3, b[1] + (c[1] - a[1]) * k / 3], [c[0] - (d[0] - b[0]) * k / 3, c[1] - (d[1] - b[1]) * k / 3], c); } return out; }
/** The spot part of the way along a line. */
export function along(p: Pt[], t = .5, curved = false): Pt { if (curved && p.length > 3) { const q: Pt[] = [p[0]]; for (let i = 0; i + 3 < p.length; i += 3) for (let j = 1; j <= 12; j++) q.push(cubic(p.slice(i, i + 4), j / 12)); p = q; } let n = 0; for (let i = 1; i < p.length; i++) n += dist(p[i - 1], p[i]); n *= t; for (let i = 1; i < p.length; i++) { const l = dist(p[i - 1], p[i]); if (n <= l) return lerp(p[i - 1], p[i], l ? n / l : 0); n -= l; } return p[p.length - 1]; }
/** Where the line from the middle of a box towards q leaves its outline. */
export function edgeOf(b: Box, q: Pt, s: Shape = 'rect'): Pt {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, dx = q[0] - cx, dy = q[1] - cy; if (!dx && !dy) return [cx, cy]; const a = b.w / 2 || 1, c = b.h / 2 || 1;
  const t = /ellipse|circle|double|dot|bull|interface/.test(s) ? 1 / Math.hypot(dx / a, dy / c) : s === 'diamond' ? 1 / (Math.abs(dx) / a + Math.abs(dy) / c) : 1 / Math.max(Math.abs(dx) / a, Math.abs(dy) / c); return t >= 1 ? q : [cx + dx * t, cy + dy * t];
}

/* The page */
export class Ink {
  out: string[] = []; x0 = Infinity; y0 = Infinity; x1 = -Infinity; y1 = -Infinity; defs: string[] = [];
  grow(x: number, y: number, w = 0, h = 0) { if (![x, y, w, h].every(Number.isFinite)) return this; this.x0 = Math.min(this.x0, x); this.y0 = Math.min(this.y0, y); this.x1 = Math.max(this.x1, x + w); this.y1 = Math.max(this.y1, y + h); return this; }
  add(s: string) { this.out.push(s); return this; }
  shape(s: Shape, b: Box, l: Look): Ink { this.grow(b.x, b.y, b.w, b.h); if (s === 'bull') { const c = l.stroke && l.stroke !== 'none' ? l.stroke : l.fill ?? '#000', q = Math.min(b.w, b.h) * .24; return this.shape('ellipse', b, { fill: '#fff', stroke: c, width: l.width ?? 1.3 }).shape('ellipse', { x: b.x + q, y: b.y + q, w: b.w - 2 * q, h: b.h - 2 * q }, { fill: c }); } const [d, e] = outline(s, b.x, b.y, b.w, b.h, l.r); if (d) this.out.push(`<path d="${d}" ${look(l)} stroke-linejoin="round"/>`); if (e) this.out.push(`<path d="${e}" ${look({ ...l, fill: 'none' })} stroke-linejoin="round"/>`); return this; }
  wire(p: Pt[], o: Wire) { for (const q of p) this.grow(q[0], q[1]); this.out.push(wire(p, o)); return this; }
  line(x1: number, y1: number, x2: number, y2: number, stroke: string, w = 1, dash = '') { this.grow(x1, y1).grow(x2, y2); this.out.push(`<path d="M${num(x1)} ${num(y1)}L${num(x2)} ${num(y2)}" stroke="${stroke}" stroke-width="${num(w)}"${dash ? ` stroke-dasharray="${dash}"` : ''} fill="none"/>`); return this; }
  /** Sets lines of text in a box. h: l c r, v: t m b. Text may be larger than its box. */
  text(text: string | Run[] | Line[], b: Box, type: Type, h: 'l' | 'c' | 'r' = 'c', v: 't' | 'm' | 'b' = 'm', max?: number) {
    const lines = Array.isArray(text) && text.length && 'runs' in text[0] ? text as Line[] : flow(text as string | Run[], type, max ?? Infinity), e = extent(lines); let y = v === 't' ? b.y : v === 'b' ? b.y + b.h - e.h : b.y + (b.h - e.h) / 2; const parts: string[] = [];
    for (const l of lines) {
      const al = l.align ? l.align[0] === 'r' ? 'r' : l.align[0] === 'c' ? 'c' : 'l' : h, x = al === 'l' ? b.x : al === 'r' ? b.x + b.w : b.x + b.w / 2, big = l.runs.reduce((a, r) => Math.max(a, r.size ?? type.size), 0) || type.size, base = y + l.h / 2 + big * .345; this.grow(al === 'l' ? x : al === 'r' ? x - l.w : x - l.w / 2, y, l.w, l.h);
      if (l.runs.length) parts.push(`<text x="${num(x)}" y="${num(base)}"${al === 'l' ? '' : ` text-anchor="${al === 'c' ? 'middle' : 'end'}"`} xml:space="preserve">${l.runs.map((r, i) => span(r, l.runs[i - 1])).join('')}</text>`); y += l.h;
    }
    if (parts.length) this.out.push(`<g font-family="${esc(type.font ?? SANS)}" font-size="${num(type.size)}" fill="${esc(type.color ?? '#1f2328')}"${type.b ? ' font-weight="600"' : ''}${type.i ? ' font-style="italic"' : ''}${type.u ? ' text-decoration="underline"' : ''}${type.halo ? ` stroke="${type.halo}" stroke-width="${num(type.size * .28)}" stroke-linejoin="round" paint-order="stroke"` : ''}>${parts.join('')}</g>`); return this;
  }
  page(o: { pad?: number; back?: string; name?: string; box?: Box } = {}): Page & { x: number; y: number } {
    if (!(this.x1 >= this.x0)) { if (!o.box) throw new Error('nothing is drawn in this file'); } const p = o.pad ?? 28, b = o.box ?? { x: this.x0 - p, y: this.y0 - p, w: this.x1 - this.x0 + 2 * p, h: this.y1 - this.y0 + 2 * p }, w = Math.max(1, b.w), h = Math.max(1, b.h), back = o.back ?? '#fff'; if (w > 4e6 || h > 4e6) throw new Error('its places are out of reach, the file may be damaged');
    return { x: 0, y: 0, w, h, name: o.name, svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${num(w)}" height="${num(h)}" viewBox="${num(b.x)} ${num(b.y)} ${num(w)} ${num(h)}">${this.defs.length ? `<defs>${this.defs.join('')}</defs>` : ''}${back === 'none' ? '' : `<rect x="${num(b.x)}" y="${num(b.y)}" width="${num(w)}" height="${num(h)}" fill="${esc(back)}"/>`}${this.out.join('')}</svg>` };
  }
}
const span = (r: Run, p?: Run) => { const a = `${r.b === undefined ? '' : ` font-weight="${r.b ? 600 : 400}"`}${r.i ? ' font-style="italic"' : ''}${r.size ? ` font-size="${num(r.size)}"` : ''}${r.color ? ` fill="${esc(r.color)}"` : ''}${r.font ? ` font-family="${esc(r.font)}"` : ''}${r.u || r.s ? ` text-decoration="${r.u ? 'underline' : ''}${r.s ? ' line-through' : ''}"` : ''}${(r.up ?? 0) !== (p?.up ?? 0) ? ` dy="${num(((p?.up ?? 0) - (r.up ?? 0)) * (r.size ?? 12))}"` : ''}`; return a ? `<tspan${a}>${esc(clean(r.t))}</tspan>` : esc(clean(r.t)); };
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
