import { Reader, ascii, decodeText } from '../../core/bytes.ts';
import type { Bytes, Input, Mesh, Opened } from '../../core/types.ts';
import { Floats, Ints, Scan, ball, count, extent, mm, picture, polygon } from './geo.ts';
import { lzma } from './lzma.ts';

type RGB = [number, number, number];
const facts = (meshes: Mesh[], unit = false) => { const t = count(meshes), pts = meshes.reduce((a, m) => a + m.positions.length / 3, 0), e = extent(meshes); return { ...(t ? { Triangles: t } : { Points: pts }), Size: unit ? mm(e.size) : undefined }; };
const some = (l: Mesh[]) => { const m = l.filter(x => x.positions.length >= (x.mode === 'points' ? 3 : x.mode === 'lines' ? 6 : 9)); if (!m.length) throw new Error('This model has no shape in it.'); return m; };

/* STL */
export function stl(b: Bytes): Opened {
  const n = b.length >= 84 ? new Reader(b).seek(80).u32() : 0, fits = n > 0 && 84 + n * 50 <= b.length;
  if (fits && (84 + n * 50 === b.length || !/^\s*solid[\s\S]*facet/i.test(ascii(b, 0, Math.min(b.length, 2048)))) || !/^\s*(solid|facet)/i.test(ascii(b, 0, Math.min(512, b.length)))) {
    const T = Math.min(n, Math.floor((b.length - 84) / 50)); if (T < 1) throw new Error('This file does not hold a model.'); if (T < n && T < n * .02) throw new Error('This model is cut short.');
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength), p = new Float32Array(T * 9), head = ascii(b, 0, 80), at = head.indexOf('COLOR='), whole: RGB | null = at >= 0 ? [b[at + 6] / 255, b[at + 7] / 255, b[at + 8] / 255] : null; let marked = 0, bad = 0;
    for (let i = 0; i < T; i++) { const o = 84 + i * 50 + 12; for (let k = 0; k < 9; k++) { const x = v.getFloat32(o + k * 4, true); p[i * 9 + k] = x; if (!Number.isFinite(x)) bad++; } const c = v.getUint16(o + 36, true); if (whole ? !(c & 0x8000) : c & 0x8000) marked++; }
    if (bad > T) throw new Error('This model is damaged.'); if (bad) for (let i = 0; i < T; i++) for (let k = 0; k < 9; k++) if (!Number.isFinite(p[i * 9 + k])) { p.fill(0, i * 9, i * 9 + 9); break; }
    // Two programs put 15 bits of colour in the spare bytes, with red at opposite ends.
    let colors: Float32Array | undefined; if (marked) { colors = new Float32Array(T * 9).fill(.78); for (let i = 0; i < T; i++) { const c = v.getUint16(84 + i * 50 + 48, true), own = whole ? !(c & 0x8000) : c & 0x8000, lo = (c & 31) / 31, mid = (c >> 5 & 31) / 31, hi = (c >> 10 & 31) / 31, q = own ? whole ? [lo, mid, hi] : [hi, mid, lo] : whole; if (q) for (let k = 0; k < 9; k++) colors[i * 9 + k] = q[k % 3]; } }
    const meshes: Mesh[] = [{ positions: p, colors, color: !colors && whole ? whole : undefined }]; return { view: { kind: 'mesh', up: 'z', meshes }, facts: facts(meshes, true) };
  }
  const s = new Scan(b), meshes: Mesh[] = []; let p = new Floats(), name = ''; const flush = () => { if (p.n >= 9) { const a = p.done(); meshes.push({ name, positions: a.subarray(0, a.length - a.length % 9) }); } p = new Floats(); };
  while (!s.end) { const w = s.word().toLowerCase(); if (w === 'vertex') p.add(s.num(), s.num(), s.num()); else if (w === 'solid') { flush(); name = s.rest(); } s.next(); } flush();
  const m = some(meshes); return { view: { kind: 'mesh', up: 'z', meshes: m }, facts: facts(m, true) };
}

