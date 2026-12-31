// Penpot: a zip with one small JSON per shape. Every place is absolute, and each shape is turned about its own middle.
import type { Zip } from '../../core/bytes.ts';
import { type Board, type Line, type M, type Node, type Paint, type Pictures, type Run, type Shadow, type Stroke, board, ellipse, loose, move, mul, rect, solid } from './draw.ts';
import { bend, bounds } from './path.ts';
import type { J } from './sketch.ts';
import { paras, set, type Para } from './text.ts';
import { rise, weightOf, type Face } from './type.ts';

const ROOT = '00000000-0000-0000-0000-000000000000', n = (v: any, d = 0) => { const r = v === null || v === '' ? NaN : parseFloat(v); return Number.isFinite(r) ? r : d; };
const color = (c: any) => /^#[0-9a-f]{3,8}$/i.test(c ?? '') ? String(c) : '#000000';
const TIPS: Record<string, string> = { 'line-arrow': 'arrow', 'triangle-arrow': 'filled', 'square-marker': 'block', 'circle-marker': 'dot' };

export class Penpot {
  private z: Zip; private pics: Pictures; missed = 0; private dirs = new Map<string, string[]>();
  constructor(z: Zip, pics: Pictures) { this.z = z; this.pics = pics; for (const e of z.list()) { const m = /^(files\/[^/]+\/pages\/[^/]+)\/([^/]+)\.json$/.exec(e.path); if (m) { const l = this.dirs.get(m[1]); if (l) l.push(m[2]); else this.dirs.set(m[1], [m[2]]); } } }
  json = async (p: string): Promise<J> => JSON.parse(await this.z.text(p));

  async page(file: string, id: string): Promise<Board[]> {
    const dir = `${file}/pages/${id}`, ids = this.dirs.get(dir) ?? []; if (!ids.includes(ROOT)) return []; const root = await this.json(`${dir}/${ROOT}.json`), top: J[] = [], few = ids.length < 6000;
    let all: Promise<Page> | null = null; const load = () => all ??= (async () => { const m = new Map<string, J>(); await Promise.all(ids.map(async k => { try { m.set(k, await this.json(`${dir}/${k}.json`)); } catch { this.missed++; } })); return new Page(m, await this.media(file, m), this.pics); })();
    if (few) { const p = await load(); this.missed += p.count(); for (const k of root.shapes ?? []) { const o = p.shapes.get(k); if (o) top.push(o); } } else for (const k of root.shapes ?? []) if (this.z.has(`${dir}/${k}.json`)) top.push(await this.json(`${dir}/${k}.json`));
    const out: Board[] = [], rest: J[] = []; for (const o of top) {
      if (o.hidden) continue; if (o.type !== 'frame') { rest.push(o); continue; } const b = box(o); let page: Page;
      out.push({ ...board(this.pics, String(o.name ?? ''), b.x, b.y, b.w, b.h, [], () => { const v = page.node(o); return v ? [{ w: b.w, h: b.h, m: move(-b.x, -b.y), kids: [v] }] : []; }), ready: async () => { page = await load(); await page.pictures(o, this.z); } });
    }
    if (rest.length) { const p = await load(); for (const o of rest) await p.pictures(o, this.z); const l = loose(this.pics, rest.map(o => p.node(o)).filter(v => !!v)); if (l) out.unshift(l); }
    return out;
  }
  private async media(file: string, shapes: Map<string, J>) {
    const want = new Set<string>(), out = new Map<string, string>(); for (const o of shapes.values()) { for (const q of [...(o.fills ?? []), ...(o.strokes ?? [])]) { const k = (q?.fillImage ?? q?.strokeImage)?.id; if (k) want.add(k); } if (o.type === 'image' && o.metadata?.id) want.add(o.metadata.id); }
    for (const k of want) { const p = `${file}/media/${k}.json`; if (!this.z.has(p)) continue; const m = await this.json(p).catch(() => null); if (!m?.mediaId) continue; for (const e of ['png', 'jpg', 'jpeg', 'webp', 'gif']) if (this.z.has(`objects/${m.mediaId}.${e}`)) { out.set(k, `objects/${m.mediaId}.${e}`); break; } } return out;
  }
}
const box = (o: J) => { const s = o.selrect ?? o; return { x: n(s.x ?? o.x), y: n(s.y ?? o.y), w: Math.max(0, n(s.width ?? o.width)), h: Math.max(0, n(s.height ?? o.height)) }; };

