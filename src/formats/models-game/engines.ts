import { ascii, decodeText, Reader, Xml } from '../../core/bytes.ts';
import type { Input, Mesh, Opened } from '../../core/types.ts';
import { at, bad, bones, chain, count, FACE_X, type Mat, model, mul, ONE, Skins, Soup, stem, strip, tidy, trs, turn, type V3 } from './kit.ts';

const skeleton = (places: V3[], parents: ArrayLike<number>, up: 'y' | 'z', matrix?: Mat) => places.length > 2 ? [{ name: 'Skeleton', view: { kind: 'mesh' as const, up, meshes: bones(places, parents, matrix ? { matrix } : {}) } }] : [];
const spots = (m: Mat[]) => m.map(x => [x[12], x[13], x[14]] as V3);
const nums = (s: string) => (s.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);

/* MilkShape 3D */
export async function ms3d(input: Input): Promise<Opened> {
  const b = input.bytes, L = b.length, r = new Reader(b, true, 10), ver = r.i32(); if (ver !== 3 && ver !== 4) bad('This version of the format is not known.'); const nv = count(r.u16(), 15, L), V: V3[] = []; for (let i = 0; i < nv; i++) { r.skip(1); V.push([r.f32(), r.f32(), r.f32()]); r.skip(2); }
  const nt = count(r.u16(), 70, L), T: { v: number[]; n: number[]; s: number[] }[] = []; for (let i = 0; i < nt; i++) { r.skip(2); const v = [r.u16(), r.u16(), r.u16()], n = Array.from({ length: 9 }, () => r.f32()), s = Array.from({ length: 6 }, () => r.f32()); r.skip(2); T.push({ v, n, s }); }
  const G = Array.from({ length: count(r.u16(), 36, L) }, () => { r.skip(1); const name = tidy(r.text(32)), n = count(r.u16(), 2, L); return { name, t: Array.from({ length: n }, () => r.u16()), m: r.i8() }; }), M = Array.from({ length: count(r.u16(), 361, L) }, () => { const name = tidy(r.text(32)); r.skip(16); const color: V3 = [r.f32(), r.f32(), r.f32()]; r.skip(4 + 32 + 4); const opacity = r.f32(); r.skip(1); const tex = tidy(r.text(128)); r.skip(128); return { name, color, opacity, tex }; });
  const skins = new Skins(input, ['bmp', 'jpg', 'tga']), out: Mesh[] = []; for (const g of G) { const s = new Soup(), o = s.of(g.name); for (const k of g.t) { const t = T[k] ?? bad(); for (let j = 0; j < 3; j++) { o.p.push(...V[t.v[j]] ?? bad()); o.n.push(t.n[j * 3], t.n[j * 3 + 1], t.n[j * 3 + 2]); o.t.push(t.s[j], t.s[j + 3]); } } const m = M[g.m], texture = m?.tex ? await skins.first([m.tex], true) : undefined; out.push(...s.meshes(() => ({ color: texture ? undefined : m?.color, opacity: m && m.opacity > .02 ? m.opacity : 1, texture }))); }
  return model(out, 'y', { Parts: G.length, Materials: M.length || undefined, 'Picture not found': skins.note });
}