/* OBJ and its materials */
interface Mat { color?: RGB; opacity?: number; metal?: number; rough?: number; map?: string }
export function materials(text: string) {
  const all = new Map<string, Mat>(); let m: Mat | null = null;
  for (const raw of text.split(/\r?\n|\r/)) {
    const line = raw.trim(), i = line.search(/\s/); if (i < 0 || line[0] === '#') continue; const k = line.slice(0, i).toLowerCase(), rest = line.slice(i).trim(), n = rest.split(/\s+/).map(Number);
    if (k === 'newmtl') all.set(rest, m = {}); else if (!m) continue;
    else if (k === 'kd' && n.slice(0, 3).every(Number.isFinite)) m.color = [n[0], n[1] ?? n[0], n[2] ?? n[0]]; else if (k === 'd' && Number.isFinite(n[n.length - 1])) m.opacity = n[n.length - 1]; else if (k === 'tr' && Number.isFinite(n[0])) m.opacity ??= 1 - n[0];
    else if (k === 'pm') m.metal = n[0]; else if (k === 'pr') m.rough = n[0]; else if (k === 'ns' && Number.isFinite(n[0])) m.rough ??= Math.min(.95, Math.max(.12, Math.sqrt(2 / (n[0] + 2)) + .08));
    else if (k === 'map_kd' || k === 'map_ka' && !m.map) m.map = rest.replace(/^(-(blendu|blendv|cc|clamp|imfchan|type|bm|boost|texres) \S+\s+|-mm \S+ \S+\s+|-[ost]( -?[\d.]+){1,3}\s+)+/i, '').replace(/^"|"$/g, '');
  }
  for (const v of all.values()) if (v.opacity !== undefined && v.opacity <= 0) v.opacity = 1;   // written by mistake far more often than meant
  return all;
}
/** Paths in these files come from someone else's disk: try the path, then only the name. */
async function near(input: Input, path: string) { const p = path.replace(/\\/g, '/').replace(/^\.\//, ''), tail = p.split('/').pop()!; for (const q of new Set([p, tail, tail.toLowerCase(), `textures/${tail}`])) { if (!q || /^([a-z]+:|\/)/i.test(q)) continue; const b = await input.sibling(q).catch(() => null); if (b?.length) return b; } return null; }
async function dress(input: Input, m: Mat | undefined, cache: Map<string, ReturnType<typeof picture>>): Promise<Partial<Mesh>> {
  if (!m) return {}; let texture; if (m.map) { if (!cache.has(m.map)) { const b = await near(input, m.map); cache.set(m.map, b ? picture(b, m.map) : undefined); } texture = cache.get(m.map); }
  const black = texture && m.color && Math.max(...m.color) < .02; return { color: black ? [1, 1, 1] : m.color, opacity: m.opacity, metal: m.metal, rough: m.rough, texture };
}

export async function obj(input: Input): Promise<Opened> {
  const s = new Scan(input.bytes), v = new Floats(1 << 16), vt = new Floats(), vn = new Floats(), vc = new Floats(), libs: string[] = []; let tinted = false, lines = 0;
  interface Bucket { name: string; at: Ints; t: Ints; n: Ints; ht: boolean; hn: boolean } const buckets = new Map<string, Bucket>(), wires = new Ints(), dots: number[] = []; let cur: Bucket | null = null, mat = '';
  const face: number[][] = [], ix = (i: number, n: number) => i > 0 ? i - 1 : i < 0 ? n + i : -1;
  while (!s.end) {
    const w = s.word(); lines++;
    if (w === 'v') { v.add(s.num(), s.num(), s.num()); if (!s.stop) { const a = s.num(); if (!s.stop) { const g = s.num(), b = s.num(); tinted = true; while (vc.n < v.n - 3) vc.add(1, 1, 1); vc.add(a, g, b); } } }
    else if (w === 'vt') vt.two(s.num(), s.stop ? 0 : s.num()); else if (w === 'vn') vn.add(s.num(), s.num(), s.num());
    else if (w === 'f' || w === 'l' || w === 'p' || w === 'fo') {
      face.length = 0; while (!s.stop && face.length < 100000) { const c = [0, 0, 0]; for (let k = 0; k < 3; k++) { const q = s.b[s.p]; if (q !== 47) c[k] = s.num() | 0; if (s.b[s.p] !== 47) break; s.p++; if (s.b[s.p] <= 32) break; } face.push([ix(c[0], v.n / 3), ix(c[1], vt.n / 2), ix(c[2], vn.n / 3)]); }
      const ok = face.filter(c => c[0] >= 0 && c[0] < v.n / 3); if (w === 'p') { for (const c of ok) dots.push(c[0]); } else if (w === 'l') { for (let i = 0; i + 1 < ok.length; i++) { wires.add(ok[i][0], ok[i + 1][0], 0); } }
      else if (ok.length > 2) {
        if (!cur) { cur = buckets.get(mat) ?? { name: mat, at: new Ints(), t: new Ints(), n: new Ints(), ht: true, hn: true }; buckets.set(mat, cur); } const q = cur;
        for (const c of ok) { if (c[1] < 0 || c[1] >= vt.n / 2) q.ht = false; if (c[2] < 0 || c[2] >= vn.n / 3) q.hn = false; }
        polygon(ok.length, i => { const o = ok[i][0] * 3; return [v.a[o], v.a[o + 1], v.a[o + 2]]; }, (a, b, c) => { q.at.add(ok[a][0], ok[b][0], ok[c][0]); q.t.add(ok[a][1], ok[b][1], ok[c][1]); q.n.add(ok[a][2], ok[b][2], ok[c][2]); });
      }
    } else if (w === 'usemtl') { mat = s.rest(); cur = null; } else if (w === 'mtllib') libs.push(s.rest());
    s.next();
  }
  if (!v.n) throw new Error('This file does not hold a model.');
  const mats = new Map<string, Mat>(); for (const l of libs) { const b = await near(input, l) ?? (l.includes(' ') ? await near(input, l.split(/\s+/)[0]) : null); if (b) for (const [k, m] of materials(decodeText(b))) mats.set(k, m); }
  if (libs.length && !mats.size) { const b = await input.sibling(input.name.replace(/\.[^.]*$/, '.mtl')).catch(() => null); if (b) for (const [k, m] of materials(decodeText(b))) mats.set(k, m); }
  const meshes: Mesh[] = [], pics = new Map(), pos = v.done(); if (tinted) while (vc.n < v.n) vc.add(1, 1, 1); let cs = 1; if (tinted) for (let i = 0; i < vc.n; i++) if (vc.a[i] > 1.5) { cs = 255; break; }
  for (const q of buckets.values()) {
    const at = q.at.done(), n = at.length, m: Mesh = { name: q.name, positions: pos, ...await dress(input, mats.get(q.name), pics) };
    // Points that only one material uses are kept once; corners with their own normal or picture position are written out.
    if (!q.hn && !(q.ht && m.texture)) { const id = new Int32Array(pos.length / 3).fill(-1), used = new Uint32Array(Math.min(n, id.length)); let k = 0; for (let i = 0; i < n; i++) { const a = at[i]; if (id[a] < 0) { used[k] = a; id[a] = k++; } at[i] = id[a]; } const p = new Float32Array(k * 3), c = tinted ? new Float32Array(k * 3) : undefined; for (let i = 0; i < k; i++) for (let j = 0; j < 3; j++) { p[i * 3 + j] = pos[used[i] * 3 + j]; if (c) c[i * 3 + j] = vc.a[used[i] * 3 + j] / cs; } m.positions = p; m.indices = at; m.colors = c; }
    else {
      const p = new Float32Array(n * 3), t = q.ht && m.texture ? new Float32Array(n * 2) : undefined, nn = q.hn ? new Float32Array(n * 3) : undefined, c = tinted ? new Float32Array(n * 3) : undefined;
      for (let i = 0; i < n; i++) { const a = at[i] * 3; for (let j = 0; j < 3; j++) { p[i * 3 + j] = pos[a + j]; if (c) c[i * 3 + j] = vc.a[a + j] / cs; if (nn) nn[i * 3 + j] = vn.a[q.n.a[i] * 3 + j]; } if (t) { t[i * 2] = vt.a[q.t.a[i] * 2]; t[i * 2 + 1] = 1 - vt.a[q.t.a[i] * 2 + 1]; } }
      m.positions = p; m.uvs = t; m.normals = nn; m.colors = c;
    }
    if (m.colors && !m.texture) m.color = undefined; meshes.push(m);
  }
  if (wires.n) { const l = new Uint32Array(wires.n / 3 * 2); for (let i = 0; i < l.length / 2; i++) { l[i * 2] = wires.a[i * 3]; l[i * 2 + 1] = wires.a[i * 3 + 1]; } meshes.push({ positions: pos, indices: l, mode: 'lines', size: 1.5 }); }
  if (!meshes.length) meshes.push({ positions: dots.length ? Float32Array.from(dots.flatMap(i => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]])) : pos, colors: tinted && !dots.length ? vc.done().map(x => x / cs) : undefined, mode: 'points' });
  const m = some(meshes), lost = [...new Set([...mats.values()].filter(x => x.map && !pics.get(x.map) && [...buckets.keys()].some(k => mats.get(k) === x)).map(x => x.map!.split(/[\\/]/).pop()!))];
  return { view: { kind: 'mesh', meshes: m }, facts: { ...facts(m), Materials: mats.size || undefined, 'Not found': [...libs.length && !mats.size ? libs : [], ...lost].slice(0, 4).join(', ') || undefined } };
}

