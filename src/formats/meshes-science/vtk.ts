// The Visualization Toolkit: its old plain files, its XML files and its HDF5 files. Written from the published description of the formats.
import { decodeText, Reader, Xml } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { lz4, ready, zlib } from '../arrays/codecs.ts';
import { nums, plain } from '../arrays/model.ts';
import { fail, Grid, Scan, xyz, type Field, type Nums } from './grid.ts';
import { box, show, type Look } from './show.ts';
import { Store } from './store.ts';

const TYPE: Record<string, string> = { char: 'i1', signed_char: 'i1', unsigned_char: 'u1', bit: 'u1', short: 'i2', unsigned_short: 'u2', int: 'i4', unsigned_int: 'u4', long: 'i8', unsigned_long: 'u8', vtkidtype: 'i4', vtktypeint64: 'i8', vtktypeint32: 'i4', vtktypeuint64: 'u8', vtktypeuint32: 'u4', float: 'f4', double: 'f8', int8: 'i1', uint8: 'u1', int16: 'i2', uint16: 'u2', int32: 'i4', uint32: 'u4', int64: 'i8', uint64: 'u8', float32: 'f4', float64: 'f8' };
export interface Piece { grid: Grid; image?: { dims: number[]; spacing: number[] } }

/** A block of points in rows. Of a solid block only the outside is kept, with the numbers of the cells it belongs to. */
export function block(g: Grid, dims: number[], cd: Field[]) {
  const [nx, ny, nz] = dims.map(d => Math.max(1, d)), at = (i: number, j: number, k: number) => (k * ny + j) * nx + i, cx = Math.max(1, nx - 1), cy = Math.max(1, ny - 1), src: number[] = []; if (nx * ny * nz !== g.points) fail('Part of this file is damaged.');
  const wide = [nx, ny, nz].filter(d => d > 1).length, cell = (i: number, j: number, k: number) => (k * cy + j) * cx + i, q = (a: number, b: number, c: number, d: number, s: number) => { g.add(9, [a, b, c, d]); src.push(s); };
  if (wide === 0) g.add(1, [0]); else if (wide === 1) for (let i = 0; i + 1 < g.points; i++) { g.add(3, [i, i + 1]); src.push(i); }
  else {
    for (const k of nz > 1 && wide === 3 ? [0, nz - 1] : nz === 1 ? [0] : []) for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) q(at(i, j, k), at(i + 1, j, k), at(i + 1, j + 1, k), at(i, j + 1, k), cell(i, j, Math.min(k, Math.max(0, nz - 2))));
    for (const j of ny > 1 && wide === 3 ? [0, ny - 1] : ny === 1 ? [0] : []) for (let k = 0; k + 1 < nz; k++) for (let i = 0; i + 1 < nx; i++) q(at(i, j, k), at(i + 1, j, k), at(i + 1, j, k + 1), at(i, j, k + 1), cell(i, Math.min(j, Math.max(0, ny - 2)), k));
    for (const i of nx > 1 && wide === 3 ? [0, nx - 1] : nx === 1 ? [0] : []) for (let k = 0; k + 1 < nz; k++) for (let j = 0; j + 1 < ny; j++) q(at(i, j, k), at(i, j + 1, k), at(i, j + 1, k + 1), at(i, j, k + 1), cell(Math.min(i, Math.max(0, nx - 2)), j, k));
  }
  if (wide === 3) g.whole = ['bricks', (nx - 1) * (ny - 1) * (nz - 1)]; g.cd = cd.filter(f => f.a.length >= f.n * (wide === 3 ? (nx - 1) * (ny - 1) * (nz - 1) : src.length)).map(f => { const o = new Float64Array(src.length * f.n); for (let i = 0; i < src.length; i++) for (let j = 0; j < f.n; j++) o[i * f.n + j] = f.a[src[i] * f.n + j]; return { ...f, a: o }; });
}
const cap = (d: number[]) => d.every(n => n >= 1 && Number.isInteger(n)) && d.reduce((a, b) => a * b, 1) <= 4e8 ? d : fail('Part of this file is damaged.');
function image(dims: number[], origin: number[], spacing: number[], pd: Field[], cd: Field[], dir?: number[]): Piece {
  cap(dims); const g = new Grid(), n = dims[0] * dims[1] * dims[2]; const thin = dims.filter(d => d > 1).length === 3 && n > 2e7;
  if (!thin) { const p = new Float64Array(n * 3); let q = 0; for (let k = 0; k < dims[2]; k++) for (let j = 0; j < dims[1]; j++) for (let i = 0; i < dims[0]; i++) { const x = i * spacing[0], y = j * spacing[1], z = k * spacing[2]; for (let r = 0; r < 3; r++) p[q++] = origin[r] + (dir ? dir[r * 3] * x + dir[r * 3 + 1] * y + dir[r * 3 + 2] * z : r === 0 ? x : r === 1 ? y : z); } g.pts = p; g.pd = pd; block(g, dims, cd); } else g.pd = pd;
  return { grid: g, image: { dims, spacing } };
}
function lattice(x: Nums, y: Nums, z: Nums) { const n = [x, y, z].map(a => Math.max(1, a.length)); cap(n); const p = new Float64Array(n[0] * n[1] * n[2] * 3); let q = 0; for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) { p[q++] = x[i] ?? 0; p[q++] = y[j] ?? 0; p[q++] = z[k] ?? 0; } return { p, n }; }
const isRgb = (name: string, n: number, t: string) => (n === 3 || n === 4) && t === 'u1' && !/normal/i.test(name) || n === 3 && /^(rgb|colou?rs?)$/i.test(name);
const field = (name: string, n: number, a: Nums, t: string): Field => { if (isRgb(name, n, t)) { let max = 0; for (let i = 0; i < a.length; i += 7) if (a[i] > max) max = a[i]; return { name, n, a: t === 'u1' || max > 1 ? Float32Array.from(a, v => v / 255) : a, rgb: true }; } return { name, n, a }; };

