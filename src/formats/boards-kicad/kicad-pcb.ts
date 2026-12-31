// KiCad boards and footprints, from version 3 to now.
import type { Input, Opened } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';
import { arc, arc3, bezier, Ink, ngon, oval, place, rad, rect, rings, rrect, turn, type Pt } from './ink.ts';
import { DARK, gallery, show, type Hole, type Pcb, type Tinted } from './board.ts';
import { all, flag, isL, num, one, parse, pt, str, type S } from './sexp.ts';

const pts = (l: S | undefined): Pt[] => { const out: Pt[] = []; for (const k of one(l, 'pts') ?? []) if (isL(k)) { if (k[0] === 'xy') out.push(pt(k)); else if (k[0] === 'arc') out.push(...arc3(pt(one(k, 'start')), pt(one(k, 'mid')), pt(one(k, 'end')))); } return out; };
const width = (l: S) => { const s = one(l, 'stroke'); return s ? num(one(s, 'width')) : num(one(l, 'width')); };
/** The points of a drawn item and whether they close. Null when it is not a shape. */
function shape(l: S): { p: Pt[]; shut: boolean; full: boolean } | null {
  const kind = str(l, 0).replace(/^(gr|fp)_/, ''), fl = one(l, 'fill'), fill = str(fl) || str(one(fl, 'type')), full = !!fl && fill !== 'none' && fill !== 'no';
  const s = pt(one(l, 'start')), e = pt(one(l, 'end'));
  if (kind === 'line' || kind === 'segment') return { p: [s, e], shut: false, full: false };
  if (kind === 'arc') { const m = one(l, 'mid'); if (m) return { p: arc3(s, pt(m), e), shut: false, full: false }; const a = num(one(l, 'angle'), 1, 90); return { p: arc(s[0], s[1], Math.hypot(e[0] - s[0], e[1] - s[1]), Math.atan2(e[1] - s[1], e[0] - s[0]), rad(a)), shut: false, full: false }; }
  if (kind === 'circle') { const c = pt(one(l, 'center')), r = Math.hypot(e[0] - c[0], e[1] - c[1]), p = arc(c[0], c[1], r, 0, 2 * Math.PI); p.pop(); return { p, shut: true, full }; }
  if (kind === 'rect') return { p: [s, [e[0], s[1]], e, [s[0], e[1]]], shut: true, full };
  if (kind === 'poly') return { p: pts(l), shut: true, full: fl ? full : true };
  if (kind === 'curve' || kind === 'bezier') return { p: bezier(pts(l)), shut: false, full: false };
  return null;
}
interface Ctx { layer(name: string): Ink; copper: string[]; holes: Hole[]; margin: number; vars: Record<string, string>; labels?: { x: number; y: number; s: string; h: number }[] }
const CU = /\.Cu$/;
function spread(c: Ctx, l: S | undefined): string[] { const out: string[] = []; for (const n of (l ?? []).slice(1)) if (typeof n === 'string') { if (n === '*.Cu') out.push(...c.copper); else if (n === 'F&B.Cu') out.push('F.Cu', 'B.Cu'); else if (n.startsWith('*.')) out.push('F' + n.slice(1), 'B' + n.slice(1)); else out.push(n); } return out; }
function text(c: Ctx, l: S, s: string, move: (p: Pt) => Pt, upright: boolean) {
  const fx = one(l, 'effects'), at = one(l, 'at'); if (!at || flag(l, 'hide') || flag(fx, 'hide') || !s.trim()) return; const font = one(fx, 'font'), size = one(font, 'size'), h = num(size, 1, 1), w = num(size, 2, h), pen = num(one(font, 'thickness'), 1, flag(font, 'bold') ? h / 5 : h / 8), j = one(fx, 'justify') ?? [], ly = one(l, 'layer'), ink = c.layer(str(ly)), [x, y] = move(pt(at));
  let deg = num(at, 3); s = s.replace(/%%/g, '%').replace(/%R/g, c.vars.REFERENCE ?? '%R').replace(/%V/g, c.vars.VALUE ?? '%V').replace(/\$\{([^}]*)\}/g, (m, k: string) => c.vars[k.toUpperCase()] ?? m); let flip = false; if (upright) { deg = ((deg % 360) + 360) % 360; if (deg > 90.01 && deg <= 270.01) { deg -= 180; flip = true; } }
  const cache = one(l, 'render_cache'); if (cache && !flag(l, 'knockout')) { for (const p of all(cache, 'polygon')) { const r = all(p, 'pts').map(q => pts(['', q])); if (r.length) ink.fill(r[0], r.slice(1)); } return; }
  const hj = j.includes('left') ? -1 : j.includes('right') ? 1 : 0, vj = j.includes('top') ? -1 : j.includes('bottom') ? 1 : 0; ink.words(s, x, y, { w, h, pen, deg, hj: flip ? -hj : hj, vj: flip ? -vj : vj, mirror: j.includes('mirror'), italic: flag(font, 'italic') });
}
function graphic(c: Ctx, l: S, move: (p: Pt) => Pt): boolean {
  const s = shape(l); if (!s) return false; const w = width(l), p = s.p.map(move); for (const n of [...spread(c, one(l, 'layer')), ...spread(c, one(l, 'layers'))]) { const ink = c.layer(n), grow = n.endsWith('.Mask') && one(l, 'layers') ? num(one(l, 'solder_mask_margin'), 1, c.margin) : 0; if (s.full) ink.fill(p, [], w / 2 + grow); else if (w > 0) ink.line(p, w + 2 * grow, s.shut); else if (n === 'Edge.Cuts') ink.line(p, .1, s.shut); } return true;
}
function pad(c: Ctx, l: S, move: (p: Pt) => Pt, margin: number | null) {
  const at = one(l, 'at'), [x, y] = move(pt(at)), deg = num(at, 3), kind = str(l, 2), form = str(l, 3), sz = one(l, 'size'), w = num(sz, 1), h = num(sz, 2, w), dr = one(l, 'drill'), off = one(dr, 'offset'), o = pt(off); let polys: { p: Pt[]; w: number; full: boolean }[] = [];
  const put = (p: Pt[], pen = 0, full = true) => polys.push({ p: place(p.map(q => [q[0] + o[0], q[1] + o[1]] as Pt), x, y, deg), w: pen, full });
  if (form === 'circle') put(ngon(w, 40)); else if (form === 'oval') put(oval(w, h)); else if (form === 'roundrect') { const ch = one(l, 'chamfer'), k = num(one(l, 'chamfer_ratio')), names = ['top_left', 'top_right', 'bottom_right', 'bottom_left']; put(rrect(w, h, num(one(l, 'roundrect_rratio'), 1, .25) * Math.min(w, h), ch && k ? k * Math.min(w, h) : 0, ch && k ? names.map(n => ch.includes(n)) : undefined)); }
  else if (form === 'trapezoid') { const d = one(l, 'rect_delta'), a = num(d, 1) / 2, b = num(d, 2) / 2; put([[-w / 2 - b, h / 2 + a], [-w / 2 + b, -h / 2 - a], [w / 2 - b, -h / 2 + a], [w / 2 + b, h / 2 - a]]); }
  else if (form === 'custom') { put(str(one(one(l, 'options'), 'anchor')) === 'rect' ? rect(w, h) : ngon(w, 32)); for (const g of one(l, 'primitives') ?? []) if (isL(g)) { const s = shape(g); if (s) put(s.p, width(g), s.full || str(g, 0) === 'gr_poly'); } }
  else put(rect(w, h));
  const slot = dr?.[1] === 'oval', dw = num(dr, slot ? 2 : 1), dh = slot ? num(dr, 3, dw) : dw, plated = kind !== 'np_thru_hole', hole = dw > 0 && kind !== 'smd' && kind !== 'connect';
  if (!plated && w <= dw + .01 && h <= dh + .01 && form !== 'custom') polys = []; const own = one(l, 'solder_mask_margin'), grow = own ? num(own) : margin ?? c.margin;
  for (const n of new Set(spread(c, one(l, 'layers')))) { if (hole && flag(l, 'remove_unused_layers') && /^In/.test(n)) continue; const ink = c.layer(n), g = n.endsWith('.Mask') ? grow : 0; for (const q of polys) if (q.full) ink.fill(q.p, [], q.w / 2 + g); else ink.line(q.p, q.w + 2 * g, true); }
  if (hole) { const d = Math.min(dw, dh), k = Math.abs(dw - dh) / 2, a: Pt = dw > dh ? [k, 0] : [0, k]; if (slot && k > .001) { const s = turn(-a[0], -a[1], deg), e = turn(a[0], a[1], deg); c.holes.push({ x: x + s[0], y: y + s[1], d, to: [x + e[0], y + e[1]], plated }); } else c.holes.push({ x, y, d, plated }); }
  if (c.labels && str(l, 1) && w && h) { const s = str(l, 1); c.labels.push({ x: x + o[0], y: y + o[1], s, h: Math.min(w, h) * (s.length > 2 ? .42 : .55) }); }
}
function footprint(c: Ctx, m: S) {
  const at = one(m, 'at'), [ox, oy] = pt(at), deg = num(at, 3), move = (p: Pt): Pt => { const t = turn(p[0], p[1], deg); return [t[0] + ox, t[1] + oy]; }, mm = one(m, 'solder_mask_margin') ?? one(m, 'solder_mask_margin'), margin = mm ? num(mm) : null; const vars: Record<string, string> = { ...c.vars };
  for (const k of m) if (isL(k)) { if (k[0] === 'fp_text' && (k[1] === 'reference' || k[1] === 'value')) vars[(k[1] as string).toUpperCase()] = str(k, 2); if (k[0] === 'property') vars[str(k, 1).toUpperCase()] = str(k, 2); }
  const inner = { ...c, vars };
  for (const k of m) if (isL(k)) switch (k[0]) {
    case 'pad': pad(inner, k, move, margin); break; case 'fp_text': text(inner, k, str(k, 2), move, !flag(k, 'unlocked')); break; case 'property': if (one(k, 'layer')) text(inner, k, str(k, 2), move, !flag(k, 'unlocked')); break;
    case 'fp_text_box': { const [x, y] = move(pt(one(k, 'start'))); void x; void y; break; } case 'zone': zone(c, k); break; default: graphic(inner, k, move);
  }
}
function zone(c: Ctx, z: S) { const base = str(one(z, 'layer')); for (const p of all(z, 'filled_polygon')) c.layer(str(one(p, 'layer')) || base).fill(pts(p), [], base && !one(p, 'layer') && !/yes|no/.test(str(one(z, 'filled_areas_thickness'))) ? num(one(z, 'min_thickness')) / 2 : 0); for (const s of all(z, 'fill_segments')) { const w = num(one(z, 'min_thickness'), 1, .2), q = pts(s); for (let i = 0; i + 1 < q.length; i += 2) c.layer(base).line([q[i], q[i + 1]], w); } }

