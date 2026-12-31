// Boxes and lines that carry no positions of their own: Graphviz decides where they go, this file decides how they look.
import { Ink, SANS, cubic, extent, flow, num, on, type Box, type Head, type Line, type Look, type Pt, type Run, type Shape, type Type } from './ink.ts';

export interface Row { id?: string; h: number }
export interface Node { id: string; label?: string | Run[]; shape?: Shape; look?: Look; type?: Partial<Type>; group?: string; w?: number; h?: number; min?: [number, number]; rows?: Row[]; top?: number; x?: number; y?: number; draw?: (k: Ink, n: Box & Node) => void; caption?: string | Run[]; pad?: [number, number]; wrap?: number; lines?: Line[] }
export interface Edge { from: string; to: string; label?: string | Run[]; look?: Look; type?: Partial<Type>; head?: Head; tail?: Head; near?: string; far?: string; fromRow?: string; toRow?: string; loose?: boolean; len?: number; points?: Pt[]; at?: Pt; nearAt?: Pt; farAt?: Pt; lines?: Line[]; same?: boolean; hidden?: boolean }
export interface Group { id: string; label?: string | Run[]; parent?: string; look?: Look; type?: Partial<Type>; draw?: (k: Ink, b: Box, g: Group) => void; x?: number; y?: number; w?: number; h?: number; lines?: Line[]; shape?: Shape; align?: 'l' | 'c' }
export interface Graph { dir?: 'TB' | 'LR' | 'BT' | 'RL'; nodes: Map<string, Node>; edges: Edge[]; groups: Map<string, Group>; gap?: [number, number]; type?: Partial<Type>; look?: Look; line?: Look; ortho?: boolean; straight?: boolean; back?: string; ranks?: string[][]; note?: string }
export const graph = (dir?: Graph['dir']): Graph => ({ dir, nodes: new Map(), edges: [], groups: new Map() });

type Format = 'json' | 'svg'; type Viz = { layout(dot: string, format: Format, engine: string): string };
let viz: Promise<Viz> | undefined;
/** Graphviz, started afresh whenever a graph brings it down: once out of memory it stays broken. */
export async function graphviz(): Promise<Viz> { const { Graphviz } = await import('@hpcc-js/wasm-graphviz'), g = await (viz ??= Graphviz.load() as unknown as Promise<Viz>); return { layout(d, f, e) { try { return g.layout(d, f, e); } catch (x) { if (/memory|unreachable|table index|null function/i.test(String((x as Error).message))) { viz = undefined; Graphviz.unload(); throw new Error('Graphviz gave up on this graph'); } throw x; } } }; }

// An edge can only be told to keep room for text, so it gets a line of n's of the right height and length.
const room = (w: number, h: number) => { const fs = Math.max(4, h / 1.2); return `"${'n'.repeat(Math.min(400, Math.max(1, Math.round(w / fs / .5))))}",fontsize=${num(fs)}`; };
const CLIP: Partial<Record<Shape, string>> = { circle: 'ellipse', ellipse: 'ellipse', double: 'ellipse', dot: 'ellipse', bull: 'ellipse', interface: 'ellipse', diamond: 'diamond', hexagon: 'hexagon', triangle: 'triangle' };
export const NODE: Type = { size: 13 }, EDGE: Type = { size: 11.5, color: '#4b5158' };

/** The size a label asks for in each shape. */
export function measure(n: Node, base: Type) {
  const t = { ...base, ...n.type }; n.lines ??= flow(n.label ?? '', t, n.wrap ?? 260); const e = extent(n.lines), [px, py] = n.pad ?? [16, 10]; let w = e.w + 2 * px, h = e.h + 2 * py;
  switch (n.shape) { case 'diamond': w = e.w * 1.35 + 44; h = e.h * 1.5 + 34; break; case 'circle': case 'double': w = h = Math.max(e.w + 20, e.h + 20, 34) * (n.shape === 'double' ? 1.12 : 1); break; case 'ellipse': w = e.w * 1.22 + 32; h = e.h * 1.3 + 18; break; case 'hexagon': case 'lean': case 'leanback': case 'trapezoid': case 'invtrapezoid': case 'step': case 'display': w += 26; break; case 'cylinder': h += 20; w += 4; break; case 'queue': w += 18; break; case 'cloud': w = e.w * 1.3 + 44; h = e.h * 1.5 + 36; break; case 'subroutine': case 'flag': w += 16; break; case 'document': case 'documents': h += 14; break; case 'component': case 'artifact': w += 20; break; case 'folder': case 'cube': h += 12; break; case 'triangle': case 'invtriangle': w = e.w * 1.7 + 40; h = e.h * 2 + 30; break; case 'dot': w = h = 14; break; case 'bull': w = h = 20; break; case 'actor': w = 34; h = 52; break; case 'person': h += 44; w = Math.max(w, 90); break; case 'star': w = h = Math.max(e.w, e.h) * 2 + 30; break; }
  n.w ??= Math.max(w, n.min?.[0] ?? 0); n.h ??= Math.max(h, n.min?.[1] ?? 0);
}

