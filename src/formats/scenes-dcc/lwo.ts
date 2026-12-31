// LightWave objects (three generations of them), its scenes, and modo files, which grew out of the same chunks.
import type { Bytes, Input, Mesh, Opened } from '../../core/types.ts';
import { Reader, ascii, decodeText } from '../../core/bytes.ts';
import { ID, build, chunks, count, done, euler, faces, lines, move, mul, pictures, rad, scale, smoothed, srgb, type Mat, type Poly, type RGB } from './scene.ts';

const s0 = (r: Reader) => { const a = r.pos, s = r.cstr(); if ((r.pos - a) & 1) r.skip(1); return s; };
const vx = (r: Reader) => { if (r.b[r.pos] === 0xff) { return r.u32() & 0xffffff; } return r.u16(); };
interface Proj { kind: number; axis: number; size: number[]; at: number[]; turn?: number[]; wrap: number[]; cam?: boolean }
export interface Surf extends Mat { smooth: number; uv?: string; proj?: Proj; clip?: number; vcol?: string }
export interface Layer { index: number; p: number[]; polys: number[][]; surf: number[]; soft: boolean[]; uv: Map<string, Map<number, number[]>>; vmad: Map<string, Map<string, number[]>>; col: Map<string, Map<number, number[]>>; name: string; pivot: number[]; hidden: boolean }
const layer = (): Layer => ({ index: 0, p: [], polys: [], surf: [], soft: [], uv: new Map(), vmad: new Map(), col: new Map(), name: '', pivot: [0, 0, 0], hidden: false });
const FLIP = scale(1, 1, -1);

/** Texture places for pictures that were thrown at a surface instead of unwrapped. */
const thrown = (q: Proj, p: number[], i: number) => {
  let v = [p[i * 3] - q.at[0], p[i * 3 + 1] - q.at[1], p[i * 3 + 2] - q.at[2]]; const s = q.size.map(x => x || 1), a = q.axis; if (q.kind === 0) { v = v.map((x, k) => x / s[k]); return a === 0 ? [v[2] + .5, v[1] + .5] : a === 1 ? [v[0] + .5, v[2] + .5] : [v[0] + .5, v[1] + .5]; }
  const [x, y, z] = a === 0 ? [v[2], v[0], -v[1]] : a === 1 ? [v[0], v[1], v[2]] : [v[0], v[2], -v[1]], u = .5 + Math.atan2(x, -z) / (2 * Math.PI); if (q.kind === 1) return [u * q.wrap[0], y / s[a] + .5]; return [u * q.wrap[0], (.5 + Math.atan2(y, Math.hypot(x, z)) / Math.PI) * q.wrap[1]];
};