/** A material file on its own is a row of balls that wear them. */
export async function mtl(input: Input): Promise<Opened> {
  const all = [...materials(decodeText(input.bytes))].slice(0, 400); if (!all.length) throw new Error('This file has no materials in it.');
  const g = ball(1, 32), cols = Math.ceil(Math.sqrt(all.length * 1.6)), pics = new Map(), U = 65, seg = 64, p = new Floats(), t = new Floats(), ix = new Ints();
  for (let j = 0; j <= 32; j++) for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, b = j / 32 * Math.PI, r = Math.sin(b); p.add(-Math.sin(a) * r, Math.cos(b), -Math.cos(a) * r); t.two(i / seg * 2, j / 32); if (j < 32 && i < seg) { const k = j * U + i; ix.add(k, k + U, k + U + 1); ix.add(k, k + U + 1, k + 1); } }
  const pp = p.done(), tt = t.done(), ii = ix.done(), meshes: Mesh[] = [], rows = Math.ceil(all.length / cols);
  for (let i = 0; i < all.length; i++) { const d = await dress(input, all[i][1], pics), row = Math.floor(i / cols), inRow = row === rows - 1 ? all.length - row * cols : cols, matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, (i % cols - (inRow - 1) / 2) * 2.4, -row * 2.4, 0, 1]; meshes.push(d.texture ? { name: all[i][0], positions: pp, normals: pp, uvs: tt, indices: ii, matrix, ...d } : { name: all[i][0], positions: g.positions, normals: g.positions, indices: g.indices, matrix, ...d }); }
  return { view: { kind: 'mesh', meshes }, facts: { Materials: all.length, Names: all.slice(0, 6).map(a => a[0]).join(', ') }, also: [{ name: 'Text', view: { kind: 'text', text: decodeText(input.bytes) } }] };
}