class Page {
  readonly shapes: Map<string, J>; private media: Map<string, string>; private pics: Pictures; private spent = 0; private depth = 0;
  constructor(shapes: Map<string, J>, media: Map<string, string>, pics: Pictures) { this.shapes = shapes; this.media = media; this.pics = pics; }
  count() { let c = 0; for (const o of this.shapes.values()) if (o.type === 'svg-raw' && !o.hidden) c++; return c; }
  async pictures(o: J, z: Zip, seen = new Set<J>()) { if (seen.has(o)) return; seen.add(o); for (const q of [...(o.fills ?? []), ...(o.strokes ?? []), { fillImage: o.metadata }]) { const p = this.media.get((q?.fillImage ?? q?.strokeImage)?.id); if (p && !this.pics.get(p)) this.pics.add(p, await z.read(p).catch(() => null)); } for (const k of o.shapes ?? []) { const c = this.shapes.get(k); if (c) await this.pictures(c, z, seen); } }

  private paint(c: any, a: any, g: any, im: any, w: number, h: number): Paint | null {
    if (im) { const k = this.media.get(im.id); return k && this.pics.get(k) ? { kind: 'image', image: k, mode: im.keepAspectRatio === false ? 'stretch' : 'fill', a: n(a, 1) } : null; }
    if (g?.stops?.length) { const x = n(g.startX), y = n(g.startY), dx = n(g.endX) - x, dy = n(g.endY) - y, k = g.type === 'radial' ? n(g.width, 1) : 1; return { kind: g.type === 'radial' ? 'radial' : 'linear', a: n(a, 1), stops: g.stops.map((s: J) => ({ at: n(s.offset), color: color(s.color), a: n(s.opacity, 1) })), m: mul([w, 0, 0, h, 0, 0], [dx, dy, -dy * k, dx * k, x, y]) }; }
    return c ? solid(color(c), n(a, 1)) : null;
  }
  /** The first fill of the list lies on top. */
  private fills = (l: any, w: number, h: number): Paint[] => (Array.isArray(l) ? [...l].reverse() : []).map((q: J) => this.paint(q?.fillColor, q?.fillOpacity, q?.fillColorGradient, q?.fillImage, w, h)).filter(q => !!q);
  private strokes(l: any, w: number, h: number, open: boolean): Stroke[] {
    const out: Stroke[] = []; for (const q of Array.isArray(l) ? [...l].reverse() : []) {
      const wide = n(q?.strokeWidth), st = q?.strokeStyle; if (!(wide > 0) || st === 'none') continue; const p = this.paint(q.strokeColor, q.strokeOpacity, q.strokeColorGradient, q.strokeImage, w, h); if (!p) continue; const a = q.strokeCapStart, b = q.strokeCapEnd;
      out.push({ paint: p, w: wide, at: open || q.strokeAlignment === 'center' ? 'center' : q.strokeAlignment === 'outer' ? 'out' : 'in', cap: st === 'dotted' || a === 'round' || b === 'round' ? 'round' : a === 'square' || b === 'square' ? 'square' : undefined, dash: st === 'dashed' ? [wide + 10, wide + 10] : st === 'dotted' ? [0, wide + 5] : st === 'mixed' ? [wide + 5, 5, 1, 5] : undefined, start: open ? TIPS[a] : undefined, end: open ? TIPS[b] : undefined });
    } return out;
  }
  private effects(v: Node, o: J): Node {
    if (o.opacity !== undefined && o.opacity !== null) v.opacity = n(o.opacity, 1); if (o.blendMode && o.blendMode !== 'normal') v.blend = String(o.blendMode); if (o.blur && !o.blur.hidden && o.blur.type === 'layer-blur') v.blur = n(o.blur.value);
    const sh: Shadow[] = []; for (const s of o.shadow ?? []) if (s && !s.hidden) sh.push({ x: n(s.offsetX), y: n(s.offsetY), blur: n(s.blur) / 2, spread: n(s.spread), color: color(s.color?.color), a: n(s.color?.opacity, 1), inner: s.style === 'inner-shadow' }); if (sh.length) v.shadows = sh; return v;
  }
  node(o: J): Node | null {
    if (!this.depth) this.spent = 0; if (o.hidden || this.depth > 80 || ++this.spent > 200000) return null; this.depth++;
    try {
      const { x, y, w, h } = box(o), t = o.transform, m: M = t && (n(t.a, 1) !== 1 || n(t.b) || n(t.c) || n(t.d, 1) !== 1) ? mul(move(x + w / 2, y + h / 2), mul([n(t.a, 1), n(t.b), n(t.c), n(t.d, 1), 0, 0], move(-w / 2, -h / 2))) : move(x, y), r = [n(o.r1 ?? o.rx), n(o.r2 ?? o.rx), n(o.r3 ?? o.rx), n(o.r4 ?? o.rx)];
      if (o.type === 'group' || o.type === 'frame') {
        let kids = this.kids(o); const home = (k: Node[]): Node[] => [{ w, h, m: back(m), kids: k }]; if (o.type === 'group') {
          if (o.maskedGroup && kids.length) { const first = this.shapes.get(o.shapes[0]), mask = first && !first.hidden ? kids[0] : null; if (mask) kids = kids.slice(1); return kids.length ? this.effects({ name: o.name, w, h, m: move(x, y), mask: mask ? { w, h, m: move(-x, -y), kids: [mask] } : undefined, kids: [{ w, h, m: move(-x, -y), kids }] }, o) : null; }
          return kids.length ? this.effects({ name: o.name, w, h, m: move(x, y), kids: [{ w, h, m: move(-x, -y), kids }] }, o) : null;
        }
        const d = rect(w, h, r), fills = this.fills(o.fills, w, h), lines = this.strokes(o.strokes, w, h, false), parts: Node[] = []; if (fills.length) parts.push({ w, h, d, fills }); if (kids.length) parts.push({ w, h, clip: o.showContent ? undefined : d, kids: home(kids) }); if (lines.length) parts.push({ w, h, d, strokes: lines });
        return parts.length ? this.effects({ name: o.name, w, h, m, kids: parts }, o) : null;
      }
      if (o.type === 'path' || o.type === 'bool') { const d0 = outline(o.content ?? o.boolContent); if (!d0) return null; const [a, b, c, e] = bounds(d0), W = c - a, H = e - b, open = !/Z/.test(d0); return this.effects({ name: o.name, w: W, h: H, m: move(a, b), d: bend(d0, move(-a, -b)), open, rule: o.type === 'bool' || o.svgAttrs?.fillRule === 'evenodd' ? 'evenodd' : 'nonzero', fills: this.fills(o.fills, W, H), strokes: this.strokes(o.strokes, W, H, open) }, o); }
      if (o.type === 'text') { const lines = o.positionData?.length ? this.lines(o, x, y, w, h) : this.set(o, w, h); return lines.length ? this.effects({ name: o.name, w, h, m, lines }, o) : null; }
      if (o.type === 'rect' || o.type === 'circle' || o.type === 'image') { const im = o.type === 'image' && o.metadata ? this.paint(null, 1, null, { ...o.metadata, keepAspectRatio: false }, w, h) : null; return this.effects({ name: o.name, w, h, m, d: o.type === 'circle' ? ellipse(w, h) : rect(w, h, r), fills: [...(im ? [im] : []), ...this.fills(o.fills, w, h)], strokes: this.strokes(o.strokes, w, h, false) }, o); }
      return null;
    } finally { this.depth--; }
  }
  private kids(o: J): Node[] { const l = (Array.isArray(o.shapes) ? o.shapes : []).map((k: string) => this.shapes.get(k)).filter(Boolean) as J[]; if (o.layout) l.sort((a, b) => n(a.layoutItemZIndex) - n(b.layoutItemZIndex)); const out: Node[] = []; for (const c of l) { const v = this.node(c); if (v) out.push(v); } return out; }