export function parse(b: Bytes) {
  const r = new Reader(b, false), type = ascii(b, 8, 4), end = Math.min(b.length, 8 + r.seek(4).u32()), old = type === 'LWOB' || type === 'LWLO', layers: Layer[] = [], tags: string[] = [], surfs = new Map<string, Surf>(), clips = new Map<number, string>(); let L = layer(), lastPolys = 0, base = 0; layers.push(L); if (ascii(b, 0, 4) !== 'FORM' || !['LWOB', 'LWLO', 'LWO2', 'LWO3', 'LXOB', 'LXPR'].includes(type)) throw new Error('not a LightWave object');
  const vec = (): RGB => [r.f32(), r.f32(), r.f32()];
  const surface2 = (to: number, three: boolean) => {
    const name = s0(r), src = s0(r), s: Surf = { name, rough: .55, smooth: 0, color: [.78, .78, .78], ...(src ? surfs.get(src) : {}) }; surfs.set(name, s);
    const block = (to: number) => { const q: Proj = { kind: 5, axis: 1, size: [1, 1, 1], at: [0, 0, 0], wrap: [1, 1] }; let chan = '', kind = '', vm = '', clip = -1, on = true; const read = (to: number) => { for (const c of chunks(r, to, { short: !three })) { if (['IMAP', 'PROC', 'GRAD', 'SHDR'].includes(c.id)) { kind = c.id; s0(r); read(c.end); } else if (c.id === 'TMAP') read(c.end); else if (c.id === 'CHAN') chan = r.str(4); else if (c.id === 'ENAB') on = !!r.u16(); else if (c.id === 'PROJ') q.kind = r.u16(); else if (c.id === 'AXIS') q.axis = r.u16() % 3; else if (c.id === 'IMAG') clip = vx(r); else if (c.id === 'VMAP') vm = s0(r); else if (c.id === 'CNTR') q.at = vec(); else if (c.id === 'SIZE') q.size = vec(); else if (c.id === 'WRPW') q.wrap[0] = r.f32() || 1; else if (c.id === 'WRPH') q.wrap[1] = r.f32() || 1; } }; read(to); if (kind === 'IMAP' && on && chan === 'COLR' && clip >= 0 && s.clip === undefined) { s.clip = clip; if (q.kind === 5) s.uv = vm; else s.proj = q; } };
    const inside = (to: number) => { for (const c of chunks(r, to, { short: !three })) { if (c.id === 'COLR') { const v = vec(); s.color = v; } else if (c.id === 'TRAN') { const t = r.f32(); if (t > 0) s.opacity = 1 - t; } else if (c.id === 'SMAN') s.smooth = r.f32(); else if (c.id === 'GLOS') s.rough = Math.min(.9, Math.max(.15, 1 - r.f32() * .8)); else if (c.id === 'VCOL') { r.skip(4); vx(r); r.skip(4); s.vcol = s0(r); } else if (c.id === 'BLOK') block(c.end); } };
    if (!three) return inside(to);
    // The newest files keep a surface as a graph of nodes; the values that matter carry their names.
    let node = '', key = '', input3 = '', from = ''; const pics = new Map<string, number>(), wires: [string, string][] = [];
    const deep = (to: number, form: string, d: number): void => {
      for (const c of chunks(r, to)) {
        if (c.id === 'FORM') { const t = r.str(4); if (t === 'VALU' && form === 'VALU') { const f = new Reader(b, false, c.end - 8), x = f.f64(); if (key === 'Color' && c.size >= 32) { f.seek(c.end - 24); s.color = [srgb(f.f64()), srgb(f.f64()), srgb(f.f64())]; } else if (x >= 0 && x <= 1) { if (key === 'Metallic') s.metal = x; else if (key === 'Roughness') s.rough = Math.max(.1, x); else if (key === 'Transparency' && x > .02) s.opacity = 1 - x * .8; } } if (d < 40) deep(c.end, t, d + 1); }
        else if (c.id === 'NAME' && form === 'ENTR') key = r.cstr(); else if (c.id === 'NNME') node = r.cstr(); else if (c.id === 'IMAG' && c.size <= 8) pics.set(node, vx(r)); else if (c.id === 'IINM') input3 = r.cstr(); else if (c.id === 'IINN') { from = r.cstr(); wires.push([input3, from]); } else if (c.id === 'SMAN' && c.size >= 4) s.smooth = r.f32(); else if (c.id === 'VMAP' && pics.size && s.uv === undefined) s.uv = s0(r);
      }
    }; deep(to, '', 0); const w = wires.find(x => /^(Base )?Colou?r$|^Diffuse$/.test(x[0]) && pics.has(x[1])); if (w) { s.clip = pics.get(w[1]); s.uv ??= ''; }
  };
  const surface1 = (to: number) => {
    const name = s0(r), s: Surf = { name, rough: .6, smooth: 0, color: [.78, .78, .78] }; let tex = '', proj: Proj | undefined, size = [1, 1, 1], at = [0, 0, 0], wrap = [1, 1], kind = 0, axis = -1; surfs.set(name, s);
    for (const c of chunks(r, to, { short: true })) { if (c.id === 'COLR') s.color = [r.u8() / 255, r.u8() / 255, r.u8() / 255]; else if (c.id === 'FLAG') { if (r.u16() & 4 && !s.smooth) s.smooth = 1.56; } else if (c.id === 'SMAN') s.smooth = r.f32(); else if (c.id === 'TRAN') { const t = r.u16() / 256; if (t > 0) s.opacity = 1 - t; } else if (c.id === 'VTRN') { const t = r.f32(); if (t > 0) s.opacity = 1 - t; } else if (/^[A-Z]TEX$/.test(c.id)) { tex = c.id; if (tex === 'CTEX') { const t = s0(r).toLowerCase(); kind = t.startsWith('cyl') ? 1 : t.startsWith('sph') ? 2 : t.startsWith('plan') ? 0 : -1; } } else if (tex === 'CTEX') { if (c.id === 'TIMG') { const f = s0(r); if (kind >= 0 && f && f[0] !== '(') { s.file = f; proj = { kind, axis: 0, size, at, wrap }; } } else if (c.id === 'TFLG') { const f = r.u16(); axis = f & 1 ? 0 : f & 2 ? 1 : 2; } else if (c.id === 'TSIZ') size = vec(); else if (c.id === 'TCTR') at = vec(); else if (c.id === 'TFP0' || c.id === 'TWRP') { if (c.id === 'TFP0') wrap[0] = r.f32() || 1; } else if (c.id === 'TFP1') wrap[1] = r.f32() || 1; } }
    if (proj) s.proj = { ...proj, size, at, wrap, axis: Math.max(0, axis) };
  };
  for (const c of chunks(r.seek(12), end)) {
    let id = c.id; if (id === 'FORM') id = r.str(4) + '*';
    if (id === 'TAGS' || id === 'SRFS') while (r.pos < c.end) tags.push(s0(r));
    else if (id === 'LAYR' && type !== 'LXOB') { if (L.p.length || L.name) layers.push(L = layer()); if (old) { r.skip(2); L.hidden = !(r.u16() & 1); L.name = s0(r); } else { r.skip(2); L.hidden = !!(r.u16() & 1); L.pivot = vec(); L.name = s0(r); } }
    else if (id === 'LAYR') { if (L.p.length || L.name) layers.push(L = layer()); r.skip(4); L.pivot = vec(); L.name = s0(r); L.index = r.pos + 50 <= c.end ? r.skip(46).u32() : -1; }
    else if (id === 'PNTS') { base = L.p.length / 3; const n = Math.min((c.end - c.at) / 12 | 0, 2e7); for (let i = 0; i < n * 3; i++) L.p.push(r.f32()); }
    else if (id === 'POLS' && old) { while (r.pos + 4 <= c.end) { const n = r.u16(), f: number[] = []; for (let i = 0; i < n && r.pos + 2 <= c.end; i++) f.push(r.u16()); let s = r.pos + 2 <= c.end ? r.i16() : 1; if (s < 0) { s = -s; r.skip(2); } L.polys.push(f); L.surf.push(s - 1); L.soft.push(false); } }
    else if (id === 'POLS') { const t = r.str(4); lastPolys = L.polys.length; if (t === 'FACE' || t === 'PTCH' || t === 'SUBD' || t === 'PSUB' || t === 'CURV') while (r.pos + 2 <= c.end) { const n = r.u16() & 1023, f: number[] = []; for (let i = 0; i < n && r.pos + 2 <= c.end; i++) f.push(vx(r) + base); L.polys.push(t === 'CURV' ? [] : f); L.surf.push(-1); L.soft.push(t !== 'FACE' && t !== 'CURV'); } else lastPolys = Infinity; }
    else if (id === 'PTAG') { const t = r.str(4); if (t === 'SURF' || t === 'MATR') while (r.pos + 4 <= c.end) { const p = vx(r) + lastPolys, t = r.u16(); if (p < L.surf.length) L.surf[p] = t; } }
    else if (id === 'VMAP' || id === 'VMAD') { const t = r.str(4), d = r.u16(), n = s0(r), mad = id === 'VMAD'; if (t === 'TXUV' && !mad || (t === 'RGB ' || t === 'RGBA') && !mad) { const to = t === 'TXUV' ? L.uv : L.col, m = to.get(n) ?? new Map<number, number[]>(); to.set(n, m); while (r.pos + 2 + d * 4 <= c.end) { const v = vx(r) + base, a: number[] = []; for (let i = 0; i < d; i++) a.push(r.f32()); m.set(v, a); } } else if (mad && (t === 'TXUV' || t === 'RGB ' || t === 'RGBA')) { const m = L.vmad.get(t[0] + n) ?? new Map<string, number[]>(); L.vmad.set(t[0] + n, m); while (r.pos + 4 + d * 4 <= c.end) { const v = vx(r) + base, p = vx(r) + lastPolys, a: number[] = []; for (let i = 0; i < d; i++) a.push(r.f32()); m.set(p + '/' + v, a); } } }
    else if (id === 'CLIP' || id === 'CLIP*') { const three = id === 'CLIP*'; if (three) { const e = c.end, t = ascii(b, r.pos, Math.min(4000, e - r.pos)), i = t.indexOf('STIL'); const idx = new Reader(b, false, r.pos).u32(); if (i >= 0) { const q = new Reader(b, false, r.pos + i + 8), m = /([^\0]+\.\w{3,4})\0/.exec(ascii(b, q.pos, Math.min(300, e - q.pos))); if (m) clips.set(idx, m[1]); } } else { const i = r.u32(); for (const k of chunks(r, c.end, { short: true })) if (k.id === 'STIL') clips.set(i, s0(r)); } }
    else if (id === 'SURF') { if (old) surface1(c.end); else surface2(c.end, false); } else if (id === 'SURF*') surface2(c.end, true);
  }
  return { layers: layers.filter(l => l.p.length), tags, surfs, clips, type };
}