/* Blitz3D: left-handed, so x is turned over */
export async function b3d(input: Input): Promise<Opened> {
  const r = new Reader(input.bytes, true, 4), end = Math.min(input.bytes.length, 8 + r.i32()); r.skip(4); const tex: { file: string; s: number[] }[] = [], brush: { color: V3; opacity: number; tex: number }[] = [], out: { m: Mesh; b: number }[] = [], places: V3[] = [], parents: number[] = []; let frames = 0, keys = 0;
  const node = (stop: number, world: Mat, parent: number, depth: number) => {
    if (depth > 400) bad(); r.cstr(); const t: V3 = [r.f32(), r.f32(), r.f32()], s = [r.f32(), r.f32(), r.f32()], w = r.f32(), q = [r.f32(), r.f32(), r.f32(), w], m = mul(world, trs(t, q, s)); let me = parent, v: { p: Float32Array; n?: Float32Array; c?: Float32Array; t?: Float32Array } | undefined, mb = -1;
    const isBone = () => { if (me === parent) { places.push([-m[12], m[13], m[14]]); parents.push(parent); me = places.length - 1; } };
    const each = (stop: number, meshy: boolean) => { while (r.pos + 8 <= stop) {
      const id = r.str(4), e = r.i32() + r.pos; if (e < r.pos || e > stop) bad();
      if (id === 'MESH') { mb = r.i32(); each(e, true); } else if (id === 'NODE') node(e, m, me, depth + 1); else if (id === 'BONE') isBone(); else if (id === 'KEYS') keys++; else if (id === 'ANIM') { r.skip(4); frames = r.i32(); }
      else if (id === 'VRTS' && meshy) { const f = r.i32(), sets = r.i32(), n = r.i32(), st = 12 + (f & 1 ? 12 : 0) + (f & 2 ? 16 : 0) + sets * n * 4; if (sets < 0 || sets > 8 || n < 0 || n > 4) bad(); const c = Math.floor((e - r.pos) / st); v = { p: new Float32Array(c * 3), n: f & 1 ? new Float32Array(c * 3) : undefined, c: f & 2 ? new Float32Array(c * 3) : undefined, t: sets && n > 1 ? new Float32Array(c * 2) : undefined }; for (let i = 0; i < c; i++) { v.p.set(at(m, r.f32(), r.f32(), r.f32()), i * 3); v.p[i * 3] *= -1; if (v.n) { v.n.set(turn(m, r.f32(), r.f32(), r.f32()), i * 3); v.n[i * 3] *= -1; } if (v.c) { v.c.set([r.f32(), r.f32(), r.f32()], i * 3); r.skip(4); } for (let k = 0; k < sets * n; k++) { const x = r.f32(); if (v.t && k < 2) v.t[i * 2 + k] = x; } } }
      else if (id === 'TRIS' && meshy && v) { const b = r.i32(), n = Math.floor((e - r.pos) / 12), ix = new Uint32Array(n * 3); for (let i = 0; i < n; i++) for (const k of [0, 2, 1]) if ((ix[i * 3 + k] = r.i32()) >= v.p.length / 3) bad(); out.push({ m: { positions: v.p, normals: v.n, colors: v.c, uvs: v.t, indices: ix }, b: b >= 0 ? b : mb }); }
      r.seek(e); } };
    each(stop, false);
  };
  while (r.pos + 8 <= end) {
    const id = r.str(4), e = r.i32() + r.pos; if (e < r.pos || e > end) bad();
    if (id === 'TEXS') while (r.pos < e) { const file = r.cstr(); r.skip(8); tex.push({ file, s: [r.f32(), r.f32(), r.f32(), r.f32()] }); r.skip(4); } else if (id === 'BRUS') { const n = r.i32(); if (n < 0 || n > 8) bad(); while (r.pos < e) { r.cstr(); const color: V3 = [r.f32(), r.f32(), r.f32()], opacity = r.f32(); r.skip(12); const t = Array.from({ length: n }, () => r.i32()); brush.push({ color, opacity, tex: t.find(x => x >= 0) ?? -1 }); } } else if (id === 'NODE') node(e, ONE, -1, 0); r.seek(e);
  }
  const skins = new Skins(input, ['png', 'jpg', 'bmp']), all: Mesh[] = []; for (const { m, b } of out) { const k = brush[b], t = tex[k?.tex ?? -1], texture = m.uvs ? await skins.first(t ? [t.file, stem(input.name)] : [stem(input.name)]) : undefined; all.push({ ...m, color: k?.color, opacity: k && k.opacity > .02 ? k.opacity : 1, texture }); }
  return model(all, 'y', { Joints: places.length || undefined, Frames: frames && keys ? frames : undefined, 'Picture not found': tex.length ? skins.note : undefined }, skeleton(places, parents, 'y'));
}