export function legacy(b: Bytes): Piece {
  const s = new Scan(b); if (!/^# *vtk DataFile/i.test(s.line())) fail('not vtk'); s.line(); const bin = /^binary/i.test(s.line().trim()); let kind = '', dims = [1, 1, 1], origin = [0, 0, 0], spacing = [1, 1, 1], g = new Grid(), out: Piece = { grid: g }, on: Field[] = g.pd, count = 0; const cd: Field[] = [], xs: Nums[] = [[0], [0], [0]]; let lists: { offs: Nums; conn: Nums; v: number }[] = [], types: Nums | null = null, polys: [string, { offs: Nums; conn: Nums; v: number }][] = [], cells = 0;
  const values = (n: number, type: string): Nums => { const t = TYPE[type.toLowerCase()] ?? fail('This file holds numbers of a kind that cannot be read.'); if (!bin) return s.nums(n); const bit = type.toLowerCase() === 'bit', w = +t[1], k = bit ? Math.ceil(n / 8) : n * w; if (!(n >= 0) || s.p + k > b.length) fail('The file ends too early.'); const d = b.subarray(s.p, s.p + k); s.p += k; return bit ? Uint8Array.from({ length: n }, (_, i) => d[i >> 3] >> 7 - (i & 7) & 1) : plain(nums(d, t, false)); };
  const list = (rest: string[]) => {   // points of cells: "n a b c" one after another, or since version 5 a list of places and a list of points
    const n = +rest[0], k = +rest[1], p = s.p; const l = s.line().trim().split(/\s+/); if (/^offsets$/i.test(l[0])) { const offs = values(n, l[1]); const m = s.text('').split(/\s+/); return { offs, conn: values(k, m[1] ?? 'int'), v: 5 }; } s.p = p; return { offs: [], conn: values(k, 'int'), v: 3 };
  };
  const finish = () => { if (kind === 'STRUCTURED_POINTS') out = image(dims, origin, spacing, g.pd, cd); else if (kind === 'STRUCTURED_GRID') block(g, dims, cd); else if (kind === 'RECTILINEAR_GRID') { const { p, n } = lattice(xs[0], xs[1], xs[2]); g.pts = p; block(g, n, cd); } else { if (types) each(lists[0], (i, ids, a, n) => g.add(types![i], ids, a, n)); else for (const [w, l] of polys) each(l, (_, ids, a, n) => g.add(w === 'VERTICES' ? n === 1 ? 1 : 2 : w === 'LINES' ? 4 : w === 'TRIANGLE_STRIPS' ? 6 : n === 3 ? 5 : n === 4 ? 9 : 7, ids, a, n)); g.cd = cd; } return out; };
  try {
    while (!s.end) {
      const at = s.p, l = s.line().trim(); if (!l) { if (s.p === at) break; continue; } const w = l.split(/\s+/), k = w[0].toUpperCase();
      if (k === 'DATASET') { kind = w[1].toUpperCase(); if (kind === 'FIELD') fail('This file holds no mesh.'); }
      else if (k === 'DIMENSIONS') dims = w.slice(1, 4).map(Number); else if (k === 'ORIGIN') origin = w.slice(1, 4).map(Number); else if (k === 'SPACING' || k === 'ASPECT_RATIO') spacing = w.slice(1, 4).map(Number);
      else if (k === 'POINTS') g.pts = xyz(values(+w[1] * 3, w[2])); else if (/^[XYZ]_COORDINATES$/.test(k)) xs['XYZ'.indexOf(k[0])] = values(+w[1], w[2]);
      else if (k === 'CELLS') { lists = [list(w.slice(1))]; } else if (k === 'CELL_TYPES') types = values(+w[1], 'int'); else if (/^(VERTICES|LINES|POLYGONS|TRIANGLE_STRIPS)$/.test(k)) polys.push([k, list(w.slice(1))]);
      else if (k === 'POINT_DATA') { on = g.pd; count = +w[1]; } else if (k === 'CELL_DATA') { on = cd; count = cells = +w[1]; }
      else if (k === 'SCALARS') { const n = +(w[3] ?? 1), p = s.p; if (!/^\s*lookup_table/i.test(s.line())) s.p = p; on.push(field(name(w[1]), n, values(n * count, w[2]), TYPE[w[2].toLowerCase()])); }
      else if (k === 'COLOR_SCALARS') { const n = +w[2], a = bin ? values(n * count, 'unsigned_char') : s.nums(n * count); if (n >= 3) on.push({ name: name(w[1]), n, a: bin ? Float32Array.from(a, v => v / 255) : a, rgb: true }); else on.push({ name: name(w[1]), n, a }); }
      else if (k === 'LOOKUP_TABLE') { const n = +w[2] * 4; if (bin) s.p += n; else s.nums(n); }
      else if (k === 'VECTORS' || k === 'NORMALS') on.push({ name: name(w[1]), n: 3, a: values(3 * count, w[2]) }); else if (k === 'TENSORS') on.push({ name: name(w[1]), n: 9, a: values(9 * count, w[2]) }); else if (k === 'TENSORS6') on.push({ name: name(w[1]), n: 6, a: values(6 * count, w[2]) });
      else if (k === 'TEXTURE_COORDINATES') values(+w[2] * count, w[3]); else if (k === 'GLOBAL_IDS' || k === 'PEDIGREE_IDS') values(count, w[2]);
      else if (k === 'FIELD') { for (let i = +w[2]; i > 0; i--) { let h = s.text('').split(/\s+/); while (/^metadata$/i.test(h[0])) { while (s.p < b.length && s.line().trim()); h = s.text('').split(/\s+/); } const n = +h[1], m = +h[2], a = values(n * m, h[3]); if (count && m === count) on.push(field(name(h[0]), n, a, TYPE[h[3].toLowerCase()])); } }
      else if (k === 'METADATA') while (s.p < b.length && s.line().trim()); else if (kind && !g.points && !/^STRUCTURED_POINTS|^RECTI/.test(kind)) fail('Part of this file is damaged.');
    }
  } catch (e) { if (!g.points && kind !== 'STRUCTURED_POINTS') throw e; }
  void cells; return finish();
}
const name = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
function each(l: { offs: Nums; conn: Nums; v: number } | undefined, f: (i: number, ids: Nums, at: number, n: number) => void) {
  if (!l) return; const { offs, conn } = l; if (l.v === 5) { for (let i = 0; i + 1 < offs.length; i++) { const n = offs[i + 1] - offs[i]; if (n >= 0 && offs[i + 1] <= conn.length) f(i, conn, offs[i], n); } return; } for (let p = 0, i = 0; p < conn.length; i++) { const n = conn[p]; if (!(n >= 0) || p + n >= conn.length + 0 && p + n + 1 !== conn.length) break; f(i, conn, p + 1, n); p += n + 1; }
}

const b64 = (s: string) => { const t = atob(s), o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; };
type Xz = new (s: ReadableStream) => ReadableStream;
export async function xml(b: Bytes, sibling: Input['sibling'], deep = 0): Promise<Piece[]> {
  await ready(); const find = (w: string, from = 0) => { const c = [...w].map(x => x.charCodeAt(0)); for (let p = b.indexOf(60, from); p >= 0; p = b.indexOf(60, p + 1)) { let i = 1; while (i < c.length && b[p + i] === c[i]) i++; if (i === c.length) return p; } return -1; };
  const ap = find('<AppendedData'), doc = Xml.parse(decodeText(ap < 0 ? b : b.subarray(0, ap)) + (ap < 0 ? '' : '</VTKFile>')).find('VTKFile') ?? fail('This is not a mesh.'); let base = 0, raw = true; if (ap >= 0) { const e = b.indexOf(62, ap); raw = !/base64/.test(new TextDecoder('latin1').decode(b.subarray(ap, e))); base = b.indexOf(95, e) + 1; }
  const le = doc.attr.byte_order !== 'BigEndian', wide = doc.attr.header_type === 'UInt64', H = wide ? 8 : 4, packer = doc.attr.compressor ?? '', type = doc.attr.type ?? '', xz = async (z: Uint8Array) => { const m = await import('xz-decompress') as unknown as { XzReadableStream?: Xz; default?: { XzReadableStream: Xz } }, S = m.XzReadableStream ?? m.default!.XzReadableStream; return new Uint8Array(await new Response(new S(new Blob([z as BlobPart]).stream())).arrayBuffer()); };
  const unpack = packer.includes('LZ4') ? lz4 : packer.includes('LZMA') ? xz : zlib, head = (r: Reader) => wide ? r.u64() : r.u32();
  // Text is cut in pieces that are each coded alone: first the sizes, then the numbers.
  const bytesOf = async (get: (at: number, n: number) => Uint8Array): Promise<Uint8Array> => {
    if (!packer) { const n = head(new Reader(get(0, H), le)); return get(H, n); }
    const nb = head(new Reader(get(0, H), le)); if (nb > 1e7) fail('Part of this file is damaged.'); if (!nb) return new Uint8Array(); const h = new Reader(get(0, H * (3 + nb)), le, H), size = head(h), last = head(h), sizes = Array.from({ length: nb }, () => head(h)), total = size * (nb - (last ? 1 : 0)) + last; if (total > 2e9) fail('Part of this file is damaged.');
    const o = new Uint8Array(total); let at = 0, to = 0; for (let i = 0; i < nb; i++) { const n = i === nb - 1 && last ? last : size; o.set(await unpack(get(H * (3 + nb) + at, sizes[i]), n), to); to += n; at += sizes[i]; } return o;
  };
  const text = (s: string, from: number) => { const hl = packer ? 0 : H; return (at: number, n: number) => {   // base64: the header is its own piece when packed, and part of the numbers when not
    if (!packer) { void hl; const a = Math.floor(at / 3) * 4, z = Math.ceil((at + n) / 3) * 4, d = b64(s.slice(from + a, from + z)); return d.subarray(at % 3, at % 3 + n); }
    const nb = head(new Reader(b64(s.slice(from, from + Math.ceil(H * 3 / 3) * 4)), le)), hn = H * (3 + nb), hc = Math.ceil(hn / 3) * 4; if (at + n <= hn) return b64(s.slice(from, from + Math.ceil((at + n) / 3) * 4)).subarray(at, at + n); at -= hn; const a = Math.floor(at / 3) * 4, z = Math.ceil((at + n) / 3) * 4; return b64(s.slice(from + hc + a, from + hc + z)).subarray(at % 3, at % 3 + n); }; };
  let long = ''; const array = async (x: Xml | undefined): Promise<Nums> => {
    if (!x) return []; const f = x.attr.format ?? 'ascii', t = TYPE[(x.attr.type ?? 'Float32').toLowerCase()]; if (!t) return []; if (f === 'ascii') { const s = x.text; const q = new Scan(new TextEncoder().encode(s)), o: number[] = []; while (!q.end) o.push(q.num()); return o; }
    let d: Uint8Array; if (f === 'appended') { const at = base + +(x.attr.offset ?? 0); if (!base) fail('Part of this file is damaged.'); if (raw) d = await bytesOf((p, n) => at + p + n <= b.length ? b.subarray(at + p, at + p + n) as Uint8Array : fail('The file ends too early.')); else { long ||= new TextDecoder('latin1').decode(b.subarray(base)); d = await bytesOf(text(long, +(x.attr.offset ?? 0))); } }
    else d = await bytesOf(text(x.text.replace(/\s+/g, ''), 0)); return plain(nums(d.subarray(0, d.length - d.length % +t[1]), t, le));
  };
  const fields = async (x: Xml | undefined): Promise<Field[]> => { const out: Field[] = []; for (const a of x?.of('DataArray') ?? []) { const n = +(a.attr.NumberOfComponents ?? 1) || 1, nm = a.attr.Name ?? 'Values'; if (/^string$/i.test(a.attr.type ?? '')) continue; const f = field(nm, n, await array(a), TYPE[(a.attr.type ?? '').toLowerCase()]); if (x!.attr.Scalars === nm && n === 1) f.pick = true; out.push(f); } return out; };
  const named = (x: Xml | undefined, n: string) => x?.of('DataArray').find(a => a.attr.Name === n), ext = (s?: string) => (s ?? '').trim().split(/\s+/).map(Number), dims = (e: number[]) => [e[1] - e[0] + 1, e[3] - e[2] + 1, e[5] - e[4] + 1];
  const more = async (files: { file: string; name?: string }[]) => { if (deep > 3) return []; const o: Piece[] = []; let gone = 0; for (const f of files.slice(0, 4000)) { const d = f.file && await sibling(f.file).catch(() => null); if (!d) { gone++; continue; } const dir = f.file.replace(/[^/\\]*$/, ''); for (const p of /^# *vtk/i.test(new TextDecoder('latin1').decode(d.subarray(0, 12))) ? [legacy(d)] : await xml(d, s => sibling(dir + s), deep + 1)) { p.grid.name ??= f.name; o.push(p); } } if (!o.length && gone) fail('This file only points to others, and they are not next to it.'); return o; };
  const root = doc.nodes.find(k => k.tag === type || k.tag === 'P' + type) ?? doc.nodes[0] ?? fail('This is not a mesh.');
  if (type === 'Collection') { const s = root.of('DataSet'), last = Math.max(...s.map(d => +(d.attr.timestep ?? 0))); return more(s.filter(d => +(d.attr.timestep ?? 0) === last).map(d => ({ file: d.attr.file, name: d.attr.name }))); }
  if (/MultiBlock|MultiPiece|HierarchicalBox|OverlappingAMR|PartitionedDataSet/i.test(type)) return more(root.all('DataSet').map(d => ({ file: d.attr.file, name: d.attr.name })));
  if (/^P/.test(type) && type !== 'PolyData') return more(root.of('Piece').map(p => ({ file: p.attr.Source })));
  const parts: Piece[] = []; for (const p of root.of('Piece')) parts.push(await one(p)); return parts;
  async function one(p: Xml): Promise<Piece> {
    const g = new Grid(), pd = await fields(p.one('PointData')), cd = await fields(p.one('CellData')), points = async () => xyz(await array(p.one('Points')?.one('DataArray')));
    if (type === 'ImageData') { const e = ext(p.attr.Extent ?? root.attr.WholeExtent), o = ext(root.attr.Origin ?? '0 0 0'), s = ext(root.attr.Spacing ?? '1 1 1'), d = root.attr.Direction ? ext(root.attr.Direction) : undefined, off = [0, 1, 2].map(k => e[k * 2] * s[k]); return image(dims(e), o.map((v, r) => v + (d ? d[r * 3] * off[0] + d[r * 3 + 1] * off[1] + d[r * 3 + 2] * off[2] : off[r])), s, pd, cd, d && d.join() !== '1,0,0,0,1,0,0,0,1' ? d : undefined); }
    g.pd = pd; if (type === 'RectilinearGrid') { const c = await Promise.all((p.one('Coordinates')?.of('DataArray') ?? []).map(array)), { p: q, n } = lattice(c[0] ?? [0], c[1] ?? [0], c[2] ?? [0]); g.pts = q; block(g, n, cd); return { grid: g }; }
    g.pts = await points(); if (type === 'StructuredGrid') { block(g, cap(dims(ext(p.attr.Extent ?? root.attr.WholeExtent))), cd); return { grid: g }; } g.cd = cd;
    if (type === 'PolyData') { for (const [w, t] of [['Verts', 1], ['Lines', 4], ['Strips', 6], ['Polys', 7]] as const) { const x = p.one(w), c = await array(named(x, 'connectivity')), o = await array(named(x, 'offsets')); let a = 0; for (let i = 0; i < o.length; i++) { const n = o[i] - a; if (n < 0 || o[i] > c.length) break; g.add(t === 7 ? n === 3 ? 5 : n === 4 ? 9 : 7 : t === 1 && n > 1 ? 2 : t, c, a, n); a = o[i]; } } if (w0(g)) g.cd = reorder(g, cd, p); return { grid: g }; }
    if (type !== 'UnstructuredGrid') fail('This kind of VTK file cannot be shown yet.');
    const x = p.one('Cells'), c = await array(named(x, 'connectivity')), o = await array(named(x, 'offsets')), t = await array(named(x, 'types')), fs = await array(named(x, 'faces')), fo = await array(named(x, 'faceoffsets')), fc = await array(named(x, 'face_connectivity')), fe = await array(named(x, 'face_offsets')), pf = await array(named(x, 'polyhedron_to_faces')), pe = await array(named(x, 'polyhedron_offsets')); let a = 0;
    for (let i = 0; i < o.length; i++) {
      if (o[i] < a || o[i] > c.length) fail('Part of this file is damaged.');
      if (t[i] === 42) { let l: number[] = []; if (fo.length) { let q = i ? prev(fo, i) : 0; const k = fs[q++]; for (let j = 0; j < k; j++) { const n = fs[q++]; if (!(n >= 0 && q + n <= fs.length)) break; l.push(n); for (let m = 0; m < n; m++) l.push(fs[q++]); } } else for (let j = pe[i - 1] ?? 0; j < pe[i]; j++) { const f = pf[j], s = f ? fe[f - 1] : 0, e = fe[f]; if (!(e >= s && e <= fc.length)) break; l.push(e - s); for (let m = s; m < e; m++) l.push(fc[m]); } g.add(42, [0, ...l]); l = []; }
      else g.add(t[i], c, a, o[i] - a); a = o[i];
    }
    return { grid: g };
  }
}
const prev = (fo: Nums, i: number) => { for (let j = i - 1; j >= 0; j--) if (fo[j] >= 0) return fo[j]; return 0; };
// Cell numbers follow the order points, lines, faces, strips; strips were added before faces here.
const w0 = (g: Grid) => { for (let i = 0; i < g.cells; i++) if (g.type.a[i] === 6) return true; return false; };
const reorder = (g: Grid, cd: Field[], p: Xml): Field[] => { const n = (k: string) => +(p.attr[k] ?? 0), v = n('NumberOfVerts') + n('NumberOfLines'), s = n('NumberOfStrips'), y = n('NumberOfPolys'); return cd.map(f => { const o = new Float64Array(g.cells * f.n); for (let i = 0; i < g.cells; i++) { const q = i < v ? i : i < v + s ? i + y : i - s; for (let j = 0; j < f.n; j++) o[i * f.n + j] = f.a[q * f.n + j]; } return { ...f, a: o }; }); };

async function hdf(b: Bytes): Promise<Piece[]> {
  const s = await Store.open(b), R = 'VTKHDF', type = String(s.attr(R, 'Type') ?? ''), sub = (d: string): Field[] => s.kids(`${R}/${d}`).flatMap(k => { const p = `${R}/${d}/${k}`, sh = s.shape(p); return sh ? [field(k, type === 'ImageData' ? sh[3] ?? 1 : sh[1] ?? 1, s.nums(p), '')] : []; }), at = (n: string) => s.has(`${R}/${n}`) ? s.nums(`${R}/${n}`) : [];
  if (type === 'ImageData') { const e = s.attr(R, 'WholeExtent') as number[]; return [image([e[1] - e[0] + 1, e[3] - e[2] + 1, e[5] - e[4] + 1], (s.attr(R, 'Origin') as number[]) ?? [0, 0, 0], (s.attr(R, 'Spacing') as number[]) ?? [1, 1, 1], sub('PointData'), sub('CellData'))]; }
  const g = new Grid(); g.pts = xyz(at('Points')); g.pd = sub('PointData'); g.cd = sub('CellData');
  const lists = (d: string, f: (i: number, c: Nums, a: number, n: number) => void) => { const c = at(d + 'Connectivity'), o = at(d + 'Offsets'), nc = at(d + 'NumberOfCells'), np = at('NumberOfPoints'), ni = at(d + 'NumberOfConnectivityIds'); let co = 0, oo = 0, po = 0, i = 0; for (let k = 0; k < nc.length; k++) { for (let j = 0; j < nc[k]; j++) { const a = o[oo + j], e = o[oo + j + 1]; if (!(e >= a) || co + e > c.length) fail('Part of this file is damaged.'); const ids = Array.from({ length: e - a }, (_, q) => c[co + a + q] + po); f(i++, ids, 0, ids.length); } oo += nc[k] + 1; co += ni[k]; po += np[k]; } };
  if (type === 'UnstructuredGrid') { const t = at('Types'); lists('', (i, c, a, n) => g.add(t[i], c, a, n)); } else if (type === 'PolyData') { lists('Vertices/', (_, c, a, n) => g.add(n > 1 ? 2 : 1, c, a, n)); lists('Lines/', (_, c, a, n) => g.add(4, c, a, n)); lists('Polygons/', (_, c, a, n) => g.add(n === 3 ? 5 : n === 4 ? 9 : 7, c, a, n)); lists('Strips/', (_, c, a, n) => g.add(6, c, a, n)); } else fail('This kind of VTK file cannot be shown yet.');
  return [{ grid: g }];
}

export async function vtk(id: string, input: Input): Promise<Opened> {
  const pieces = id === 'vtk' ? [legacy(input.bytes)] : id === 'vtkhdf' ? await hdf(input.bytes) : await xml(input.bytes, input.sibling), look: Look = { up: id === 'vtp' || pieces.every(p => !p.grid.whole && [...p.grid.made().keys()].every(k => /^(triangles|quads|polygons|lines|points|flat)/.test(k))) ? 'y' : 'z' };
  if (pieces.length === 1 && pieces[0].image) { const p = pieces[0], v = box(p.grid, p.image!.dims, p.image!.spacing); if (v) return v; }
  return show(pieces.map(p => p.grid), look);
}