/** One layer in world places. */
export function draw(L: Layer, tags: string[], surfs: Map<string, Surf>, at0: number[]): Mesh[] {
  const out: Mesh[] = [];
  const own = tags.map(t => surfs.get(t) ?? { name: t, color: [.78, .78, .78] as RGB, rough: .6, smooth: 0 }), groups = new Map<string, number[]>(); L.polys.forEach((f, i) => { if (f.length < 3) return; const k = Math.max(-1, L.surf[i]) + (L.soft[i] ? 's' : ''); (groups.get(k) ?? groups.set(k, []).get(k)!).push(i); });
  const soft = [...groups].filter(g => g[0].endsWith('s')).flatMap(g => g[1]), hard = [...groups].filter(g => !g[0].endsWith('s')); const sets: number[][] = hard.map(g => g[1]); if (soft.length) sets.push(soft);
  for (const set of sets) {
    const S = own[L.surf[set[0]]] as Surf | undefined, sub = set === soft, f = set.map(i => L.polys[i]), { v, at } = faces(f); let uv: Float32Array | undefined, col: Float32Array | undefined; if (f.some(q => q.some(i => i >= L.p.length / 3))) { const ok = set.filter(i => L.polys[i].every(q => q < L.p.length / 3)); if (!ok.length) continue; set.length = 0; set.push(...ok); const z = faces(set.map(i => L.polys[i])); out.push(...build({ p: L.p, ...z }, [S], at0, L.name)); continue; }
    if (S && S.uv === '' && L.uv.size) S.uv = [...L.uv.keys()][0]; const map = S?.uv !== undefined ? L.uv.get(S.uv) : undefined, mad = S?.uv !== undefined ? L.vmad.get('T' + S.uv) : undefined, cn = S?.vcol ?? (S?.texture ? undefined : [...L.col.keys()][0]), cm = cn !== undefined ? L.col.get(cn) : undefined, cd = cn !== undefined ? L.vmad.get('R' + cn) : undefined;
    if (S?.texture && (map || mad || S.proj)) { uv = new Float32Array(v.length * 2); set.forEach((pi, k) => { const l = L.polys[pi], q = l.map(i => S.proj ? thrown(S.proj, L.p, i) : mad?.get(pi + '/' + i) ?? map?.get(i) ?? [0, 0]); if (S.proj && S.proj.kind) { const w = S.proj.wrap[0], mx = Math.max(...q.map(x => x[0])); for (const x of q) if (mx - x[0] > w / 2) x[0] += w; } q.forEach((x, j) => { uv![(at[k] + j) * 2] = x[0]; uv![(at[k] + j) * 2 + 1] = 1 - x[1]; }); }); }
    if ((cm || cd) && !S?.texture) { col = new Float32Array(v.length * 3); set.forEach((pi, k) => L.polys[pi].forEach((i, j) => { const x = cd?.get(pi + '/' + i) ?? cm?.get(i) ?? S?.color ?? [1, 1, 1]; col!.set(x.slice(0, 3), (at[k] + j) * 3); })); }
    const g: Poly = { p: L.p, v, at, uv, col, mat: sub ? set.map(i => Math.max(0, L.surf[i])) : undefined, smooth: sub ? true : !!S?.smooth, crease: sub ? undefined : S?.smooth || undefined }; out.push(...build(sub ? smoothed(g, 2) : g, sub ? own : [S], at0, L.name || S?.name));
  }
  const seg: number[] = []; for (const f of L.polys) if (f.length === 2) for (const i of f) seg.push(L.p[i * 3] ?? 0, L.p[i * 3 + 1] ?? 0, L.p[i * 3 + 2] ?? 0); if (seg.length) out.push(lines(seg, at0));
  return out;
}
export async function lwoMeshes(b: Bytes, input: Input) {
  const { layers, tags, surfs, clips } = parse(b); for (const s of surfs.values()) if (s.clip !== undefined) s.file = clips.get(s.clip); const missing = await pictures([...surfs.values()], input), out: Mesh[] = [], shown = layers.some(l => !l.hidden) ? layers.filter(l => !l.hidden) : layers;
  for (const L of shown) out.push(...draw(L, tags, surfs, FLIP));
  return { meshes: out.filter(m => m.positions.length), missing, layers: shown.length };
}
export async function lwo(input: Input): Promise<Opened> { const m = await lwoMeshes(input.bytes, input), l = done(m.meshes, 'There is no model in this file.'); return { view: { kind: 'mesh', meshes: l, up: 'y' }, facts: { Layers: m.layers > 1 ? m.layers : undefined, Triangles: count(l), Pictures: m.missing ? `${m.missing} not next to the file` : undefined } }; }

