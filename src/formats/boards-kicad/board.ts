// A finished board from its layers: the way it looks in the hand, both sides, and beside that every layer by itself.
import type { Opened, View } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';
import { area, f, Ink, type Pt } from './ink.ts';

export interface Hole { x: number; y: number; d: number; to?: Pt; plated?: boolean; tented?: boolean }
export interface Pcb {
  outline: Pt[][]; copper: { name: string; ink: Ink }[];         // from the top down
  mask: [Ink | null, Ink | null]; silk: [Ink | null, Ink | null]; paste?: [Ink | null, Ink | null];   // mask: where the copper is bare
  holes: Hole[]; more?: { name: string; ink: Ink }[]; look?: { mask?: string; silk?: string; finish?: string };
  facts?: Record<string, string | number | undefined>;
}
type Tone = [string, string, string];
const GREEN: Tone = ['#0c5a3a', '#17714b', '#f4f6f3'];
const MASK: [RegExp, Tone][] = [[/black/i, ['#16181a', '#25282b', '#f2f3f2']], [/white/i, ['#eceeed', '#dfe2e1', '#1b1c1d']], [/blue/i, ['#0b3a86', '#154da6', '#f2f5fa']], [/red/i, ['#961621', '#b0242f', '#faf3f2']], [/purple|violet/i, ['#371a5e', '#4b2a7c', '#f6f2fa']], [/yellow/i, ['#d8aa12', '#c69a08', '#1b1c1d']], [/orange/i, ['#c95f12', '#b4520c', '#fff']], [/pink/i, ['#e58aa8', '#d97696', '#fff']], [/grey|gray/i, ['#54585b', '#63686b', '#fff']], [/green/i, GREEN]];
const inkName = (s?: string) => !s ? undefined : /black/i.test(s) ? '#1b1c1d' : /white/i.test(s) ? '#f4f6f3' : /yellow/i.test(s) ? '#f3d64a' : /red/i.test(s) ? '#c4262e' : /blue/i.test(s) ? '#2a5fc0' : /^#[\da-f]{6}/i.test(s) ? s.slice(0, 7) : undefined;
const mix = (hex: string, t: number) => '#' + [1, 3, 5].map(i => Math.round(Math.min(255, Math.max(0, parseInt(hex.slice(i, i + 2), 16) + t * 255))).toString(16).padStart(2, '0')).join('');
function tone(look: Pcb['look']): { mask: Tone; metal: string; core: string } {
  const m = look?.mask, t = !m ? GREEN : /^#[\da-f]{6}/i.test(m) ? [m.slice(0, 7), mix(m, .07), parseInt(m.slice(3, 5), 16) > 170 ? '#1b1c1d' : '#f4f6f3'] as Tone : MASK.find(x => x[0].test(m))?.[1] ?? GREEN; const s = inkName(look?.silk);
  return { mask: s ? [t[0], t[1], s] : t, metal: /hal|hasl|silver|tin/i.test(look?.finish ?? '') ? '#c8cccd' : /^cu|osp|bare/i.test(look?.finish ?? '') ? '#d08a5b' : '#dcb762', core: '#a3905a' };
}
export const ringPath = (r: Pt[][]) => r.map(p => 'M' + p.map(q => f(q[0]) + ' ' + f(q[1])).join(' ') + 'z').join('');
export interface Box { x: number; y: number; w: number; h: number }
export function boxOf(pts: Iterable<Pt>, pad = 0): Box { let x = Infinity, y = Infinity, r = -Infinity, b = -Infinity; for (const [a, c] of pts) { if (a < x) x = a; if (a > r) r = a; if (c < y) y = c; if (c > b) b = c; } return { x: x - pad, y: y - pad, w: r - x + 2 * pad, h: b - y + 2 * pad }; }
export function inkBox(inks: (Ink | null | undefined)[], pad = 0): Box | null { const p: Pt[] = []; for (const i of inks) if (i && Number.isFinite(i.x0)) p.push([i.x0, i.y0], [i.x1, i.y1]); return p.length ? boxOf(p, pad) : null; }

