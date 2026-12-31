// 3ds Max scenes: a compound file whose Scene stream is one long list of objects that point at each other by number. What each object is, ClassDirectory3 says.
// The shapes people edited by hand are in the file. What a modifier makes of them is not, only its settings: the plain ones are redone here, the others are named.
import type { Input, Mesh, Opened } from '../../core/types.ts';
import { cfb } from '../cad-apps/cfb.ts';
import { dib } from '../cad-apps/see.ts';
import { ID, apply, build, count, euler, faces, inverse, move, mul, pictures, quat, scale, smoothed, sphere, type Mat, type Poly, type RGB } from './scene.ts';

interface Chunk { id: number; box: boolean; at: number; end: number }
interface Kind { a: number; b: number; s: number; name: string }
interface Thing { kind: Kind; at: number; end: number; id: number }
const wide = new TextDecoder('utf-16le'), NONE: Kind = { a: 0, b: 0, s: 0, name: '' };
function* chunks(b: Uint8Array, v: DataView, p: number, end: number): Generator<Chunk> {
  while (p + 6 <= end) { const id = v.getUint16(p, true); let n = v.getUint32(p + 2, true), h = 6, box = n >= 0x80000000; n &= 0x7fffffff; if (!n && !box) { if (p + 14 > end) return; h = 14; const hi = v.getUint32(p + 10, true); box = hi >= 0x80000000; n = v.getUint32(p + 6, true) + (hi & 0x7fffffff) * 2 ** 32; } if (n < h || p + n > end) return; yield { id, box, at: p + h, end: p + n }; p += n; }
}
const packed = async (b: Uint8Array) => b[0] === 0x1f && b[1] === 0x8b ? new Uint8Array(await new Response(new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : b;

type Value = { f: number; i: number; v?: RGB };
interface Shape { polys: Poly[]; note: Set<string> }
const PLAIN: Record<number, string> = { 0x10: 'Box', 0x11: 'Sphere', 0x12: 'Cylinder', 0x20: 'Torus', 0x7b21: 'Tube', 0x81f1dfc: 'Plane', 0x76bf318a: 'Pyramid' }, MESH = 0xe44f10b3, POLY = 0x1bf8338d, CONE = 0xa86c23dd;
/** Modifiers that change nothing about the shape itself. */
const HARMLESS = new Set([0xf72b1, 0xf8613, 0xf8614, 0x2df2e3a, 0xdadada6, 0x31f9c666, 0x166c301c, 0x25215824, 0x2d7e702b, 0xd727b3e, 0x332b0b1b]);

export async function max(input: Input): Promise<Opened> {
  const c = cfb(input.bytes); if (!c.has('Scene') || !c.has('ClassDirectory3')) throw new Error('This is not a 3ds Max scene.');
  const b = await packed(c.read('Scene')), v = new DataView(b.buffer, b.byteOffset, b.byteLength), kinds: Kind[] = [], cd = await packed(c.read('ClassDirectory3')), cv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
  for (const k of chunks(cd, cv, 0, cd.length)) { const o = { ...NONE }; for (const x of chunks(cd, cv, k.at, k.end)) if (x.id === 0x2060 && x.end - x.at >= 16) { o.a = cv.getUint32(x.at + 4, true); o.b = cv.getUint32(x.at + 8, true); o.s = cv.getUint32(x.at + 12, true); } else if (x.id === 0x2042) o.name = wide.decode(cd.subarray(x.at, x.end)); kinds.push(o); }
  const all: Thing[] = []; for (const top of chunks(b, v, 0, b.length)) { for (const k of chunks(b, v, top.at, top.end)) all.push({ kind: kinds[k.id] ?? NONE, at: k.at, end: k.end, id: k.id }); break; }
  const u = (p: number) => v.getUint32(p, true), f = (p: number) => { const x = v.getFloat32(p, true); return Number.isFinite(x) ? x : 0; }, inside = (t: { at: number; end: number }) => chunks(b, v, t.at, t.end), one = (t: { at: number; end: number }, id: number) => { for (const k of inside(t)) if (k.id === id) return k; }, floats = (k: Chunk, n: number) => Array.from({ length: n }, (_, i) => k.at + i * 4 + 4 <= k.end ? f(k.at + i * 4) : 0);
  /** The objects one object points at, by place. */
  const refs = (t: Thing | undefined): (Thing | undefined)[] => { const o: (Thing | undefined)[] = []; if (t) for (const k of inside(t)) { if (k.id === 0x2034) { for (let p = k.at; p + 4 <= k.end; p += 4) o.push(all[u(p)]); break; } if (k.id === 0x2035) { for (let p = k.at + 4; p + 8 <= k.end; p += 8) if (u(p) < 1000) o[u(p)] = all[u(p + 4)]; break; } } return o; };
  /** The settings of an object, by number: in the old block or in the new one. */
  const settings = (t: Thing | undefined, slot = 0): Map<number, Value> => {
    const o = new Map<number, Value>(), q = refs(t)[slot]; if (!q) return o;
    if (q.kind.s === 0x82) for (const k of inside(q)) { const w = k.id === 0x100e ? 15 : k.id === 0x0a ? 11 : 0; if (!w || k.at + w + 4 > k.end) continue; const p = k.at + w; o.set(v.getUint16(k.at, true), { f: f(p), i: v.getInt32(p, true), v: p + 12 <= k.end ? [f(p), f(p + 4), f(p + 8)] : undefined }); }
    else if (q.kind.s === 8) for (const k of inside(q)) if (k.id === 2) { let n = -1, x: Value | undefined; for (const y of inside(k)) { if (y.id === 3) n = u(y.at); else if (y.id >= 0x100 && y.id <= 0x102 && y.end - y.at >= 4) x = { f: f(y.at), i: v.getInt32(y.at, true), v: y.end - y.at >= 12 ? [f(y.at), f(y.at + 4), f(y.at + 8)] : undefined }; } if (n >= 0 && x) o.set(n, x); } return o;
  };

  /* Places */
  const held = (t: Thing | undefined, id: number, n: number): number[] | undefined => { if (!t) return; for (const k of inside(t)) { if (k.id === id) return floats(k, n); if (k.box) for (const x of inside(k)) if (x.id === id) return floats(x, n); } };
  const single = (t: Thing | undefined, or = 0, deep = 0): number => held(t, 0x2501, 1)?.[0] ?? (t && deep < 4 && t.kind.a === 0x4b4b1000 ? single(refs(t)[0], or, deep + 1) : or);
  const listed = (t: Thing) => refs(t).filter((x): x is Thing => !!x && x.kind.s === t.kind.s);
  const position = (t: Thing | undefined, deep = 0): RGB => { if (!t || deep > 4) return [0, 0, 0]; if (t.kind.a === 0x118f7e02) { const r = refs(t); return [single(r[0]), single(r[1]), single(r[2])]; } if (t.kind.a === 0x4b4b1002) return listed(t).map(x => position(x, deep + 1)).reduce<RGB>((a, x) => [a[0] + x[0], a[1] + x[1], a[2] + x[2]], [0, 0, 0]); return (held(t, 0x2503, 3) ?? [0, 0, 0]) as RGB; };
  // Max turns by a quaternion the other way round from everyone else.
  const back = (q: number[]) => quat(-q[0], -q[1], -q[2], q[3]);
  const rotation = (t: Thing | undefined, deep = 0): number[] => { if (!t || deep > 4) return ID; if (t.kind.a === 0x2012) { const r = refs(t), k = one(t, 0x1003), ORDER = ['XYZ', 'XZY', 'YZX', 'YXZ', 'ZXY', 'ZYX']; return euler(single(r[0]), single(r[1]), single(r[2]), ORDER[k ? u(k.at) : 0] ?? 'XYZ'); } if (t.kind.a === 0x4b4b1003) return listed(t).map(x => rotation(x, deep + 1)).reduce((a, x) => mul(x, a), ID); const q = held(t, 0x2504, 4); return q ? back(q) : ID; };
  const stretch = (s: number[]) => { const q = s.slice(3, 7), t = q.some(x => x) ? back(q) : ID; return mul(t, mul(scale(s[0], s[1], s[2]), inverse(t))); };
  const sized = (t: Thing | undefined, deep = 0): number[] => { if (!t || deep > 4) return ID; if (t.kind.a === 0x4b4b1004) return listed(t).length ? sized(listed(t)[0], deep + 1) : ID; const s = held(t, 0x2505, 7); return s ? stretch(s) : ID; };
  const placed = (t: Thing | undefined): number[] => { if (!t) return ID; const r = refs(t); if (t.kind.a === 0x2005) return mul(move(...position(r[0])), mul(rotation(r[1]), sized(r[2]))); if (t.kind.a === 0x2006) return mul(move(...position(r[1])), sized(r[3])); return ID; };

  /* Shapes */
  const corners = (n: number, list: (i: number) => number) => (at: Uint32Array) => { const o = new Float32Array(at.length * 2); for (let i = 0; i < at.length; i++) { const p = list(at[i]); if (at[i] < n) { o[i * 2] = f(p); o[i * 2 + 1] = 1 - f(p + 4); } } return o; };
  function triangles(t: Thing): Poly | undefined {
    const m = one(t, 0x8fe); if (!m) return; const P = one(m, 0x914), F = one(m, 0x912); if (!P || !F) return; const n = Math.min(u(P.at), (P.end - P.at - 4) / 12 | 0), k = Math.min(u(F.at), (F.end - F.at - 4) / 20 | 0), p = new Float32Array(n * 3), w = new Uint32Array(k * 3), groups = new Uint32Array(k), mat = new Uint32Array(k);
    for (let i = 0; i < n * 3; i++) p[i] = f(P.at + 4 + i * 4); for (let i = 0; i < k; i++) { const q = F.at + 4 + i * 20; for (let j = 0; j < 3; j++) w[i * 3 + j] = u(q + j * 4); groups[i] = u(q + 12); mat[i] = v.getUint16(q + 18, true); }
    const at = Uint32Array.from({ length: k + 1 }, (_, i) => i * 3), T = one(m, 0x2394), U = one(m, 0x2396); let uv: Float32Array | undefined; if (T && U && u(U.at) === k && U.end - U.at >= 4 + k * 12) uv = corners(Math.min(u(T.at), (T.end - T.at - 4) / 12 | 0), i => T.at + 4 + i * 12)(Uint32Array.from({ length: k * 3 }, (_, i) => u(U.at + 4 + i * 4)));
    return { p, v: w, at, uv, mat, groups };
  }
  function polygons(m: Chunk): Poly | undefined {
    const P = one(m, 0x100), F = one(m, 0x11a); if (!P || !F) return; const n = Math.min(u(P.at), (P.end - P.at - 4) / 16 | 0), p = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) p[i * 3 + j] = f(P.at + 8 + i * 16 + j * 4);
    const k = u(F.at), list: number[][] = [], groups: number[] = [], mat: number[] = []; let q = F.at + 4, unread = 0;
    for (let i = 0; i < k && q + 6 <= F.end; i++) { const d = u(q); if (d > 1e5 || q + 6 + d * 4 > F.end) { unread = 1; break; } const l: number[] = []; for (let j = 0; j < d; j++) l.push(u(q + 4 + j * 4)); q += 4 + d * 4; const g = v.getUint16(q, true); q += 2; let s = 0, id = 0; if (g & 1) q += 4; if (g & 8) { id = v.getUint16(q, true); q += 2; } if (g & 16) { s = u(q); q += 4; } if (g & 32) q += Math.max(0, d - 3) * 8; list.push(l); groups.push(s); mat.push(id); }
    if (unread) return; const x = faces(list), T = one(m, 0x128), U = one(m, 0x12b); let uv: Float32Array | undefined;
    if (T && U) { const ix = new Uint32Array(x.v.length); let a = U.at, i = 0, ok = true; for (const l of list) { if (a + 4 > U.end || u(a) !== l.length || a + 4 + l.length * 4 > U.end) { ok = false; break; } a += 4; for (let j = 0; j < l.length; j++, a += 4) ix[i++] = u(a); } if (ok) uv = corners(Math.min(u(T.at), (T.end - T.at - 4) / 12 | 0), i => T.at + 4 + i * 12)(ix); }
    // Deleted faces stay in the list with nothing in them.
    return { p, ...x, uv, mat, groups };
  }
  /** Rings of points turned around the upright axis. */
  const lathe = (ring: [number, number][], n: number, closed = false): Poly => { const p: number[] = [], l: number[][] = [], k = ring.length; for (const [r, z] of ring) for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI; p.push(Math.cos(a) * r, Math.sin(a) * r, z); } for (let j = 0; j < (closed ? k : k - 1); j++) for (let i = 0; i < n; i++) { const q = (j + 1) % k, h = (i + 1) % n; l.push([j * n + i, j * n + h, q * n + h, q * n + i]); } if (!closed) l.push(Array.from({ length: n }, (_, i) => n - 1 - i), Array.from({ length: n }, (_, i) => (k - 1) * n + i)); return { p, ...faces(l), smooth: true, crease: .7 }; };
  function plain(t: Thing): Poly | undefined {
    const s = settings(t), x = (i: number, or = 0) => s.get(i)?.f ?? or, n = (i: number, or: number) => Math.max(3, Math.min(200, s.get(i)?.i ?? or)); if (!s.size) return; const what = t.kind.a === 0 && t.kind.b ? 'Sphere' : t.kind.a === CONE ? 'Cone' : PLAIN[t.kind.a];
    if (what === 'Box' || what === 'Plane' || what === 'Pyramid') { const l = (what === 'Pyramid' ? x(1) : x(0)) / 2, w = (what === 'Pyramid' ? x(0) : x(1)) / 2, h = x(2), base = [-w, -l, 0, w, -l, 0, w, l, 0, -w, l, 0]; if (what === 'Plane') return { p: base, ...faces([[0, 1, 2, 3]]) }; if (what === 'Pyramid') return { p: [...base, 0, 0, h], ...faces([[3, 2, 1, 0], [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]]) }; return { p: [...base, -w, -l, h, w, -l, h, w, l, h, -w, l, h], ...faces([[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) }; }
    if (what === 'Sphere') { const g = sphere(x(0), t.kind.a ? Math.max(4, n(1, 32) >> 1) : 16), p = Float32Array.from(g.p as number[]); for (let i = 0; i < p.length; i += 3) { const y = p[i + 1]; p[i + 1] = -p[i + 2]; p[i + 2] = y; } return { ...g, p, smooth: true }; }
    if (what === 'Cylinder') return lathe([[x(0), 0], [x(0), x(1)]], n(4, 18)); if (what === 'Cone') return lathe([[x(0), 0], [x(1), x(2)]], n(5, 24)); if (what === 'Tube') return lathe([[x(0), 0], [x(0), x(2)], [x(1), x(2)], [x(1), 0]], n(5, 18) < 4 ? n(3, 18) : n(5, 18), true);
    if (what === 'Torus') { const k = n(5, 12); return lathe(Array.from({ length: k }, (_, i) => { const a = i / k * 2 * Math.PI; return [x(0) + Math.cos(a) * x(1), Math.sin(a) * x(1)]; }), n(4, 24), true); }
  }
  const moved = (g: Poly, m: number[], turned = false): Poly => { const p = new Float32Array(g.p.length); for (let i = 0; i < p.length; i += 3) p.set(apply(m, g.p[i], g.p[i + 1], g.p[i + 2]), i); if (!turned) return { ...g, p }; const w = Uint32Array.from(g.v as ArrayLike<number>), uv = g.uv && Float32Array.from(g.uv); for (let q = 0; q + 1 < g.at.length; q++) for (let i = g.at[q], j = g.at[q + 1] - 1, k = i, z = j; i <= z; i++, j--) { w[i] = g.v[k + z - i]; if (uv) { uv[i * 2] = g.uv![(k + z - i) * 2]; uv[i * 2 + 1] = g.uv![(k + z - i) * 2 + 1]; } } return { ...g, p, v: w, uv }; };
  const known = new Map<Thing, Shape>();
  function shape(t: Thing | undefined, deep = 0): Shape {
    const o: Shape = { polys: [], note: new Set() }; if (!t || deep > 20) return o; const old = known.get(t); if (old) return old; known.set(t, o); const add = (g: Poly | undefined) => { if (g && g.at.length > 1) o.polys.push(g); };
    if (t.id === 0x2032 || t.id === 0x2033) {
      const r = refs(t), base = shape(r[r.length - 1], deep + 1), where: (Chunk | undefined)[] = [...inside(t)].filter(k => k.id === 0x2500); o.polys = base.polys.slice(); for (const n of base.note) o.note.add(n);
      for (let i = r.length - 2; i >= 0; i--) {
        const m = r[i]; if (!m) continue; const k = m.kind, q = where[i] && one(where[i]!, 0x2510), C = q && q.end - q.at >= 48 ? (() => { const x = floats(q, 12); return [x[0], x[1], x[2], 0, x[3], x[4], x[5], 0, x[6], x[7], x[8], 0, x[9], x[10], x[11], 1]; })() : ID;
        if (k.a === 0x2d7e702b) { const s = settings(m), axis = s.get(0)?.i ?? 0, T = mul(inverse(C), placed(refs(m)[1])), M = mul(T, mul(scale(...[0, 1, 2].map(j => j === axis ? -1 : 1) as RGB), inverse(T))); o.polys = o.polys.flatMap(g => [g, moved(g, M, true)]); }
        else if (k.a === 0x25215824) { const M = mul(inverse(C), mul(placed(refs(m)[0]), C)); o.polys = o.polys.map(g => moved(g, M)); }
        else if (k.a === 0xd727b3e) { const s = settings(m).get(0)?.i ?? 1; if (s > 0) o.polys = o.polys.map(g => { const { groups, ...h } = g; return { ...smoothed(h, Math.min(2, s)), smooth: true }; }); }
        else if (k.a === 0x79aa6e1d) { let g: Poly | undefined; const look = (x: Chunk, d: number) => { for (const y of inside(x)) if (y.box) { if (one(y, 0x100) && one(y, 0x11a)) g = polygons(y) ?? g; else if (d < 6) look(y, d + 1); } }; if (where[i]) look(where[i]!, 0); if (g) o.polys = [g]; else o.note.add(k.name || 'Edit Poly'); }
        else if (!HARMLESS.has(k.a) && k.s) o.note.add(k.name);
      } return o;
    }
    if (t.kind.a === MESH) add(triangles(t)); else if (t.kind.a === POLY) { const m = one(t, 0x8fe); if (m) add(polygons(m)); } else if (t.kind.s === 0x10 && t.kind.name) { const g = plain(t); if (g) add(g); else if (t.kind.a !== 0x1020) o.note.add(t.kind.name); } return o;
  }

  /* Materials */
  const mats: Mat[] = [], used = new Map<Thing, Mat>(), pictured = new Set<Mat>(), asset = c.paths.find(p => /FileAssetMetaData\d?$/.test(p)), assets = asset ? c.read(asset) : new Uint8Array(), FILE = /[^\0-\x1f"<>|]{1,250}\.(?:png|jpe?g|tga|bmp|tiff?|gif|dds|psd|exr)/i;
  /** The picture a map shows: its path, or since 2010 a number to look up in the list of files next to the scene. */
  const named = (t: { at: number; end: number } | undefined, deep = 0): string | undefined => { if (t) for (const k of inside(t)) { let s: string | undefined; if (k.id === 0x1230) s = FILE.exec(wide.decode(b.subarray(k.at, k.end)))?.[0]; else if (k.id === 0x1260 && k.end - k.at === 16) { for (let p = 0; p + 16 < assets.length && !s; p++) { let i = 0; while (i < 16 && assets[p + i] === b[k.at + i]) i++; if (i === 16) s = FILE.exec(wide.decode(assets.subarray(p + 16, p + 1200)))?.[0]; } } else if (k.box && deep < 3) s = named(k, deep + 1); if (s) return s; } };
  const material = (t: Thing): Mat => {
    let m = used.get(t); if (m) return m; m = { rough: .6 }; used.set(t, m); mats.push(m); for (const k of inside(t)) if (k.box) { const n = one(k, 0x4001); if (n) m.name = wide.decode(b.subarray(n.at, n.end)); }
    const r = refs(t), find = (o: (Thing | undefined)[]) => { for (let i = 0; i < o.length; i++) if (o[i]?.kind.s === 0x82) { const s = settings({ ...t }, i), c = s.get(1)?.v ?? s.get(0)?.v; if (c && c.every(x => x >= 0 && x <= 1)) return c; } };
    if (t.kind.a === 2) { const sh = r.find(x => x?.kind.s === 0x10b0), c = sh && settings(sh).get(1)?.v; if (c) m.color = c; const map = r.find(x => x?.kind.s === 0x1080), pic = map && refs(map)[3]; if (pic?.kind.a === 0x240) { pictured.add(m); m.file = refs(pic).map(x => named(x)).find(Boolean); } } else if (t.kind.a === 0x37bf3f2f) { const c = r.map((x, i) => x?.kind.s === 0x82 ? settings(t, i).get(0)?.v : undefined).find(Boolean); if (c) m.color = c; } else m.color = find(r); return m;
  };

  /* Everything in its place */
  const nodes = all.filter(t => t.kind.s === 1 && t.kind.a === 1), ways = new Map<Thing, number[]>(), way = (t: Thing | undefined, deep = 0): number[] => { if (!t || t.kind.a !== 1 || t.kind.s !== 1 || deep > 500) return ID; let m = ways.get(t); if (m) return m; const up = one(t, 0x960); ways.set(t, ID); m = mul(way(up && all[u(up.at)], deep + 1), placed(refs(t)[0])); ways.set(t, m); return m; };
  const plan: { polys: Poly[]; mats: Mat[]; matrix: number[]; name?: string; sheet: boolean }[] = [], missing = new Map<string, number>();
  for (const t of nodes) {
    const r = refs(t), o = r[1]; if (!o) continue; const s = shape(o); for (const n of s.note) missing.set(n, (missing.get(n) ?? 0) + 1); if (!s.polys.length) continue;
    const name = one(t, 0x962), pos = one(t, 0x96a), rot = one(t, 0x96b), sc = one(t, 0x96c), wire = one(t, 0x974), own = mul(move(...(pos ? floats(pos, 3) : [0, 0, 0]) as RGB), mul(rot ? back(floats(rot, 4)) : ID, sc ? stretch(floats(sc, 7)) : ID)), q = r[3];
    const line = wire ? u(wire.at) : 0xb0b0b0, plainMat: Mat = { color: [(line & 255) / 255, (line >> 8 & 255) / 255, (line >> 16 & 255) / 255], rough: .6 }, sub = q?.kind.a === 0x200 ? refs(q).filter(x => x?.kind.s === 0xc00).map(x => material(x!)) : q ? [material(q)] : [plainMat];
    plan.push({ sheet: s.polys.length === 1 && s.polys[0].at.length === 2, polys: s.polys, mats: sub.length ? sub : [plainMat], matrix: mul(way(t), own), name: name && wide.decode(b.subarray(name.at, name.end)) });
  }
  const lost = await pictures(mats, input), meshes: Mesh[] = [];
  // Flat sheets with a picture on them are what people model after. Without the picture they only stand in the way.
  const left = plan.filter(p => !(p.sheet && pictured.has(p.mats[0]) && !p.mats[0].texture)), drawn = left.length ? left : plan; for (const p of drawn) for (const g of p.polys) { const n = p.mats.length; meshes.push(...build(g.mat ? { ...g, mat: Uint32Array.from(g.mat, x => n > 1 ? x % n : 0) } : g, p.mats, p.matrix, p.name)); }
  const sum = c.paths.find(p => /SummaryInformation$/.test(p) && !/Document/.test(p)), d = sum && c.read(sum); let seen: ReturnType<typeof dib> = null; if (d) for (let p = 0; p + 40 < Math.min(d.length, 4000) && !seen; p++) if (d[p] === 40 && !d[p + 1] && !d[p + 2] && !d[p + 3]) seen = dib(d, p);
  const also: Opened['also'] = seen ? [{ name: 'Saved preview', view: { kind: 'image', ...seen } }] : undefined, notes = [...missing.keys()].slice(0, 6).join(', '), facts = { Objects: drawn.length || undefined, 'Not applied': notes || undefined, Pictures: lost ? `${lost} not next to the file` : undefined }, good = meshes.filter(m => m.positions.length >= 9);
  if (good.length) return { view: { kind: 'mesh', meshes: good, up: 'z' }, also, facts: { ...facts, Triangles: count(good) } }; if (seen) return { view: also![0].view, facts: { Shown: 'Saved preview only', ...facts } }; throw new Error('Nothing to draw in this scene.');
}
