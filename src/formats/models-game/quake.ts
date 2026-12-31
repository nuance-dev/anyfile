import { decodeText, Reader } from '../../core/bytes.ts';
import type { Bitmap, Bytes, Input, Mesh, Opened } from '../../core/types.ts';
import { at, bad, bones, chain, count, euler, FACE_X, type Mat, model, poses, Skins, stem, strip, tidy, trs, turn, type V3 } from './kit.ts';

const named = (first: string, more: { name: string; frame: number }[], make: (f: number) => Mesh[]) => first ? more.map(m => ({ name: m.name, view: { kind: 'mesh' as const, meshes: make(m.frame), up: 'z' as const } })) : [];
const paint = (d: Bytes, w: number, h: number, pal: Uint8Array, clear = -1): Bitmap => { const rgba = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) { const c = d[i] * 3; rgba[i * 4] = pal[c]; rgba[i * 4 + 1] = pal[c + 1]; rgba[i * 4 + 2] = pal[c + 2]; rgba[i * 4 + 3] = d[i] === clear ? 0 : 255; } return { w, h, rgba }; };
export { paint };

export async function md2(input: Input): Promise<Opened> {
  const r = new Reader(input.bytes, true, 8), L = input.bytes.length, [sw, sh, fs, ns, nv, nst, ntri, , frames, oSkin, oSt, oTri, oFrame] = Array.from({ length: 13 }, () => r.i32());
  count(ns, 64, L); count(nst, 4, L); count(ntri, 12, L); count(frames, fs, L); if (nv < 1 || frames < 1 || fs < 40 + nv * 4 || sw < 1 || sh < 1) bad();
  const names = Array.from({ length: Math.min(ns, 64) }, (_, i) => r.seek(oSkin + i * 64).text(64)), v = new Uint16Array(ntri * 3), t = new Uint16Array(ntri * 3), uv = new Float32Array(ntri * 6);
  r.seek(oTri); for (let i = 0; i < ntri; i++) { for (const k of [0, 2, 1]) v[i * 3 + k] = r.u16(); for (const k of [0, 2, 1]) t[i * 3 + k] = r.u16(); }
  for (let i = 0; i < t.length; i++) { if (t[i] >= nst || v[i] >= nv) bad(); r.seek(oSt + t[i] * 4); uv[i * 2] = (r.i16() + .5) / sw; uv[i * 2 + 1] = (r.i16() + .5) / sh; }
  const titles = Array.from({ length: frames }, (_, i) => tidy(r.seek(oFrame + i * fs + 24).text(16))), s = stem(input.name), skins = new Skins(input, ['pcx']), texture = await skins.first([...names, s, `${s}_skin`, 'skin', 'tris'], true);
  const make = (f: number): Mesh[] => { r.seek(oFrame + f * fs); const k = [r.f32(), r.f32(), r.f32()], o = [r.f32(), r.f32(), r.f32()], d = input.bytes.subarray(r.pos + 16), p = new Float32Array(v.length * 3); for (let i = 0; i < v.length; i++) for (let a = 0; a < 3; a++) p[i * 3 + a] = d[v[i] * 4 + a] * k[a] + o[a]; return [{ positions: p, uvs: uv, texture, matrix: FACE_X }]; };
  return model(make(0), 'z', { Frames: frames, 'Picture not found': skins.note }, named(titles[0], poses(titles), make));
}

