// gEDA PCB and pcb-rnd's older layout files.
import type { Input, Opened } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';
import { arc, Ink, ngon, oval, place, rad, rect, rings, type Pt } from './ink.ts';
import { show, type Hole, type Pcb } from './board.ts';

interface Node { tag: string; a: string[]; s: string[]; n: number[]; kids: Node[] }
/** Name[numbers "words"] ( children ), where round brackets count in thousandths and square ones in hundreds of those. */
function read(t: string): Node[] {
  const root: Node[] = [], stack: Node[][] = [root]; let i = 0, last: Node | null = null; const n = t.length;
  while (i < n) {
    const c = t[i]; if (c <= ' ') { i++; continue; } if (c === '#') { while (i < n && t[i] !== '\n') i++; continue; }
    if (c === ')') { if (stack.length > 1) stack.pop(); last = null; i++; continue; }
    if (c === '(' && last) { if (stack.length > 60) throw new Error('This file is nested too deeply.'); stack.push(last.kids); last = null; i++; continue; }
    let tag = ''; while (i < n && /[\w%]/.test(t[i])) tag += t[i++]; while (i < n && t[i] <= ' ') i++; const open = t[i]; if (open !== '[' && open !== '(') { if (!tag) i++; continue; }
    const shut = open === '[' ? ']' : ')', unit = open === '[' ? .000254 : .0254, a: string[] = [], s: string[] = [], v: number[] = []; i++;
    while (i < n && t[i] !== shut) {
      const q = t[i]; if (q <= ' ' || q === ',') { i++; continue; } if (q === '"' || q === "'") { let w = ''; i++; while (i < n && t[i] !== q) { if (t[i] === '\\') i++; w += t[i++] ?? ''; } i++; s.push(w); a.push(w); continue; }
      let w = ''; while (i < n && t[i] > ' ' && t[i] !== shut) w += t[i++]; a.push(w); if (/^0x/i.test(w)) { s.push(w); continue; } const m = /^(-?[\d.]+(?:e-?\d+)?)(mm|mil|um|nm|cmil|in|dmm)?$/i.exec(w); if (m) v.push(+m[1] * ({ mm: 1, mil: .0254, um: .001, nm: 1e-6, cmil: .000254, in: 25.4, dmm: .01 }[(m[2] ?? '').toLowerCase()] ?? unit));
    } i++; stack[stack.length - 1].push(last = { tag, a, s, n: v, kids: [] });
  }
  return root;
}
const has = (s: string | undefined, f: string) => { if (!s) return false; if (/^0x/i.test(s)) { const b = { square: 0x100, onsolder: 0x80, hole: 8, octagon: 0x800, hidename: 0x10, clearline: 0x20, clearpoly: 0x10 }[f] ?? 0; return !!(parseInt(s, 16) & b); } return s.split(/[,(]/).includes(f); };
export function gedaPcb({ bytes }: Input): Opened {
  const list = read(decodeText(bytes)); const head = list.find(k => k.tag === 'PCB'); if (!head) throw new Error('This is not a gEDA circuit board.');
  const layers = list.filter(k => k.tag === 'Layer'), groups = (list.find(k => k.tag === 'Groups')?.s[0] ?? '1,c:2,s').split(':').map(g => g.split(',')), nCu = Math.max(1, layers.length - 2), named = (k: Node) => k.s[0] ?? '';
  const isEdge = (k: Node) => /outline|route|^edge/i.test(named(k)), inGroup = (no: number) => groups.find(g => g.includes(String(no))), top = groups.find(g => g.includes('c')), bottom = groups.find(g => g.includes('s'));
  const seen = new Map<string[], Node[]>(); const edges: Pt[][] = []; for (const l of layers) { const no = +l.a[0]; if (no > nCu) continue; const g = inGroup(no); if (isEdge(l) || !g) { if (isEdge(l)) for (const k of l.kids) { const p = stroke(k); if (p) edges.push(p); } continue; } seen.set(g, [...seen.get(g) ?? [], l]); }
  const order = [top, ...groups.filter(g => g !== top && g !== bottom && seen.get(g)?.some(l => l.kids.length)), bottom].filter((g): g is string[] => !!g), index = new Map(layers.map(l => [l, +l.a[0] - 1]));
  function stroke(k: Node): Pt[] | null { const v = k.n; if (k.tag === 'Line' || k.tag === 'ElementLine') return [[v[0], v[1]], [v[2], v[3]]]; if (k.tag === 'Arc' || k.tag === 'ElementArc') { const at = k.tag === 'Arc' ? 6 : 4, raw = k.a.map(parseFloat); return arc(0, 0, 1, Math.PI - rad(raw[at]), -rad(raw[at + 1])).map(q => [v[0] + q[0] * v[2], v[1] + q[1] * v[3]] as Pt); } return null; }
  type Spot = { x: number; y: number; w: number; clear: number; mask: number; form: string; flags: string; via: boolean }; const spots: Spot[] = [], flats: { a: Pt; b: Pt; w: number; clear: number; mask: number; square: boolean; back: boolean }[] = [], holes: Hole[] = [], silk: [Ink, Ink] = [new Ink(), new Ink()], mask: [Ink, Ink] = [new Ink(), new Ink()]; let parts = 0;
  const spot = (k: Node, ox: number, oy: number, via: boolean) => { const v = k.n, old = v.length < 6, f = k.s[k.s.length - 1], x = v[0] + ox, y = v[1] + oy, d = (via || !old ? v[5] : v[3]) || (old ? v[3] : 0) || 0, nude = has(f, 'hole'); if (!nude) spots.push({ x, y, w: v[2], clear: old ? 0 : v[3], mask: old ? via ? 0 : v[2] + .15 : v[4], form: has(f, 'square') ? 'square' : has(f, 'octagon') ? 'octagon' : 'round', flags: f ?? '', via }); if (d > 0) holes.push({ x, y, d, plated: !nude, tented: !nude && via && !(v[4] > d) }); };
  const words = (ink: Ink, x: number, y: number, dir: number, scale: number, s: string, back: boolean) => { const h = 50 * .0254 * scale / 100, d = place([[0, h * .1]], 0, 0, dir * 90)[0]; ink.words(s, x + d[0], y + (back ? -d[1] : d[1]), { w: h * .9, h, pen: Math.max(.15, h * .16), deg: back ? -dir * 90 : dir * 90, hj: -1, vj: -1, mirror: back }); };
  for (const k of list) if (k.tag === 'Via') spot(k, 0, 0, true); else if (k.tag === 'Element') {
    parts++; const f = k.s[0], back = has(f, 'onsolder'), v = k.n.length > 5 ? k.n : [0, 0, ...k.n], [mx, my, tx, ty] = v, raw = k.a.filter(q => /^-?\d+$/.test(q)).map(Number), ink = silk[back ? 1 : 0], name = k.s[2]; if (name && !has(f, 'hidename')) words(ink, mx + tx, my + ty, raw[raw.length - 2] ?? 0, raw[raw.length - 1] ?? 100, name, back);
    for (const e of k.kids) { const q = e.n; if (e.tag === 'Pin') spot(e, mx, my, false); else if (e.tag === 'Pad') { const old = q.length < 7, g = e.s[e.s.length - 1]; flats.push({ a: [q[0] + mx, q[1] + my], b: [q[2] + mx, q[3] + my], w: q[4], clear: old ? 0 : q[5], mask: old ? q[4] + .15 : q[6], square: has(g, 'square'), back: has(g, 'onsolder') }); } else { const p = stroke(e); if (p) ink.line(p.map(z => [z[0] + mx, z[1] + my] as Pt), q[e.tag === 'ElementLine' ? 4 : q.length - 1] || .2); } }
  }
  const lay = (ink: Ink, s: Spot, w: number) => { if (!(w > 0)) return; if (s.form === 'round') ink.dot(s.x, s.y, w / 2); else ink.fill(place(s.form === 'square' ? rect(w, w) : ngon(w / Math.cos(Math.PI / 8), 8, 22.5), s.x, s.y)); };
  const flat = (ink: Ink, p: (typeof flats)[number], w: number) => { if (!(w > 0)) return; const dx = p.b[0] - p.a[0], dy = p.b[1] - p.a[1], l = Math.hypot(dx, dy); ink.fill(place(p.square ? rect(l + w, w) : oval(l + w, w), (p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2, -Math.atan2(dy, dx) * 180 / Math.PI)); };
  const copper = order.map((g, gi) => {
    const ink = new Ink(), ls = seen.get(g) ?? [], pours = ls.flatMap(l => l.kids.filter(k => k.tag === 'Polygon').map(k => ({ k, l }))), side = gi === 0 ? 0 : gi === order.length - 1 ? 1 : -1, my = flats.filter(p => side === (p.back ? 1 : 0));
    for (const { k } of pours) { const ring = (x: Node[]) => x.filter(q => !q.tag && q.n.length >= 2).map(q => [q.n[0], q.n[1]] as Pt); ink.fill(ring(k.kids), k.kids.filter(h => h.tag === 'Hole').map(h => ring(h.kids))); }
    if (pours.some(p => has(p.k.s[0], 'clearpoly') || p.k.s[0] === undefined)) {
      ink.erase(true); for (const l of ls) for (const k of l.kids) { const p = stroke(k); if (p && has(k.s[k.s.length - 1], 'clearline')) ink.line(p, k.n[4] + (k.n[5] ?? 0)); } for (const s of spots) if (s.clear > 0) lay(ink, s, s.w + s.clear); for (const p of my) if (p.clear > 0) flat(ink, p, p.w + p.clear); ink.erase(false);
      for (const s of spots) { const m = /thermal\(([^)]*)\)/.exec(s.flags); if (!m || !m[1].split(',').some(q => ls.some(l => parseInt(q) === index.get(l)))) continue; const r = (s.w + s.clear) / 2 + .05, solid = m[1].split(',').some(q => /S$/.test(q)); if (solid) lay(ink, s, r * 2); else for (const g of /[+tT]/.test(m[1]) ? [0, 90] : [45, -45]) ink.line(place([[-r, 0], [r, 0]], s.x, s.y, g), Math.max(.2, s.w * .22)); }
    }
    for (const l of ls) for (const k of l.kids) { const p = stroke(k); if (p) ink.line(p, k.n[4] || .1); else if (k.tag === 'Text') { const raw = k.a.filter(q => /^-?\d+$/.test(q)).map(Number); words(ink, k.n[0], k.n[1], raw[raw.length - 2] ?? 0, raw[raw.length - 1] ?? 100, k.s[0] ?? '', has(k.s[1], 'onsolder')); } } for (const s of spots) lay(ink, s, s.w); for (const p of my) flat(ink, p, p.w);
    return { name: gi === 0 ? 'Top copper' : gi === order.length - 1 ? 'Bottom copper' : named(ls[0]) || `Inner copper ${gi}`, ink };
  });
  for (const s of spots) if (s.mask > 0) { lay(mask[0], s, s.mask); lay(mask[1], s, s.mask); } for (const p of flats) flat(mask[p.back ? 1 : 0], p, p.mask);
  layers.slice(-2).forEach((l, i) => { const ink = silk[i ? 0 : 1]; for (const k of l.kids) { const p = stroke(k); if (p) ink.line(p, k.n[4] || .2); else if (k.tag === 'Text') { const raw = k.a.filter(q => /^-?\d+$/.test(q)).map(Number); words(ink, k.n[0], k.n[1], raw[raw.length - 2] ?? 0, raw[raw.length - 1] ?? 100, k.s[0] ?? '', !i); } else if (k.tag === 'Polygon') ink.fill(k.kids.filter(q => !q.tag).map(q => [q.n[0], q.n[1]] as Pt)); } });
  const W = head.n[0], H = head.n[1], p: Pcb = { outline: [], copper, mask, silk, holes, facts: { Title: head.s[0] || undefined, Parts: parts || undefined } };
  if (edges.length) p.outline = rings(edges); if (!p.outline.length && W > 0 && H > 0) p.outline = [[[0, 0], [W, 0], [W, H], [0, H]]]; return show(p);
}
