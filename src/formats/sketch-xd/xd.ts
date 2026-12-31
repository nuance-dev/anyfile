// Adobe XD: every artboard is a tree of JSON, components are kept once and referred to.
import { type Board, type Line, type M, type Node, type Paint, type Pictures, type Run, type Shadow, type Stop, board, ellipse, hex, loose, move, mul, outside, rect, solid } from './draw.ts';
import { bend, bounds } from './path.ts';
import { face, weightOf } from './type.ts';
import type { J } from './sketch.ts';

const n = (v: any, d = 0) => { const r = +v; return Number.isFinite(r) ? r : d; };
const tone = (c: any): [string, number] => { const v = c?.value ?? c; if (typeof v === 'number') return [hex(v >>> 16 & 255, v >>> 8 & 255, v & 255), (v >>> 24 & 255) / 255]; if (c?.mode === 'CMYK' || v?.c !== undefined) { const k = 1 - n(v.k); return [hex((1 - n(v.c)) * k * 255, (1 - n(v.m)) * k * 255, (1 - n(v.y)) * k * 255), n(c.alpha, 1)]; } if (c?.mode === 'Gray') return [hex(n(v?.g) * 255, n(v?.g) * 255, n(v?.g) * 255), n(c.alpha, 1)]; return [hex(n(v?.r), n(v?.g), n(v?.b)), n(c?.alpha, 1)]; };
const matrix = (t: any): M | undefined => t ? [n(t.a, 1), n(t.b), n(t.c), n(t.d, 1), n(t.tx), n(t.ty)] : undefined;

export class Xd {
  private known = new Map<string, J>(); private depth = 0; private spent = 0; readonly pics: Pictures; readonly gradients: J;
  constructor(roots: J[], gradients: J, pics: Pictures) { this.pics = pics; this.gradients = gradients; const go = (o: any, d = 0) => { if (!o || typeof o !== 'object' || d > 200) return; if (Array.isArray(o)) { for (const x of o) go(x, d + 1); return; } for (const k of [o.id, o.guid]) if (typeof k === 'string' && o.type && (o.type !== 'syncRef' || k === o.guid) && !this.known.has(k)) this.known.set(k, o); for (const k of ['children', 'group', 'shape', 'artboard', 'states', 'meta', 'ux', 'clipPathResources', 'symbols', 'stateList']) if (o[k] && typeof o[k] === 'object') go(o[k], d + 1); }; for (const r of roots) go(r); }

  /** A copy points at its original and says only what differs. */
  private whole(o: J, d = 0): J | null { if (o.type !== 'syncRef') return o; if (d > 40) return null; const s = this.known.get(o.syncSourceGuid); if (!s || s === o) return null; const w = this.whole(s, d + 1); if (!w) return null; return over(w, { ...o, type: w.type, id: o.guid ?? o.id }); }

  private paint(p: J | undefined, w: number, h: number, x = 0, y = 0): Paint | null {
    if (!p || p.type === 'none') return null; if (p.type === 'solid' || (!p.type && p.color)) { const [c, a] = tone(p.color); return a > 0 ? solid(c, a) : null; }
    if (p.type === 'gradient' && p.gradient) {
      const g = p.gradient, r = g.meta?.ux?.gradientResources ?? this.gradients[g.ref] ?? {}, stops: Stop[] = (r.stops ?? g.stops ?? []).map((s: J) => { const [c, a] = tone(s.color); return { at: n(s.offset), color: c, a }; }); if (!stops.length) return null; const box: M = g.units === 'userSpaceOnUse' ? [1, 0, 0, 1, -x, -y] : [w, 0, 0, h, 0, 0], t = matrix(g.transform);
      if (r.type === 'angular') { const u = g.meta?.ux ?? {}, a = n(u.rotation) * Math.PI / 180, l = [...stops].sort((a, b) => a.at - b.at); if (l[0].at > 0) l.unshift({ ...l[0], at: 0 }); return { kind: 'angular', stops: l, m: mul([1, 0, 0, 1, n(u.x, .5) * w, n(u.y, .5) * h], [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]) }; }
      if (r.type === 'radial' || g.r !== undefined) { const R = n(g.r, .5); return { kind: 'radial', stops, m: mul(t ? mul(box, t) : box, [R, 0, 0, R, n(g.cx, .5), n(g.cy, .5)]) }; }
      const x1 = n(g.x1), y1 = n(g.y1), x2 = n(g.x2), y2 = n(g.y2), m: M = [x2 - x1, y2 - y1, -(y2 - y1), x2 - x1, x1, y1]; return { kind: 'linear', stops, m: mul(t ? mul(box, t) : box, m) };
    }
    if (p.type === 'pattern' && p.pattern) { const u = p.pattern.meta?.ux ?? {}, k = String(u.uid ?? ''), pic = this.pics.get(k); if (!pic) return null; const s = n(u.scale, 1) || 1, sx = s * (n(u.scaleX, 1) || 1), sy = s * (n(u.scaleY, 1) || 1); if (u.scaleBehavior === 'fill' && s === 1) return { kind: 'image', image: k, mode: 'stretch' }; const c = u.scaleBehavior === 'fill' ? [w, h] : (z => [pic.w * z, pic.h * z])(Math.max(w / pic.w, h / pic.h)), iw = c[0] * sx, ih = c[1] * sy, a = (u.flipX ? -1 : 1), b = (u.flipY ? -1 : 1); return { kind: 'image', image: k, m: [iw * a, 0, 0, ih * b, (w - iw * a) / 2 + n(u.offsetX) * w, (h - ih * b) / 2 + n(u.offsetY) * h] }; }
    return null;
  }

