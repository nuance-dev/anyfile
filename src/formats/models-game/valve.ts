import { ascii, decodeText, Reader } from '../../core/bytes.ts';
import type { Bitmap, Bytes, Input, Mesh, Opened } from '../../core/types.ts';
import { at, bad, bones, chain, count, euler, FACE_X, type Mat, model, Skins, Soup, stem, tidy, trs, turn, type V3 } from './kit.ts';
import { paint } from './quake.ts';

/** Half-Life, 1998. Pictures are inside, or in a second file with a t at the end of its name. */
export async function goldsrc(input: Input): Promise<Opened> {
  const b = input.bytes, L = b.length, r = new Reader(b), i32 = (o: number) => r.seek(o).i32(), nb = count(i32(140), 112, L), oBone = i32(144), nParts = count(i32(204), 76, L), oParts = i32(208), nSeq = i32(164);
  const pictures = (f: Bytes) => {
    const q = new Reader(f), g = (o: number) => q.seek(o).i32(), n = count(g(180), 80, f.length), o = g(184), skin = g(200), refs = count(g(192), 2, f.length), all: { name: string; w: number; h: number; flags: number; bmp: Bitmap }[] = [];
    for (let i = 0; i < n; i++) { const name = tidy(q.seek(o + i * 80).text(64)), flags = q.i32(), w = q.i32(), h = q.i32(), d = q.i32(); if (w < 1 || h < 1 || d + w * h + 768 > f.length) bad(); all.push({ name, w, h, flags, bmp: { ...paint(f.subarray(d, d + w * h), w, h, new Uint8Array(f.subarray(d + w * h, d + w * h + 768)), flags & 64 ? 255 : -1) } }); }
    return { all, ref: (i: number) => i < refs ? q.seek(skin + i * 2).i16() : i };
  };
  let tex = pictures(b); if (!tex.all.length && nParts) { const t = await input.sibling(`${stem(input.name)}T.mdl`).catch(() => null) ?? await input.sibling(`${stem(input.name)}t.mdl`).catch(() => null); if (t) tex = pictures(t); }
  if (!nParts) { if (!tex.all.length) bad('There is no shape in this file.'); const { sheet } = await import('../texture/lay.ts'); return sheet(tex.all.map(t => ({ w: t.w, h: t.h, rgba: new Uint8ClampedArray(t.bmp.rgba!), name: t.name }))); }
  const local: Mat[] = [], parents: number[] = []; for (let i = 0; i < nb; i++) { parents.push(i32(oBone + i * 112 + 32)); r.seek(oBone + i * 112 + 64); const v = Array.from({ length: 6 }, () => r.f32()); local.push(trs(v, euler(v[3], v[4], v[5]))); }
  const world = chain(local, parents), soup = new Soup(); let choices = 0;
  for (let p = 0; p < nParts; p++) {
    const nModels = i32(oParts + p * 76 + 64), first = i32(oParts + p * 76 + 72); if (nModels < 1) continue; choices += nModels - 1; const m = first, nMesh = count(i32(m + 72), 20, L), oMesh = i32(m + 76), nv = count(i32(m + 80), 12, L), oVb = i32(m + 84), oV = i32(m + 88), nn = count(i32(m + 92), 12, L), oNb = i32(m + 96), oN = i32(m + 100);
    const V: V3[] = [], N: V3[] = []; for (let i = 0; i < nv; i++) { const w = world[b[oVb + i]] ?? bad(); r.seek(oV + i * 12); V.push(at(w, r.f32(), r.f32(), r.f32())); } for (let i = 0; i < nn; i++) { const w = world[b[oNb + i]] ?? bad(); r.seek(oN + i * 12); N.push(turn(w, r.f32(), r.f32(), r.f32())); }
    for (let k = 0; k < nMesh; k++) {
      const oTri = i32(oMesh + k * 20 + 4), ti = tex.ref(i32(oMesh + k * 20 + 8)), t = tex.all[ti], g = soup.of(String(t ? ti : -1)), chrome = t && t.flags & 2; r.seek(oTri);
      for (;;) { const n = r.i16(); if (!n) break; const a = Array.from({ length: Math.abs(n) }, () => [r.i16(), r.i16(), r.i16(), r.i16()]), add = (c: number[]) => { const v = V[c[0]] ?? bad(), q = N[c[1]] ?? bad(); g.p.push(...v); g.n.push(...q); if (t) chrome ? g.t.push(q[1] * .5 + .5, .5 - q[2] * .5) : g.t.push(c[2] / t.w, c[3] / t.h); }; for (let i = 2; i < a.length; i++) { const [x, y, z] = n < 0 ? [0, i - 1, i] : i & 1 ? [i - 1, i - 2, i] : [i - 2, i - 1, i]; add(a[x]); add(a[z]); add(a[y]); } }
    }
  }
  const out = soup.meshes(k => { const t = tex.all[+k]; return { matrix: FACE_X, name: t?.name, texture: t?.bmp, metal: t && t.flags & 2 ? .6 : 0, rough: t && t.flags & 2 ? .25 : undefined }; });
  return model(out, 'z', { Joints: nb > 1 ? nb : undefined, Movements: nSeq || undefined, 'Other parts to choose': choices || undefined, Pictures: tex.all.length || 'In a second file' }, nb > 2 ? [{ name: 'Skeleton', view: { kind: 'mesh', up: 'z', meshes: bones(world.map(m => [m[12], m[13], m[14]] as V3), parents, { matrix: FACE_X }) } }] : []);
}

