import type { Pb, Store } from './iwa.ts';
import type { Char, Fill, Line, Para } from './model.ts';

const P3 = [1.2249, -.2247, 0, -.042, 1.0419, 0, -.0196, -.0786, 1.0979], lin = (v: number) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, gam = (v: number) => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;
export function color(c: Pb | undefined, more = 1): string | undefined {
  if (!c) return; let r: number, g: number, b: number; const n = (k: number) => c.n(k) ?? 0, m = c.n(1) ?? 1;
  if (m === 3) r = g = b = n(11); else if (m === 2) { const k = 1 - n(10); r = (1 - n(7)) * k; g = (1 - n(8)) * k; b = (1 - n(9)) * k; } else { r = n(3); g = n(4); b = n(5); if (c.n(12) === 2) { const l = [lin(r), lin(g), lin(b)]; [r, g, b] = [0, 3, 6].map(i => gam(Math.max(0, P3[i] * l[0] + P3[i + 1] * l[1] + P3[i + 2] * l[2]))); } }
  const q = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255), a = (c.n(6) ?? 1) * more; return a >= .999 ? '#' + [r, g, b].map(v => q(v).toString(16).padStart(2, '0')).join('') : `rgba(${q(r)},${q(g)},${q(b)},${+a.toFixed(3)})`;
}

