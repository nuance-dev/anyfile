// A network as one picture. The file says what feeds what; this decides where things stand.
// Long networks are folded into columns wherever a single line carries everything on, so that the whole of it fits a window.
import type { View } from '../../core/types.ts';
import { box, cut, INK, kindOf, n1, PAPER, sheet, SOFT, tail, text, TONE, top, width, WIRE, type Kind } from './draw.ts';

export interface Op { op: string; name?: string; inputs: string[]; outputs: string[]; /** Few, in plain words: ["kernel", "3 × 3"] */ attrs?: [string, string][]; /** What it learned: ["weights", "64 × 3 × 7 × 7"] */ weights?: [string, string][]; /** An activation that is part of it. */ act?: string; kind?: Kind }
export interface Port { name: string; shape?: string }
export interface Net { name?: string; ops: Op[]; inputs: Port[]; outputs: Port[]; shapes?: Map<string, string> }

interface Card { op?: Op; port?: Port; end?: boolean; strips: Op[]; lines: [string, string][]; title: string; sub: string; w: number; h: number; x: number; y: number; kind: Kind; tags: { t: string; out: boolean }[] }
interface Edge { a: number; b: number; label: string; key: string }
interface Seg { cards: number[]; edges: Edge[]; w: number; h: number; inX: number; outX: number; from: number; to: number; label: string; wires: { d: string; tip?: [number, number]; label?: string; at?: [number, number] }[]; x: number; y: number }
type Pt = [number, number];

const HEAD = 27, ROW = 17, STRIP = 20, TAG = 18;
const nice = (s: string) => s.replace(/^aten::|^onnx::|^prim::/, '').slice(0, 60);

/** Conv_12 says no more than Conv. */
const same = (name: string, op: string) => { const f = (s: string) => s.toLowerCase().replace(/[^a-z]/g, ''), a = f(name), b = f(op); return !a || a === b || a.length > 3 && (b.startsWith(a) || a.startsWith(b) && a.length < b.length + 8); };
function card(op: Op | undefined, port?: Port, end = false): Card {
  const c: Card = { op, port, end, strips: [], lines: [], title: '', sub: '', w: 0, h: 0, x: 0, y: 0, kind: 'data', tags: [] };
  if (port) { c.title = tail(port.name || (end ? 'output' : 'input'), 12, 240); c.sub = port.shape ? cut(port.shape, 11, 240) : ''; return c; }
  c.title = nice(op!.op); c.kind = op!.kind ?? kindOf(op!.op); const nm = op!.name ?? ''; c.sub = nm && nm.length <= 34 && !same(nm, op!.op) ? nm : '';
  for (const [k, v] of (op!.attrs ?? []).slice(0, 6)) c.lines.push([k, cut(v, 11, 190)]); for (const [k, v] of (op!.weights ?? []).slice(0, 8)) c.lines.push([k, cut(v, 11, 190)]); if ((op!.weights?.length ?? 0) > 8) c.lines.push(['', `and ${op!.weights!.length - 8} more`]);
  return c;
}
function measure(c: Card) {
  if (c.port) { c.w = Math.ceil(Math.max(64, width(c.title, 12, true) + 28, width(c.sub, 11) + 28)); c.h = c.sub ? 38 : 26; }
  else {
    let w = width(c.title, 12.5, true) + (c.sub ? width(c.sub, 11) + 14 : 0) + 24; for (const [k, v] of c.lines) w = Math.max(w, width(k, 11) + width(v, 11) + 24 + (k ? 14 : 0)); for (const s of c.strips) w = Math.max(w, width(nice(s.op), 11, true) + (s.attrs?.[0] ? width(cut(brief(s), 10.5, 150), 10.5) + 12 : 0) + 24);
    c.w = Math.ceil(Math.max(96, w)); c.h = HEAD + (c.lines.length ? c.lines.length * ROW + 9 : 0) + c.strips.length * STRIP;
  }
  if (c.tags.length) { const w = c.tags.reduce((a, t) => a + width(t.t, 10.5, true) + 14, 0); c.w = Math.max(c.w, Math.ceil(w) + 8); }
}
const brief = (s: Op) => s.attrs?.length ? s.attrs[0][1] : '';
const taps = (c: Card, out: boolean) => c.tags.filter(t => t.out === out);