  private outline(s: J): string {
    switch (s.type) {
      case 'rect': return rect(n(s.width), n(s.height), Array.isArray(s.r) ? s.r.map((v: any) => n(v)) : n(s.r), n(s.x), n(s.y));
      case 'circle': { const r = n(s.r); return ellipse(r * 2, r * 2, n(s.cx) - r, n(s.cy) - r); } case 'ellipse': return ellipse(n(s.rx) * 2, n(s.ry) * 2, n(s.cx) - n(s.rx), n(s.cy) - n(s.ry));
      case 'line': return `M${n(s.x1)} ${n(s.y1)}L${n(s.x2)} ${n(s.y2)}`; case 'polygon': return Array.isArray(s.points) && s.points.length ? soft(s.points.map((p: J) => [n(p.x), n(p.y)]), n(s['uxdesign#cornerRadius'])) : '';
      default: return typeof s.path === 'string' ? s.path : '';
    }
  }

  private effects(o: Node, s: J | undefined): Node {
    if (!s) return o; if (s.opacity !== undefined) o.opacity = n(s.opacity, 1); if (s.blendMode && s.blendMode !== 'pass-through') o.blend = String(s.blendMode); const sh: Shadow[] = [];
    for (const q of s.filters ?? []) { if (!q || q.visible === false) continue; const p = q.params ?? {}; for (const [k, inner] of [['dropShadows', false], ['innerShadows', true]] as const) for (const d of p[k] ?? []) { const [c, a] = tone(d.color); sh.push({ x: n(d.dx), y: n(d.dy), blur: n(d.r), color: c, a, inner }); } if (q.type === 'uxdesign#blur' && !p.backgroundEffect && n(p.blurAmount) > 0) o.blur = n(p.blurAmount); }
    if (sh.length) o.shadows = sh; return o;
  }