/** Style objects point to a parent; a field missing in one is looked up in the next. */
export class Styles {
  readonly s: Store; readonly pics: (id: number | undefined, small?: number) => string | undefined; private chains = new Map<string, Pb[]>(); private chars = new Map<number, Char>(); private paras = new Map<number, Para>();
  constructor(s: Store, pics: (id: number | undefined, small?: number) => string | undefined) { this.s = s; this.pics = pics; }
  /** The messages at `path` in a style and in its parents. up: where the common style message is. */
  chain(id: number | undefined, up: number[], path: number[]): Pb[] {
    if (!id) return []; const key = `${id} ${up} ${path}`; let c = this.chains.get(key); if (c) return c; c = []; const seen = new Set<number>();
    for (let i: number | undefined = id; i && !seen.has(i) && seen.size < 40;) { seen.add(i); const o: Pb | undefined = this.s.get(i)?.pb; if (!o) break; const p = o.at(...path); if (p) c.push(p); i = o.at(...up)?.ref(3); } this.chains.set(key, c); return c;
  }
  name(id: number | undefined, up = [1]): string { for (let i = id, n = 0; i && n < 40; n++) { const s = this.s.get(i)?.pb.at(...up); const t = s?.s(1); if (t) return t; i = s?.ref(3); } return ''; }
  static first<T>(c: Pb[], f: (p: Pb) => T | undefined): T | undefined { for (const p of c) { const v = f(p); if (v !== undefined) return v; } }
  charOf(c: Pb[]): Char {
    const F = Styles.first, n = (k: number) => F(c, p => p.n(k)), nullable = (nul: number, k: number) => F(c, p => p.b(nul) ? null : p.m(k)) ?? undefined, o: Char = {};
    const set = <K extends keyof Char>(k: K, v: Char[K] | undefined) => { if (v !== undefined) o[k] = v; };
    set('bold', F(c, p => p.b(1))); set('italic', F(c, p => p.b(2))); set('size', n(3)); set('font', F(c, p => p.s(5))); set('color', color(nullable(6, 7))); set('sup', n(10)); set('under', n(11)); set('strike', n(12)); set('caps', n(13)); set('shift', n(14)); set('kern', n(15)); set('track', n(27)); set('back', color(nullable(25, 26)));
    const fill = F(c, p => p.b(45) ? null : p.m(46)); if (fill) { const f = this.fill(fill); if (f && 'color' in f) o.color = f.color; else if (f && 'stops' in f && f.stops.length) o.color = f.stops[0][1]; } return o;
  }
  char(id: number | undefined): Char { if (!id) return {}; let c = this.chars.get(id); if (!c) this.chars.set(id, c = this.charOf(this.chain(id, [1], [11]))); return c; }
  para(id: number | undefined): Para {
    if (!id) return {}; let o = this.paras.get(id); if (o) return o; const c = this.chain(id, [1], [12]), F = Styles.first, n = (k: number) => F(c, p => p.n(k)); o = {};
    const set = <K extends keyof Para>(k: K, v: Para[K] | undefined) => { if (v !== undefined) o![k] = v; };
    set('align', n(1)); set('first', n(7)); set('left', n(11)); set('right', n(19)); set('after', n(20)); set('before', n(21)); const l = F(c, p => p.b(12) ? null : p.m(13)); if (l) o.line = [l.n(1) ?? 0, l.n(2) ?? 1]; set('fill', color(F(c, p => p.b(5) ? null : p.m(6)) ?? undefined));
    const st = F(c, p => p.b(31) ? null : p.m(32)), old = F(c, p => p.n(15)), edges = F(c, p => p.n(45)) ?? old; if (st && edges) { set('rule', this.line(st)); o.edges = edges; } const t = F(c, p => p.b(24) ? null : p.m(25)); if (t) o.tabs = t.ms(1).map(x => x.n(1) ?? 0); if (F(c, p => p.n(38)) === 1) o.rtl = true;
    const name = this.name(id); o.level = heading(name); this.paras.set(id, o); return o;
  }
  line(s: Pb | null | undefined): Line | undefined {
    if (!s) return; const width = s.n(2) ?? 1, p = s.m(6), kind = p?.n(1), c = color(s.m(1)); if (!c || kind === 2 || width <= 0) return; const l: Line = { color: c, width }; if (s.n(3)) l.cap = s.n(3); if (s.n(4)) l.join = s.n(4);
    if (kind === 0 && p) { const d = p.ns(4).slice(0, p.n(3) ?? 6).filter(v => v >= 0); if (d.some(v => v > 0)) l.dash = d.map(v => v * width); } return l;
  }
  fill(f: Pb | null | undefined): Fill | undefined {
    if (!f) return; const g = f.m(2), i = f.m(3); if (f.m(1)) { const c = color(f.m(1)); return c ? { color: c } : undefined; }
    if (g) { const op = g.n(3) ?? 1, stops = g.ms(2).map(s => [s.n(2) ?? 0, color(s.m(1), op) ?? '#000'] as [number, string]).sort((a, b) => a[0] - b[0]); let angle = (g.m(5)?.n(2) ?? 0) * 180 / Math.PI; const t = g.m(6), a = t?.m(1), b = t?.m(2); if (a && b && !g.m(5)) angle = -Math.atan2((b.n(2) ?? 0) - (a.n(2) ?? 0), (b.n(1) ?? 0) - (a.n(1) ?? 0)) * 180 / Math.PI; return stops.length ? { stops, angle, round: g.n(1) === 1 } : undefined; }
    if (i) { const pic = this.pics(i.m(6)?.n(1) ?? i.m(7)?.n(1)); if (!pic) { const c = color(i.m(9)); return c ? { color: c } : undefined; } return { pic, how: (['natural', 'stretch', 'tile', 'fill', 'fit'] as const)[i.n(2) ?? 0] ?? 'fill', tint: color(i.m(3)), w: i.m(4)?.n(1), h: i.m(4)?.n(2) }; }
  }
  shadow(s: Pb | null | undefined): string | undefined { if (!s || s.b(6) === false) return; const c = color(s.m(1) ?? undefined, s.n(5) ?? 1) ?? 'rgba(0,0,0,.5)', a = (s.n(2) ?? 315) * Math.PI / 180, o = s.n(3) ?? 5; return `drop-shadow(${(Math.cos(a) * o).toFixed(2)}px ${(-Math.sin(a) * o).toFixed(2)}px ${((s.n(4) ?? 1) / 2).toFixed(1)}px ${c})`; }
}
/** Which heading a paragraph style stands for, by the names iWork gives them. */
export function heading(name: string): number | undefined { const m = /^(title|heading|heading (\d)|subtitle|chapter name|chapter title)( (red|purple|\d))?$/i.exec(name.trim()); if (!m) return; return /^title|^chapter/i.test(name) ? 1 : m[2] ? Math.min(6, +m[2] + 1) : 2; }
