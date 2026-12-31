// 3D Tiles: single tiles of a city or landscape, and whole sets of them.
import { ascii, decodeText, Reader, Zip } from '../../core/bytes.ts';
import type { Bytes, Mesh } from '../../core/types.ts';
import { undraco } from './decoders.ts';
import { gltf } from './gltf.ts';
import { at, invert, move, mul, ONE, type M4 } from './math.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Side = (name: string) => Promise<Bytes | null>;
const STAND: M4 = [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1];   // models inside tiles have y up, tiles have z up

/** Head of a tile: its feature table, as JSON and bytes, and what follows the tables. */
function tile(b: Bytes, extra = 0) {
  const r = new Reader(b, true, 8), size = Math.min(r.u32(), b.length); let fj = r.u32(), fb = r.u32(), bj = r.u32(), bb = r.u32();
  if (extra === 0 && bj >= 570425344) { bj = fj; bb = fb; fj = fb = 0; r.pos = 20; if (bj >= 570425344) { bj = bb = 0; } } else if (extra === 0 && bb >= 570425344) { bj = fj; bb = 0; fj = fb = 0; r.pos = 24; }   // two early headers without the feature table
  const kind = extra ? r.u32() : 1, js = r.bytes(fj), bin = r.bytes(fb); r.bytes(bj); r.bytes(bb); const text = decodeText(js).replace(/[\0\s]+$/, ''); return { table: (text ? JSON.parse(text) : {}) as Any, bin, rest: b.subarray(r.pos, size), kind };
}
const nums = (bin: Bytes, p: Any, n: number, size: 1 | 2 | 4) => { const o = new Float32Array(n), v = new DataView(bin.buffer, bin.byteOffset, bin.length), a = p?.byteOffset ?? 0; if (a + n * size > bin.length) throw new Error('the tile is cut short'); for (let i = 0; i < n; i++) o[i] = size === 4 ? v.getFloat32(a + i * 4, true) : size === 2 ? v.getUint16(a + i * 2, true) : v.getUint8(a + i); return o; };
const list3 = (t: Any, bin: Bytes): number[] | undefined => Array.isArray(t) ? t : t?.byteOffset !== undefined ? [...nums(bin, t, 3, 4)] : undefined;
const spread = (t: Any, bin: Bytes, n: number) => { if (t.POSITION) return nums(bin, t.POSITION, n * 3, 4); if (!t.POSITION_QUANTIZED) return; const o = nums(bin, t.POSITION_QUANTIZED, n * 3, 2), s = list3(t.QUANTIZED_VOLUME_SCALE, bin) ?? [1, 1, 1], q = list3(t.QUANTIZED_VOLUME_OFFSET, bin) ?? [0, 0, 0]; for (let i = 0; i < o.length; i++) o[i] = o[i] / 65535 * s[i % 3] + q[i % 3]; return o; };
const oct = (x: number, y: number) => { x = x / 65535 * 2 - 1; y = y / 65535 * 2 - 1; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) { const X = x; x = (1 - Math.abs(y)) * (X < 0 ? -1 : 1); y = (1 - Math.abs(X)) * (y < 0 ? -1 : 1); } const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
/** East, north and up at a place on the globe. */
export function level(x: number, y: number, z: number): M4 { const f = 6378137 ** 2, g = 6356752.314245 ** 2; let u = [x / f, y / f, z / g]; const l = Math.hypot(...u) || 1; u = u.map(v => v / l); const h = Math.hypot(u[0], u[1]), e = h < 1e-9 ? [0, 1, 0] : [-u[1] / h, u[0] / h, 0], n = [u[1] * e[2] - u[2] * e[1], u[2] * e[0] - u[0] * e[2], u[0] * e[1] - u[1] * e[0]]; return [...e, 0, ...n, 0, ...u, 0, x, y, z, 1]; }

