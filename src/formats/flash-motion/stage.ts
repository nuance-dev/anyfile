// The Flash way of telling time: symbols with their own timelines inside timelines, put on numbered depths. Shared by compiled films and their sources.
import type { Opened, View } from '../../core/types.ts';
import { clock, fitting, shoot, topPng } from './kit.ts';
import { Canvas, extent, mul, ONE, scaleOf, tint2, tinted, type Blend, type Line, type Mat, type Paint, type Path, type Rgba, type Tint } from './paint.ts';

export interface Group { fills: { path: Path; paint: Paint; even?: boolean; loose?: boolean }[]; lines: { path: Path; paint: Paint; line: Line }[] }
export type Filter = { kind: 'blur'; x: number; y: number; passes: number } | { kind: 'shadow'; color: Rgba; x: number; y: number; dx: number; dy: number; strength: number; passes: number; inner: boolean; knock: boolean; hide: boolean } | { kind: 'bevel'; light: Rgba; dark: Rgba; x: number; y: number; dx: number; dy: number; strength: number; passes: number; inner: boolean; outer: boolean; knock: boolean } | { kind: 'ramp'; stops: [number, Rgba][]; x: number; y: number; dx: number; dy: number; strength: number; passes: number; inner: boolean; outer: boolean; knock: boolean; bevel: boolean } | { kind: 'matrix'; m: number[] };
export interface Put { depth: number; id?: number; move?: boolean; gone?: boolean; m?: Mat; tint?: Tint | null; ratio?: number; clip?: number; filters?: Filter[]; blend?: Blend; hidden?: boolean; first?: number; hold?: boolean }
export interface Timeline { frames: Put[][]; acts: Map<number, { stop?: boolean; to?: number | string }>; labels: Map<string, number> }
export type Char = { kind: 'shape'; groups: Group[]; box?: number[] } | { kind: 'morph'; at(ratio: number): Group[]; box?: number[] } | { kind: 'sprite'; time: Timeline } | { kind: 'button'; up: Put[] };
export interface Movie { w: number; h: number; x: number; y: number; fps: number; back: Rgba; root: Timeline; chars: Map<number, Char>; names: Map<number, string> }

interface Inst { put: Put; char: Char; born: number; frame: number; playing: boolean; kids: Map<number, Inst> }
const empty = (): Timeline => ({ frames: [[]], acts: new Map(), labels: new Map() });
export const timeline = (frames: Put[][]): Timeline => ({ ...empty(), frames: frames.length ? frames : [[]] });

export class Player {
  readonly mv: Movie; root: Inst; ended = false; held = 0; private live = 0; private pool: Canvas[] = [];
  constructor(mv: Movie, time = mv.root) { this.mv = mv; this.root = { put: { depth: 0 }, char: { kind: 'sprite', time }, born: 0, frame: 0, playing: true, kids: new Map() }; this.apply(this.root, 0, 0); this.act(this.root, true); }