const same = (p: Pt) => p;
export function kicadPcb({ bytes }: Input): Opened { const b = parse(decodeText(bytes)).find((x): x is S => isL(x) && x[0] === 'kicad_pcb'); if (!b) throw new Error('This is not a KiCad board.'); return kicadBoard(b); }
export function kicadBoard(b: S): Opened {
  const inks = new Map<string, Ink>(), alias = new Map<string, string>(), rows = (one(b, 'layers') ?? []).filter(isL), nums = rows.map(r => +str(r, 0)), cus: string[] = [], old = rows.some(r => /^B\.Cu$/.test(str(r, 1)) && r[0] === '0') || (!rows.some(r => r[0] === '31') && nums.includes(15) && !rows.some(r => str(r, 1) === 'B.Cu' && r[0] !== '0') && num(one(b, 'version')) < 20171130);
  const signal = rows.filter(r => /^(signal|power|mixed|jumper)$/.test(str(r, 2)) || CU.test(str(r, 1))), ids = signal.map(r => +str(r, 0));
  signal.forEach((r, i) => { const n = str(r, 1), k = ids[i]; if (CU.test(n) && /^(F|B|In\d+)\./.test(n)) { alias.set(n, n); return; } alias.set(n, old ? (k === 15 ? 'F.Cu' : k === 0 ? 'B.Cu' : `In${15 - k}.Cu`) : k === 0 ? 'F.Cu' : k === 31 || k === 2 && !ids.includes(31) ? 'B.Cu' : `In${k}.Cu`); });
  for (const n of alias.values()) cus.push(n); const rank = (n: string) => n === 'F.Cu' ? 0 : n === 'B.Cu' ? 999 : +(/\d+/.exec(n)?.[0] ?? 500); cus.sort((a, z) => rank(a) - rank(z)); if (!cus.length) cus.push('F.Cu', 'B.Cu');
  const layer = (n: string) => { n = alias.get(n) ?? n; if (/\.SilkS$/.test(n)) n = n[0] + '.Silk'; else if (/\.Silkscreen$/.test(n)) n = n[0] + '.Silk'; let k = inks.get(n); if (!k) inks.set(n, k = new Ink()); return k; };
  const setup = one(b, 'setup'), tb = one(b, 'title_block'), vars: Record<string, string> = { TITLE: str(one(tb, 'title')), REVISION: str(one(tb, 'rev')), ISSUE_DATE: str(one(tb, 'date')), COMPANY: str(one(tb, 'company')) }; for (const p of all(b, 'property')) vars[str(p, 1).toUpperCase()] = str(p, 2); for (const cm of all(tb, 'comment')) vars[`COMMENT${str(cm, 1)}`] = str(cm, 2);
  const holes: Hole[] = [], c: Ctx = { layer, copper: cus, holes, margin: num(one(setup, 'pad_to_mask_clearance')), vars }, openVias = /yes|true/.test(str(one(one(setup, 'pcbplotparams'), 'viasonmask'))), edges: Pt[][] = []; let parts = 0;
  // The outline may be drawn on the board or inside a footprint.
  const edge = (l: S, move: (p: Pt) => Pt) => { if (str(one(l, 'layer')) === 'Edge.Cuts') { const s = shape(l); if (s && s.p.length) edges.push(s.shut ? [...s.p, s.p[0]].map(move) : s.p.map(move)); } };
  for (const k of b) if (isL(k)) switch (k[0]) {
    case 'footprint': case 'module': { parts++; const at = one(k, 'at'), [ox, oy] = pt(at), d = num(at, 3); for (const g of k) if (isL(g)) edge(g, p => { const t = turn(p[0], p[1], d); return [t[0] + ox, t[1] + oy]; }); footprint(c, k); break; }
    case 'segment': layer(str(one(k, 'layer'))).line([pt(one(k, 'start')), pt(one(k, 'end'))], num(one(k, 'width'), 1, .2)); if (one(k, 'solder_mask_margin') || (one(k, 'layers') ?? []).length > 2) for (const n of spread(c, one(k, 'layers'))) layer(n).line([pt(one(k, 'start')), pt(one(k, 'end'))], num(one(k, 'width'), 1, .2) + (n.endsWith('.Mask') ? 2 * num(one(k, 'solder_mask_margin')) : 0)); break;
    case 'arc': for (const n of [...spread(c, one(k, 'layer')), ...spread(c, one(k, 'layers'))]) layer(n).line(arc3(pt(one(k, 'start')), pt(one(k, 'mid')), pt(one(k, 'end'))), num(one(k, 'width'), 1, .2)); break;
    case 'via': { const [x, y] = pt(one(k, 'at')), d = num(one(k, 'size'), 1, .6), dr = num(one(k, 'drill'), 1, d / 2), ls = spread(c, one(k, 'layers')).map(n => alias.get(n) ?? n), r = ls.map(rank), lo = Math.min(...r), hi = Math.max(...r); for (const n of cus) if (rank(n) >= lo && rank(n) <= hi || !ls.length) layer(n).dot(x, y, d / 2); const tent = one(k, 'tenting'), open = tent ? !flag(tent, 'front') : openVias; if (open) { layer('F.Mask').dot(x, y, d / 2); layer('B.Mask').dot(x, y, d / 2); } if (lo === 0 && hi === 999 || !ls.length) holes.push({ x, y, d: dr, plated: true, tented: !open }); break; }
    case 'zone': zone(c, k); break; case 'gr_text': text(c, k, str(k, 1), same, false); break; default: if (graphic(c, k, same)) edge(k, same);
  }
  const g = (n: string) => inks.get(n) ?? null, stackup = one(setup, 'stackup'), hue = (n: string) => str(one(all(stackup, 'layer').find(l => str(l, 1) === n), 'color')) || undefined, title = str(one(tb, 'title'));
  const more = ['F.Fab', 'B.Fab', 'F.CrtYd', 'B.CrtYd', 'Dwgs.User', 'Cmts.User'].flatMap(n => { const k = inks.get(n); return k ? [{ name: ({ 'F.Fab': 'Top assembly', 'B.Fab': 'Bottom assembly', 'F.CrtYd': 'Top courtyards', 'B.CrtYd': 'Bottom courtyards', 'Dwgs.User': 'Drawings', 'Cmts.User': 'Comments' } as Record<string, string>)[n], ink: k }] : []; });
  const p: Pcb = { outline: rings(edges), copper: cus.map((n, i) => ({ name: i === 0 ? 'Top copper' : i === cus.length - 1 ? 'Bottom copper' : `Inner copper ${i}`, ink: inks.get(n) ?? new Ink() })), mask: [g('F.Mask') ?? new Ink(), g('B.Mask') ?? new Ink()], silk: [g('F.Silk'), g('B.Silk')], paste: [g('F.Paste'), g('B.Paste')], holes, more, look: { mask: hue('F.Mask'), silk: hue('F.SilkS') ?? hue('F.Silkscreen'), finish: str(one(stackup, 'copper_finish')) }, facts: { Title: title || undefined, Parts: parts || undefined } };
  return show(p);
}
const TINT: Record<string, string> = { 'F.Cu': '#c83434', 'B.Cu': '#4d7fc4', 'F.Silk': '#f2eda1', 'B.Silk': '#e8b2a7', 'F.Fab': '#8f949b', 'B.Fab': '#585d84', 'F.CrtYd': '#c25bd0', 'B.CrtYd': '#26a5a0', 'Edge.Cuts': '#d0d2cd', 'Dwgs.User': '#a9a9a9', 'Cmts.User': '#5a78b4' };
export function modules(list: S[]): Opened {
  const items = list.slice(0, 3000).map(m => {
    const inks = new Map<string, Ink>(), layer = (n: string) => { n = n.replace(/\.(SilkS|Silkscreen)$/, '.Silk').replace(/\.Courtyard$/, '.CrtYd'); let k = inks.get(n); if (!k) inks.set(n, k = new Ink()); return k; }, holes: Hole[] = [], labels: { x: number; y: number; s: string; h: number }[] = [], name = str(m, 1).split(':').pop()!; footprint({ layer, copper: ['F.Cu', 'B.Cu'], holes, margin: 0, vars: { REFERENCE: 'REF**', VALUE: name }, labels }, m);
    const layers: Tinted[] = Object.keys(TINT).reverse().flatMap(n => { const k = inks.get(n); return k && !k.empty ? [{ name: n, ink: k, colour: TINT[n] }] : []; }), i = layers.findIndex(l => l.name === 'F.Cu'); if (i >= 0) layers.unshift(...layers.splice(i, 1)); return { name, layers, holes, labels };
  });
  const boards = gallery(items); if (!boards.length) throw new Error('This footprint is empty.'); const pads = list.reduce((a, m) => a + all(m, 'pad').length, 0); return { view: { kind: 'boards', background: DARK, boards }, facts: { Footprints: list.length > 1 ? list.length : undefined, Pads: pads || undefined, About: list.length === 1 ? str(one(list[0], 'descr')) || undefined : undefined } };
}
export function kicadMod({ bytes }: Input): Opened { const m = parse(decodeText(bytes)).filter((x): x is S => isL(x) && (x[0] === 'module' || x[0] === 'footprint')); if (!m.length) throw new Error('This is not a KiCad footprint.'); return modules(m); }