/* Warcraft III: binary and text say the same */
interface Geo { p: number[] | Float32Array; n?: number[] | Float32Array; t?: number[] | Float32Array; ix: number[] | Uint32Array; mat: number }
const TEAM: V3 = [.85, .1, .1];
async function warcraft(input: Input, name: string, geos: Geo[], tex: { file: string; id: number }[], mats: { tex: number; mode: number }[][], hidden: Set<number>, movements: string[]): Promise<Opened> {
  const skins = new Skins(input, ['blp', 'png', 'tga']), out: Mesh[] = []; let team = false;
  for (let i = 0; i < geos.length; i++) { if (hidden.has(i)) continue; const g = geos[i], layers = mats[g.mat] ?? [], l = layers.find(l => tex[l.tex]?.file) ?? layers[0], t = l && tex[l.tex], own = layers.some(l => tex[l.tex]?.id === 1); team ||= own; const texture = t?.file && g.t ? await skins.first([t.file], (l?.mode ?? 0) === 0) : undefined; out.push({ positions: Float32Array.from(g.p), normals: g.n && Float32Array.from(g.n), uvs: g.t && Float32Array.from(g.t), indices: Uint32Array.from(g.ix), matrix: FACE_X, texture, color: !texture && t?.id === 1 ? TEAM : undefined }); }
  return model(out, 'z', { Name: name || undefined, Movements: movements.slice(0, 6).join(', ') + (movements.length > 6 ? ' and more' : '') || undefined, 'Parts out of sight at first': hidden.size || undefined, 'Picture not found': skins.note });
}
export function mdx(input: Input): Promise<Opened> {
  const b = input.bytes, r = new Reader(b, true, 4), geos: Geo[] = [], tex: { file: string; id: number }[] = [], mats: { tex: number; mode: number }[][] = [], hidden = new Set<number>(), moves: string[] = [], starts: number[] = []; let name = '', ver = 800;
  while (r.left >= 8) {
    const id = r.str(4), n = r.u32(), e = r.pos + n; if (e > b.length) bad();
    if (id === 'VERS') ver = r.u32(); else if (id === 'MODL') name = tidy(r.text(80)); else if (id === 'SEQS') while (r.pos + 132 <= e) { moves.push(tidy(r.text(80))); starts.push(r.u32()); r.skip(48); } else if (id === 'TEXS') while (r.pos + 268 <= e) { const k = r.u32(); tex.push({ id: k, file: tidy(r.text(260)) }); r.skip(4); }
    else if (id === 'MTLS') while (r.pos + 12 <= e) { const s = r.pos, size = r.u32(); if (size < 12) bad(); r.skip(8); if (ver > 800) r.skip(80); const l: { tex: number; mode: number }[] = []; if (r.str(4) === 'LAYS') { const c = r.u32(); for (let i = 0; i < c && r.pos < s + size; i++) { const q = r.pos, z = r.u32(); if (z < 28) bad(); const mode = r.u32(); r.skip(4); l.push({ mode, tex: r.i32() }); r.seek(q + z); } } mats.push(l); r.seek(s + size); }
    else if (id === 'GEOS') while (r.pos + 12 <= e) {
      const s = r.pos, stop = s + r.u32(), g: Geo = { p: [], ix: [], mat: 0 }; if (stop <= s || stop > e) bad(); const tag = (t: string) => { if (r.str(4) !== t) bad(); return r.u32(); }, floats = (k: number) => Float32Array.from({ length: count(k, 4, b.length) }, () => r.f32());
      g.p = floats(tag('VRTX') * 3); g.n = floats(tag('NRMS') * 3); let c = tag('PTYP'); const types = Array.from({ length: count(c, 4, b.length) }, () => r.u32()); c = tag('PCNT'); const counts = Array.from({ length: count(c, 4, b.length) }, () => r.u32()); c = tag('PVTX'); const v = Array.from({ length: count(c, 2, b.length) }, () => r.u16()), ix: number[] = []; let k = 0;
      counts.forEach((n, i) => { const f = v.slice(k, k + n); k += n; if (types[i] === 4) for (let j = 0; j + 2 < f.length; j += 3) ix.push(f[j], f[j + 1], f[j + 2]); else if (types[i] === 5) for (let j = 2; j < f.length; j++) j & 1 ? ix.push(f[j - 1], f[j - 2], f[j]) : ix.push(f[j - 2], f[j - 1], f[j]); else if (types[i] === 6) for (let j = 2; j < f.length; j++) ix.push(f[0], f[j - 1], f[j]); }); g.ix = ix;
      r.skip(tag('GNDX')); r.skip(tag('MTGC') * 4); r.skip(tag('MATS') * 4); g.mat = r.u32(); r.skip(8); let lod = 0; if (ver > 800) { lod = r.i32(); r.skip(80); } r.skip(28); r.skip(r.u32() * 28); while (r.pos + 8 <= stop) { const t = r.str(4), n = r.u32(); if (t === 'UVAS') continue; if (t === 'UVBS') { const uv = floats(n * 2); g.t ??= uv; } else if (t === 'TANG') r.skip(n * 16); else if (t === 'SKIN') r.skip(n); else break; }
      geos.push(g); if (lod > 0) hidden.add(geos.length - 1); r.seek(stop); }
    else if (id === 'GEOA') while (r.pos + 28 <= e) { const s = r.pos, size = r.u32(); if (size < 28) bad(); let a = r.f32(); r.skip(16); const g = r.i32(); if (r.pos + 16 <= s + size && r.str(4) === 'KGAO') { const n = r.u32(), mode = r.u32(); r.skip(4); const from = starts[Math.max(0, moves.findIndex(m => /^stand/i.test(m)))] ?? 0; for (let i = 0; i < n && r.pos + 8 <= s + size; i++) { const t = r.i32(), v = r.f32(); if (mode > 1) r.skip(8); if (!i || t <= from) a = v; } } if (a < .1) hidden.add(g); r.seek(s + size); }
    r.seek(e);
  }
  if (hidden.size >= geos.length) hidden.clear(); return warcraft(input, name, geos, tex, mats, hidden, moves);
}
export function mdlText(input: Input): Promise<Opened> {
  const s = decodeText(input.bytes).replace(/\/\/[^\n]*/g, ''); let i = 0; type N = { k: string; kids: N[]; raw: string };
  const parse = (depth: number): N[] => { const out: N[] = []; let from = i; while (i < s.length) { const c = s[i]; if (c === '{') { const head = s.slice(from, i).replace(/^[\s,]+/, '').trim(); i++; const start = i, kids = depth < 12 ? parse(depth + 1) : bad(); out.push({ k: head, kids, raw: s.slice(start, i - 1) }); from = i; } else if (c === '}') { const rest = s.slice(from, i).trim(); if (rest) out.push({ k: '', kids: [], raw: rest }); i++; return out; } else if (c === '"') { const e = s.indexOf('"', i + 1); i = e < 0 ? s.length : e + 1; } else i++; } return out; };
  const top = parse(0), find = (k: string) => top.find(n => n.k.startsWith(k)), of = (n: N, k: string) => n.kids.find(x => x.k.startsWith(k)), geos: Geo[] = top.filter(n => /^Geoset\b/.test(n.k)).map(n => { const v = of(n, 'Vertices') ?? bad(), nn = of(n, 'Normals'), t = of(n, 'TVertices'), f = of(n, 'Faces'); return { p: nums(v.raw), n: nn && nums(nn.raw), t: t && nums(t.raw), ix: f ? nums(f.raw) : [], mat: +(/MaterialID\s+(\d+)/.exec(n.raw)?.[1] ?? 0) }; });
  if (!find('Version') || !geos.length) bad(); const tex = (find('Textures')?.kids ?? []).filter(n => n.k.startsWith('Bitmap')).map(n => ({ file: /Image\s+"([^"]*)"/.exec(n.raw)?.[1] ?? '', id: +(/ReplaceableId\s+(\d+)/.exec(n.raw)?.[1] ?? 0) })), mats = (find('Materials')?.kids ?? []).filter(n => n.k.startsWith('Material')).map(n => n.kids.filter(l => l.k.startsWith('Layer')).map(l => ({ tex: +(/TextureID\s+(\d+)/.exec(l.raw)?.[1] ?? 0), mode: /FilterMode\s+None/.test(l.raw) ? 0 : 1 })));
  return warcraft(input, /"([^"]*)"/.exec(find('Model')?.k ?? '')?.[1] ?? '', geos, tex, mats, new Set(), (find('Sequences')?.kids ?? []).map(n => /"([^"]*)"/.exec(n.k)?.[1] ?? '').filter(Boolean));
}

