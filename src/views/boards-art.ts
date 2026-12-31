// What is drawn on a board. Vectors are kept as pictures: nothing in them can run, reach the network or collide with another board, and they stay sharp at any size.
import DOMPurify from 'dompurify';
import type { Ctx } from '../core/host.ts';
import type { Page } from '../core/types.ts';

export type Board = Page & { x: number; y: number };
export interface Art { cost: number; hair: number; draw(g: CanvasRenderingContext2D, x: number, y: number, k: number): void }
const HAIR = /non-scaling-stroke/, KIT = /AppleWebKit/.test(navigator.userAgent) && !/Chrom|Edg/.test(navigator.userAgent);

/** The same drawing with a root every browser accepts, w by h pixels big. */
export function rooted(svg: string, b: Board, w: number, h: number, more = ''): string {
  const m = /<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/i.exec(svg); if (!m) throw new Error('no drawing'); let t = m[0]; const put = (a: string) => { t = t.replace(/^<svg/i, () => `<svg ${a}`); };
  if (!/\sxmlns\s*=/.test(t)) put('xmlns="http://www.w3.org/2000/svg"'); if (svg.includes('xlink:') && !/xmlns:xlink/.test(t)) put('xmlns:xlink="http://www.w3.org/1999/xlink"');
  if (!/\sviewBox\s*=/i.test(t)) { const n = (k: string) => parseFloat(new RegExp(`\\s${k}\\s*=\\s*["']([\\d.]+)(?:px)?["']`).exec(t)?.[1] ?? ''); put(`viewBox="0 0 ${n('width') || b.w} ${n('height') || b.h}"`); }
  t = t.replace(more ? /\s(width|height|x|y)\s*=\s*("[^"]*"|'[^']*')/g : /\s(width|height)\s*=\s*("[^"]*"|'[^']*')/g, '').replace(/(\sstyle\s*=\s*["'])/i, (_, s: string) => `${s}width:${w}px;height:${h}px;`); put(`${more} width="${w}" height="${h}"`);
  return (/<!ENTITY/.test(svg.slice(0, m.index)) ? svg.slice(0, m.index).trimStart() : '') + t + svg.slice(m.index + m[0].length);
}
export function fromHtml(html: string, b: Page): string {
  const d = document.implementation.createHTMLDocument().createElement('div'); d.style.cssText = `width:${b.w}px;height:${b.h}px;overflow:hidden;font:14px/1.45 system-ui,sans-serif;color:#000`; d.append(DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true, FORCE_BODY: true })!);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${b.w} ${b.h}"><foreignObject width="${b.w}" height="${b.h}">${new XMLSerializer().serializeToString(d)}</foreignObject></svg>`;
}
/** Markup that is almost right, made right. */
const mended = (svg: string) => { const s = new DOMParser().parseFromString(svg, 'text/html').querySelector('svg'); if (!s) throw new Error('no drawing'); return new XMLSerializer().serializeToString(s); };
async function picture(text: string): Promise<HTMLImageElement> {
  const u = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' })), i = new Image();
  try { await new Promise((ok, no) => { i.onload = ok; i.onerror = () => no(new Error('not drawable')); i.src = u; }); if (KIT && text.includes('data:')) { await i.decode().catch(() => {}); await new Promise(r => setTimeout(r, 60)); } return i; } finally { URL.revokeObjectURL(u); }
}

