// Specctra: the design an autorouter is given (.dsn) and the session it hands back (.ses).
import type { Input, Opened } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';
import { around, Ink, ngon, place, type Pt } from './ink.ts';
import { show, type Hole, type Pcb } from './board.ts';
import { all, isL, num, one, parse, str, type S } from './sexp.ts';

const MM: Record<string, number> = { inch: 25.4, mil: .0254, cm: 10, mm: 1, um: .001 };
const read = (b: Uint8Array) => { const t = decodeText(b), q = /\(string_quote\s+(\S)\s*\)/.exec(t.slice(0, 4000)); return parse(t, q?.[1] ?? '"'); };
/** Numbers from place i on, as points, y turned down. */
const run = (l: S, i: number, k: number): Pt[] => { const v = l.slice(i).filter((x): x is string => typeof x === 'string').map(Number).filter(Number.isFinite), o: Pt[] = []; for (let j = 0; j + 1 < v.length; j += 2) o.push([v[j] * k, -v[j + 1] * k]); return o; };
interface Form { layer: string; p: Pt[]; w: number; full: boolean }
function forms(l: S, k: number): Form[] {
  const out: Form[] = []; for (const sh of [...all(l, 'shape'), ...all(l, 'outline')]) for (const s of sh) if (isL(s)) {
    const layer = str(s, 1); if (s[0] === 'circle') { const d = num(s, 2) * k, c = run(s, 3, k)[0] ?? [0, 0]; out.push({ layer, p: place(ngon(d, 40), c[0], c[1]), w: 0, full: true }); } else if (s[0] === 'rect') { const [a, b] = run(s, 2, k); if (a && b) out.push({ layer, p: [a, [b[0], a[1]], b, [a[0], b[1]]], w: 0, full: true }); }
    else if (/^poly/.test(String(s[0]))) out.push({ layer, p: run(s, 3, k), w: num(s, 2) * k, full: true }); else if (s[0] === 'path') out.push({ layer, p: run(s, 3, k), w: num(s, 2) * k, full: false }); else if (s[0] === 'qarc') { const [a, b, c] = run(s, 3, k); if (a && b && c) out.push({ layer, p: around(a, b, c, false), w: num(s, 2) * k, full: false }); }
  } return out;
}
/** KiCad and its kin write a drill into the name of a via: Via[0-1]_800:400_um. */
const bore = (name: string) => { const m = /_([\d.]+):([\d.]+)_(um|mil|mm|inch)\b/.exec(name); return m ? +m[2] * MM[m[3]] : 0; };
interface Wire { net: string; layer: string; p: Pt[]; w: number; full: boolean } interface Via { stack: string; x: number; y: number; net: string }
function wiring(l: S | undefined, k: number, net = ''): { wires: Wire[]; vias: Via[] } {
  const wires: Wire[] = [], vias: Via[] = []; for (const w of l ?? []) if (isL(w)) { const n = str(one(w, 'net')) || net; if (w[0] === 'wire') { for (const s of w) if (isL(s)) { if (s[0] === 'path' || s[0] === 'polyline_path') wires.push({ net: n, layer: str(s, 1), p: run(s, 3, k), w: num(s, 2) * k, full: false }); else if (s[0] === 'polygon') wires.push({ net: n, layer: str(s, 1), p: run(s, 3, k), w: num(s, 2) * k, full: true }); else if (s[0] === 'qarc') { const [a, b, c] = run(s, 3, k); if (a && b && c) wires.push({ net: n, layer: str(s, 1), p: around(a, b, c, false), w: num(s, 2) * k, full: false }); } } } else if (w[0] === 'via') for (const q of run(w, 2, k)) vias.push({ stack: str(w, 1), x: q[0], y: q[1], net: n }); }
  return { wires, vias };
}
function board(d: S, routed?: { wires: Wire[]; vias: Via[]; stacks: Map<string, Form[]> }): Pcb {
  const unitOf = (l: S | undefined, or: number) => MM[str(one(l, 'unit'))] ?? MM[str(one(l, 'resolution'))] ?? or, U = unitOf(d, .0254), st = one(d, 'structure'), su = unitOf(st, U), lib = one(d, 'library'), lu = unitOf(lib, U), pu = unitOf(one(d, 'placement'), U);
  const names = all(st, 'layer').filter(l => !/^(jumper)$/.test(str(one(l, 'type')))).map(l => str(l, 1)); if (!names.length) names.push('Top', 'Bottom'); const last = names.length - 1, inks = names.map(() => new Ink()), on = (n: string) => n === 'signal' || n === 'pcb' || n === '*' ? names.map((_, i) => i) : names.includes(n) ? [names.indexOf(n)] : [];
  const outline: Pt[][] = []; const b = one(st, 'boundary'); for (const s of b ?? []) if (isL(s)) { if (s[0] === 'rect') { const [p, q] = run(s, 2, su); if (p && q) outline.push([p, [q[0], p[1]], q, [p[0], q[1]]]); } else outline.push(run(s, 3, su)); }
  const stacks = new Map(all(lib, 'padstack').map(p => [str(p, 1), forms(p, unitOf(p, lu))])); for (const [k, v] of routed?.stacks ?? []) if (!stacks.has(k)) stacks.set(k, v); const images = new Map(all(lib, 'image').map(i => [str(i, 1), i])), netOf = new Map<string, string>(); for (const n of all(one(d, 'network'), 'net')) for (const p of [...all(n, 'pins'), ...all(n, 'order')]) for (const q of p.slice(1)) if (typeof q === 'string') netOf.set(q, str(n, 1));
  const silk: [Ink, Ink] = [new Ink(), new Ink()], mask: [Ink, Ink] = [new Ink(), new Ink()], holes: Hole[] = [], bits: { layer: number; p: Pt[]; w: number; full: boolean; net: string }[] = []; let parts = 0;
  for (const c of all(one(d, 'placement'), 'component')) for (const pl of all(c, 'place')) {
    const im = images.get(str(c, 1)); if (!im) continue; parts++; const ref = str(pl, 1), x = num(pl, 2) * pu, y = -num(pl, 3) * pu, back = str(pl, 4) === 'back', deg = num(pl, 5), iu = unitOf(im, lu), move = (p: Pt[]) => place(p, x, y, deg, back);
    for (const o of forms(im, iu)) { const ink = silk[back ? 1 : 0]; if (o.full && !o.w) ink.fill(move(o.p)); else ink.line(move(o.p), o.w || .15); }
    for (const pin of all(im, 'pin')) { const rot = num(one(pin, 'rotate')), q = pin.slice(2).filter((v): v is string => typeof v === 'string'), at: Pt = [Number(q[1]) * iu, -Number(q[2]) * iu], net = netOf.get(`${ref}-${q[0]}`) ?? `${ref}-${q[0]}`, sh = stacks.get(str(pin, 1)) ?? [], done = new Set<number>(); for (const s of sh) { const p = move(place(s.p, at[0], at[1], rot)); for (let i of on(s.layer)) { if (back) i = last - i; bits.push({ layer: i, p, w: s.w, full: s.full, net }); done.add(i); if (i === 0 || i === last) { const m = mask[i ? 1 : 0]; if (s.full) m.fill(p); else m.line(p, s.w); } } } }
  }
  const wi = routed ?? wiring(one(d, 'wiring'), unitOf(one(d, 'wiring'), U)); for (const w of wi.wires) for (const i of on(w.layer)) bits.push({ layer: i, p: w.p, w: w.w, full: w.full, net: w.net });
  for (const v of wi.vias) { for (const s of stacks.get(v.stack) ?? []) for (const i of on(s.layer)) bits.push({ layer: i, p: place(s.p, v.x, v.y), w: s.w, full: s.full, net: v.net }); const h = bore(v.stack); if (h) holes.push({ x: v.x, y: v.y, d: h, plated: true, tented: true }); }
  // A poured area stops short of everything that belongs to another net.
  const gap = Math.min(1, Math.max(.1, num(one(one(st, 'rule'), 'clearance') ?? one(one(st, 'rule'), 'clear'), 1, .2 / su) * su));
  for (const pl of all(st, 'plane').slice(0, 200)) { const net = str(pl, 1); for (const s of pl) if (isL(s) && s[0] === 'polygon') for (const i of on(str(s, 1))) { const k = new Ink(); k.fill(run(s, 3, su)); k.erase(true); for (const o of bits) if (o.layer === i && o.net !== net) { if (o.full) k.fill(o.p, [], o.w / 2 + gap); else k.line(o.p, o.w + 2 * gap); } inks[i].take(k); } }
  for (const o of bits) if (o.full) inks[o.layer].fill(o.p, [], o.w / 2); else inks[o.layer].line(o.p, o.w || .1);
  return { outline, copper: names.map((n, i) => ({ name: i === 0 ? 'Top copper' : i === last ? 'Bottom copper' : n, ink: inks[i] })), mask, silk, holes, facts: { Parts: parts || undefined, Nets: all(one(d, 'network'), 'net').length || undefined, Tracks: wi.wires.length || 'not routed yet' } };
}
export function specctraDsn({ bytes }: Input): Opened { const d = read(bytes).find((x): x is S => isL(x) && /^pcb$/i.test(String(x[0]))); if (!d) throw new Error('This is not a Specctra design.'); return show(board(d)); }
export async function specctraSes(inp: Input): Promise<Opened> {
  const s = read(inp.bytes).find((x): x is S => isL(x) && x[0] === 'session'); if (!s) throw new Error('This is not a Specctra session.');
  const r = one(s, 'routes'), res = one(r, 'resolution'), k = (MM[str(res)] ?? .0254) / (num(res, 2, 1) || 1), wires: Wire[] = [], vias: Via[] = []; for (const n of all(one(r, 'network_out'), 'net')) { const w = wiring(n, k, str(n, 1)); wires.push(...w.wires); vias.push(...w.vias); } if (!wires.length && !vias.length) throw new Error('This session has no routed tracks.');
  const stacks = new Map(all(one(r, 'library_out'), 'padstack').map(p => [str(p, 1), forms(p, k)])), base = (str(one(s, 'base_design')) || inp.name.replace(/\.ses$/i, '.dsn')).split(/[\\/]/).pop()!; const b = await inp.sibling(base).catch(() => null), d = b && read(b).find((x): x is S => isL(x) && /^pcb$/i.test(String(x[0]))); if (d) return show(board(d, { wires, vias, stacks }));
  const layers = [...new Set(wires.map(w => w.layer))], rank = (n: string) => /^(f|front|top|comp)/i.test(n) ? 0 : /^(b|back|bot|sold)/i.test(n) ? 99 : 50; layers.sort((a, z) => rank(a) - rank(z)); if (layers.length === 1) layers.splice(rank(layers[0]) === 99 ? 0 : 1, 0, 'Other side');
  const copper = layers.map((name, i) => { const ink = new Ink(); for (const w of wires) if (w.layer === name) { if (w.full) ink.fill(w.p); else ink.line(w.p, w.w || .1); } for (const v of vias) for (const f of (stacks.get(v.stack) ?? []).filter(f => f.layer === name)) ink.fill(place(f.p, v.x, v.y)); return { name: i === 0 ? 'Top copper' : i === layers.length - 1 ? 'Bottom copper' : name, ink }; }), blank: [Ink, Ink] = [new Ink(), new Ink()];
  const o = show({ outline: [], copper, mask: blank, silk: [null, null], holes: vias.flatMap(v => { const d = bore(v.stack); return d ? [{ x: v.x, y: v.y, d, plated: true, tented: true }] : []; }), facts: { Nets: all(one(r, 'network_out'), 'net').length, Tracks: wires.length, Parts: `in ${base}` } }); return o;
}
