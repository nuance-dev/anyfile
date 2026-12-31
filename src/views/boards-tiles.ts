// The canvas is cut into tiles, set once at the exact size they are seen. Moving only moves them, on the graphics card; when the hand rests they are set again, sharp.
import { el } from '../core/host.ts';
import type { Camera } from './boards-camera.ts';
import type { Arts, Board, Unit } from './boards-art.ts';

interface Tile { i: number; j: number; c?: HTMLCanvasElement; done: boolean; busy: boolean }
export interface Layer { el: HTMLElement; s: number; x: number; y: number; tiles: Map<string, Tile>; dead: boolean }
const pause = () => new Promise<void>(r => setTimeout(r));

export class Tiles {
  private layers: Layer[] = []; private base: Layer | null = null; private jobs = 0; private last = 0; private rest = 0; private gone = false; private d = devicePixelRatio; private C = 512; private B = 1; private waiting: (() => void)[] = [];
  readonly host: HTMLElement; private readonly cam: Camera; private readonly arts: Arts; private readonly on: Unit[]; private readonly paper: { desk: string; sheet: string | null };
  constructor(host: HTMLElement, cam: Camera, arts: Arts, on: number[], paper: { desk: string; sheet: string | null }) { this.host = host; this.cam = cam; this.arts = arts; this.on = arts.units(on); this.paper = paper; this.cut(); }
  /** Tile sides that are whole numbers in both CSS and screen pixels, also at 125%. */
  private cut() { const best = (a: number, b: number) => { let r = a, e = 9; for (let c = a; c <= b; c++) { const v = Math.abs(c * this.d - Math.round(c * this.d)); if (v < e - 1e-6) { e = v; r = c; } } return r; }; this.d = devicePixelRatio; this.C = best(this.d > 1.6 ? 480 : 640, this.d > 1.6 ? 520 : 680); this.B = best(1, 20); }
  private fresh(): Layer { const { s, x, y } = this.cam, l: Layer = { el: el('div', 'boards-layer', this.host), s, x: -x / s, y: -y / s, tiles: new Map(), dead: false }; this.layers.push(l); this.base ??= l; return l; }
  private kill(l: Layer) { l.dead = true; l.tiles.forEach(t => free(t.c)); l.tiles.clear(); l.el.remove(); this.layers = this.layers.filter(o => o !== l); }
  private get top() { return this.layers.at(-1); }
  /** Called on every frame. */
  frame() {
    if (this.gone || !this.cam.vw) return; const { cam } = this; if (this.d !== devicePixelRatio) { this.cut(); this.layers.slice().forEach(l => this.kill(l)); this.base = null; }
    let l = this.top; if (!l) l = this.fresh(); clearTimeout(this.rest); if (l.s !== cam.s) this.rest = window.setTimeout(() => this.settle(), cam.flying ? 60 : 130);
    for (const o of this.layers) { const k = cam.s / o.s, still = o.s === cam.s, r = (v: number) => still ? Math.round(v * this.d) / this.d : v; o.el.style.transform = `translate3d(${r(o.x * cam.s + cam.x)}px,${r(o.y * cam.s + cam.y)}px,0)${still ? '' : ` scale(${k})`}`; }
    if (l.s === cam.s) this.want(l);
  }
  private settle() {
    if (this.gone) return; const { cam } = this, l = this.top!; if (l.s === cam.s) return;
    // Back where it started: the first layer is still there.
    if (this.base && this.base.s === cam.s) { const b = this.base; this.layers.filter(o => o !== b).forEach(o => this.kill(o)); } else { for (const o of this.layers.slice(0, -1)) if (o !== this.base) this.kill(o); this.fresh(); }
    cam.ask();
  }
  private range(l: Layer, more: number) { const { cam, C } = this, x = -(l.x * cam.s + cam.x), y = -(l.y * cam.s + cam.y), mx = cam.vw * more, my = cam.vh * more; return [Math.floor((x - mx) / C + 1e-6), Math.floor((y - my) / C + 1e-6), Math.ceil((x + cam.vw + mx) / C - 1e-6) - 1, Math.ceil((y + cam.vh + my) / C - 1e-6) - 1] as const; }
  private want(l: Layer) {
    const far = this.range(l, 1.1); if (l !== this.base || l.tiles.size > 80) for (const [k, t] of l.tiles) if (!t.busy && (t.i < far[0] || t.j < far[1] || t.i > far[2] || t.j > far[3])) { free(t.c); l.tiles.delete(k); }
    this.pump();
  }
  private next(): [Layer, Tile] | null {
    const l = this.top; if (!l || l.s !== this.cam.s) return null; const [a, b, c, d] = this.range(l, 0), mx = (a + c) / 2, my = (b + d) / 2; let best: [number, number] | null = null, e = Infinity, all = true;
    const look = (x0: number, y0: number, x1: number, y1: number) => { for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) { const t = l.tiles.get(`${i} ${j}`); if (t && !t.done) all = false; if (t) continue; all = false; const v = (i - mx) ** 2 + (j - my) ** 2; if (v < e) { e = v; best = [i, j]; } } };
    look(a, b, c, d); if (all) { this.covered(l); const r = this.range(l, .35); look(r[0], r[1], r[2], r[3]); if (this.jobs) best = null; } if (!best) return null;
    const t: Tile = { i: best[0], j: best[1], done: false, busy: true }; l.tiles.set(`${t.i} ${t.j}`, t); return [l, t];
  }
  /** Everything in sight is sharp, so what lay under it can go. */
  private covered(l: Layer) { for (const o of this.layers.slice()) if (o !== l && o !== this.base) this.kill(o); this.waiting.splice(0).forEach(f => f()); }
  get ready() { return new Promise<void>(r => this.waiting.push(r)); }
  private pump() { while (!this.gone && this.jobs < 3) { const n = this.next(); if (!n) return; this.jobs++; void this.paint(...n).catch(e => console.info('[anyfile] tile', String(e))).finally(() => { n[1].busy = false; n[1].done = true; this.jobs--; if (!this.gone) { if (n[0].dead) free(n[1].c); this.pump(); } }); } }
  private async paint(l: Layer, t: Tile) {
    const { C, B, d, arts, paper } = this, n = Math.round((C + B) * d), k = l.s * d, wx = l.x + t.i * C / l.s, wy = l.y + t.j * C / l.s, side = n / k, c = document.createElement('canvas'), g = c.getContext('2d', { alpha: false })!, first = l === this.base; t.c = c;
    c.width = c.height = n; c.style.cssText = `left:${t.i * C}px;top:${t.j * C}px;width:${C + B}px;height:${C + B}px`; g.fillStyle = paper.desk; g.fillRect(0, 0, n, n); if (first) l.el.append(c);
    const here = this.on.filter(b => b.x < wx + side && b.y < wy + side && b.x + b.w > wx && b.y + b.h > wy);
    for (let h = 0; h < here.length; h++) {
      const u = here[h], i = u.on[0], x = (arts.boards[i].x - wx) * k, y = (arts.boards[i].y - wy) * k; let a = arts.ready(i, l.s);
      if (!a) { for (const o of here.slice(h + 1, h + 9)) void arts.get(o.on[0], l.s); a = await arts.get(i, l.s); }
      if (performance.now() - this.last > 9) { await pause(); this.last = performance.now(); } if (this.gone || l.dead) return;
      if (paper.sheet) for (const o of u.on) { const b = arts.boards[o]; sheet(g, paper.sheet, (b.x - wx) * k, (b.y - wy) * k, b.w * k, b.h * k, d); } a?.draw(g, x, y, k); g.setTransform(1, 0, 0, 1, 0, 0);
    }
    if (!first) l.el.append(c);
  }
  dispose() { this.gone = true; clearTimeout(this.rest); this.layers.slice().forEach(l => this.kill(l)); this.waiting.splice(0).forEach(f => f()); }
}
/** Canvas memory is given back at once instead of whenever. */
const free = (c?: HTMLCanvasElement) => { if (c) { c.remove(); c.width = c.height = 0; } };
function sheet(g: CanvasRenderingContext2D, fill: string, x: number, y: number, w: number, h: number, d: number) { x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h); g.fillStyle = 'rgb(0 0 0/.07)'; g.fillRect(x - d, y - d, w + 2 * d, h + 2 * d); g.fillStyle = fill; g.fillRect(x, y, w, h); }
export const seen = (b: Board, c: Camera, more = 0) => b.x * c.s + c.x < c.vw + more && b.y * c.s + c.y < c.vh + more && (b.x + b.w) * c.s + c.x > -more && (b.y + b.h) * c.s + c.y > -more;
