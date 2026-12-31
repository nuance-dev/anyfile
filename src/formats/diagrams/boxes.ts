// The two boxes that turn up in every modelling language: a class with compartments, and a table with typed columns. And C4's cards.
import type { Node, Row } from './graph.ts';
import { extent, flow, mix, on, type Line, type Look, type Run, type Type } from './ink.ts';

export interface Skin { fill: string; stroke: string; head?: string; ink?: string; size?: number; font?: string; width?: number; r?: number; dash?: string; zebra?: string }
export interface Class { title: string | Run[]; over?: string; under?: string; italic?: boolean; parts: (string | Run[])[][]; skin: Skin; badge?: { t: string; fill: string } }
/** Name on top, then one compartment for each list. */
export function classbox(n: Node, c: Class): Node {
  const s = c.skin, size = s.size ?? 13, t: Type = { size, font: s.font, color: s.ink ?? on(s.fill) }, over = c.over ? flow(c.over, { ...t, size: size - 1.5 }, 420) : [], title = flow(c.title, { ...t, b: true, i: c.italic }, 420), under = c.under ? flow(c.under, { ...t, size: size - 1.5 }, 420) : [], parts = c.parts.map(p => p.map(x => flow(x, { ...t, size: size - .5, lh: 1.42 }, 620))), hh = extent(over).h + extent(title).h + extent(under).h + 14, badge = c.badge ? 26 : 0;
  const w = Math.max(84, extent(title).w + 28 + badge, extent(over).w + 28 + badge, extent(under).w + 28, ...parts.flat().map(l => extent(l).w + 22)), rows: Row[] = [{ id: '', h: hh }, ...parts.map(p => ({ h: p.reduce((a, l) => a + extent(l).h, 0) + (p.length ? 10 : 8) }))]; n.w = w; n.h = rows.reduce((a, r) => a + r.h, 0);
  const look: Look = { fill: s.fill, stroke: s.stroke, width: s.width ?? 1.2, r: s.r ?? 3, dash: s.dash };
  n.draw = (k, b) => {
    k.shape('round', b, look); if (s.head) { k.shape('round', { ...b, h: hh }, { ...look, fill: s.head, dash: undefined }); } let y = b.y + 7; const tt = { ...t, color: s.head ? s.ink ?? on(s.head) : t.color }, x = b.x + badge, bw = b.w - badge;
    if (c.badge) { k.shape('circle', { x: b.x + 8, y: b.y + hh / 2 - 9, w: 18, h: 18 }, { fill: c.badge.fill, stroke: s.stroke, width: .8 }); k.text(c.badge.t, { x: b.x + 8, y: b.y + hh / 2 - 9, w: 18, h: 18 }, { size: 11, b: true, color: '#222', font: 'monospace' }); }
    for (const [l, m] of [[over, { ...tt, size: size - 1.5 }], [title, { ...tt, b: true, i: c.italic }], [under, { ...tt, size: size - 1.5 }]] as [Line[], Type][]) if (l.length) { k.text(l, { x, y, w: bw, h: 0 }, m, 'c', 't'); y += extent(l).h; }
    y = b.y + hh; for (const p of parts) { k.line(b.x, y, b.x + b.w, y, s.stroke, s.width ?? 1); let z = y + 5; for (const l of p) { k.text(l, { x: b.x + 11, y: z, w: 0, h: 0 }, { ...t, size: size - .5 }, 'l', 't'); z += extent(l).h; } y = z + (p.length ? 5 : 3); }
  }; return n;
}
export interface Field { id?: string; cells: (string | Run[])[]; key?: boolean; dim?: boolean }
/** A named table: one row for each column, lines meet the row they talk about. */
export function tablebox(n: Node, o: { title: string | Run[]; over?: string; fields: Field[]; skin: Skin; dimmed?: string; foot?: string }): Node {
  const s = o.skin, size = s.size ?? 13, t: Type = { size: size - .5, font: s.font, color: s.ink ?? '#1f2328' }, cols = Math.max(1, ...o.fields.map(f => f.cells.length)), cells = o.fields.map(f => Array.from({ length: cols }, (_, i) => flow(f.cells[i] ?? '', { ...t, b: i === 0 && f.key }, 300))), wide = Array.from({ length: cols }, (_, i) => Math.max(0, ...cells.map(c => extent(c[i]).w))), title = flow(o.title, { size, b: true, font: s.font }, 420), over = o.over ? flow(o.over, { size: size - 1.5 }) : [], th = extent(title).h + extent(over).h + 16, foot = o.foot ? flow(o.foot, { ...t, size: size - 1.5 }, 320) : [];
  const gaps = wide.map(x => x ? 18 : 0), body = wide.reduce((a, x, i) => a + x + (i < cols - 1 ? gaps[i] : 0), 24), w = Math.max(110, body, extent(title).w + 28, foot.length ? extent(foot).w + 24 : 0), hs = cells.map(c => Math.max(...c.map(l => extent(l).h)) + 9); n.w = w; n.top = th; n.rows = o.fields.length ? o.fields.map((f, i) => ({ id: f.id, h: Math.round(hs[i]) })) : undefined; const fh = foot.length ? extent(foot).h + 12 : 0; if (fh && n.rows) n.rows.push({ h: fh }); n.h = Math.round(th) + (n.rows ? n.rows.reduce((a, r) => a + r.h, 0) : fh);
  n.draw = (k, b) => {
    const r = s.r ?? 6, head = s.head ?? s.fill, id = `t${k.defs.length}`; k.defs.push(`<clipPath id="${id}"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${r}"/></clipPath>`); k.shape('round', b, { fill: s.fill, r }); k.add(`<g clip-path="url(#${id})">`); k.shape('rect', { ...b, h: Math.round(th) }, { fill: head }); let y = b.y + Math.round(th);
    const inked = s.zebra ?? mix(s.fill, '#000000', .025); o.fields.forEach((_, i) => { const h = Math.round(hs[i]); if (i % 2) k.shape('rect', { x: b.x, y, w: b.w, h }, { fill: inked }); y += h; }); k.add('</g>'); y = b.y + Math.round(th); if (o.fields.length || foot.length) k.line(b.x, y, b.x + b.w, y, s.stroke, .8);
    if (over.length) k.text(over, { x: b.x, y: b.y + 7, w: b.w, h: 0 }, { size: size - 1.5, color: on(head) }, 'c', 't'); k.text(title, { x: b.x, y: b.y + 8 + extent(over).h, w: b.w, h: 0 }, { size, b: true, font: s.font, color: on(head) }, 'c', 't');
    o.fields.forEach((f, i) => { let x = b.x + 12; const h = Math.round(hs[i]); cells[i].forEach((c, j) => { const last = j === cols - 1 && j > 0 && cols <= 2; k.text(c, last ? { x: b.x, y, w: b.w - 12, h } : { x, y, w: 0, h }, { ...t, b: j === 0 && f.key, color: j ? o.dimmed ?? '#6b727b' : f.dim ? '#8a9099' : t.color }, last ? 'r' : 'l'); x += wide[j] + gaps[j]; }); y += h; });
    if (foot.length) k.text(foot, { x: b.x + 12, y: y + 6, w: 0, h: 0 }, { ...t, size: size - 1.5, color: '#6b727b' }, 'l', 't'); k.shape('round', b, { stroke: s.stroke, width: s.width ?? 1.1, r });
  }; return n;
}
/** The C4 model's own colours. */
export const C4: Record<string, string> = { person: '#08427b', system: '#1168bd', container: '#438dd5', component: '#85bbf0', external: '#8a8a8a', node: '#ffffff' };
export function c4box(n: Node, o: { kind: string; name: string; what?: string; text?: string; fill?: string; ink?: string; stroke?: string; shape?: Node['shape']; size?: number }): Node {
  const fill = o.fill ?? C4[o.kind] ?? C4.system, ink = o.ink ?? on(fill), z = o.size ?? 15; n.shape ??= o.shape ?? (o.kind === 'person' ? 'person' : 'round'); n.look = { fill, stroke: o.stroke ?? mix(fill, '#000000', .22), width: 1.2, r: 8, ...n.look }; n.type = { color: ink, ...n.type }; n.wrap = 210; n.pad = [18, 16]; n.min = [170, 84];
  n.label = [{ t: o.name, b: true, size: z }, ...(o.what ? [{ t: `\n[${o.what}]`, size: 11 }] : []), ...(o.text ? [{ t: '\n ', size: 6 }, { t: `\n${o.text}`, size: 12 }] : [])]; return n;
}