/** A scene only names its objects: each one is a file beside it. */
export async function lws(input: Input): Promise<Opened> {
  const text = decodeText(input.bytes); if (!/^LWSC/.test(text)) throw new Error('not a LightWave scene'); const L = text.split(/\r\n|\n|\r/).map(l => l.trim()); interface O { file: string; k: number[]; up: number; id: number; layer?: number; pivot: number[] } const obs: O[] = []; let cur: O | null = null, seen = 0, kind = 1;
  for (let i = 1; i < L.length; i++) {
    const w = L[i].split(/\s+/); if (/^(LoadObject|LoadObjectLayer|AddNullObject)$/.test(w[0])) { const t = L[i].slice(w[0].length).trim(), m = w[0] === 'LoadObjectLayer' ? /^(\d+)\s+(?:([\dA-Fa-f]{8})\s+)?(.*)$/.exec(t) : /^(?:([\dA-Fa-f]{8})\s+)?(.*)$/.exec(t); obs.push(cur = { file: w[0] === 'AddNullObject' ? '' : m?.[m.length - 1] ?? '', k: [0, 0, 0, 0, 0, 0, 1, 1, 1], up: -1, id: obs.length, layer: w[0] === 'LoadObjectLayer' ? +m![1] : undefined, pivot: [0, 0, 0] }); seen = 0; kind = 1; } else if (/^(AddLight|AddCamera|AddBone|ShowCamera|LightName|CameraName|LightMotion|CameraMotion|BoneName)/.test(w[0])) { cur = null; }
    else if (cur && /^(ObjectMotion|NumChannels)/.test(w[0]) && kind) { if (w[0] === 'ObjectMotion' && /^\d+$/.test(L[i + 1])) { const v = L[i + 3]?.split(/\s+/).map(Number); if (v && v.length >= 9) cur.k = [v[0], v[1], v[2], v[3] * rad, v[4] * rad, v[5] * rad, v[6], v[7], v[8]]; kind = 0; i += 4; } } else if (cur && w[0] === 'Channel') seen = +w[1]; else if (cur && w[0] === 'Key' && seen >= 0 && seen < 9) { cur.k[seen] = +w[1]; seen = -1; }
    else if (cur && w[0] === 'ParentObject') cur.up = +w[1] - 1; else if (cur && w[0] === 'ParentItem') { const n = parseInt(w[1], 16); if (n >>> 28 === 1) cur.up = n & 0xffff; } else if (cur && w[0] === 'PivotPosition') cur.pivot = w.slice(1, 4).map(Number);
  }
  const world = (o: O, d = 0): number[] => { const k = o.k, m = mul(mul(move(k[0], k[1], k[2]), euler(k[4], k[3], k[5], 'ZXY')), mul(scale(k[6], k[7], k[8]), move(-o.pivot[0], -o.pivot[1], -o.pivot[2]))), p = obs[o.up]; return p && d < 50 && p !== o ? mul(world(p, d + 1), m) : m; }, meshes: Mesh[] = []; let missing = 0; const files = new Map<string, Mesh[] | null>();
  for (const o of obs) { if (!o.file) continue; const n = o.file.split(/[\\/:]/).pop()!; let m = files.get(n); if (m === undefined) { const b = await input.sibling(n); m = b ? await lwoMeshes(b, input).then(x => x.meshes, () => null) : null; files.set(n, m); } if (!m) { missing++; continue; } const M = mul(FLIP, world(o)); for (const x of m) meshes.push({ ...x, matrix: mul(mul(M, FLIP), x.matrix ?? ID) }); }
  if (!meshes.length) { const names = [...new Set(obs.map(o => o.file.split(/[\\/:]/).pop()!).filter(Boolean))]; return { view: { kind: 'text', text }, facts: { 'Not next to it': names.slice(0, 4).join(', ') || undefined } }; } return { view: { kind: 'mesh', meshes, up: 'y' }, facts: { Objects: obs.filter(o => o.file).length, Triangles: count(meshes), Missing: missing || undefined }, also: [{ name: 'Source', view: { kind: 'text', text } }] };
}