export async function readTile(b: Bytes, side: Side, m: M4 = ONE, depth = 0): Promise<Mesh[]> {
  const kind = ascii(b, 0, Math.min(4, b.length));
  if (kind === 'glTF' || b[0] === 0x7b) return (await gltf(b, side, mul(m, STAND))).meshes;
  if (kind === 'b3dm') { const t = tile(b), c = list3(t.table.RTC_CENTER, t.bin); return (await gltf(t.rest, side, mul(c ? mul(m, move(c[0], c[1], c[2])) : m, STAND))).meshes; }
  if (kind === 'i3dm') {
    const t = tile(b, 1), f = t.table, n = Math.min(f.INSTANCES_LENGTH ?? 0, 1e5), p = spread(f, t.bin, n), c = list3(f.RTC_CENTER, t.bin) ?? [0, 0, 0]; if (!p) throw new Error('the tile is damaged');
    const body = t.kind === 0 ? await side(decodeText(t.rest).replace(/[\0\s]+$/, '')) : t.rest; if (!body) throw new Error('The model this tile repeats is not next to it.'); const one = (await gltf(body, side, STAND)).meshes;
    const U = f.NORMAL_UP && nums(t.bin, f.NORMAL_UP, n * 3, 4), R = f.NORMAL_RIGHT && nums(t.bin, f.NORMAL_RIGHT, n * 3, 4), UQ = f.NORMAL_UP_OCT32P && nums(t.bin, f.NORMAL_UP_OCT32P, n * 2, 2), RQ = f.NORMAL_RIGHT_OCT32P && nums(t.bin, f.NORMAL_RIGHT_OCT32P, n * 2, 2), S = f.SCALE && nums(t.bin, f.SCALE, n, 4), S3 = f.SCALE_NON_UNIFORM && nums(t.bin, f.SCALE_NON_UNIFORM, n * 3, 4), out: Mesh[] = [];
    for (let i = 0; i < n; i++) {
      const x = p[i * 3] + c[0], y = p[i * 3 + 1] + c[1], z = p[i * 3 + 2] + c[2]; let k: M4; const u = U ? [...U.subarray(i * 3, i * 3 + 3)] : UQ && oct(UQ[i * 2], UQ[i * 2 + 1]), r = R ? [...R.subarray(i * 3, i * 3 + 3)] : RQ && oct(RQ[i * 2], RQ[i * 2 + 1]);
      if (u && r) k = [...r, 0, ...u, 0, r[1] * u[2] - r[2] * u[1], r[2] * u[0] - r[0] * u[2], r[0] * u[1] - r[1] * u[0], 0, x, y, z, 1]; else k = f.EAST_NORTH_UP ? level(x, y, z) : move(x, y, z);
      const s = S ? S[i] : 1; for (let j = 0; j < 3; j++) for (let q = 0; q < 3; q++) k[j * 4 + q] *= s * (S3 ? S3[i * 3 + j] : 1); k = mul(m, k); for (const g of one) if (out.length < 4e5) out.push({ ...g, matrix: mul(k, g.matrix ?? ONE) });
    } return out;
  }
  if (kind === 'pnts') {
    const t = tile(b), f = t.table, n = f.POINTS_LENGTH ?? 0, c = list3(f.RTC_CENTER, t.bin), pack = f.extensions?.['3DTILES_draco_point_compression']; if (!(n > 0) || n > 2e8) throw new Error('the tile is empty'); let p: Float32Array | undefined, col: Float32Array | undefined;
    if (pack) await undraco(t.bin.subarray(pack.byteOffset, pack.byteOffset + pack.byteLength), d => { const id = pack.properties; if (id.POSITION !== undefined) p = d.get(id.POSITION, 5126, 3) as Float32Array; const w = id.RGB !== undefined ? 3 : 4, k = id.RGB ?? id.RGBA; if (k !== undefined) { const v = d.get(k, 5121, w); col = new Float32Array(d.points * 3); for (let i = 0; i < d.points; i++) for (let j = 0; j < 3; j++) col[i * 3 + j] = v[i * w + j] / 255; } });
    p ??= spread(f, t.bin, n); if (!p) throw new Error('the tile is damaged');
    if (!col) { const w = f.RGB ? 3 : f.RGBA ? 4 : 0; if (w) { const v = nums(t.bin, f.RGB ?? f.RGBA, n * w, 1); col = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) col[i * 3 + j] = v[i * w + j] / 255; } else if (f.RGB565) { const v = nums(t.bin, f.RGB565, n, 2); col = new Float32Array(n * 3); for (let i = 0; i < n; i++) { col[i * 3] = (v[i] >> 11) / 31; col[i * 3 + 1] = (v[i] >> 5 & 63) / 63; col[i * 3 + 2] = (v[i] & 31) / 31; } } }
    const k = f.CONSTANT_RGBA && (Array.isArray(f.CONSTANT_RGBA) ? f.CONSTANT_RGBA : [...nums(t.bin, f.CONSTANT_RGBA, 4, 1)]); return [{ positions: p, colors: col, color: !col && k ? [k[0] / 255, k[1] / 255, k[2] / 255] : undefined, mode: 'points', matrix: c ? mul(m, move(c[0], c[1], c[2])) : m }];
  }
  if (kind === 'cmpt') { const r = new Reader(b, true, 12), n = r.u32(), out: Mesh[] = []; if (depth > 8) return out; for (let i = 0; i < n && r.left >= 12; i++) { const len = new Reader(b, true, r.pos + 8).u32(); if (len < 12) break; out.push(...await readTile(r.bytes(Math.min(len, r.left)), side, m, depth + 1)); } return out; }
  throw new Error('not a tile');
}