/** Tags stand on the edge of a card: where a far-away line would have come in or gone out. */
function drawTags(c: Card): string { let s = ''; for (const out of [false, true]) { const l = taps(c, out); let x = c.x + 6; for (const t of l) { const w = width(t.t, 10.5, true) + 10, y = out ? c.y + c.h - TAG / 2 + 1 : c.y - TAG / 2 - 1; s += box(x, y, w, TAG - 2, 8, out ? '#3a3f49' : '#fff', '#3a3f49') + text(x + w / 2, y + 11.7, t.t, 10.5, out ? '#fff' : '#3a3f49', { b: true, a: 'middle' }); x += w + 4; } } return s; }
function draw(c: Card): string {
  const { x, y, w, h } = c;
  if (c.port) return box(x, y, w, h, 13, '#2b2f38') + (c.sub ? text(x + w / 2, y + 16, c.title, 12, '#fff', { b: true, a: 'middle' }) + text(x + w / 2, y + 30, c.sub, 11, '#b9bfca', { a: 'middle' }) : text(x + w / 2, y + 17.3, c.title, 12, '#fff', { b: true, a: 'middle' })) + drawTags(c);
  const [tint, edge, ink] = TONE[c.kind], bare = !c.lines.length && !c.strips.length; let s = box(x, y, w, h, 8, bare ? tint : '#fff', edge) + (bare ? '' : top(x + .5, y + .5, w - 1, HEAD - .5, 7.5, tint));
  s += text(x + 12, y + 18, c.title, 12.5, ink, { b: true }) + (c.sub ? text(x + w - 12, y + 18, c.sub, 11, ink, { a: 'end' }) : ''); let q = y + HEAD + 16;
  for (const [k, v] of c.lines) { s += k ? text(x + 12, q, k, 11, SOFT) + text(x + w - 12, q, v, 11, INK, { a: 'end' }) : text(x + 12, q, v, 11, SOFT); q += ROW; } q = y + HEAD + (c.lines.length ? c.lines.length * ROW + 9 : 0);
  c.strips.forEach((o, i) => { const [t, , k] = TONE[o.kind ?? kindOf(o.op)], last = i === c.strips.length - 1; s += last ? `<path d="M${n1(x + .5)} ${n1(q)}H${n1(x + w - .5)}V${n1(q + STRIP - 8)}a7.5 7.5 0 0 1 -7.5 7.5H${n1(x + 8)}a7.5 7.5 0 0 1 -7.5 -7.5Z" fill="${t}"/>` : box(x + .5, q, w - 1, STRIP, 0, t); s += `<path d="M${n1(x + .5)} ${n1(q)}H${n1(x + w - .5)}" stroke="#fff"/>` + text(x + 12, q + 14, nice(o.op), 11, k, { b: true }) + (brief(o) ? text(x + w - 12, q + 14, cut(brief(o), 10.5, 150), 10.5, k, { a: 'end' }) : ''); q += STRIP; });
  return s + drawTags(c);
}

