// The drawing table for every circuit diagram: ink, wires, words, gates.
import { esc } from '../../core/bytes.ts';
import type { Page } from '../../core/types.ts';

export const INK = '#20242c', WIRE = '#2563d9', SOFT = '#7b8290';
export type P = [number, number];
const r = (n: number) => Math.round(n * 100) / 100;
export class Pen {
  out: string[] = []; box = [Infinity, Infinity, -Infinity, -Infinity]; wires: number[][] = []; ports: P[] = []; odd = 0; w: number;
  constructor(w = 1.8) { this.w = w; }
  see(x: number, y: number) { if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e7 || Math.abs(y) > 1e7) throw new Error('This drawing is damaged.'); const b = this.box; if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; }
  wire(x: number, y: number, X: number, Y: number) { this.see(x, y); this.see(X, Y); this.wires.push([x, y, X, Y]); }
  /** A path of absolute M L H V Q C A Z, placed by a matrix. */
  path(d: string, o: { m?: number[]; fill?: string; ink?: string; w?: number; dash?: string } = {}) {
    const m = o.m ?? [1, 0, 0, 1, 0, 0]; let x = 0, y = 0; const see = (a: number, b: number) => this.see(m[0] * a + m[2] * b + m[4], m[1] * a + m[3] * b + m[5]);
    for (const [, c, a] of d.matchAll(/([MLHVQCAZ])([^MLHVQCAZ]*)/g)) { const n = (a.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number); if (c === 'H') for (const v of n) see(x = v, y); else if (c === 'V') for (const v of n) see(x, y = v); else if (c === 'A') for (let i = 0; i + 6 < n.length; i += 7) { const X = n[i + 5], Y = n[i + 6]; if (n[i + 3]) { see((x + X) / 2 - n[i], (y + Y) / 2 - n[i + 1]); see((x + X) / 2 + n[i], (y + Y) / 2 + n[i + 1]); } see(x = X, y = Y); } else for (let i = 0; i + 1 < n.length; i += 2) see(x = n[i], y = n[i + 1]); }
    this.out.push(`<path d="${d}"${o.m ? ` transform="matrix(${m.map(v => +v.toFixed(5)).join(' ')})"` : ''}${o.fill ? ` fill="${o.fill}"` : ''}${o.ink ? ` stroke="${o.ink}"` : ''}${o.w !== undefined ? ` stroke-width="${o.w}"` : ''}${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}/>`);
  }
  ring(x: number, y: number, a: number, fill?: string, ink?: string) { this.path(`M${r(x - a)} ${r(y)}A${a} ${a} 0 1 1 ${r(x + a)} ${r(y)}A${a} ${a} 0 1 1 ${r(x - a)} ${r(y)}Z`, { fill, ink }); }
  /** dx, dy: where the words go from the point: -1, 0 or 1. up: read from below to above. */
  words(x: number, y: number, s: string, size: number, dx = 1, dy = 0, o: { up?: boolean; color?: string; bold?: boolean; mono?: boolean } = {}) {
    const lines = s.split('\n').slice(0, 200), w = Math.max(...lines.map(l => l.length)) * size * .56, h = lines.length * size * 1.25; if (!s.trim()) return; const [X, Y] = o.up ? [dy, -dx] : [dx, dy];
    const bw = o.up ? h : w, bh = o.up ? w : h; const at = o.up ? [x + (dy > 0 ? 0 : dy < 0 ? -bw : -bw / 2), y - (dx > 0 ? bh : dx < 0 ? 0 : bh / 2)] : [x + (dx > 0 ? 0 : dx < 0 ? -bw : -bw / 2), y + (dy > 0 ? 0 : dy < 0 ? -bh : -bh / 2)]; void X; void Y; this.see(at[0], at[1]); this.see(at[0] + bw, at[1] + bh);
    const y0 = (dy > 0 ? .95 : dy < 0 ? -h / size + .97 : -h / size / 2 + .97) * size;
    this.out.push(`<text x="0" y="0" transform="translate(${r(x)} ${r(y)})${o.up ? ' rotate(-90)' : ''}" font-size="${r(size)}" stroke="none" fill="${o.color ?? INK}"${dx <= 0 ? ` text-anchor="${dx ? 'end' : 'middle'}"` : ''}${o.bold ? ' font-weight="600"' : ''}${o.mono ? ' font-family="ui-monospace,Menlo,Consolas,monospace"' : ''}>${lines.map((l, i) => `<tspan x="0" y="${r(y0 + i * size * 1.25)}">${esc(l)}</tspan>`).join('')}</text>`);
  }
  /** Wires go under everything; a dot wherever three of them meet. */
  board(pad = 40, dot = 3.4): Page & { x: number; y: number } {
    if (this.box[0] > this.box[2]) throw new Error('There is nothing drawn here.'); const ends = new Map<string, number>(), k = (x: number, y: number) => `${x} ${y}`, dots: string[] = []; for (const [x, y, X, Y] of this.wires) if (x !== X || y !== Y) { ends.set(k(x, y), (ends.get(k(x, y)) ?? 0) + 1); ends.set(k(X, Y), (ends.get(k(X, Y)) ?? 0) + 1); }
    if (this.wires.length < 6000) for (const [x, y, X, Y] of this.wires) { if (x !== X && y !== Y) continue; for (const [q, n] of ends) { const s = q.indexOf(' '), a = +q.slice(0, s), b = +q.slice(s + 1); if (n < 3 && (x === X ? a === x && b > Math.min(y, Y) && b < Math.max(y, Y) : b === y && a > Math.min(x, X) && a < Math.max(x, X))) ends.set(q, 3); } }
    for (const [q, n] of ends) if (n > 2) { const [x, y] = q.split(' '); dots.push(`<circle cx="${x}" cy="${y}" r="${dot}"/>`); }
    const [a, b, c, d] = this.box, w = c - a + 2 * pad, h = d - b + 2 * pad, x = a - pad, y = b - pad; const lines = this.wires.length ? `<path d="${this.wires.map(([x, y, X, Y]) => `M${r(x)} ${r(y)}L${r(X)} ${r(Y)}`).join('')}" stroke="${WIRE}"/>` : '';
    return { x: 0, y: 0, w: r(w), h: r(h), svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r(x)} ${r(y)} ${r(w)} ${r(h)}"><g fill="none" stroke="${INK}" stroke-width="${this.w}" stroke-linecap="round" stroke-linejoin="round" font-family="Inter,Helvetica Neue,Helvetica,Arial,sans-serif">${lines}${this.out.join('')}</g><g fill="${WIRE}">${dots.join('')}</g></svg>` };
  }
}
/** A gate from (0, 0) in the middle of its back to (w, 0) at its nose. */
export function gate(kind: string, w: number, h: number): string {
  const H = h / 2; if (/^n?and$/.test(kind)) { const k = Math.min(H, w); return `M0 ${-H}H${w - k}A${k} ${H} 0 0 1 ${w - k} ${H}H0Z`; }
  if (/^(not|buf)$/.test(kind)) return `M0 ${-H}L${w} 0L0 ${H}Z`; const b = w * .22, q = /^xn?or$/.test(kind) ? w * .16 : 0;
  return `M${q} ${-H}Q${w * .62} ${-H} ${w} 0Q${w * .62} ${H} ${q} ${H}Q${q + b * 1.6} 0 ${q} ${-H}Z${q ? `M0 ${-H}Q${b * 1.6} 0 0 ${H}` : ''}`;
}
/** Boards next to each other when a file holds several drawings. */
export function shelf<T extends { x: number; y: number; w: number; h: number }>(bs: T[], gap = 80): T[] { let x = 0, y = 0, row = 0; const wide = Math.max(...bs.map(b => b.w), Math.sqrt(bs.reduce((a, b) => a + (b.w + gap) * (b.h + gap), 0) * 1.6)); for (const b of bs) { if (x && x + b.w > wide) { x = 0; y += row + gap; row = 0; } b.x = x; b.y = y; x += b.w + gap; row = Math.max(row, b.h); } return bs; }