  private make(p: Put, born: number, deep: number): Inst | null {
    const char = this.mv.chars.get(p.id!); if (!char || deep > 40 || ++this.live > 60000) return null; const i: Inst = { put: { ...p }, char, born, frame: 0, playing: true, kids: new Map() };
    if (char.kind === 'sprite') { i.frame = Math.min(p.first ?? 0, char.time.frames.length - 1); if (p.hold) i.playing = false; for (let f = 0; f <= i.frame; f++) this.apply(i, f, deep + 1); if (!p.hold) this.act(i, false); } else if (char.kind === 'button') for (const q of char.up) { const k = this.make(q, 0, deep + 1); if (k) i.kids.set(q.depth, k); } return i;
  }
  private apply(i: Inst, f: number, deep: number) { if (i.char.kind !== 'sprite') return; for (const p of i.char.time.frames[f] ?? []) this.put(i, p, f, deep); }
  private put(i: Inst, p: Put, f: number, deep: number) {
    if (p.gone) { i.kids.delete(p.depth); return; } const was = i.kids.get(p.depth);
    if (p.move && was) { const q = { ...was.put, ...p }; if (p.id !== undefined && p.id !== was.put.id) { const n = this.make(q, f, deep); if (n) i.kids.set(p.depth, n); } else was.put = q; } else if (p.id !== undefined) { const n = this.make(p, f, deep); if (n) i.kids.set(p.depth, n); else i.kids.delete(p.depth); }
  }
  /** Jump back: what is still there from the same moment keeps its own time. */
  private rewind(i: Inst, f: number, deep: number) {
    if (i.char.kind !== 'sprite') return; const want = new Map<number, { p: Put; born: number }>(); for (let k = 0; k <= f; k++) for (const p of i.char.time.frames[k]) { if (p.gone) want.delete(p.depth); else { const w = want.get(p.depth); if (p.move && w) want.set(p.depth, { p: { ...w.p, ...p }, born: p.id !== undefined && p.id !== w.p.id ? k : w.born }); else if (p.id !== undefined) want.set(p.depth, { p, born: k }); } }
    for (const d of [...i.kids.keys()]) if (!want.has(d)) i.kids.delete(d); for (const [d, { p, born }] of want) { const was = i.kids.get(d); if (was && was.born === born && was.put.id === p.id) was.put = { ...p }; else { const n = this.make(p, born, deep); if (n) i.kids.set(d, n); else i.kids.delete(d); } }
  }
  private act(i: Inst, root: boolean) {
    if (i.char.kind !== 'sprite') return; for (let n = 0; n < 4; n++) { const a = i.char.time.acts.get(i.frame); if (!a) return; if (a.stop) i.playing = false; else if (a.to !== undefined) i.playing = true; if (a.to === undefined) return;
      const to = typeof a.to === 'string' ? i.char.time.labels.get(a.to) : a.to; if (to === undefined || to === i.frame || to < 0 || to >= i.char.time.frames.length) return; if (root && to < i.frame) { this.ended = true; i.playing = false; return; } if (to > i.frame) while (i.frame < to) this.apply(i, ++i.frame, 1); else { i.frame = to; this.rewind(i, to, 1); } }
  }
  private step(i: Inst, deep: number) {
    if (deep > 40) return; const old = [...i.kids.values()]; if (i.char.kind === 'sprite' && i.playing && i.char.time.frames.length > 1) { if (i.frame + 1 >= i.char.time.frames.length) { i.frame = 0; this.rewind(i, 0, deep); } else this.apply(i, ++i.frame, deep); this.act(i, false); } for (const k of old) this.step(k, deep + 1);
  }
  /** Frames left until every symbol on stage has shown itself once. */
  private rest(i: Inst, deep = 0): number { if (deep > 40) return 0; let n = 0; if (i.char.kind === 'sprite' && i.playing && i !== this.root) { const t = i.char.time; let e = i.frame; while (e < t.frames.length - 1 && !t.acts.get(e)?.stop) e++; n = e - i.frame; } for (const k of i.kids.values()) n = Math.max(n, this.rest(k, deep + 1)); return n; }
  /** One frame on. A main timeline that waits for a click waits a moment, then goes on: the rest of it is worth seeing too. */
  tick() {
    const r = this.root, t = (r.char as Extract<Char, { kind: 'sprite' }>).time, last = r.frame >= t.frames.length - 1, old = [...r.kids.values()];
    if (!this.ended && !this.held && (last || !r.playing)) { const fps = this.mv.fps, rest = this.rest(r); this.held = last ? Math.min(rest, fps * 60) + 1 : Math.max(Math.round(fps), Math.min(rest, fps * 90)) + 1; }
    if (this.held) { if (--this.held === 0) { if (last) this.ended = true; else r.playing = true; } } if (!this.held && !this.ended && r.playing && !last) { this.apply(r, ++r.frame, 0); this.act(r, true); } for (const k of old) this.step(k, 1);
  }