const QUIET = new Set<Kind>(['act', 'shape']);
/** Cards in the order of the work, and what runs between them. Small steps that only follow one another are folded into the card before. */
function build(net: Net): { cards: Card[]; edges: Edge[] } {
  const ops = net.ops, made = new Map<string, number>(); ops.forEach((o, i) => o.outputs.forEach(t => { if (t && !made.has(t)) made.set(t, i); }));
  const uses = new Map<string, number>(); for (const o of ops) for (const t of new Set(o.inputs)) uses.set(t, (uses.get(t) ?? 0) + 1); for (const p of net.outputs) uses.set(p.name, (uses.get(p.name) ?? 0) + 1);
  // Order: as in the file, except that nothing stands before what feeds it.
  const order: number[] = [], state = new Uint8Array(ops.length);
  for (let r = 0; r < ops.length; r++) { if (state[r]) continue; const stack: [number, number][] = [[r, 0]]; state[r] = 1; while (stack.length) { const f = stack[stack.length - 1], ins = ops[f[0]].inputs; if (f[1] < ins.length) { const m = made.get(ins[f[1]++]); if (m !== undefined && !state[m]) { state[m] = 1; stack.push([m, 0]); } } else { state[f[0]] = 2; order.push(f[0]); stack.pop(); } } }
  const cards: Card[] = [], home = new Map<number, number>(), given = new Map(net.inputs.map(p => [p.name, p])), edges: Edge[] = [], pills = new Map<string, number>(), lastOut = new Map<number, string>();
  for (const i of order) {
    const o = ops[i], kind = o.kind ?? kindOf(o.op), ins = [...new Set(o.inputs)].filter(t => t && (made.has(t) || given.has(t))), only = ins.length === 1 ? made.get(ins[0]) : undefined, to = only === undefined ? undefined : home.get(only);
    if (to !== undefined && only !== i && uses.get(ins[0]) === 1 && ops[only!].outputs.filter(t => uses.has(t)).length === 1 && lastOut.get(to) === ins[0] && (kind === 'norm' ? !o.weights?.length || cards[to].kind === 'learn' : !o.weights?.length && QUIET.has(kind)) && cards[to].strips.length < 7) { cards[to].strips.push(o); home.set(i, to); lastOut.set(to, o.outputs[0]); continue; }
    const at = ins.filter(t => !made.has(t)).map(t => { let p = pills.get(t); if (p === undefined || cards.length - p > 8) { p = cards.length; cards.push(card(undefined, given.get(t))); pills.set(t, p); } return [t, p] as const; });
    const me = cards.length, c = card(o); if (o.act) c.strips.push({ op: o.act, inputs: [], outputs: [] }); cards.push(c); home.set(i, me); lastOut.set(me, o.outputs.find(t => uses.has(t)) ?? '');
    for (const [t, p] of at) edges.push({ a: p, b: me, label: '', key: t }); for (const t of ins) { const m = made.get(t); if (m !== undefined && m !== i && home.has(m)) edges.push({ a: home.get(m)!, b: me, label: net.shapes?.get(t) ?? '', key: t }); }
  }
  for (const p of net.outputs) { const m = made.get(p.name); if (m === undefined && !given.has(p.name)) continue; const me = cards.length; cards.push(card(undefined, p, true)); if (m !== undefined) edges.push({ a: home.get(m)!, b: me, label: '', key: p.name }); else if (pills.has(p.name)) edges.push({ a: pills.get(p.name)!, b: me, label: '', key: p.name }); }
  return { cards, edges: edges.filter(e => e.a < e.b) };
}

const letters = (n: number) => { let s = ''; n++; while (n > 0) { s = String.fromCharCode(65 + (n - 1) % 26) + s; n = (n - 1) / 26 | 0; } return s; };
/** Cuts the row of cards wherever only one source is still being waited for. */
function split(n: number, edges: Edge[]): number[] {
  const reach = new Map<number, number>(); for (const e of edges) reach.set(e.a, Math.max(reach.get(e.a) ?? 0, e.b));
  const cover = new Int32Array(n + 2); for (const [a, b] of reach) { cover[a + 1]++; cover[b + 1]--; } const cuts = [0]; let open = 0;
  for (let i = 1; i < n; i++) { open += cover[i]; if (open <= 1) cuts.push(i); } cuts.push(n); return cuts;
}