/** Half-Life 2 and after: the shape lies in .vvd and .vtx next to the .mdl. */
export async function source(input: Input): Promise<Opened> {
  const b = input.bytes, L = b.length, r = new Reader(b), i32 = (o: number) => r.seek(o).i32(), ver = i32(4), str = (o: number) => r.seek(o).cstr(), s = stem(input.name), nb = count(i32(156), 216, L), oBone = i32(160);
  if (ver < 44 || ver > 49) bad('This version of the format is not known.');
  const parents: number[] = [], local: Mat[] = []; for (let i = 0; i < nb; i++) { parents.push(i32(oBone + i * 216 + 4)); r.seek(oBone + i * 216 + 32); const v = Array.from({ length: 7 }, () => r.f32()); local.push(trs(v, v.slice(3))); }
  const joints = chain(local, parents).map(m => [m[12], m[13], m[14]] as V3), nt = count(i32(204), 64, L), oT = i32(208), ncd = count(i32(212), 4, L), ocd = i32(216), refs = count(i32(220), 2, L), oSkin = i32(228), names = Array.from({ length: nt }, (_, i) => str(oT + i * 64 + i32(oT + i * 64))), dirs = Array.from({ length: ncd }, (_, i) => str(i32(ocd + i * 4)));
  const vvd = await input.sibling(`${s}.vvd`).catch(() => null); let vtx: Bytes | null = null; for (const e of ['dx90.vtx', 'dx80.vtx', 'sw.vtx', 'vtx']) if (vtx ??= await input.sibling(`${s}.${e}`).catch(() => null)) break;
  if (!vvd || !vtx) { const boxes = hitboxes(r, L, chain(local, parents)), sk = nb > 1 ? bones(joints, parents, { matrix: FACE_X }) : []; if (!boxes.length && !sk.length) bad(`The shape is kept in ${s}.vvd and ${s}.dx90.vtx, which are not next to this file.`); return { view: { kind: 'mesh', up: 'z', meshes: [...boxes, ...sk] }, facts: { Shown: 'Only the outline used for hits', 'Shape kept in': `${s}.vvd, ${s}.dx90.vtx` } }; }
  const d = new Reader(vvd); if (d.str(4) !== 'IDSV') bad(); d.seek(16); const total = d.i32(); d.seek(48); const nFix = count(d.i32(), 12, vvd.length), oFix = d.i32(), oV = d.i32(), order: number[] = []; count(total, 48, vvd.length);
  if (nFix) for (let i = 0; i < nFix; i++) { d.seek(oFix + i * 12 + 4); const from = d.i32(), n = count(d.i32(), 48, vvd.length); for (let k = 0; k < n; k++) order.push(from + k); if (order.length > vvd.length / 4) bad(); } else for (let i = 0; i < total; i++) order.push(i);
  const t = new Reader(vtx), v = (o: number) => t.seek(o).i32(), size = ver >= 49 && wide(t) ? 33 : 25, soup = new Soup(), nParts = count(i32(232), 16, L), oParts = i32(236), oBP = v(32); if (v(0) !== 7 || v(28) !== nParts) bad(); let choices = 0;
  for (let p = 0; p < nParts; p++) {
    const mp = oParts + p * 16, nm = i32(mp + 4); if (nm < 1) continue; choices += nm - 1; const pick = 0, m = mp + i32(mp + 12) + pick * 148, bp = oBP + p * 8, tm = bp + v(bp + 4) + pick * 8, lod = tm + v(tm + 4), nMesh = i32(m + 72), oMesh = m + i32(m + 76), first = i32(m + 84) / 48; if (v(tm) < 1) continue; if (v(lod) !== nMesh) bad();
    for (let k = 0; k < nMesh; k++) {
      const me = oMesh + k * 116, mat = i32(me), off = first + i32(me + 12), tq = lod + v(lod + 4) + k * 9, ng = count(v(tq), size, vtx.length), og = tq + v(tq + 4), g = soup.of(String(mat < refs ? r.seek(oSkin + mat * 2).i16() : mat));
      for (let q = 0; q < ng; q++) {
        const sg = og + q * size, oVert = sg + v(sg + 4), ni = v(sg + 8), oIdx = sg + v(sg + 12), nst = count(v(sg + 16), 27, vtx.length), oSt = sg + v(sg + 20); count(ni, 2, vtx.length);
        const add = (i: number) => { const id = t.seek(oVert + t.seek(oIdx + i * 2).u16() * 9 + 4).u16(), o = order[off + id]; if (o === undefined) bad(); d.seek(oV + o * 48 + 16); g.p.push(d.f32(), d.f32(), d.f32()); g.n.push(d.f32(), d.f32(), d.f32()); g.t.push(d.f32(), d.f32()); }, strip = size === 33 ? 35 : 27;
        for (let j = 0; j < nst; j++) { const st = oSt + j * strip, n = count(v(st), 2, vtx.length), a = v(st + 4), flags = t.seek(st + 18).u8(); if (flags & 2) for (let i = 2; i < n; i++) { add(a + i - 2); add(a + (i & 1 ? i - 1 : i)); add(a + (i & 1 ? i : i - 1)); } else for (let i = 0; i + 2 < n; i += 3) { add(a + i); add(a + i + 2); add(a + i + 1); } }
      }
    }
  }
  const skins = new Skins(input, ['vtf']), look = new Map<string, Partial<Mesh>>(); for (const k of soup.parts.keys()) if (names[+k]) look.set(k, await vmt(input, skins, names[+k], dirs));
  return model(soup.meshes(k => ({ matrix: FACE_X, name: names[+k], ...look.get(k) })), 'z', { Joints: nb > 1 ? nb : undefined, 'Other parts to choose': choices || undefined, 'Picture not found': skins.note }, nb > 2 ? [{ name: 'Skeleton', view: { kind: 'mesh', up: 'z', meshes: bones(joints, parents, { matrix: FACE_X }) } }] : []);
}
/** The two companions: each finds its model and shows it. A .vvd alone still has every point. */
export async function companion(id: string, input: Input): Promise<Opened> {
  const s = input.name.replace(/(\.(dx90|dx80|sw|xbox|360))?\.(vvd|vtx)$/i, ''), m = await input.sibling(`${s}.mdl`).catch(() => null); if (m && m.length > 408 && ascii(m, 0, 4) === 'IDST') return source({ name: `${s}.mdl`, ext: 'mdl', bytes: m, sibling: n => n.toLowerCase() === input.name.toLowerCase() ? Promise.resolve(input.bytes) : input.sibling(n) });
  if (id !== 'source-vvd') bad(`This file only says how the points of ${s}.vvd are joined. Keep it next to ${s}.mdl to see the model.`); const d = new Reader(input.bytes, true, 16), n = count(d.i32(), 48, input.bytes.length), o = d.seek(56).i32(), p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { d.seek(o + i * 48 + 16); for (let k = 0; k < 3; k++) p[i * 3 + k] = d.f32(); }
  if (!n) bad('There is no shape in this file.'); return { view: { kind: 'mesh', up: 'z', meshes: [{ positions: p, mode: 'points', size: 5, matrix: FACE_X }] }, facts: { Points: n.toLocaleString('en'), 'Joined in': `${s}.dx90.vtx` } };
}
/** What a surface looks like, in words, with its picture when that is near. */
export async function vmtFile(input: Input): Promise<Opened> {
  const text = decodeText(input.bytes), b = /"?\$basetexture"?\s+"?([^"\s]+)/i.exec(text)?.[1], p = b ? await new Skins(input, ['vtf']).get(`${b.replace(/\.vtf$/i, '')}.vtf`) : null; return { view: { kind: 'text', text }, facts: { Shader: /^\s*"?([^"\s{]+)/.exec(text.replace(/\/\/.*/g, ''))?.[1], Picture: b }, also: p ? [{ name: 'Picture', view: { kind: 'image', w: p.w, h: p.h, rgba: p.rgba, blob: p.blob } }] : undefined };
}
/** Later files have eight more bytes in each group. The first strip offset tells which. */
const wide = (t: Reader) => { try { const v = (o: number) => t.seek(o).i32(), bp = v(32), m = bp + v(bp + 4), l = m + v(m + 4), q = l + v(l + 4), g = q + v(q + 4), n = v(q); for (const s of [25, 33]) { let ok = true; for (let i = 0; i < Math.min(n, 4) && ok; i++) { const o = g + i * s, a = [v(o), v(o + 4), v(o + 8), v(o + 12), v(o + 16), v(o + 20)]; ok = a.every(x => x >= 0) && o + a[1] + a[0] * 9 <= t.b.length && o + a[3] + a[2] * 2 <= t.b.length && a[2] % 3 === 0 && t.seek(o + 24).u8() < 32; } const o = g; if (ok && v(o + 5 * 4) > 0) { const st = o + v(o + 20); if (v(st) <= v(o + 8) && v(st + 4) === 0 && v(st + 8) <= v(o)) return s === 33; } } } catch { /* small */ } return false; };
async function vmt(input: Input, skins: Skins, name: string, dirs: string[]): Promise<Partial<Mesh>> {
  const f = await input.sibling(`${stem(`${name}.vmt`)}.vmt`).catch(() => null), s = f ? decodeText(f) : '', p = (k: string) => new RegExp(`"?\\$${k}"?\\s+"?([^"\\s]+)`, 'i').exec(s)?.[1], b = p('basetexture'), clear = p('translucent') === '1' || p('alphatest') === '1'; void dirs;
  return { texture: await skins.first([b ? `${b}.vtf` : '', `${name}.vtf`], !clear) };
}
/** The twelve edges of each box a shot can land on. */
function hitboxes(r: Reader, L: number, world: Mat[]): Mesh[] {
  const l: number[] = []; try { const n = r.seek(172).i32(), o = r.i32(); if (n > 0) { r.seek(o + 4); const nh = count(r.i32(), 68, L), oh = o + r.i32(); for (let i = 0; i < nh; i++) { r.seek(oh + i * 68); const m = world[r.i32()]; r.skip(4); const a = [r.f32(), r.f32(), r.f32()], c = [r.f32(), r.f32(), r.f32()], q = (k: number) => at(m, k & 1 ? c[0] : a[0], k & 2 ? c[1] : a[1], k & 4 ? c[2] : a[2]); if (m) for (let k = 0; k < 8; k++) for (const e of [1, 2, 4]) if (!(k & e)) l.push(...q(k), ...q(k | e)); } } } catch { /* none */ }
  return l.length ? [{ positions: Float32Array.from(l), mode: 'lines', size: 1.5, matrix: FACE_X }] : [];
}
