// XPS and OpenXPS: a ZIP of pages written as XML shapes and positioned glyphs. Each page becomes SVG, with clear text over it.
import { decodeText, esc, Xml, Zip } from '../../core/bytes.ts';
import type { Bytes, Opened, Page } from '../../core/types.ts';
interface Font { unitsPerEm: number; ascender: number; numGlyphs: number; charToGlyphIndex(c: string): number; glyphs: { get(i: number): { advanceWidth?: number; getPath(x: number, y: number, size: number): { toPathData(n: number): string } } | undefined } }
type Lib = { parse(b: ArrayBuffer): Font };

const num = (s: string | undefined, d = 0) => { const v = parseFloat(s ?? ''); return Number.isFinite(v) ? v : d; }, nums = (s = '') => (s.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number), f = (v: number) => String(+(Number.isFinite(v) ? v : 0).toFixed(4));
const near = (base: string, to: string) => { if (/^[a-z]+:/i.test(to)) to = to.replace(/^[a-z]+:\/*[^/]*/i, ''); const p = to.startsWith('/') ? [] : base.split('/').slice(0, -1); for (const s of to.replace(/^\//, '').split('/')) s === '..' ? p.pop() : s !== '.' && p.push(s); return p.join('/'); };
const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 24576) s += btoa(String.fromCharCode(...b.subarray(i, i + 24576))); return s; };

class Pack {
  private readonly z: Zip; private readonly by = new Map<string, string>(); private readonly pieces = new Map<string, string[]>(); private kept = new Map<string, Promise<Uint8Array>>();
  constructor(b: Bytes) { this.z = new Zip(b); for (const e of this.z.list()) { const p = e.path.replace(/^\//, ''), k = p.toLowerCase(), m = /^(.*)\/\[(\d+)\](\.last)?\.piece$/.exec(k); this.by.set(k, e.path); if (m) { const l = this.pieces.get(m[1]) ?? []; l[+m[2]] = e.path; this.pieces.set(m[1], l); } } }
  read(p: string): Promise<Uint8Array> {
    let k = p.toLowerCase(); if (!this.by.has(k) && !this.pieces.has(k)) try { k = decodeURIComponent(k); } catch { /* as written */ }
    let r = this.kept.get(k); if (!r) { const one = this.by.get(k), many = this.pieces.get(k); r = one !== undefined ? this.z.read(one) : many ? Promise.all(many.filter(Boolean).map(x => this.z.read(x))).then(async l => new Uint8Array(await new Blob(l as BlobPart[]).arrayBuffer())) : Promise.reject(new Error(`no ${p}`)); this.kept.set(k, r); if (this.kept.size > 60) this.kept.delete(this.kept.keys().next().value!); } return r;
  }
  async xml(p: string) { return Xml.parse(decodeText(await this.read(p))); }
}

export async function openXps(b: Bytes): Promise<Opened> {
  const z = new Pack(b), rel = (await z.xml('_rels/.rels')).all('Relationship'), seq = rel.find(r => /\/fixedrepresentation$/i.test(r.attr.Type ?? '')); if (!seq) throw new Error('no pages');
  const start = near('', seq.attr.Target), pages: { path: string; w: number; h: number }[] = [];
  for (const d of (await z.xml(start)).all('DocumentReference')) { const at = near(start, d.attr.Source ?? ''); for (const p of (await z.xml(at)).all('PageContent')) pages.push({ path: near(at, p.attr.Source ?? ''), w: num(p.attr.Width), h: num(p.attr.Height) }); }
  if (!pages.length) throw new Error('no pages'); const fonts = new Map<string, Promise<Font>>(), first = await draw(z, pages[0].path, fonts), core = rel.find(r => /core-properties$/.test(r.attr.Type ?? '')); let title = '', by = '';
  if (core) try { const c = await z.xml(near('', core.attr.Target)); title = c.find('title')?.text.trim() ?? ''; by = c.find('creator')?.text.trim() ?? ''; } catch { /* no matter */ }
  return { view: { kind: 'pages', count: pages.length, size: [first.w, first.h] }, facts: { Title: title, Author: by, Pages: pages.length }, page: i => i === 0 ? first : draw(z, pages[i].path, fonts) };
}

function color(s = ''): [string, number] {
  s = s.trim(); let m = /^#([\da-f]{2})?([\da-f]{6})$/i.exec(s); if (m) return [`#${m[2]}`, m[1] ? parseInt(m[1], 16) / 255 : 1];
  if (/^sc#/i.test(s)) { const v = nums(s.slice(3)), a = v.length > 3 ? v.shift()! : 1; return [`rgb(${v.slice(0, 3).map(c => Math.round(255 * (c <= .0031308 ? 12.92 * Math.max(0, c) : 1.055 * Math.min(1, c) ** (1 / 2.4) - .055))).join()})`, a]; }
  m = /^ContextColor\s+\S+\s+(.*)$/i.exec(s); if (m) { const [a, ...c] = nums(m[1]); const v = c.length === 4 ? [0, 1, 2].map(i => (1 - c[i]) * (1 - c[3])) : c.length === 3 ? c : [c[0] ?? 0, c[0] ?? 0, c[0] ?? 0]; return [`rgb(${v.map(x => Math.round(255 * Math.min(1, Math.max(0, x)))).join()})`, a ?? 1]; }
  return ['#000', s ? 1 : 0];
}
const rule = (d: string) => { const m = /^\s*F\s*([01])\s*/i.exec(d); return { d: (m ? d.slice(m[0].length) : d).trim().replace(/[^\d\s.,eE+\-MmLlHhVvCcQqSsAaZz]/g, ''), even: m?.[1] !== '1' }; };

async function draw(z: Pack, path: string, fonts: Map<string, Promise<Font>>): Promise<Page> {
  const root = (await z.xml(path)).nodes.find(n => n.is('FixedPage')); if (!root) throw new Error('no page'); const w = Math.min(20000, num(root.attr.Width, 816)), h = Math.min(20000, num(root.attr.Height, 1056)), defs: string[] = []; let n = 0, spent = 0, words = false; const known = new Map<string, string>();
  const id = (p: string) => p + (n++).toString(36), once = (k: string, make: (id: string) => string) => { let i = known.get(k); if (!i) { known.set(k, i = id('d')); defs.push(make(i)); } return i; };
  type Res = Map<string, Xml>;
  // @ts-ignore: it comes without types
  const lib = await import('opentype.js') as Lib & { default?: Lib }, parse = lib.parse ?? lib.default!.parse;
  const font = (uri: string) => { const p = near(path, uri.replace(/#\d+$/, '')); let r = fonts.get(p); if (!r) fonts.set(p, r = z.read(p).then(raw => {
    const b = raw.slice(), key = /([\da-f]{8})-?([\da-f]{4})-?([\da-f]{4})-?([\da-f]{4})-?([\da-f]{12})\.[^./]*$/i.exec(p); if (key && /\.odttf$/i.test(p)) { const k = key.slice(1).join('').match(/../g)!.map(x => parseInt(x, 16)).reverse(); for (let i = 0; i < 32 && i < b.length; i++) b[i] ^= k[i % 16]; }
    if (b[0] === 0x74 && b[1] === 0x74 && b[2] === 0x63) throw new Error('font collection'); return parse(b.buffer as ArrayBuffer); })); return r; };
  const get = (e: Xml, name: string, res: Res): Xml | string | undefined => { const a = e.attr[name]; if (a !== undefined) { const m = /^\{StaticResource\s+([^}\s]+)\s*\}$/.exec(a); return m ? res.get(m[1]) : a; } return e.one(`${e.tag}.${name}`)?.nodes[0]; };
  const matrix = (v: Xml | string | undefined) => { const m = nums(typeof v === 'string' ? v : v?.attr.Matrix); return m.length >= 6 ? ` transform="matrix(${m.slice(0, 6).map(f).join(' ')})"` : ''; };
  function shape(v: Xml | string | undefined, res: Res): { d: string; even: boolean; line?: string; tf?: string } {
    if (!v) return { d: '', even: true }; if (typeof v === 'string') return rule(v); const own = v.attr.Figures ? rule(v.attr.Figures).d : ''; let d = own, line = own;
    for (const g of v.of('PathFigure')) { let s = `M${nums(g.attr.StartPoint).join(' ')}`, l = s, pen = true;
      for (const x of g.nodes) { const p = nums(x.attr.Points ?? x.attr.Point).join(' '); let t = ''; if (x.is('PolyLineSegment')) t = `L${p}`; else if (x.is('PolyBezierSegment')) t = `C${p}`; else if (x.is('PolyQuadraticBezierSegment')) t = `Q${p}`; else if (x.is('ArcSegment')) t = `A${nums(x.attr.Size).join(' ')} ${num(x.attr.RotationAngle)} ${x.attr.IsLargeArc === 'true' ? 1 : 0} ${x.attr.SweepDirection === 'Clockwise' ? 1 : 0} ${p}`; if (!t || !p) continue; s += t; if (x.attr.IsStroked === 'false') { l += `M${nums(p).slice(-2).join(' ')}`; pen = false; } else l += t; }
      if (g.attr.IsClosed === 'true') { s += 'Z'; if (pen) l += 'Z'; } if (g.attr.IsFilled !== 'false') d += s; line += l; }
    return { d, line, even: v.attr.FillRule !== 'NonZero', tf: matrix(get(v, 'Transform', res)) };
  }
  async function brush(v: Xml | string | undefined, res: Res): Promise<[string, number] | null> {
    if (!v) return null; if (typeof v === 'string') return color(v); const o = num(v.attr.Opacity, 1), tf = matrix(get(v, 'Transform', res)).replace(' transform=', ' gradientTransform=');
    if (v.is('SolidColorBrush')) { const [c, a] = color(v.attr.Color); return [c, a * o]; }
    if (v.is('LinearGradientBrush') || v.is('RadialGradientBrush')) {
      const stops = v.all('GradientStop').map(s => ({ o: num(s.attr.Offset), c: color(s.attr.Color) })).sort((a, b) => a.o - b.o).map(s => `<stop offset="${f(s.o)}" stop-color="${s.c[0]}"${s.c[1] < 1 ? ` stop-opacity="${f(s.c[1])}"` : ''}/>`).join(''), spread = { Reflect: ' spreadMethod="reflect"', Repeat: ' spreadMethod="repeat"' }[v.attr.SpreadMethod ?? ''] ?? '', i = id('d');
      if (v.is('LinearGradientBrush')) { const [x, y] = nums(v.attr.StartPoint), [p, q] = nums(v.attr.EndPoint); defs.push(`<linearGradient id="${i}" gradientUnits="userSpaceOnUse" x1="${f(x)}" y1="${f(y)}" x2="${f(p)}" y2="${f(q)}"${spread}${tf}>${stops}</linearGradient>`); }
      else { const [cx, cy] = nums(v.attr.Center), [fx, fy] = nums(v.attr.GradientOrigin), rx = num(v.attr.RadiusX, 1) || 1, ry = num(v.attr.RadiusY, 1) || 1, squash = `translate(${f(cx)} ${f(cy)}) scale(1 ${f(ry / rx)}) translate(${f(-cx)} ${f(-cy)})`; defs.push(`<radialGradient id="${i}" gradientUnits="userSpaceOnUse" cx="${f(cx)}" cy="${f(cy)}" fx="${f(fx)}" fy="${f(cy + (fy - cy) * rx / ry)}" r="${f(rx)}"${spread} gradientTransform="${/"(.*)"/.exec(tf)?.[1] ?? ''} ${squash}">${stops}</radialGradient>`); }
      return [`url(#${i})`, o];
    }
    if (v.is('ImageBrush') || v.is('VisualBrush')) {
      const [bx, by, bw, bh] = nums(v.attr.Viewbox), [px, py, pw, ph] = nums(v.attr.Viewport); if (!(bw > 0 && bh > 0 && pw > 0 && ph > 0)) return null; let inner = '', W = bw, H = bh, X = bx, Y = by;
      if (v.is('ImageBrush')) { const u = /([^\s{}]+)\s*\}?$/.exec((v.attr.ImageSource ?? '').replace(/^\{ColorConvertedBitmap\s+(\S+).*$/, '$1'))?.[1]; if (!u) return null; const im = await picture(near(path, u)); if (!im) return null; inner = `<use href="#${im.id}" transform="scale(${f(im.uw / im.w)} ${f(im.uh / im.h)})"/>`; }
      else { const vis = get(v, 'Visual', res); if (typeof vis !== 'object') return null; inner = (await walk(vis, res)).svg; }
      const i = id('d'), mode = v.attr.TileMode ?? 'None', fx = mode === 'FlipX' || mode === 'FlipXY' ? 2 : 1, fy = mode === 'FlipY' || mode === 'FlipXY' ? 2 : 1, sx = pw / W, sy = ph / H, cell = `<svg x="0" y="0" width="${f(pw)}" height="${f(ph)}" viewBox="0 0 ${f(pw)} ${f(ph)}"><g transform="scale(${f(sx)} ${f(sy)}) translate(${f(-X)} ${f(-Y)})">${inner}</g></svg>`; let all = cell; if (fx > 1) all += `<g transform="translate(${f(pw * 2)} 0) scale(-1 1)">${cell}</g>`; if (fy > 1) all = `${all}<g transform="translate(0 ${f(ph * 2)}) scale(1 -1)">${all}</g>`;
      // Without tiling the picture appears once: the cell is made far larger than any page.
      const far = mode === 'None' ? 1e4 : 0; defs.push(`<pattern id="${i}" patternUnits="userSpaceOnUse" x="${f(px)}" y="${f(py)}" width="${f(pw * fx + far)}" height="${f(ph * fy + far)}"${tf.replace('gradientTransform', 'patternTransform')}>${all}</pattern>`); return [`url(#${i})`, o];
    }
    return null;
  }
  const pics = new Map<string, Promise<{ id: string; w: number; h: number; uw: number; uh: number } | null>>();
  function picture(p: string) { let r = pics.get(p); if (!r) pics.set(p, r = z.read(p).then(b => {
    const v = new DataView(b.buffer, b.byteOffset, b.length); let w = 0, h = 0, dx = 96, dy = 96, type = ''; if ((spent += b.length) > 80e6) return null;
    if (v.getUint32(0) === 0x89504e47) { type = 'png'; w = v.getUint32(16); h = v.getUint32(20); for (let i = 8; i + 21 < b.length;) { const l = v.getUint32(i), t = v.getUint32(i + 4); if (t === 0x70485973 && b[i + 16] === 1) { dx = v.getUint32(i + 8) * .0254; dy = v.getUint32(i + 12) * .0254; } if (t === 0x49444154) break; i += 12 + l; } }
    else if (b[0] === 0xff && b[1] === 0xd8) { type = 'jpeg'; for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m === 0xff || m === 1 || (m >= 0xd0 && m <= 0xd9)) { i += m === 0xff ? 1 : 2; continue; } if (m === 0xe0 && v.getUint32(i + 4) === 0x4a464946 && b[i + 11]) { const k = b[i + 11] === 2 ? 2.54 : 1; dx = v.getUint16(i + 12) * k || 96; dy = v.getUint16(i + 14) * k || 96; } if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = v.getUint16(i + 5); w = v.getUint16(i + 7); break; } i += 2 + v.getUint16(i + 2); } }
    if (!type || !w || !h) return null; if (dx < 2 || dy < 2) dx = dy = 96; const i = id('i'); defs.push(`<image id="${i}" width="${w}" height="${h}" preserveAspectRatio="none" href="data:image/${type};base64,${b64(b)}"/>`); return { id: i, w, h, uw: w * 96 / dx, uh: h * 96 / dy };
  }).catch(() => null)); return r; }

  async function glyphs(e: Xml, res: Res): Promise<{ svg: string; html: string }> {
    const none = { svg: '', html: '' }, uri = e.attr.FontUri, size = num(e.attr.FontRenderingEmSize), ox = num(e.attr.OriginX), oy = num(e.attr.OriginY); if (!uri || !(size > 0)) return none; const ft = await font(uri).catch(() => null); let text = e.attr.UnicodeString ?? ''; if (text.startsWith('{}')) text = text.slice(2);
    const chars = Array.from(text), rtl = (num(e.attr.BidiLevel) & 1) === 1, side = e.attr.IsSideways === 'true', slant = /Italic/.test(e.attr.StyleSimulations ?? ''), bold = /Bold/.test(e.attr.StyleSimulations ?? ''), fill = await brush(get(e, 'Fill', res), res) ?? ['#000', 1], uses: string[] = []; let x = 0, at = 0;
    if (ft) {
      const em = ft.unitsPerEm || 1000, parts = (e.attr.Indices ?? '').split(';'); if (parts[parts.length - 1] === '') parts.pop(); let units = 0, count = 0;
      for (let i = 0; (i < parts.length || at < chars.length) && i < 100000; i++) {
        const m = /^\s*(?:\((\d+)(?::(\d+))?\))?\s*(\d+)?\s*(?:,\s*([-\d.e]*)\s*(?:,\s*([-\d.e]*)\s*(?:,\s*([-\d.e]*))?)?)?/i.exec(parts[i] ?? '')!; if (m[1]) { units = +m[1]; count = m[2] ? +m[2] : 1; }
        const g = m[3] !== undefined ? +m[3] : at < chars.length ? ft.charToGlyphIndex(chars[at]) : 0; if (count > 0) { if (!--count) at += units; } else at++;
        const gl = g < ft.numGlyphs ? ft.glyphs.get(g) : null, adv = m[4] ? num(m[4]) / 100 : side ? 1 : (gl?.advanceWidth ?? 0) / em, u = num(m[5]) / 100, v = num(m[6]) / 100;
        if (gl) { const k = `g ${near(path, uri)} ${g}`, d = known.has(k) ? '' : gl.getPath(0, 0, 1000).toPathData(1), had = known.get(k) ?? (d ? once(k, i => `<path id="${i}" d="${d}"/>`) : ''); if (!had) known.set(k, ''); const px = (rtl ? -x - adv - u : x + u) * 1000, py = -v * 1000; if (had) uses.push(side ? `<use href="#${had}" transform="translate(${f(px + 1000 * (ft.ascender / em))} ${f(py + 500 * adv)}) rotate(-90)"/>` : `<use href="#${had}"${px ? ` x="${f(px)}"` : ''}${py ? ` y="${f(py)}"` : ''}/>`); }
        x += adv;
      }
    }
    const len = x * size, left = rtl ? ox - len : ox, k = size / 1000; if (chars.length) words = true;
    return { svg: uses.length ? `<g transform="matrix(${f(k)} 0 ${slant ? f(-k * .3249) : 0} ${f(k)} ${f(ox)} ${f(oy)})" fill="${fill[0]}"${fill[1] < 1 ? ` fill-opacity="${f(fill[1])}"` : ''}${bold ? ` stroke="${fill[0]}" stroke-width="20"` : ''}>${uses.join('')}</g>` : '', html: text.trim() ? `<text x="${f(left)}" y="${f(oy)}" font-size="${f(size)}"${len > 0 ? ` textLength="${f(len)}" lengthAdjust="spacingAndGlyphs"` : ''}>${esc(text)}</text>` : '' };
  }
  async function walk(e: Xml, up: Res, depth = 0): Promise<{ svg: string; html: string }> {
    if (depth > 60) throw new Error('too deep'); const r = { svg: '', html: '' }; let res = up; const own = e.one(`${e.tag}.Resources`)?.one('ResourceDictionary');
    if (own) { res = new Map(up); let from = own; if (own.attr.Source) from = (await z.xml(near(path, own.attr.Source)).catch(() => own)).find('ResourceDictionary') ?? own; for (const x of from.nodes) if (x.attr['x:Key']) res.set(x.attr['x:Key'], x); }
    if (e.is('Glyphs')) Object.assign(r, await glyphs(e, res));
    else if (e.is('Path')) {
      const s = shape(get(e, 'Data', res), res), fl = await brush(get(e, 'Fill', res), res), st = await brush(get(e, 'Stroke', res), res); if (s.d || s.line) { const tf = s.tf ?? '', line = s.line ?? s.d;
        const paint = fl ? ` fill="${fl[0]}"${fl[1] < 1 ? ` fill-opacity="${f(fl[1])}"` : ''}${s.even ? ' fill-rule="evenodd"' : ''}` : ' fill="none"'; let pen = '';
        if (st) { const t = num(e.attr.StrokeThickness, 1), cap = { Round: 'round', Square: 'square' }[e.attr.StrokeStartLineCap ?? e.attr.StrokeDashCap ?? ''], join = { Round: 'round', Bevel: 'bevel' }[e.attr.StrokeLineJoin ?? ''], dash = nums(e.attr.StrokeDashArray); pen = ` stroke="${st[0]}"${st[1] < 1 ? ` stroke-opacity="${f(st[1])}"` : ''} stroke-width="${f(t)}"${cap ? ` stroke-linecap="${cap}"` : ''}${join ? ` stroke-linejoin="${join}"` : ` stroke-miterlimit="${f(Math.max(1, num(e.attr.StrokeMiterLimit, 10)))}"`}${dash.length ? ` stroke-dasharray="${dash.map(v => f(v * t)).join(' ')}" stroke-dashoffset="${f(num(e.attr.StrokeDashOffset) * t)}"` : ''}`; }
        r.svg = !st || line === s.d ? `<path d="${s.d}"${tf}${paint}${pen}/>` : `<path d="${s.d}"${tf}${paint}/><path d="${line}"${tf} fill="none"${pen}/>`; }
    } else if (e.is('Canvas') || e.is('FixedPage')) for (const k of e.nodes) { if (/\./.test(k.tag)) continue; const c = await walk(k, res, depth + 1); r.svg += c.svg; r.html += c.html; }
    else if (e.is('AlternateContent')) { const c = e.one('Fallback') ?? e.one('Choice'); for (const k of c?.nodes ?? []) { const q = await walk(k, res, depth + 1); r.svg += q.svg; r.html += q.html; } return r; }
    const tf = matrix(get(e, 'RenderTransform', res)), clip = shape(get(e, 'Clip', res), res), o = num(e.attr.Opacity, 1), om = await brush(get(e, 'OpacityMask', res), res); let a = tf;
    if (clip.d) a += ` clip-path="url(#${once(`clip ${clip.even} ${clip.tf} ${clip.d}`, i => `<clipPath id="${i}"><path d="${clip.d}"${clip.tf ?? ''}${clip.even ? ' clip-rule="evenodd"' : ''}/></clipPath>`)})"`; if (o < 1) a += ` opacity="${f(o)}"`;
    if (om) { const i = id('m'); defs.push(`<mask id="${i}" maskUnits="userSpaceOnUse" x="-20000" y="-20000" width="40000" height="40000" style="mask-type:alpha"><rect x="-20000" y="-20000" width="40000" height="40000" fill="${om[0]}" fill-opacity="${f(om[1])}"/></mask>`); a += ` mask="url(#${i})"`; }
    if (a && r.svg) r.svg = `<g${a}>${r.svg}</g>`; const go = e.attr['FixedPage.NavigateUri']; if (go && /^(https?|mailto):/i.test(go)) { if (e.is('Path')) r.html += `<path d="${rule(e.attr.Data ?? '').d}"/>`; if (r.html) { r.html = `<a href="${esc(go)}">${r.html}</a>`; words = true; } } if (tf && r.html) r.html = `<g${tf}>${r.html}</g>`; return r;
  }
  const r = await walk(root, new Map()), box = `xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(w)} ${f(h)}"`;
  return { w, h, svg: `<svg ${box} width="${f(w)}" height="${f(h)}"><defs>${defs.join('')}</defs><rect width="100%" height="100%" fill="#fff"/>${r.svg}</svg>`, html: words ? `<svg ${box} fill="transparent" font-family="Helvetica,Arial,sans-serif" style="white-space:pre">${r.html}</svg>` : undefined };
}
