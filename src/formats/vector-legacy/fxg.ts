// FXG: Adobe's exchange drawing, close to SVG with the names of Flash.
import { decodeText, Xml } from '../../core/bytes.ts';
import type { Bytes, Input, Page } from '../../core/types.ts';
import { ID, type M, mul, Path, Pen, type Stop, type Style, turn } from './pen.ts';
import { picture, trace } from './picture.ts';
import { flow, type Para, write } from './words.ts';

const BLEND = /^(multiply|screen|overlay|darken|lighten|difference|exclusion|hardlight|softlight|colordodge|colorburn|hue|saturation|color|luminosity)$/i, DASHED: Record<string, string> = { hardlight: 'hard-light', softlight: 'soft-light', colordodge: 'color-dodge', colorburn: 'color-burn' };
export async function fxg(b: Bytes, sibling: Input['sibling']): Promise<Page> {
  const root = Xml.parse(decodeText(b)).find('Graphic'); if (!root) throw new Error('not an FXG drawing'); const pen = new Pen(), lib = new Map<string, Xml>(), pics = new Map<string, ReturnType<typeof picture>>(); let left = 1e5;
  const name = (x: Xml) => x.tag.replace(/^.*:/, ''), of = (x: Xml, t: string) => x.nodes.find(k => name(k) === t), num = (x: Xml, k: string, d = 0) => { const v = parseFloat(x.attr[k] ?? ''); return v === v ? v : d; }, col = (x: Xml) => /^#[0-9a-f]{6}$/i.test(x.attr.color ?? '') ? x.attr.color.toLowerCase() : '#000000';
  for (const x of root.all('BitmapImage').concat(root.all('BitmapGraphic'), root.all('BitmapFill'))) { const s = /([^/\\'"()]+)['")\s]*$/.exec(x.attr.source ?? '')?.[1]; if (!s || pics.has(s) || pics.size > 200) continue; const d = await sibling(s).catch(() => null); pics.set(s, d && picture(d)); }
  for (const d of (of(root, 'Library')?.nodes ?? [])) if (d.attr.name) lib.set(d.attr.name, d);
  const pic = (x: Xml) => pics.get(/([^/\\'"()]+)['")\s]*$/.exec(x.attr.source ?? '')?.[1] ?? '') ?? null;
  const place = (x: Xml): M => { const m = of(x, 'transform')?.find('Matrix') ?? of(x, 'matrix')?.find('Matrix'); if (m) return [num(m, 'a', 1), num(m, 'b'), num(m, 'c'), num(m, 'd', 1), num(m, 'tx'), num(m, 'ty')]; return mul([1, 0, 0, 1, num(x, 'x'), num(x, 'y')], mul(turn(num(x, 'rotation') * Math.PI / 180), [num(x, 'scaleX', 1), 0, 0, num(x, 'scaleY', 1), 0, 0])); };
  const paint = (x: Xml | undefined, p: Path, m: M): { c: string | null; o: number } => {
    const f = x?.nodes[0]; if (!f) return { c: null, o: 1 }; const t = name(f); if (t.startsWith('SolidColor')) return { c: col(f), o: num(f, 'alpha', 1) };
    const es = f.nodes.filter(k => name(k) === 'GradientEntry'), stops = es.map((e, i): Stop => [num(e, 'ratio', es.length > 1 ? i / (es.length - 1) : 0), col(e), num(e, 'alpha', 1)]), spread = ({ reflect: 'reflect', repeat: 'repeat' } as Record<string, string>)[f.attr.spreadMethod ?? ''] ?? '', own = !!(f.find('Matrix')), W = p.x1 - p.x0, H = p.y1 - p.y0;
    const g = own ? mul(m, place(f)) : mul(m, mul([1, 0, 0, 1, num(f, 'x'), num(f, 'y')], turn(num(f, 'rotation') * Math.PI / 180))); if (!stops.length && t !== 'BitmapFill') return { c: null, o: 1 };
    if (t.startsWith('Linear')) { const l = own ? 1 : f.attr.scaleX !== undefined ? num(f, 'scaleX') : W; return f.attr.x === undefined && !own ? { c: pen.linear(p.x0, p.y0, p.x1, p.y0, stops, undefined, spread), o: 1 } : { c: pen.linear(0, 0, l || 1, 0, stops, g, spread), o: 1 }; }
    if (t.startsWith('Radial')) { if (f.attr.x === undefined && !own) return { c: pen.radial(.5, .5, .5, stops, [W, 0, 0, H, p.x0, p.y0], spread), o: 1 }; return { c: pen.radial(0, 0, .5, stops, mul(g, own ? ID : [num(f, 'scaleX', W), 0, 0, num(f, 'scaleY', H), 0, 0]), spread), o: 1 }; }
    const q = pic(f); return q ? { c: pen.tile(q, q.w, q.h, mul(g, own ? ID : [num(f, 'scaleX', 1), 0, 0, num(f, 'scaleY', 1), 0, 0])), o: num(f, 'alpha', 1) } : { c: null, o: 1 };
  };
  const outline = (x: Xml, m: M): Path | null => {
    const p = new Path(m), t = name(x), w = num(x, 'width'), h = num(x, 'height');
    if (t === 'Rect') { const r = num(x, 'radiusX'); p.rect(0, 0, w, h, r, num(x, 'radiusY', r)); } else if (t === 'Ellipse') p.ellipse(w / 2, h / 2, w / 2, h / 2); else if (t === 'Line') p.to(num(x, 'xFrom'), num(x, 'yFrom')).line(num(x, 'xTo'), num(x, 'yTo')); else if (t === 'Path') trace(p, x.attr.data ?? ''); else return null; return p;
  };
  const words = (x: Xml, m: M) => {
    const paras: Para[] = [], line: string[] = [x.attr.lineHeight ?? '120%'], style = (s: Record<string, string>) => ({ size: parseFloat(s.fontSize ?? '12') || 12, font: s.fontFamily ?? 'Arial', bold: s.fontWeight === 'bold', italic: s.fontStyle === 'italic', under: s.textDecoration === 'underline', strike: s.lineThrough === 'true', fill: /^#[0-9a-f]{6}$/i.test(s.color ?? '') ? s.color.toLowerCase() : '#000000', gap: parseFloat(s.trackingRight ?? '0') || 0 });
    const lead = (s: number) => /%$/.test(line[0]) ? s * parseFloat(line[0]) / 100 : parseFloat(line[0]) || s * 1.2, open = (a: Record<string, string>) => paras.push({ runs: [], align: ({ center: 'middle', right: 'end', end: 'end', justify: 'justify' } as const)[a.textAlign as 'center'] ?? 'start', lead });
    const walk = (n: Xml, a: Record<string, string>) => { for (const k of n.kids) { if (typeof k === 'string') { const s = k.replace(/\s+/g, ' '); if (s && (s !== ' ' || paras.length)) { if (!paras.length) open(a); paras[paras.length - 1].runs.push({ ...style(a), t: s }); } continue; } const c = { ...a, ...k.attr }, t = name(k); if (t === 'p') { open(c); walk(k, c); } else if (t === 'br') paras[paras.length - 1]?.runs.push({ ...style(c), t: '\n' }); else if (t === 'tab') paras[paras.length - 1]?.runs.push({ ...style(c), t: '    ' }); else walk(k, c); } };
    const body = of(x, 'content') ?? x; walk(body, x.attr); const w = num(x, 'width'); write(pen, m, flow(paras.filter(p => p.runs.length), w > 0 ? w : Infinity).lines);
  };
  const winding = (x: Xml) => x.attr.winding === 'nonZero' ? 'nonzero' : 'evenodd';
  // A clip is the union of filled shapes. Keep subpaths together within one shape,
  // but never let reflected siblings cancel each other or change its winding.
  const cut = (mask: Xml, m: M, clipOnly: boolean) => {
    const paths: string[] = [], parent = pen.clip;
    let unsupported = false;
    const visit = (n: Xml, up: M, depth: number) => {
      if (depth > 60) throw new Error('mask too deep');
      for (const k of n.nodes) {
        if (--left < 0) throw new Error('drawing too large');
        if (k.attr.visible === 'false' || k.is('transform') || k.is('filters')) continue;
        const v = mul(up, place(k));
        if (k.is('Group') || k.is('Graphic')) visit(k, v, depth + 1);
        else {
          const p = outline(k, v);
          if (!p) { unsupported = true; continue; }
          if (p.d && (!clipOnly || of(k, 'fill'))) paths.push(`<path d="${p.d}" clip-rule="${winding(k)}"/>`);
        }
      }
    };
    visit(mask, m, 0);
    // Preserve the old fallback for masks made entirely of unsupported objects.
    if (!paths.length && unsupported) return;
    const body = paths.join('');
    pen.clip = pen.def(id => `<clipPath id="${id}"${parent ? ` clip-path="url(#${parent})"` : ''}>${body}</clipPath>`);
  };
  const go = (x: Xml, up: M, deep: number) => {
    if (deep > 60 || --left < 0 || x.attr.visible === 'false') return; const t = name(x); if (/^(mask|Library|Private|filters|transform|fill|stroke)$/.test(t)) return; const m = mul(up, place(x)), a = num(x, 'alpha', 1), bm = x.attr.blendMode ?? '', mask = of(x, 'mask'), blend = BLEND.test(bm) ? DASHED[bm.toLowerCase()] ?? bm.toLowerCase() : '', def = lib.get(t), was = pen.clip, wrap = a < 1 || blend;
    if (mask) cut(mask, m, (x.attr.maskType ?? 'clip') === 'clip');
    if (wrap) pen.push(`${a < 1 ? ` opacity="${Math.max(0, a)}"` : ''}${blend ? ` style="mix-blend-mode:${blend}"` : ''}`);
    if (def) for (const k of def.nodes) go(k, m, deep + 1); else if (t === 'Group') for (const k of x.nodes) go(k, m, deep + 1);
    else if (t === 'RichText' || t === 'TextGraphic') words(x, m);
    else if (/^Bitmap(Image|Graphic)$/.test(t)) { const p = pic(x); if (p) pen.image(p, mul(m, [num(x, 'width', p.w), 0, 0, num(x, 'height', p.h), 0, 0])); }
    else { const p = outline(x, m); if (p && !p.empty) { const f = paint(of(x, 'fill'), p, m), sx = of(x, 'stroke'), s = paint(sx, p, m), k = sx?.nodes[0], st: Style = { fill: t === 'Line' ? null : f.c, fo: f.o, stroke: s.c, so: s.o, rule: winding(x) }; if (k) { st.w = num(k, 'weight', 1) * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])); st.cap = ({ none: 'butt', square: 'square' } as const)[k.attr.caps as 'none'] ?? 'round'; st.join = ({ miter: 'miter', bevel: 'bevel' } as const)[k.attr.joints as 'miter'] ?? 'round'; st.miter = num(k, 'miterLimit', 3); } pen.draw(p, st); } }
    if (wrap) pen.pop(); pen.clip = was;
  };
  for (const k of root.nodes) go(k, ID, 0); const w = num(root, 'viewWidth'), h = num(root, 'viewHeight'); return pen.page(w > 0 && h > 0 ? [0, 0, w, h] : null);
}
