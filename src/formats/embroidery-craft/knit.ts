// Machine knitting (knitout): the program is run on an imaginary bed of needles and the loops are drawn where they were made.
import { decodeText } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { Cloth, hex, type Rgb } from './cloth.ts';
import { PLAIN } from './threads.ts';
interface Loop { n: number; row: number; back: boolean; tuck: boolean; yarn: string }
export function knitout(b: Bytes): Opened {
  const text = decodeText(b); if (!/^;!knitout-\d/.test(text)) throw new Error('not a knitting program'); const loops: Loop[] = [], own = new Map<string, Rgb>(), yarns: string[] = [], count: Record<string, number> = {}; let top = 0, rack = 0; const high = new Map<string, number>(), head: Record<string, string> = {};
  for (const m of text.matchAll(/^;;([\w-]+):\s*(.*)$/gm)) head[m[1]] = m[2].trim();
  for (const line of text.split(/\r?\n/)) {
    const w = line.replace(/;.*/, '').trim().split(/\s+/), op = w[0]; if (!op) continue; count[op] = (count[op] ?? 0) + 1; if (op === 'rack') { rack = +w[1] || 0; continue; } if (op === 'xfer' && w[2]) { const a = w[1].replace('s', ''), z = w[2].replace('s', ''); high.set(z, Math.max(high.get(z) ?? 0, high.get(a) ?? 0)); continue; } if (op === 'x-vis-color' && w.length > 2) { const c = w.find(x => /^#[\da-f]{6}$/i.test(x)); if (c) for (const y of w.slice(1)) if (y !== c) own.set(y, hex(c)); continue; }
    if (op !== 'knit' && op !== 'tuck' && op !== 'split') continue; const at = /^([fb])s?(-?\d+)$/.exec(w[2] ?? ''); if (!at) continue; const y = w[op === 'split' ? 4 : 3]; if (!y) continue; const back = at[1] === 'b', n = +at[2] + (back ? rack : 0), key = `${at[1]}${at[2]}`;
    // Every needle stacks its own loops; a loop that moves to another needle takes its height along.
    const row = high.get(key) ?? 0; high.set(key, row + 1); top = Math.max(top, row); if (!yarns.includes(y)) yarns.push(y); loops.push({ n, row, back, tuck: op === 'tuck', yarn: y }); if (loops.length > 1.5e6) throw new Error('This program is too long.');
  }
  if (!loops.length) throw new Error('This program knits nothing.'); let lo = Infinity, hi = -Infinity; for (const l of loops) { lo = Math.min(lo, l.n); hi = Math.max(hi, l.n); } const W = hi - lo + 1, H = top + 1; if (W > 4000 || H > 40000) throw new Error('This program is damaged.');
  const s = Math.max(3, Math.min(64, 2400 / Math.max(W, H * .78))), v = s * .78, pad = s * 1.2, c = new Cloth(W * s + 2 * pad, H * v + 2 * pad), px = c.px; for (let i = 0; i < px.length; i += 4) { px[i] = 243; px[i + 1] = 240; px[i + 2] = 234; px[i + 3] = 255; }
  const YARN: Rgb[] = [[196, 84, 60], [47, 95, 133], [222, 170, 72], [74, 122, 92], [138, 90, 146], [226, 220, 206]], colour = (y: string): Rgb => own.get(y) ?? YARN[yarns.indexOf(y)] ?? PLAIN[yarns.indexOf(y) % PLAIN.length].c, o = { dive: s * .3, twist: .2, shine: .12, shadow: .55 };
  for (const back of [true, false]) for (const l of loops) { if (l.back !== back) continue; const x = pad + (l.n - lo + .5) * s, y = c.h - pad - (l.row + .5) * v, k = colour(l.yarn), r = s * .19, shade = k.map(q => q * .82) as Rgb;
    if (l.tuck) c.stitch(x - s * .42, y + v * .1, x + s * .42, y + v * .1, r * .8, k, o); else if (back) { c.stitch(x - s * .5, y + v * .28, x + s * .5, y + v * .28, r, shade, o); c.stitch(x - s * .4, y - v * .18, x + s * .4, y - v * .18, r * 1.1, k, o); } else { c.stitch(x - s * .3, y - v * .62, x - s * .07, y + v * .52, r, k, o); c.stitch(x + s * .3, y - v * .62, x + s * .07, y + v * .52, r, k, o); } }
  return { view: { kind: 'image', w: c.w, h: c.h, rgba: c.px }, also: [{ name: 'Program', view: { kind: 'text', text } }], facts: { Needles: W, Rows: H, Loops: loops.length.toLocaleString('en'), Yarns: yarns.length, Transfers: count.xfer, Machine: head.Machine, Gauge: head.Gauge } };
}
