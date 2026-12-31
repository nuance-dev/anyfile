// Eagle and Fusion boards, schematics and libraries. Version 6 to now is XML; eagle-old.ts turns the older ones into the same tree.
import type { Input, Opened, View } from '../../core/types.ts';
import { decodeText, Xml } from '../../core/bytes.ts';
import { arc, bent, Ink, ngon, oval, place, rad, rect, rings, rrect, type Pt } from './ink.ts';
import { DARK, gallery, show, type Hole, type Pcb, type Tinted } from './board.ts';
import { apply, field, turned, type Turn } from './kicad-sch.ts';
import { Sheet, shelf } from './sheet.ts';
import { old } from './eagle-kind.ts';
import { modern } from './eagle-old.ts';

const A = (x: Xml, k: string, or = 0) => { const v = parseFloat(x.attr[k]); return Number.isFinite(v) ? v : or; };
interface Rot { deg: number; mirror: boolean; spin: boolean }
const rot = (s?: string): Rot => ({ deg: parseFloat(/[\d.]+/.exec(s ?? '')?.[0] ?? '0'), mirror: !!s?.includes('M'), spin: !!s?.includes('S') });
const len = (s: string | undefined, or: number) => { const v = parseFloat(s ?? ''); return !Number.isFinite(v) ? or : /mil/.test(s!) ? v * .0254 : /inch|in$/.test(s!) ? v * 25.4 : /mic|um/.test(s!) ? v / 1000 : v; };
const other = (l: number) => l >= 1 && l <= 16 ? 17 - l : l >= 21 && l <= 42 || l >= 51 && l <= 52 ? (l % 2 ? l + 1 : l - 1) : l;
/** Where a point of a package lands: y up in the file, y down here. */
type Move = (p: Pt) => Pt;
const mover = (x: number, y: number, r: Rot): Move => p => { const a = rad(r.deg), c = Math.cos(a), s = Math.sin(a), px = r.mirror ? -p[0] : p[0]; return [x + px * c - p[1] * s, -(y + px * s + p[1] * c)]; };
const line = (w: Xml): Pt[] => bent([A(w, 'x1'), A(w, 'y1')], [A(w, 'x2'), A(w, 'y2')], rad(A(w, 'curve')));   // counterclockwise with y up is clockwise by the numbers
const poly = (g: Xml): Pt[] => { const v = g.of('vertex'), out: Pt[] = []; v.forEach((a, i) => { const b = v[(i + 1) % v.length]; const p = bent([A(a, 'x'), A(a, 'y')], [A(b, 'x'), A(b, 'y')], rad(A(a, 'curve'))); out.push(...p.slice(0, -1)); }); return out; };
const box = (r: Xml): Pt[] => { const x1 = A(r, 'x1'), y1 = A(r, 'y1'), x2 = A(r, 'x2'), y2 = A(r, 'y2'), cx = (x1 + x2) / 2, cy = (y1 + y2) / 2; return place(rect(x2 - x1, y2 - y1), cx, cy, -rot(r.attr.rot).deg); };
const ALIGN: Record<string, [number, number]> = { 'bottom-left': [-1, 1], 'bottom-center': [0, 1], 'bottom-right': [1, 1], 'center-left': [-1, 0], center: [0, 0], 'center-right': [1, 0], 'top-left': [-1, -1], 'top-center': [0, -1], 'top-right': [1, -1] };