  private layer() { return this.pool.pop() ?? new Canvas(this.cw, this.ch); } private free(c: Canvas) { this.pool.push(c.clear()); } private cw = 0; private ch = 0; private zoom = 1;
  draw(c: Canvas, m: Mat, zoom: number) { if (c.w !== this.cw || c.h !== this.ch) { this.pool = []; this.cw = c.w; this.ch = c.h; } this.zoom = zoom; c.hair = zoom * .8; c.unit = zoom; this.list(c, this.root.kids, m, null, false, false, 0); }
  private list(c: Canvas, kids: Map<number, Inst>, m: Mat, t: Tint | null, solid: boolean, iso: boolean, deep: number) { const l = [...kids.values()].sort((a, b) => a.put.depth - b.put.depth); this.some(c, l, 0, l.length, m, t, solid, iso, deep); }
  private some(c: Canvas, l: Inst[], a: number, z: number, m: Mat, t: Tint | null, solid: boolean, iso: boolean, deep: number) {
    if (deep > 40) return; for (let i = a; i < z; i++) {
      const k = l[i], clip = k.put.clip; if (clip && clip > k.put.depth) { let e = i + 1; while (e < z && l[e].put.depth <= clip) e++; if (e > i + 1) { const mask = this.layer(), on = this.layer(); this.one(mask, k, m, null, true, false, deep); if (mask.x1 > mask.x0) this.some(on, l, i + 1, e, m, t, solid, iso, deep); c.lay(on, 'normal', 1, mask); this.free(mask); this.free(on); } i = e - 1; continue; }
      if (!k.put.hidden) this.one(c, k, m, t, solid, iso, deep);
    }
  }
  private one(c: Canvas, k: Inst, m: Mat, t: Tint | null, solid: boolean, iso: boolean, deep: number) {
    const p = k.put, M = p.m ? mul(m, p.m) : m, tint = solid ? null : tint2(t, p.tint ?? null), b = p.blend ?? 'normal', group = !solid && (p.filters?.length || b !== 'normal'); if (tint && tint[3] <= 0 && tint[7] <= 0) return;
    if (!group) { this.body(c, k, M, tint, solid, iso, deep); return; } const on = this.layer(); this.body(on, k, M, p.filters?.length ? null : tint, false, b !== 'normal', deep); let o = on; for (const f of p.filters ?? []) { const n = filter(o, f, this.zoom); if (n !== o) { if (o !== on) this.free(o); o = n; } }
    if (p.filters?.length && tint) recolour(o, tint); if (iso || b !== 'alpha' && b !== 'erase') c.lay(o, b === 'layer' ? 'normal' : b); this.free(on); if (o !== on) this.free(o);
  }
  private body(c: Canvas, k: Inst, m: Mat, t: Tint | null, solid: boolean, iso: boolean, deep: number) { const ch = k.char; if (ch.kind === 'shape') paintGroups(c, ch.groups, m, t, solid); else if (ch.kind === 'morph') paintGroups(c, ch.at((k.put.ratio ?? 0) / 65535), m, t, solid); else this.list(c, k.kids, m, t, solid, iso, deep + 1); }
  /** Where everything on stage lies. */
  bounds(i = this.root, m: Mat = ONE, o = [Infinity, Infinity, -Infinity, -Infinity], deep = 0): number[] { if (deep > 40) return o; for (const k of i.kids.values()) { const M = k.put.m ? mul(m, k.put.m) : m, c = k.char; if (k.put.clip && deep < 40) continue; if (c.kind === 'shape') groupBox(c.groups, M, o); else if (c.kind === 'morph') groupBox(c.at((k.put.ratio ?? 0) / 65535), M, o); else this.bounds(k, M, o, deep + 1); } return o; }
}
export const groupBox = (g: Group[], m: Mat, o = [Infinity, Infinity, -Infinity, -Infinity]) => { for (const x of g) { for (const f of x.fills) extent(f.path, m, o); for (const l of x.lines) extent(l.path, m, o, l.line.width * scaleOf(m) / 2); } return o; };
const SOLID: Paint = { kind: 'flat', color: [0, 0, 0, 255] };
export function paintGroups(c: Canvas, groups: Group[], m: Mat, tint: Tint | null = null, solid = false) {
  for (const g of groups) { if (g.fills.length > 1) c.join(); for (const f of g.fills) c.fill(f.path, m, solid ? SOLID : f.paint, { even: f.even, loose: f.loose, tint }); if (g.fills.length > 1) c.done(); if (!solid) for (const l of g.lines) c.stroke(l.path, m, l.line, l.paint, tint); }
}
function recolour(c: Canvas, t: Tint) { const d = c.d; for (let y = c.y0; y < c.y1; y++) for (let k = (y * c.w + c.x0) * 4, e = (y * c.w + c.x1) * 4; k < e; k += 4) { const a = d[k + 3]; if (!a) continue; const f = 255 / a, q = tinted([d[k] * f, d[k + 1] * f, d[k + 2] * f, a], t), n = q[3] / 255; d[k] = q[0] * n; d[k + 1] = q[1] * n; d[k + 2] = q[2] * n; d[k + 3] = q[3]; } }
function filter(c: Canvas, f: Filter, z: number): Canvas {
  if (c.x1 <= c.x0) return c; if (f.kind === 'blur') return c.blur(f.x * z, f.y * z, f.passes);
  if (f.kind === 'matrix') { const m = f.m, d = c.d; for (let y = c.y0; y < c.y1; y++) for (let k = (y * c.w + c.x0) * 4, e = (y * c.w + c.x1) * 4; k < e; k += 4) { const a = d[k + 3]; if (!a) continue; const q = 255 / a, r = d[k] * q, g = d[k + 1] * q, b = d[k + 2] * q, v = (i: number) => Math.max(0, Math.min(255, m[i] * r + m[i + 1] * g + m[i + 2] * b + m[i + 3] * a + m[i + 4])), na = v(15), n = na / 255, R = v(0) * n, G = v(5) * n, B = v(10) * n; d[k] = R; d[k + 1] = G; d[k + 2] = B; d[k + 3] = na; } return c; }
  if (f.kind === 'shadow') {
    const s = c.silhouette([f.color[0], f.color[1], f.color[2], 255], 1, f.inner).blur(f.x * z, f.y * z, f.passes).shift(f.dx * z, f.dy * z).silhouette(f.color, f.strength), o = new Canvas(c.w, c.h);
    if (f.inner) { if (!f.knock && !f.hide) o.lay(c); o.lay(s, 'normal', 1, c); } else { o.lay(s, 'normal', 1, f.knock ? c : null, f.knock); if (!f.knock && !f.hide) o.lay(c); } return o;
  }
  /* bevel, and the two that run through a gradient */
  const src = c.silhouette([0, 0, 0, 255], 1).blur(f.x * z, f.y * z, f.passes), o = new Canvas(c.w, c.h), e = new Canvas(c.w, c.h), dx = Math.round(f.dx * z), dy = Math.round(f.dy * z), A = (x: number, y: number) => x < 0 || y < 0 || x >= c.w || y >= c.h ? 0 : src.d[(y * c.w + x) * 4 + 3], st = f.kind === 'ramp' ? f.stops : null;
  const at = (v: number): Rgba => { if (!st?.length) return [0, 0, 0, 0]; let i = 0; while (i < st.length - 1 && st[i + 1][0] <= v) i++; const a = st[i], b = st[Math.min(i + 1, st.length - 1)], q = b[0] > a[0] ? Math.max(0, Math.min(1, (v - a[0]) / (b[0] - a[0]))) : 0; return a[1].map((p, j) => p + (b[1][j] - p) * q) as Rgba; };
  const X0 = Math.max(0, src.x0 - Math.abs(dx)), Y0 = Math.max(0, src.y0 - Math.abs(dy)), X1 = Math.min(c.w, src.x1 + Math.abs(dx)), Y1 = Math.min(c.h, src.y1 + Math.abs(dy));
  for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { let q: Rgba; if (f.kind === 'ramp' && !f.bevel) q = at(Math.min(1, A(x - dx, y - dy) / 255 * f.strength)); else { const v = Math.max(-1, Math.min(1, (A(x + dx, y + dy) - A(x - dx, y - dy)) / 255 * f.strength)); if (f.kind === 'bevel') { const w = v > 0 ? f.light : f.dark; q = [w[0], w[1], w[2], w[3] * Math.abs(v)]; } else q = at((1 - v) / 2); } if (q[3] <= 0) continue; const k = (y * c.w + x) * 4, a = q[3] / 255; e.d[k] = q[0] * a; e.d[k + 1] = q[1] * a; e.d[k + 2] = q[2] * a; e.d[k + 3] = q[3]; }
  e.touch(X0, Y0, X1, Y1); if (f.outer && !f.inner) { if (!f.knock) o.lay(c); o.lay(e, 'normal', 1, c, true); } else if (f.inner && !f.outer) { if (!f.knock) o.lay(c); o.lay(e, 'normal', 1, c); } else { if (!f.knock) o.lay(c); o.lay(e); } return o;
}