export async function layout(g: Graph): Promise<void> {
  const gv = await graphviz(), base = { ...NODE, ...g.type }, nodes = [...g.nodes.values()], groups = [...g.groups.values()], idx = new Map(nodes.map((n, i) => [n.id, i])), gidx = new Map(groups.map((n, i) => [n.id, i])), inch = (v: number) => num(Math.round(v / 72 * 1e4) / 1e4 * 100 / 100) && String(Math.round(v / 72 * 1e4) / 1e4);
  if (!nodes.length && !groups.length) throw new Error('no boxes in this diagram'); if (nodes.length > 6000 || g.edges.length > 20000) throw new Error('too large to lay out');
  const inside = new Map<string, Node[]>(), kids = new Map<string, Group[]>(), roots: Group[] = [], up = (id?: string) => { const seen = new Set<string>(); while (id && g.groups.has(id) && !seen.has(id)) { seen.add(id); id = g.groups.get(id)!.parent; } return seen; };
  for (const n of nodes) { measure(n, base); if (n.group && g.groups.has(n.group)) inside.set(n.group, [...inside.get(n.group) ?? [], n]); } for (const c of groups) { if (c.parent && g.groups.has(c.parent) && c.parent !== c.id && !up(c.parent).has(c.id)) kids.set(c.parent, [...kids.get(c.parent) ?? [], c]); else roots.push(c); c.lines = flow(c.label ?? '', { ...base, size: base.size - .5, ...c.type }, 420); }
  const big = nodes.length > 350 || g.edges.length > 700, [ns, rs] = g.gap ?? [34, 46], dir = g.dir ?? 'TB';
  const nodeText = (n: Node) => {
    const i = idx.get(n.id)!, extra = n.caption ? extent(flow(n.caption, { ...base, size: base.size - 1 }, 160)) : null, w = Math.max(n.w!, extra?.w ?? 0), h = n.h! + (extra ? extra.h + 6 : 0);
    if (n.rows?.length) { let html = ''; if (n.top) html += `<TR><TD PORT="t" FIXEDSIZE="TRUE" WIDTH="${Math.round(n.w!)}" HEIGHT="${Math.round(n.top)}"></TD></TR>`; n.rows.forEach((r, j) => { html += `<TR><TD PORT="r${j}" FIXEDSIZE="TRUE" WIDTH="${Math.round(n.w!)}" HEIGHT="${Math.max(1, Math.round(r.h))}"></TD></TR>`; }); return `n${i}[shape=plain,fixedsize=false,label=<<TABLE BORDER="0" CELLBORDER="0" CELLSPACING="0" CELLPADDING="0">${html}</TABLE>>];`; }
    return `n${i}[shape=${extra ? 'box' : CLIP[n.shape ?? 'rect'] ?? 'box'},width=${inch(w)},height=${inch(h)}];`;
  };
  const empty = new Set<Group>(), cluster = (c: Group, d = 0): string => {
    const own = inside.get(c.id) ?? [], sub = d < 40 ? kids.get(c.id) ?? [] : [], e = extent(c.lines!); let s = `subgraph cluster_${gidx.get(c.id)}{${c.label ? `label=${room(e.w + 20, e.h + 6).replace(',', ';')};labelloc=t;labeljust=${c.align === 'l' ? 'l' : 'c'};` : 'label="";'}margin=16;`;
    if (!own.length && !sub.length) { empty.add(c); s += `g${gidx.get(c.id)}[shape=box,width=${inch(Math.max(60, e.w))},height=.3];`; } return `${s}${own.map(nodeText).join('')}${sub.map(k => cluster(k, d + 1)).join('')}}\n`;
  };
  const rep = (id: string, seen = new Set<string>()): string | null => { if (idx.has(id)) return `n${idx.get(id)}`; if (!g.groups.has(id) || seen.has(id)) return null; seen.add(id); if (inside.get(id)?.length) { const l = inside.get(id)!; return `n${idx.get(l[l.length >> 1].id)}`; } for (const k of kids.get(id) ?? []) { const r = rep(k.id, seen); if (r) return r; } return `g${gidx.get(id)}`; };
  let s = `digraph{compound=true;rankdir=${dir};nodesep=${inch(ns)};ranksep=${inch(rs)};forcelabels=false;outputorder=nodesfirst;${big ? 'nslimit=1;nslimit1=1;mclimit=.3;' : ''}splines=${nodes.length > 1500 || g.edges.length > 1800 || g.straight ? 'line' : g.ortho && !big ? 'ortho' : g.edges.length > 1200 ? 'polyline' : 'spline'};node[fixedsize=true,label=""];edge[dir=none];`;
  s += roots.map(c => cluster(c)).join(''); for (const n of nodes) if (!n.group || !g.groups.has(n.group)) s += nodeText(n); for (const r of g.ranks ?? []) { const l = r.filter(x => idx.has(x)); if (l.length > 1) s += `{rank=same;${l.map(x => `n${idx.get(x)}`).join(';')}}`; }
  g.edges.forEach((e, i) => {
    const a = rep(e.from), b = rep(e.to); if (!a || !b) return; const at: string[] = [`id="e${i}"`], ga = g.groups.has(e.from) && !idx.has(e.from), gb = g.groups.has(e.to) && !idx.has(e.to), an = g.nodes.get(e.from), bn = g.nodes.get(e.to);
    if (ga && !up(gb ? e.to : bn?.group).has(e.from)) at.push(`ltail=cluster_${gidx.get(e.from)}`); if (gb && !up(ga ? e.from : an?.group).has(e.to)) at.push(`lhead=cluster_${gidx.get(e.to)}`);
    if (e.label && e.label.length) { e.lines = flow(e.label, { ...EDGE, ...g.type && { font: g.type.font }, ...e.type }, 200); const x = extent(e.lines); at.push(`${g.ortho && !big ? 'xlabel' : 'label'}=${room(x.w + 12, x.h + 6)}`); }
    const end = (t: string) => room(t.length * 6.5 + 8, 15).replace(',fontsize', ',labelfontsize'); if (e.near) at.push(`taillabel=${end(e.near)}`); if (e.far) at.push(`headlabel=${end(e.far)}`); if (e.near || e.far) at.push('labeldistance=1.7,labelangle=28'); if (e.loose) at.push('constraint=false'); if (e.len) at.push(`minlen=${Math.min(12, e.len)}`); if (e.hidden) at.push('style=invis');
    const port = (n: Node | undefined, r?: string) => { if (!n?.rows || r === undefined) return ''; const j = n.rows.findIndex(x => x.id === r); return j < 0 ? '' : `:r${j}`; }; s += `${a}${port(an, e.fromRow)}->${b}${port(bn, e.toRow)}[${at.join(',')}];\n`;
  });
  const j = JSON.parse(gv.layout(`${s}}`, 'json', 'dot')) as { bb: string; objects?: { name: string; pos?: string; bb?: string; lp?: string }[]; edges?: { id?: string; pos?: string; lp?: string; xlp?: string; head_lp?: string; tail_lp?: string }[] }, H = +j.bb.split(',')[3], pt = (t: string): Pt => { const [x, y] = t.split(',').map(Number); return [x, H - y]; };
  for (const o of j.objects ?? []) {
    const m = /^(n|cluster_|g)(\d+)$/.exec(o.name); if (!m) continue; if (m[1] === 'cluster_') { const c = groups[+m[2]]; if (!c || !o.bb) continue; const [x0, y0, x1, y1] = o.bb.split(',').map(Number); c.x = x0; c.y = H - y1; c.w = x1 - x0; c.h = y1 - y0; }
    else if (m[1] === 'n' && o.pos) { const n = nodes[+m[2]], [x, y] = pt(o.pos), cap = n.caption ? extent(flow(n.caption, { ...base, size: base.size - 1 }, 160)).h + 6 : 0; n.x = x - n.w! / 2; n.y = y - (n.h! + cap) / 2; }
  }
  for (const e of j.edges ?? []) { const t = g.edges[+(e.id ?? '').slice(1)]; if (!t) continue; if (e.pos) t.points = e.pos.split(';')[0].trim().split(/\s+/).filter(p => !/^[es],/.test(p)).map(pt); const l = e.lp ?? e.xlp; if (l) t.at = pt(l); if (e.tail_lp) t.nearAt = pt(e.tail_lp); if (e.head_lp) t.farAt = pt(e.head_lp); }
}