/* PLY */
const SIZE: Record<string, number> = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
export async function ply(input: Input): Promise<Opened> {
  const b = input.bytes, s = new Scan(b), els: { name: string; n: number; props: { name: string; type: string; list?: string }[] }[] = []; let form = '', pic = '', said = '';
  if (s.word() !== 'ply') throw new Error('This file does not hold a model.'); s.next();
  for (let i = 0; ; i++) { if (s.end || i > 5000) throw new Error('This model is cut short.'); const w = s.word(); if (w === 'end_header') break; if (w === 'format') form = s.word(); else if (w === 'comment' || w === 'obj_info') { const r = s.rest(), m = /^TextureFile\s+(.+)/i.exec(r); if (m) pic ||= m[1].trim(); else said += r + '\n'; } else if (w === 'element') els.push({ name: s.word(), n: s.num(), props: [] }); else if (w === 'property') { const t = s.word(); if (t === 'list') { const list = s.word(), type = s.word(); els.at(-1)?.props.push({ list, type, name: s.word() }); } else els.at(-1)?.props.push({ type: t, name: s.word() }); } s.next(); }
  s.next(); let at = s.p; const text = form === 'ascii', le = form !== 'binary_big_endian', dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const read = (t: string): number => { if (text) { if (s.end) throw new RangeError(); s.space(); return s.num(); } const o = at; at += SIZE[t] ?? 1; switch (t) { case 'float': case 'float32': return dv.getFloat32(o, le); case 'uchar': case 'uint8': return dv.getUint8(o); case 'int': case 'int32': return dv.getInt32(o, le); case 'uint': case 'uint32': return dv.getUint32(o, le); case 'double': case 'float64': return dv.getFloat64(o, le); case 'short': case 'int16': return dv.getInt16(o, le); case 'ushort': case 'uint16': return dv.getUint16(o, le); default: return dv.getInt8(o); } };
  let V = 0, pos = new Float32Array(), nor: Float32Array | undefined, col: Float32Array | undefined, uv: Float32Array | undefined, cut = false; const ix = new Ints(), fc = new Floats(), fuv = new Floats(), edges: number[] = [];
  try {
    for (const e of els) {
      if (!(e.n >= 0)) break; const least = text ? 2 * e.props.length : e.props.reduce((a, p) => a + (SIZE[p.list ?? p.type] ?? 1), 0); if (e.n * least > (b.length - (text ? s.p : at)) + least * 2) { cut = true; e.n = Math.floor((b.length - (text ? s.p : at)) / Math.max(1, least)); }
      const find = (...n: string[]) => e.props.findIndex(p => n.includes(p.name.toLowerCase()) && !p.list), full = (i: number) => { const t = e.props[i]?.type; return /uchar|uint8/.test(t) ? 255 : /ushort|uint16/.test(t) ? 65535 : 1; };
      const r = find('red', 'diffuse_red', 'r'), g = find('green', 'diffuse_green', 'g'), bl = find('blue', 'diffuse_blue', 'b'), hue = r >= 0 && g >= 0 && bl >= 0, k = 1 / full(r), row = new Float64Array(e.props.length);
      if (e.name === 'vertex') {
        const x = find('x'), y = find('y'), z = find('z'), nx = find('nx'), ny = find('ny'), nz = find('nz'), u = find('u', 's', 'texture_u', 'texture_s'), w = find('v', 't', 'texture_v', 'texture_t'), grey = hue ? -1 : find('intensity', 'scalar_intensity', 'quality'); if (x < 0 || y < 0) throw new Error('This model has no points in it.');
        pos = new Float32Array(e.n * 3); if (nx >= 0 && nz >= 0) nor = new Float32Array(e.n * 3); if (hue || grey >= 0) col = new Float32Array(e.n * 3); if (u >= 0 && w >= 0) uv = new Float32Array(e.n * 2); let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < e.n; i++) {
          for (let j = 0; j < e.props.length; j++) { const p = e.props[j]; if (p.list) { let c = read(p.list); while (c-- > 0) read(p.type); } else row[j] = read(p.type); }
          pos[i * 3] = row[x]; pos[i * 3 + 1] = row[y]; pos[i * 3 + 2] = z < 0 ? 0 : row[z]; if (nor) { nor[i * 3] = row[nx]; nor[i * 3 + 1] = row[ny]; nor[i * 3 + 2] = row[nz]; } if (hue) { col![i * 3] = row[r] * k; col![i * 3 + 1] = row[g] * k; col![i * 3 + 2] = row[bl] * k; } else if (grey >= 0) { const q = row[grey]; col![i * 3] = q; if (q < lo) lo = q; if (q > hi) hi = q; } if (uv) { uv[i * 2] = row[u]; uv[i * 2 + 1] = 1 - row[w]; } V = i + 1;
        }
        if (grey >= 0 && col) for (let i = 0; i < V; i++) { const q = .15 + .8 * (hi > lo ? (col[i * 3] - lo) / (hi - lo) : 1); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = q; }
      } else if (e.name === 'face' || e.name === 'tristrips') {
        const strip = e.name === 'tristrips', f: number[] = [], tc: number[] = [], pt = [0, 0, 0];
        for (let i = 0; i < e.n; i++) {
          f.length = tc.length = 0; for (let j = 0; j < e.props.length; j++) { const p = e.props[j]; if (!p.list) { row[j] = read(p.type); continue; } const c = read(p.list); if (!(c >= 0) || c > (b.length - (text ? s.p : at))) throw new RangeError(); const to = /^vert(ex|ices)?_ind/.test(p.name) ? f : p.name === 'texcoord' ? tc : null; for (let q = 0; q < c; q++) { const x = read(p.type); to?.push(x); } }
          const tri = (a: number, q: number, c: number, i0 = -1, i1 = -1, i2 = -1) => { if (!(a < V && q < V && c < V && a >= 0 && q >= 0 && c >= 0)) return; ix.add(a, q, c); if (hue) for (let z = 0; z < 3; z++) fc.add(row[r] * k, row[g] * k, row[bl] * k); if (tc.length === f.length * 2 && i0 >= 0) for (const z of [i0, i1, i2]) fuv.two(tc[z * 2], 1 - tc[z * 2 + 1]); };
          if (strip) { let a = -1, q = -1, odd = false; for (const c of f) { if (c < 0) { a = q = -1; odd = false; continue; } if (a >= 0) { odd ? tri(q, a, c) : tri(a, q, c); odd = !odd; } a = q; q = c; } }
          else if (f.length === 3) tri(f[0], f[1], f[2], 0, 1, 2); else if (f.length > 3) polygon(f.length, z => { const o = f[z] * 3; pt[0] = pos[o]; pt[1] = pos[o + 1]; pt[2] = pos[o + 2]; return pt; }, (x, y, z) => tri(f[x], f[y], f[z], x, y, z));
        }
      } else { const a = e.name === 'edge' ? find('vertex1') : -1, q = find('vertex2'); for (let i = 0; i < e.n; i++) { for (let j = 0; j < e.props.length; j++) { const p = e.props[j]; if (p.list) { let c = read(p.list); if (c > b.length) throw new RangeError(); while (c-- > 0) read(p.type); } else row[j] = read(p.type); } if (a >= 0 && q >= 0 && row[a] < V && row[q] < V && row[a] >= 0 && row[q] >= 0) edges.push(row[a], row[q]); } }
    }
  } catch (e) { if (!(e instanceof RangeError)) throw e; cut = true; }
  if (V * 3 < pos.length) { pos = pos.slice(0, V * 3); col = col?.slice(0, V * 3); nor = nor?.slice(0, V * 3); uv = uv?.slice(0, V * 2); } if (nor && !nor.some(x => x !== 0)) nor = undefined;
  let m: Mesh; const indices = ix.done(), spread = (a: Float32Array, k: number) => { const o = new Float32Array(indices.length * k); for (let i = 0; i < indices.length; i++) for (let j = 0; j < k; j++) o[i * k + j] = a[indices[i] * k + j]; return o; };
  const photo = pic && (uv || fuv.n) ? await near(input, pic) : null, texture = photo ? picture(photo, pic) : undefined;
  if (indices.length) { const own = fc.n === indices.length * 3 && !col, cut2 = texture && fuv.n === indices.length * 2; m = own || cut2 ? { positions: spread(pos, 3), normals: nor && spread(nor, 3), colors: texture ? undefined : own ? fc.done() : col && spread(col, 3), uvs: cut2 ? fuv.done() : uv && spread(uv, 2), texture } : { positions: pos, indices, normals: nor, colors: texture ? undefined : col, uvs: uv, texture }; }
  else m = edges.length ? { positions: pos, indices: Uint32Array.from(edges), colors: col, mode: 'lines', size: 1.5 } : { positions: pos, colors: col, mode: 'points' };
  const l = some([m]); return { view: { kind: 'mesh', meshes: l, up: /blender/i.test(said) ? 'z' : 'y' }, facts: { ...facts(l), Note: cut ? 'The end of the file is missing' : undefined, 'Not found': pic && !photo ? pic : undefined } };
}