export async function md3(input: Input): Promise<Opened> {
  const b = input.bytes, L = b.length, r = new Reader(b, true, 76), nf = r.i32(), ntag = r.i32(), ns = count(r.i32(), 108, L); r.skip(4); const oFrame = r.i32(), oTag = r.i32(); let o = r.i32(); void ntag; void oTag; count(nf, 56, L);
  const skins = new Skins(input, ['tga', 'jpg']), look = new Map<string, string>(), s = stem(input.name), text = await input.sibling(`${s}_default.skin`).catch(() => null) ?? await input.sibling(`${s}.skin`).catch(() => null);
  if (text) for (const l of decodeText(text).split(/\r?\n/)) { const i = l.indexOf(','); if (i > 0) look.set(l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()); }
  const parts: { name: string; ix: Uint32Array; uv: Float32Array; v: number; n: number; texture?: Bitmap }[] = [];
  for (let i = 0; i < ns; i++) {
    r.seek(o + 4); const name = tidy(r.text(64)); r.skip(4); const f = r.i32(), sh = r.i32(), n = count(r.i32(), 8, L), t = count(r.i32(), 12, L), oT = r.i32(), oS = r.i32(), oUv = r.i32(), oV = r.i32(), end = r.i32(); if (f < nf || end <= 0 || nf * n * 8 > L) bad();
    const ix = new Uint32Array(t * 3), uv = new Float32Array(n * 2); r.seek(o + oT); for (let k = 0; k < t; k++) { ix[k * 3] = r.i32(); ix[k * 3 + 2] = r.i32(); ix[k * 3 + 1] = r.i32(); } r.seek(o + oUv); for (let k = 0; k < n * 2; k++) uv[k] = r.f32();
    const shader = sh > 0 && sh < 256 ? tidy(r.seek(o + oS).text(64)) : ''; parts.push({ name, ix, uv, v: o + oV, n, texture: await skins.first([look.get(name.toLowerCase()) ?? '', shader, name, s], true) }); o += end;
  }
  const names = Array.from({ length: nf }, (_, i) => tidy(r.seek(oFrame + i * 56 + 40).text(16)));
  const make = (f: number): Mesh[] => parts.map(m => { const p = new Float32Array(m.n * 3), n = new Float32Array(m.n * 3); r.seek(m.v + f * m.n * 8); for (let i = 0; i < m.n * 3; i += 3) { p[i] = r.i16() / 64; p[i + 1] = r.i16() / 64; p[i + 2] = r.i16() / 64; const la = r.u8() * Math.PI / 128, lo = r.u8() * Math.PI / 128; n[i] = Math.cos(lo) * Math.sin(la); n[i + 1] = Math.sin(lo) * Math.sin(la); n[i + 2] = Math.cos(la); } return { name: m.name, positions: p, normals: n, uvs: m.uv, indices: m.ix, texture: m.texture, matrix: FACE_X }; });
  return model(make(0), 'z', { Frames: nf > 1 ? nf : undefined, Parts: ns > 1 ? ns : undefined, 'Picture not found': skins.note }, named(names[0], poses(names), make));
}

export async function mdl(input: Input): Promise<Opened> {
  const b = input.bytes, L = b.length, r = new Reader(b, true, 8), k = [r.f32(), r.f32(), r.f32()], o = [r.f32(), r.f32(), r.f32()]; r.skip(16); const ns = r.i32(), w = r.i32(), h = r.i32(), nv = count(r.i32(), 12, L), nt = count(r.i32(), 16, L), nf = count(r.i32(), 24, L); r.skip(12);
  if (w < 1 || h < 1 || w * h > L || ns < 1 || ns > 1024) bad(); let skin: Bytes | undefined;
  for (let i = 0; i < ns; i++) { if (r.i32() === 0) { const d = r.bytes(w * h); skin ??= d; } else { const n = count(r.i32(), w * h, L); r.skip(n * 4); for (let j = 0; j < n; j++) { const d = r.bytes(w * h); skin ??= d; } } }
  const st = Array.from({ length: nv }, () => [r.i32(), r.i32(), r.i32()]), v = new Uint32Array(nt * 3), uv = new Float32Array(nt * 6);
  for (let i = 0; i < nt; i++) { const front = r.i32(); for (const j of [0, 2, 1]) { const a = r.i32(), c = i * 3 + j, q = st[a] ?? bad(); v[c] = a; uv[c * 2] = (q[1] + (!front && q[0] ? w / 2 : 0) + .5) / w; uv[c * 2 + 1] = (q[2] + .5) / h; } }
  const frames: { name: string; at: number }[] = []; for (let i = 0; i < nf; i++) { if (r.i32() === 0) { r.skip(8); const name = tidy(r.text(16)); frames.push({ name, at: r.pos }); r.bytes(nv * 4); } else { const n = count(r.i32(), nv * 4 + 24, L); r.skip(8 + n * 4); for (let j = 0; j < n; j++) { r.skip(8); const name = tidy(r.text(16)); frames.push({ name, at: r.pos }); r.bytes(nv * 4); } } }
  if (!frames.length) bad(); const { Q1 } = await import('../texture/quake.ts'), texture = paint(skin!, w, h, Q1);
  const make = (f: number): Mesh[] => { const d = b.subarray(frames[f].at), p = new Float32Array(v.length * 3); for (let i = 0; i < v.length; i++) for (let a = 0; a < 3; a++) p[i * 3 + a] = d[v[i] * 4 + a] * k[a] + o[a]; return [{ positions: p, uvs: uv, texture, matrix: FACE_X }]; };
  return model(make(0), 'z', { Frames: frames.length, Skins: ns > 1 ? ns : undefined }, named(frames[0].name, poses(frames.map(f => f.name)), make));
}