/** Hundreds of small boards, such as an icon set, are drawn many to a picture. */
export interface Unit { on: number[]; x: number; y: number; w: number; h: number }
const own = (svg: string, n: number) => svg.replace(/(\sid\s*=\s*["'])|(url\(\s*["']?#)|(href\s*=\s*["']#)/g, m => `${m}b${n}-`);
export function units(all: Board[], on: number[]): Unit[] {
  const out: Unit[] = []; let open: Unit | null = null, size = 0;
  for (const i of on) {
    const b = all[i], t = b.svg, small = on.length > 80 && t !== undefined && t.length < 2e4 && !b.image && b.html === undefined && !/<style|\sclass\s*=|non-scaling-stroke|<!ENTITY|<foreignObject|begin\s*=/.test(t);
    if (open && small && open.on.length < 64 && size < 2e5) { open.on.push(i); const r = Math.max(open.x + open.w, b.x + b.w), d = Math.max(open.y + open.h, b.y + b.h); open.x = Math.min(open.x, b.x); open.y = Math.min(open.y, b.y); open.w = r - open.x; open.h = d - open.y; size += t.length; continue; }
    const u: Unit = { on: [i], x: b.x, y: b.y, w: b.w, h: b.h }; out.push(u); open = small ? u : null; size = t?.length ?? 0;
  }
  return out;
}

/** Boards that were drawn lately, ready to be drawn again. Old ones are let go. */
export class Arts {
  private kept = new Map<number, Art>(); private asked = new Map<string, Promise<Art | null>>(); private pages = new Map<number, Promise<Page>>(); private bad = new Set<number>(); private cost = 0;
  readonly boards: Board[]; private readonly ctx: Ctx; private readonly sets = new Map<number, Unit>(); private readonly sizes = new Map<number, number>();
  constructor(boards: Board[], ctx: Ctx) { this.boards = boards; this.ctx = ctx; }
  units(on: number[]) { const u = units(this.boards, on); for (const x of u) if (x.on.length > 1) this.sets.set(x.on[0], x); return u; }
  /** A board may come empty and be asked for when it is first seen. */
  page(i: number): Promise<Page> { const b = this.boards[i]; if (b.svg !== undefined || b.html !== undefined || b.image) return Promise.resolve(b); let p = this.pages.get(i); if (!p) this.pages.set(i, p = this.ctx.page(i).catch(() => b)); return p; }
  /** Lines that keep their width at every zoom are set for the zoom at hand, in steps: finer steps for lighter drawings. */
  private step(i: number, s: number) { const n = this.sizes.get(i); if (n === undefined || !n) return 0; const f = n < 1e6 ? 2 : n < 4e6 ? 1 : .5; return 2 ** (Math.round(Math.log2(s) * f) / f); }
  ready(i: number, s: number): Art | null { const a = this.kept.get(i); if (!a || (a.hair && a.hair !== this.step(i, s))) return null; this.kept.delete(i); this.kept.set(i, a); return a; }
  get(i: number, s: number): Promise<Art | null> {
    if (this.bad.has(i)) return Promise.resolve(null); const a = this.ready(i, s); if (a) return Promise.resolve(a); const key = `${i} ${this.step(i, s)}`; let p = this.asked.get(key);
    if (!p) { const u = this.sets.get(i); p = (u ? this.set(u) : this.load(i, s)).then(a => { this.cost += a.cost - (this.kept.get(i)?.cost ?? 0); this.kept.delete(i); this.kept.set(i, a); for (const [k, o] of this.kept) { if (this.kept.size <= 400 && this.cost < 160e6 || k === i) break; this.kept.delete(k); this.cost -= o.cost; } return a; }).catch(e => { console.info('[muestro] board', this.boards[i].name ?? i + 1, String(e)); this.bad.add(i); return null; }).finally(() => this.asked.delete(key)); this.asked.set(key, p); }
    return p;
  }
  get lost() { return this.bad.size === this.boards.length; }
  /** Many boards as one picture. When one of them spoils it, each is drawn alone. */
  private async set(u: Unit): Promise<Art> {
    const q = 2048 / Math.max(u.w, u.h), at = this.boards[u.on[0]], w = Math.max(1, u.w * q), h = Math.max(1, u.h * q), text = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${u.w} ${u.h}">${u.on.map(i => { const b = this.boards[i]; try { return rooted(own(b.svg!, i), b, b.w, b.h, `x="${b.x - u.x}" y="${b.y - u.y}"`); } catch { return ''; } }).join('')}</svg>`;
    try { const img = await picture(text); return { cost: text.length * 4 + 2e5, hair: 0, draw(g, x, y, k) { g.setTransform(u.w * k / w, 0, 0, u.h * k / h, x + (u.x - at.x) * k, y + (u.y - at.y) * k); g.drawImage(img, 0, 0, w, h); } }; }
    catch { const each: [number, Art][] = []; for (const i of u.on) { const a = await this.load(i, 1).catch(() => null); if (a) each.push([i, a]); } return { cost: each.reduce((c, [, a]) => c + a.cost, 0), hair: 0, draw: (g, x, y, k) => { for (const [i, a] of each) { const b = this.boards[i]; a.draw(g, x + (b.x - at.x) * k, y + (b.y - at.y) * k, k); } } }; }
  }
  private async load(i: number, s: number): Promise<Art> {
    const b = this.boards[i], p = await this.page(i), on: { img: CanvasImageSource; w: number; h: number; pixels?: boolean }[] = []; let cost = 0, hair = 0;
    if (p.image) { const m = await this.ctx.bitmap(p.image); on.push({ img: m, w: m.width, h: m.height, pixels: true }); cost += m.width * m.height * 4; }
    for (const t of [p.svg, p.html === undefined ? undefined : fromHtml(p.html, b)]) {
      if (!t) continue; const h = HAIR.test(t); this.sizes.set(i, h ? t.length : 0); const q = h ? this.step(i, s) : 1024 / Math.max(b.w, b.h), w = Math.max(1, b.w * q), hh = Math.max(1, b.h * q); hair ||= h ? q : 0;
      const img = await picture(rooted(t, b, w, hh)).catch(() => picture(rooted(mended(t), b, w, hh))); on.push({ img, w, h: hh }); cost += t.length * 4 + 2e5;
    }
    return { cost, hair, draw(g, x, y, k) { for (const o of on) { const sx = b.w * k / o.w, sy = b.h * k / o.h; g.setTransform(sx, 0, 0, sy, x, y); g.imageSmoothingEnabled = !(o.pixels && sx >= 4); g.imageSmoothingQuality = 'high'; g.drawImage(o.img, 0, 0, o.w, o.h); } } };
  }
  drop() { this.kept.clear(); this.pages.clear(); }
}