/* OFF */
export function off(b: Bytes): Opened {
  const s = new Scan(b).space(), from = s.p, tag = s.word(), h = /^(ST)?(C)?(N)?(4)?(n)?OFF(?=\d*$)/.exec(tag); if (!h && !/^\d+$/.test(tag)) throw new Error('This file does not hold a model.'); if (!h) s.p = from; else if (h[0].length < tag.length) s.p -= tag.length - h[0].length; if (h?.[4] || h?.[5]) throw new Error('This model has more than three dimensions.');
  const bin = h && /^\s*BINARY/.test(ascii(b, s.p, Math.min(24, b.length - s.p))); let V: number, F: number; const r = new Reader(b, false); if (bin) { s.next(); r.seek(s.p); V = r.u32(); F = r.u32(); r.u32(); } else { s.space(); V = s.num(); F = s.num(); if (!s.stop) s.num(); s.next(); }
  if (!(V > 0 && F >= 0) || V * (bin ? 12 : 4) > b.length || F > b.length) throw new Error('This model is cut short.');
  const p = new Float32Array(V * 3), c = new Float32Array(V * 3), ix = new Ints(), fc = new Floats(); let tint = false, face = false, max = 0; const row: number[] = [];
  for (let i = 0; i < V; i++) { row.length = 0; if (bin) { for (let k = 0; k < 3; k++) row.push(r.f32()); if (h![3]) r.skip(12); if (h![2]) for (let k = 0; k < 4; k++) row.push(r.f32()); if (h![1]) r.skip(8); } else { s.space(); while (!s.stop && row.length < 16) row.push(s.num()); s.next(); if (h?.[3]) row.splice(3, 3); if (h?.[1]) row.length -= 2; }
    p.set(row.slice(0, 3), i * 3); if (row.length >= 6 && (h?.[2] || row.length <= 7)) { tint = true; for (let k = 0; k < 3; k++) { c[i * 3 + k] = row[3 + k]; if (row[3 + k] > max) max = row[3 + k]; } } }
  if (max > 1) for (let i = 0; i < c.length; i++) c[i] /= 255;
  for (let i = 0; i < F && !(bin ? r.end : s.end); i++) {
    if (bin) { const n = r.u32(); if (n > r.left / 4) throw new Error('This model is damaged.'); row.length = 0; for (let k = 0; k < n; k++) row.push(r.u32()); const m = r.u32(); if (m > 4) throw new Error('This model is damaged.'); for (let k = 0; k < m; k++) row.push(r.f32()); row.unshift(n); } else { s.space(); row.length = 0; while (!s.stop && row.length < 1e5) row.push(s.num()); s.next(); }
    const n = row[0], q = row.slice(n + 1), f = row.slice(1, n + 1); if (!(n > 2) || f.length < n || f.some(x => !(x >= 0 && x < V))) continue; let k: number[] = [.8, .8, .8]; if (q.length >= 3) { face = true; const d = q.some(x => x > 1) ? 255 : 1; k = q.slice(0, 3).map(x => x / d); }
    polygon(n, z => p.subarray(f[z] * 3, f[z] * 3 + 3), (x, y, z) => { ix.add(f[x], f[y], f[z]); for (let j = 0; j < 3; j++) fc.add(k[0], k[1], k[2]); });
  }
  const indices = ix.done(); let m: Mesh = { positions: p, indices, colors: tint ? c : undefined }; if (!indices.length) m = { positions: p, colors: m.colors, mode: 'points' }; else if (face && !tint) { const q = new Float32Array(indices.length * 3); for (let i = 0; i < indices.length; i++) for (let j = 0; j < 3; j++) q[i * 3 + j] = p[indices[i] * 3 + j]; m = { positions: q, colors: fc.done() }; }
  const l = some([m]); return { view: { kind: 'mesh', meshes: l }, facts: facts(l) };
}