/* Doom 3 */
const nums = (s: string) => (s.match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi) ?? []).map(Number);
const quat = (x: number, y: number, z: number): [number, number, number, number] => { const t = 1 - x * x - y * y - z * z; return [x, y, z, t > 0 ? -Math.sqrt(t) : 0]; };
export async function md5mesh(input: Input): Promise<Opened> {
  const s = decodeText(input.bytes).replace(/\/\/[^\n]*/g, ''), jb = /\bjoints\s*\{([^}]*)\}/.exec(s) ?? bad(), joints: Mat[] = [], spots: V3[] = [], parents: number[] = [];
  for (const l of jb[1].split('\n')) { const m = /"[^"]*"\s+(-?\d+)\s+(.*)/.exec(l); if (!m) continue; const n = nums(m[2]); if (n.length < 6) bad(); const t: V3 = [n[0], n[1], n[2]]; parents.push(+m[1]); spots.push(t); joints.push(trs(t, quat(n[3], n[4], n[5]))); }
  const skins = new Skins(input, ['tga']), out: Mesh[] = [];
  for (const part of s.split(/\bmesh\s*\{/).slice(1)) {
    const shader = /shader\s+"([^"]*)"/.exec(part)?.[1] ?? '', verts: number[][] = [], tris: number[] = [], weights: number[][] = [];
    for (const l of part.split('\n')) { const q = l.trim(); if (q.startsWith('vert ')) { const n = nums(q); verts[n[0]] = n; } else if (q.startsWith('tri ')) { const n = nums(q); tris.push(n[1], n[3], n[2]); } else if (q.startsWith('weight ')) { const n = nums(q); weights[n[0]] = n; } else if (q === '}') break; }
    if (verts.length > 5e6) bad(); const p = new Float32Array(verts.length * 3), uv = new Float32Array(verts.length * 2);
    verts.forEach((v, i) => { uv[i * 2] = v[1]; uv[i * 2 + 1] = v[2]; for (let k = v[3]; k < v[3] + v[4]; k++) { const w = weights[k]; if (!w || !joints[w[1]]) bad(); const q = at(joints[w[1]], w[3], w[4], w[5]); for (let a = 0; a < 3; a++) p[i * 3 + a] += q[a] * w[2]; } });
    out.push({ positions: p, uvs: uv, indices: Uint32Array.from(tris), name: stem(shader), matrix: FACE_X, texture: await skins.first([shader, `${stem(shader)}_d`, stem(input.name)], true) });
  }
  return model(out, 'z', { Joints: joints.length, 'Picture not found': skins.note }, spots.length > 1 ? [{ name: 'Skeleton', view: { kind: 'mesh', up: 'z', meshes: bones(spots, parents, { matrix: FACE_X }) } }] : []);
}
export function md5anim({ bytes }: Input): Opened {
  const s = decodeText(bytes).replace(/\/\/[^\n]*/g, ''), h = /\bhierarchy\s*\{([^}]*)\}/.exec(s) ?? bad(), b = /\bbaseframe\s*\{([^}]*)\}/.exec(s) ?? bad(), rate = +(/frameRate\s+(\d+)/.exec(s)?.[1] ?? 24), J = h[1].split('\n').map(l => /"[^"]*"\s+(.*)/.exec(l)).filter(m => !!m).map(m => nums(m[1])), B = b[1].split('\n').map(nums).filter(n => n.length >= 6);
  if (!J.length || J.length > B.length) bad(); const frames = [...s.matchAll(/\bframe\s+\d+\s*\{([^}]*)\}/g)].map(m => nums(m[1])), parents = J.map(j => j[0]);
  const at_ = (f: number[]) => chain(J.map((j, i) => { const v = B[i].slice(0, 6); let k = j[2]; for (let c = 0; c < 6; c++) if (j[1] & 1 << c) v[c] = f[k++] ?? v[c]; return trs(v, quat(v[3], v[4], v[5])); }), parents).map(m => turn(FACE_X, m[12], m[13], m[14]));
  const all = (frames.length ? frames : [[]]).map(at_); return { view: { kind: 'mesh', up: 'z', meshes: strip(all, parents, 0) }, facts: { Joints: J.length, Frames: frames.length, Length: frames.length ? `${(frames.length / rate).toFixed(1)} s` : undefined } };
}