const PAINT = 'stroke-linecap="round" stroke-linejoin="round"';
/** A layer in one colour. A layer with erased parts becomes a mask over plain colour. */
const paint = (ink: Ink, id: string, colour: string, b: Box, defs: string[]): string => {
  if (ink.empty) return ''; if (!ink.erased) { defs.push(`<g id="${id}">${ink.marks}</g>`); return `<use href="#${id}" fill="${colour}" stroke="${colour}"/>`; }
  defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="${f(b.x)}" y="${f(b.y)}" width="${f(b.w)}" height="${f(b.h)}">${ink.marks}</mask>`); return `<rect x="${f(b.x)}" y="${f(b.y)}" width="${f(b.w)}" height="${f(b.h)}" fill="${colour}" mask="url(#${id})"/>`;
};
const holePath = (hs: Hole[]) => { const round: string[] = [], slot = new Map<string, string[]>(); for (const h of hs) if (h.to) { const k = f(h.d); slot.set(k, [...slot.get(k) ?? [], `M${f(h.x)} ${f(h.y)}L${f(h.to[0])} ${f(h.to[1])}`]); } else { const r = h.d / 2, a = f(r); round.push(`M${f(h.x - r)} ${f(h.y)}a${a} ${a} 0 1 1 ${f(2 * r)} 0a${a} ${a} 0 1 1 ${f(-2 * r)} 0z`); } return (round.length ? `<path stroke="none" d="${round.join('')}"/>` : '') + [...slot].map(([w, d]) => `<path fill="none" stroke-width="${w}" d="${d.join('')}"/>`).join(''); };

const PX = 8;
/** One face. The bottom is turned over, as when you flip the board. */
function face(p: Pcb, side: 0 | 1, b: Box): string {
  const t = tone(p.look), cu = side ? p.copper[p.copper.length - 1] : p.copper[0], one = p.copper.length === 1, defs: string[] = [], all = `x="${f(b.x)}" y="${f(b.y)}" width="${f(b.w)}" height="${f(b.h)}"`, bare = !p.mask[side]; let o = '';
  const deep = p.holes.filter(h => !h.tented), shy = p.holes.filter(h => h.tented), has = cu && !(one && side && !p.mask[1]);
  defs.push(`<mask id="b" maskUnits="userSpaceOnUse" ${all}><path fill="#fff" fill-rule="evenodd" d="${ringPath(p.outline)}"/><g fill="#000" stroke="#000" stroke-linecap="round">${holePath(deep)}</g></mask>`);
  const copper = has ? paint(cu.ink, 'c', 'COPPER', b, defs) : '';
  o += `<rect ${all} fill="${bare ? t.core : t.mask[0]}"/>`; if (copper) o += copper.replaceAll('COPPER', bare ? t.metal : t.mask[1]);
  if (shy.length && !bare) o += `<g fill="${mix(t.mask[1], -.05)}" stroke="${mix(t.mask[1], -.05)}">${holePath(shy)}</g>`;
  const silk = p.silk[side]; if (silk && !silk.empty) o += paint(silk, 's', t.mask[2], b, defs);
  const open = p.mask[side]; if (open && !open.empty) { defs.push(`<mask id="m" maskUnits="userSpaceOnUse" ${all}><g fill="#fff" stroke="#fff">${open.marks}</g></mask>`); o += `<g mask="url(#m)"><rect ${all} fill="${t.core}"/>${copper.replaceAll('COPPER', t.metal)}</g>`; }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(b.x)} ${f(b.y)} ${f(b.w)} ${f(b.h)}" width="${f(b.w * PX)}" height="${f(b.h * PX)}"><defs>${defs.join('')}</defs><g ${PAINT}${side ? ` transform="matrix(-1 0 0 1 ${f(2 * b.x + b.w)} 0)"` : ''}><g mask="url(#b)">${o}</g><path fill="none" stroke="#000" stroke-opacity=".28" stroke-width="${f(Math.max(.05, Math.min(b.w, b.h) / 700))}" d="${ringPath(p.outline)}"/></g></svg>`;
}
const INNER = ['#7fc87f', '#ce7d2c', '#4fcbcb', '#db628b', '#a7a5c6', '#28ccd9', '#e8b2a7', '#f2eda1', '#8dcb81', '#ed7c33'];
const DARK = '#15181c';
export interface Tinted { name: string; ink: Ink; colour: string }
/** Layers over each other in the colours of a layout program. */
export function stack(layers: Tinted[], b: Box, extra = '', scale = PX): string { const defs: string[] = []; const body = layers.map((l, i) => paint(l.ink, `l${i}`, l.colour, b, defs)).join(''); return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(b.x)} ${f(b.y)} ${f(b.w)} ${f(b.h)}" width="${f(b.w * scale)}" height="${f(b.h * scale)}"><defs>${defs.join('')}</defs><g ${PAINT}>${body}</g>${extra}</svg>`; }