/* GTS: triangles made of edges made of points */
export function gts(b: Bytes): Opened {
  const s = new Scan(b), line = () => { s.space(); const n = [s.num(), s.num(), s.stop ? 0 : s.num()]; s.next(); return n; }, [V, E, F] = line(); if (!(V > 2 && E > 2 && F > 0) || (V + E + F) * 4 > b.length) throw new Error('This file does not hold a surface.');
  const p = new Float32Array(V * 3), e = new Uint32Array(E * 2), ix = new Ints(); for (let i = 0; i < V; i++) p.set(line(), i * 3); for (let i = 0; i < E; i++) { const [a, c] = line(); if (!(a >= 1 && a <= V && c >= 1 && c <= V)) throw new Error('This surface is damaged.'); e[i * 2] = a - 1; e[i * 2 + 1] = c - 1; }
  for (let i = 0; i < F && !s.end; i++) { const [x, y, z] = line().map(q => q - 1); if (!(x >= 0 && y >= 0 && z >= 0 && x < E && y < E && z < E)) continue; const [a, c] = [e[x * 2], e[x * 2 + 1]], [d, f] = [e[y * 2], e[y * 2 + 1]]; if (c === d || c === f) ix.add(a, c, c === d ? f : d); else ix.add(c, a, a === d ? f : d); }
  const l = some([{ positions: p, indices: ix.done() }]); return { view: { kind: 'mesh', meshes: l, up: 'z' }, facts: facts(l) };
}

