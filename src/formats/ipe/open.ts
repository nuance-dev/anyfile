// Ipe 7 XML, https://ipe.otfried.org/ipe-manual.pdf (The Ipe file format).
import { Xml } from '../../core/bytes.ts';
import type { Open, Page } from '../../core/types.ts';
import { at, hex, inv, move, mul, Path, Pen, scale, turn, type M, type Style } from '../vector-legacy/pen.ts';
import { lines, tex } from './tex.ts';

const number = (s: string) => s.length <= 32 && /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(s) && Math.abs(+s) <= 1e7 ? +s : NaN;
function values(s: string, count: number) {
  const v = s && s.length <= 256 ? s.trim().split(/\s+/).map(number) : [];
  if (v.length !== count || !v.every(Number.isFinite)) throw new Error('Invalid Ipe coordinates');
  return v;
}

type Way = [x: number, y: number, towards: number, towards: number];
/** Where a path ends and the way it is going there, and the same for its beginning looking back: for arrowheads. */
const ends = new WeakMap<Path, { tip: Way; tail: Way }>();

// Ipe operators follow their arguments. Transform the points, leaving the pen in page units.
function shape(data: string, matrix: M) {
  const p = new Path(matrix, 4), args: number[] = [];
  let active = false, drawn = false, tip: Way | undefined, tail: Way | undefined;
  const way = (x: number, y: number, fx: number, fy: number): Way => { const [a, b] = at(matrix, x, y), [c, d] = at(matrix, fx, fy); return [a, b, a - c, b - d]; };
  for (const [op] of data.matchAll(/\S+/g)) {
    const n = number(op);
    if (Number.isFinite(n)) {
      if (args.length === 4096) return;
      args.push(n);
      continue;
    }
    const [a, b, c, d, x, y, u, v] = args;
    if (op === 'm' && args.length === 2) {
      p.to(a, b);
      active = true; tip = tail = undefined;
    } else if (op === 'e' && args.length === 6 && a * d !== b * c) {
      p.m = mul(matrix, [a, b, c, d, x, y]);
      p.ellipse(0, 0, 1);
      p.m = matrix;
      active = false;
      drawn = true;
    } else if (!active) return;
    else if (op === 'h' && !args.length) {
      p.close();
      active = false;
    } else {
      const px = p.px, py = p.py;
      if ((op === 'l' && args.length === 2) || (op === 'c' && (args.length === 4 || args.length === 6))) {
        const n = args.length, back = n === 2 ? [px, py] : args.slice(n - 4, n - 2);
        tail ??= way(px, py, a, b); tip = way(args[n - 2], args[n - 1], back[0], back[1]);
      }
      if (op === 'l' && args.length === 2) p.line(a, b);
      else if (op === 'c' && args.length === 4) p.quad(a, b, c, d);
      else if (op === 'c' && args.length === 6) p.curve(a, b, c, d, x, y);
      // Splines through more points: the curve follows its control polygon closely enough to read.
      else if ((op === 'c' || op === 's' || op === 'C' || op === 'L') && args.length >= 2 && args.length % 2 === 0) { const back = args.length > 2 ? args.slice(-4, -2) : [px, py]; tail ??= way(px, py, a, b); spline(p, args); tip = way(args[args.length - 2], args[args.length - 1], back[0], back[1]); }
      else if (op === 'a' && args.length === 8 && a * d !== b * c) {
        // In the ellipse's own coordinates, arcs always run counterclockwise.
        const ellipse: M = [a, b, c, d, x, y], inverse = inv(ellipse);
        const [sx, sy] = at(inverse, p.px, p.py), [ex, ey] = at(inverse, u, v);
        if (Math.abs(Math.hypot(sx, sy) - 1) > .001 || Math.abs(Math.hypot(ex, ey) - 1) > .001) return;
        const start = Math.atan2(sy, sx), sweep = Math.atan2(ey, ex) - start;
        p.m = mul(matrix, ellipse);
        p.arc(0, 0, 1, 1, start, sweep > 0 ? sweep : sweep + 2 * Math.PI, 0, 'none');
        p.m = matrix;
        p.px = u; p.py = v;
        const on = (t: number) => at(ellipse, Math.cos(t), Math.sin(t)), stop = start + (sweep > 0 ? sweep : sweep + 2 * Math.PI), [ax, ay] = on(stop - .01), [bx, by] = on(start + .01);
        tail ??= way(px, py, bx, by); tip = way(u, v, ax, ay);
      } else return;
      drawn = true;
    }
    args.length = 0;
    if (p.d.length > 4e6) throw new Error('Ipe path too long');
  }
  if (drawn && !args.length) { if (tip && tail) ends.set(p, { tip, tail }); return p; }
}
/** A uniform cubic B-spline with its ends tied down, as Ipe draws one. */
function spline(p: Path, rest: number[]) {
  const q: number[][] = [[p.px, p.py]]; for (let i = 0; i < rest.length; i += 2) q.push([rest[i], rest[i + 1]]);
  const n = q.length - 1, last = q[n]; if (n < 3) return n === 2 ? p.quad(q[1][0], q[1][1], last[0], last[1]) : p.line(last[0], last[1]);
  const mix = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const knot = (i: number) => Math.min(n - 2, Math.max(0, i - 3)), ins = (i: number) => { const u = knot(i + 3), v = knot(i + 4); return [u, v]; };
  // Bezier pieces between knots 0 to n-2, by blossoming.
  const blossom = (k: number, t: number[]) => { let d = [0, 1, 2, 3].map(j => q[k + j]); for (let r = 1; r <= 3; r++) { const e: number[][] = []; for (let j = r; j <= 3; j++) { const i = k + j, lo = knot(i), hi = knot(i + 4 - r), w = hi > lo ? (t[r - 1] - lo) / (hi - lo) : 0; e.push(mix(d[j - r], d[j - r + 1], w)); } d = e; } return d[0]; };
  for (let k = 0; k < n - 2; k++) { const [a, b] = ins(k), [x1, y1] = blossom(k, [a, a, b]), [x2, y2] = blossom(k, [a, b, b]), [x, y] = blossom(k, [b, b, b]); p.curve(x1, y1, x2, y2, x, y); }
}