/** Draws what layout() placed. */
export function paint(g: Graph, k = new Ink()): Ink {
  const base = { ...NODE, ...g.type }, back = g.back ?? '#fff', depth = (c: Group) => { let d = 0, p = c.parent; while (p && g.groups.has(p) && d < 40) { d++; p = g.groups.get(p)!.parent; } return d; };
  for (const c of [...g.groups.values()].sort((a, b) => depth(a) - depth(b))) {
    if (c.w === undefined) continue; const b = c as Box; if (c.draw) { c.draw(k, b, c); continue; } k.shape(c.shape ?? 'round', b, { fill: '#f7f8fa', stroke: '#d5d9df', r: 8, ...c.look });
    if (c.label) k.text(c.lines!, { x: b.x + 14, y: b.y + 8, w: b.w - 28, h: 0 }, { ...base, size: base.size - .5, color: '#4b5158', ...c.type }, c.align === 'l' ? 'l' : 'c', 't');
  }
  for (const e of g.edges) {
    if (!e.points || e.hidden) continue; const l = { stroke: '#5b626b', width: 1.3, ...g.line, ...e.look }; k.wire(e.points, { stroke: l.stroke, width: l.width, dash: l.dash, opacity: l.opacity, head: e.head ?? 'none', tail: e.tail ?? 'none', curved: !g.straight, back });
  }
  for (const n of g.nodes.values()) {
    if (n.x === undefined) continue; const b = n as Box & Node; if (n.draw) { n.draw(k, b); continue; } const l = { fill: '#fff', stroke: '#8a929c', width: 1.2, ...g.look, ...n.look }, s = n.shape ?? 'round'; k.shape(s, b, l);
    const t = { ...base, color: on(l.fill ?? '#fff'), ...n.type }, y = s === 'cylinder' ? 9 : s === 'folder' ? 6 : s === 'person' ? Math.min(b.w * .24, b.h * .22) * 1.62 : s === 'cube' ? 6 : s === 'document' ? -5 : s === 'triangle' ? b.h * .16 : 0;
    if (s === 'actor' || s === 'dot') { if (n.lines?.some(q => q.runs.length)) k.text(n.lines, { x: b.x, y: b.y + b.h + 4, w: b.w, h: 0 }, t, 'c', 't'); } else if (s === 'note') k.text(n.lines ?? '', { x: b.x + (n.pad?.[0] ?? 16) - 4, y: b.y, w: b.w, h: b.h }, t, 'l'); else k.text(n.lines ?? '', { x: b.x, y: b.y + y, w: b.w, h: b.h - Math.max(0, y) * (s === 'person' ? 1 : 0) }, t);
    if (n.caption) k.text(n.caption, { x: b.x, y: b.y + b.h + 5, w: b.w, h: 0 }, { ...base, size: base.size - 1, color: '#4b5158' }, 'c', 't', 160);
  }
  for (const e of g.edges) {
    if (!e.points || e.hidden) continue; const t = { ...EDGE, ...on(back) === '#fff' && { color: '#ccc' }, ...g.type && { font: g.type.font }, ...e.type };
    if (e.lines && e.at) k.text(e.lines, { x: e.at[0], y: e.at[1], w: 0, h: 0 }, t); if (e.near && e.nearAt) k.text(e.near, { x: e.nearAt[0], y: e.nearAt[1], w: 0, h: 0 }, t); if (e.far && e.farAt) k.text(e.far, { x: e.farAt[0], y: e.farAt[1], w: 0, h: 0 }, t);
  }
  return k;
}
export async function draw(g: Graph, o: { name?: string; pad?: number; title?: string | Run[] } = {}) {
  await layout(g); const k = paint(g); if (o.title?.length) { const f = flow(o.title, { size: 17, b: true }, Math.max(320, k.x1 - k.x0)), h = extent(f).h; k.text(f, { x: (k.x0 + k.x1) / 2, y: k.y0 - 22 - h, w: 0, h: 0 }, { size: 17, b: true, font: g.type?.font ?? SANS }, 'c', 't'); } return k.page({ pad: o.pad, back: g.back, name: o.name });
}

