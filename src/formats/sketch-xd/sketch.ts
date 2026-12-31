// Sketch documents, from the JSON they are written in.
import { type Board, type M, type Node, type Paint, type Pictures, type Run, type Shadow, type Stop, type Stroke, along, board, ellipse, f, hex, loose, place, rect, solid } from './draw.ts';
import { bend } from './path.ts';
import { combine, type Op } from './bool.ts';
import { face, width } from './type.ts';
import { paras, set, type Para } from './text.ts';

export type J = Record<string, any>;
export interface Doc { document: J; pages: J[]; pics: Pictures; image(ref: any): string }

const BLEND = ['normal', 'darken', 'multiply', 'color-burn', 'lighten', 'screen', 'color-dodge', 'overlay', 'soft-light', 'hard-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'normal', 'plus-lighter'];
const CAP = ['butt', 'round', 'square'], JOIN = ['miter', 'round', 'bevel'], TIP = ['', 'arrow', 'filled', 'bar', 'circle', 'dot', 'square', 'block'];
const pt = (s: any): [number, number] => { if (typeof s === 'string') { const m = s.match(/-?[\d.]+(?:e[-+]?\d+)?/gi); return [+(m?.[0] ?? 0), +(m?.[1] ?? 0)]; } return [+(s?.x ?? 0), +(s?.y ?? 0)]; };
const color = (c: any): [string, number] => c ? [hex((c.red ?? 0) * 255, (c.green ?? 0) * 255, (c.blue ?? 0) * 255), c.alpha ?? 1] : ['#000000', 1];
const on = (l: any): any[] => Array.isArray(l) ? l.filter(x => x && x.isEnabled !== false && x.isEnabled !== 0) : [];

export function read(doc: Doc) {
  const masters = new Map<string, J>(), styles = new Map<string, J>(), swatches = new Map<string, J>();
  const learn = (ls: any, d = 0) => { if (Array.isArray(ls) && d < 60) for (const l of ls) { if (l?._class === 'symbolMaster') masters.set(l.symbolID, l); if (l?.layers) learn(l.layers, d + 1); } };
  for (const s of doc.document.foreignSymbols ?? []) if (s?.symbolMaster) { masters.set(s.symbolMaster.symbolID, s.symbolMaster); if (s.originalMaster) learn([s.originalMaster]); }
  for (const p of doc.pages) learn(p.layers); for (const s of doc.document.layerSymbols?.objects ?? []) if (s?._class === 'symbolMaster') masters.set(s.symbolID, s);
  for (const s of [...(doc.document.layerStyles?.objects ?? []), ...(doc.document.layerTextStyles?.objects ?? []), ...(doc.document.foreignLayerStyles ?? []).map((x: J) => x.localSharedStyle), ...(doc.document.foreignTextStyles ?? []).map((x: J) => x.localSharedStyle)]) if (s?.value) styles.set(s.do_objectID, s.value);
  for (const s of [...(doc.document.sharedSwatches?.objects ?? []), ...(doc.document.foreignSwatches ?? []).map((x: J) => x.localSwatch)]) if (s?.value) swatches.set(s.do_objectID, s.value);

  function paint(p: J, w: number, h: number): Paint | null {
    const o = p.contextSettings?.opacity ?? 1, blend = BLEND[p.contextSettings?.blendMode ?? 0]; if (o <= 0) return null; const t = p.fillType ?? 0;
    if (t === 1 && p.gradient) {
      const g = p.gradient, [ax, ay] = pt(g.from), [bx, by] = pt(g.to), stops: Stop[] = (g.stops ?? []).map((s: J) => { const [c, a] = color(s.color); return { at: s.position ?? 0, color: c, a }; }); if (!stops.length) return null;
      const x = ax * w, y = ay * h, X = bx * w, Y = by * h; if (g.gradientType === 2) return { kind: 'angular', stops: wrapStops(stops), m: [1, 0, 0, 1, w / 2, h / 2], a: o, blend };
      return { kind: g.gradientType === 1 ? 'radial' : 'linear', stops, m: along(x, y, X, Y, g.gradientType === 1 ? g.elipseLength || 1 : 1), a: o, blend };
    }
    if (t === 4 || (p.image && t > 1)) { const k = doc.image(p.image); if (!k) return null; return { kind: 'image', image: k, mode: (['tile', 'fill', 'stretch', 'fit'] as const)[p.patternFillType ?? 1] ?? 'fill', scale: p.patternTileScale || 1, a: o, blend }; }
    if (t === 5) return null; const [c, a] = color(p.color); return a * o > 0 ? { ...solid(c, a * o), blend } : null;
  }
  // Around the middle the first and last colours meet.
  const wrapStops = (s: Stop[]) => { const l = [...s].sort((a, b) => a.at - b.at); if (l[0].at > 0) l.unshift({ ...l[l.length - 1], at: 0 }); if (l[l.length - 1].at < 1) l.push({ ...l[0], at: 1 }); return l; };
  const shadows = (s: J): Shadow[] => [...on(s.shadows).map(x => ({ x, inner: !!x.isInnerShadow })), ...on(s.innerShadows).map(x => ({ x, inner: true }))].map(({ x, inner }) => { const [c, a] = color(x.color); return { x: x.offsetX ?? 0, y: x.offsetY ?? 0, blur: (x.blurRadius ?? 0) / 2, spread: x.spread ?? 0, color: c, a: a * (x.contextSettings?.opacity ?? 1), inner }; });
  function dress(n: Node, s: J | undefined, w: number, h: number): Node {
    if (!s) return n; const bo = s.borderOptions ?? {}; n.fills = on(s.fills).map(p => paint(p, w, h)).filter(p => !!p);
    n.strokes = on(s.borders).map((b): Stroke | null => { const p = paint({ ...b, contextSettings: b.contextSettings }, w, h), dash = (bo.dashPattern ?? []).map(Number); return p && { paint: p, w: b.thickness ?? 1, at: (['center', 'in', 'out'] as const)[b.position ?? 0] ?? 'center', cap: CAP[bo.lineCapStyle ?? 0], join: JOIN[bo.lineJoinStyle ?? 0], dash, start: TIP[s.startMarkerType ?? s.startDecorationType ?? 0], end: TIP[s.endMarkerType ?? s.endDecorationType ?? 0] }; }).filter(x => !!x);
    n.shadows = shadows(s); return effects(n, s);
  }
  function effects(n: Node, s: J | undefined): Node { if (!s) return n; const c = s.contextSettings; if (c) { n.opacity = c.opacity ?? 1; const b = BLEND[c.blendMode ?? 0]; if (b !== 'normal') n.blend = b; } for (const b of s.blurs ? on(s.blurs) : on([s.blur])) if ((b.type ?? 0) === 0 && b.radius > 0) n.blur = b.radius; return n; }

  /* Outlines */
  function points(l: J, w: number, h: number): { d: string; open: boolean } {
    const src = l.points ?? l.path?.points; if (l._class === 'oval' && !l.edited) return { d: ellipse(w, h), open: false }; if (!Array.isArray(src) || !src.length) return { d: rect(w, h, l.fixedRadius ?? 0), open: false };
    const open = (l.isClosed ?? l.path?.isClosed) === false, n = src.length; const P = src.map((p: J) => { const q = pt(p.point), a = p.hasCurveTo ? pt(p.curveTo) : q, b = p.hasCurveFrom ? pt(p.curveFrom) : q; return { x: q[0] * w, y: q[1] * h, ax: a[0] * w, ay: a[1] * h, bx: b[0] * w, by: b[1] * h, r: p.cornerRadius || (l._class === 'rectangle' ? l.fixedRadius : 0) || 0, round: !p.hasCurveTo && !p.hasCurveFrom, ca: !!p.hasCurveTo, cb: !!p.hasCurveFrom }; });
    // A rounded corner eats into both edges; when two corners want more than an edge has, both give way.
    const cut = P.map((p, i) => { if (!p.r || !p.round || (open && (i === 0 || i === n - 1)) || n < 3) return null; const a = P[(i + n - 1) % n], b = P[(i + 1) % n]; if (a.cb || b.ca) { /* a curve comes in: keep the corner modest */ } const la = Math.hypot(a.x - p.x, a.y - p.y), lb = Math.hypot(b.x - p.x, b.y - p.y); if (la < 1e-6 || lb < 1e-6) return null; const ux = (a.x - p.x) / la, uy = (a.y - p.y) / la, vx = (b.x - p.x) / lb, vy = (b.y - p.y) / lb, ang = Math.acos(Math.max(-1, Math.min(1, ux * vx + uy * vy))); if (ang > Math.PI - 1e-3 || ang < 1e-3) return null; return { t: p.r / Math.tan(ang / 2), la, lb, ang, ux, uy, vx, vy }; });
    const ends = cut.map((c, i) => { if (!c) return null; const pc = cut[(i + n - 1) % n], nc = cut[(i + 1) % n], share = (len: number, o: typeof c | null) => !o ? len : c.t + o.t > len ? len * c.t / (c.t + o.t) : len; const t = Math.min(c.t, share(c.la, pc), share(c.lb, nc)), r = t * Math.tan(c.ang / 2), p = P[i]; return { x0: p.x + c.ux * t, y0: p.y + c.uy * t, x1: p.x + c.vx * t, y1: p.y + c.vy * t, r, turn: c.ux * c.vy - c.uy * c.vx < 0 ? 1 : 0 }; });
    let d = ''; for (let i = 0; i < n; i++) { const p = P[i], e = ends[i], x = e?.x0 ?? p.x, y = e?.y0 ?? p.y; if (!i) d = `M${f(x)} ${f(y)}`; else { const q = P[i - 1]; d += q.cb || p.ca ? `C${f(q.bx)} ${f(q.by)} ${f(p.ax)} ${f(p.ay)} ${f(x)} ${f(y)}` : `L${f(x)} ${f(y)}`; } if (e) d += `A${f(e.r)} ${f(e.r)} 0 0 ${e.turn} ${f(e.x1)} ${f(e.y1)}`; }
    if (!open) { const q = P[n - 1], p = P[0]; if (q.cb || p.ca) d += `C${f(q.bx)} ${f(q.by)} ${f(p.ax)} ${f(p.ay)} ${f(ends[0]?.x0 ?? p.x)} ${f(ends[0]?.y0 ?? p.y)}`; d += 'Z'; } return { d, open };
  }
  const frame = (l: J) => { const r = l.frame ?? {}; return { x: +r.x || 0, y: +r.y || 0, w: +r.width || 0, h: +r.height || 0 }; };
  const spot = (l: J, r = frame(l)): M => place(r.x, r.y, r.w, r.h, -(l.rotation || 0), !!l.isFlippedHorizontal, !!l.isFlippedVertical);
  /** The outline of a shape in its own box, children combined. */
  function outline(l: J, w: number, h: number, depth = 0): { d: string; open: boolean; rule: 'evenodd' | 'nonzero' } {
    if (l._class !== 'shapeGroup') return { ...points(l, w, h), rule: 'evenodd' }; let d = '', open = true, any = false, rule: 'evenodd' | 'nonzero' = (l.windingRule ?? 1) === 0 ? 'nonzero' : 'evenodd'; if (depth > 40) return { d, open, rule };
    const kids = (l.layers ?? []).filter((k: J) => k?.isVisible !== false && k?.frame);
    for (const k of kids) { const r = frame(k), o = outline(k, r.w, r.h, depth + 1), m = spot(k, r), t = bend(o.d, m), op = (['union', 'subtract', 'intersect', 'exclude'] as (Op | undefined)[])[k.booleanOperation ?? -1]; if (!any) { d = t; if (o.rule === 'nonzero' && kids.length === 1) rule = 'nonzero'; } else if (!op || op === 'exclude' || o.open) d += t; else { d = combine(d, t, op, rule, o.rule); rule = 'evenodd'; } any = true; open &&= o.open; }
    return { d, open: open && any, rule };
  }

  /* Text */
  function attrs(a: J, st: J | undefined): { run: Omit<Run, 's'>; para: Omit<Para, 'runs'>; up: number } {
    const e = { ...(st?.encodedAttributes ?? {}), ...a }, fd = e.MSAttributedStringFontAttribute?.attributes ?? e.NSFont?.attributes ?? {}, [c, al] = e.MSAttributedStringColorAttribute || e.MSAttributedStringColorDictionaryAttribute ? color(e.MSAttributedStringColorAttribute ?? e.MSAttributedStringColorDictionaryAttribute) : e.NSColor ? color(e.NSColor) : ['#000000', 1] as [string, number], p = e.paragraphStyle ?? e.NSParagraphStyle ?? {};
    return { run: { face: face(String(fd.name ?? 'Helvetica')), size: +fd.size || 12, paint: solid(c, al), spacing: +(e.kerning ?? e.NSKern ?? 0) || 0, under: !!(e.underlineStyle || e.NSUnderline), strike: !!(e.strikethroughStyle || e.NSStrikethrough) }, para: { align: (['left', 'right', 'center', 'justify', 'left'] as const)[p.alignment ?? 4] ?? 'left', line: +(p.maximumLineHeight || p.minimumLineHeight || 0), after: +p.paragraphSpacing || 0 }, up: +(e.MSAttributedStringTextTransformAttribute ?? 0) };
  }
  const cased = (s: string, up: number) => up === 1 ? s.toUpperCase() : up === 2 ? s.toLowerCase() : s;
  function text(l: J, w: number, h: number): Node {
    const as = l.attributedString ?? {}, s = String(as.string ?? ''), st = l.style?.textStyle, runs: (Run & { p: Omit<Para, 'runs'> })[] = []; let at = 0;
    const over = on(l.style?.fills).map(p => paint(p, w, h)).filter(p => !!p), full = over.findLastIndex(p => (p.a ?? 1) >= 1 && !p.blend?.match(/[^normal]/) && p.kind !== 'image' && (p.stops ?? []).every(s => s.a >= 1)), own = full >= 0 ? [over[full]] : [];
    for (const a of as.attributes ?? []) { const from = a.location ?? at, n = Math.min(a.length ?? s.length, s.length - from); if (n <= 0) continue; const { run, para, up } = attrs(a.attributes ?? {}, st); if (own.length) run.paint = own[own.length - 1]!; runs.push({ ...run, s: cased(s.slice(from, from + n), up), p: para }); at = from + n; }
    if (!runs.length && s) { const { run, para, up } = attrs({}, st); if (own.length) run.paint = own[own.length - 1]!; runs.push({ ...run, s: cased(s, up), p: para }); }
    const v = st?.verticalAlignment ?? 0, ps = paras(runs).map(r => ({ runs: r, ...(r[0] as Run & { p: Omit<Para, 'runs'> } | undefined)?.p })), auto = (l.textBehaviour ?? 1) === 0;
    const { lines } = set(ps, { w, h, auto, tall: l.textBehaviour === 1 && !l.stale, valign: v === 1 ? 'middle' : v === 2 ? 'bottom' : 'top' }); const n = effects({ w, h, lines }, l.style); n.shadows = shadows(l.style ?? {}).filter(s => !s.inner); const more = over.slice(full + 1); if (more.length) n.kids = more.map(p => ({ w, h, blend: p.blend, lines: lines.map(l => ({ ...l, runs: l.runs.map(r => ({ ...r, paint: { ...p, blend: undefined } })) })) })); return n;
  }

  /* Layers */
  type Over = Map<string, J[]>;
  function fit(ls: J[], ow: number, oh: number, nw: number, nh: number): J[] {
    if (Math.abs(ow - nw) < .01 && Math.abs(oh - nh) < .01) return ls; const axis = (p: number, s: number, o: number, n: number, near: boolean, far: boolean, fixed: boolean): [number, number] => { const k = o ? n / o : 1; if (near && far) return [p, Math.max(0, n - (o - p - s) - p)]; if (fixed) return near ? [p, s] : far ? [n - (o - p), s] : [(p + s / 2) * k - s / 2, s]; if (near) return [p, s * k]; if (far) { const z = s * k; return [n - (o - p - s) - z, z]; } return [p * k, s * k]; };
    return ls.map(l => { if (!l?.frame) return l; const c = l.resizingConstraint ?? 63, r = frame(l), [x, w] = axis(r.x, r.w, ow, nw, !(c & 4), !(c & 1), !(c & 2)), [y, h] = axis(r.y, r.h, oh, nh, !(c & 32), !(c & 8), !(c & 16)); return { ...l, frame: { x, y, width: w, height: h }, ...(l._class === 'text' && l.textBehaviour === 0 && w !== r.w ? { textBehaviour: 1 } : {}), ...(l.layers ? { layers: l._class === 'shapeGroup' ? scale(l.layers, r.w ? w / r.w : 1, r.h ? h / r.h : 1) : fit(l.layers, r.w, r.h, w, h) } : {}) }; });
  }
  const scale = (ls: J[], a: number, b: number): J[] => ls.map(l => { const r = frame(l); return { ...l, frame: { x: r.x * a, y: r.y * b, width: r.w * a, height: r.h * b }, ...(l.layers ? { layers: scale(l.layers, a, b) } : {}) }; });

  let depth = 0, spent = 0;
  function layers(ls: any, over?: Over): Node[] {
    const out: Node[] = []; if (!Array.isArray(ls)) return out; let into = out;
    for (const l of ls) {
      if (!l || typeof l !== 'object') continue; if (l.shouldBreakMaskChain) into = out; if (l.isVisible === false && !l.hasClippingMask) continue; const n = l.isVisible === false ? null : layer(l, over); if (l.hasClippingMask) {
        if (n) into.push(n); const r = frame(l), shape = ['shapeGroup', 'shapePath', 'rectangle', 'oval', 'triangle', 'star', 'polygon'].includes(l._class), g: Node = { w: r.x + r.w, h: r.y + r.h, kids: [] };
        if (l.clippingMaskMode === 1 && n) g.mask = n; else if (shape) { const o = outline(l, r.w, r.h); g.clip = bend(o.d, spot(l, r)); g.clipRule = o.rule; } else g.clip = bend(rect(r.w, r.h), spot(l, r)); into.push(g); into = g.kids!; continue;
      }
      if (n) into.push(n);
    }
    return out;
  }
  const pick = (over: Over | undefined, l: J) => over?.get(l.do_objectID) ?? [];
  function change(l: J, over: Over): J {
    let o = l; for (const c of pick(over, l)) if (c.path.length === 0) {
      const v = c.value, k = c.prop as string;
      if (k === 'stringValue' && l._class === 'text') { const as = l.attributedString ?? {}, a = as.attributes?.[0]; o = { ...o, attributedString: { ...as, string: String(v), attributes: a ? [{ ...a, location: 0, length: String(v).length }] : [] } }; }
      else if (k === 'isVisible') o = { ...o, isVisible: !!v && v !== '0' };
      else if ((k === 'layerStyle' || k === 'textStyle') && styles.has(v)) { const s = styles.get(v)!; o = { ...o, style: s }; if (k === 'textStyle' && l._class === 'text') { const as = o.attributedString ?? {}; o.attributedString = { ...as, attributes: [{ location: 0, length: String(as.string ?? '').length, attributes: s.textStyle?.encodedAttributes ?? {} }] }; } }
      else if (k === 'image') o = l._class === 'bitmap' ? { ...o, image: v } : { ...o, style: { ...o.style, fills: (o.style?.fills ?? []).map((p: J) => p.fillType === 4 ? { ...p, image: v } : p) } };
      else if (/^(textColor|textSize|textWeight|textHorizontalAlignment|textLineHeight)$/.test(k) && l._class === 'text') { const as = o.attributedString ?? {}; o = { ...o, attributedString: { ...as, attributes: (as.attributes ?? []).map((a: J) => { const e = { ...a.attributes }; if (k === 'textColor' && v?.red !== undefined) e.MSAttributedStringColorAttribute = v; if (k === 'textSize') e.MSAttributedStringFontAttribute = { ...e.MSAttributedStringFontAttribute, attributes: { ...e.MSAttributedStringFontAttribute?.attributes, size: +v } }; if (k === 'textHorizontalAlignment') e.paragraphStyle = { ...e.paragraphStyle, alignment: +v }; return { ...a, attributes: e }; }) } }; }
      else if (/^(fillColor|color:(fill|border|shadow|tint)-(\d+))$/.test(k) && (v?.red !== undefined || swatches.has(v))) { const col = v?.red !== undefined ? v : swatches.get(v), m = k.match(/(fill|border|shadow|tint)-(\d+)/), list = m?.[1] === 'border' ? 'borders' : m?.[1] === 'shadow' ? 'shadows' : 'fills', i = +(m?.[2] ?? 0); o = { ...o, style: { ...o.style, [list]: (o.style?.[list] ?? []).map((p: J, j: number) => j === i ? { ...p, color: col } : p) } }; }
    }
    return o;
  }
  /** Overrides that name a layer deeper inside, handed on to the symbol they are for. */
  const deeper = (over: Over | undefined, id: string) => { const m: Over = new Map(); for (const c of over?.get(id) ?? []) if (c.path.length) add(m, c.path[0], { ...c, path: c.path.slice(1) }); return m; };
  const add = (m: Over, id: string, c: J) => { const a = m.get(id); if (a) a.push(c); else m.set(id, [c]); };
  function layer(l: J, over?: Over): Node | null {
    if (depth > 60 || ++spent > 400000) return null; if (over?.size) { l = change(l, over); if (l.isVisible === false) return null; } const r = frame(l), { w, h } = r, m = spot(l, r), name = l.name; depth++;
    try {
      switch (l._class) {
        case 'group': case 'artboard': case 'graphic': case 'frame': {
          const kids = layers(l.layers, over), framed = l._class !== 'group' || (l.groupBehavior ?? 0) > 0, n: Node = { name, m, w, h, kids };
          if (framed) { dress(n, l.style, w, h); if (l.hasBackgroundColor && !n.fills?.length) { const [c, a] = color(l.backgroundColor); n.fills = [solid(c, a)]; } n.d = rect(w, h, l.style?.corners?.radii ?? 0); if (l._class === 'artboard' ? l.clippingBehavior !== 2 : l.clippingBehavior !== 2) n.clip = n.d; }
          else { effects(n, l.style); n.shadows = shadows(l.style ?? {}).filter(s => !s.inner); const t = on(l.style?.fills)[0]; if (t && !(t.fillType ?? 0)) { const [c, a] = color(t.color); n.tint = { color: c, a: a * (t.contextSettings?.opacity ?? 1) }; } } return n;
        }
        case 'symbolInstance': {
          const mine = over ? pick(over, l) : [], swap = mine.find(c => c.prop === 'symbolID' && !c.path.length), id = swap ? swap.value : l.symbolID; if (!id) return null; const s = masters.get(id); if (!s) return null;
          const inner = deeper(over, l.do_objectID), given: J[] = l.overrideValues ?? []; for (const v of given) { const k = String(v.overrideName ?? ''), u = k.lastIndexOf('_'), path = k.slice(0, u).split('/'); if (u > 0 && !(inner.get(path[0]) ?? []).some(c => c.prop === k.slice(u + 1) && c.path.join('/') === path.slice(1).join('/'))) add(inner, path[0], { path: path.slice(1), prop: k.slice(u + 1), value: v.value }); }
          old(l.overrides, [], inner); const z = l.scale || 1, t0 = settle(s, inner, w / z), o = frame(t0), kids = layers(fit(t0.layers ?? [], o.w, o.h, w / z, h / z), inner), n: Node = { name, m, w, h, kids: z !== 1 ? [{ w: w / z, h: h / z, m: [z, 0, 0, z, 0, 0], kids }] : kids };
          effects(n, l.style); n.shadows = shadows(l.style ?? {}).filter(s => !s.inner); const t = on(l.style?.fills)[0]; if (t && !(t.fillType ?? 0)) { const [c, a] = color(t.color); n.tint = { color: c, a }; }
          if (s.hasBackgroundColor && s.includeBackgroundColorInInstance) { const [c, a] = color(s.backgroundColor); n.kids!.unshift({ w, h, d: rect(w, h), fills: [solid(c, a)] }); } if ((s.groupBehavior ?? 0) > 0) { const back = dress({ w, h, d: rect(w, h, s.style?.corners?.radii ?? 0) }, s.style, w, h); n.kids!.unshift(back); } return n;
        }
        case 'symbolMaster': { const kids = layers(l.layers, over), n: Node = { name, m, w, h, kids }; n.d = rect(w, h); n.clip = n.d; if (l.hasBackgroundColor) { const [c, a] = color(l.backgroundColor); n.fills = [solid(c, a)]; } return n; }
        case 'shapeGroup': case 'shapePath': case 'rectangle': case 'oval': case 'triangle': case 'star': case 'polygon': { const radii = l._class === 'rectangle' && l.style?.corners?.radii, o = radii && !l.edited ? { d: rect(w, h, radii), open: false, rule: 'evenodd' as const } : outline(l, w, h); if (!o.d) return null; const n = dress({ name, m, w, h, d: o.d, open: o.open, rule: o.rule }, l.style, w, h); return n; }
        case 'text': { const n = text(l, w, h); n.m = m; n.name = name; return n; }
        case 'bitmap': { const k = doc.image(l.image); const n = dress({ name, m, w, h, d: rect(w, h) }, l.style, w, h), p: Paint = { kind: 'image', image: k, mode: 'stretch' }; const over = n.fills?.findLast(p => p.kind === 'solid'); if (!k && !n.fills?.length && !n.strokes?.length) return null; if (k) { n.fills = [p]; if (over) n.tint = { color: over.color!, a: over.a ?? 1 }; } return n; }
        default: return Array.isArray(l.layers) ? effects({ name, m, w, h, kids: layers(l.layers, over) }, l.style) : null;
      }
    } finally { depth--; }
  }
  /** Files before version 45 keep overrides as nested dictionaries. */
  function old(o: any, path: string[], into: Over) {
    if (!o || typeof o !== 'object' || path.length > 12) return; if (o['0'] && typeof o['0'] === 'object' && !path.length) return old(o['0'], path, into);
    for (const [id, v] of Object.entries(o)) { if (!/^[0-9A-F]{8}-/i.test(id)) continue; const p = [...path, id], put = (prop: string, value: any) => add(into, p[0], { path: p.slice(1), prop, value }); if (typeof v === 'string') put('stringValue', v); else if (v && typeof v === 'object') { const x = v as J; if (x._class === 'MSJSONFileReference' || x._ref || x.$ === 'MSImageData' || x._class === 'imageData') put('image', x); else { if (typeof x.symbolID === 'string') put('symbolID', x.symbolID); old(x, p, into); } } }
  }
  /** How large a text wants to be, against how large it was. */
  function wish(l: J): { w: number; h: number } { const r = frame(l), n = text({ ...l, stale: true }, r.w, r.h), ls = n.lines ?? []; let w = 0; for (const x of ls) w = Math.max(w, x.runs.reduce((a, q) => a + width(q.s, q.face, q.size, q.spacing), 0)); const last = ls[ls.length - 1], first = ls[0]; return { w, h: last && first ? last.y - first.y : 0 }; }
  let nudge = 0;
  /** The instance remembers how wide it came out with the author's fonts; ours may differ a little. */
  function settle(s: J, over: Over, w: number): J { const a = adapt(s, over), off = w - frame(a).w; if (a === s || Math.abs(off) < .5 || Math.abs(off) > w * .3 || s.groupLayout?.axis === 1 || !s.groupLayout) return a; nudge = off; try { const b = adapt(s, over); return Math.abs(w - frame(b).w) < Math.abs(off) ? b : a; } finally { nudge = 0; } }
  /** Symbols and groups that lay themselves out: longer words push what follows, hidden parts close the gap. */
  function adapt(l: J, over: Over, d = 0): J {
    if (d > 30 || !over.size) return l; const r = frame(l), put = (x: J, w: number, h: number, ax = 0, ay = 0): J => ({ ...x, frame: { x: r.x - (w - r.w) * ax, y: r.y - (h - r.h) * ay, width: w, height: h } });
    if (l._class === 'text') { const c = over.get(l.do_objectID)?.filter(c => !c.path.length); if (!c?.some(c => c.prop === 'stringValue')) return l; const n = change(l, over), a = wish(l), b = wish(n), al = n.attributedString?.attributes?.[0]?.attributes?.paragraphStyle?.alignment ?? 0; if ((l.textBehaviour ?? 1) === 0) return put(l, Math.max(1, (a.w > 0 ? r.w * b.w / a.w : b.w) + nudge), r.h, al === 2 ? .5 : al === 1 ? 1 : 0); if (l.textBehaviour === 1) return put(l, r.w, r.h + b.h - a.h); return l; }
    if (l._class === 'symbolInstance') { const s = masters.get(l.symbolID), inner = deeper(over, l.do_objectID); if (!s || !inner.size) return l; const o = frame(s), n = frame(adapt(s, inner, d + 1)); return Math.abs(o.w - r.w) < 1 && Math.abs(o.h - r.h) < 1 && (n.w !== o.w || n.h !== o.h) ? put(l, n.w, n.h) : l; }
    if (!Array.isArray(l.layers) || l._class === 'shapeGroup') return l; let any = false; const kids = l.layers.map((k: J) => { if (!k?.frame) return k; const n = adapt(k, over, d + 1); if (n !== k) any = true; return n; }), g = l.groupLayout, gone = (k: J) => pick(over, k).some(c => c.prop === 'isVisible' && !c.path.length && (!c.value || c.value === '0')); if (g?._class !== 'MSImmutableInferredGroupLayout') return any ? { ...l, layers: kids } : l;
    const up = g.axis === 1, P = up ? 'y' : 'x', S = up ? 'height' : 'width', was: J[] = l.layers, seen = was.map((k, i) => i).filter(i => was[i]?.frame && was[i].isVisible !== false), len = up ? r.h : r.w, start = (k: J) => +k.frame[P], end = (k: J) => +k.frame[P] + +k.frame[S];
    const grow = was.map((k, i) => { if (!seen.includes(i)) return 0; if (gone(k)) { const next = seen.filter(j => start(was[j]) >= end(k) - .5).sort((a, b) => start(was[a]) - start(was[b]))[0], prev = seen.filter(j => end(was[j]) <= start(k) + .5).sort((a, b) => end(was[b]) - end(was[a]))[0]; if (next === undefined && prev === undefined) return 0; return -(+k.frame[S]) - (next !== undefined ? start(was[next]) - end(k) : start(k) - end(was[prev])); } return +kids[i].frame[S] - +k.frame[S]; });
    const total = grow.reduce((a: number, g: number, i: number) => { if (!g) return a; const same = seen.filter(j => j !== i && grow[j] && start(was[j]) < end(was[i]) - .5 && end(was[j]) > start(was[i]) + .5); return same.some(j => Math.abs(grow[j]) > Math.abs(g) || (grow[j] === g && j < i)) ? a : a + g; }, 0); if (Math.abs(total) < .5 && !any) return l;
    const laid = kids.map((k: J, i: number) => { if (!k?.frame) return k; let shift = 0, wider = 0; for (const j of seen) if (j !== i && grow[j]) { if (end(was[j]) <= start(was[i]) + .5) shift += grow[j]; else if (start(was[i]) <= start(was[j]) + .5 && end(was[i]) >= end(was[j]) - .5 && !grow[i]) wider += grow[j]; } return { ...k, frame: { ...k.frame, [P]: start(was[i]) + shift, [S]: Math.max(0, +k.frame[S] + wider) } }; });
    const an = [0, .5, 1][g.layoutAnchor ?? 0] ?? 0, n = put(l, up ? r.w : len + total, up ? len + total : r.h, up ? 0 : an, up ? an : 0); return { ...n, layers: laid };
  }

  /** A page of the document as boards. */
  function page(p: J): Board[] {
    const boards: Board[] = [], rest: J[] = [];
    for (const l of p.layers ?? []) {
      if (!l || l.isVisible === false) continue; const top = l._class === 'artboard' || l._class === 'symbolMaster' || l._class === 'frame' || l._class === 'graphic' || (l._class === 'group' && (l.groupBehavior ?? 0) > 0); if (!top || l.rotation) { rest.push(l); continue; }
      const r = frame(l), paper: Paint[] = []; if (l.hasBackgroundColor) { const [c, a] = color(l.backgroundColor); if (a > 0) paper.push(solid(c, a)); } if (l._class !== 'symbolMaster' && l._class !== 'artboard' || (l.groupBehavior ?? 0) > 0) for (const q of on(l.style?.fills)) { const v = paint(q, r.w, r.h); if (v) paper.push(v); } if (!paper.length && l._class === 'artboard') paper.push(solid('#ffffff'));
      boards.push(board(doc.pics, l.name ?? '', r.x, r.y, r.w, r.h, paper, () => { spent = 0; return layers(l.layers); }));
    }
    const l = loose(doc.pics, layers(rest)); return l ? [l, ...boards] : boards;
  }
  return { page };
}
