// Colours on paper: swatches in groups, and gradients as bars. Everything here is sRGB, 0 to 255.
import { concat, esc } from '../../core/bytes.ts';
import type { Opened } from '../../core/types.ts';
export type RGB = [number, number, number];
export interface Swatch { rgb: RGB; name?: string; a?: number }
export interface Group { name?: string; list: Swatch[]; cols?: number }
export interface Stop { t: number; rgb: RGB; a: number }
export interface Bar { name?: string; stops: Stop[]; ticks?: { t: number; s: string }[]; note?: string }

const b2 = (v: number) => Math.max(0, Math.min(255, Math.round(v || 0))).toString(16).padStart(2, '0');
export const hex = (c: RGB) => '#' + b2(c[0]) + b2(c[1]) + b2(c[2]);
/** Degrees, then 0 to 1. */
export function hsl(h: number, s: number, l: number): RGB { const f = (n: number) => { const k = (n + h / 30) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return [f(0), f(8), f(4)]; }
export const FONT = 'font-family="Inter,system-ui,sans-serif"', base = (n: string) => n.replace(/\.[^.]*$/, '');
const pale = (c: RGB) => Math.min(c[0], c[1], c[2]) > 232, wide = (s: string) => [...s].reduce((n, c) => n + (c > '\u2e80' ? 1.75 : /[A-Zmw@%]/.test(c) ? 1.3 : /[ilj.,' ]/.test(c) ? 0.5 : 1), 0);
/** Cut to about n average letters. */
export const fit = (s: string, n: number) => { if (wide(s) <= n) return s; let o = [...s]; while (o.length && wide(o.join('')) > n - 1) o.pop(); return o.join('').trimEnd() + '\u2026'; };
const BOARD = '<pattern id="q" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M0 0h16v16H0z" fill="#fff"/><path d="M0 0h8v8H0zM8 8h8v8H8z" fill="#e4e4e7"/></pattern>';
export const svg = (w: number, h: number, body: string, defs = '') => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${BOARD}${defs}</defs><rect width="${w}" height="${h}" fill="#fff"/>${body}</svg>`;
export const board = (w: number, h: number, body: string, defs = '', name?: string): Opened['view'] => ({ kind: 'boards', background: '#ffffff', boards: [{ x: 0, y: 0, w, h, svg: svg(w, h, body, defs), name }] });

/** Named colours get a card each; long lists without names close up into one field. */
export function palette(groups: Group[], title: string, facts: Opened['facts'] = {}): Opened {
  groups = groups.filter(g => g.list.length); const n = groups.reduce((a, g) => a + g.list.length, 0); if (!n) throw new Error('This palette has no colours in it.');
  // A long list whose names only count is easier to see as one field.
  if (n > 96 && groups.every(g => g.list.every(s => !s.name || /^(index|colou?r|untitled|swatch)?[\s\d:,.()x#_-]*$/i.test(s.name)))) groups = groups.map(g => ({ ...g, list: g.list.map(s => ({ ...s, name: undefined })) }));
  const named = groups.some(g => g.list.some(s => s.name)), field = !named && n > 96, W = field ? 48 : named ? 148 : 100, S = field ? 48 : named ? 92 : 88, H = field ? 48 : named ? 148 : 122, GAP = field ? 0 : 12, heads = groups.length > 1 || !!groups[0].name;
  const own = groups.length === 1 && !named && groups[0].cols, rows = (c: number) => groups.reduce((a, g) => a + Math.ceil(Math.min(g.list.length, 6000) / c) * H + (heads ? 58 : 0), 0); let cols = own ? Math.min(64, own) : 1; const most = Math.max(...groups.map(g => g.list.length));
  if (!own) { if (field && most === 256) cols = 16; else { while (cols < Math.min(most, 60) && cols * W / rows(cols) < 1.45) cols++; if (most <= 8 && !heads) cols = most; } }
  let y = 36, body = '', left = 6000; const w = cols * W + 72 - GAP; let clear = false;
  for (const g of groups) {
    if (heads) { body += `<text x="36" y="${y + 22}" ${FONT} font-size="19" font-weight="600" fill="#1c1c1e">${esc(fit(g.name || 'Colours', cols * W / 11))}</text>`; y += 42; } const list = g.list.slice(0, left); left -= list.length;
    list.forEach((s, i) => { const x = 36 + i % cols * W, yy = y + Math.floor(i / cols) * H, c = hex(s.rgb), dw = W - GAP, r = field ? 0 : 14, see = s.a !== undefined && s.a < 0.996; if (see) { clear = true; body += `<rect x="${x}" y="${yy}" width="${dw}" height="${S}" rx="${r}" fill="url(#q)"/>`; }
      body += `<rect x="${x}" y="${yy}" width="${dw}" height="${S}" rx="${r}" fill="${c}"${see ? ` fill-opacity="${+s.a!.toFixed(3)}"` : ''}/>`; if (!field && (pale(s.rgb) || see)) body += `<rect x="${x + .5}" y="${yy + .5}" width="${dw - 1}" height="${S - 1}" rx="13.5" fill="none" stroke="#000" stroke-opacity=".12"/>`;
      if (named) body += `<text x="${x + 2}" y="${yy + S + 19}" ${FONT} font-size="12.5" font-weight="500" fill="#1c1c1e">${esc(fit(s.name || c.toUpperCase(), 19))}</text>${s.name ? `<text x="${x + 2}" y="${yy + S + 35}" ${FONT} font-size="11" fill="#8e8e93">${c.toUpperCase()}</text>` : ''}`; else if (!field) body += `<text x="${x + dw / 2}" y="${yy + S + 18}" ${FONT} font-size="11.5" fill="#8e8e93" text-anchor="middle">${c.toUpperCase()}</text>`; });
    y += Math.ceil(list.length / cols) * H + (heads ? 16 : 0);
  }
  const h = Math.max(120, y + (field ? 36 : 20)); return { view: board(w, h, body, '', title), facts: { Colours: n, Groups: groups.length > 1 ? groups.length : undefined, 'See-through': clear ? 'some' : undefined, ...facts } };
}

/** Finely sampled colours back to the few stops that draw the same ramp. */
export function simplify(s: Stop[], off = 0.8): Stop[] {
  if (s.length < 3) return s; const keep = new Uint8Array(s.length); keep[0] = keep[s.length - 1] = 1; const todo: [number, number][] = [[0, s.length - 1]];
  while (todo.length) { const [a, b] = todo.pop()!, p = s[a], q = s[b], d = q.t - p.t || 1; let worst = off, at = 0; for (let i = a + 1; i < b; i++) { const f = (s[i].t - p.t) / d; let e = Math.abs(p.a + (q.a - p.a) * f - s[i].a) * 255; for (let c = 0; c < 3; c++) e = Math.max(e, Math.abs(p.rgb[c] + (q.rgb[c] - p.rgb[c]) * f - s[i].rgb[c])); if (e > worst) { worst = e; at = i; } } if (at) { keep[at] = 1; todo.push([a, at], [at, b]); } }
  return s.filter((_, i) => keep[i]);
}
export function bars(list: Bar[], title: string, facts: Opened['facts'] = {}): Opened {
  list = list.filter(b => b.stops.length); if (!list.length) throw new Error('This file has no gradients in it.'); const n = Math.min(list.length, 1500), ticks = list.some(b => b.ticks?.length), one = n === 1, BW = one ? 1080 : ticks ? 640 : 340, BH = one ? 260 : 84, H = BH + (ticks ? 62 : 44), ROW = BW + 28; let cols = 1; while (cols < n && (cols * ROW) / (Math.ceil(n / cols) * H) < 1.3) cols++;
  let body = '', defs = ''; for (let i = 0; i < n; i++) {
    const b = list[i], x = 36 + i % cols * ROW, y = 36 + Math.floor(i / cols) * H, st = b.stops, see = st.some(s => s.a < 0.996);
    defs += `<linearGradient id="g${i}">${(st.length === 1 ? [st[0], st[0]] : st).slice(0, 2000).map(s => `<stop offset="${+Math.max(0, Math.min(1, s.t)).toFixed(5)}" stop-color="${hex(s.rgb)}"${s.a < 0.996 ? ` stop-opacity="${+s.a.toFixed(3)}"` : ''}/>`).join('')}</linearGradient>`;
    const box = `x="${x}" y="${y}" width="${BW}" height="${BH}" rx="16"`; if (see) body += `<rect ${box} fill="url(#q)"/>`; body += `<rect ${box} fill="url(#g${i})"/>`; if (see || st.some(s => pale(s.rgb))) body += `<rect x="${x + .5}" y="${y + .5}" width="${BW - 1}" height="${BH - 1}" rx="15.5" fill="none" stroke="#000" stroke-opacity=".12"/>`;
    let ty = y + BH + 22; if (b.ticks?.length) { let last = -99; for (const t of b.ticks) { const tx = x + t.t * BW, wd = wide(t.s) * 6.6, l = t.t < 0.02 ? tx : t.t > 0.98 ? tx - wd : tx - wd / 2; if (l < last + 10 || l + wd > x + BW + 8) continue; last = l + wd; body += `<path d="M${tx.toFixed(1)} ${y + BH + 3}v5" stroke="#c7c7cc"/><text x="${tx.toFixed(1)}" y="${y + BH + 22}" ${FONT} font-size="12" fill="#8e8e93" text-anchor="${t.t < 0.02 ? 'start' : t.t > 0.98 ? 'end' : 'middle'}">${esc(t.s)}</text>`; } ty += 22; }
    if (b.name && !(one && b.name === title)) body += `<text x="${x + 2}" y="${ty}" ${FONT} font-size="13" font-weight="500" fill="#1c1c1e">${esc(fit(b.name, BW / 7.4))}</text>`;
  }
  return { view: board(cols * ROW + 44, 36 + Math.ceil(n / cols) * H + 16, body, defs, title), facts: { Gradients: list.length > 1 ? list.length : undefined, ...facts } };
}

const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; });
/** A PNG as a data URL, for pictures that stand inside a drawing. */
export async function png(w: number, h: number, rgba: Uint8Array | Uint8ClampedArray): Promise<string> {
  const raw = new Uint8Array((w * 4 + 1) * h); for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const part = (t: string, d: Uint8Array) => { const o = new Uint8Array(12 + d.length), v = new DataView(o.buffer); v.setUint32(0, d.length); for (let i = 0; i < 4; i++) o[4 + i] = t.charCodeAt(i); o.set(d, 8); let c = -1; for (let i = 4; i < 8 + d.length; i++) c = CRC[(c ^ o[i]) & 255] ^ c >>> 8; v.setUint32(8 + d.length, ~c >>> 0); return o; };
  const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, w); v.setUint32(4, h); head[8] = 8; head[9] = 6;
  const all = concat([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), part('IHDR', head), part('IDAT', z), part('IEND', new Uint8Array())]); let s = ''; for (let i = 0; i < all.length; i += 8190) s += btoa(String.fromCharCode(...all.subarray(i, i + 8190))); return 'data:image/png;base64,' + s;
}