/* Networks: many dots, positions from the file when it has them. */
export interface Dot { id: string; label?: string; x?: number; y?: number; r?: number; color?: string; shape?: Shape; group?: string | number }
export interface Tie { from: string; to: string; w?: number; color?: string; label?: string; arrow?: boolean }
const HUES = ['#4c7ef3', '#f2994a', '#27ae7a', '#eb5e6a', '#9b6bdf', '#23b0c8', '#e0b423', '#d667b0', '#7a8f3c', '#8a6d5b', '#5b6b8c', '#3f9e4d'];
export async function network(dots: Dot[], ties: Tie[], o: { back?: string; bend?: boolean; name?: string; flip?: boolean } = {}) {
  if (!dots.length) throw new Error('no points in this network'); if (dots.length > 60000 || ties.length > 250000) throw new Error('too large to draw'); const at = new Map(dots.map(d => [d.id, d])), deg = new Map<string, number>(); ties = ties.filter(t => at.has(t.from) && at.has(t.to)); for (const t of ties) { deg.set(t.from, (deg.get(t.from) ?? 0) + 1); deg.set(t.to, (deg.get(t.to) ?? 0) + 1); }
  const placed = dots.filter(d => Number.isFinite(d.x) && Number.isFinite(d.y)), spread = new Set(placed.map(d => `${d.x} ${d.y}`)).size; let made = false;
  if (placed.length < dots.length || spread < Math.min(3, dots.length)) {
    made = true; if (dots.length > 20000) throw new Error('too large to lay out');
    // Points nobody is tied to stand in rows below; the layout would only waste time on them.
    const tied = dots.filter(d => deg.has(d.id)), alone = dots.filter(d => !deg.has(d.id)), id = new Map(tied.map((d, i) => [d.id, i])), small = tied.length <= 60;
    if (tied.length) { const gv = await graphviz(), s = `graph{overlap=${tied.length > 1200 ? 'true' : 'prism'};${small ? 'mode=sgd;' : ''}outputorder=nodesfirst;node[shape=circle,fixedsize=true,width=${small ? 1 : .5},label=""];${tied.map((_, i) => `${i};`).join('')}${ties.filter(t => t.from !== t.to).map(t => `${id.get(t.from)}--${id.get(t.to)};`).join('')}}`, j = JSON.parse(gv.layout(s, 'json', small ? 'neato' : 'sfdp')) as { objects: { name: string; pos: string }[] }; for (const p of j.objects) { const d = tied[+p.name], [x, y] = p.pos.split(',').map(Number); if (d) { d.x = x; d.y = -y; } } }
    if (alone.length) { let l = 0, r = 0, b = 0; for (const d of tied) { l = Math.min(l, d.x!); r = Math.max(r, d.x!); b = Math.max(b, d.y!); } const step = small ? 90 : 40, row = Math.max(Math.ceil(Math.sqrt(alone.length)), Math.floor((r - l) / step)); alone.forEach((d, i) => { d.x = l + i % row * step; d.y = b + step * (1.5 + Math.floor(i / row)); }); }
  }
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const d of dots) { if (o.flip && !made) d.y = -d.y!; x0 = Math.min(x0, d.x!); x1 = Math.max(x1, d.x!); y0 = Math.min(y0, d.y!); y1 = Math.max(y1, d.y!); }
  const span = Math.max(x1 - x0, y1 - y0) || 1, want = Math.min(4200, Math.max(420, 130 * Math.sqrt(dots.length))), z = want / span, sizes = dots.map(d => d.r ?? 0).filter(r => r > 0), most = sizes.reduce((a, b) => Math.max(a, b), 0), top = [...deg.values()].reduce((a, b) => Math.max(a, b), 1), own = sizes.length === dots.length && most > 0, cell = want / Math.sqrt(dots.length);
  const ink = own ? sizes.reduce((a, r) => a + r * r * z * z * 3.14, 0) / ((x1 - x0) * (y1 - y0) * z * z || 1) : 0, calm = ink > .22 ? Math.sqrt(.22 / ink) : 1, radius = (d: Dot) => own && !made ? Math.max(1.5, d.r! * z * calm) : own ? 3 + 9 * Math.sqrt(d.r! / most) : (dots.length < 80 ? 7 : 4) + Math.min(15, cell * .16) * Math.sqrt((deg.get(d.id) ?? 0) / top), cap = own ? cell * 1.1 : Infinity, hue = new Map<string | number, string>(); const k = new Ink(), back = o.back ?? '#fff', dim = on(back) === '#fff', X = (d: Dot) => (d.x! - x0) * z, Y = (d: Dot) => (d.y! - y0) * z;
  const shade = (d: Dot) => { if (d.color) return d.color; if (d.group === undefined || d.group === '') return '#4c7ef3'; let c = hue.get(d.group); if (!c) hue.set(d.group, c = HUES[hue.size % HUES.length]); return c; }, R = new Map(dots.map(d => [d.id, Math.min(radius(d), cap)])); dots.forEach(shade); const heavy = ties.reduce((a, t) => Math.max(a, t.w ?? 0), 0), light = ties.length > 2000 ? .16 : ties.length > 400 ? .3 : .5;
  for (const t of ties) {
    const a = at.get(t.from)!, b = at.get(t.to)!, ra = R.get(a.id)!, rb = R.get(b.id)!, w = heavy > 0 ? .7 + 2.6 * Math.sqrt(Math.max(0, t.w ?? 0) / heavy) : dots.length < 80 ? 1.4 : .9, c = t.color ?? (dots.length > 60 || !a.group ? shade(a) : '#8c95a1'), ax = X(a), ay = Y(a), bx = X(b), by = Y(b), l = Math.hypot(bx - ax, by - ay);
    if (a === b) { k.out.push(`<circle cx="${num(ax)}" cy="${num(ay - ra - 5)}" r="7" fill="none" stroke="${c}" stroke-width="${num(w)}" opacity="${light}"/>`); continue; } if (l < 1) continue; const ux = (bx - ax) / l, uy = (by - ay) / l, end = rb + (t.arrow ? 1.5 : 0), q: Pt[] = o.bend ? [[ax, ay], [ax + (bx - ax) / 3 - uy * l * .13, ay + (by - ay) / 3 + ux * l * .13], [ax + (bx - ax) * 2 / 3 - uy * l * .13, ay + (by - ay) * 2 / 3 + ux * l * .13], [bx, by]] : [[ax + ux * ra, ay + uy * ra], [bx - ux * end, by - uy * end]];
    if (t.arrow && l > ra + rb + 6 && ties.length < 6000 && !o.bend) k.wire(q, { stroke: c, width: w, head: 'arrow', opacity: Math.min(1, light + .2), scale: dots.length < 80 ? 1 : .65 }); else k.out.push(`<path d="M${num(q[0][0])} ${num(q[0][1])}${o.bend ? `C${q.slice(1).map(p => `${num(p[0])} ${num(p[1])}`).join(' ')}` : `L${num(q[1][0])} ${num(q[1][1])}`}" fill="none" stroke="${c}" stroke-width="${num(w)}" opacity="${light}"/>`);
    if (t.label && ties.length < 120) k.text(t.label, { x: (ax + bx) / 2, y: (ay + by) / 2 - 7, w: 0, h: 0 }, { size: 10.5, color: dim ? '#aab' : '#6b727b', halo: o.back ?? '#ffffff' });
  }
  for (const d of [...dots].sort((a, b) => R.get(b.id)! - R.get(a.id)!)) { const r = R.get(d.id)!, x = X(d), y = Y(d); k.shape(d.shape ?? 'circle', { x: x - r, y: y - r, w: 2 * r, h: 2 * r }, { fill: shade(d), stroke: back, width: Math.min(1.5, r * .2) }); }
  // The largest speak first; a name that would cover another is left out until there is room.
  const taken: Box[] = [], hits = (b: Box) => taken.some(t => t.x < b.x + b.w && t.x + t.w > b.x && t.y < b.y + b.h && t.y + t.h > b.y); let said = 0;
  for (const d of [...dots].sort((a, b) => R.get(b.id)! - R.get(a.id)! || (deg.get(b.id) ?? 0) - (deg.get(a.id) ?? 0))) { if (!d.label || said > 900) continue; const r = R.get(d.id)!, size = dots.length < 80 ? 12.5 : Math.max(8, Math.min(24, 7 + r * .55)), text = d.label.length > 48 ? `${d.label.slice(0, 46)}\u2026` : d.label, e = extent(flow(text, { size })), b = { x: X(d) - e.w / 2, y: Y(d) + r + 2, w: e.w, h: e.h }; if (hits(b)) continue; taken.push(b); said++; k.text(text, b, { size, color: dim ? '#e6e8eb' : '#2a2f36', halo: o.back ?? '#ffffff' }); }
  return k.page({ back, pad: 40, name: o.name });
}
export { cubic };