  private run(s: string, q: J, w: number, h: number): Run {
    const t = q.textTransform, size = n(q.fontSize, 14); if (t === 'uppercase') s = s.toUpperCase(); else if (t === 'lowercase') s = s.toLowerCase(); else if (t === 'capitalize') s = s.replace(/(^|\s)(\S)/g, (_, a, b) => a + b.toUpperCase());
    const p = this.fills(q.fills, w, h); return { s, face: font(q), size, paint: p[p.length - 1] ?? (q.fillColor ? solid(color(q.fillColor), n(q.fillOpacity, 1)) : solid('#000000', q.fills ? 0 : 1)), spacing: n(q.letterSpacing), under: /underline/.test(q.textDecoration ?? ''), strike: /line-through/.test(q.textDecoration ?? '') };
  }
  /** Most files say where every piece of a line stood. y is its lower edge. */
  private lines(o: J, x: number, y: number, w: number, h: number): Line[] {
    return o.positionData.filter((q: J) => q?.text?.trim()).map((q: J) => { const r = this.run(String(q.text).replace(/[\r\n]/g, ''), q, w, h), [up, down] = rise(r.face.family), high = n(q.height), wide = n(q.width), base = n(q.y) - high + (high - (up + down) * r.size) / 2 + up * r.size, lead = r.s.length - r.s.trimStart().length; r.s = r.s.trimEnd(); return { x: n(q.x) - x, y: base - y, fit: wide > 0 && !lead && q.text === q.text.trimEnd() ? wide : undefined, runs: [r] }; });
  }
  private set(o: J, w: number, h: number): Line[] {
    const ps: Para[] = []; for (const s of o.content?.children ?? []) for (const p of s?.children ?? []) { const runs = (p.children ?? []).map((q: J) => this.run(String(q.text ?? ''), { ...p, ...q, fills: q.fills ?? p.fills }, w, h)), size = Math.max(...runs.map((r: Run) => r.size), n(p.fontSize, 14)); for (const l of paras(runs)) ps.push({ runs: l.length ? l : [this.run('', p, w, h)], align: p.textAlign, line: n(p.lineHeight, 1.2) * size }); }
    const v = o.content?.verticalAlign; return ps.length ? set(ps, { w, h, auto: o.growType === 'auto-width', valign: v === 'center' ? 'middle' : v === 'bottom' ? 'bottom' : 'top' }).lines : [];
  }
}
function font(q: J): Face { const raw = String(q.fontFamily ?? '').replace(/["']/g, '').split(',')[0].trim(), id = /^gfont-/.test(raw) || !raw ? String(q.fontId ?? raw) : raw, family = id === 'sourcesanspro' ? 'Source Sans Pro' : /^custom-/.test(id) ? 'sans-serif' : id.replace(/^gfont-/, '').replace(/-/g, ' '); return { family, weight: weightOf(q.fontWeight) || 400, italic: q.fontStyle === 'italic' || /italic/.test(q.fontVariantId ?? '') }; }
const back = (m: M): M => { const t = m[0] * m[3] - m[1] * m[2] || 1; return [m[3] / t, -m[1] / t, -m[2] / t, m[0] / t, (m[2] * m[5] - m[3] * m[4]) / t, (m[1] * m[4] - m[0] * m[5]) / t]; };
function outline(c: any): string {
  if (typeof c === 'string') return /^[\sMLHVCSAZ\d.,eE+-]*$/.test(c) ? c.replace(/,/g, ' ') : ''; if (!Array.isArray(c)) return ''; let d = ''; for (const s of c) { const p = s?.params ?? {}; if (s?.command === 'move-to') d += `M${n(p.x)} ${n(p.y)}`; else if (s?.command === 'line-to') d += `L${n(p.x)} ${n(p.y)}`; else if (s?.command === 'curve-to') d += `C${n(p.c1x)} ${n(p.c1y)} ${n(p.c2x)} ${n(p.c2y)} ${n(p.x)} ${n(p.y)}`; else if (s?.command === 'close-path') d += 'Z'; } return d;
}
