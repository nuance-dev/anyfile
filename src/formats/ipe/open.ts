// Ipe 7 XML, https://ipe.otfried.org/ipe-manual.pdf (The Ipe file format).
import { Xml } from '../../core/bytes.ts';
import type { Open, Page } from '../../core/types.ts';
import { at, hex, inv, mul, Path, Pen, type M, type Style } from '../vector-legacy/pen.ts';

const number = (s: string) => s.length <= 32 && /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(s) && Math.abs(+s) <= 1e7 ? +s : NaN;
function values(s: string, count: number) {
  const v = s && s.length <= 256 ? s.trim().split(/\s+/).map(number) : [];
  if (v.length !== count || !v.every(Number.isFinite)) throw new Error('Invalid Ipe coordinates');
  return v;
}

// Ipe operators follow their arguments. Transform the points, leaving the pen in page units.
function shape(data: string, matrix: M) {
  const p = new Path(matrix, 4), args: number[] = [];
  let active = false, drawn = false;
  for (const [op] of data.matchAll(/\S+/g)) {
    const n = number(op);
    if (Number.isFinite(n)) {
      if (args.length === 8) return;
      args.push(n);
      continue;
    }
    const [a, b, c, d, x, y, u, v] = args;
    if (op === 'm' && args.length === 2) {
      p.to(a, b);
      active = true;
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
      if (op === 'l' && args.length === 2) p.line(a, b);
      else if (op === 'c' && args.length === 4) p.quad(a, b, c, d);
      else if (op === 'c' && args.length === 6) p.curve(a, b, c, d, x, y);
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
      } else return;
      drawn = true;
    }
    args.length = 0;
    if (p.d.length > 4e6) throw new Error('Ipe path too long');
  }
  if (drawn && !args.length) return p;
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

  const styles = new Map<string, string>([['color:black', '0'], ['color:white', '1'], ['pen:normal', '0.4'], ['opacity:normal', '1']]);
  let w = 595, h = 842, ox = 0, oy = 0;
  const defaults = { cap: '0', join: '1', fillrule: 'eofill' };
  for (const sheet of root.of('ipestyle')) for (const { tag, attr } of sheet.nodes) {
    if (tag === 'layout') {
      [w, h] = values(attr.paper, 2);
      [ox, oy] = values(attr.origin, 2);
      if (w < 1 || h < 1 || w > 20000 || h > 20000) throw new Error('Invalid Ipe paper size');
    } else if (tag === 'pathstyle') {
      defaults.cap = attr.cap ?? defaults.cap;
      defaults.join = attr.join ?? defaults.join;
      defaults.fillrule = attr.fillrule ?? defaults.fillrule;
    } else if (['color', 'pen', 'opacity', 'dashstyle'].includes(tag) && attr.name && attr.value && attr.value.length <= 256) {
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
  let paths = 0, room = 16e6;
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
      const a = node.attr, m = a.matrix ? mul(parent, values(a.matrix, 6) as M) : parent;
      if (a.variant || (a.transformations && a.transformations !== 'affine')) { omitted.add('restricted objects'); return; }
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
        if (a.arrow || a.rarrow) omitted.add('arrowheads');
        pen.draw(path, style);
        paths++;
      } else omitted.add(node.tag === 'text' ? 'LaTeX text' : node.tag === 'use' ? 'symbols' : node.tag === 'image' ? 'images' : 'unknown objects');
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
    const output = await pen.page([0, 0, w, h]);
    if ((room -= output.svg!.length) < 0) throw new Error('Ipe drawing too large');
    pages.push(output);
  }
  if (!paths) throw new Error('No supported visible Ipe paths');
  return { view: { kind: 'pages', pages }, facts: { Paths: paths, Omitted: omitted.size ? [...omitted].join(', ') : undefined } };
};
export default open;