export function layersView(p: Pcb, b: Box): View {
  const n = p.copper.length, cu: Tinted[] = p.copper.map((c, i) => ({ name: c.name, ink: c.ink, colour: i === 0 ? '#d04545' : i === n - 1 ? '#4d7fc4' : INNER[(i - 1) % INNER.length] })), one: Tinted[] = [];
  const add = (name: string, ink: Ink | null | undefined, colour: string) => { if (ink && !ink.empty) one.push({ name, ink, colour }); };
  add('Top print', p.silk[0], '#f2eda1'); for (const c of cu) if (!c.ink.empty) one.push(c); add('Bottom print', p.silk[1], '#e8b2a7'); add('Top openings', p.mask[0], '#d864ff'); add('Bottom openings', p.mask[1], '#02d6cc'); add('Top paste', p.paste?.[0], '#b4a09a'); add('Bottom paste', p.paste?.[1], '#46a5a5'); for (const m of p.more ?? []) add(m.name, m.ink, '#9aa4ad');
  const edge = `<path fill="none" stroke="#d0d2cd" stroke-opacity=".55" stroke-width="${f(Math.max(b.w, b.h) / 500)}" d="${ringPath(p.outline)}"/><g fill="${DARK}" stroke="${DARK}" stroke-linecap="round">${holePath(p.holes)}</g>`, W = b.w * PX, H = b.h * PX, gx = Math.max(24, W * .08), gy = Math.max(48, H * .14), cols = Math.max(1, Math.round(Math.sqrt((one.length + 1) * 1.5 * H / W)));
  const all = [{ name: 'All copper', svg: stack([...cu].reverse(), b, edge) }, ...one.slice(0, 24).map(l => ({ name: l.name, svg: stack([l], b, edge) }))];
  return { kind: 'boards', background: DARK, boards: all.map((a, i) => ({ ...a, w: W, h: H, x: i % cols * (W + gx), y: Math.floor(i / cols) * (H + gy) })) };
}

export function show(p: Pcb): Opened {
  if (!p.copper.some(c => !c.ink.empty) && !p.silk.some(s => s && !s.empty) && !p.outline.length) throw new Error('This board is empty.');
  p.outline = p.outline.filter(r => r.length > 2); const facts: Record<string, string | number | undefined> = {};
  if (!p.outline.length) { const b = inkBox([...p.copper.map(c => c.ink), ...p.silk, ...p.mask], .5); if (!b) throw new Error('This board is empty.'); p.outline = [[[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]]]; facts.Edge = 'not drawn in the file'; }
  const raw = boxOf(p.outline.flat()), pad = Math.max(raw.w, raw.h) * .004 + .05, b: Box = { x: raw.x - pad, y: raw.y - pad, w: raw.w + 2 * pad, h: raw.h + 2 * pad }, W = b.w * PX, H = b.h * PX; if (!(W > 0 && H > 0 && W < 1e7)) throw new Error('This board has no size.');
  const wide = W > H * 1.5, gap = Math.max(60, Math.min(W, H) * .12), boards = ([0, 1] as const).map(s => ({ name: s ? 'Bottom' : 'Top', svg: face(p, s, b), w: W, h: H, x: s && !wide ? W + gap : 0, y: s && wide ? H + gap : 0 }));
  if (raw.w > 0) facts.Size = `${+raw.w.toFixed(1)} × ${+raw.h.toFixed(1)} mm`; facts['Copper layers'] = p.copper.length || undefined; if (p.holes.length) facts.Holes = p.holes.length;
  const heavy = boards.reduce((a, c) => a + c.svg.length, 0) > 60e6;
  return { view: { kind: 'boards', background: '#eceded', boards }, facts: { ...facts, ...p.facts }, also: heavy || !p.copper.some(c => !c.ink.empty) ? undefined : [{ name: 'Layers', view: layersView(p, b) }] };
}

/** Footprints as a layout program shows them: layer colours on dark, each with its name. */
export function gallery(items: { name: string; layers: Tinted[]; holes?: Hole[]; labels?: { x: number; y: number; s: string; h: number }[] }[], page?: string): (View & { kind: 'boards' })['boards'] {
  const S = 40, cells = items.map(it => { const b = inkBox(it.layers.map(l => l.ink), .4); return b && { it, b }; }).filter(c => c !== null), cols = Math.max(1, Math.ceil(Math.sqrt(cells.length * 1.3))), out: (View & { kind: 'boards' })['boards'] = []; let y = 0;
  for (let r = 0; r < cells.length; r += cols) { const row = cells.slice(r, r + cols), h = Math.max(...row.map(c => c.b.h)) * S; let x = 0; for (const { it, b } of row) { const t = (it.labels ?? []).map(l => `<text x="${f(l.x)}" y="${f(l.y + l.h * .36)}" font-size="${f(l.h)}" text-anchor="middle">${esc(l.s)}</text>`).join(''); out.push({ name: it.name, page, x, y: y + (h - b.h * S) / 2, w: b.w * S, h: b.h * S, svg: stack(it.layers, b, `<g fill="${DARK}" stroke="${DARK}" stroke-linecap="round">${holePath(it.holes ?? [])}</g><g fill="#fff" font-family="Helvetica,Arial,sans-serif">${t}</g>`, S) }); x += Math.max(b.w * S, 90) + 70; } y += h + 90; }
  return out;
}
export { DARK, area };
