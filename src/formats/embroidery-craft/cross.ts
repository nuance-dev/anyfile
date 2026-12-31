// Counted cross stitch (Open Cross Stitch files): every cross is sewn on Aida cloth, and the paper chart comes along.
import { Xml, decodeText, esc } from '../../core/bytes.ts';
import type { Bytes, Opened, View } from '../../core/types.ts';
import { Cloth, hex, luma, toHex, type Rgb } from './cloth.ts';

interface Shade { c: Rgb; name: string; number: string }
const num = (n: Xml, k: string, d = NaN) => { const v = parseFloat(n.attr[k] ?? ''); return Number.isFinite(v) ? v : d; };
export function crossStitch(b: Bytes): Opened {
  const chart = Xml.parse(decodeText(b)).find('chart'), prop = chart?.find('properties'); if (!chart || !prop) throw new Error('not a cross stitch chart');
  const W = num(prop, 'chartwidth'), H = num(prop, 'chartheight'); if (!(W > 0 && H > 0 && W * H <= 4e6)) throw new Error('This chart is damaged.');
  const shades = new Map<number, Shade>(); for (const p of chart.find('palette')?.of('palette_item') ?? []) shades.set(num(p, 'index', -1), { c: /^#?[\da-f]{6}$/i.test(p.attr.color ?? '') ? hex(p.attr.color) : [128, 128, 128], name: p.attr.name ?? '', number: p.attr.number ?? '' });
  const cloth: Rgb = shades.get(0)?.c ?? [250, 248, 242], s = Math.max(4, Math.min(44, Math.floor(2600 / (Math.max(W, H) + 4)))), pad = 2 * s, c = new Cloth(W * s + 2 * pad, H * s + 2 * pad); aida(c, cloth, s);
  const used = new Map<number, number>(), grid = new Int32Array(W * H), shade = (i: number) => { used.set(i, (used.get(i) ?? 0) + 1); return shades.get(i)?.c ?? [128, 128, 128] as Rgb; }, r = s >= 14 ? s * .135 : s * .22, off = s >= 14 ? s * .115 : 0, inset = s * .06;
  const leg = (x0: number, y0: number, x1: number, y1: number, col: Rgb) => { const X = pad + x0 * s, Y = pad + y0 * s, U = pad + x1 * s, V = pad + y1 * s, l = Math.hypot(U - X, V - Y) || 1, ux = (U - X) / l, uy = (V - Y) / l, go = (d: number) => c.stitch(X + ux * inset - uy * d, Y + uy * inset + ux * d, U - ux * inset - uy * d, V - uy * inset + ux * d, r, col, { dive: s * .22, twist: .14, shine: .3 }); if (off) { go(-off); go(off); } else go(0); };
  const cross = (x: number, y: number, col: Rgb, w = 1, h = 1) => { leg(x, y + h, x + w, y, col); leg(x, y, x + w, y + h, col); };
  let n = 0; for (const st of chart.find('fullstitches')?.of('stitch') ?? []) { const x = num(st, 'x'), y = num(st, 'y'), i = num(st, 'palindex', 0); if (!(i > 0) || !(x >= 0 && y >= 0 && x < W && y < H)) continue; grid[(y | 0) * W + (x | 0)] = i; cross(x, y, shade(i)); n++; }
  for (const st of chart.find('partstitches')?.of('partstitch') ?? []) {
    const x = num(st, 'x'), y = num(st, 'y'), a = num(st, 'palindex1', 0), z = num(st, 'palindex2', 0), d = num(st, 'direction', 1); if (!(x >= 0 && y >= 0 && x < W && y < H)) continue; const one = a || z; if (!one) continue; n++;
    if (d >= 3) { d === 3 ? leg(x, y + 1, x + 1, y, shade(one)) : leg(x, y, x + 1, y + 1, shade(one)); continue; }
    if (a) leg(x, d === 1 ? y + 1 : y, x + .5, y + .5, shade(a)); if (z) leg(x + 1, d === 1 ? y : y + 1, x + .5, y + .5, shade(z)); d === 1 ? leg(x, y, x + 1, y + 1, shade(one)) : leg(x, y + 1, x + 1, y, shade(one));
  }
  const lines: [number, number, number, number, Rgb][] = [];
  for (const o of chart.find('ornaments_inc_knots_and_beads')?.of('object') ?? []) {
    const x = num(o, 'x1'), y = num(o, 'y1'), i = num(o, 'palindex', 0), t = (o.attr.objecttype ?? '').toLowerCase(); if (!(x >= -1 && y >= -1 && x <= W + 1 && y <= H + 1) || !(i > 0)) continue; const size = /^(\d+)x(\d+)$/.exec(t);
    if (t === 'tent') num(o, 'direction') === 1 ? leg(x, y, x + 1, y + 1, shade(i)) : leg(x, y + 1, x + 1, y, shade(i)); else if (t === 'fullcross') cross(x, y, shade(i)); else if (size && +size[1] <= 16) cross(x, y, shade(i), +size[1] / 2, +size[2] / 2); else if (/^(bead|knot|sequin)/.test(t)) c.sequin(pad + x * s, pad + y * s, s * .34, shade(i)); else continue; n++;
  }
  for (const l of chart.find('backstitches')?.of('backstitch') ?? []) {
    const v = ['x1', 'y1', 'x2', 'y2'].map(k => num(l, k)); if (v.some(q => !(q >= -1 && q <= Math.max(W, H) + 1))) continue; const col = shade(num(l, 'palindex', 0)), k = Math.max(1, Math.round(Math.hypot(v[2] - v[0], v[3] - v[1]))); lines.push([v[0], v[1], v[2], v[3], col]);
    for (let j = 0; j < k; j++) { const at = (q: number) => [pad + (v[0] + (v[2] - v[0]) * q / k) * s, pad + (v[1] + (v[3] - v[1]) * q / k) * s]; const [x0, y0] = at(j), [x1, y1] = at(j + 1); c.stitch(x0, y0, x1, y1, Math.max(.7, s * .085), col, { dive: s * .2, twist: .12 }); }
  }
  if (!n && !lines.length) throw new Error('This chart has no stitches.');
  const list = [...used.keys()].filter(i => i > 0).sort((a, z) => used.get(z)! - used.get(a)!), text = (v?: string) => v && v.trim() ? v.trim() : undefined, per = num(prop, 'stitchesperinch');
  return { view: { kind: 'image', w: c.w, h: c.h, rgba: c.px },
    also: [{ name: 'Chart', view: paper(grid, W, H, shades, list, lines, cloth) }, { name: 'Threads', view: { kind: 'table', sheets: [{ name: 'Threads', header: true, rows: [['Number', 'Colour', 'Shade', 'Stitches'], ...list.map(i => { const t = shades.get(i); return [t?.number ?? '', t?.name ?? '', t ? toHex(t.c) : '', used.get(i)!]; })] }] } }],
    facts: { Title: text(prop.attr.charttitle), Author: text(prop.attr.author), Copyright: text(prop.attr.copyright), Chart: `${W} × ${H} stitches`, Size: per > 0 ? `${(W / per * 2.54).toFixed(1)} × ${(H / per * 2.54).toFixed(1)} cm` : undefined, Colours: list.length } };
}
/** Aida: small woven blocks with a hole at every corner. */
function aida(c: Cloth, col: Rgb, s: number) {
  c.weave(col, Math.max(1.5, s / 6), .7); const { w, h, px } = c, r = Math.max(.6, s * .1), dark = s < 7 ? .82 : .5; for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) { const u = (x + .5) % s, v = (y + .5) % s, a = Math.min(u, s - u), b = Math.min(v, s - v), d = Math.hypot(a, b), e = Math.min(a, b); let m = 1 - .07 * Math.max(0, 1 - e / (s * .1)); if (d < r + 1) m *= 1 - (1 - dark) * Math.min(1, r + 1 - d); if (m < 1) { px[o] *= m; px[o + 1] *= m; px[o + 2] *= m; } }
}
const SIGNS = '●■▲◆★✚✖♥♣♠◐◧▼◀▶☗✿❖◉▣⬟⬢ABCDEFGHJKLMNPRSTUVXYZ23456789abdeghknprstuwz@#%&?=+~';
function paper(g: Int32Array, W: number, H: number, shades: Map<number, Shade>, list: number[], lines: [number, number, number, number, Rgb][], cloth: Rgb): View {
  const sign = new Map(list.map((i, k) => [i, [...SIGNS][k % [...SIGNS].length]])), marks = W * H <= 40000; let s = ''; const cell = 10;
  for (const i of list) { const c = shades.get(i)?.c ?? [128, 128, 128] as Rgb; let d = '', t = ''; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (g[y * W + x] !== i) continue; const x0 = x; while (x + 1 < W && g[y * W + x + 1] === i) x++; d += `M${x0 * cell} ${y * cell}h${(x - x0 + 1) * cell}v${cell}h${(x0 - x - 1) * cell}z`; if (marks) t += `<text x="${Array.from({ length: x - x0 + 1 }, (_, k) => (x0 + k) * cell + 5).join(' ')}" y="${y * cell + 7.4}">${esc(sign.get(i)!.repeat(x - x0 + 1))}</text>`; } if (d) s += `<path d="${d}" fill="${toHex(c)}"/>${t ? `<g fill="${luma(c) > .55 ? '#000' : '#fff'}" fill-opacity=".72">${t}</g>` : ''}`; }
  let thin = '', bold = ''; for (let x = 0; x <= W; x++) (x % 10 ? thin += `M${x * cell} 0V${H * cell}` : bold += `M${x * cell} 0V${H * cell}`); for (let y = 0; y <= H; y++) (y % 10 ? thin += `M0 ${y * cell}H${W * cell}` : bold += `M0 ${y * cell}H${W * cell}`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -6 ${W * cell + 12} ${H * cell + 12}"><rect width="${W * cell}" height="${H * cell}" fill="${toHex(cloth)}"/><g font-family="system-ui,sans-serif" font-size="7" text-anchor="middle">${s}</g><path d="${thin}" stroke="#000" stroke-opacity=".18" stroke-width=".5"/><path d="${bold}" stroke="#000" stroke-opacity=".6" stroke-width="1"/>${lines.map(l => `<path d="M${l[0] * cell} ${l[1] * cell}L${l[2] * cell} ${l[3] * cell}" stroke="${toHex(l[4])}" stroke-width="2.2" stroke-linecap="round"/>`).join('')}</svg>`;
  return { kind: 'boards', boards: [{ x: 0, y: 0, w: W * cell + 12, h: H * cell + 12, svg }] };
}