/* Inter-Quake */
export async function iqm(input: Input): Promise<Opened> {
  const b = input.bytes, L = b.length, r = new Reader(b, true, 16), ver = r.u32(); r.skip(8); const H = Array.from({ length: 24 }, () => r.u32()), [nText, oText, nm, om, na, nv, oa, nt, ot, , nj, oj, , , nAnim, oAnim] = H; void nText;
  if (ver !== 1 && ver !== 2) bad('This version of the format is not known.'); count(nm, 24, L); count(na, 20, L); count(nv, 1, L); count(nt, 12, L); count(nj, 40, L); count(nAnim, 20, L);
  const text = (o: number) => r.seek(oText + o).cstr(), read = (type: number, want: number) => { for (let i = 0; i < na; i++) { r.seek(oa + i * 20); const t = r.u32(); r.skip(4); const f = r.u32(), n = r.u32(), o = r.u32(); if (t !== type || n < want || n > 16) continue; const w = [1, 1, 2, 2, 4, 4, 2, 4, 8][f] ?? bad(); count(nv, n * w, L); const out = new Float32Array(nv * want); for (let v = 0; v < nv; v++) { r.seek(o + v * n * w); for (let k = 0; k < want; k++) out[v * want + k] = f === 0 ? r.i8() / 127 : f === 1 ? r.u8() / 255 : f === 2 ? r.i16() / 32767 : f === 3 ? r.u16() / 65535 : f === 4 ? r.i32() : f === 5 ? r.u32() : f === 6 ? r.f16() : f === 7 ? r.f32() : r.f64(); } return out; } };
  const pos = read(0, 3), uv = read(1, 2), nor = read(2, 3), col = read(6, 3), skins = new Skins(input, ['tga', 'png']), out: Mesh[] = []; if (!pos && nAnim && nj === 0) bad('This file holds only movement, no shape.');
  for (let i = 0; i < nm && pos; i++) {
    r.seek(om + i * 24); const nameAt = r.u32(), matAt = r.u32(), v0 = r.u32(), vn = r.u32(), t0 = r.u32(), tn = r.u32(); if (v0 + vn > nv || t0 + tn > nt) bad(); const name = text(nameAt), mat = text(matAt), ix = new Uint32Array(tn * 3); r.seek(ot + t0 * 12); for (let k = 0; k < tn; k++) { ix[k * 3] = r.u32() - v0; ix[k * 3 + 2] = r.u32() - v0; ix[k * 3 + 1] = r.u32() - v0; }
    out.push({ name, positions: pos.slice(v0 * 3, (v0 + vn) * 3), normals: nor?.slice(v0 * 3, (v0 + vn) * 3), uvs: uv?.slice(v0 * 2, (v0 + vn) * 2), colors: col?.slice(v0 * 3, (v0 + vn) * 3), indices: ix, matrix: FACE_X, texture: uv && await skins.first([mat, name, stem(input.name)]) });
  }
  const local: Mat[] = [], parents: number[] = []; if (ver === 2) for (let i = 0; i < nj; i++) { r.seek(oj + i * 48 + 4); parents.push(r.i32()); const v = Array.from({ length: 10 }, () => r.f32()); local.push(trs(v, v.slice(3, 7), v.slice(7, 10))); }
  const spots = chain(local, parents).map(m => [m[12], m[13], m[14]] as V3), anims = Array.from({ length: Math.min(nAnim, 64) }, (_, i) => text(r.seek(oAnim + i * 20).u32())).filter(Boolean), skeleton = spots.length > 1 ? bones(spots, parents, { matrix: FACE_X }) : [];
  return model(out.length ? out : skeleton, 'z', { Joints: nj || undefined, Movements: anims.length ? anims.slice(0, 6).join(', ') + (anims.length > 6 ? ' and more' : '') : undefined, 'Picture not found': skins.note }, out.length && skeleton.length ? [{ name: 'Skeleton', view: { kind: 'mesh', up: 'z', meshes: skeleton } }] : []);
}
export async function iqe(input: Input): Promise<Opened> {
  const lines = decodeText(input.bytes).split(/\r?\n/), skins = new Skins(input, ['tga', 'png']), out: Mesh[] = []; if (!lines[0].startsWith('# Inter-Quake Export')) bad(); let name = '', mat = '', p: number[] = [], t: number[] = [], n: number[] = [], c: number[] = [], ix: number[] = [], joints = 0; const anims: string[] = [], word = (l: string) => /^\s*\w+\s+"?([^"]*)"?/.exec(l)?.[1].trim() ?? '';
  const end = async () => { if (ix.length) { const v = p.length / 3; out.push({ name, positions: Float32Array.from(p), uvs: t.length === v * 2 ? Float32Array.from(t) : undefined, normals: n.length === v * 3 ? Float32Array.from(n) : undefined, colors: c.length === v * 3 ? Float32Array.from(c) : undefined, indices: Uint32Array.from(ix), matrix: FACE_X, texture: t.length ? await skins.first([mat, name, stem(input.name)]) : undefined }); } p = []; t = []; n = []; c = []; ix = []; };
  for (const l of lines) { const k = /^\s*(\w+)/.exec(l)?.[1]; if (k === 'mesh') { await end(); name = word(l); } else if (k === 'material') { if (ix.length) { await end(); } mat = word(l); } else if (k === 'joint') joints++; else if (k === 'animation') { await end(); anims.push(word(l)); } else if (k === 'vp') p.push(...nums(l).slice(0, 3)); else if (k === 'vt') t.push(...nums(l).slice(0, 2)); else if (k === 'vn') n.push(...nums(l).slice(0, 3)); else if (k === 'vc') c.push(...nums(l).slice(0, 3)); else if (k === 'fm' || k === 'fa') { const v = nums(l); for (let i = 2; i < v.length; i++) ix.push(v[0], v[i], v[i - 1]); } }
  await end(); return model(out, 'z', { Joints: joints || undefined, Movements: anims.slice(0, 6).join(', ') || undefined, 'Picture not found': skins.note });
}