type Viz = { layout(dot: string, format: 'json', engine: 'dot'): string };
let viz: Promise<Viz> | undefined;
const engine = async (): Promise<Viz> => { const { Graphviz } = await import('@hpcc-js/wasm-graphviz'); return viz ??= Graphviz.load() as unknown as Promise<Viz>; };

const inch = (v: number) => (v / 72).toFixed(4);
async function place(seg: Seg, cards: Card[], many: boolean) {
  const { cards: ids, edges, from, to } = seg;
  if (ids.length === 1 && !edges.length) { const c = cards[ids[0]]; c.x = 0; c.y = 0; seg.w = c.w; seg.h = c.h; seg.inX = seg.outX = c.w / 2; return; }
  let s = `digraph{rankdir=TB;nodesep=.32;ranksep=.36;outputorder=nodesfirst;splines=${ids.length > 500 ? 'polyline' : 'spline'};${ids.length > 150 ? 'nslimit=2;nslimit1=2;mclimit=.4;' : ''}node[shape=box,fixedsize=true,label=""];edge[dir=none];`;
  for (const i of ids) { const c = cards[i], t = c.tags.length ? 8 : 0; s += `n${i}[width=${inch(c.w)},height=${inch(c.h + t * 2)}];`; } if (from) s += '{rank=source;i[shape=point,width=.01,height=.01];}'; if (to) s += '{rank=sink;o[shape=point,width=.01,height=.01];}';
  const all = edges.slice(); all.forEach((e, k) => { const lw = e.label && !many ? width(e.label, 10.5) + 10 : 0; s += `${e.a < 0 ? 'i' : `n${e.a}`}->${e.b < 0 ? 'o' : `n${e.b}`}[id="e${k}"${e.a < 0 || e.b < 0 ? ',weight=8' : ''}${lw ? `,label=<<TABLE BORDER="0" CELLBORDER="0" CELLPADDING="0" CELLSPACING="0" FIXEDSIZE="TRUE" WIDTH="${Math.ceil(lw)}" HEIGHT="15"><TR><TD></TD></TR></TABLE>>` : ''}];`; });
  const j = JSON.parse((await engine()).layout(`${s}}`, 'json', 'dot')) as { bb: string; objects?: { name: string; pos?: string }[]; edges?: { id?: string; pos?: string; lp?: string }[] }, [, , W, H] = j.bb.split(',').map(Number), pt = (t: string): Pt => { const [x, y] = t.split(',').map(Number); return [x, H - y]; };
  seg.w = W; seg.h = H; seg.inX = seg.outX = W / 2;
  for (const o of j.objects ?? []) { if (!o.pos) continue; const [x, y] = pt(o.pos); if (o.name === 'i') seg.inX = x; else if (o.name === 'o') seg.outX = x; else { const c = cards[+o.name.slice(1)]; c.x = x - c.w / 2; c.y = y - c.h / 2; } }
  for (const e of j.edges ?? []) { const g = all[+(e.id ?? '').slice(1)]; if (!g || !e.pos) continue; const p = e.pos.split(/\s+/).filter(q => !/^[es],/.test(q)).map(pt); if (p.length < 4) continue; let d = `M${g.a < 0 ? `${n1(seg.inX)} 0L` : ''}${p[0].map(n1).join(' ')}`; for (let i = 1; i + 2 < p.length; i += 3) d += `C${p.slice(i, i + 3).map(q => q.map(n1).join(' ')).join(' ')}`; if (g.b < 0) d += `L${n1(seg.outX)} ${n1(H)}`; seg.wires.push({ d, tip: g.b < 0 ? undefined : p[p.length - 1], label: many ? '' : g.label, at: e.lp ? pt(e.lp) : undefined }); }
}
const tip = ([x, y]: Pt) => `<path d="M${n1(x - 4)} ${n1(y - 6)}L${n1(x)} ${n1(y)}L${n1(x + 4)} ${n1(y - 6)}Z" fill="${WIRE}"/>`;
const wire = (d: string) => `<path d="${d}" fill="none" stroke="${WIRE}" stroke-width="1.3"/>`;

