// A schematic sheet: thin lines, filled bodies and words, in millimetres, y down.
import type { Bytes, View } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';
import { f, type Pt } from './ink.ts';
type Boards = (View & { kind: 'boards' })['boards'];
export interface Say { h: number; colour: string; deg?: number; hj?: number; vj?: number; bold?: boolean; italic?: boolean; face?: string; gap?: number }
const TAGS = /~\{([^}]*)\}|\^\{([^}]*)\}|_\{([^}]*)\}/g;
/** Bars, raised and lowered letters, in the ways schematic programs write them. */
const rich = (s: string, h: number) => { let o = '', at = 0; for (const m of s.matchAll(TAGS)) { o += esc(s.slice(at, m.index)); o += m[1] !== undefined ? `<tspan text-decoration="overline">${esc(m[1])}</tspan>` : m[2] !== undefined ? `<tspan font-size="${f(h * .9)}" dy="${f(-h * .4)}">${esc(m[2])}</tspan><tspan dy="${f(h * .4)}">\u200b</tspan>` : `<tspan font-size="${f(h * .9)}" dy="${f(h * .25)}">${esc(m[3])}</tspan><tspan dy="${f(-h * .25)}">\u200b</tspan>`; at = m.index + m[0].length; } return o + esc(s.slice(at)); };
export const plain = (s: string) => s.replace(TAGS, '$1$2$3');
export class Sheet {
  out: string[] = []; x0 = Infinity; y0 = Infinity; x1 = -Infinity; y1 = -Infinity; private run = ''; private d: string[] = [];
  see(x: number, y: number, r = 0) { if (!Number.isFinite(x + y)) return; if (x - r < this.x0) this.x0 = x - r; if (y - r < this.y0) this.y0 = y - r; if (x + r > this.x1) this.x1 = x + r; if (y + r > this.y1) this.y1 = y + r; }
  private flush() { if (this.d.length) this.out.push(`<path ${this.run} d="${this.d.join('')}"/>`); this.d = []; this.run = ''; }
  path(p: Pt[], o: { stroke?: string; w?: number; fill?: string; shut?: boolean; dash?: string }) {
    if (!p.length || !p.every(q => Number.isFinite(q[0]) && Number.isFinite(q[1]))) return; for (const q of p) this.see(q[0], q[1]); const run = `fill="${o.fill ?? 'none'}"${o.stroke ? ` stroke="${o.stroke}" stroke-width="${f(o.w || .15)}"` : ''}${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}`, d = p.map((q, i) => (i ? 'L' : 'M') + f(q[0]) + ' ' + f(q[1])).join('') + (o.shut ? 'z' : '');
    // Neighbours of one style share a path, but shapes with a body keep to themselves so that they cover each other.
    if (o.fill && o.fill !== 'none') { this.flush(); this.out.push(`<path ${run} d="${d}"/>`); } else { if (run !== this.run || this.d.length > 400) this.flush(); this.run = run; this.d.push(d); }
  }
  circle(x: number, y: number, r: number, o: { stroke?: string; w?: number; fill?: string }) { if (!Number.isFinite(x + y + r)) return; this.flush(); this.see(x, y, r); this.out.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${o.fill ?? 'none'}"${o.stroke ? ` stroke="${o.stroke}" stroke-width="${f(o.w || .15)}"` : ''}/>`); }
  /** h is the height of a capital. vj: -1 top, 0 middle, 1 bottom, 2 baseline. */
  say(s: string, x: number, y: number, o: Say) {
    if (!s?.trim() || !Number.isFinite(x + y) || !(o.h > 0)) return; this.flush(); let deg = (((o.deg ?? 0) % 360) + 360) % 360, hj = o.hj ?? 0, vj = o.vj ?? 0; if (deg > 90.5 && deg < 270.5) { deg -= 180; hj = -hj; vj = vj === 2 ? 2 : -vj; }
    const lines = s.replace(/\r/g, '').split('\n').slice(0, 400), pitch = o.h * (o.gap ?? 1.62), tall = o.h + (lines.length - 1) * pitch, top = vj === -1 ? 0 : vj === 0 ? -tall / 2 : vj === 1 ? -tall : -o.h, long = Math.max(...lines.map(l => l.length)) * o.h * .8, l = hj < 0 ? 0 : hj > 0 ? -long : -long / 2;
    if (deg) { const a = deg * Math.PI / 180; for (const [p, q] of [[l, top], [l + long, top], [l, top + tall], [l + long, top + tall]]) this.see(x + p * Math.cos(a) + q * Math.sin(a), y - p * Math.sin(a) + q * Math.cos(a)); } else { this.see(x + l, y + top); this.see(x + l + long, y + top + tall); }
    lines.forEach((t, i) => { if (t.trim()) this.out.push(`<text ${deg ? `transform="translate(${f(x)} ${f(y)})rotate(${f(-deg)})" y="${f(top + o.h + i * pitch)}"` : `x="${f(x)}" y="${f(y + top + o.h + i * pitch)}"`} font-size="${f(o.h / .72)}" fill="${o.colour}"${hj ? ` text-anchor="${hj < 0 ? 'start' : 'end'}"` : ' text-anchor="middle"'}${o.bold ? ' font-weight="700"' : ''}${o.italic ? ' font-style="italic"' : ''}${o.face ? ` font-family="${esc(o.face)}"` : ''} xml:space="preserve">${rich(t, o.h)}</text>`); });
  }
  picture(x: number, y: number, w: number, h: number, type: string, data: Bytes) { this.flush(); let s = ''; for (let i = 0; i < data.length; i += 32768) s += String.fromCharCode(...data.subarray(i, i + 32768)); this.see(x, y); this.see(x + w, y + h); this.out.push(`<image x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" preserveAspectRatio="none" href="data:${type};base64,${btoa(s)}"/>`); }
  raw(s: string) { this.flush(); this.out.push(s); }
  get empty() { this.flush(); return !this.out.length; }
  svg(x: number, y: number, w: number, h: number, paper?: string, px = 5) { this.flush(); return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(x)} ${f(y)} ${f(w)} ${f(h)}" width="${f(w * px)}" height="${f(h * px)}">${paper ? `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${paper}"/>` : ''}<g stroke-linecap="round" stroke-linejoin="round" font-family="Helvetica,Arial,sans-serif">${this.out.join('')}</g></svg>`; }
  /** As a board: the paper when it has a size, else what is drawn with some air. */
  board(name: string | undefined, paper: string | undefined, size?: { w: number; h: number } | null, page?: string): Boards[number] {
    let x = 0, y = 0, w = size?.w ?? 0, h = size?.h ?? 0; if (Number.isFinite(this.x0)) { const m = size ? 0 : Math.max(2, (this.x1 - this.x0 + this.y1 - this.y0) * .03), a = this.x0 - m, b = this.y0 - m, r = this.x1 + m, d = this.y1 + m; if (!size) { x = a; y = b; w = r - a; h = d - b; } else { const t = (w + h) * .01; if (a < -t) { x = a - t; w -= x; } if (b < -t) { y = b - t; h -= y; } if (r > x + w + t) w = r + t - x; if (d > y + h + t) h = d + t - y; } }
    if (!(w > 0 && h > 0)) throw new Error('This sheet is empty.'); return { name, page, x: 0, y: 0, w: w * 5, h: h * 5, svg: this.svg(x, y, w, h, paper) };
  }
}
/** Symbols side by side, each with its name. */
export function shelf(items: { name: string; sheet: Sheet }[], page?: string, scale = 1): Boards {
  const all = items.filter(i => !i.sheet.empty && Number.isFinite(i.sheet.x0)).map(i => ({ ...i.sheet.board(i.name, undefined, null, page) })).map(b => ({ ...b, w: b.w * scale, h: b.h * scale })), wide = Math.sqrt(all.reduce((a, b) => a + (b.w + 60) * (b.h + 60), 0) * 1.7), out: Boards = []; let x = 0, y = 0, row: Boards = [];
  const end = () => { const h = Math.max(...row.map(b => b.h)); for (const b of row) b.y = y + (h - b.h) / 2; out.push(...row); y += h + 60; x = 0; row = []; }; for (const b of all) { if (row.length && x + b.w > wide) end(); b.x = x; x += Math.max(b.w, 70) + 50; row.push(b); } if (row.length) end(); return out;
}