interface Ctx { layer(n: number): Ink; holes: Hole[]; rule(k: string, or: number): number; cut: Pt[][]; labels?: { x: number; y: number; s: string; h: number }[] }
function pads(c: Ctx, k: Xml, m: Move, r: Rot, onto: (l: number) => number) {
  const p = m([A(k, 'x'), A(k, 'y')]), own = rot(k.attr.rot), turnBy = r.mirror ? -own.deg : own.deg, put = (s: Pt[]) => place(s, p[0], p[1], (r.mirror ? -1 : 1) * 0 + r.deg + turnBy), frame = Math.max(c.rule('mlMinStopFrame', .1), 0), bare = k.attr.stop !== 'no';
  if (k.tag === 'smd') { const w = A(k, 'dx'), h = A(k, 'dy'), s = put(rrect(w, h, Math.min(w, h) / 2 * A(k, 'roundness') / 100)), l = onto(A(k, 'layer', 1)); c.layer(l).fill(s); if (bare) c.layer(l === 1 ? 29 : 30).fill(s, [], frame); if (k.attr.cream !== 'no') c.layer(l === 1 ? 31 : 32).fill(s); c.labels?.push({ x: p[0], y: p[1], s: k.attr.name ?? '', h: Math.min(w, h) * .5 }); return; }
  const dr = A(k, 'drill'), via = k.tag === 'via', d = Math.max(A(k, 'diameter'), dr + 2 * Math.min(c.rule(via ? 'rlMaxViaOuter' : 'rlMaxPadTop', .5), Math.max(c.rule(via ? 'rlMinViaOuter' : 'rlMinPadTop', .254), c.rule(via ? 'rvViaOuter' : 'rvPadTop', .25) * dr))), form = k.attr.shape ?? 'round', s = put(form === 'square' ? rect(d, d) : form === 'octagon' ? ngon(d / Math.cos(Math.PI / 8), 8, 22.5) : form === 'long' ? oval(2 * d, d) : form === 'offset' ? oval(2 * d, d).map(q => [q[0] + d / 2, q[1]] as Pt) : ngon(d, 40));
  const ex = /(\d+)-(\d+)/.exec(k.attr.extent ?? '1-16')!, lo = +ex[1], hi = +ex[2]; for (let l = 1; l <= 16; l++) if (l >= lo && l <= hi) c.layer(l).fill(l === 1 || l === 16 || via ? s : put(ngon(d, 32))); const open = bare && (!via || k.attr.alwaysstop === 'yes' || dr > c.rule('mlViaStopLimit', 0)); if (open) { c.layer(29).fill(s, [], frame); c.layer(30).fill(s, [], frame); } c.holes.push({ x: p[0], y: p[1], d: dr, plated: true, tented: !open }); c.labels?.push({ x: p[0], y: p[1], s: k.attr.name ?? '', h: Math.min(d * .4, .8) });
}
function words(ink: Ink, t: Xml, s: string, m: Move, r: Rot) { const h = A(t, 'size', 1), o = rot(t.attr.rot), mirror = o.mirror !== r.mirror, [hj, vj] = ALIGN[t.attr.align ?? 'bottom-left'] ?? [-1, 1], p = m([A(t, 'x'), A(t, 'y')]); let deg = (((r.mirror ? r.deg - o.deg : r.deg + o.deg) % 360) + 360) % 360, a = hj, b = vj; if (!o.spin && !r.spin && deg > 90.1 && deg <= 270.1) { deg -= 180; a = -a; b = -b; } ink.words(s, p[0], p[1], { w: h * .85, h: h * .92, pen: h * A(t, 'ratio', 8) / 100, deg, hj: a, vj: b, mirror, gap: 1.6 }); }
function items(c: Ctx, host: Xml, m: Move, r: Rot, name: (s: string) => string | null, onto = (l: number) => l) {
  for (const k of host.nodes) { const l = onto(A(k, 'layer')); switch (k.tag) {
    case 'wire': { const p = line(k).map(m), w = A(k, 'width'); if (l === 20 || l === 46) { c.cut.push(p); if (l === 46 && w > .2) { c.cut.pop(); for (let i = 0; i + 1 < p.length; i++) c.holes.push({ x: p[i][0], y: p[i][1], d: w, to: p[i + 1] }); } } else c.layer(l).line(p, w || .01); break; }
    case 'circle': { const q = m([A(k, 'x'), A(k, 'y')]), R = A(k, 'radius'), w = A(k, 'width'), p = arc(q[0], q[1], R, 0, 2 * Math.PI); if (l === 20 || l === 46) c.cut.push(p); else if (w === 0) c.layer(l).dot(q[0], q[1], R); else c.layer(l).line(p.slice(0, -1), w, true); break; }
    case 'rectangle': c.layer(l).fill(box(k).map(m)); break;
    case 'polygon': if (l > 16 || host.tag === 'package') { if (k.attr.pour !== 'cutout') c.layer(l).fill(poly(k).map(m), [], A(k, 'width') / 2); } break;
    case 'text': { const s = name(k.kids.join('')); if (s) words(c.layer(l), k, s, m, r); break; }
    case 'hole': { const p = m([A(k, 'x'), A(k, 'y')]), d = A(k, 'drill'); c.holes.push({ x: p[0], y: p[1], d }); c.layer(29).dot(p[0], p[1], d / 2 + .1); c.layer(30).dot(p[0], p[1], d / 2 + .1); break; }
    case 'pad': case 'smd': case 'via': pads(c, k, m, r, onto); break;
  } }
}
const FLAT: Rot = { deg: 0, mirror: false, spin: false };
function maker() { const inks = new Map<number, Ink>(); return { inks, layer: (n: number) => { let i = inks.get(n); if (!i) inks.set(n, i = new Ink()); return i; } }; }