/* Unreal, as exported: y points the other way */
const FLIP: Mat = [0, -1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function actor(b: Input['bytes']) { const r = new Reader(b), out = new Map<string, { at: number; size: number; n: number }>(); while (r.left >= 32) { const id = tidy(r.text(20)); r.skip(4); const size = r.i32(), n = r.i32(); if (size < 0 || n < 0 || size * n > r.left) bad(); if (!out.has(id)) out.set(id, { at: r.pos, size, n }); r.skip(size * n); } return { r, out }; }
export async function psk(input: Input): Promise<Opened> {
  const { r, out: c } = actor(input.bytes), P = c.get('PNTS0000') ?? bad(), W = c.get('VTXW0000') ?? bad(), F = c.get('FACE0000') ?? c.get('FACE3200') ?? bad(), M = c.get('MATT0000'), S = c.get('REFSKELT') ?? c.get('REFSKEL0'), N = c.get('VTXNORMS'), C = c.get('VERTEXCOLOR'), soup = new Soup();
  const pts = Array.from({ length: P.n }, (_, i) => { r.seek(P.at + i * P.size); return [r.f32(), r.f32(), r.f32()]; }), wide = W.n > 65536 || W.size > 16, wed = Array.from({ length: W.n }, (_, i) => { r.seek(W.at + i * W.size); const p = P.n > 65536 || wide && W.size > 16 ? r.u32() : r.u16(); r.seek(W.at + i * W.size + 4); return [p, r.f32(), r.f32()]; }), big = c.has('FACE3200') || F.size >= 18;
  for (let i = 0; i < F.n; i++) { r.seek(F.at + i * F.size); const v = big ? [r.u32(), r.u32(), r.u32()] : [r.u16(), r.u16(), r.u16()], g = soup.of(String(r.u8())); for (const k of [0, 1, 2]) { const w = wed[v[k]] ?? bad(), p = pts[w[0]] ?? bad(); g.p.push(...p); g.t.push(w[1], w[2]); if (N && N.n === P.n) { r.seek(N.at + w[0] * N.size); g.n.push(r.f32(), r.f32(), r.f32()); } if (C && C.n === W.n) { r.seek(C.at + v[k] * C.size); g.c.push(r.u8() / 255, r.u8() / 255, r.u8() / 255); } } }
  const names = M ? Array.from({ length: M.n }, (_, i) => tidy(r.seek(M.at + i * M.size).text(64))) : [], skins = new Skins(input, ['tga', 'png']), look = new Map<string, Mesh['texture']>(); for (const k of soup.parts.keys()) look.set(k, await skins.first([names[+k] ?? ''], true));
  const { places, parents } = S ? refBones(r, S) : { places: [], parents: [] }; return model(soup.meshes(k => ({ name: names[+k], texture: look.get(k), matrix: FLIP })), 'z', { Materials: names.length || undefined, Joints: places.length > 1 ? places.length : undefined, 'Picture not found': skins.note }, skeleton(places, parents, 'z', FLIP));
}
// Every joint but the first stores its turn the other way round.
const joint = (i: number, q: number[], t: number[]) => trs(t, i ? [-q[0], -q[1], -q[2], q[3]] : q);
function refBones(r: Reader, S: { at: number; size: number; n: number }) { const local: Mat[] = [], parents: number[] = []; for (let i = 0; i < S.n; i++) { r.seek(S.at + i * S.size + 72); parents.push(i ? r.i32() : (r.skip(4), -1)); const q = [r.f32(), r.f32(), r.f32(), r.f32()]; local.push(joint(i, q, [r.f32(), r.f32(), r.f32()])); } return { places: spots(chain(local, parents)), parents }; }
export function psa({ bytes }: Input): Opened {
  const { r, out: c } = actor(bytes), B = c.get('BONENAMES') ?? bad(), I = c.get('ANIMINFO') ?? bad(), K = c.get('ANIMKEYS') ?? bad(), parents = Array.from({ length: B.n }, (_, i) => i ? r.seek(B.at + i * B.size + 72).i32() : -1), names: string[] = []; if (!B.n || !I.n) bad();
  const info = Array.from({ length: I.n }, (_, i) => { r.seek(I.at + i * I.size); names.push(tidy(r.text(64))); r.skip(64); const nb = r.i32(); r.skip(28); const first = r.i32(), n = r.i32(); return { nb, first, n }; }), a = info.reduce((x, y) => y.n > x.n ? y : x);
  if (a.nb !== B.n || (a.first + a.n) * B.n > K.n) bad(); const pose = (f: number) => spots(chain(Array.from({ length: B.n }, (_, i) => { r.seek(K.at + ((a.first + f) * B.n + i) * K.size); const t = [r.f32(), r.f32(), r.f32()]; return joint(i, [r.f32(), r.f32(), r.f32(), r.f32()], t); }), parents)).map(p => turn(FLIP, ...p));
  const pick = Math.min(7, a.n), all = Array.from({ length: pick }, (_, i) => pose(pick < 2 ? 0 : Math.round(i * (a.n - 1) / (pick - 1)))); return { view: { kind: 'mesh', up: 'z', meshes: strip(all, parents, 0) }, facts: { Movements: names.slice(0, 6).join(', ') + (names.length > 6 ? ' and more' : ''), Shown: I.n > 1 ? names[info.indexOf(a)] : undefined, Frames: a.n, Joints: B.n } };
}

/* Spring */
export async function s3o(input: Input): Promise<Opened> {
  const b = input.bytes, r = new Reader(b, true, 12); if (r.i32() !== 0) bad(); r.skip(20); const root = r.i32(); r.skip(4); const t1 = r.i32(), t2 = r.i32(), str = (o: number) => o > 0 ? r.seek(o).cstr() : '', out: Mesh[] = []; let parts = 0; void t2;
  const piece = (o: number, w: V3, d: number) => {
    if (d > 60 || ++parts > 5000) bad(); r.seek(o); const [name, nc, oc, nv, ov, , kind, ni, oi] = Array.from({ length: 10 }, () => r.i32()), at_: V3 = [w[0] + r.f32(), w[1] + r.f32(), w[2] + r.f32()]; count(nv, 32, b.length); count(ni, 4, b.length); count(nc, 4, b.length);
    const p = new Float32Array(nv * 3), n = new Float32Array(nv * 3), t = new Float32Array(nv * 2); r.seek(ov); for (let i = 0; i < nv; i++) { for (let k = 0; k < 3; k++) p[i * 3 + k] = r.f32() + at_[k]; for (let k = 0; k < 3; k++) n[i * 3 + k] = r.f32(); t[i * 2] = r.f32(); t[i * 2 + 1] = r.f32(); }
    r.seek(oi); const v = Array.from({ length: ni }, () => r.i32()), ix: number[] = []; if (kind === 0) for (let i = 0; i + 2 < ni; i += 3) ix.push(v[i], v[i + 1], v[i + 2]); else if (kind === 1) { for (let i = 0, k = 0; i + 2 < ni; i++) { if (v[i + 2] === -1) { i += 2; k = 0; continue; } k++ & 1 ? ix.push(v[i + 1], v[i], v[i + 2]) : ix.push(v[i], v[i + 1], v[i + 2]); } } else for (let i = 0; i + 3 < ni; i += 4) ix.push(v[i], v[i + 1], v[i + 2], v[i], v[i + 2], v[i + 3]);
    if (ix.length) out.push({ name: str(name), positions: p, normals: n, uvs: t, indices: Uint32Array.from(ix) }); for (let i = 0; i < nc; i++) piece(r.seek(oc + i * 4).i32(), at_, d + 1);
  };
  piece(root, [0, 0, 0], 0); const file = str(t1), skins = new Skins(input, ['dds', 'tga', 'png']), texture = await skins.first([file], true); for (const m of out) m.texture = texture; return model(out, 'y', { Parts: parts, 'Picture not found': skins.note });
}

/* Westwood 3D, Command and Conquer */
export async function w3d(input: Input): Promise<Opened> {
  type C = { id: number; at: number; end: number }; const b = input.bytes, r = new Reader(b); let seen = 0; const kids = (from: number, end: number): C[] => { const o: C[] = []; let p = from; while (p + 8 <= end) { r.seek(p); const id = r.u32(), n = r.u32() & 0x7fffffff; if (p + 8 + n > end) bad(); if (++seen > 2e5) bad(); o.push({ id, at: p + 8, end: p + 8 + n }); p += 8 + n; } return o; };
  const top = kids(0, b.length), pivots: Mat[] = [], parents: number[] = [], where = new Map<string, number>(), hide = new Set<string>(), skins = new Skins(input, ['tga', 'dds']), out: Mesh[] = [], N = (c: C) => tidy(r.seek(c.at).text(c.end - c.at)); let moves = 0;
  for (const h of top.filter(c => c.id === 0x100)) for (const c of kids(h.at, h.end)) if (c.id === 0x102 && !pivots.length) for (let p = c.at; p + 60 <= c.end; p += 60) { r.seek(p + 16); parents.push(r.i32()); const t = [r.f32(), r.f32(), r.f32()]; r.skip(12); pivots.push(trs(t, [r.f32(), r.f32(), r.f32(), r.f32()])); }
  const world = chain(pivots, parents); for (const h of top.filter(c => c.id === 0x700)) for (const a of kids(h.at, h.end).filter(c => c.id === 0x702).slice(0, 1)) for (const c of kids(a.at, a.end)) if (c.id === 0x704) { r.seek(c.at); const k = r.u32(); where.set(tidy(r.text(32)).toLowerCase(), k); } moves = top.filter(c => c.id === 0x200 || c.id === 0x280).length;
  for (const m of top.filter(c => c.id === 0)) {
    const c = kids(m.at, m.end), of = (id: number) => c.find(x => x.id === id), h = of(0x1f) ?? bad(), v = of(2) ?? bad(), t = of(0x20) ?? bad(); r.seek(h.at + 4); const attr = r.u32(), name = tidy(r.text(16)), group = tidy(r.text(16)), full = `${group}.${name}`.toLowerCase(); if (attr & 0x1000 || (attr & 0xff0) !== 0 && !(attr & 0x20000) && /bounding|collide/i.test(name)) { hide.add(name); continue; }
    const nv = (v.end - v.at) / 12 | 0, p = new Float32Array(nv * 3), nc = of(3), n = nc ? new Float32Array(nv * 3) : undefined, inf = of(0xe), k = where.get(full), w = k !== undefined && world[k] ? world[k] : ONE, skinned = inf && (attr & 0xff0000) === 0x20000 || inf && world.length;
    for (let i = 0; i < nv; i++) { const b = skinned ? world[r.seek(inf!.at + i * 8).u16()] ?? ONE : w; r.seek(v.at + i * 12); p.set(at(b, r.f32(), r.f32(), r.f32()), i * 3); if (n && nc) { r.seek(nc.at + i * 12); n.set(turn(b, r.f32(), r.f32(), r.f32()), i * 3); } }
    const nt = (t.end - t.at) / 32 | 0, ix = new Uint32Array(nt * 3); r.seek(t.at); for (let i = 0; i < nt; i++) { ix[i * 3] = r.u32(); ix[i * 3 + 1] = r.u32(); ix[i * 3 + 2] = r.u32(); r.skip(20); }
    const files = of(0x30) ? kids(of(0x30)!.at, of(0x30)!.end).filter(x => x.id === 0x31).map(x => { const f = kids(x.at, x.end).find(y => y.id === 0x32); return f ? N(f) : ''; }) : []; let uv: Float32Array | undefined, tex = 0; const pass = of(0x38), stage = pass && kids(pass.at, pass.end).find(x => x.id === 0x48); if (stage) for (const x of kids(stage.at, stage.end)) if (x.id === 0x49) tex = r.seek(x.at).i32(); else if (x.id === 0x4a) { uv = new Float32Array(nv * 2); r.seek(x.at); for (let i = 0; i < nv && r.pos + 8 <= x.end; i++) { uv[i * 2] = r.f32(); uv[i * 2 + 1] = 1 - r.f32(); } }
    out.push({ name, positions: p, normals: n, uvs: uv, indices: ix, matrix: FACE_X, texture: uv && files[tex] ? await skins.first([files[tex]], true) : undefined });
  }
  if (!out.length && world.length > 1) return { view: { kind: 'mesh', up: 'z', meshes: bones(spots(world), parents, { matrix: FACE_X }) }, facts: { Joints: world.length } };
  return model(out, 'z', { Parts: out.length, Joints: world.length > 1 ? world.length : undefined, Movements: moves || undefined, 'Picture not found': skins.note }, skeleton(spots(world), parents, 'z', FACE_X));
}

/* Ragnarok Online: y points down */
export async function rsm(input: Input): Promise<Opened> {
  const b = input.bytes, L = b.length, r = new Reader(b, true, 4), ver = r.u8() * 256 + r.u8(); if (ver > 0x105) bad('This version of the format is not known.'); r.skip(8); if (ver >= 0x104) r.skip(1); r.skip(16); const kr = (n: number) => r.text(n, 'euc-kr'), files = Array.from({ length: count(r.i32(), 40, L) }, () => kr(40)), root = kr(40), nn = count(r.i32(), 100, L);
  const nodes = new Map<string, { up: string; m: number[]; off: number[]; pos: V3; q: Mat; s: V3; tex: number[]; v: V3[]; t: number[][]; f: { v: number[]; t: number[]; tex: number }[] }>();
  for (let i = 0; i < nn; i++) {
    const name = kr(40), up = kr(40), tex = Array.from({ length: count(r.i32(), 4, L) }, () => r.i32()), m = Array.from({ length: 9 }, () => r.f32()), off = [r.f32(), r.f32(), r.f32()], pos: V3 = [r.f32(), r.f32(), r.f32()], ang = r.f32(), ax = [r.f32(), r.f32(), r.f32()], s: V3 = [r.f32(), r.f32(), r.f32()], l = Math.hypot(...ax) || 1, k = Math.sin(ang / 2) / l, v = Array.from({ length: count(r.i32(), 12, L) }, () => [r.f32(), r.f32(), r.f32()] as V3), t = Array.from({ length: count(r.i32(), ver >= 0x102 ? 12 : 8, L) }, () => { if (ver >= 0x102) r.skip(4); return [r.f32(), r.f32()]; });
    const f = Array.from({ length: count(r.i32(), ver >= 0x102 ? 24 : 20, L) }, () => { const v = [r.u16(), r.u16(), r.u16()], t = [r.u16(), r.u16(), r.u16()], tex = r.u16(); r.skip(6); if (ver >= 0x102) r.skip(4); return { v, t, tex }; }); let q = trs([0, 0, 0], [ax[0] * k, ax[1] * k, ax[2] * k, Math.cos(ang / 2)]); if (ver >= 0x105) r.skip(count(r.i32(), 20, L) * 20); const keys = count(r.i32(), 20, L); for (let j = 0; j < keys; j++) { r.skip(4); const x = [r.f32(), r.f32(), r.f32(), r.f32()]; if (!j) q = trs([0, 0, 0], x); }
    nodes.set(name, { up: name === root ? '' : up, m, off, pos, q, s, tex, v, t, f });
  }
  const place = (n: string, d = 0): Mat => { const x = nodes.get(n); if (!x || d > 60) return ONE; const m = mul(mul(trs(x.pos, [0, 0, 0, 1]), x.q), trs([0, 0, 0], [0, 0, 0, 1], x.s)); if (n === root || !nodes.has(x.up) || x.up === n) { m[12] = m[13] = m[14] = 0; return m; } return mul(place(x.up, d + 1), m); }, soup = new Soup();
  for (const [name, x] of nodes) { const w = place(name), z = nodes.size === 1, m: Mat = [x.m[0], x.m[1], x.m[2], 0, x.m[3], x.m[4], x.m[5], 0, x.m[6], x.m[7], x.m[8], 0, ...(z ? [0, 0, 0] : x.off), 1], all = mul(w, m); for (const f of x.f) { const g = soup.of(String(x.tex[f.tex] ?? -1)); for (const k of [0, 1, 2]) { const p = at(all, ...x.v[f.v[k]] ?? bad()); g.p.push(p[0], -p[1], -p[2]); g.t.push(...x.t[f.t[k]] ?? [0, 0]); } } }
  const skins = new Skins(input, ['bmp', 'tga']), look = new Map<string, Mesh['texture']>(); for (const k of soup.parts.keys()) { const t = await skins.first([files[+k] ?? '']); if (t?.rgba) for (let i = 0; i < t.rgba.length; i += 4) if (t.rgba[i] > 250 && t.rgba[i + 1] < 5 && t.rgba[i + 2] > 250) t.rgba[i + 3] = 0; look.set(k, t); }
  return model(soup.meshes(k => ({ texture: look.get(k), name: stem(files[+k] ?? '') })), 'y', { Parts: nodes.size, Pictures: files.length || undefined, 'Picture not found': skins.note });
}

/* Irrlicht */
export async function irrmesh(input: Input): Promise<Opened> {
  const x = Xml.parse(decodeText(input.bytes)), skins = new Skins(input, ['jpg', 'png', 'tga', 'bmp']), out: Mesh[] = [], buf = x.all('buffer'); if (!buf.length) bad();
  for (const b of buf) { const v = b.one('vertices') ?? bad(), type = v.attr.type ?? 'standard', n = nums(v.text.replace(/\b[0-9a-f]{8}\b/gi, h => ' ' + parseInt(h, 16) + ' ')), st = type === '2tcoords' ? 11 : type === 'tangents' ? 15 : 9, c = Math.min(+(v.attr.vertexCount ?? 1e9), n.length / st | 0), p = new Float32Array(c * 3), N = new Float32Array(c * 3), t = new Float32Array(c * 2), col = new Float32Array(c * 3); let tint = false; for (let i = 0; i < c; i++) { const o = i * st; p.set([n[o], n[o + 1], -n[o + 2]], i * 3); N.set([n[o + 3], n[o + 4], -n[o + 5]], i * 3); const h = n[o + 6] >>> 0; col.set([(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255], i * 3); if ((h & 0xffffff) !== 0xffffff && (h & 0xffffff) !== 0) tint = true; t.set([n[o + 7], n[o + 8]], i * 2); }
    const f = Uint32Array.from(nums(b.one('indices')?.text ?? '')); for (let i = 0; i + 2 < f.length; i += 3) { const q = f[i + 1]; f[i + 1] = f[i + 2]; f[i + 2] = q; } const file = b.one('material')?.nodes.find(a => a.is('texture') && /^(Texture1|Layer1Texture)$/i.test(a.attr.name ?? ''))?.attr.value ?? ''; out.push({ positions: p, normals: N, uvs: t, colors: tint ? col : undefined, indices: f, texture: await skins.first([file], true) }); }
  return model(out, 'y', { Parts: buf.length > 1 ? buf.length : undefined, 'Picture not found': skins.note });
}

/* Terragen: heights in steps of a third of a kilometre at most */
export function terragen({ bytes: b }: Input): Opened {
  const r = new Reader(b, true, 16); let w = 0, h = 0, sx = 30, sz = 30, d: Float32Array | undefined; if (ascii(b, 0, 16) !== 'TERRAGENTERRAIN ') bad();
  while (r.left >= 8) { const id = r.str(4); if (id === 'SIZE') { w = h = r.u16() + 1; r.skip(2); } else if (id === 'XPTS') { w = r.u16(); r.skip(2); } else if (id === 'YPTS') { h = r.u16(); r.skip(2); } else if (id === 'SCAL') { sx = r.f32(); r.skip(4); sz = r.f32(); } else if (id === 'CRAD' || id === 'CRVM') r.skip(4); else if (id === 'ALTW') { const s = r.i16() / 65536, o = r.i16(); if (w < 2 || h < 2) bad(); count(w * h, 2, r.left); d = new Float32Array(w * h); for (let i = 0; i < d.length; i++) d[i] = (o + r.i16() * s) * sz; break; } else break; }
  if (!d) return bad(); let lo = Infinity, hi = -Infinity; for (const v of d) { if (v < lo) lo = v; if (v > hi) hi = v; } const step = Math.max(1, Math.ceil(Math.max(w, h) / 1025)), W = Math.floor((w - 1) / step) + 1, H = Math.floor((h - 1) / step) + 1, p = new Float32Array(W * H * 3), c = new Float32Array(W * H * 3), ix = new Uint32Array((W - 1) * (H - 1) * 6);
  const ramp = [[.36, .45, .32], [.55, .56, .38], [.62, .54, .44], [.6, .58, .56], [.95, .96, .97]]; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3, z = d[y * step * w + x * step], f = (z - lo) / (hi - lo || 1) * 3.999, k = f | 0, q = f - k; p[i] = x * step * sx; p[i + 1] = y * step * sx; p[i + 2] = z; for (let a = 0; a < 3; a++) c[i + a] = ramp[k][a] * (1 - q) + ramp[k + 1][a] * q; }
  for (let y = 0, k = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) { const i = y * W + x; ix[k++] = i; ix[k++] = i + 1; ix[k++] = i + W; ix[k++] = i + 1; ix[k++] = i + W + 1; ix[k++] = i + W; }
  const m = (v: number) => v >= 1e4 ? `${(v / 1000).toFixed(1)} km` : `${Math.round(v)} m`; return { view: { kind: 'mesh', up: 'z', meshes: [{ positions: p, colors: c, indices: ix, rough: .9 }] }, facts: { Area: `${m((w - 1) * sx)} × ${m((h - 1) * sx)}`, Highest: m(hi), Lowest: m(lo), Colours: 'By height' } };
}