const open: Open = async (_, { bytes }) => {
  if (bytes.length > 8e6) throw new Error('Ipe document too large');
  const source = new TextDecoder().decode(bytes);
  let elements = 0;
  for (let i = source.indexOf('<'); i >= 0; i = source.indexOf('<', i + 1)) {
    if (++elements > 100000) throw new Error('Too many Ipe elements');
  }
  const root = Xml.parse(source).nodes[0];
  if (root?.tag !== 'ipe' || !/^7\d{4}$/.test(root.attr.version)) throw new Error('Expected an Ipe 7 drawing');

  const styles = new Map<string, string>([['color:black', '0'], ['color:white', '1'], ['pen:normal', '0.4'], ['opacity:normal', '1'], ['symbolsize:normal', '3'],
    ['arrowsize:normal', '7'], ['arrowsize:large', '10'], ['arrowsize:small', '5'], ['arrowsize:tiny', '3']]);
  const symbols = new Map<string, Xml>();
  let w = 595, h = 842, ox = 0, oy = 0, keep = false;
  const defaults = { cap: '0', join: '1', fillrule: 'eofill' };
  for (const sheet of root.of('ipestyle')) for (const { tag, attr } of sheet.nodes) {
    if (tag === 'layout') {
      [w, h] = values(attr.paper, 2); keep = attr.crop === 'no';
      [ox, oy] = values(attr.origin, 2);
      if (w < 1 || h < 1 || w > 20000 || h > 20000) throw new Error('Invalid Ipe paper size');
    } else if (tag === 'pathstyle') {
      defaults.cap = attr.cap ?? defaults.cap;
      defaults.join = attr.join ?? defaults.join;
      defaults.fillrule = attr.fillrule ?? defaults.fillrule;
    } else if (tag === 'symbol' && attr.name) {
      // "mark/disk(sx)": what is in brackets says which of the user's settings reach inside.
      symbols.set(attr.name.replace(/\(.*$/, ''), sheet.nodes[sheet.nodes.findIndex(x => x.attr === attr)]);
    } else if (['color', 'pen', 'opacity', 'dashstyle', 'symbolsize', 'arrowsize', 'textsize'].includes(tag) && attr.name && attr.value && attr.value.length <= 256) {
      styles.set(tag + ':' + attr.name, attr.value);
    }
  }
  const resolve = (kind: string, s: string) => styles.get(kind + ':' + s) ?? s;
  function color(s: string) {
    const value = resolve('color', s);
    if (value.length > 128) return;
    const rgb = value.trim().split(/\s+/).map(number);
    if (rgb.length !== 1 && rgb.length !== 3 || !rgb.every(n => n >= 0 && n <= 1)) return;
    return hex(255 * rgb[0], 255 * (rgb[1] ?? rgb[0]), 255 * (rgb[2] ?? rgb[0]));
  }
  function paint(a: Xml['attr']): Style | undefined {
    if (a.gradient || a.tiling || a['stroke-gradient']) return;
    const fill = a.fill && color(a.fill), stroke = a.stroke && color(a.stroke);
    if ((!fill && !stroke) || (a.fill && !fill) || (a.stroke && !stroke)) return;
    const width = number(resolve('pen', a.pen ?? 'normal')), fo = number(resolve('opacity', a.opacity ?? 'normal'));
    const so = a['stroke-opacity'] ? number(resolve('opacity', a['stroke-opacity'])) : fo;
    if (!(width >= 0 && width <= 10000 && fo >= 0 && fo <= 1 && so >= 0 && so <= 1)) return;
    const cap = (['butt', 'round', 'square'] as const)[number(a.cap ?? defaults.cap)];
    const join = (['miter', 'round', 'bevel'] as const)[number(a.join ?? defaults.join)];
    const rule = a.fillrule ?? defaults.fillrule;
    if (!cap || !join || (rule !== 'wind' && rule !== 'eofill')) return;
    let dash: number[] | undefined;
    if (a.dash && a.dash !== 'normal') {
      const pattern = resolve('dashstyle', a.dash);
      const parts = pattern.length <= 256 && /^\[([^\]]*)\]\s+0$/.exec(pattern);
      if (!parts) return;
      dash = parts[1].trim().split(/\s+/).map(number);
      if (!dash.every(n => n >= 0) || !dash.some(n => n > 0)) return;
    }
    return { fill, stroke, fo, so, w: width, cap, join, miter: 10, dash, rule: rule === 'wind' ? 'nonzero' : 'evenodd' };
  }

  const pages: Page[] = [], omitted = new Set<string>();
  let paths = 0, texts = 0, spent = 0, room = 16e6;
  for (const page of root.of('page')) {
    if (pages.length >= 256) throw new Error('Too many Ipe pages');
    const pen = new Pen(), views = page.of('view'), first = views[0];
    const visible = first && new Set((first.attr.layers ?? '').split(/\s+/));
    if (views.length > 1) omitted.add('additional views');
    if (first?.one('map') || page.attr.style) omitted.add('style mappings');
    if (page.attr.title) omitted.add('page titles');
    const transforms = new Map<string, M>();
    for (const t of first?.of('transform') ?? []) transforms.set(t.attr.layer, values(t.attr.matrix, 6) as M);

    function render(node: Xml, parent: M, depth: number) {
      if (depth > 32) throw new Error('Ipe groups nested too deeply');
      if (++spent > 200000) throw new Error('Too many Ipe objects');   // symbols can use symbols
      const a = node.attr, m = a.matrix ? mul(parent, values(a.matrix, 6) as M) : parent;
      if (a.variant) { omitted.add('restricted objects'); return; }
      if (node.tag === 'group') {
        if (a.decoration) omitted.add('decorations');
        const clip = a.clip && shape(a.clip, m);
        if (a.clip && !clip) { omitted.add('unsupported clips'); return; }
        pen.push();
        if (clip) pen.cut(clip);
        for (const child of node.nodes) render(child, m, depth + 1);
        pen.pop();
      } else if (node.tag === 'path') {
        const style = paint(a), path = style && !node.nodes.length && shape(node.text, m);
        if (!path || !style) { omitted.add('unsupported paths or paints'); return; }
        pen.draw(path, style);
        paths++;
        const way = ends.get(path);
        if (way) for (const [what, end] of [[a.arrow, way.tip], [a.rarrow, way.tail]] as const) if (what) head(what, end, style);
      } else if (node.tag === 'text') label(node, m);
      else if (node.tag === 'use' && a.name) {
        const [x, y] = a.pos ? values(a.pos, 2) : [0, 0], mark = symbols.get(a.name.replace(/\(.*$/, '')), big = number(resolve('symbolsize', a.size ?? 'normal'));
        const like = { 'sym-stroke': a.stroke ?? 'black', 'sym-fill': a.fill ?? 'white', 'sym-pen': a.pen ?? 'normal' };
        const wide = !/\([^)]*\)/.test(a.name) || /\([^)]*x[^)]*\)/.test(a.name), [px, py] = at(m, x, y), k = wide && big > 0 && big < 1000 ? big : 1;
        const place: M = wide ? [k * (Math.sign(m[0]) || 1), 0, 0, -k, px, py] : mul(m, move(x, y));
        if (mark) for (const child of mark.nodes) render(worn(child, like), place, depth + 1);
        else if (/^mark\/(?:f?disk|circle|f?square|box|cross)/.test(a.name)) {
          const p = new Path(place, 4), ink = color(like['sym-stroke']) ?? '#000000', solid = /disk|\/f?square/.test(a.name);
          if (/cross/.test(a.name)) p.to(-1, -1).line(1, 1).to(-1, 1).line(1, -1); else if (/square|box/.test(a.name)) p.rect(-1, -1, 2, 2); else p.ellipse(0, 0, 1);
          pen.draw(p, solid ? { fill: ink } : { stroke: ink, w: .4 }); paths++;
        } else omitted.add('symbols');
      } else omitted.add(node.tag === 'image' ? 'images' : 'unknown objects');
    }

    /** The same drawing with the colours and the pen of whoever uses it. */
    function worn(node: Xml, like: Record<string, string>): Xml {
      const copy = Object.assign(Object.create(Object.getPrototypeOf(node)), node) as Xml; copy.attr = Object.fromEntries(Object.entries(node.attr).map(([k, v]) => [k, like[v] ?? v])); copy.kids = node.kids.map(c => typeof c === 'string' ? c : worn(c, like)); return copy;
    }
    function head(what: string, [x, y, dx, dy]: Way, style: Style) {
      const [name, big = 'normal'] = what.split('/'), k = number(resolve('arrowsize', big)), ink = style.stroke; if (!ink || !(k > 0 && k < 1000) || !(dx || dy)) return;
      const m = mul(mul(move(x, y), turn(Math.atan2(dy, dx))), scale(k)), p = new Path(m, 4);
      const open = /linear/.test(name), white = /^f(?!arc$|normal$).*|^f(arc|normal)$/.test(name), one = (o: number) => { p.to(o - 1, .333).line(o, 0).line(o - 1, -.333); if (/pointed|ptarc/.test(name)) p.line(o - .8, 0); if (!open) p.close(); };
      one(0); if (/double|^d/.test(name)) one(-1);
      pen.draw(p, { stroke: ink, w: style.w, join: 'miter', fill: open ? undefined : white ? '#ffffff' : ink, fo: style.so, so: style.so });
    }
    const named: Record<string, number> = { tiny: 5, scriptsize: 7, script: 7, footnotesize: 8, footnote: 8, small: 9, normalsize: 10, normal: 10, large: 12, Large: 14.4, LARGE: 17.28, huge: 20.74, Huge: 24.88 };
    function label(node: Xml, m: M) {
      const a = node.attr, source = node.kids.filter(k => typeof k === 'string').join('').trim(), ink = color(a.stroke ?? 'black') ?? '#000000'; if (!source) return;
      const value = resolve('textsize', a.size ?? 'normal'), given = number(value), font = given > 0 && given < 1000 ? given : named[/^\\?([a-zA-Z]+)/.exec(value)?.[1] ?? 'normal'] ?? (number(/^\\fontsize\{([\d.]+)/.exec(value)?.[1] ?? '') || 10);
      const [x, y] = a.pos ? values(a.pos, 2) : [0, 0], of = (k: string) => { const n = number(a[k] ?? ''); return n >= 0 ? n : 0; }, wide = of('width'), high = of('height'), deep = of('depth'), box = a.type === 'minipage';
      const [px, py] = at(m, x, y), free = a.transformations === 'affine' || a.transformations === 'rigid' ? m : ([1, 0, 0, -1, 0, 0] as M), base = mul([free[0], free[1], free[2], free[3], px, py], scale(1, -1));
      const how = a.valign ?? (box ? 'top' : 'baseline'), dx = a.halign === 'center' ? -wide / 2 : a.halign === 'right' ? -wide : 0;
      if (box) { const ls = lines(source, font, wide || 200), step = font * 1.2, top = (how === 'bottom' ? -(high + deep) : how === 'center' ? -(high + deep) / 2 : how === 'baseline' ? -high : 0) + font * .75; ls.forEach((l, i) => pen.runs(mul(base, move(dx, top + i * step)), l.map(r => ({ ...r, fill: ink })))); }
      else { const rs = tex(source, font, a.style === 'math').map(r => ({ ...r, fill: ink })), dy = how === 'bottom' ? -deep : how === 'top' ? high : how === 'center' ? (high - deep) / 2 : 0;
        if (wide) pen.runs(mul(base, move(dx + wide / 2, dy)), rs, 'middle'); else pen.runs(mul(base, move(0, dy)), rs, a.halign === 'center' ? 'middle' : a.halign === 'right' ? 'end' : 'start'); }
      texts++;
    }

    const paper: M = [1, 0, 0, -1, ox, h - oy];
    let layer = page.one('layer')?.attr.name ?? 'alpha';
    for (const node of page.nodes) {
      if (['layer', 'view', 'notes', 'variant'].includes(node.tag)) continue;
      layer = node.attr.layer ?? layer;
      if (visible && !visible.has(layer)) continue;
      const t = transforms.get(layer);
      render(node, t ? mul(paper, t) : paper, 0);
    }
    // A figure is used cropped to what is drawn, as Ipe itself exports it. Slides keep their paper.
    const g = 12, cropped = root.of('page').length === 1 && !keep && pen.x1 > pen.x0;
    const output = await pen.page(cropped ? [pen.x0 - g, pen.y0 - g, pen.x1 + g, pen.y1 + g] : [0, 0, w, h]);
    if ((room -= output.svg!.length) < 0) throw new Error('Ipe drawing too large');
    pages.push(output);
  }
  if (!paths && !texts) throw new Error('No supported visible Ipe paths');
  return { view: { kind: 'pages', pages }, facts: { Paths: paths, Labels: texts || undefined, Omitted: omitted.size ? [...omitted].join(', ') : undefined } };
};
export default open;