/* Showing it */
export async function play(mv: Movie): Promise<{ view: Extract<View, { kind: 'image' }>; count: number; shown: number; blank: boolean }> {
  const dry = new Player(mv); let count = 1; const cap = Math.min(40000, Math.round(mv.fps * 3600)); while (count < cap) { dry.tick(); if (dry.ended) break; count++; }
  const k = fitting(mv.w, mv.h, count), w = Math.max(1, Math.round(mv.w * k)), h = Math.max(1, Math.round(mv.h * k)), p = new Player(mv), c = new Canvas(w, h), m: Mat = [w / mv.w, 0, 0, h / mv.h, -mv.x * w / mv.w, -mv.y * h / mv.h]; let at = 0, blank = true; const q = new Uint8ClampedArray([mv.back[0] * mv.back[3] / 255, mv.back[1] * mv.back[3] / 255, mv.back[2] * mv.back[3] / 255, mv.back[3]]), bg = new Uint32Array(q.buffer)[0];
  const r = await shoot(w, h, count, 1000 / mv.fps, i => { while (at < i) { p.tick(); at++; } c.clear(mv.back); p.draw(c, m, k); if (blank) { const v = new Uint32Array(c.d.buffer); for (let j = 0; j < v.length; j++) if (v[j] !== bg) { blank = false; break; } } return c; });
  return { ...r, count, blank };
}
/** One symbol by itself, cut to its size. */
export function portrait(mv: Movie, id: number, most: number): { w: number; h: number; c: Canvas } | null {
  const time = timeline([[{ depth: 1, id }]]); let best: { p: Player; b: number[]; area: number } | null = null; const p = new Player(mv, time), n = (() => { const c = mv.chars.get(id); return c?.kind === 'sprite' ? Math.min(c.time.frames.length, 60) : 1; })();
  for (let i = 0; i < n; i++) { if (i) p.tick(); const b = p.bounds(), a = (b[2] - b[0]) * (b[3] - b[1]); if (b[2] > b[0] && b[3] > b[1] && Number.isFinite(a)) { best = { p, b, area: a }; break; } } if (!best) return null;
  const b = best.b, w = b[2] - b[0], h = b[3] - b[1]; if (w > 20000 || h > 20000 || w < .5 || h < .5) return null; const k = Math.min(4, most / Math.max(w, h)), c = new Canvas(Math.max(1, Math.ceil(w * k)), Math.max(1, Math.ceil(h * k))); p.draw(c, [k, 0, 0, k, -b[0] * k, -b[1] * k], k); let any = false; for (let i = 3; i < c.d.length; i += 4) if (c.d[i]) { any = true; break; } return any ? { w, h, c } : null;
}
/** Everything in the library, side by side. */
export async function library(mv: Movie, ids: number[], limit = 90): Promise<Extract<View, { kind: 'boards' }> | null> {
  const got: { id: number; w: number; h: number; c: Canvas }[] = [], t0 = performance.now(); for (const id of ids) { if (got.length >= limit || performance.now() - t0 > 4000) break; try { const p = portrait(mv, id, 480); if (p) got.push({ id, ...p }); } catch { /* one bad symbol does not spoil the rest */ } }
  if (!got.length) return null; const S = 200, G = 56, cols = Math.min(got.length, Math.max(3, Math.ceil(Math.sqrt(got.length * 1.5)))), boards: Extract<View, { kind: 'boards' }>['boards'] = []; let pale = 0;
  for (const [i, g] of got.entries()) { const k = Math.min(2, S / Math.max(g.w, g.h)), w = g.w * k, h = g.h * k, rgba = g.c.plain(); let l = 0, n = 0; for (let j = 0; j < rgba.length; j += 28) if (rgba[j + 3] > 60) { n++; if (Math.min(rgba[j], rgba[j + 1], rgba[j + 2]) > 225) l++; } if (n && l > n * .85) pale++; boards.push({ x: i % cols * (S + G) + (S - w) / 2, y: Math.floor(i / cols) * (S + G) + (S - h) / 2, w, h, name: mv.names.get(g.id), image: { w: g.c.w, h: g.c.h, blob: { type: 'image/png', data: await topPng({ w: g.c.w, h: g.c.h, rgba }) } } }); }
  return { kind: 'boards', boards, background: pale > got.length * .4 ? '#8a8d93' : '#ffffff' };
}
export async function present(mv: Movie, o: { facts?: Opened['facts']; ids: number[]; also?: Opened['also']; only?: boolean; read?: Opened['read'] }): Promise<Opened> {
  const film = o.only ? null : await play(mv), lib = await library(mv, o.ids), also: Opened['also'] = []; if (!film || film.blank) { if (!lib) { if (o.also?.length) return { view: o.also[0].view, facts: o.facts, also: o.also.slice(1), read: o.read }; if (!film) throw new Error('nothing to show'); } }
  const s = film ? film.count / mv.fps : 0, main: View = film && (!film.blank || !lib) ? film.view : lib!; if (lib && main !== lib && lib.boards.length > 1) also.push({ name: 'Library', view: lib }); also.push(...o.also ?? []);
  return { view: main, read: o.read, also: also.slice(0, 3), facts: { Stage: mv.w > 1 ? `${+mv.w.toFixed(1)} × ${+mv.h.toFixed(1)}` : undefined, Length: film && film.count > 1 && main !== lib ? clock(s) : undefined, Shown: film && film.shown < film.count ? `The first ${clock(film.shown / mv.fps)}` : undefined, 'Frame rate': film && main !== lib && film.count > 1 ? +mv.fps.toFixed(2) : undefined, ...o.facts, Note: main === lib && film ? 'The stage is empty until its program runs, so these are its parts' : o.facts?.Note } };
}