type Board = Extract<View, { kind: 'boards' }>['boards'][number];
export const MOST = 6000;
async function one(net: Net, page?: string): Promise<Board[]> {
  if (net.ops.length > 30000) throw new Error('too many steps to draw'); const { cards, edges } = build(net), n = cards.length; if (!n) throw new Error('This network has no steps'); if (n > MOST) throw new Error('too many steps to draw');
  // Lines that would run past many cards become pairs of tags instead.
  let near = edges, cuts: number[] = []; const spans = n > 40 ? [16, 9, 6, 4, 2] : [Infinity, 9, 4];
  for (const most of spans) { near = edges.filter(e => e.b - e.a <= most); cuts = split(n, near); let big = 0; for (let i = 1; i < cuts.length; i++) big = Math.max(big, cuts[i] - cuts[i - 1]); if (big <= (n > 40 ? 70 : 40)) break; }
  if (near.length < edges.length) { const kept = new Set(near), tag = new Map<string, string>(); for (const e of edges) { if (kept.has(e)) continue; let t = tag.get(e.key); if (!t) { tag.set(e.key, t = letters(tag.size)); cards[e.a].tags.push({ t, out: true }); } if (!cards[e.b].tags.some(q => !q.out && q.t === t)) cards[e.b].tags.push({ t, out: false }); } }
  cards.forEach(measure); const many = edges.length > 1500, segs: Seg[] = [], where = new Int32Array(n); for (let i = 1; i < cuts.length; i++) for (let k = cuts[i - 1]; k < cuts[i]; k++) where[k] = i - 1;
  for (let i = 1; i < cuts.length; i++) segs.push({ cards: Array.from({ length: cuts[i] - cuts[i - 1] }, (_, k) => cuts[i - 1] + k), edges: [], w: 0, h: 0, inX: 0, outX: 0, from: 0, to: 0, label: '', wires: [], x: 0, y: 0 });
  for (const e of near) { const a = where[e.a], b = where[e.b]; if (a === b) { segs[a].edges.push(e); continue; } if (!segs[a].edges.some(q => q.a === e.a && q.b < 0)) { segs[a].edges.push({ ...e, b: -1, label: '' }); segs[a].to = 1; if (e.label) segs[a].label = e.label; } for (let k = a + 1; k < b; k++) if (!segs[k].edges.some(q => q.a < 0 && q.b < 0)) { segs[k].edges.push({ a: -1, b: -1, label: '', key: e.key }); segs[k].from = segs[k].to = 1; } segs[b].edges.push({ ...e, a: -1, label: '' }); segs[b].from = 1; }
  for (const s of segs) if (s.cards.length === 1 && s.edges.every(e => (e.a < 0) !== (e.b < 0))) s.edges = []; for (const s of segs) await place(s, cards, many);
  // Columns: the number of them that shows the whole at the largest size.
  const linked = (i: number) => i > 0 && segs[i - 1].to > 0 && segs[i].from > 0, gap = (i: number) => linked(i) ? segs[i - 1].edges.length || segs[i].edges.length ? segs[i - 1].label && !many ? 20 : 4 : segs[i - 1].label && !many ? 36 : 26 : 34, side = 64;
  const tall = segs.reduce((a, s, i) => a + s.h + (i ? gap(i) : 0), 0), least = Math.max(...segs.map(s => s.h)); let best: { cols: number[][]; s: number } | null = null; const tried = new Set<number>();
  const extents = (l: number[]) => { let x = 0, lo = Infinity, hi = -Infinity; const at = l.map((i, k) => { const s = segs[i]; const left = k && linked(i) ? x - s.inX : -s.w / 2; x = left + s.outX; lo = Math.min(lo, left); hi = Math.max(hi, left + s.w, s.label && !many && k < l.length - 1 ? x + 14 + width(s.label, 10.5) : -Infinity); return left; }); return { at, lo, hi }; };
  for (let c = 1; c <= 80; c++) {
    const H = Math.max(least, tall / c * 1.02), cols: number[][] = [[]]; let h = 0; segs.forEach((s, i) => { const l = cols[cols.length - 1], add = s.h + (l.length ? gap(i) : 0); if (l.length && h + add > H) { cols.push([i]); h = s.h; } else { l.push(i); h += add; } });
    if (tried.has(cols.length)) { if (H === least) break; continue; } tried.add(cols.length); const W = cols.reduce((a, l) => { const e = extents(l); return a + e.hi - e.lo + side; }, -side), high = Math.max(...cols.map(l => l.reduce((a, i, k) => a + segs[i].h + (k ? gap(i) : 0), 0))), s = Math.min(1040 / W, 640 / high, 1.15); if (!best || s > best.s * 1.04) best = { cols, s };
  }
  const boards: Board[] = [], links: string[] = [], marks: string[] = []; let X = 0, H = 0, prev: { x: number; y: number } | null = null;
  for (const l of best!.cols) {
    const { at, lo, hi } = extents(l); let y = 0, body = '', wires = '', labels = '';
    l.forEach((i, k) => {
      const s = segs[i]; if (k) { const g = gap(i); if (linked(i)) { const x = at[k] - lo + s.inX; wires += wire(`M${n1(x)} ${n1(y)}V${n1(y + g)}`) + (s.edges.length ? '' : tip([x, y + g])); if (segs[i - 1].label && !many) labels += text(x + 7, y + g / 2 + 4, segs[i - 1].label, 10.5, SOFT); } y += g; }
      s.x = at[k] - lo; s.y = y; wires += `<g transform="translate(${n1(s.x)} ${n1(s.y)})">${s.wires.map(w => wire(w.d) + (w.tip ? tip(w.tip) : '')).join('')}</g>`; labels += s.wires.map(w => w.label && w.at ? text(s.x + w.at[0], s.y + w.at[1] + 4, w.label, 10.5, SOFT, { a: 'middle', halo: true }) : '').join('');
      for (const c of s.cards) { cards[c].x += s.x; cards[c].y += s.y; body += draw(cards[c]); } y += s.h;
    });
    const f = segs[l[0]], z = segs[l[l.length - 1]], w = hi - lo, inAt = X + f.x + f.inX;
    if (prev && linked(l[0])) { const g = X - side / 2, r = 12, p: { x: number; y: number } = prev, b = p.y + 20; links.push(wire(`M${n1(p.x)} ${n1(p.y)}V${n1(b - r)}a${r} ${r} 0 0 0 ${r} ${r}H${n1(g - r)}a${r} ${r} 0 0 0 ${r} ${-r}V${n1(-20 + r)}a${r} ${r} 0 0 1 ${r} ${-r}H${n1(inAt - r)}a${r} ${r} 0 0 1 ${r} ${r}V0`)); if (!f.edges.length) marks.push(tip([inAt, 0])); }
    boards.push({ x: X - 4, y: -14, w: w + 8, h: y + 28, svg: sheet(w + 8, y + 28, wires + labels + body, -4, -14), page }); prev = { x: X + z.x + z.outX, y }; H = Math.max(H, y); X += w + side;
  }
  const W = X - side; return links.length ? [{ x: -30, y: -34, w: W + 60, h: H + 68, svg: sheet(W + 60, H + 68, links.join('') + marks.join(''), -30, -34), page }, ...boards] : boards;
}

export async function network(nets: Net[]): Promise<View> {
  const named = nets.length > 1, out: Board[] = []; for (const [i, n] of nets.slice(0, 24).entries()) { try { out.push(...await one(n, named ? n.name || `Part ${i + 1}` : undefined)); } catch (e) { if (!named) throw e; } } if (!out.length) throw new Error('This network has no steps');
  return { kind: 'boards', boards: out, background: PAPER };
}
