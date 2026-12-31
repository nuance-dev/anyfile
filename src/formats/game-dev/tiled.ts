// Tiled: maps (XML and JSON) and tilesets, drawn as the editor draws them.
import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Input, Opened, View } from '../../core/types.ts';
import { art, beside, colour, cut, fromBase64, label, line, mirror, over, picture1, pix, plural, resize, rotate, Sheet, source, stand, unpack, wall, type J, type Pix } from './kit.ts';

interface Tiles { name: string; tw: number; th: number; count: number; cols: number; dx: number; dy: number; art: Map<number, Pix>; moves: Map<number, { id: number; ms: number }[]>; lost: boolean; sheet?: Pix; of: J }
const num = (v: unknown, d = 0) => { const n = Number(v); return v === undefined || v === '' || !Number.isFinite(n) ? d : n; };
const NUMS = /^(width|height|tilewidth|tileheight|firstgid|id|x|y|offsetx|offsety|opacity|gid|rotation|spacing|margin|tilecount|columns|tileid|duration|hexsidelength|imagewidth|imageheight|pixelsize|parallaxx|parallaxy)$/;

/** The XML kind, turned into the shape of the JSON kind. */
function fromXml(x: Xml): J {
  const o: J = {}; for (const [k, v] of Object.entries(x.attr)) o[k] = NUMS.test(k) ? num(v) : v; if (x.attr.visible !== undefined) o.visible = x.attr.visible !== '0'; if (x.attr.infinite !== undefined) o.infinite = x.attr.infinite === '1';
  const pic = (p: Xml | undefined, to: J) => { if (!p) return; to.image = p.attr.source; to.imagewidth = num(p.attr.width); to.imageheight = num(p.attr.height); to.transparentcolor = p.attr.trans; const d = p.one('data'); if (d) to.inside = d.text; };
  const pts = (s = '') => s.trim().split(/\s+/).map(p => { const [a, b] = p.split(','); return { x: num(a), y: num(b) }; });
  if (x.tag === 'map' || x.tag === 'group') { o.layers = x.nodes.filter(n => /^(layer|objectgroup|imagelayer|group)$/.test(n.tag)).map(n => ({ ...fromXml(n), type: n.tag === 'layer' ? 'tilelayer' : n.tag })); if (x.tag === 'map') o.tilesets = x.of('tileset').map(fromXml); }
  if (x.tag === 'tileset') { pic(x.one('image'), o); const t = x.one('tileoffset'); if (t) o.tileoffset = { x: num(t.attr.x), y: num(t.attr.y) }; o.tiles = x.of('tile').map(fromXml); }
  if (x.tag === 'tile') { pic(x.one('image'), o); const a = x.one('animation'); if (a) o.animation = a.of('frame').map(fromXml); }
  if (x.tag === 'imagelayer') pic(x.one('image'), o);
  if (x.tag === 'layer') { const d = x.one('data'); if (d) { o.encoding = d.attr.encoding ?? 'xml'; o.compression = d.attr.compression; const c = d.of('chunk'), body = (n: Xml) => n.of('tile').length ? n.of('tile').map(t => num(t.attr.gid)) : n.text; if (c.length) o.chunks = c.map(n => ({ ...fromXml(n), data: body(n) })); else o.data = body(d); } }
  if (x.tag === 'objectgroup') o.objects = x.of('object').map(fromXml);
  if (x.tag === 'object') { for (const k of ['ellipse', 'point'] as const) if (x.one(k)) o[k] = true; const g = x.one('polygon'), l = x.one('polyline'), t = x.one('text'); if (g) o.polygon = pts(g.attr.points); if (l) o.polyline = pts(l.attr.points); if (t) o.text = { ...fromXml(t), text: t.text }; }
  return o;
}
export function read(text: string, tag: string): J { if (/^\ufeff?\s*[[{]/.test(text)) return JSON.parse(text.replace(/^\ufeff/, '')); const m = Xml.parse(text).one(tag); if (!m) throw new Error('not a Tiled file'); return fromXml(m); }

async function tiles(i: Input, ref: J): Promise<Tiles> {
  let d = ref, from = '';
  if (ref.source) { const b = await beside(i, ref.source); from = String(ref.source).replace(/[^\\/]*$/, ''); if (b) try { d = read(decodeText(b), 'tileset'); } catch { d = {}; } else d = {}; }
  const t: Tiles = { name: d.name ?? String(ref.source ?? '').replace(/^.*[\\/]|\.\w+$/g, ''), tw: num(d.tilewidth), th: num(d.tileheight), count: num(d.tilecount), cols: num(d.columns), dx: num(d.tileoffset?.x), dy: num(d.tileoffset?.y), art: new Map(), moves: new Map(), lost: true, of: d };
  const load = async (o: J) => { const p = o.inside ? await import('./kit.ts').then(k => k.decoded(fromBase64(String(o.inside)))) : await art(i, from + o.image) ?? await art(i, o.image); if (p && o.transparentcolor) { const [r, g, b] = colour(o.transparentcolor); for (let q = 0; q < p.rgba.length; q += 4) if (p.rgba[q] === r && p.rgba[q + 1] === g && p.rgba[q + 2] === b) p.rgba[q + 3] = 0; } return p; };
  if (d.image) { const s = await load(d), sp = num(d.spacing), m = num(d.margin); if (s && t.tw > 0 && t.th > 0) { t.sheet = s; t.lost = false; t.cols ||= Math.floor((s.w - 2 * m + sp) / (t.tw + sp)); const rows = Math.floor((s.h - m + sp) / (t.th + sp)); t.count = Math.min(t.count || Infinity, t.cols * rows, 65536); for (let n = 0; n < t.count; n++) t.art.set(n, cut(s, m + n % t.cols * (t.tw + sp), m + Math.floor(n / t.cols) * (t.th + sp), t.tw, t.th)); } }
  const each: J[] = Array.isArray(d.tiles) ? d.tiles : Object.entries(d.tiles ?? {}).map(([id, v]) => ({ id: +id, ...v as J }));
  for (const o of each.slice(0, 20000)) { if (o.image) { const s = await load(o); if (s) { t.art.set(o.id, num(o.width) && (o.width < s.w || o.height < s.h) ? cut(s, num(o.x), num(o.y), o.width, o.height) : s); t.lost = false; } } if (o.animation?.length > 1) t.moves.set(o.id, o.animation.map((f: J) => ({ id: f.tileid, ms: Math.max(10, num(f.duration, 100)) }))); }
  return t;
}

async function cells(d: unknown, l: J, n: number): Promise<Uint32Array> {
  if (Array.isArray(d)) return Uint32Array.from(d as number[]); const s = String(d ?? '').trim();
  if (l.encoding === 'base64' || !l.encoding && !/^[\d,\s]*$/.test(s)) { const b = await unpack(fromBase64(s), l.compression), o = new Uint32Array(Math.min(n, b.length >> 2)), v = new DataView(b.buffer, b.byteOffset, b.byteLength); for (let k = 0; k < o.length; k++) o[k] = v.getUint32(k * 4, true); return o; }
  return Uint32Array.from(s.split(','), x => +x || 0);
}

interface Put { id: number; p: Pix | null; x: number; y: number; o: number; set?: Tiles; f: number; multiply?: string }
export async function map(i: Input): Promise<Opened> {
  const text = decodeText(i.bytes), m = read(text, 'map'); if (!Array.isArray(m.layers) || !(m.width >= 0) || !(m.tilewidth > 0) || !(m.tileheight > 0)) throw new Error('not a map');
  const sets: { first: number; t: Tiles }[] = []; for (const r of (m.tilesets ?? []).slice(0, 500)) sets.push({ first: num(r.firstgid, 1), t: await tiles(i, r) }); sets.sort((a, b) => b.first - a.first);
  const TW = m.tilewidth, TH = m.tileheight, iso = m.orientation === 'isometric', hex = m.orientation === 'hexagonal', stag = m.orientation === 'staggered' || hex, side = hex ? num(m.hexsidelength) : 0, sx = m.staggeraxis === 'x', even = m.staggerindex === 'even';
  const cell = (x: number, y: number): [number, number] => iso ? [(x - y - 1) * TW / 2, (x + y) * TH / 2] : !stag ? [x * TW, y * TH] : sx ? [x * ((TW - side) / 2 + side), y * TH + ((x & 1) === (even ? 0 : 1) ? TH / 2 : 0)] : [x * TW + ((y & 1) === (even ? 0 : 1) ? TW / 2 : 0), y * ((TH - side) / 2 + side)];
  const look = (raw: number) => { const g = (raw & 0x0fffffff) >>> 0, s = sets.find(s => g >= s.first); return g && s ? { id: g - s.first, t: s.t, f: raw >>> 28 } : null; }, turned = new Map<string, Pix>();
  const image = (t: Tiles, id: number, f: number): Pix | null => { const p = t.art.get(id) ?? null; if (!p || !(f & 14)) return p; const k = `${sets.findIndex(s => s.t === t)}/${id}/${f}`; let q = turned.get(k); if (!q) turned.set(k, q = mirror(p, !!(f & 8), !!(f & 4), !hex && !!(f & 2))); return q; };
  const puts: Put[] = [], svg: string[] = [], lost = new Set<string>(); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, total = 0, things = 0; const reach = (a: number, b: number, c: number, d: number) => { x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d); };
  const isoAt = (x: number, y: number): [number, number] => iso ? [(x - y) / TH * TW / 2, (x + y) / 2] : [x, y];
  const walk = async (ls: J[], ox: number, oy: number, op: number, deep = 0): Promise<void> => {
    for (const l of ls) {
      if (l.visible === false || deep > 30) continue; const x = ox + num(l.offsetx), y = oy + num(l.offsety), o = op * num(l.opacity, 1), tint = l.tintcolor;
      if (l.type === 'group') { await walk(l.layers ?? [], x, y, o, deep + 1); continue; }
      if (l.type === 'imagelayer') { const p = await art(i, l.image); if (p) { const at = [x + num(l.x), y + num(l.y)]; puts.push({ id: 0, p, x: at[0], y: at[1], o, f: 0 }); if (!m.width || m.infinite) reach(at[0], at[1], at[0] + p.w, at[1] + p.h); } else if (l.image) lost.add(l.image); continue; }
      if (l.type === 'tilelayer') for (const c of l.chunks ?? [l]) {
        const w = num(c.width, m.width), h = num(c.height, m.height), at = await cells(c.data, l, w * h), order: number[] = []; if (w * h > 3e7) throw new Error('This map is too large to draw.');
        for (let q = 0; q < w; q++) if (!sx || !stag || ((q + num(c.x)) & 1) !== (even ? 0 : 1)) order.push(q); if (order.length < w) for (let q = 0; q < w; q++) if (((q + num(c.x)) & 1) === (even ? 0 : 1)) order.push(q);
        for (let r = 0; r < h; r++) for (const q of order) { const g = at[r * w + q]; if (!g) continue; const k = look(g); if (!k) continue; if (++total > 4e6) return; const [cx, cy] = cell(q + num(c.x), r + num(c.y)), p = image(k.t, k.id, k.f); if (!p) lost.add(k.t.name); puts.push({ id: k.id, p, x: x + cx + (p ? k.t.dx : 0), y: y + cy + (p ? TH - p.h + k.t.dy : 0), o, set: k.t, f: k.f, multiply: tint }); if (m.infinite) reach(x + cx, y + cy, x + cx + TW, y + cy + TH); }
      }
      if (l.type === 'objectgroup') { const c = l.color ?? '#a0a0a4', list: J[] = [...l.objects ?? []]; if (l.draworder !== 'index') list.sort((a, b) => num(a.y) - num(b.y));
        for (const b of list) {
          if (b.visible === false) continue; things++; const [bx, by] = isoAt(num(b.x), num(b.y)), X = x + bx, Y = y + by, w = num(b.width), h = num(b.height), rot = num(b.rotation), k = b.gid ? look(b.gid) : null;
          if (k) { let p = image(k.t, k.id, k.f); if (!p) { lost.add(k.t.name); continue; } if (w && h && (Math.round(w) !== p.w || Math.round(h) !== p.h) && w * h < 1.6e7) p = resize(p, w, h); const r = rotate(p, rot, iso ? p.w / 2 : 0, p.h); puts.push({ id: k.id, p: r.p, x: X + r.x + k.t.dx, y: Y + r.y + k.t.dy, o, f: 0, set: rot || w && h && p !== image(k.t, k.id, k.f) ? undefined : k.t }); if (m.infinite) reach(X, Y - p.h, X + p.w, Y); continue; }
          const T = `transform="translate(${X} ${Y})${rot ? ` rotate(${rot})` : ''}"`, P = (v: J[]) => v.map(q => isoAt(num(q.x), num(q.y)).map(n => +n.toFixed(2)).join()).join(' ');
          if (m.infinite) reach(X, Y, X + w, Y + h);
          if (b.text) { const s = num(b.text.pixelsize, 16); svg.push(`<g ${T}>${String(b.text.text ?? '').split('\n').map((q, n) => label(b.text.halign === 'center' ? w / 2 : b.text.halign === 'right' ? w : 0, (b.text.valign === 'center' ? Math.max(0, (h - s * 1.2) / 2) : 0) + s * (.95 + n * 1.2), q, s, b.text.color ? `rgb(${colour(b.text.color).slice(0, 3)})` : '#000', `text-anchor="${b.text.halign === 'center' ? 'middle' : b.text.halign === 'right' ? 'end' : 'start'}"${b.text.bold ? ' font-weight="700"' : ''}`)).join('')}</g>`); }
          else if (b.polygon) svg.push(`<polygon ${T} points="${P(b.polygon)}" ${line(c)}/>`); else if (b.polyline) svg.push(`<polyline ${T} points="${P(b.polyline)}" ${line(c, 0)}/>`);
          else if (b.ellipse && !iso) svg.push(`<ellipse ${T} cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}" ${line(c)}/>`); else if (b.point || !w && !h) svg.push(`<circle ${T} r="${Math.min(TW, TH) / 6}" ${line(c, .5)}/>`);
          else svg.push(`<polygon ${T} points="${P([{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }])}" ${line(c)}/>`);
          if (b.name && !b.text) svg.push(label(X, Y - TH / 8, String(b.name), Math.max(5, TH / 3), esc(c), 'stroke="#000" stroke-opacity=".6" stroke-width=".15em" paint-order="stroke"'));
        } }
    }
  };
  await walk(m.layers, 0, 0, 1);
  if (!m.infinite && m.width > 0 && m.height > 0) { const [w, h] = iso ? [(m.width + m.height) * TW / 2, (m.width + m.height) * TH / 2] : !stag ? [m.width * TW, m.height * TH] : sx ? [(m.width - 1) * ((TW - side) / 2 + side) + TW, m.height * TH + (m.width > 1 ? TH / 2 : 0)] : [m.width * TW + (m.height > 1 ? TW / 2 : 0), (m.height - 1) * ((TH - side) / 2 + side) + TH]; x0 = iso ? -m.height * TW / 2 : 0; y0 = 0; x1 = x0 + w; y1 = h; for (const p of puts) if (p.p && p.set && p.p.h > TH) y0 = Math.min(y0, Math.max(p.y, -p.p.h)); }
  if (!(x1 > x0 && y1 > y0)) throw new Error('This map is empty.');
  const w = x1 - x0, h = y1 - y0, bg = m.backgroundcolor ? colour(m.backgroundcolor) : null, tints = new Map<string, Pix>(), tinted = (p: Pix, c: string) => { const k = `${c}/${[...ids(p)]}`; let q = tints.get(k); if (!q) { q = pix(p.w, p.h); const v = colour(c); for (let n = 0; n < p.rgba.length; n++) q.rgba[n] = p.rgba[n] * v[n & 3] / 255; tints.set(k, q); } return q; }, seen = new Map<Pix, number>(), ids = (p: Pix) => { let n = seen.get(p); if (n === undefined) seen.set(p, n = seen.size); return [n]; };
  const draw = (ms: number, most?: number) => { const s = new Sheet(w, h, bg, most); for (const p of puts) { if (!p.p) { s.box(p.x - x0, p.y - y0, TW, TH, [...stand(p.id), Math.round(255 * p.o)]); continue; } let q: Pix = p.p; const mv = p.set?.moves.get(p.id); if (mv) { let t = ms % mv.reduce((a, f) => a + f.ms, 0), n = 0; while (t >= mv[n].ms) t -= mv[n++].ms; q = image(p.set!, mv[n].id, p.f) ?? q; } if (p.multiply) q = tinted(q, p.multiply); s.put(q, p.x - x0, p.y - y0, p.o); } return s; };
  const moving = new Set(puts.filter(p => p.p && p.set?.moves.has(p.id)).map(p => p.set!.moves.get(p.id)!)), s = draw(0);
  const facts: Opened['facts'] = { Map: m.infinite ? undefined : `${m.width} × ${m.height} tiles`, Tile: `${TW} × ${TH}`, Layers: m.layers.length, Objects: things || undefined, Missing: lost.size ? `${plural(lost.size, 'picture')} not beside this map` : undefined }, also = [source(text, /^\s*</.test(text) ? 'xml' : 'json')];
  if (svg.length) return { view: { kind: 'boards', boards: [{ x: 0, y: 0, w, h, image: s.p, svg: over(w, h, `<g transform="translate(${-x0} ${-y0})">${svg.join('')}</g>`) }] }, facts, also };
  if (moving.size && s.k === 1) { const steps = [...moving].flatMap(v => v.map(f => f.ms)), gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a, step = Math.max(50, steps.reduce(gcd)), loop = Math.max(...[...moving].map(v => v.reduce((a, f) => a + f.ms, 0))), n = Math.min(Math.round(loop / step), 40, Math.floor(4e7 / (s.p.w * s.p.h))); if (n > 1 && puts.length * n < 3e6) { const frames = [{ rgba: s.p.rgba, ms: step }]; for (let k = 1; k < n; k++) frames.push({ rgba: draw(k * step).p.rgba, ms: step }); return { view: { kind: 'image', w: s.p.w, h: s.p.h, frames, pixelated: true }, facts, also }; } }
  return picture1(s.p, { facts, also });
}

export async function tileset(i: Input): Promise<Opened> {
  const text = decodeText(i.bytes), d = read(text, 'tileset'); if (!(d.tilewidth > 0) && !d.tiles && !d.image) throw new Error('not a tileset'); const t = await tiles(i, d), lang = /^\s*</.test(text) ? 'xml' : 'json';
  const facts = { Name: t.name, Tiles: t.count || t.art.size, Tile: `${t.tw} × ${t.th}`, Picture: t.lost ? 'not beside this file' : undefined };
  if (t.sheet) return picture1(t.sheet, { facts, also: [source(text, lang)] });
  if (t.art.size) return wall([...t.art].slice(0, 3000).map(([id, p]) => ({ p, name: String((Array.isArray(d.tiles) ? d.tiles.find((q: J) => q.id === id)?.image : '') ?? id).replace(/^.*[\\/]|\.\w+$/g, '') })), { facts, also: [source(text, lang)] });
  return { view: source(text, lang).view as View, facts };
}
