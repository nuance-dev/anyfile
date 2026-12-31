// Cinema 4D since version 6: one long run of tagged values, with chunks inside chunks. Worked out from files saved both ways, binary and XML.
import type { Bytes, Input, Mesh, Opened, View } from '../../core/types.ts';
import { Reader, ascii } from '../../core/bytes.ts';
import { ID, build, count, faces, inverse as inverseOf, mul, picture, pictures, smoothed, sphere, type Mat, type Poly, type RGB } from './scene.ts';

interface Val { t: number; v: number | number[] | Bytes }
class Chunk { readonly id: number; readonly level: number; items: (Val | Chunk)[] = []; constructor(id: number, level: number) { this.id = id; this.level = level; } get kids() { return this.items.filter((i): i is Chunk => i instanceof Chunk); } get vals() { return this.items.filter((i): i is Val => !(i instanceof Chunk)); } of(id: number) { return this.kids.filter(k => k.id === id); } one(id: number) { return this.kids.find(k => k.id === id); } find(id: number): Chunk | undefined { for (const k of this.kids) { if (k.id === id) return k; const f = k.find(id); if (f) return f; } } blobs(t: number) { return this.vals.filter(v => v.t === t).map(v => v.v as Bytes); } nums(t: number) { return this.vals.filter(v => v.t === t).map(v => v.v as number); } vecs() { return this.vals.filter(v => v.t === 0x17).map(v => v.v as number[]); } }
const LIST = 110100, BASE = 110052, INFO = 110050, BAG = 132;

function read(b: Bytes) {
  const wide = b[0] === 0x51, r = new Reader(b, false, wide ? 13 : 8), root = new Chunk(0, 0), stack = [root], f = (n: number) => Array.from({ length: n }, () => wide ? r.f64() : r.f32()); let budget = 2e7;
  try {
    while (!r.end && budget-- > 0) {
      const t = r.u8(), top = stack[stack.length - 1]; let v: Val['v'];
      if (t === 1) { const k = new Chunk(r.u32(), r.u32()); top.items.push(k); stack.push(k); if (stack.length > 4000) throw new Error('damaged'); continue; } if (t === 2) { if (stack.length === 1) break; stack.pop(); if (stack.length === 1) break; continue; }
      if (t >= 0x0b && t <= 0x0d || t === 0x15) v = r.u8(); else if (t === 0x0e) v = r.i16(); else if (t === 0x0f || t === 0x10) v = r.i32(); else if (t === 0x11 || t === 0x12) v = r.i64(); else if (t === 0x13) v = f(1)[0]; else if (t === 0x14) v = r.f64(); else if (t === 0x16) v = f(2); else if (t === 0x17) v = f(3); else if (t === 0x18) v = f(3); else if (t === 0x19) v = f(12); else if (t >= 0x80 && t <= 0x8f) v = r.bytes(r.u32()); else throw new Error(`unknown value ${t}`);
      top.items.push({ t, v });
    }
  } catch (e) { if (!root.items.length) throw e; }
  return root;
}
const wideText = (b: Bytes | undefined) => { if (!b) return ''; let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i] << 8 | b[i + 1]); return s.replace(/\0/g, ''); };
type Bag = Map<number, number | number[] | Bytes | Chunk>;
/** Settings: numbered values, packed in one block at first and written out as a chunk later. */
function bag(c: Chunk | undefined): Bag {
  const m: Bag = new Map(); if (!c) return m; const k = c.one(BAG), raw = c.blobs(0x84)[0];
  if (k) { const l = k.items; for (let i = 1; i + 2 < l.length; i += 3) { const id = l[i] as Val, v = l[i + 2]; if (id instanceof Chunk || typeof id.v !== 'number') break; m.set(id.v, v instanceof Chunk ? v : v.v); } }
  else if (raw) { const r = new Reader(raw, false, 5); try { while (r.left > 6) { const id = r.i32(); if (id === -1) break; r.skip(1); const t = r.u8(); m.set(id, t === 0x0f ? r.i32() : t === 0x13 ? r.f32() : t === 0x15 ? r.u8() : t === 0x17 ? [r.f32(), r.f32(), r.f32()] : t === 0x16 ? [r.f32(), r.f32()] : t >= 0x80 ? r.bytes(r.u32()) : r.skip(1e9) && 0); } } catch { /* keeps what it got */ } }
  return m;
}
const link = (c: Chunk, word: string): string | undefined => { for (const i of c.items) { if (i instanceof Chunk) { const f = link(i, word); if (f) return f; } else if (i.t === 0x80 && i.v instanceof Uint8Array && ascii(i.v, 0, word.length) === word) { const s = [...i.v.subarray(6)].map(x => x.toString(16).padStart(2, '0')).join(''); if (/[1-9a-f]/.test(s)) return s; } } };
/** heading, pitch, bank */
const hpb = (p: number[], s: number[], a: number[]) => { const cn = Math.cos(a[0]), sn = Math.sin(a[0]), ck = Math.cos(a[1]), sk = Math.sin(a[1]), cs = Math.cos(a[2]), ss = Math.sin(a[2]); return [(cn * cs - sn * sk * ss) * s[0], -ck * ss * s[0], (sn * cs + cn * sk * ss) * s[0], 0, (cn * ss + sn * sk * cs) * s[1], ck * cs * s[1], (sn * ss - cn * sk * cs) * s[1], 0, -sn * ck * s[2], sk * s[2], cn * ck * s[2], 0, p[0], p[1], p[2], 1]; };
/** Number columns of newer files: the first byte says what kind. */
const column = (b: Bytes): number[] => { const r = new Reader(b, false, 1), k = b[0], o: number[] = []; const w = k === 6 ? 8 : 4; while (r.left >= w) o.push(k === 6 ? r.f64() : k === 5 ? r.f32() : r.i32()); return o; };
const NOT: Record<number, string> = { 5116: 'extrusions', 5117: 'lathes', 5118: 'sweeps', 5107: 'lofts', 5125: 'metaballs', 1018544: 'clones', 5150: 'arrays', 5165: 'tubes', 5162: 'cones', 5163: 'rings', 5164: 'discs', 5170: 'cylinders', 5168: 'planes', 5161: 'platonic solids', 5167: 'pyramids', 5166: 'figures', 5169: 'landscapes', 5171: 'capsules', 5172: 'oil tanks', 5173: 'relief', 5174: 'single polygons', 5151: 'cuts' };

