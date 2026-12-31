import { decodeText, Reader } from '../../core/bytes.ts';
import type { Bitmap, Bytes, Json, Mesh } from '../../core/types.ts';
import { undraco, unmeshopt } from './decoders.ts';
import { move, mul, ONE, shown, skin, toShown, trs, turn, type M4 } from './math.ts';
import { average, mix, picture, solid } from './picture.ts';
import { modern } from './gltf-old.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
export interface Scene { meshes: Mesh[]; json: Any; missing: number }
type Side = (name: string) => Promise<Bytes | null>;
type Arr = Float32Array | Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array;

const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const TYPE: Record<number, [number, (v: DataView, p: number) => number, (n: number) => Arr, number]> = {
  5120: [1, (v, p) => v.getInt8(p), n => new Int8Array(n), 127], 5121: [1, (v, p) => v.getUint8(p), n => new Uint8Array(n), 255], 5122: [2, (v, p) => v.getInt16(p, true), n => new Int16Array(n), 32767], 5123: [2, (v, p) => v.getUint16(p, true), n => new Uint16Array(n), 65535], 5125: [4, (v, p) => v.getUint32(p, true), n => new Uint32Array(n), 1], 5126: [4, (v, p) => v.getFloat32(p, true), n => new Float32Array(n), 1],
};
export const fromBase64 = (s: string) => { const t = atob(s.replace(/\s+/g, '')), o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; };
export const dataUri = (u: string) => { const c = u.indexOf(','); return /;base64/i.test(u.slice(0, c)) ? fromBase64(u.slice(c + 1)) : new TextEncoder().encode(decodeURIComponent(u.slice(c + 1))); };
const decoded = (u: string) => { try { return decodeURIComponent(u); } catch { return u; } };

/** The JSON and the binary part of a .glb of either version, or of a .gltf. */
export function unpack(b: Bytes): { json: Any; bin?: Bytes } {
  if (b[0] !== 0x67 || b[1] !== 0x6c || b[2] !== 0x54 || b[3] !== 0x46) { const json = JSON.parse(decodeText(b).replace(/^\ufeff/, '')); if (!json || typeof json !== 'object' || !json.asset && !json.meshes && !json.nodes) throw new Error('not a glTF model'); return { json }; }
  const r = new Reader(b, true, 4), v = r.u32(); r.skip(4);
  if (v === 1) { const n = r.u32(); r.skip(4); return { json: JSON.parse(decodeText(r.bytes(n))), bin: b.subarray(r.pos) }; }
  let json: Any, bin: Bytes | undefined; while (r.left >= 8) { const n = r.u32(), t = r.u32(), d = r.bytes(Math.min(n, r.left)); if (t === 0x4e4f534a) json ??= JSON.parse(decodeText(d)); else if (t === 0x004e4942) bin ??= d; } if (!json) throw new Error('not a glTF model'); return { json, bin };
}