/* OpenCTM */
export function ctm(b: Bytes): Opened {
  const r = new Reader(b); if (r.str(4) !== 'OCTM') throw new Error('This file does not hold a model.'); r.u32(); const way = r.str(4), V = r.u32(), T = r.u32(); r.u32(); r.u32(); r.u32(); const str = () => r.text(r.u32()), note = str(); if (!V || !T || V > 2e8 || T > 2e8) throw new Error('This model is damaged.');
  const packed = (n: number, k: number, sign: boolean) => { const size = r.u32(), props = r.bytes(5), a = lzma(r.bytes(size), props, n * k * 4), o = new Int32Array(n * k), N = n * k; for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) { const q = i + j * n, v = a[q] << 24 | a[q + N] << 16 | a[q + 2 * N] << 8 | a[q + 3 * N]; o[i * k + j] = sign ? v & 1 ? -(v + 1 >>> 1) : v >>> 1 : v; } return o; };
  const plain = way.startsWith('RAW'), two = way.startsWith('MG2'), floats = (n: number, k: number) => { if (plain) { const o = new Float32Array(n * k); if (o.length * 4 > r.left) throw new Error('This model is cut short.'); for (let i = 0; i < o.length; i++) o[i] = r.f32(); return o; } return new Float32Array(packed(n, k, false).buffer); };
  let positions = new Float32Array(), indices = new Uint32Array(), colors: Float32Array | undefined, normals: Float32Array | undefined, vp = 1; const lo = [0, 0, 0], cell = [1, 1, 1], div = [1, 1, 1]; let raw = new Int32Array();
  while (r.left >= 8) {
    const tag = r.str(4);
    if (tag === 'MG2H') { vp = r.f32(); r.f32(); for (let i = 0; i < 3; i++) lo[i] = r.f32(); const hi = [r.f32(), r.f32(), r.f32()]; for (let i = 0; i < 3; i++) { div[i] = r.u32(); cell[i] = (hi[i] - lo[i]) / (div[i] || 1); } }
    else if (tag === 'INDX') { indices = plain ? new Uint32Array(floats(T * 3, 1).buffer) : new Uint32Array(packed(T, 3, false).buffer); if (!plain) for (let i = 0; i < T; i++) { const o = i * 3, same = i > 0 && (indices[o] += indices[o - 3], indices[o] === indices[o - 3]); indices[o + 2] += indices[o]; indices[o + 1] += same ? indices[o - 2] : indices[o]; } }
    else if (tag === 'VERT') { if (two) raw = packed(V, 3, false); else positions = plain ? floats(V, 3) : floats(V * 3, 1); }
    else if (tag === 'GIDX') { const g = packed(V, 1, false); positions = new Float32Array(V * 3); let last = -1, dx = 0; for (let i = 0; i < V; i++) { if (i) g[i] += g[i - 1]; const q = g[i], z = Math.floor(q / (div[0] * div[1])), y = Math.floor((q - z * div[0] * div[1]) / div[0]), x = q - z * div[0] * div[1] - y * div[0]; const d = raw[i * 3] + (q === last ? dx : 0); positions[i * 3] = vp * d + lo[0] + x * cell[0]; positions[i * 3 + 1] = vp * raw[i * 3 + 1] + lo[1] + y * cell[1]; positions[i * 3 + 2] = vp * raw[i * 3 + 2] + lo[2] + z * cell[2]; last = q; dx = d; } }
    else if (tag === 'NORM') { if (two) packed(V, 3, false); else normals = floats(V, 3); }
    else if (tag === 'TEXC') { str(); str(); if (two) { r.f32(); packed(V, 2, true); } else floats(V, 2); }
    else if (tag === 'ATTR') { const name = str(); let a: Float32Array; if (two) { const k = r.f32(), q = packed(V, 4, true); a = new Float32Array(V * 4); for (let i = 0; i < V * 4; i++) { if (i > 3) q[i] += q[i - 4]; a[i] = q[i] * k; } } else a = floats(V, 4); if (/colou?r/i.test(name)) { colors = new Float32Array(V * 3); for (let i = 0; i < V; i++) for (let k = 0; k < 3; k++) colors[i * 3 + k] = a[i * 4 + k]; } }
    else break;
  }
  const l = some([{ positions, indices, colors, normals }]); return { view: { kind: 'mesh', meshes: l }, facts: { ...facts(l), Comment: note.slice(0, 80) || undefined } };
}
