// InVision Studio: one snapshot in JSON. The first layer of a list is on top, and places are counted from the edge a layer is pinned to.
import { type Board, type Node, type Paint, type Pictures, type Run, board, ellipse, hex, loose, move, place, rect, solid } from './draw.ts';
import type { J } from './sketch.ts';
import { paras, set, type Para } from './text.ts';
import { face } from './type.ts';

const n = (v: any, d = 0) => { const r = +(v && typeof v === 'object' ? v.value : v); return Number.isFinite(r) ? r : d; };
const tone = (c: any): Paint => solid(hex(n(c?.r), n(c?.g), n(c?.b)), n(c?.a, 1));

/** Only straight corners have been seen in the wild, so a curve is left out and not guessed. */
const drawn = (o: J) => ['group', 'text', 'rectangle', 'image', 'oval', 'ellipse'].includes(o?.type) || o?.type === 'path' && o.points?.length > 0 && o.points.every((p: J) => p?.type === 'straight');

export class Studio {
  missed = 0; private spent = 0; private images: Map<string, string>; private pics: Pictures;
  constructor(images: Map<string, string>, pics: Pictures) { this.images = images; this.pics = pics; }

  private paint = (p: J): Paint | null => {
    if (!p || p.isVisible === false) return null; if (p.type === 'solid') return tone(p.color);
    if (p.type === 'image-fill') { const k = this.images.get(p.image?.resourceId); if (!k || !this.pics.get(k)) return p.color ? tone(p.color) : null; const fit = p.image?.fit; return { kind: 'image', image: k, mode: fit === 'fit' || fit === 'stretch' || fit === 'tile' ? fit : 'fill', scale: n(p.image?.scale, 100) / 100 }; }
    return null;
  };
  /** The list runs from top to bottom. A mask holds everything above it. */
  layers(list: any, W: number, H: number, d = 0): Node[] {
    let out: Node[] = []; if (!Array.isArray(list) || d > 60) return out;
    for (const o of [...list].reverse()) {
      if (!o || typeof o !== 'object' || ++this.spent > 200000) continue; const v = this.layer(o, W, H, d); if (!v) continue;
      if (o.isMask && v.d) { const held: Node = { w: v.w, h: v.h, m: v.m, clip: v.d, kids: [] }, under = out; out = v.fills?.length ? [...under, v] : under; const rest: Node[] = []; const above = list.slice(0, list.indexOf(o)).reverse(); for (const q of above) { const k = this.layer(q, W, H, d); if (k) (q.ignoreMask ? rest : held.kids!).push(k); } const [a, b, c, e, x, y] = v.m!, t = a * e - b * c || 1; held.kids = [{ w: W, h: H, m: [e / t, -b / t, -c / t, a / t, (c * y - e * x) / t, (b * x - a * y) / t], kids: held.kids }]; return [...out, held, ...rest]; }
      out.push(v);
    }
    return out;
  }
  private layer(o: J, W: number, H: number, d: number): Node | null {
    if (o.isVisible === false) return null; const sized = o.width !== undefined, w = n(o.width), h = n(o.height), pin = n(o.anchor);
    let x = n(o.x), y = n(o.y); if (sized) { if (pin & 32) x += (W - w) / 2; else if ((pin & 6) === 4) x = W - w - x; if (pin & 64) y += (H - h) / 2; else if ((pin & 9) === 8) y = H - h - y; }
    const v: Node = { name: o.name, w, h, m: sized ? place(x, y, w, h, n(o.rotation), !!o.isFlippedHorizontal, !!o.isFlippedVertical) : move(x, y), opacity: n(o.opacity, 1) };
    if (o.type === 'group') { v.kids = this.layers(o.children, sized ? w : W, sized ? h : H, d + 1); if (!sized) { v.w = W; v.h = H; } return v.kids.length ? v : null; }
    if (o.type === 'text') { v.lines = this.text(o, w, h); return v.lines.length ? v : null; }
    if (o.type === 'rectangle' || o.type === 'image') v.d = rect(w, h); else if (o.type === 'oval' || o.type === 'ellipse') v.d = ellipse(w, h);
    else if (o.type === 'path' && drawn(o)) { v.d = `M${o.points.map((p: J) => `${n(p.x) * w} ${n(p.y) * h}`).join('L')}${o.isClosed ? 'Z' : ''}`; v.open = !o.isClosed; }
    else return null;
    v.fills = (o.fills ?? []).map(this.paint).filter(Boolean); return v;
  }
  private text(o: J, w: number, h: number) {
    const s = String(o.content ?? ''), as: J[] = o.textAttributes ?? []; let i = 0; const runs: Run[] = [];
    const push = (to: number, a: J | undefined) => { if (to <= i) return; const t = a?.attributes ?? {}, ft = t.font ?? {}, q = face(String(ft.postScriptName ?? ft.family ?? '')); runs.push({ s: s.slice(i, to), face: { family: ft.family ?? q.family, weight: q.weight !== 400 ? q.weight : n(ft.weightNum, 400), italic: !!ft.italic || q.italic }, size: n(ft.size, 16), paint: tone(t.color), spacing: n(t.characterSpacing) }); i = to; };
    for (const a of as) push(Math.min(s.length, n(a.range?.[1], s.length) + 1), a); push(s.length, as[as.length - 1]);
    const first = as[0]?.attributes ?? {}, ps: Para[] = paras(runs).map(runs => ({ runs, align: first.textAlign, line: n(first.lineHeight) || undefined, after: n(first.paragraphSpacing) })); return set(ps, { w, h, auto: o.width?.unit === 'auto' }).lines;
  }
  private count(l: any, d = 0) { if (Array.isArray(l) && d < 60) for (const o of l) { if (o?.isVisible === false) continue; if (o?.type === 'group') this.count(o.children, d + 1); else if (!drawn(o)) this.missed++; } }
  page(p: J): Board[] {
    const out: Board[] = [], rest: J[] = []; for (const a of p.children ?? []) if (a?.type === 'artboard') { const w = n(a.width, 1), h = n(a.height, 1); out.push(board(this.pics, String(a.name ?? ''), n(a.x), n(a.y), w, h, (a.fills ?? []).map(this.paint).filter(Boolean), () => { this.spent = 0; return this.layers(a.children, w, h); })); this.count(a.children); } else rest.push(a);
    const l = loose(this.pics, this.layers(rest, 0, 0)); return l ? [l, ...out] : out;
  }
}