export async function gltf(b: Bytes, side: Side, base: M4 = ONE): Promise<Scene> {
  const un = unpack(b), J: Any = +(un.json.asset?.version ?? (Array.isArray(un.json.meshes) ? 2 : 1)) < 2 || un.json.meshes && !Array.isArray(un.json.meshes) ? modern(un.json) : un.json, list = (k: string): Any[] => Array.isArray(J[k]) ? J[k] : []; let missing = 0;
  const memo = <T>(f: (i: number) => Promise<T>) => { const m = new Map<number, Promise<T>>(); return (i: number) => { let p = m.get(i); if (!p) m.set(i, p = f(i)); return p; }; };
  const file = async (u: string) => u.startsWith('data:') ? dataUri(u) : /^\w{2,}:/.test(u) ? null : await side(decoded(u)) ?? (u !== decoded(u) ? await side(u) : null);
  const buffer = memo(async i => { const d = list('buffers')[i]; if (!d) throw new Error('the model is damaged'); if (d.uri === undefined) { if (un.bin) return un.bin; throw new Error('the model is damaged'); } const f = await file(d.uri); if (!f) throw new Error(`The shape is in ${decoded(d.uri).split('/').pop()!.slice(0, 80)}, which is not next to this file.`); return f; });
  const view = memo(async i => {
    const v = list('bufferViews')[i]; if (!v) throw new Error('the model is damaged'); const x = v.extensions?.EXT_meshopt_compression ?? v.extensions?.KHR_meshopt_compression, s = x ?? v, d = await buffer(s.buffer), at = s.byteOffset ?? 0, n = s.byteLength; if (!(at >= 0 && n >= 0 && at <= d.length)) throw new Error('the model is damaged');
    const raw = d.subarray(at, at + n); return x ? unmeshopt(raw, x.count, x.byteStride, x.mode, x.filter) : raw;
  });
  const pull = (d: Bytes, at: number, step: number, n: number, k: number, t: number): Arr => { const [w, get, make] = TYPE[t], v = new DataView(d.buffer, d.byteOffset, d.length), o = make(n * k); if (!(at >= 0) || n && at + step * (n - 1) + w * k > d.length) throw new Error('the model is cut short'); for (let i = 0, j = 0; i < n; i++) for (let c = 0, p = at + i * step; c < k; c++, p += w) o[j++] = get(v, p); return o; };
  const access = memo(async i => {
    const a = list('accessors')[i], k = SIZE[a?.type], t = TYPE[a?.componentType], n = a?.count; if (!k || !t || !(n >= 0) || n > 1e8) throw new Error('the model is damaged'); let o: Arr;
    const pad = k === 9 && t[0] === 1 ? 12 : k === 9 && t[0] === 2 ? 24 : 0;   // small matrices start each column at a multiple of four, only seen in odd files
    if (a.bufferView !== undefined) { const v = list('bufferViews')[a.bufferView]; o = pull(await view(a.bufferView), a.byteOffset ?? 0, a.byteStride || (v?.extensions?.EXT_meshopt_compression ?? v?.extensions?.KHR_meshopt_compression)?.byteStride || v?.byteStride || pad || k * t[0], n, k, a.componentType); } else { if (n > 2e7) throw new Error('the model is damaged'); o = t[2](n * k); }
    const s = a.sparse; if (s && s.count <= n) { const ix = pull(await view(s.indices.bufferView), s.indices.byteOffset ?? 0, TYPE[s.indices.componentType][0], s.count, 1, s.indices.componentType), vs = pull(await view(s.values.bufferView), s.values.byteOffset ?? 0, k * t[0], s.count, k, a.componentType); o = o.slice() as Arr; for (let i = 0; i < s.count; i++) for (let c = 0; c < k; c++) if (ix[i] < n) o[ix[i] * k + c] = vs[i * k + c]; }
    return { a: o, k, n, norm: a.normalized ? t[3] : 1 };
  });
  type Acc = Awaited<ReturnType<typeof access>>;
  const floats = (x: Acc) => { if (x.a instanceof Float32Array) return x.a.slice(); const o = new Float32Array(x.a.length); for (let i = 0; i < o.length; i++) o[i] = x.norm === 1 ? x.a[i] : Math.max(-1, x.a[i] / x.norm); return o; };

  const many = list('images').length > 14 ? 1024 : 2048;
  const image = memo(async i => { const m = list('images')[i]; if (!m) return; try { const d = m.bufferView !== undefined ? await view(m.bufferView) : m.uri ? await file(m.uri) : null; if (!d) missing++; return await picture(d, many); } catch { missing++; } });
  const tex = async (t: Any): Promise<Bitmap | undefined> => { const x = t && list('textures')[t.index]; if (!x) return; const e = x.extensions ?? {}; for (const s of [e.KHR_texture_basisu?.source, e.EXT_texture_webp?.source, e.EXT_texture_avif?.source, x.source]) if (s !== undefined) { const p = await image(s); if (p) return p; } };
  const place = (t: Any) => { const x = t?.extensions?.KHR_texture_transform; return { set: x?.texCoord ?? t?.texCoord ?? 0, off: x?.offset ?? [0, 0], rot: x?.rotation ?? 0, by: x?.scale ?? [1, 1] }; }, same = (a: Any, b: Any) => JSON.stringify(place(a)) === JSON.stringify(place(b));
  type Mat = { color?: [number, number, number]; opacity: number; metal: number; rough: number; texture?: Bitmap; at: ReturnType<typeof place>; bare: boolean };
  const PLAIN: Mat = { opacity: 1, metal: 0, rough: .55, at: place(null), bare: true };
  const material = memo(async (i): Promise<Mat> => {
    const m = list('materials')[i]; if (!m) return PLAIN; const x = m.extensions ?? {}, sg = x.KHR_materials_pbrSpecularGlossiness, p = m.pbrMetallicRoughness ?? {}, f: number[] = (sg ? sg.diffuseFactor : p.baseColorFactor) ?? [1, 1, 1, 1], bt = sg ? sg.diffuseTexture : p.baseColorTexture, mode = m.alphaMode ?? 'OPAQUE';
    let color = shown(f), opacity = mode === 'BLEND' ? f[3] ?? 1 : 1, base = await tex(bt), at = place(bt); if (base && mode === 'OPAQUE') base = await solid(base);
    let metal = 0, rough = .55; if (sg) { rough = 1 - (sg.glossinessFactor ?? 1) * (sg.specularGlossinessTexture ? .6 : 1); const s = Math.max(...(sg.specularFactor ?? [1, 1, 1])); if (!sg.specularGlossinessTexture && s > .5) metal = Math.min(1, s); } else { const t = p.metallicRoughnessTexture, a = t && await average(await tex(t)); metal = (p.metallicFactor ?? 1) * (t ? a ? a[2] : .15 : 1); rough = (p.roughnessFactor ?? 1) * (t ? a ? a[1] : .6 : 1); }
    if (x.KHR_materials_unlit) { metal = 0; rough = 1; }
    if (x.KHR_materials_clearcoat?.clearcoatFactor > .5) rough = Math.min(rough, .25);
    const tr = x.KHR_materials_transmission, force = tr ? (tr.transmissionFactor ?? 0) * (tr.transmissionTexture ? (await average(await tex(tr.transmissionTexture)))?.[0] ?? 0 : 1) : 0; if (force > .02) { opacity *= 1 - force * .78; const v = x.KHR_materials_volume; if (v?.attenuationColor && v.attenuationDistance) { const c = shown(v.attenuationColor); color = color.map((a, k) => a * c[k]) as typeof color; } metal = 0; }
    const e: number[] = m.emissiveFactor ?? [0, 0, 0], power = x.KHR_materials_emissive_strength?.emissiveStrength ?? 1, et = m.emissiveTexture, lit = Math.max(...e) > 0, et2 = lit && et ? await tex(et) : undefined, glowTint = shown(e.map(v => v * Math.min(power, 4)));
    if (lit && !et) color = color.map((c, k) => Math.min(1, Math.hypot(base ? 0 : c, glowTint[k]))) as typeof color;
    const ot = m.occlusionTexture, okGlow = et2 && (!base || same(bt, et)), shade = ot && opacity > .99 && (base ? same(bt, ot) : okGlow && same(et, ot)) ? await tex(ot) : undefined;
    if (okGlow || shade) { const o = await mix({ base, tint: color, glow: okGlow ? et2 : undefined, glowTint, shade, shadeForce: (ot?.strength ?? 1) * .6 }); if (o) { if (!base) at = place(et); base = o; color = [1, 1, 1]; } else if (!base && Math.max(...color) < .1) { base = et2; at = place(et); color = glowTint; } }
    return { color, opacity, metal, rough, texture: base, at, bare: false };
  });

  /* Shapes */
  interface Prim { mesh: Mesh; joints?: ArrayLike<number>; weights?: Float32Array; morph: { p?: Float32Array; n?: Float32Array }[]; hidden: boolean }
  const mesh = memo(async (i): Promise<Prim[]> => {
    const out: Prim[] = [];
    for (const p of list('meshes')[i]?.primitives ?? []) {
      const A: Record<string, number> = p.attributes ?? {}, m = p.material !== undefined ? await material(p.material) : PLAIN, x = p.extensions?.KHR_draco_mesh_compression, got = new Map<string, Acc>(); let index: Uint32Array | undefined;
      if (x) await undraco(await view(x.bufferView), d => { index = d.index; for (const [k, id] of Object.entries(x.attributes as Record<string, number>)) { const a = list('accessors')[A[k]]; if (a) got.set(k, { a: d.get(id, a.componentType, SIZE[a.type]) as Arr, k: SIZE[a.type], n: d.points, norm: a.normalized ? TYPE[a.componentType][3] : 1 }); } });
      const attr = async (k: string) => got.get(k) ?? (A[k] !== undefined ? await access(A[k]) : undefined), pos = await attr('POSITION'); if (!pos || pos.k !== 3 || !pos.n) continue; const n = pos.n, fit = (v: Acc | undefined) => v && v.n >= n ? v : undefined;
      if (!x && p.indices !== undefined) index = Uint32Array.from((await access(p.indices)).a);
      const mode = p.mode ?? 4, me: Mesh = { positions: floats(pos), metal: m.metal, rough: m.rough, name: list('meshes')[i].name }, nor = fit(await attr('NORMAL')), col = fit(await attr('COLOR_0')), uv = fit(await attr(`TEXCOORD_${m.at.set}`));
      if (nor?.k === 3) me.normals = floats(nor); if (m.color && !m.bare) me.color = m.color; if (m.opacity < 1) me.opacity = m.opacity;
      if (uv && m.texture) { const u = floats(uv), { off, rot, by } = m.at, c = Math.cos(rot), s = Math.sin(rot); if (rot || off[0] || off[1] || by[0] !== 1 || by[1] !== 1) for (let j = 0; j < u.length; j += 2) { const a = u[j] * by[0], b = u[j + 1] * by[1]; u[j] = a * c + b * s + off[0]; u[j + 1] = b * c - a * s + off[1]; } me.uvs = u; me.texture = m.texture; }
      if (col && col.k >= 3) { const c = floats(col), o = new Float32Array(n * 3); for (let j = 0; j < n; j++) for (let k = 0; k < 3; k++) o[j * 3 + k] = c[j * col.k + k]; me.colors = toShown(o); }
      const sh = fit(await attr('KHR_gaussian_splatting:SH_DEGREE_0_COEF_0')); if (sh) { const c = floats(sh); me.colors = c.map(v => Math.min(1, Math.max(0, .5 + .2820948 * v))); }
      if (mode === 0) { me.mode = 'points'; me.indices = index; } else if (mode < 4) { me.mode = 'lines'; me.indices = pairs(index, n, mode); } else me.indices = mode === 4 ? index : fans(index, n, mode); if (mode < 4) { delete me.normals; delete me.uvs; delete me.texture; }
      const morph: Prim['morph'] = []; for (const t of p.targets ?? []) { const P = t.POSITION !== undefined ? fit(await access(t.POSITION)) : undefined, N = t.NORMAL !== undefined ? fit(await access(t.NORMAL)) : undefined; morph.push({ p: P && floats(P), n: N && floats(N) }); }
      const js: ArrayLike<number>[] = [], ws: Float32Array[] = []; for (let s = 0; s < 4; s++) { const j = fit(await attr(`JOINTS_${s}`)), w = fit(await attr(`WEIGHTS_${s}`)); if (!j || !w || j.k !== 4 || w.k !== 4) break; js.push(j.a); ws.push(floats(w)); }
      const per = js.length * 4, prim: Prim = { mesh: me, morph, hidden: m.opacity < .02 }; if (js.length === 1) { prim.joints = js[0]; prim.weights = ws[0]; } else if (per) { const j = new Uint32Array(n * per), w = new Float32Array(n * per); for (let s = 0; s < js.length; s++) for (let q = 0; q < n; q++) for (let c = 0; c < 4; c++) { j[q * per + s * 4 + c] = js[s][q * 4 + c]; w[q * per + s * 4 + c] = ws[s][q * 4 + c]; } prim.joints = j; prim.weights = w; }
      out.push(prim);
    } return out;
  });

  /* Places */
  const nodes = list('nodes'), world: (M4 | undefined)[] = [], shownNodes: number[] = [], bones: number[] = [], c = J.extensions?.CESIUM_RTC?.center; if (J.extensions?.VRM && !J.extensions.VRMC_vrm) base = mul(base, turn(1, 180));   // the first VRM looked the other way
  if (c?.length === 3) base = mul(base, move(c[0], c[1], c[2]));
  const walk = (roots: number[], hide: boolean) => { const todo = roots.map((i): [number, M4, boolean] => [i, base, hide]); while (todo.length) { const [i, up, off] = todo.pop()!, n = nodes[i]; if (!n || world[i]) continue; const m = world[i] = mul(up, n.matrix?.length === 16 ? n.matrix : trs(n.translation, n.rotation, n.scale)), h = off || n.extensions?.KHR_node_visibility?.visible === false; if (!h) shownNodes.push(i); for (const k of n.children ?? []) { if (!h && n.mesh === undefined) bones.push(i, k); todo.push([k, m, h]); } } };
  const scene = list('scenes')[J.scene ?? 0], kids = new Set(nodes.flatMap(n => n.children ?? [])), tops = nodes.map((_, i) => i).filter(i => !kids.has(i)); walk(scene?.nodes ?? tops, false); walk(tops, true);
  const meshes: Mesh[] = []; let budget = 4e5;
  for (const i of shownNodes.sort((a, b) => a - b)) {
    const n = nodes[i]; if (n.mesh === undefined) continue; const prims = await mesh(n.mesh), sk = n.skin !== undefined ? list('skins')[n.skin] : undefined, w: number[] = n.weights ?? list('meshes')[n.mesh]?.weights ?? []; let joints: M4[] | undefined;
    if (sk) { const inv = sk.inverseBindMatrices !== undefined ? floats(await access(sk.inverseBindMatrices)) : null; joints = (sk.joints as number[]).map((j, k) => mul(world[j] ?? ONE, inv ? Array.from(inv.subarray(k * 16, k * 16 + 16)) : ONE)); }
    const g = n.extensions?.EXT_mesh_gpu_instancing?.attributes, copies: M4[] = []; if (g) { const T = g.TRANSLATION !== undefined ? floats(await access(g.TRANSLATION)) : null, R = g.ROTATION !== undefined ? floats(await access(g.ROTATION)) : null, S = g.SCALE !== undefined ? floats(await access(g.SCALE)) : null, c = T ? T.length / 3 : R ? R.length / 4 : S ? S.length / 3 : 0; for (let k = 0; k < Math.min(c, 1e5); k++) copies.push(mul(world[i]!, trs(T?.subarray(k * 3, k * 3 + 3), R?.subarray(k * 4, k * 4 + 4), S?.subarray(k * 3, k * 3 + 3)))); }
    for (const p of prims) {
      if (p.hidden || --budget < 0) continue; let { positions: P, normals: N } = p.mesh;
      if (w.some(v => v) && p.morph.length) { P = P.slice(); N = N?.slice(); p.morph.forEach((t, k) => { const f = w[k]; if (!f) return; if (t.p) for (let j = 0; j < P.length; j++) P[j] += t.p[j] * f; if (t.n && N) for (let j = 0; j < N.length; j++) N[j] += t.n[j] * f; }); }
      if (joints && p.joints && p.weights) { const s = skin(P, N, p.joints, p.weights, p.weights.length / (P.length / 3), joints); meshes.push({ ...p.mesh, positions: s.p, normals: s.n }); continue; }
      for (const m of g ? copies : [world[i]!]) meshes.push({ ...p.mesh, positions: P, normals: N, matrix: m });
    }
  }
  if (!meshes.length && bones.length) { const p = new Float32Array(bones.length * 3); bones.forEach((i, k) => { const m = world[i]!; p.set([m[12], m[13], m[14]], k * 3); }); meshes.push({ positions: p, mode: 'lines', size: 2.5, name: 'skeleton' }); }
  return { meshes, json: J, missing };
}

const pairs = (ix: Uint32Array | undefined, n: number, mode: number) => { const at = (i: number) => ix ? ix[i] : i, c = ix?.length ?? n; if (mode === 1) return ix ?? Uint32Array.from({ length: n }, (_, i) => i); const o: number[] = []; for (let i = 1; i < c; i++) o.push(at(i - 1), at(i)); if (mode === 2 && c > 2) o.push(at(c - 1), at(0)); return Uint32Array.from(o); };
export const fans = (ix: Uint32Array | undefined, n: number, mode: number) => { const at = (i: number) => ix ? ix[i] : i, c = ix?.length ?? n, o = new Uint32Array(Math.max(0, c - 2) * 3); for (let i = 2, k = 0; i < c; i++) { o[k++] = at(mode === 6 ? 0 : i & 1 ? i - 1 : i - 2); o[k++] = at(mode === 6 ? i - 1 : i & 1 ? i - 2 : i - 1); o[k++] = at(i); } return o; };
export type { Json };