export async function c4d(input: Input): Promise<Opened> {
  const b = input.bytes; if (ascii(b, 1, 7) !== 'C4DC4D6') throw new Error('not a Cinema 4D file of version 6 or later'); const top = read(b), doc = top.kids[0]; if (!doc) throw new Error('This Cinema 4D file is damaged.'); const skipped = new Set<string>();
  /* Materials */
  const mats: Mat[] = [], byKey = new Map<string, Mat>(), walkMats = (c: Chunk, deep: number) => {
    for (const k of c.kids) if (k.id === 5703 && !k.level && (k.one(INFO) || k.kids.some(x => x.id === 110012))) { const paintOf = k.find(5704), v = paintOf?.vecs()[0], bright = paintOf?.nums(0x13)[0] ?? 1, info = k.one(INFO), name = wideText(k.one(110012)?.blobs(0x82)[0] ?? info?.find(INFO)?.blobs(0x82)[0] ?? info?.blobs(0x82)[0]), file = wideText(paintOf?.blobs(0x82)[0] ?? paintOf?.blobs(0x83)[0]), m: Mat = { name, rough: .55, color: v ? v.map(x => Math.min(1, Math.max(0, x * bright))) as RGB : [.8, .8, .8], file: file || undefined }; mats.push(m); const key = link(k, 'agoal'); if (key) byKey.set(key, m); } else if (deep < 4) walkMats(k, deep + 1);
  }; walkMats(doc, 0);

  /* Shapes */
  const tags = (o: Chunk, id: number) => (o.one(110108)?.one(LIST)?.of(id) ?? []), own = (t: Chunk) => t.of(t.id)[0] ?? t;
  const mesh = (o: Chunk): Poly | null => {
    const pt = tags(o, 5600)[0], ft = tags(o, 5604)[0]; if (!pt || !ft) return null; const pc = own(pt), fc = own(ft); let p: number[] = [], l: number[][] = [];
    const cols = pc.blobs(0x8c); if (cols.length >= 3) { const c = cols.slice(0, 3).map(column), n = c[0].length; for (let i = 0; i < n; i++) p.push(c[0][i], c[1][i] ?? 0, c[2][i] ?? 0); } else { const raw = pc.blobs(0x85)[0]; if (!raw) return null; const r = new Reader(raw, false); while (r.left >= 4) p.push(r.f32()); }
    const fcols = fc.blobs(0x8c), quad = (a: number, b: number, c: number, d: number) => l.push(c === d ? [a, b, c] : [a, b, c, d]); if (fcols.length >= 4) { const c = fcols.slice(0, 4).map(column); for (let i = 0; i < c[0].length; i++) quad(c[0][i], c[1][i], c[2][i], c[3][i]); } else { const raw = fc.blobs(0x86)[0]; if (!raw) return null; const r = new Reader(raw, false), small = r.u32() === 1; while (r.left >= (small ? 8 : 16)) small ? quad(r.u16(), r.u16(), r.u16(), r.u16()) : quad(r.i32(), r.i32(), r.i32(), r.i32()); }
    const { v, at } = faces(l), ut = tags(o, 5671)[0]; let uv: Float32Array | undefined; if (ut) { const uc = own(ut), f = uc.blobs(0x85)[0], c = uc.blobs(0x8c)[0], step = f ? 3 : 2, src = f ?? c?.subarray(1); if (src && src.length >= l.length * step * 16) { const r = new Reader(src, false); uv = new Float32Array(v.length * 2); for (let i = 0; i < l.length; i++) for (let j = 0; j < l[i].length; j++) { r.seek((i * 4 + j) * step * 4); uv[(at[i] + j) * 2] = r.f32(); uv[(at[i] + j) * 2 + 1] = r.f32(); } } }
    const ph = tags(o, 5612)[0], angle = bag(ph?.one(110060) ?? ph?.one(INFO)).get(1000); return { p, v, at, uv, smooth: !!ph, crease: ph ? typeof angle === 'number' ? angle : 1.4 : undefined };
  };
  const box = (s: number[]): Poly => { const [x, y, z] = s.map(k => k / 2); return { p: [-x, -y, -z, x, -y, -z, x, y, -z, -x, y, -z, -x, -y, z, x, -y, z, x, y, z, -x, y, z], ...faces([[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]]), smooth: false }; };

  /* The tree of objects */
  const named = new Map<string, Chunk>(), index = (c: Chunk, deep: number) => { for (const k of c.kids) { if (k.one(BASE)) { const i = k.one(INFO), key = i && link(i, 'agoal'); if (key) named.set(key, k); } if (deep < 300) index(k, deep + 1); } }; index(doc, 0);
  const todo: { g: Poly; mat: Mat | undefined; m: number[]; name: string }[] = [], FLIP = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1]; let budget = 50000, objects = 0;
  const go = (o: Chunk, up: number[], mat: Mat | undefined, soft: number, deep: number) => {
    if (budget-- < 0 || deep > 300) return; const base = o.one(BASE); if (!base) return; const v = base.vecs(), m = v.length >= 3 ? mul(up, hpb(v[0], v[1], v[2])) : up, set = bag(base), name = wideText(base.blobs(0x82)[0] ?? o.one(INFO)?.find(INFO)?.blobs(0x82)[0]);
    const vis = base.nums(0x0f); if (vis[0] === 1 && deep > 0) { for (const k of o.one(LIST)?.kids ?? []) go(k, m, mat, soft, deep + 1); return; }
    for (const t of tags(o, 5616)) { const key = link(t, 'alias'), x = key ? byKey.get(key) : mats.length === 1 ? mats[0] : undefined; if (x) { mat = x; break; } }
    let g: Poly | null = null; if (o.id === 5100 || tags(o, 5604).length) g = mesh(o); else if (o.id === 5159 && Array.isArray(set.get(1100))) g = box(set.get(1100) as number[]); else if (o.id === 5160 && typeof set.get(1110) === 'number') g = sphere(set.get(1110) as number, 18); else if (NOT[o.id]) skipped.add(NOT[o.id]);
    if (g) { objects++; todo.push({ g: soft ? smoothed({ ...g, crease: undefined, smooth: true }, soft) : g, mat, m, name }); }
    if (o.id === 5126) { const key = link(base, 'alias'), t = key ? named.get(key) : undefined; if (t && t !== o) { const q = t.one(BASE)!.vecs(); if (q.length >= 3) go(t, mul(m, inverseOf(hpb(q[0], q[1], q[2]))), mat, soft, deep + 30); } return; }
    const inner = o.id === 1007455 ? 2 : soft, kids = o.one(LIST)?.kids ?? [], from = todo.length; for (const k of o.id === 5116 || o.id === 5117 || o.id === 5118 || o.id === 5107 ? [] : kids) go(k, m, mat, inner, deep + 1);
    if (o.id === 5142) { const plane = set.get(1000), a = plane === 0 ? 2 : plane === 1 ? 0 : 1, s = ID.slice(); s[a * 5] = -1; const M = mul(mul(m, s), inverseOf(m)); for (const t of todo.slice(from)) todo.push({ ...t, m: mul(M, t.m) }); }
  };
  for (const r of doc.of(110107)) for (const o of r.one(LIST)?.kids ?? []) go(o, FLIP, undefined, 0, 0); if (!todo.length) for (const c of doc.kids) for (const o of c.one(LIST)?.kids ?? []) if (o.one(BASE)) go(o, FLIP, undefined, 0, 0);
  const missing = await pictures(todo.map(t => t.mat), input), meshes: Mesh[] = todo.flatMap(t => build(t.g, [t.mat ?? { color: [.8, .8, .8], rough: .6 }], t.m, t.name));
  let thumb: View | undefined; for (const c of doc.of(110024)) { const p = picture(c.blobs(0x81)[0]); if (p) thumb = { kind: 'image', w: p.w, h: p.h, blob: p.blob }; } const version = doc.one(110024)?.nums(0x0f)[0];
  const facts = { Made: version ? `Cinema 4D, version ${version > 20000 ? 'R' + (version / 1000 | 0) : (version / 1000).toFixed(1)}` : undefined, Objects: objects || undefined, Triangles: meshes.length ? count(meshes) : undefined, 'Not shown': skipped.size ? [...skipped].slice(0, 4).join(', ') : undefined, Pictures: missing ? `${missing} not next to the file` : undefined };
  if (!meshes.length) { if (thumb) return { view: thumb, facts: { ...facts, Shown: 'the saved preview' } }; throw new Error('This scene has nothing that can be drawn here.'); }
  return { view: { kind: 'mesh', meshes, up: 'y' }, facts, also: thumb ? [{ name: 'Preview', view: thumb }] : undefined };
}