function board(x: Xml, version: string): Opened {
  const b = x.find('board')!, rules = new Map((b.one('designrules')?.of('param') ?? []).map(p => [p.attr.name, p.attr.value])), rule = (k: string, or: number) => len(rules.get(k), or), { inks, layer } = maker(), c: Ctx = { layer, holes: [], rule, cut: [] };
  const libs = b.one('libraries')?.of('library') ?? [], packs = new Map<string, Xml>(); for (const l of libs) for (const p of l.one('packages')?.of('package') ?? []) { packs.set(`${l.attr.name}|${l.attr.urn ?? ''}|${p.attr.name}`, p); if (!packs.has(`${l.attr.name}||${p.attr.name}`)) packs.set(`${l.attr.name}||${p.attr.name}`, p); }
  // Poured copper is not kept in the file, only its outline and its distance to everything else: pour it again. All of one layer goes down first, then gaps are cut, then the rest of the copper goes on top.
  const signals = b.one('signals')?.of('signal') ?? [], elements = b.one('elements')?.of('element') ?? [], net = new Map<string, string>(); for (const s of signals) for (const r of s.of('contactref')) net.set(`${r.attr.element}|${r.attr.pad}`, s.attr.name); let poured = 0;
  const pours = signals.flatMap(s => s.of('polygon').filter(p => p.attr.pour !== 'cutout').map(p => ({ s: s.attr.name, l: A(p, 'layer'), p, rank: A(p, 'rank', 1) }))).sort((a, z) => z.rank - a.rank);
  for (const l of new Set(pours.map(p => p.l))) {
    const ink = layer(l), mine = pours.filter(p => p.l === l), least = rule('mdWireWire', .2), gap = (own: string, i: number) => Math.max(least, i); poured += mine.length; if (mine.length > 60) continue;
    for (const q of mine) {
      ink.erase(true); if (q !== mine[0]) ink.fill(poly(q.p).map(p => [p[0], -p[1]] as Pt), [], A(q.p, 'width') / 2 + gap(q.s, A(q.p, 'isolate'))); ink.erase(false); ink.fill(poly(q.p).map(p => [p[0], -p[1]] as Pt), [], A(q.p, 'width') / 2); ink.erase(true); const g = gap(q.s, A(q.p, 'isolate')); 
      for (const s of signals) if (s.attr.name !== q.s) { for (const w of s.of('wire')) if (A(w, 'layer') === l) ink.line(line(w).map(p => [p[0], -p[1]] as Pt), A(w, 'width') + 2 * g); for (const v of s.of('via')) { const dr = A(v, 'drill'); ink.dot(A(v, 'x'), -A(v, 'y'), Math.max(A(v, 'diameter'), dr + 2 * Math.max(rule('rlMinViaOuter', .2), .25 * dr)) / 2 + g); } }
      const ghost = maker(), gc: Ctx = { ...c, layer: n => n === l ? { fill: (p: Pt[]) => ink.fill(p, [], g), dot: (x: number, y: number, r: number) => ink.dot(x, y, r + g), line: (p: Pt[], w: number, s?: boolean) => ink.line(p, w + 2 * g, s), words: () => {} } as unknown as Ink : ghost.layer(n), holes: [], cut: [] };
      for (const e of elements) { const r = rot(e.attr.rot), p = packs.get(`${e.attr.library}|${e.attr.library_urn ?? ''}|${e.attr.package}`) ?? packs.get(`${e.attr.library}||${e.attr.package}`); if (!p) continue; const m = mover(A(e, 'x'), A(e, 'y'), r), onto = r.mirror ? other : (n: number) => n, foreign = new Xml('package'); foreign.kids = p.nodes.filter(k => k.tag === 'pad' || k.tag === 'smd' ? net.get(`${e.attr.name}|${k.attr.name}`) !== q.s : k.tag !== 'text' && k.tag !== 'hole'); items(gc, foreign, m, r, () => null, onto); for (const h of p.of('hole')) { const at = m([A(h, 'x'), A(h, 'y')]); ink.dot(at[0], at[1], A(h, 'drill') / 2 + g); } }
      ink.erase(false);
    }
  }
  const attrs = new Map((b.one('attributes')?.of('attribute') ?? []).map(a => [a.attr.name, a.attr.value])); const say = (s: string) => /^>/.test(s) ? attrs.get(s.slice(1)) ?? null : s;
  items(c, b.one('plain') ?? new Xml('plain'), mover(0, 0, FLAT), FLAT, say);
  for (const e of elements) {
    const p = packs.get(`${e.attr.library}|${e.attr.library_urn ?? ''}|${e.attr.package}`) ?? packs.get(`${e.attr.library}||${e.attr.package}`), r = rot(e.attr.rot), own = e.of('attribute'), smashed = e.attr.smashed === 'yes' || own.some(a => a.attr.name === 'NAME' || a.attr.name === 'VALUE'), vals: Record<string, string> = { NAME: e.attr.name, VALUE: e.attr.value }; for (const a of own) if (a.attr.value !== undefined) vals[a.attr.name] = a.attr.value;
    if (p) items(c, p, mover(A(e, 'x'), A(e, 'y'), r), r, s => /^>/.test(s) ? smashed ? null : vals[s.slice(1).toUpperCase()] ?? null : s, r.mirror ? other : n => n); for (const a of own) if (a.attr.x !== undefined && a.attr.display !== 'off' && vals[a.attr.name]) words(layer(A(a, 'layer')), a, a.attr.display === 'both' ? `${a.attr.name}=${vals[a.attr.name]}` : vals[a.attr.name], mover(0, 0, FLAT), FLAT);
  }
  for (const s of signals) for (const k of s.nodes) if (k.tag === 'wire') { if (A(k, 'layer') <= 16) layer(A(k, 'layer')).line(line(k).map(p => [p[0], -p[1]] as Pt), A(k, 'width')); } else if (k.tag === 'via') pads(c, k, mover(0, 0, FLAT), FLAT, n => n);
  const used = [1, ...Array.from({ length: 14 }, (_, i) => i + 2).filter(l => signals.some(s => s.nodes.some(k => (k.tag === 'wire' || k.tag === 'polygon') && A(k, 'layer') === l))), 16], join = (...n: number[]) => { const i = n.map(q => inks.get(q)).filter((q): q is Ink => !!q && !q.empty); return i.length ? merge(i) : new Ink(); };
  const p: Pcb = { outline: rings(c.cut), copper: used.map((l, i) => ({ name: l === 1 ? 'Top copper' : l === 16 ? 'Bottom copper' : `Inner copper ${i}`, ink: layer(l) })), mask: [layer(29), layer(30)], silk: [join(21, 25), join(22, 26)], paste: [inks.get(31) ?? null, inks.get(32) ?? null], holes: c.holes, more: [['Top values', 27], ['Bottom values', 28], ['Top documentation', 51], ['Bottom documentation', 52]].flatMap(([n, l]) => inks.get(l as number) ? [{ name: n as string, ink: inks.get(l as number)! }] : []), facts: { Parts: elements.length || undefined, 'Copper areas': poured ? 'poured again from their outlines' : undefined, 'Eagle version': version } };
  return show(p);
}
export function merge(inks: Ink[]): Ink { if (inks.length === 1) return inks[0]; const o = new Ink(); for (const i of inks) o.take(i); return o; }

