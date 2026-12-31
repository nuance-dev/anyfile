import type { Bytes, Cell, Input, Opened, Page } from '../../core/types.ts';
import { ascii, decodeText, esc, Xml } from '../../core/bytes.ts';
import { Canvas, extent, ONE, type Mat, type Path, type Rgba } from './paint.ts';
import { clock, fitting, shoot, topPng } from './kit.ts';
import { lzo } from '../disks/unpack.ts';
interface Curve { x: Float64Array; y: Float64Array; r: Float64Array; n: number; loop: boolean }   // points 0..2n of joined quadratics, and half the width at each
interface Branch { stroke: number; inter: number; next: number; style: number; w: number; out: boolean }
interface Drawing { name: string; strokes: { c: Curve; style: number }[]; areas: Branch[] }
type Tag = { kind: 'group'; type: number; ids: number[] } | { kind: 'curve'; c: Curve } | { kind: 'colour'; id: number } | { kind: 'style'; id: number; params: (number | string)[] };
const at = (c: Curve, w: number): [number, number, number] => { const g = Math.min(Math.max(w, 0), 1) * c.n, k = Math.min(c.n - 1, Math.floor(g)), t = g - k, a = (1 - t) ** 2, b = 2 * t * (1 - t), d = t * t, i = 2 * k; return [a * c.x[i] + b * c.x[i + 1] + d * c.x[i + 2], a * c.y[i] + b * c.y[i + 1] + d * c.y[i + 2], a * c.r[i] + b * c.r[i + 1] + d * c.r[i + 2]]; };
/** The colour in a list of style numbers: name, kind, then red green blue and alpha. */
function colour(p: (number | string)[]): Rgba { let i = 0; while (typeof p[i] === 'string' && /^[|@]|^_\d$/.test(p[i] as string)) i++; const plain = typeof p[i] === 'string' && /^\d/.test(p[i] as string); i += plain ? 1 : 2; const n = p.slice(i).filter((v): v is number => typeof v === 'number'); return n.length > 3 && n.slice(0, 4).every(v => v >= 0 && v < 256) ? [n[0], n[1], n[2], n[3]] : [0, 0, 0, 255]; }
/** A pen line of changing width, as one filled path. */
function pen(c: Curve, k: number): Path {
  const p: Path = [], pts: [number, number, number][] = []; for (let i = 0; i < c.n; i++) { const j = 2 * i, len = Math.hypot(c.x[j + 1] - c.x[j], c.y[j + 1] - c.y[j]) + Math.hypot(c.x[j + 2] - c.x[j + 1], c.y[j + 2] - c.y[j + 1]), s = Math.max(1, Math.min(24, Math.ceil(Math.sqrt(len * k)))); for (let t = i ? 1 : 0; t <= s; t++) pts.push(at(c, (i + t / s) / c.n)); }
  const thin = .35 / k; for (const q of pts) q[2] = Math.max(q[2], thin);
  const dot = (x: number, y: number, r: number) => { const m = Math.max(8, Math.min(40, Math.ceil(4 * Math.sqrt(r * k)) + 4)); for (let i = 0; i <= m; i++) { const a = i / m * 2 * Math.PI; p.push(i ? 1 : 0, x + r * Math.cos(a), y + r * Math.sin(a)); } };
  pts.forEach((q, i) => { dot(...q); if (!i) return; const o = pts[i - 1], d = Math.hypot(q[0] - o[0], q[1] - o[1]); if (d < 1e-9 || Math.abs(q[2] - o[2]) >= d) return; const s = (o[2] - q[2]) / d, h = Math.sqrt(1 - s * s), ux = (q[0] - o[0]) / d, uy = (q[1] - o[1]) / d, nx = ux * s - uy * h, ny = uy * s + ux * h, mx = ux * s + uy * h, my = uy * s - ux * h; p.push(0, o[0] + mx * o[2], o[1] + my * o[2], 1, q[0] + mx * q[2], q[1] + my * q[2], 1, q[0] + nx * q[2], q[1] + ny * q[2], 1, o[0] + nx * o[2], o[1] + ny * o[2]); });
  return p;
}
/** Filled areas: walk from crossing to crossing, always taking the next branch round. */
function areas(d: Drawing): { path: Path; style: number; area: number; at: [number, number] }[] {
  const b = d.areas, by: number[][] = [], spot: ([number, number] | undefined)[] = [], seen = new Uint8Array(b.length), out: { path: Path; style: number; area: number; at: [number, number] }[] = [];
  b.forEach((x, i) => { (by[x.inter] ??= []).push(i); const s = d.strokes[x.stroke]; if (s && !spot[x.inter]) { const q = at(s.c, x.w); spot[x.inter] = [q[0], q[1]]; } });
  const pos = new Uint32Array(b.length); for (const g of by) g?.forEach((i, k) => { pos[i] = k; });
  for (let s = 0; s < b.length; s++) {
    if (seen[s] || !b[b[s].next]) continue; const path: Path = []; let p = s, style = 0, ok = false, x0 = 0, y0 = 0, area = 0, first: [number, number] | null = null;
    const to = (x: number, y: number) => { if (!first) { first = [x, y]; path.push(0, x, y); } else { path.push(1, x, y); area += x0 * y - x * y0; } x0 = x; y0 = y; };
    while (!seen[p]) {
      seen[p] = 1; const ring = by[b[p].inter]; let k = pos[p], q = p, turns = 0; do { k = (k + 1) % ring.length; q = ring[k]; } while (!b[b[q].next] && ++turns < ring.length); if (!b[b[q].next]) break;
      const e = b[q], n = b[e.next], c = d.strokes[e.stroke]?.c; if (e.style) style = e.style;
      if (c) { let w1 = n.w; const w0 = e.w; if (c.loop) { if (e.out && w1 <= w0) w1 += 1; else if (!e.out && w1 >= w0) w1 -= 1; } const m = Math.max(1, Math.min(2000, Math.ceil(Math.abs(w1 - w0) * c.n * 8))); for (let i = 0; i <= m; i++) { let w = w0 + (w1 - w0) * i / m; if (w > 1) w -= 1; else if (w < 0) w += 1; const v = at(c, w); to(v[0], v[1]); } }
      else { const u = spot[e.inter], v = spot[n.inter]; if (u) to(...u); if (v) to(...v); }
      if (e.next === s) { ok = true; break; } p = e.next;
    }
    if (ok && first) { area += x0 * first[1] - first[0] * y0; out.push({ path, style, area: area / 2, at: first }); }
  }
  return out;
}
const inside = (p: Path, x: number, y: number) => { let c = false, x0 = p[p.length - 2], y0 = p[p.length - 1]; for (let i = 0; i < p.length; i += 3) { const x1 = p[i + 1], y1 = p[i + 2]; if (y1 > y !== y0 > y && x < (x0 - x1) * (y - y1) / (y0 - y1) + x1) c = !c; x0 = x1; y0 = y1; } return c; };
function readPli(b: Bytes): { drawings: Drawing[]; styles: Map<number, Rgba>; version: string } {
  const le = b[0] === 0x50, v = new DataView(b.buffer, b.byteOffset, b.byteLength); let i = 4; const major = b[i++], minor = b[i++], since = (a: number, c: number) => major > a || major === a && minor >= c;
  if (since(5, 8)) i += 2 + v.getUint16(i, le); i += 4; const count = v.getUint16(i, le); i += 2; let ratio = 0; if (!since(5, 7)) ratio = b[i++] / 255; if (major >= 5) i += since(6, 5) ? 3 : 2;
  const tags = new Map<number, Tag>(), drawings: Drawing[] = [], images: { d: Drawing; ids: number[] }[] = [], cuts = new Map<number, Branch[]>(), styles = new Map<number, Rgba>(); let wide = 2, scale = 128;
  while (i < b.length) {
    const start = i; let t = b[i++], how; if (t === 255) { t = v.getUint16(i, le); i += 2; how = t >> 14; t &= 0x3fff; } else { how = t >> 6; t &= 63; }
    let len = 0; if (how === 1) len = b[i++]; else if (how === 2) { len = v.getUint16(i, le); i += 2; } else if (how === 3) { len = v.getUint32(i, le); i += 4; }
    if (!t) break; if (i + len > b.length) { if (drawings.length) break; throw new Error('This drawing is cut short'); } const end = i + len; let o = i;
    const u = () => { const x = wide === 1 ? b[o] : wide === 2 ? v.getUint16(o, le) : v.getUint32(o, le); o += wide; return x; }, n = () => { const x = u(), top = wide === 1 ? 0x80 : wide === 2 ? 0x8000 : 0x80000000; return x >= top ? -(x - top) : x; };
    if (t >= 1 && t <= 3) wide = 1 << (t - 1);
    else if (t === 22) { wide = 2; i += 2; if (major >= 150) i += 4 + v.getUint32(i, le); else { if (since(6, 6)) i++; i += Math.max(0, len - 2); } continue; }
    else if (t === 25) scale = Math.abs(n()) || 128;
    else if (t === 10 || t === 23) {
      const fresh = since(5, 7); let r = ratio; if (fresh) r = b[o++] / 255; let x = n() / scale, y = n() / scale; const each = 4 * wide + (fresh ? 2 : 3), w = b[o++] * r, m = Math.floor((end - o) / each); if (m > 0) { const c: Curve = { x: new Float64Array(2 * m + 1), y: new Float64Array(2 * m + 1), r: new Float64Array(2 * m + 1), n: m, loop: t === 23 }; c.x[0] = x; c.y[0] = y; c.r[0] = w;
        for (let k = 1; k < 2 * m; k += 2) { c.x[k] = x += n() / scale; c.y[k] = y += n() / scale; if (fresh) c.r[k] = b[o++] * r; else { const q = v.getUint16(o, le); o += 2; c.r[k] = (q & 0x8000 ? -(q & 0x7fff) : q) * r; } c.x[k + 1] = x += n() / scale; c.y[k + 1] = y += n() / scale; c.r[k + 1] = b[o++] * r; } tags.set(start, { kind: 'curve', c }); }
    } else if (t === 14) { const type = b[o++], ids: number[] = []; while (o + wide <= end) ids.push(u()); tags.set(start, { kind: 'group', type, ids }); }
    else if (t === 17) { o += 2; if (o + wide <= end) tags.set(start, { kind: 'colour', id: u() }); }
    else if (t === 20) { const id = v.getUint16(o, le); o += since(5, 6) ? 4 : 2; const params: (number | string)[] = []; while (o < end) { const k = b[o++]; if (k === 1) params.push(b[o++]); else if (k === 2 || k === 3) { params.push(v.getInt32(o, le)); o += 4; } else if (k === 4) { params.push(v.getUint16(o, le)); o += 2; } else if (k === 6) { const m = v.getUint16(o, le); params.push(ascii(b, o + 2, Math.min(m, end - o - 2))); o += 2 + m; } else break; } tags.set(start, { kind: 'style', id, params }); }
    else if (t === 21) { const m = v.getUint32(o, le); o += 4; const list: Branch[] = []; for (let k = 0; k < m && o + 3 * wide + 3 <= end; k++) { const stroke = n(), c = n(), next = u(), style = v.getUint16(o, le); o += 2; let w; if (b[o] & 128) w = b[o++] & 1; else { const d = new DataView(new ArrayBuffer(8)); d.setUint32(0, v.getUint32(o)); d.setUint32(4, v.getUint32(o + 4, le)); w = d.getFloat64(0); o += 8; } list.push({ stroke, inter: Math.min(1e6, Math.abs(c) - 1), next, style, w: w >= 0 && w <= 1 ? w : 0, out: c > 0 }); } if (!list.some(x => x.inter < 0)) cuts.set(start, list); }
    else if (t === 16) { let name = `${v.getUint16(o, le)}`; o += 2; if (major >= 150) { const m = v.getUint32(o, le); name += ascii(b, o + 4, Math.min(m, 40)); o += 4 + m; } else if (since(6, 6)) { if (b[o]) name += String.fromCharCode(b[o]); o++; } const ids: number[] = []; while (o + wide <= end) ids.push(u()); const d: Drawing = { name, strokes: [], areas: [] }; drawings.push(d); images.push({ d, ids }); }
    i = end;
  }
  for (const t of tags.values()) if (t.kind === 'group' && t.type === 5) for (const id of t.ids) { const s = tags.get(id); if (s?.kind === 'style' && s.params.length > 2 && !styles.has(s.id)) styles.set(s.id, colour(s.params)); }
  for (const { d, ids } of images) { let style = 1, left = 1e5; const go = (list: number[], deep: number) => { for (const id of list) { if (left-- < 0) return; const t = tags.get(id); if (t?.kind === 'colour') style = t.id; else if (t?.kind === 'curve') d.strokes.push({ c: t.c, style }); else if (t?.kind === 'group' && t.type === 1 && deep < 9) go(t.ids, deep + 1); else if (cuts.has(id)) d.areas = cuts.get(id)!; } }; go(ids, 0); }
  void count; return { drawings, styles, version: `${major}.${minor}` };
}
const film = async (names: string[], w: number, h: number, draw: (i: number) => Canvas, facts: Opened['facts']): Promise<Opened> => {
  if (!names.length) throw new Error('There is no drawing in this level');
  const { view } = await shoot(w, h, names.length, 1000 / 12, draw), also: Opened['also'] = [];
  if (names.length > 1) { const boards: (Page & { x: number; y: number })[] = [], show = Math.min(names.length, 40), k = Math.min(1, 360 / Math.max(w, h)), across = Math.ceil(Math.sqrt(show)), W = Math.round(w * k), H = Math.round(h * k); for (let i = 0; i < show; i++) { const px = draw(i).plain(), out = new Uint8Array(W * H * 4); shrink(px, w, h, out, W, H); boards.push({ w: W, h: H, x: (i % across) * (W + 24), y: Math.floor(i / across) * (H + 48), name: names[i], image: { w: W, h: H, blob: { type: 'image/png', data: await topPng({ w: W, h: H, rgba: out }) } } }); } also.push({ name: 'Drawings', view: { kind: 'boards', boards } }); }
  return { view, facts: { Drawings: names.length > 1 ? names.length : undefined, ...facts }, also };
};
function shrink(a: Uint8Array, w: number, h: number, o: Uint8Array, W: number, H: number) { for (let y = 0, q = 0; y < H; y++) for (let x = 0; x < W; x++, q += 4) { const x0 = Math.floor(x * w / W), x1 = Math.max(x0 + 1, Math.floor((x + 1) * w / W)), y0 = Math.floor(y * h / H), y1 = Math.max(y0 + 1, Math.floor((y + 1) * h / H)); let r = 0, g = 0, b = 0, t = 0; for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const p = (j * w + i) * 4, k = a[p + 3]; r += a[p] * k; g += a[p + 1] * k; b += a[p + 2] * k; t += k; } if (t) { o[q] = r / t; o[q + 1] = g / t; o[q + 2] = b / t; o[q + 3] = t / ((x1 - x0) * (y1 - y0)); } } }
export async function pli(b: Bytes): Promise<Opened> {
  const { drawings, styles, version } = readPli(b), box = [Infinity, Infinity, -Infinity, -Infinity]; let lines = 0;
  for (const d of drawings) for (const s of d.strokes) { lines++; const p: Path = []; let r = 0; for (let k = 0; k < s.c.x.length; k++) { p.push(k ? 1 : 0, s.c.x[k], s.c.y[k]); r = Math.max(r, s.c.r[k]); } extent(p, ONE, box, r); }
  if (!(box[2] > box[0] || box[3] > box[1])) throw new Error('There is no drawing in this level');
  const pad = Math.max(box[2] - box[0], box[3] - box[1]) * .03 + .5, w = box[2] - box[0] + 2 * pad, h = box[3] - box[1] + 2 * pad, k = Math.min(fitting(w, h, drawings.length), 1600 / Math.max(w, h)), W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k)), m: Mat = [k, 0, 0, -k, (pad - box[0]) * k, (box[3] + pad) * k], ink = (id: number): Rgba => styles.get(id) ?? [0, 0, 0, 255];
  const draw = (i: number) => {
    const c = new Canvas(W, H), d = drawings[i], all = areas(d).filter(a => a.area > 1e-6).sort((a, q) => q.area - a.area).slice(0, 4000), holes: Path[] = all.map(a => [...a.path]);
    all.forEach((a, j) => { for (let q = j - 1; q >= 0; q--) if (inside(all[q].path, a.at[0], a.at[1])) { const up = holes[q]; for (const n of a.path) up.push(n); break; } });
    all.forEach((a, j) => { if (a.style) c.fill(holes[j], m, { kind: 'flat', color: ink(a.style) }, { even: true }); });
    for (const s of d.strokes) if (s.style) { const col = ink(s.style); if (col[3]) c.fill(pen(s.c, k), m, { kind: 'flat', color: col }); }
    return c;
  };
  return film(drawings.map(d => d.name), W, H, draw, { Lines: lines, Colours: styles.size || undefined, Version: version });
}
/** Colours of the palette saved beside a level. */
function palette(b: Bytes | null): Map<number, Rgba> { const out = new Map<number, Rgba>(); if (!b) return out; let i = 0; for (const m of ascii(b).matchAll(/<style>([^<]{0,2000})<\/style>/g)) { const p = [...m[1].matchAll(/"([^"]*)"|(\S+)/g)].map(x => x[1] ?? x[2]); let k = 0; while (/^[|@]|^_\d$/.test(p[k] ?? '')) k++; const n = p.slice(k + (/^\d/.test(p[k] ?? '') ? 1 : 2)).map(Number); if (n.length > 3) out.set(i, [n[0], n[1], n[2], n[3]]); i++; } return out; }
export async function tlv(input: Input): Promise<Opened> {
  const b = input.bytes, v = new DataView(b.buffer, b.byteOffset, b.byteLength), ver = +ascii(b, 3, 2); if (!(ver >= 10 && ver <= 15)) throw new Error('This level is a version that cannot be read'); let i = 8 + (ver >= 14 ? 40 : 0);
  const w = v.getInt32(i + 4, true), h = v.getInt32(i + 8, true), count = v.getInt32(i + 12, true); i += 16; if (w < 1 || h < 1 || w * h > 1e8 || count < 1 || count > 60000) throw new Error('This level has no size'); let table = 0; if (ver > 10) { table = v.getInt32(i, true); i += 8; } i += 4;
  const cells: { name: string; at: number }[] = []; if (table > 0) { i = table; for (let k = 0; k < count; k++) { let name = `${v.getInt32(i, true)}`; i += 4; if (ver >= 15) { const m = v.getUint32(i, true); if (m > 256) break; name += ascii(b, i + 4, m); i += 4 + m; } else { if (b[i]) name += String.fromCharCode(b[i]); i++; } cells.push({ name, at: v.getInt32(i, true) }); i += ver >= 12 ? 8 : 4; } }
  else for (let k = 0; k < count && i + 36 <= b.length; k++) { cells.push({ name: `${k + 1}`, at: i }); i += 36 + Math.max(0, v.getInt32(i + 16, true)); }
  const base = input.name.replace(/\.[^.]*$/, ''), side = await input.sibling(base + '.tpl').catch(() => null), found = palette(side), spare: Rgba[] = [[0, 0, 0, 0], [30, 30, 34, 255], [236, 110, 90, 255], [250, 200, 90, 255], [120, 190, 150, 255], [100, 150, 220, 255], [180, 130, 210, 255], [240, 170, 190, 255], [160, 120, 90, 255], [200, 205, 215, 255]], ink = (n: number) => found.get(n) ?? (n ? spare[1 + (n - 1) % 9] : spare[0]);
  const k = Math.max(1, Math.ceil(Math.max(Math.sqrt(w * h * Math.min(cells.length, 200) * 4 / 4e8), Math.max(w, h) / 2400))), W = Math.ceil(w / k), H = Math.ceil(h / k); let aspect = 1;
  const draw = (n: number) => {
    const c = new Canvas(W, H), o = cells[n].at; if (o < 0 || o + 36 > b.length) throw new Error('This level is cut short'); const x0 = v.getInt32(o, true), y0 = v.getInt32(o + 4, true), lx = v.getInt32(o + 8, true), ly = v.getInt32(o + 12, true), len = v.getInt32(o + 16, true), dx = v.getFloat64(o + 20, true), dy = v.getFloat64(o + 28, true); if (dx > 0 && dy > 0 && dy / dx < 4 && dx / dy < 4) aspect = dy / dx; if (x0 < 0 || y0 < 0 || lx < 0 || ly < 0 || x0 + lx > w || y0 + ly > h || len < 12 || o + 36 + len > b.length) throw new Error('This level is cut short'); if (!lx || !ly) return c;
    const px = lzo(b.subarray(o + 48, o + 36 + len), lx * ly * 4), rgba = new Uint8Array(W * H * 4), sum = new Float32Array(W * H * 4);
    for (let y = 0, p = 0; y < ly; y++) { const row = Math.floor((h - 1 - y - y0) / k) * W; for (let x = 0; x < lx; x++, p += 4) { const q = (row + Math.floor((x + x0) / k)) * 4, tone = px[p] / 255, a = ink(px[p + 3] << 4 | px[p + 2] >> 4), f = ink((px[p + 2] & 15) << 8 | px[p + 1]), ka = (1 - tone) * a[3], kf = tone * f[3]; if (ka + kf) { sum[q] += a[0] * ka + f[0] * kf; sum[q + 1] += a[1] * ka + f[1] * kf; sum[q + 2] += a[2] * ka + f[2] * kf; sum[q + 3] += ka + kf; } } }
    for (let q = 0; q < sum.length; q += 4) { const t = sum[q + 3]; if (t) { rgba[q] = sum[q] / t; rgba[q + 1] = sum[q + 1] / t; rgba[q + 2] = sum[q + 2] / t; rgba[q + 3] = t / (k * k); } }
    c.fill([0, 0, 0, 1, W, 0, 1, W, H, 1, 0, H], ONE, { kind: 'pic', pic: { w: W, h: H, rgba }, m: ONE, smooth: false, repeat: false }); return c;
  };
  const out = await film(cells.map(c => c.name), W, H, draw, { Size: `${w} x ${h}`, Palette: side ? `${found.size} colours` : 'not beside the file, colours are made up' }); if (Math.abs(aspect - 1) > .02 && out.view.kind === 'image') out.view.aspect = aspect; return out;
}
type Col = { name: string; cells: Map<number, string> };
interface Part { name: string; kind?: string; cols: Col[]; count: number }
const HOLD = '|', PER = 72;
const sheet = (p: Part) => { const rows: Cell[][] = [['Frame', ...p.cols.map(c => c.name)]]; for (let i = 0; i < Math.min(p.count, 5000); i++) rows.push([i + 1, ...p.cols.map(c => c.cells.get(i) ?? null)]); return { name: p.name, rows, header: true, widths: [64, ...p.cols.map(() => 90)] }; };
/** The paper animators use: six seconds to a page, three in each half, a heavier line every six frames. */
function paper(p: Part, fps: number, head: string, page: number): Page {
  const cols = p.cols.slice(0, 16), cw = Math.max(26, Math.min(64, Math.floor(330 / Math.max(1, cols.length)))), left = 34, half = left + cw * cols.length, gap = 26, m = 40, rh = 13, top = 104, halves = page === 0 && p.count <= PER ? 1 : 2, w = Math.max(420, 2 * m + half * halves + gap * (halves - 1)), h = top + PER * rh + 40, o: string[] = [], t = (x: number, y: number, s: string, z: number, more = '') => { o.push(`<text x="${x}" y="${y}" font-size="${z}" ${more}>${esc(s)}</text>`); };
  o.push(`<rect width="${w}" height="${h}" fill="#fffefa"/><g font-family="Helvetica, Arial, sans-serif" fill="#23303a">`); t(m, 46, head, 18, 'font-weight="600"'); t(m, 66, `${p.name && p.name !== head ? p.name + ', ' : ''}${p.count} frames, ${+(p.count / fps).toFixed(2)} s`, 11, 'fill="#6b7780"'); if (p.count > PER * 2) t(w - m, 46, `${page + 1} / ${Math.ceil(p.count / PER / 2)}`, 12, 'text-anchor="end" fill="#6b7780"');
  for (let s = 0; s < halves; s++) {
    const x = m + s * (half + gap), from = page * 2 * PER + s * PER; if (from >= p.count) break; const n = Math.min(PER, p.count - from), H = n * rh;
    cols.forEach((c, i) => { const cx = x + left + i * cw; if (i % 2 === 0) o.push(`<rect x="${cx}" y="${top}" width="${cw}" height="${H}" fill="#eef4f3"/>`); t(cx + cw / 2, top - 8, c.name.length * 6 > cw ? c.name.slice(0, Math.max(2, Math.floor(cw / 6) - 1)) + '.' : c.name, 9.5, 'text-anchor="middle" font-weight="600"'); });
    for (let r = 0; r <= n; r++) { const f = from + r, y = top + r * rh, big = f % fps === 0, mid = f % 6 === 0; o.push(`<path d="M${x} ${y}H${x + half}" stroke="${big ? '#23303a' : mid ? '#7fa09c' : '#cfdcda'}" stroke-width="${big ? 1.3 : mid ? .9 : .6}"/>`); if (r < n && (f % 2 === 1 || !f)) t(x + left - 6, y + 9.8, `${f + 1}`, 8, 'text-anchor="end" fill="#6b7780"'); if (big && f && r < n) t(x, y + 10, `${f / fps}s`, 8.5, 'font-weight="700"'); }
    for (let i = 0; i <= cols.length; i++) o.push(`<path d="M${x + left + i * cw} ${top}V${top + H}" stroke="#7fa09c" stroke-width="${i % cols.length ? .7 : 1.2}"/>`);
    cols.forEach((c, i) => { const cx = x + left + (i + .5) * cw; for (let r = 0; r < n; r++) { const v = c.cells.get(from + r), y = top + r * rh; if (v === undefined) continue; if (v === HOLD) o.push(`<path d="M${cx} ${y}V${y + rh}" stroke="#23303a" stroke-width="1"/>`); else if (v === 'x') o.push(`<path d="M${cx - 3.5} ${y + 3}l7 7m0-7l-7 7" stroke="#b9474a" stroke-width="1.1" fill="none"/>`); else if (v === 'o' || v === '\u25cf') o.push(`<circle cx="${cx}" cy="${y + rh / 2}" r="3.4" fill="${v === 'o' ? 'none' : '#23303a'}" stroke="#23303a"/>`); else { const z = Math.min(10.5, cw / Math.max(1, v.length) * 1.7); t(cx, y + 10, z < 5 ? v.slice(0, Math.floor(cw / 5.2)) : v, Math.max(z, 7.5), 'text-anchor="middle" font-weight="600"'); } } });
  }
  o.push('</g>'); return { w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${o.join('')}</svg>` };
}
function sheets(parts: Part[], fps: number, head: string, facts: Opened['facts'], more: Opened['also'] = []): Opened {
  parts = parts.filter(p => p.cols.length && p.count > 0); if (!parts.length) throw new Error('This time sheet is empty'); const pages: Page[] = []; for (const p of parts) for (let i = 0; i < Math.ceil(p.count / PER / 2) && pages.length < 200; i++) pages.push(paper(p, fps, head, i));
  return { view: { kind: 'pages', pages }, facts, also: [{ name: 'Table', view: { kind: 'table', sheets: parts.map(sheet) } }, ...more] };
}
type J = Record<string, unknown>;
const list = (v: unknown): J[] => Array.isArray(v) ? v.filter((x): x is J => !!x && typeof x === 'object') : [];
export function xdts(b: Bytes): Opened {
  const src = decodeText(b), i = src.indexOf('{'); if (!/DigitalTimeSheet Save Data/.test(src.slice(0, 200)) || i < 0) throw new Error('This is not a digital time sheet'); let doc: J; try { doc = JSON.parse(src.slice(i)); } catch { throw new Error('This time sheet is cut short'); }
  const parts: Part[] = [], KIND: Record<number, string> = { 0: 'Cells', 3: 'Dialogue', 5: 'Camera' }, MARK: Record<string, string> = { SYMBOL_NULL_CELL: 'x', SYMBOL_HYPHEN: HOLD, SYMBOL_TICK_1: 'o', SYMBOL_TICK_2: '\u25cf' }; let cut = '', scene = '', title = '';
  for (const one of Array.isArray(doc.timeSheets) ? list(doc.timeSheets) : [doc]) { const h = (one.header ?? {}) as J; cut ||= String(h.cut ?? ''); scene ||= String(h.scene ?? ''); title ||= String(h.title ?? '');
    for (const t of list(one.timeTables)) { const count = Math.min(1e5, Math.max(0, Number(t.duration) || 0)), names = list(t.timeTableHeaders), cols: Col[] = [];
      for (const f of list(t.fields).sort((a, c) => (Number(a.fieldId) === 3 ? -1 : Number(a.fieldId)) - (Number(c.fieldId) === 3 ? -1 : Number(c.fieldId)))) { const id = Number(f.fieldId), named = names.find(n => Number(n.fieldId) === id)?.names as unknown[] | undefined;
        for (const k of list(f.tracks).sort((a, c) => Number(a.trackNo) - Number(c.trackNo)).slice(0, 100)) { const cells = new Map<number, string>(), marks = list(k.frames).map(x => { const v = list(x.data)[0]?.values; return [Number(x.frame) || 0, Array.isArray(v) ? v.join(' ') : ''] as [number, string]; }).sort((a, c) => a[0] - c[0]);
          marks.forEach(([at, v], n) => { const till = Math.min(count, marks[n + 1]?.[0] ?? count); if (at < 0 || at >= count) return; const s = MARK[v] ?? v; if (s) cells.set(at, s); if (s && s !== 'x') for (let q = at + 1; q < till; q++) cells.set(q, HOLD); }); const no = Number(k.trackNo) || 0; cols.push({ name: String(named?.[no] ?? `${KIND[id] ?? 'Track'} ${no + 1}`), cells }); } }
      parts.push({ name: String(t.name ?? ''), cols, count }); } }
  const head = [title, scene && `Scene ${scene}`, cut && `Cut ${cut}`].filter(Boolean).join(', ') || 'Time sheet', most = Math.max(0, ...parts.map(p => p.count)); return sheets(parts, 24, head, { Scene: scene || undefined, Cut: cut || undefined, Frames: most, Length: clock(most / 24) });
}
export function tnz(b: Bytes): Opened {
  const src = decodeText(b); if (!/<tnz[\s>]/.test(src.slice(0, 4000))) throw new Error('This is not a Toonz scene'); const top = Xml.parse(src).find('tnz')!, fps = Number(top.find('frameRate')?.text ?? top.find('rate')?.text) || 24, names = new Map<string, string>(), files: Cell[][] = [['Level', 'File']];
  const own = (x: Xml) => x.kids.filter((k): k is string => typeof k === 'string').join(' ').trim().replace(/^"|"$/g, ''), KIND = /^(level|childLevel|soundLevel|paletteLevel|subLevel|zeraryLevel)$/;
  const look = (x: Xml, d: number) => { for (const k of x.nodes) { if (KIND.test(k.tag) && k.attr.id) { const p = k.one('path'), n = k.tag === 'childLevel' ? 'Sub scene' : own(k); if ((n || p) && !names.has(k.attr.id)) { names.set(k.attr.id, n || k.tag); if (p) files.push([n, p.text.trim().replace(/^"|"$/g, '')]); } } if (d < 60) look(k, d + 1); } }; look(top, 0);
  const parts: Part[] = [], one = (x: Xml, name: string) => { const cols: Col[] = []; let count = 0; for (const c of x.one('columns')?.nodes ?? []) { const cells = new Map<number, string>(); let label = ''; for (const e of c.one('cells')?.of('cell') ?? []) { const lv = e.nodes[0], mid = e.kids.findIndex(k => typeof k !== 'string'), text = (from: number, to: number) => e.kids.slice(from, to).filter((k): k is string => typeof k === 'string').join(' ').trim().split(/\s+/).map(s => s.replace(/"/g, '')), a = text(0, mid < 0 ? e.kids.length : mid), z = mid < 0 ? [] : text(mid + 1, e.kids.length), row = Math.max(0, Number(a[0]) || 0), many = Math.min(1e5, Number(a[1]) || 1), step = Number(z[1]) || 0; label ||= (lv && (names.get(lv.attr.id) ?? own(lv))) || ''; for (let i = 0; i < many; i++) cells.set(row + i, i && !step ? HOLD : /^-?\d+$/.test(z[0] ?? '') ? `${+z[0] + i * step}` : z[0] ?? a[2] ?? ''); count = Math.max(count, row + many); } if (cells.size) cols.push({ name: label || c.tag.replace(/Column$/, ''), cells }); } if (cols.length) parts.push({ name, cols, count: Math.min(count, 1e5) }); };
  const go = (x: Xml, name: string, d: number) => { for (const k of x.nodes) { if (k.tag === 'xsheet') one(k, name); if (d < 60) go(k, k.tag === 'childLevel' ? 'Sub scene' : name, d + 1); } }; go(top, 'Scene', 0); parts.sort((a, c) => +(a.name !== 'Scene') - +(c.name !== 'Scene'));
  const most = Math.max(0, ...parts.filter(p => p.name === 'Scene').map(p => p.count)), out = sheets(parts, Math.round(fps), 'Scene', { Frames: most || undefined, Length: most ? clock(most / fps) : undefined, 'Frames a second': +fps.toFixed(2), Levels: files.length - 1 || undefined, 'Made with': top.one('generator')?.text.trim().replace(/"/g, '') || undefined }); if (files.length > 1) out.also!.push({ name: 'Levels', view: { kind: 'table', sheets: [{ name: 'Levels', rows: files, header: true }] } }); return out;
}