  nodes(list: any): Node[] { if (!Array.isArray(list)) return []; const out: Node[] = []; for (const k of list) { const v = k && typeof k === 'object' ? this.node(k) : null; if (v) out.push(v); } return out; }
  private node(raw: J): Node | null {
    if (this.depth > 80 || ++this.spent > 400000) return null; this.depth++;
    try {
      const o = this.whole(raw); if (!o || o.visible === false) return null; const u = o.meta?.ux ?? {}, m = matrix(o.transform), st = o.style ?? {};
      if (o.type === 'text') { const t = this.text(o); t.m = m; t.name = o.name; return this.effects(t, st); }
      if (o.type === 'shape' && o.shape) {
        const s = o.shape, d0 = this.outline(s); if (!d0) return null; const [x, y, x1, y1] = bounds(d0), w = x1 - x, h = y1 - y, still = Math.abs(x) < 1e-6 && Math.abs(y) < 1e-6, d = still ? d0 : bend(d0, move(-x, -y)), v: Node = { name: o.name, w, h, d, m: still ? m : mul(m ?? move(0, 0), move(x, y)), open: s.type === 'line' || (s.type === 'path' && !/z/i.test(d0)), rule: s.winding === 'evenodd' || s.type === 'compound' ? 'evenodd' : 'nonzero' };
        const f = this.paint(st.fill, w, h, x, y); if (f && s.type !== 'line') v.fills = [f]; if (st.stroke && st.stroke.type !== 'none') { const p = this.paint({ type: 'solid', ...st.stroke }, w, h, x, y), wide = n(st.stroke.width, 1); if (p && wide > 0) v.strokes = [{ paint: p, w: wide, at: st.stroke.align === 'inside' ? 'in' : st.stroke.align === 'outside' ? 'out' : 'center', cap: st.stroke.cap, join: st.stroke.join, dash: Array.isArray(st.stroke.dash) ? st.stroke.dash.map((q: any) => n(q)) : undefined }]; } return this.effects(v, st);
      }
      const kids = this.nodes((o.group ?? o.artboard ?? o).children); if (!kids.length) return null; const g: Node = { name: o.name, m, w: 0, h: 0, kids }, b = kids.map(k => outside(k)); g.w = Math.max(...b.map(v => v[2])); g.h = Math.max(...b.map(v => v[3])); const x0 = Math.min(...b.map(v => v[0])), y0 = Math.min(...b.map(v => v[1])), cut = (d: string) => { g.kids = [{ w: g.w, h: g.h, kids, clip: d }]; };
      const mask = u.clipPathResources?.children?.[0]; if (mask) { const s = this.whole(mask), d = s?.shape ? this.outline(s.shape) : ''; if (d) { const v: Node = { w: g.w, h: g.h, kids, clip: bend(d, matrix(s!.transform) ?? [1, 0, 0, 1, 0, 0]), clipRule: s!.shape.winding === 'evenodd' || s!.shape.type === 'compound' ? 'evenodd' : 'nonzero' }; g.kids = [v]; } }
      else if (u.repeatGrid) cut(rect(n(u.repeatGrid.width), n(u.repeatGrid.height))); else if (u.scrollingType) { const vw = n(u.viewportWidth), vh = n(u.viewportHeight), ox = n(u.offsetX), oy = n(u.offsetY); cut(rect(vw || g.w - x0 + 2e3, vh || g.h - y0 + 2e3, 0, vw ? ox : x0 - 1e3, vh ? oy : y0 - 1e3)); }
      return this.effects(g, st);
    } finally { this.depth--; }
  }