const C: Record<number, string> = { 91: '#1f8a34', 92: '#1a3fb0', 93: '#1f8a34', 94: '#9b2226', 95: '#6b6f73', 96: '#6b6f73', 97: '#6b6f73', 98: '#a88a00', 90: '#1a3fb0' };
const colour = (l: number) => C[l] ?? '#6b6f73', LONG: Record<string, number> = { point: 0, short: 2.54, middle: 5.08, long: 7.62 };
function symbol(sh: Sheet, s: Xml, m: Turn, x: number, y: number, name: (s: string) => string | null, pad: (pin: string) => string) {
  const move = (p: Pt) => apply(m, x, y, p);
  for (const k of s.nodes) { const hue = colour(A(k, 'layer', 94)), st = (w: number) => ({ stroke: hue, w: w || .1 }); switch (k.tag) {
    case 'wire': sh.path(line(k).map(move), { ...st(A(k, 'width')), dash: k.attr.style === 'shortdash' ? '1 .8' : k.attr.style === 'longdash' ? '2.4 1.2' : undefined }); break; case 'rectangle': sh.path(box(k).map(move), { fill: hue, shut: true }); break; case 'polygon': sh.path(poly(k).map(move), { ...st(A(k, 'width')), fill: hue, shut: true }); break;
    case 'circle': { const p = move([A(k, 'x'), A(k, 'y')]), w = A(k, 'width'); sh.circle(p[0], p[1], A(k, 'radius'), w ? st(w) : { fill: hue }); break; } case 'frame': frame(sh, k, move, hue); break;
    case 'text': { const t = name(k.kids.join('')); if (t) say(sh, k, t, move, m, hue); break; }
    case 'pin': {
      const l = LONG[k.attr.length ?? 'long'] ?? 7.62, d = rot(k.attr.rot).deg, a = rad(d), X = A(k, 'x'), Y = A(k, 'y'), u: Pt = [Math.cos(a), Math.sin(a)], at = (q: number, w = 0): Pt => move([X + u[0] * q - u[1] * w, Y + u[1] * q + u[0] * w]), dot = /dot/.test(k.attr.function ?? ''), vis = k.attr.visible ?? 'both'; if (l) sh.path([at(0), at(dot ? l - 1.5 : l)], st(.1524)); if (dot) { const o = at(l - .75); sh.circle(o[0], o[1], .75, st(.1524)); } if (/clk/.test(k.attr.function ?? '')) sh.path([at(l, .9), at(l + 1.6), at(l, -.9)], st(.1524));
      if (/both|pin/.test(vis)) field(sh, bar((k.attr.name ?? '').replace(/@.*$/, '')), at(l + 1), d, m, { h: 1.3, hj: -1, vj: 0 }, '#6b6f73'); const no = pad(k.attr.name); if (no && /both|pad/.test(vis) && l) field(sh, no, at(l - .6, .25), d, m, { h: 1.05, hj: 1, vj: 1 }, '#8b8f93'); break; }
  } }
}
/** An exclamation mark turns the bar over the letters on and off. */
const bar = (s = '') => { let on = false; const o = s.replace(/!/g, () => (on = !on) ? '~{' : '}'); return on ? o + '}' : o; };
function say(sh: Sheet, k: Xml, s: string, move: Move, m: Turn, hue: string) { const [hj, vj] = ALIGN[k.attr.align ?? 'bottom-left'] ?? [-1, 1], h = A(k, 'size', 1.778); field(sh, bar(s), move([A(k, 'x'), A(k, 'y')]), rot(k.attr.rot).deg, m, { h: h * .72, hj, vj, bold: A(k, 'ratio') > 14 }, hue); }
function frame(sh: Sheet, k: Xml, move: Move, hue: string) {
  const x1 = Math.min(A(k, 'x1'), A(k, 'x2')), x2 = Math.max(A(k, 'x1'), A(k, 'x2')), y1 = Math.min(A(k, 'y1'), A(k, 'y2')), y2 = Math.max(A(k, 'y1'), A(k, 'y2')), B = 3.81, st = { stroke: hue, w: .15 }, nc = Math.min(100, A(k, 'columns')), nr = Math.min(100, A(k, 'rows')), side = { l: k.attr['border-left'] !== 'no', r: k.attr['border-right'] !== 'no', t: k.attr['border-top'] !== 'no', b: k.attr['border-bottom'] !== 'no' }, bx = (a: number, b: number, c: number, d: number) => sh.path(([[a, b], [c, b], [c, d], [a, d]] as Pt[]).map(move), { ...st, shut: true });
  bx(x1, y1, x2, y2); bx(x1 + (side.l ? B : 0), y1 + (side.b ? B : 0), x2 - (side.r ? B : 0), y2 - (side.t ? B : 0)); const put = (s: string, x: number, y: number) => { const p = move([x, y]); sh.say(s, p[0], p[1], { h: 1.8, colour: hue }); };
  for (let i = 0; i < nc; i++) { const w = (x2 - x1) / nc, x = x1 + w * i; if (side.t) { put(String(i + 1), x + w / 2, y2 - B / 2); if (i) sh.path([move([x, y2]), move([x, y2 - B])], st); } if (side.b) { put(String(i + 1), x + w / 2, y1 + B / 2); if (i) sh.path([move([x, y1]), move([x, y1 + B])], st); } } for (let i = 0; i < nr; i++) { const h = (y2 - y1) / nr, y = y2 - h * i, s = String.fromCharCode(65 + i % 26); if (side.l) { put(s, x1 + B / 2, y - h / 2); if (i) sh.path([move([x1, y]), move([x1 + B, y])], st); } if (side.r) { put(s, x2 - B / 2, y - h / 2); if (i) sh.path([move([x2, y]), move([x2 - B, y])], st); } }
}
const UP: Turn = [1, 0, 0, -1];
function schematic(x: Xml, name: string, version: string): Opened {
  const s = x.find('schematic')!, libs = new Map<string, Xml>(); for (const l of s.one('libraries')?.of('library') ?? []) { libs.set(`${l.attr.name}|${l.attr.urn ?? ''}`, l); if (!libs.has(`${l.attr.name}|`)) libs.set(`${l.attr.name}|`, l); } const title = name.replace(/\.sch$/i, ''), out: (View & { kind: 'boards' })['boards'] = [], globals = new Map((s.one('attributes')?.of('attribute') ?? []).map(a => [a.attr.name, a.attr.value])); let count = 0;
  const blocks = [{ name: '', node: s }, ...(s.one('modules')?.of('module') ?? []).map(m => ({ name: m.attr.name, node: m }))], total = blocks.reduce((a, b) => a + (b.node.one('sheets')?.of('sheet').length ?? 0), 0);
  for (const b of blocks) { const parts = new Map((b.node.one('parts')?.of('part') ?? []).map(p => [p.attr.name, p])); count += parts.size; (b.node.one('sheets')?.of('sheet') ?? []).slice(0, 100).forEach((t, n) => {
    const sh = new Sheet(), fill = (v: string): string | null => { const k = v.slice(1).toUpperCase(); return k === 'DRAWING_NAME' ? title : k === 'SHEET' ? `${n + 1}/${total}` : k === 'SHEETNR' ? String(n + 1) : k === 'SHEETS' ? String(total) : globals.get(k) ?? null; };
    for (const i of t.one('instances')?.of('instance') ?? []) {
      const p = parts.get(i.attr.part); if (!p) continue; const lib = libs.get(`${p.attr.library}|${p.attr.library_urn ?? ''}`) ?? libs.get(`${p.attr.library}|`), ds = lib?.one('devicesets')?.of('deviceset').find(d => d.attr.name === p.attr.deviceset), gate = ds?.one('gates')?.of('gate').find(g => g.attr.name === i.attr.gate), sym = lib?.one('symbols')?.of('symbol').find(q => q.attr.name === gate?.attr.symbol), dev = ds?.one('devices')?.of('device').find(d => d.attr.name === (p.attr.device ?? '')), links = new Map((dev?.one('connects')?.of('connect') ?? []).filter(q => q.attr.gate === i.attr.gate).map(q => [q.attr.pin, q.attr.pad.split(' ')[0]]));
      const r = rot(i.attr.rot), m = turned(r.deg, r.mirror ? 'y' : ''), own = i.of('attribute'), smashed = i.attr.smashed === 'yes', multi = (ds?.one('gates')?.of('gate').length ?? 1) > 1, value = p.attr.value ?? (ds?.attr.uservalue === 'yes' ? '' : `${p.attr.deviceset}${p.attr.device ?? ''}`), tech = new Map((dev?.find('technologies')?.all('attribute') ?? []).map(a => [a.attr.name, a.attr.value])); for (const a of p.of('attribute')) tech.set(a.attr.name, a.attr.value);
      const val = (k: string) => k === 'NAME' ? p.attr.name + (multi && !/\$/.test(i.attr.gate) ? i.attr.gate.replace(/^-/, '') : '') : k === 'PART' ? p.attr.name : k === 'GATE' ? i.attr.gate : k === 'VALUE' ? value : tech.get(k) ?? fill('>' + k);
      if (sym) symbol(sh, sym, m, A(i, 'x'), -A(i, 'y'), v => /^>/.test(v) ? smashed ? null : val(v.slice(1).toUpperCase()) : v, pin => links.get(pin) ?? ''); for (const a of own) if (a.attr.x !== undefined && a.attr.display !== 'off') { const v = val(a.attr.name.toUpperCase()); if (v) say(sh, a, a.attr.display === 'both' ? `${a.attr.name}=${v}` : v, q => [q[0], -q[1]], turned(0, rot(a.attr.rot).mirror ? 'y' : ''), colour(A(a, 'layer', 95))); }
    }
    symbol(sh, t.one('plain') ?? new Xml('plain'), UP, 0, 0, v => /^>/.test(v) ? fill(v) : v, () => '');
    for (const [group, layer] of [['busses', 92], ['nets', 91]] as const) for (const g of t.one(group)?.nodes ?? []) for (const seg of g.of('segment')) for (const k of seg.nodes) { const at: Pt = [A(k, 'x'), -A(k, 'y')]; if (k.tag === 'wire') sh.path(line(k).map(q => [q[0], -q[1]] as Pt), { stroke: colour(A(k, 'layer', layer)), w: Math.max(A(k, 'width'), .15) }); else if (k.tag === 'junction') sh.circle(at[0], at[1], .55, { fill: colour(91) }); else if (k.tag === 'label') { const d = rot(k.attr.rot), nm = bar(g.attr.name), h = A(k, 'size', 1.778); if (k.attr.xref === 'yes') { const L = g.attr.name.length * h * .62 + h; sh.path(([[0, 0], [h * .6, h * .6], [L, h * .6], [L, -h * .6], [h * .6, -h * .6]] as Pt[]).map(q => apply(turned(d.deg, d.mirror ? 'y' : ''), at[0], at[1], q)), { stroke: '#6b6f73', w: .1524, shut: true }); field(sh, nm, apply(turned(d.deg, d.mirror ? 'y' : ''), at[0], at[1], [h * .8, 0]), 0, turned(d.deg, d.mirror ? 'y' : ''), { h: h * .72, hj: -1, vj: 0 }, '#6b6f73'); } else field(sh, nm, at, 0, turned(d.deg, d.mirror ? 'y' : ''), { h: h * .72, hj: -1, vj: 1 }, '#6b6f73'); } }
    if (!sh.empty) out.push(sh.board(undefined, '#fff', null, total > 1 ? b.name ? `${b.name} ${n + 1}` : t.one('description')?.text.replace(/<[^>]*>/g, '').trim().slice(0, 40) || `Sheet ${n + 1}` : undefined));
  }); }
  const seen = new Map<string, number>(); for (const b of out) if (b.page) { const n = (seen.get(b.page) ?? 0) + 1; seen.set(b.page, n); if (n > 1) b.page += ` (${n})`; }
  if (!out.length) throw new Error('This schematic is empty.'); return { view: { kind: 'boards', background: '#fff', boards: out }, facts: { Parts: count || undefined, Sheets: total > 1 ? total : undefined, 'Eagle version': version } };
}
function library(x: Xml, version: string): Opened {
  const l = x.find('library')!, syms = l.one('symbols')?.of('symbol') ?? [], packs = l.one('packages')?.of('package') ?? [], TINT: [number, string][] = [[16, '#4d7fc4'], [1, '#c83434'], [52, '#585d84'], [51, '#8f949b'], [22, '#e8b2a7'], [26, '#e8b2a7'], [21, '#f2eda1'], [25, '#f2eda1'], [27, '#8f949b'], [39, '#7a3b80']];
  const draw = (list: Xml[]) => shelf(list.slice(0, 3000).map(s => { const sh = new Sheet(); symbol(sh, s, UP, 0, 0, v => v, () => ''); return { name: s.attr.name, sheet: sh }; }), undefined, 1.6);
  // Whole drawing sheets would dwarf the parts, so they get a page of their own.
  const isFrame = (s: Xml) => /FRAME|DOCFIELD|LETTER_|TITLE/i.test(s.attr.name ?? ''), parts = draw(syms.filter(s => !isFrame(s))), frames = draw(syms.filter(isFrame)), symbols = parts.length ? parts : frames;
  const prints = gallery(packs.slice(0, 3000).map(p => { const { inks, layer } = maker(), c: Ctx = { layer, holes: [], rule: (_, or) => or, cut: [], labels: [] }; items(c, p, mover(0, 0, FLAT), FLAT, s => s); for (const q of c.cut) layer(51).line(q, .05); return { name: p.attr.name, holes: c.holes, labels: c.labels, layers: TINT.flatMap(([n, colour]): Tinted[] => { const i = inks.get(n); return i && !i.empty ? [{ name: String(n), ink: i, colour }] : []; }) }; }));
  const a: View | null = symbols.length ? { kind: 'boards', background: '#fff', boards: symbols } : null, b: View | null = prints.length ? { kind: 'boards', background: DARK, boards: prints } : null; if (!a && !b) throw new Error('This library is empty.');
  return { view: (a ?? b)!, also: [...a && b ? [{ name: 'Footprints', view: b }] : [], ...parts.length && frames.length ? [{ name: 'Drawing frames', view: { kind: 'boards' as const, background: '#fff', boards: frames } }] : []], facts: { Symbols: syms.length || undefined, Footprints: packs.length || undefined, Devices: l.one('devicesets')?.of('deviceset').length || undefined, 'Eagle version': version } };
}
export function eagle({ bytes, name }: Input): Opened {
  const x = (old(bytes) ? modern(bytes) : Xml.parse(decodeText(bytes))).find('eagle'); if (!x) throw new Error('This is not an Eagle file.'); const v = x.attr.version ?? '', d = x.one('drawing'); if (d?.one('board')) return board(d, v); if (d?.one('schematic')) return schematic(d, name, v); if (d?.one('library')) return library(d, v); throw new Error('This Eagle file holds no drawing.');
}
