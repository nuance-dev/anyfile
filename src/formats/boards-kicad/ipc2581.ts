// IPC-2581: a whole board as one XML file, from the drawn layers to the holes.
import type { Input, Opened } from '../../core/types.ts';
import { decodeText, Xml } from '../../core/bytes.ts';
import { around, Ink, ngon, oval, place, rect, rrect, type Pt } from './ink.ts';
import { show, type Hole } from './board.ts';

const UNIT = (s?: string) => /inch/i.test(s ?? '') ? 25.4 : /micron/i.test(s ?? '') ? .001 : /mil(?!l)/i.test(s ?? '') ? .0254 : 1;
const A = (x: Xml, k: string, or = 0) => { const v = parseFloat(x.attr[k] ?? ''); return Number.isFinite(v) ? v : or; };
interface Mark { p: Pt[]; holes?: Pt[][]; w: number; full: boolean; shut: boolean }
export function ipc2581({ bytes }: Input): Opened {
  const doc = Xml.parse(decodeText(bytes)), root = doc.find('IPC-2581'); if (!root) throw new Error('This is not an IPC-2581 board.');
  const content = root.one('Content'), cad = root.find('CadData'), unit = UNIT(root.find('CadHeader')?.attr.units), std = new Map<string, { x: Xml; k: number }>(), user = new Map<string, { x: Xml; k: number }>(), lines = new Map<string, number>();
  if (!cad) throw new Error('This file has no board in it, only its lists.');
  for (const d of content?.nodes ?? []) { const k = UNIT(d.attr.units); if (d.is('DictionaryStandard')) for (const e of d.of('EntryStandard')) { if (e.nodes[0]) std.set(e.attr.id, { x: e.nodes[0], k }); } else if (d.is('DictionaryUser')) for (const e of d.of('EntryUser')) { if (e.nodes[0]) user.set(e.attr.id, { x: e.nodes[0], k }); } else if (d.is('DictionaryLineDesc')) for (const e of d.of('EntryLineDesc')) if (e.nodes[0]) lines.set(e.attr.id, A(e.nodes[0], 'lineWidth') * k); }
  const steps = cad.of('Step'), step = steps.find(s => s.one('LayerFeature') && s.one('Profile')) ?? steps.find(s => s.one('LayerFeature')) ?? steps[0]; if (!step) throw new Error('This file has no board in it, only its lists.');
  const pen = (x: Xml, k: number) => { const d = x.one('LineDesc'), r = x.one('LineDescRef'); return d ? A(d, 'lineWidth') * k : r ? lines.get(r.attr.id) ?? 0 : 0; };
  const run = (x: Xml, k: number): Pt[] => { const p: Pt[] = []; for (const s of x.nodes) { const q: Pt = [A(s, 'x') * k, -A(s, 'y') * k]; if (s.is('PolyStepCurve') && p.length) p.push(...around(p[p.length - 1], q, [A(s, 'centerX') * k, -A(s, 'centerY') * k], s.attr.clockwise === 'true').slice(1)); else if (s.is('PolyBegin') || s.is('PolyStepSegment')) p.push(q); } return p; };
  const body = (x: Xml, k: number): Pt[] | null => {
    const w = A(x, 'width') * k, h = A(x, 'height') * k, q = (a: string) => x.attr[a] !== 'false'; switch (x.tag.replace(/^.*:/, '')) {
      case 'Circle': return ngon(A(x, 'diameter') * k, 48); case 'RectCenter': return rect(w, h); case 'Oval': return oval(w, h); case 'RectRound': return rrect(w, h, A(x, 'radius') * k, 0, [q('upperLeft'), q('upperRight'), q('lowerRight'), q('lowerLeft')]);
      case 'RectCham': return rrect(w, h, 0, A(x, 'chamfer') * k, [q('upperLeft'), q('upperRight'), q('lowerRight'), q('lowerLeft')]); case 'RectCorner': { const a = A(x, 'lowerLeftX') * k, b = -A(x, 'lowerLeftY') * k, c = A(x, 'upperRightX') * k, d = -A(x, 'upperRightY') * k; return [[a, b], [c, b], [c, d], [a, d]]; }
      case 'Hexagon': return ngon(A(x, 'length') * k, 6); case 'Octagon': return ngon(A(x, 'length') * k / Math.cos(Math.PI / 8), 8, 22.5); case 'Diamond': return [[0, -h / 2], [w / 2, 0], [0, h / 2], [-w / 2, 0]]; case 'Triangle': { const b = A(x, 'base') * k; return [[-b / 2, h / 2], [b / 2, h / 2], [0, -h / 2]]; }
      case 'Ellipse': return ngon(1, 48).map(p => [p[0] * w, p[1] * h] as Pt); case 'Polygon': return run(x, k);
    } return null;
  };
  /** What one drawn thing leaves on a layer. */
  const marks = (x: Xml, k: number, out: Mark[] = [], deep = 0): Mark[] => {
    if (deep > 12 || out.length > 1e5) return out; const t = x.tag.replace(/^.*:/, ''), hollow = /HOLLOW|VOID/.test(x.one('FillDesc')?.attr.fillProperty ?? ''), w = pen(x, k);
    if (t === 'StandardPrimitiveRef' || t === 'UserPrimitiveRef') { const d = (t[0] === 'S' ? std : user).get(x.attr.id); if (d) marks(d.x, d.k, out, deep + 1); }
    else if (t === 'UserSpecial' || t === 'Text') for (const n of x.nodes) marks(n, k, out, deep + 1);
    else if (t === 'Contour') { const p = x.one('Polygon'); if (p) out.push({ p: run(p, k), holes: x.of('Cutout').map(c => run(c, k)).filter(c => c.length > 2), w: 0, full: true, shut: true }); }
    else if (t === 'Polyline') out.push({ p: run(x, k), w, full: false, shut: false });
    else if (t === 'Line') out.push({ p: [[A(x, 'startX') * k, -A(x, 'startY') * k], [A(x, 'endX') * k, -A(x, 'endY') * k]], w, full: false, shut: false });
    else if (t === 'Arc') out.push({ p: around([A(x, 'startX') * k, -A(x, 'startY') * k], [A(x, 'endX') * k, -A(x, 'endY') * k], [A(x, 'centerX') * k, -A(x, 'centerY') * k], x.attr.clockwise === 'true'), w, full: false, shut: false });
    else if (t === 'Donut' || t === 'Thermal') { const o = A(x, 'outerDiameter') * k, i = A(x, 'innerDiameter') * k; out.push({ p: ngon((o + i) / 2, 48), w: (o - i) / 2, full: false, shut: true }); }
    else { const p = body(x, k); if (p) out.push({ p, w, full: !hollow, shut: true }); } return out;
  };
  const where = (x: Xml) => { const l = x.one('Location'), f = x.one('Xform'), deg = f ? A(f, 'rotation') : 0, flip = f?.attr.mirror === 'true', s = f ? A(f, 'scale', 1) || 1 : 1, dx = (l ? A(l, 'x') : 0) * unit, dy = -(l ? A(l, 'y') : 0) * unit, ox = f ? A(f, 'xOffset') * unit : 0, oy = f ? -A(f, 'yOffset') * unit : 0; return (p: Pt[]) => place(p.map(q => [(q[0] + ox) * s, (q[1] + oy) * s] as Pt), dx, dy, deg, flip); };
  const inks = new Map<string, Ink>(), layer = (n: string) => { let k = inks.get(n); if (!k) inks.set(n, k = new Ink()); return k; }, kinds = new Map(cad.of('Layer').map(l => [l.attr.name, { fn: (l.attr.layerFunction ?? '').toUpperCase(), side: (l.attr.side ?? '').toUpperCase() }])), holes: Hole[] = [];
  const put = (ink: Ink, m: Mark[], move: (p: Pt[]) => Pt[]) => { for (const q of m) { const p = move(q.p); if (q.full) ink.fill(p, (q.holes ?? []).map(move), q.w / 2); else if (q.w > 0) ink.line(p, q.w, q.shut); else ink.line(p, .05, q.shut); } };
  const stacks = new Map(step.of('PadStackDef').map(s => [s.attr.name, s])), dig = (x: Xml) => { const d = A(x, 'diameter') * unit, l = x.one('Location'); if (d > 0) holes.push({ x: (x.attr.x !== undefined ? A(x, 'x') : l ? A(l, 'x') : 0) * unit, y: -(x.attr.y !== undefined ? A(x, 'y') : l ? A(l, 'y') : 0) * unit, d, plated: !/^NON/i.test(x.attr.platingStatus ?? ''), tented: /VIA/i.test(x.attr.platingStatus ?? '') }); };
  const edges: Pt[][] = [];
  for (const lf of step.of('LayerFeature')) {
    const name = lf.attr.layerRef, ink = layer(name), kind = kinds.get(name)?.fn ?? '', bore = /DRILL|ROUT/.test(kind);
    for (const set of lf.of('Set')) {
      ink.erase(set.attr.polarity === 'NEGATIVE'); for (const x of set.nodes) {
        if (x.is('Hole')) dig(x);
        else if (x.is('SlotCavity')) { const move = where(x), m = x.nodes.flatMap(n => n.is('Outline') ? marks(n.nodes[0] ?? n, unit) : marks(n, unit)); for (const q of m) { const p = move(q.p); let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [u, v] of q.p) { a = Math.min(a, u); c = Math.max(c, u); b = Math.min(b, v); d = Math.max(d, v); } if (!p.length) continue; const w = c - a, h = d - b, r = Math.min(w, h), mx = (a + c) / 2, my = (b + d) / 2, s = Math.abs(w - h) / 2, e = move(w > h ? [[mx - s, my], [mx + s, my]] : [[mx, my - s], [mx, my + s]]); holes.push({ x: e[0][0], y: e[0][1], d: r, to: s > .001 ? e[1] : undefined, plated: !/^NON/i.test(x.attr.platingStatus ?? '') }); } }
        else if (x.is('Pad') || x.is('Features')) { const move = where(x); let m = x.nodes.flatMap(n => marks(n, unit)); if (!m.length && x.is('Pad')) { const d = stacks.get(x.attr.padstackDefRef)?.of('PadstackPadDef').find(q => q.attr.layerRef === name); if (d) m = d.nodes.flatMap(n => marks(n, unit)); } if (!bore) { put(ink, m, move); if (/OUTLINE/.test(kind) || /edge|outline|profile/i.test(name)) for (const q of m) { const p = move(q.p); if (p.length) edges.push(q.shut ? [...p, p[0]] : p); } } }
        else if (!bore && !x.is('NonstandardAttribute') && !x.is('ColorRef')) put(ink, marks(x, unit), p => p);
      }
    }
    ink.erase(false);
  }
  // The first edition gave every pad stack in place.
  for (const s of step.of('PadStack')) { for (const h of s.of('LayerHole')) dig(h); for (const l of s.of('LayerPad')) put(layer(l.attr.layerRef), l.nodes.flatMap(n => marks(n, unit)), where(l)); }
  const prof = step.one('Profile'), outline: Pt[][] = []; if (prof) { for (const p of prof.of('Polygon')) outline.push(run(p, unit)); for (const p of prof.of('Cutout')) outline.push(run(p, unit)); }
  const copper = [...kinds].filter(([, k]) => /^(CONDUCTOR|SIGNAL|PLANE|MIXED|CONDFILM|CONDFOIL)$/.test(k.fn)), order = root.all('StackupLayer').map(l => l.attr.layerOrGroupRef), at = (n: string, side: string) => side === 'TOP' ? -1 : side === 'BOTTOM' ? 9999 : order.includes(n) ? order.indexOf(n) : 500; copper.sort((a, b) => at(a[0], a[1].side) - at(b[0], b[1].side));
  const pick = (fn: RegExp, side: string) => { const out = new Ink(); for (const [n, k] of kinds) if (fn.test(k.fn) && k.side === side && inks.has(n)) out.take(inks.get(n)!); return out; }, hue = (re: RegExp) => { for (const s of root.all('Spec')) if (re.test(s.attr.name ?? '')) for (const p of s.all('Property')) { const m = /colou?r\s*:\s*(.+)/i.exec(p.attr.text ?? ''); if (m && !/not spec/i.test(m[1])) return m[1]; } return undefined; };
  const parts = step.of('Component').length;
  return show({ outline: outline.length ? outline : edges, copper: (copper.length ? copper : [...kinds].slice(0, 1)).map(([n], i, a) => ({ name: i === 0 ? 'Top copper' : i === a.length - 1 ? 'Bottom copper' : `Inner copper ${i}`, ink: inks.get(n) ?? new Ink() })), mask: [pick(/^SOLDERMASK/, 'TOP'), pick(/^SOLDERMASK/, 'BOTTOM')], silk: [pick(/SILK|LEGEND/, 'TOP'), pick(/SILK|LEGEND/, 'BOTTOM')], paste: [pick(/PASTE/, 'TOP'), pick(/PASTE/, 'BOTTOM')], holes, look: { mask: hue(/mask/i), silk: hue(/silk/i) }, facts: { Parts: parts || undefined, Edition: root.attr.revision } });
}