/* Valve's text form */
export async function smd(input: Input): Promise<Opened> {
  const lines = decodeText(input.bytes).split(/\r?\n/), parents: number[] = [], frames: Map<number, number[]>[] = [], groups = new Map<string, { p: number[]; n: number[]; t: number[] }>(); let mode = '', mat = '', left = 0, g = { p: [] as number[], n: [] as number[], t: [] as number[] };
  if (!lines.some((l, i) => i < 50 && /^\s*version\s+\d/.test(l))) bad();
  for (const raw of lines) {
    const l = raw.trim(); if (!l || l.startsWith('//') || l.startsWith('#') || l.startsWith(';')) continue; if (l === 'end') { mode = ''; continue; } if (!mode) { mode = l.split(/\s/)[0]; left = 0; continue; }
    if (mode === 'nodes') { const m = /^(\d+)\s+(?:"[^"]*"|\S+)\s+(-?\d+)/.exec(l); if (m && +m[1] < 65536) parents[+m[1]] = +m[2]; }
    else if (mode === 'skeleton') { if (l.startsWith('time')) frames.push(new Map()); else { const n = nums(l); if (n.length >= 7) frames[frames.length - 1]?.set(n[0], n.slice(1, 7)); } }
    else if (mode === 'triangles') { if (!left) { mat = l; left = 3; g = groups.get(mat) ?? { p: [], n: [], t: [] }; groups.set(mat, g); } else { const n = nums(l); if (n.length < 9) bad(); g.p.push(n[1], n[2], n[3]); g.n.push(n[4], n[5], n[6]); g.t.push(n[7], 1 - n[8]); left--; } }
  }
  const skins = new Skins(input, ['bmp', 'tga']), out: Mesh[] = []; for (const [k, v] of groups) if (v.p.length >= 9) out.push({ name: stem(k), positions: Float32Array.from(v.p), normals: Float32Array.from(v.n), uvs: Float32Array.from(v.t), texture: await skins.first([k], true) });
  for (let i = 0; i < parents.length; i++) parents[i] ??= -1; const last = new Map<number, number[]>(), sets = frames.slice(0, 4000).map(f => { for (const [k, v] of f) last.set(k, v); return chain(parents.map((_, i) => { const v = last.get(i) ?? [0, 0, 0, 0, 0, 0], q = eulerQ(v); return trs(v, q); }), parents).map(m => [m[12], m[13], m[14]] as V3); }), used = parents.length;
  if (!out.length) { if (!sets.length || used < 2) bad('There is no shape in this file.'); return { view: { kind: 'mesh', up: 'z', meshes: strip(sets, parents, 0) }, facts: { Joints: used, Frames: frames.length } }; }
  return model(out, 'z', { Joints: used > 1 ? used : undefined, 'Picture not found': skins.note }, used > 2 && sets.length ? [{ name: 'Skeleton', view: { kind: 'mesh', up: 'z', meshes: bones(sets[0], parents) } }] : []);
}
const eulerQ = (v: number[]) => euler(v[3], v[4], v[5]);
