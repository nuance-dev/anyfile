// A stitched design as cloth, as the bare path of the needle, and as a list of threads to buy.
import { esc } from '../../core/bytes.ts';
import type { Opened, View } from '../../core/types.ts';
import { Cloth, luma, toHex, type Rgb } from './cloth.ts';
import { COLOR, JUMP, SEQUIN, STITCH, TRIM, type Pattern } from './stitch.ts';
import { PLAIN, type Thread } from './threads.ts';

export const LINEN: Rgb = [236, 230, 218], SLATE: Rgb = [58, 72, 88];
/** Pieces of thread that lie on top: [x0, y0, x1, y1, colour]. A row of moves in one line that ends in a stitch is one long stitch; any other move is thread the machine cuts away. */
function lay(p: Pattern, all = false) {
  const seg: number[] = [], sequins: number[] = [], moves: number[] = []; let ax = NaN, ay = NaN, c = 0, hx = 0, hy = 0, straight = false, jumped = false, dx = 0, dy = 0;
  for (let i = 0; i < p.op.length; i++) {
    const o = p.op[i]; if (o === COLOR) { c = p.xs[i]; ax = NaN; jumped = false; continue; } if (o === TRIM) { if (!all) ax = NaN; continue; }
    const x = p.xs[i], y = p.ys[i], mx = x - hx, my = y - hy, m = Math.hypot(mx, my);
    if (o === JUMP && !all) { if (!m) continue; moves.push(hx, hy, x, y); const l = Math.hypot(dx, dy); straight = jumped ? straight && (mx * dx + my * dy) > .995 * m * l : true; jumped = true; dx = mx; dy = my; hx = x; hy = y; continue; }
    if (o === SEQUIN) sequins.push(x, y, c); const l = Math.hypot(dx, dy);
    // Landing on the spot means the thread was cut. Whole tenths of a millimetre bend a line a little; short last pieces bend it more.
    const joined = all || !jumped || straight && l > 40 && m > .5 && (m < 4 || (mx * dx + my * dy) > (m < 40 ? .95 : .99) * m * l);
    if (ax === ax && joined && (x !== ax || y !== ay)) seg.push(ax, ay, x, y, c); ax = x; ay = y; hx = x; hy = y; jumped = false;
  }
  return { seg, sequins, moves };
}
export function sew(p: Pattern, extra: Record<string, string | undefined> = {}): Opened {
  let { seg, sequins, moves } = lay(p); if (!seg.length && !sequins.length) ({ seg, sequins, moves } = lay(p, true)); const n = seg.length / 5; if (!n && !sequins.length) throw new Error('This design has no stitches.'); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const len = new Map<number, number>(); let total = 0;
  for (let i = 0; i < seg.length; i += 5) { const [a, b, c, d, k] = [seg[i], seg[i + 1], seg[i + 2], seg[i + 3], seg[i + 4]]; x0 = Math.min(x0, a, c); x1 = Math.max(x1, a, c); y0 = Math.min(y0, b, d); y1 = Math.max(y1, b, d); const l = Math.hypot(c - a, d - b); len.set(k, (len.get(k) ?? 0) + l); total += l; }
  for (let i = 0; i < sequins.length; i += 3) { x0 = Math.min(x0, sequins[i] - 15); x1 = Math.max(x1, sequins[i] + 15); y0 = Math.min(y0, sequins[i + 1] - 15); y1 = Math.max(y1, sequins[i + 1] + 15); len.set(sequins[i + 2], len.get(sequins[i + 2]) ?? 1); }
  const w = x1 - x0, h = y1 - y0; if (!(w < 5e4 && h < 5e4)) throw new Error('This design is damaged.'); const own = p.threads.length > 0, of = (k: number): Thread => (own ? p.threads[k] ?? p.threads[p.threads.length - 1] : PLAIN[k % PLAIN.length]);
  const pad = Math.max(w, h) * .07 + 30, W = w + 2 * pad, H = h + 2 * pad; let s = Math.min(2.5, 2700 / Math.max(W, H)); s = Math.min(s, Math.sqrt(6.5e6 / (W * H))); if (total * s * 5 * s > 2.5e8) s = Math.sqrt(2.5e8 / total / 5);
  let light = 0; len.forEach((l, k) => { light += luma(of(k).c) * l; }); const cloth: Rgb = light / Math.max(1, total) > .74 ? SLATE : LINEN, c = new Cloth(W * s, H * s), r = Math.max(.6, 2 * s), ox = pad - x0, oy = pad - y0; c.weave(cloth, 3.2 * s);
  for (let i = 0; i < seg.length; i += 5) c.stitch((seg[i] + ox) * s, (seg[i + 1] + oy) * s, (seg[i + 2] + ox) * s, (seg[i + 3] + oy) * s, r, of(seg[i + 4]).c, { dive: 6 * s });
  for (let i = 0; i < sequins.length; i += 3) c.sequin((sequins[i] + ox) * s, (sequins[i + 1] + oy) * s, 14 * s, of(sequins[i + 2]).c);
  const used = [...len.keys()].sort((a, b) => a - b), also: { name: string; view: View }[] = []; if (n <= 150000) also.push({ name: 'Needle path', view: path(seg, moves, used, of, x0, y0, w, h) });
  if (own && used.some(k => of(k).name)) also.push({ name: 'Threads', view: { kind: 'table', sheets: [{ name: 'Threads', header: true, rows: [['Order', 'Colour', 'Number', 'Brand', 'Shade', 'Metres'], ...used.map((k, i) => { const t = of(k); return [i + 1, t.name ?? '', t.code ?? '', t.brand ?? '', toHex(t.c), +(len.get(k)! / 1e4).toFixed(2)]; })] }] } });
  return { view: { kind: 'image', w: c.w, h: c.h, rgba: c.px }, also, facts: { Name: p.name.replace(/[\0-\x1f]/g, '').trim() || undefined, Size: `${Math.round(w / 10)} × ${Math.round(h / 10)} mm`, Stitches: p.count.toLocaleString('en'), Colours: own ? used.length : `${used.length}, shades not in the file`, Hoop: p.hoop || undefined, ...extra } };
}
function path(seg: number[], moves: number[], used: number[], of: (k: number) => Thread, x0: number, y0: number, w: number, h: number): View {
  const f = (v: number) => +v.toFixed(1), d = new Map<number, string[]>(); let lx = NaN, ly = NaN, lk = -1; for (let i = 0; i < seg.length; i += 5) { const [a, b, c, e, k] = [seg[i], seg[i + 1], seg[i + 2], seg[i + 3], seg[i + 4]]; let l = d.get(k); if (!l) d.set(k, l = []); if (a !== lx || b !== ly || k !== lk) l.push(`M${f(a - x0)} ${f(b - y0)}`); l.push(`L${f(c - x0)} ${f(e - y0)}`); lx = c; ly = e; lk = k; }
  let j = ''; for (let i = 0; i < moves.length && i < 80000; i += 4) { const v = [moves[i] - x0, moves[i + 1] - y0, moves[i + 2] - x0, moves[i + 3] - y0]; j += `M${f(v[0])} ${f(v[1])}L${f(v[2])} ${f(v[3])}`; } const q = Math.max(1, Math.max(w, h) / 900);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-10} ${-10} ${f(w + 20)} ${f(h + 20)}" fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="${j}" stroke="#b9bec6" stroke-width="${f(q * .6)}" stroke-dasharray="${f(q * 5)} ${f(q * 4)}"/>${used.map(k => { const c = of(k).c; return `<path d="${(d.get(k) ?? []).join('')}" stroke="${esc(luma(c) > .85 ? '#b8b2a4' : toHex(c))}" stroke-width="${f(q)}"/>`; }).join('')}</svg>`;
  return { kind: 'boards', boards: [{ x: 0, y: 0, w: w + 20, h: h + 20, svg }] };
}