const beside = (from: string, to: string) => { if (/^\w+:/.test(to)) return ''; const p = [...from.split('/').slice(0, -1), ...to.split(/[?#]/)[0].split('/')], o: string[] = []; for (const s of p) if (s === '..') o.pop(); else if (s && s !== '.') o.push(s); return o.join('/'); };
/** Opens a set the way a viewer does: from the coarse tiles to the fine ones, until there is enough to look at. */
export async function readSet(json: Any, side: Side, most = 400): Promise<{ meshes: Mesh[]; tiles: number; lost: number; more: boolean }> {
  interface T { t: Any; m: M4; path: string; add: boolean }
  const root = (j: Any, path: string, m: M4, add: boolean): T => ({ t: j.root, m: j.root?.transform?.length === 16 ? mul(m, j.root.transform) : m, path, add: (j.root?.refine ?? (add ? 'ADD' : 'REPLACE')).toUpperCase() === 'ADD' }), uris = (t: Any): string[] => [t.content, ...(t.contents ?? [])].map(c => c?.uri ?? c?.url).filter(u => typeof u === 'string');
  let open: T[] = [root(json, '', ONE, false)], sets = 0, lost = 0, bytes = 0, more = false; const done: { path: string; m: M4 }[] = [];
  if (!open[0].t) throw new Error('not a set of tiles');
  for (let guard = 0; guard < 20000 && open.length; guard++) {
    let best = 0; for (let i = 1; i < open.length; i++) if ((open[i].t.geometricError ?? 0) > (open[best].t.geometricError ?? 0)) best = i; const x = open[best], kids: Any[] = x.t.children ?? [], own = uris(x.t), nested = own.filter(u => /\.json$/i.test(u.split('?')[0]));
    if (nested.length) { open.splice(best, 1); for (const u of nested) { const p = beside(x.path, u), f = p && sets++ < 500 ? await side(p) : null; if (!f) { lost++; continue; } try { const j = JSON.parse(decodeText(f)); if (j.root) open.push(root(j, p, x.m, x.add)); } catch { lost++; } } for (const k of kids) open.push({ t: k, m: k.transform?.length === 16 ? mul(x.m, k.transform) : x.m, path: x.path, add: (k.refine ?? (x.add ? 'ADD' : 'REPLACE')).toUpperCase() === 'ADD' }); continue; }
    if (!kids.length || open.length + done.length + kids.length > most) { if (kids.length) more = true; if (x.t.implicitTiling) more = true; for (const u of own) if (!u.includes('{')) done.push({ path: beside(x.path, u), m: x.m }); open.splice(best, 1); continue; }
    open.splice(best, 1); if (x.add) for (const u of own) done.push({ path: beside(x.path, u), m: x.m }); for (const k of kids) open.push({ t: k, m: k.transform?.length === 16 ? mul(x.m, k.transform) : x.m, path: x.path, add: (k.refine ?? (x.add ? 'ADD' : 'REPLACE')).toUpperCase() === 'ADD' });
  }
  const j0 = json.root; if (j0?.implicitTiling && typeof j0.content?.uri === 'string') { done.length = 0; for (const u of await byRule(j0, side, most)) done.push({ path: u, m: root(json, '', ONE, false).m }); }
  const meshes: Mesh[] = []; let tiles = 0; for (const d of done) { if (bytes > 3e8) { more = true; break; } const f = d.path ? await side(d.path) : null; if (!f) { lost++; continue; } bytes += f.length; try { meshes.push(...await readTile(f, async n => side(beside(d.path, n)), d.m)); tiles++; } catch { lost++; } }
  return { meshes, tiles, lost, more };
}
/** Sets that name their tiles by rule: small files say which places of a quadtree or octree are filled. Gives the finest tile of every branch. */
async function byRule(t: Any, side: Side, most: number): Promise<string[]> {
  const r = t.implicitTiling, oct3 = r.subdivisionScheme === 'OCTREE', B = oct3 ? 8 : 4, D = Math.min(r.subtreeLevels ?? 1, 12), name = (u: string, l: number, x: number, y: number, z: number) => u.replace('{level}', `${l}`).replace('{x}', `${x}`).replace('{y}', `${y}`).replace('{z}', `${z}`), has = new Map<string, { l: number; x: number; y: number; z: number }>(), id = (l: number, x: number, y: number, z: number) => `${l}/${x}/${y}/${z}`, todo: [number, number, number, number][] = [[0, 0, 0, 0]];
  const near = (p: number) => { let x = 0, y = 0, z = 0; for (let b = 0, k = p; k; b++) { x += (k & 1) * 2 ** b; k = Math.floor(k / 2); y += (k & 1) * 2 ** b; k = Math.floor(k / 2); if (oct3) { z += (k & 1) * 2 ** b; k = Math.floor(k / 2); } } return [x, y, z]; };
  while (todo.length && has.size < 20000) {
    const [L, X, Y, Z] = todo.shift()!, f = await side(name(r.subtrees.uri, L, X, Y, Z)); if (!f) continue; const q = new Reader(f, true, 8), jn = q.u64(), bn = q.u64(), j = JSON.parse(decodeText(q.bytes(jn))) as Any, bin = q.bytes(Math.min(bn, q.left)); const bufs = await Promise.all((j.buffers ?? []).map((b: Any) => b.uri ? side(beside(name(r.subtrees.uri, L, X, Y, Z), b.uri)) : bin));
    const bits = (a: Any) => { if (!a) return () => false; if (a.constant !== undefined) return () => !!a.constant; const v = j.bufferViews[a.bitstream ?? a.bufferView], d = bufs[v.buffer] as Bytes | null, s = v.byteOffset ?? 0; return (i: number) => !!d && !!(d[s + (i >> 3)] >> (i & 7) & 1); }, content = bits(j.contentAvailability?.[0] ?? j.contentAvailability), next = bits(j.childSubtreeAvailability);
    for (let l = 0, s = 0; l < D; s += B ** l, l++) for (let i = 0; i < B ** l && L + l < (r.availableLevels ?? 99); i++) if (content(s + i)) { const [x, y, z] = near(i), k = 2 ** l; has.set(id(L + l, X * k + x, Y * k + y, Z * k + z), { l: L + l, x: X * k + x, y: Y * k + y, z: Z * k + z }); }
    if (L + D < (r.availableLevels ?? 99)) for (let i = 0; i < B ** D; i++) if (next(i)) { const [x, y, z] = near(i), k = 2 ** D; todo.push([L + D, X * k + x, Y * k + y, Z * k + z]); }
  }
  let l = [...has.values()]; if ((t.refine ?? 'REPLACE').toUpperCase() !== 'ADD') { const deep = [...new Set(l.map(q => q.l))].sort((a, b) => b - a), limit = deep.find(d => l.filter(q => q.l === d).length <= most) ?? 0; l = l.filter(q => q.l <= limit); const up = new Set<string>(); for (const q of l) for (let a = q.l - 1, x = q.x >> 1, y = q.y >> 1, z = q.z >> 1; a >= 0; a--, x >>= 1, y >>= 1, z >>= 1) up.add(id(a, x, y, z)); l = l.filter(q => !up.has(id(q.l, q.x, q.y, q.z))); }
  return l.sort((a, b) => a.l - b.l).slice(0, most).map(q => name(t.content.uri, q.l, q.x, q.y, q.z));
}
export async function readZipped(b: Bytes) { const z = new Zip(b), side: Side = async p => z.has(p) ? z.read(p) : null, f = await side('tileset.json'); if (!f) throw new Error('not a set of tiles'); return readSet(JSON.parse(decodeText(f)), side); }

/** Tiles are placed on the globe, where up is wherever that town is. This stands them upright and brings them near zero. */
export function settle(ms: Mesh[]): Mesh[] {
  const mid = (m: Mesh) => { const p = m.positions, n = p.length / 3, s = Math.max(1, n >> 6), c = [0, 0, 0]; let k = 0; for (let i = 0; i < n; i += s) { c[0] += p[i * 3]; c[1] += p[i * 3 + 1]; c[2] += p[i * 3 + 2]; k++; } return at(m.matrix ?? ONE, c[0] / k, c[1] / k, c[2] / k); };
  const l = ms.slice(0, 2000).map(mid).filter(c => c.every(Number.isFinite)); if (!l.length) return ms; const c = [0, 1, 2].map(k => l.map(p => p[k]).sort((a, b) => a - b)[l.length >> 1]), d = Math.hypot(...c); if (d < 6.3e6 || d > 6.45e6) return ms;
  const back = invert(level(c[0], c[1], c[2])); return ms.map(m => { const M = mul(back, m.matrix ?? ONE), p = m.positions, big = Math.max(Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2])) > 1e5; if (!big) return { ...m, matrix: M }; const o = new Float32Array(p.length); for (let i = 0; i < p.length; i += 3) o.set(at(M, p[i], p[i + 1], p[i + 2]), i); let nor = m.normals; if (nor) { nor = nor.slice(); for (let i = 0; i < nor.length; i += 3) for (let k = 0, [x, y, z] = [nor[i], nor[i + 1], nor[i + 2]]; k < 3; k++) nor[i + k] = M[k] * x + M[4 + k] * y + M[8 + k] * z; } return { ...m, positions: o, normals: nor, matrix: undefined }; });
}