  private text(o: J): Node {
    const t = o.text ?? {}, raw = String(t.rawText ?? ''), st = o.style ?? {}, ranges: J[] = o.meta?.ux?.rangedStyles ?? [], frame = t.frame ?? {}, w = n(frame.width), h = n(frame.height), al = st.textAttributes?.paragraphAlign ?? 'left', lines: Line[] = []; let edge = 0; const ends = ranges.map(r => [edge, edge += n(r.length)]); const range = (i: number) => ranges[ends.findIndex(([a, b]) => i >= a && i < b)] ?? ranges[ranges.length - 1];
    const run = (from: number, to: number, s: J): Run[] => {
      const out: Run[] = []; let i = from; while (i < to) {
        const r = range(i) ?? {}, k = ends.find(([a, b]) => i >= a && i < b), j = Math.min(to, k ? k[1] : to), fd = { ...st.font, ...s.font }, size = n(r.fontSize ?? fd.size, 12), ps = String(fd.postscriptName ?? ''), fam = String(r.fontFamily ?? fd.family ?? ''), named = face(ps && /-/.test(ps) ? ps : fam), family = /[-]/.test(fam) ? face(fam).family : fam || named.family, style = String(r.fontStyle ?? fd.style ?? ''), sp = n(r.charSpacing ?? st.textAttributes?.letterSpacing) / 1000 * size, c = r.fill?.value !== undefined ? tone(r.fill.value) : null, p = c ? solid(c[0], c[1]) : this.paint(s.fill ?? st.fill, w || 100, h || size) ?? solid('#000', 0);
        let q = raw.slice(i, j); const up = r.textTransform; if (up === 'uppercase') q = q.toUpperCase(); else if (up === 'lowercase') q = q.toLowerCase(); else if (up === 'titlecase') q = q.replace(/(^|\s)(\S)/g, (_, a, b) => a + b.toUpperCase());
        const sub = r.textScript === 'superscript' ? .33 : r.textScript === 'subscript' ? -.18 : 0; out.push({ s: q.replace(/[\r\n]/g, ''), face: { family, weight: style ? weightOf(style) : named.weight, italic: /ital|obl/i.test(style) || named.italic }, size: sub ? size * .6 : size, rise: sub ? size * sub : undefined, paint: p, spacing: sp, under: r.underline ?? st.textAttributes?.decoration?.includes?.('underline'), strike: r.strikethrough ?? st.textAttributes?.decoration?.includes?.('line-through') }); i = Math.max(j, i + 1);
      } return out;
    };
    for (const p of t.paragraphs ?? []) for (const row of p?.lines ?? []) {
      if (!Array.isArray(row)) continue; const parts: J[] = row.filter((s: any) => s && n(s.to) > n(s.from)); if (!parts.length) continue; const x = n(parts[0].x), y = n(parts[0].y), runs = parts.flatMap(s => run(n(s.from), Math.min(n(s.to), raw.length), s.style ?? {})); if (!runs.length) continue; const last = runs[runs.length - 1]; last.s = last.s.trimEnd();
      if (al === 'center') { const c = frame.type === 'positioned' || !w ? 0 : w / 2; lines.push({ x: c, y, anchor: 'middle', fit: (x < 0 && frame.type === 'autoHeight' ? -x : c - x) * 2, runs }); } else if (al === 'right') { const r = frame.type === 'positioned' || !w ? 0 : w; lines.push({ x: r, y, anchor: 'end', fit: x < 0 && frame.type === 'autoHeight' ? -x : r - x, runs }); } else lines.push({ x, y, runs });
    }
    return { w: w || Math.max(1, ...lines.map(l => l.runs.reduce((a, r) => a + r.s.length * r.size * .6, 0))), h: h || 20, lines: trim(lines) };
  }
}
/** Only believe a width when it could be one. */
const trim = (ls: Line[]) => { for (const l of ls) if (l.fit !== undefined) { const g = l.runs.reduce((a, r) => a + r.s.length * (r.size * .5 + (r.spacing ?? 0)), 0); if (!(l.fit > g * .45 && l.fit < g * 2.2)) l.fit = undefined; } return ls; };
function over(a: any, b: any): any { if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) return b === undefined ? a : b; const r = { ...a }; for (const k in b) { if (k === 'fill' || k === 'stroke' || k === 'transform') r[k] = b[k]; else if (k === 'children' || k !== 'syncSourceGuid') r[k] = over(a[k], b[k]); } return r; }
function soft(p: number[][], r: number): string {
  if (!(r > 0)) return `M${p.map(q => q.map(v => +v.toFixed(4)).join(' ')).join('L')}Z`; let d = ''; const N = p.length;
  for (let i = 0; i < N; i++) { const a = p[(i + N - 1) % N], b = p[i], c = p[(i + 1) % N], la = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, lc = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1, u = [(a[0] - b[0]) / la, (a[1] - b[1]) / la], v = [(c[0] - b[0]) / lc, (c[1] - b[1]) / lc], ang = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1]))) || 1, t = Math.min(r / Math.tan(ang / 2), la / 2, lc / 2), R = t * Math.tan(ang / 2); d += `${i ? 'L' : 'M'}${(b[0] + u[0] * t).toFixed(3)} ${(b[1] + u[1] * t).toFixed(3)}A${R.toFixed(3)} ${R.toFixed(3)} 0 0 ${u[0] * v[1] - u[1] * v[0] < 0 ? 1 : 0} ${(b[0] + v[0] * t).toFixed(3)} ${(b[1] + v[1] * t).toFixed(3)}`; } return d + 'Z';
}

export interface Place { name: string; x: number; y: number; w: number; h: number }
/** Boards of a document: its artboards where they lie, then whatever was left on the canvas. */
export function boards(xd: Xd, arts: { root: J; place: Place }[], rest: J[]): Board[] {
  const out: Board[] = []; for (const { root, place: p } of arts) { const paper: Paint[] = [], f = root.style?.fill; if (f) { const v = xd['paint'](f, p.w, p.h); if (v) paper.push(v); } out.push(board(xd.pics, p.name, p.x, p.y, p.w, p.h, paper, () => { xd['spent'] = 0; return [{ w: p.w, h: p.h, m: move(-p.x, -p.y), kids: xd.nodes(root.artboard?.children) }]; })); }
  const l = loose(xd.pics, xd.nodes(rest)); return l ? [l, ...out] : out;
}
