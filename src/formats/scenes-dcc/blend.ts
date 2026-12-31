import type { Input, Mesh, Opened, View } from '../../core/types.ts';
import { Blend, Ob, unpack } from './blend-file.ts';
import { ID, apply, build, count, euler, faces, inverse, lines, move, mul, picture, pictures, quat, scale, smoothed, srgb, turn, type Mat, type Poly, type RGB } from './scene.ts';
import { grid, type Curve3 as C3 } from './curves.ts';

const lin = (c: number[]): RGB => [srgb(c[0]), srgb(c[1]), srgb(c[2])];
const ROT = ['', 'XYZ', 'XZY', 'YXZ', 'YZX', 'ZXY', 'ZYX'];

export async function blend(input: Input): Promise<Opened> {
  const f = new Blend(await unpack(input.bytes)), skipped = new Set<string>(), mats = new Map<number, Mat>(), r = f.r;

  /* Where things are */
  const worlds = new Map<number, number[]>();
  const local = (o: Ob) => { const q = o.num('rotmode'), a = (n: string) => o.nums(n), l = a('loc'), d = a('dloc'), s = a(o.has('size') ? 'size' : 'scale'), ds = a('dscale'), rot = a('rot'), dr = a('drot'), w = a('quat'); const R = q === 0 && o.has('rotmode') ? quat(w[1], w[2], w[3], w[0]) : q === -1 ? turn(o.num('rotAxis', 0), o.num('rotAxis', 1), o.num('rotAxis', 2), o.num('rotAngle')) : euler((rot[0] ?? 0) + (dr[0] ?? 0), (rot[1] ?? 0) + (dr[1] ?? 0), (rot[2] ?? 0) + (dr[2] ?? 0), ROT[q] || 'XYZ'); const k = [0, 1, 2].map(i => (s[i] ?? 1) * (ds[i] || 1)); return mul(mul(move((l[0] ?? 0) + (d[0] ?? 0), (l[1] ?? 0) + (d[1] ?? 0), (l[2] ?? 0) + (d[2] ?? 0)), R), scale(k[0], k[1], k[2])); };
  const world = (o: Ob, deep = 0): number[] => { let m = worlds.get(o.at); if (m) return m; const saved = o.nums(o.has('obmat') ? 'obmat' : 'object_to_world'); if (saved.length === 16 && saved[15] && saved.every(isFinite)) m = saved; else { const p = o.to('parent'); m = local(o); if (p && deep < 100) { const pi = o.nums('parentinv'); m = mul(mul(world(p, deep + 1), pi.length === 16 && pi[15] ? pi : ID), m); } } worlds.set(o.at, m); return m; };

  /* What is on show */
  interface Shown { ob: Ob; m: number[] }
  const shown: Shown[] = [], scene = f.of('GLOB')[0]?.to('curscene') ?? f.of('SC')[0], seen = new Set<number>(), hiddenBase = new Set<bigint>(); let budget = 20000;
  const put = (ob: Ob | undefined, base: number[] | null, deep: number) => {
    if (!ob || ob.type !== 'Object' || budget-- < 0) return; if (!base) { if (seen.has(ob.at)) return; seen.add(ob.at); } const m = base ? mul(base, world(ob)) : world(ob); if (ob.num(ob.has('visibility_flag') ? 'visibility_flag' : 'restrictflag') & 1) return; shown.push({ ob, m });
    const g = ob.to('instance_collection') ?? ob.to('dup_group'); if (g && ob.num('transflag') & 256 && deep < 8) { const o = g.nums(g.has('instance_offset') ? 'instance_offset' : 'dupli_ofs'); group(g, mul(m, move(-(o[0] ?? 0), -(o[1] ?? 0), -(o[2] ?? 0))), deep + 1); }
  };
  const group = (g: Ob, base: number[] | null, deep: number) => { for (const x of g.list('gobject')) put(x.to('ob'), base, deep); if (deep < 30) for (const c of g.list('children')) { const k = c.to('collection'); if (k && !(k.num('flag') & 1)) group(k, base, deep + 1); } };
  if (scene) {
    const layer = scene.list('view_layers')[0];
    if (layer) { for (const b of layer.list('object_bases')) if (b.num('flag') & 256) hiddenBase.add(b.pointer('object')); const walk = (l: Ob, deep: number) => { if (l.num('flag') & (16 | 128)) return; const c = l.to('collection'); if (c && !(c.num('flag') & 1)) for (const x of c.list('gobject')) if (!hiddenBase.has(x.pointer('ob'))) put(x.to('ob'), null, 0); if (deep < 50) for (const k of l.list('layer_collections')) walk(k, deep + 1); }; for (const l of layer.list('layer_collections')) walk(l, 0); }
    else { const lay = scene.num('lay') || -1; for (const b of scene.list('base')) if (b.num('lay') & lay) put(b.to('object'), null, 0); }
  }
  if (!shown.some(s => [1, 2, 3].includes(s.ob.num('type')))) { shown.length = 0; seen.clear(); for (const o of f.of('OB')) put(o, null, 0); }

  /* Materials */
  const image = (i: Ob | undefined): Pick<Mat, 'texture' | 'file'> => { if (!i || i.type !== 'Image') return {}; const pk = i.to('packedfile') ?? i.list('packedfiles')[0]?.to('packedfile'), d = pk?.data('data'), n = i.text(i.has('filepath') ? 'filepath' : 'name'); return { texture: d && picture(r.b.subarray(d.at, d.at + Math.min(d.len, pk!.num('size') || d.len))), file: n }; };
  const material = (m: Ob | undefined): Mat => {
    if (!m || m.type !== 'Material') return {}; const old = mats.get(m.at); if (old) return old; const raw = [m.num('r'), m.num('g'), m.num('b')], out: Mat = { name: m.id, color: f.version >= 250 ? lin(raw) : raw as RGB, rough: .55 }; mats.set(m.at, out);
    if (f.version < 280 && m.num('mode') & 64 && m.has('alpha')) out.opacity = m.num('alpha');
    const tree = m.to('nodetree');
    if (m.num('use_nodes') && tree || tree && f.version >= 500) {
      const links = tree!.list('links'), nodes = tree!.list('nodes'), socket = (n: Ob, name: string) => n.list('inputs').find(s => s.text('name') === name), into = (s: Ob) => links.find(l => l.pointer('tosock') !== 0n && l.to('tosock')?.at === s.at)?.to('fromnode');
      const node = nodes.find(n => n.text('idname') === 'ShaderNodeBsdfPrincipled') ?? nodes.find(n => /Bsdf|Emission/.test(n.text('idname')));
      if (node) {
        const c = socket(node, 'Base Color') ?? socket(node, 'Color'), val = (n: string) => { const s = socket(node, n); return s && !into(s) ? s.to('default_value')?.num('value') : undefined; };
        if (c) { const v = c.to('default_value')?.nums('value'); let from = into(c); if (!from && v && v.length > 2) out.color = lin(v); for (const met = new Set<number>(), todo = from ? [from] : []; todo.length && !out.texture && !out.file;) { from = todo.shift()!; if (met.has(from.at)) continue; met.add(from.at); if (from.text('idname') === 'ShaderNodeTexImage') Object.assign(out, image(from.to('id'))); else if (from.text('idname') === 'ShaderNodeRGB') { const o = from.list('outputs')[0]?.to('default_value')?.nums('value'); if (o && o.length > 2) out.color = lin(o); } else for (const s of from.list('inputs')) { const n = into(s); if (n) todo.push(n); } } }
        const metal = val('Metallic'), rough = val('Roughness'), alpha = val('Alpha'), glass = val('Transmission Weight') ?? val('Transmission'); if (metal !== undefined) out.metal = metal; if (rough !== undefined) out.rough = rough; if (alpha !== undefined && alpha < 1) out.opacity = alpha; if (glass && glass > .5 || /Glass|Transparent|Refraction/.test(node.text('idname'))) out.opacity = .35;
      }
    } else for (let i = 0; i < 18 && !out.texture; i++) { const x = m.to('mtex', 'MTex', i) ?? undefined; if (!x || x.has('mapto') && !(x.num('mapto') & 1) || m.num('septex') >> i & 1) continue; const t = x.to('tex'); if (t?.num('type') === 8 && x.num('texco') & 16) Object.assign(out, image(t.to('ima'))); }
    return out;
  };
  const slots = (ob: Ob, me: Ob) => { const n = Math.min(256, Math.max(ob.num('totcol'), me.num('totcol'))), at = (o: Ob) => o.data('mat'), a = at(ob), b = at(me), bits = ob.data('matbits'), w = f.big ? 8 : 4; return Array.from({ length: n }, (_, i) => { const own = bits && i < bits.len ? r.b[bits.at + i] : ob.num('colbits') >> i & 1, d = own ? a : b; return material(d && i * w < d.len ? f.follow(f.pointer(d.at + i * w)) : undefined); }); };

  /* Meshes */
  const floats = (at: number, n: number) => { const o = new Float32Array(n); if (at + n * 4 > r.b.length) throw new Error('damaged'); for (let i = 0; i < n; i++) o[i] = r.v.getFloat32(at + i * 4, r.le); return o; };
  const ints = (at: number, n: number) => { const o = new Uint32Array(n); if (at + n * 4 > r.b.length) throw new Error('damaged'); for (let i = 0; i < n; i++) o[i] = r.v.getUint32(at + i * 4, r.le); return o; };
  interface Layer { name: string; at: number; len: number; type: number; active: number }
  const layers = (me: Ob, n: string): Layer[] => { const c = me.sub(n), l = c?.to('layers', 'CustomDataLayer'), out: Layer[] = []; if (l) for (let i = 0; i < Math.min(c!.num('totlayer'), l.room, 300); i++) { const x = l.item(i), d = x.data('data'); if (d) out.push({ name: x.text('name'), ...d, type: x.num('type'), active: x.num('active') }); } return out; };
  const stored = (me: Ob) => { const s = me.sub('attribute_storage'), a = s?.to('dna_attributes'), out: (Layer & { domain: number })[] = []; if (a) for (let i = 0; i < Math.min(s!.num('dna_attributes_num'), a.room, 1000); i++) { const x = a.item(i), arr = x.to('data'), n = x.data('name'), d = arr?.data('data'); if (d && n && arr!.type === 'AttributeArray') out.push({ name: r.seek(n.at).text(n.len), ...d, type: [50, 45, 52, 11, 0, 10, 49, 48, 0, 17, 47][x.num('data_type')] ?? 0, active: 0, domain: x.num('domain') }); } return out; };
  const read = (me: Ob, own: Mat[]): Poly | undefined => {
    const V = me.num('totvert'), L = me.num('totloop'), P = me.num('totpoly'), T = me.num('totface'); if (V <= 0 || V > 2e7 || L > 6e7 || P > 2e7) return;
    const st = stored(me), vl = [...layers(me, me.has('vdata') ? 'vdata' : 'vert_data'), ...st.filter(x => x.domain === 0)], ll = [...layers(me, me.has('ldata') ? 'ldata' : 'corner_data'), ...st.filter(x => x.domain === 3)], pl = [...layers(me, me.has('pdata') ? 'pdata' : 'face_data'), ...st.filter(x => x.domain === 2)];
    let p: Float32Array; const mv = me.to('mvert', 'MVert') ?? undefined, pos = vl.find(l => l.name === 'position' && l.type === 48);
    if (pos) p = floats(pos.at, V * 3); else { const d = mv ?? undefined, x = d ? { at: d.at, len: d.block.len } : vl.find(l => l.type === 0), s = f.byName.get('MVert')?.size; if (!x || !s || x.len < V * s) return; p = new Float32Array(V * 3); for (let i = 0; i < V; i++) for (let j = 0; j < 3; j++) p[i * 3 + j] = r.v.getFloat32(x.at + i * s + j * 4, r.le); }
    const pictured = (img: Ob | undefined) => { const i = image(img); if (!i.texture && !i.file) return -1; const k = own.findIndex(m => m.file === i.file && m.name === '\0face'); if (k >= 0) return k; own.push({ name: '\0face', color: [.8, .8, .8], rough: .6, ...i }); return own.length - 1; };
    if (P > 0 && L > 0) {
      let v: Uint32Array, at = new Uint32Array(P + 1), mat = new Uint32Array(P), smooth: Uint8Array = new Uint8Array(P).fill(1); const cv = ll.find(l => l.name === '.corner_vert'), off = me.data('poly_offset_indices') ?? me.data('face_offset_indices'), ml = me.to('mloop', 'MLoop'), mp = me.to('mpoly', 'MPoly');
      if (cv) v = ints(cv.at, L); else { const x = ml ?? undefined; if (!x || x.room < L) return; v = new Uint32Array(L); for (let i = 0; i < L; i++) v[i] = r.v.getUint32(x.at + i * x.s.size, r.le); }
      if (off && off.len >= (P + 1) * 4) at = ints(off.at, P + 1); else { if (!mp || mp.room < P) return; const s = mp.s.size, a = mp.offset('loopstart'), b = mp.offset('totloop'), c = mp.offset('mat_nr'), g = mp.offset('flag'), nv: number[] = []; for (let i = 0; i < P; i++) { const q = mp.at + i * s, x = r.v.getUint32(q + a, r.le); at[i] = x; at[i + 1] = x + Math.max(0, r.v.getInt32(q + b, r.le)); if (c >= 0) mat[i] = r.v.getUint16(q + c, r.le); smooth[i] = r.b[q + g] & 1; if (i && at[i] !== x) nv.push(i); } }
      const mi = pl.find(l => l.name === 'material_index' && l.type === 11), sh = pl.find(l => l.name === 'sharp_face'); if (mi && mi.len >= P * 4) mat = ints(mi.at, P); if (sh && sh.len >= P) for (let i = 0; i < P; i++) smooth[i] = r.b[sh.at + i] ? 0 : 1;
      if (at[P] > L) return;
      const uvs = ll.filter(l => (l.type === 16 || l.type === 49) && l.name[0] !== '.'), ul = uvs[uvs[0]?.active ?? 0] ?? uvs[0], old = !ul ? me.to('mloopuv', 'MLoopUV') : undefined, size = ul ? ul.type === 49 ? 8 : f.byName.get('MLoopUV')?.size ?? 12 : old?.s.size ?? 0, base = ul?.at ?? old?.at; let uv: Float32Array | undefined;
      if (base !== undefined && base + L * size <= r.b.length) { uv = new Float32Array(L * 2); for (let i = 0; i < L; i++) { uv[i * 2] = r.v.getFloat32(base + i * size, r.le); uv[i * 2 + 1] = 1 - r.v.getFloat32(base + i * size + 4, r.le); } }
      const cl = own.every(m => !m.texture && !m.file) ? ll.find(l => l.type === 17 && l.len >= L * 4) : undefined, cf = own.every(m => !m.texture && !m.file) && !cl ? vl.find(l => l.type === 47 && l.len >= V * 16) : undefined; let col: Float32Array | undefined;
      if (cl) { col = new Float32Array(L * 3); for (let i = 0; i < L; i++) for (let j = 0; j < 3; j++) col[i * 3 + j] = r.b[cl.at + i * 4 + j] / 255; } else if (cf) { const c = floats(cf.at, V * 4); col = new Float32Array(L * 3); for (let i = 0; i < L; i++) for (let j = 0; j < 3; j++) col[i * 3 + j] = srgb(c[v[i] * 4 + j]); } if (col?.every(x => x > .99)) col = undefined;
      const tp = me.to('mtpoly', 'MTexPoly'); if (tp && tp.room >= P && uv && f.version < 280 && !own.some(m => m.texture)) { const cache = new Map<bigint, number>(); for (let i = 0; i < P; i++) { const x = tp.item(i), k = x.pointer('tpage'); if (!k) continue; let q = cache.get(k); if (q === undefined) cache.set(k, q = pictured(x.to('tpage'))); if (q >= 0) mat[i] = q; } }
      const auto = me.num('flag') & 32 && f.version < 401 ? me.num('smoothresh') : 0; return { p, v, at, uv, col, mat, smooth, crease: auto ? auto > 4 || Number.isInteger(auto) ? auto * Math.PI / 180 : auto : undefined };
    }
    const mf = me.to('mface', 'MFace'); if (!mf || T <= 0 || mf.room < T) return; const l: number[][] = [], keep: number[] = [], s = mf.s.size, wide = f.byName.get('MFace')!.fields.get('v1')?.type === 'int', w = wide ? 4 : 2, a = mf.offset('v1'), c = mf.offset('mat_nr'), g = mf.offset('flag'), get = (q: number) => wide ? r.v.getUint32(q, r.le) : r.v.getUint16(q, r.le);
    for (let i = 0; i < T; i++) { const q = mf.at + i * s + a, x = [get(q), get(q + w), get(q + 2 * w), get(q + 3 * w)]; if (!x[2] && !x[3]) continue; if (!x[3]) x.pop(); l.push(x); keep.push(i); }
    const { v, at } = faces(l), mat = Uint32Array.from(keep, i => c < 0 ? 0 : r.b[mf.at + i * s + c]), smooth = Uint8Array.from(keep, i => r.b[mf.at + i * s + g] & 1), tf = me.to('mtface', 'MTFace') ?? me.to('tface', 'TFace'); let uv: Float32Array | undefined;
    if (tf && tf.room >= T) { uv = new Float32Array(v.length * 2); const cache = new Map<bigint, number>(), o = tf.offset('uv'); keep.forEach((i, k) => { const q = tf.item(i); for (let j = 0; j < l[k].length; j++) { uv![(at[k] + j) * 2] = r.v.getFloat32(q.at + o + j * 8, r.le); uv![(at[k] + j) * 2 + 1] = 1 - r.v.getFloat32(q.at + o + j * 8 + 4, r.le); } const t = q.pointer('tpage'); if (t && !own.some(m => m.texture && m.name !== '\0face')) { let z = cache.get(t); if (z === undefined) cache.set(t, z = pictured(q.to('tpage'))); if (z >= 0) mat[k] = z; } }); }
    return { p, v, at, uv, mat, smooth, crease: me.num('flag') & 32 ? (me.num('smoothresh') || 30) * Math.PI / 180 : undefined };
  };

  const modify = (g: Poly, ob: Ob, me: Ob): Poly => {
    let any = false;
    for (const m of ob.list('modifiers')) {
      const h = m.sub('modifier') ?? m; if (!(h.num('mode') & 1)) continue; any = true;
      if (m.type === 'MirrorModifierData') { const fl = m.num('flag'), ax = fl & 56 ? [0, 1, 2].filter(a => fl & 8 << a) : [m.num('axis') % 3], o = m.to('mirror_ob'), to = o ? mul(inverse(world(ob)), world(o)) : null; for (const a of ax) g = mirror(g, a, fl & 128 ? -1 : m.num('tolerance') || 1e-3, to); }
      else if (m.type === 'SubsurfModifierData') { const n = m.num('levels'); if (m.num('subdivType') !== 1) g = smoothed(g, n); }
      else if (m.type === 'ArrayModifierData') g = array(g, m) ?? (skipped.add('Array'), g);
      else if (m.type === 'SolidifyModifierData') g = thick(g, m.num('offset'), m.num('offset_fac'));
      else if (!['ArmatureModifierData', 'CollisionModifierData', 'EdgeSplitModifierData', 'WeightedNormalModifierData', 'TriangulateModifierData', 'UVProjectModifierData'].includes(m.type)) skipped.add(m.type === 'NodesModifierData' ? 'geometry nodes' : m.type.replace('ModifierData', '').replace(/(?!^)([A-Z])/g, ' $1').toLowerCase());
    }
    if (!any && me.num('flag') & 128 && f.version < 245) g = smoothed(g, me.num('subdiv')); return g;
  };

  const meshes: Mesh[] = [], wires: Mesh[] = [], pending: { g: Poly; mats: Mat[]; m: number[]; name: string }[] = [], cache = new Map<string, { g: Poly; mats: Mat[] } | null>(); let objects = 0;
  for (const { ob, m } of shown) {
    const type = ob.num('type'), d = ob.to('data'); if (!d) continue;
    if (type === 1 && d.type === 'Mesh') {
      if (ob.num('dt') && ob.num('dt') < 3 && shown.length > 1 && !d.num('totpoly') && !d.num('totface')) continue;
      const alone = !ob.list('modifiers').length, key = d.at + ':' + (alone ? 0 : ob.at); let g = cache.get(key); if (g === undefined) { const own = slots(ob, d); let q: Poly | undefined; try { q = read(d, own); if (q) q = modify(q, ob, d); } catch { q = undefined; } cache.set(key, g = q ? { g: q, mats: own } : null); }
      if (g) { pending.push({ g: g.g, mats: alone && ob.num('totcol') && slots(ob, d).length === g.mats.length ? slots(ob, d) : g.mats, m, name: ob.id }); objects++; }
    } else if ((type === 2 || type === 3) && d.type === 'Curve') { const c = curve(f, d); if (c.g) { pending.push({ g: c.g, mats: slots(ob, d), m, name: ob.id }); objects++; } if (c.wire.length) wires.push(lines(c.wire, m, undefined, ob.id)); }
    else if (type === 4) skipped.add('text objects'); else if (type === 5) skipped.add('metaballs'); else if ([26, 27, 28, 29].includes(type)) skipped.add(['drawings', 'hair', 'point clouds', 'volumes'][type - 26]);
  }
  await pictures(pending.flatMap(p => p.mats), input);
  const made = new Map<Poly, Map<string, Mesh[]>>();
  for (const { g, mats, m, name } of pending) { const key = mats.map(x => x.name).join('\n'); let by = made.get(g); if (!by) made.set(g, by = new Map()); let k = by.get(key); if (!k) by.set(key, k = build(g, mats, undefined, name)); for (const x of k) meshes.push({ ...x, matrix: m, name }); }
  const draw = meshes.some(x => x.positions.length) ? meshes : wires, t = f.blocks.find(b => b.code === 'TEST'); let thumb: View | undefined;
  if (t) { const w = r.v.getUint32(t.at, r.le), h = r.v.getUint32(t.at + 4, r.le); if (w && h && w <= 1024 && h <= 1024 && t.len >= 8 + w * h * 4) { const o = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) o.set(r.b.subarray(t.at + 8 + (h - 1 - y) * w * 4, t.at + 8 + (h - y) * w * 4), y * w * 4); if (o.some(x => x)) thumb = { kind: 'image', w, h, rgba: o }; } }
  const V = f.version, facts = { Made: `Blender ${V / 100 | 0}.${V % 100}`, Objects: objects || undefined, Triangles: draw === meshes ? count(meshes) : undefined, 'Not shown': skipped.size ? [...skipped].slice(0, 4).join(', ') : undefined };
  if (!draw.length) { if (thumb) return { view: thumb, facts: { ...facts, Shown: 'the saved preview' } }; throw new Error('There is nothing to draw in this Blender file.'); }
  return { view: { kind: 'mesh', meshes: draw, up: 'z' }, facts, also: thumb ? [{ name: 'Preview', view: thumb }] : undefined };
}

/* The few modifiers that decide what a model looks like */
const join = (a: Poly, b: Poly): Poly => { const n = a.p.length / 3, A = a.at.length - 1, C = a.at[A], cat = (x?: ArrayLike<number>, y?: ArrayLike<number>) => { if (!x || !y) return; const o = new Float32Array(x.length + y.length); o.set(x as Float32Array); o.set(y as Float32Array, x.length); return o; }, v = new Uint32Array(C + b.at[b.at.length - 1]), at = new Uint32Array(a.at.length + b.at.length - 1); for (let i = 0; i < C; i++) v[i] = a.v[i]; for (let i = C; i < v.length; i++) v[i] = b.v[i - C] + n; at.set(a.at as Uint32Array); for (let i = 1; i < b.at.length; i++) at[A + i] = b.at[i] + C; return { p: cat(a.p, b.p)!, v, at, uv: cat(a.uv, b.uv), col: cat(a.col, b.col), mat: cat(a.mat, b.mat), smooth: typeof a.smooth === 'boolean' ? a.smooth : cat(a.smooth as ArrayLike<number>, b.smooth as ArrayLike<number>), crease: a.crease }; };
const flipped = (g: Poly): Poly => { const F = g.at.length - 1, C = g.at[F], v = new Uint32Array(C), turnRound = (s: ArrayLike<number> | undefined, w: number) => { if (!s) return; const o = new Float32Array(C * w); for (let f = 0; f < F; f++) { const a = g.at[f], n = g.at[f + 1] - a; for (let i = 0; i < n; i++) for (let j = 0; j < w; j++) o[(a + i) * w + j] = s[(a + n - 1 - i) * w + j]; } return o; }; for (let f = 0; f < F; f++) { const a = g.at[f], n = g.at[f + 1] - a; for (let i = 0; i < n; i++) v[a + i] = g.v[a + n - 1 - i]; } return { ...g, v, uv: turnRound(g.uv, 2), col: turnRound(g.col, 3) }; };
function mirror(g: Poly, axis: number, near: number, to: number[] | null): Poly {
  const s = scale(axis === 0 ? -1 : 1, axis === 1 ? -1 : 1, axis === 2 ? -1 : 1), m = to ? mul(mul(to, s), inverse(to)) : s, n = g.p.length / 3, q = new Float32Array(n * 3), p = Float32Array.from(g.p), same = new Uint8Array(n);
  for (let i = 0; i < n; i++) { const a = apply(m, p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); if (near >= 0 && Math.hypot(a[0] - p[i * 3], a[1] - p[i * 3 + 1], a[2] - p[i * 3 + 2]) <= near) { same[i] = 1; for (let j = 0; j < 3; j++) p[i * 3 + j] = (p[i * 3 + j] + a[j]) / 2; } q.set(a, i * 3); }
  const o = join({ ...g, p }, flipped({ ...g, p: q })), v = o.v as Uint32Array; for (let i = g.at[g.at.length - 1]; i < v.length; i++) if (same[v[i] - n]) v[i] -= n; return o;
}
function array(g: Poly, m: Ob): Poly | undefined {
  const ot = m.num('offset_type'), fit = m.num('fit_type'), n = g.p.length / 3; if (ot & 4 || m.pointer('start_cap') || m.pointer('end_cap')) return; const lo = [1e30, 1e30, 1e30], hi = [-1e30, -1e30, -1e30]; for (let i = 0; i < n * 3; i++) { lo[i % 3] = Math.min(lo[i % 3], g.p[i]); hi[i % 3] = Math.max(hi[i % 3], g.p[i]); }
  const d = [0, 1, 2].map(k => (ot & 1 ? m.num('offset', k) : 0) + (ot & 2 ? m.num('scale', k) * (hi[k] - lo[k]) : 0)), len = Math.hypot(...d); if (fit > 1) return; const k = fit === 1 ? len ? Math.floor((m.num('length') + 1e-6) / len) + 1 : 1 : m.num('count'); if (k < 1 || k * g.at.length > 2e6 || k > 5000) return;
  const F = g.at.length - 1, C = g.at[F], rep = (s: ArrayLike<number> | undefined) => { if (!s) return; const o = new Float32Array(s.length * k); for (let i = 0; i < k; i++) o.set(s as Float32Array, i * s.length); return o; }, p = rep(g.p)!, v = new Uint32Array(C * k), at = new Uint32Array(F * k + 1); for (let i = 0; i < k; i++) { for (let j = 0; j < n; j++) for (let a = 0; a < 3; a++) p[(i * n + j) * 3 + a] += d[a] * i; for (let j = 0; j < C; j++) v[i * C + j] = g.v[j] + i * n; for (let j = 1; j <= F; j++) at[i * F + j] = g.at[j] + i * C; }
  return { p, v, at, uv: rep(g.uv), col: rep(g.col), mat: rep(g.mat), smooth: typeof g.smooth === 'object' ? rep(g.smooth) : g.smooth, crease: g.crease };
}
function thick(g: Poly, by: number, side: number): Poly {
  const n = g.p.length / 3, N = new Float32Array(n * 3), F = g.at.length - 1; if (!by) return g; const edge = new Map<number, [number, number, number]>();
  for (let f = 0; f < F; f++) { let x = 0, y = 0, z = 0; const s = g.at[f], k = g.at[f + 1] - s; for (let i = 0; i < k; i++) { const u = g.v[s + i], w = g.v[s + (i + 1) % k], a = u * 3, b = w * 3; x += (g.p[a + 1] - g.p[b + 1]) * (g.p[a + 2] + g.p[b + 2]); y += (g.p[a + 2] - g.p[b + 2]) * (g.p[a] + g.p[b]); z += (g.p[a] - g.p[b]) * (g.p[a + 1] + g.p[b + 1]); const e = u < w ? u * n + w : w * n + u; if (edge.has(e)) edge.delete(e); else edge.set(e, [u, w, f]); } const l = Math.hypot(x, y, z) || 1; for (let i = 0; i < k; i++) { const a = g.v[s + i] * 3; N[a] += x / l; N[a + 1] += y / l; N[a + 2] += z / l; } }
  const put = (d: number) => { const p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; for (let j = 0; j < 3; j++) p[i * 3 + j] = g.p[i * 3 + j] + N[i * 3 + j] / l * d; } return p; };
  const out = by * (side + 1) / 2, a: Poly = { ...g, p: put(out) }, o = join(a, flipped({ ...g, p: put(out - by) })), l = [...edge.values()]; if (!l.length) return o;
  const rim: Poly = { p: o.p, ...faces(l.map(([u, w]) => [w, u, u + n, w + n])), mat: g.mat && Uint32Array.from(l, x => g.mat![x[2]]), smooth: new Uint8Array(l.length), uv: g.uv && new Float32Array(l.length * 8), col: g.col && new Float32Array(l.length * 12).fill(.8) }, r = join(o, { ...rim, p: new Float32Array(0) }), v = r.v as Uint32Array; for (let i = o.at[o.at.length - 1]; i < v.length; i++) v[i] -= n * 2; return { ...r, p: o.p };
}

/* Curves and surfaces */
function curve(f: Blend, c: Ob): { g?: Poly; wire: number[] } {
  const flag = c.num('flag'), solid = !(flag & 1), depth = c.num('ext2'), out = c.num('ext1'), wire: number[] = [], paths: { p: number[][]; closed: boolean }[] = [], P: number[] = [], L: number[][] = []; let sm = true;
  for (const n of c.list('nurb')) {
    const type = n.num('type') & 7, U = n.num('pntsu'), V = n.num('pntsv'), cu = !!(n.num('flagu') & 1), cv = !!(n.num('flagv') & 1), res = Math.max(1, Math.min(32, n.num('resolu') || 12)); if (U < 1 || U * Math.max(1, V) > 1e5) continue;
    if (type === 1) { const b = n.to('bezt', 'BezTriple'); if (!b || b.room < U) continue; const t = Array.from({ length: U }, (_, i) => b.item(i).nums('vec')), p: number[][] = []; for (let i = 0; i < (cu ? U : U - 1); i++) { const a = t[i], e = t[(i + 1) % U]; for (let k = 0; k < res; k++) { const s = k / res, q = 1 - s; p.push([0, 1, 2].map(j => q * q * q * a[3 + j] + 3 * q * q * s * a[6 + j] + 3 * q * s * s * e[j] + s * s * s * e[3 + j])); } } if (!cu && U) p.push(t[U - 1].slice(3, 6)); paths.push({ p, closed: cu }); continue; }
    const b = n.to('bp', 'BPoint'); if (!b || b.room < U * Math.max(1, V)) continue; const pts = Array.from({ length: U * Math.max(1, V) }, (_, i) => b.item(i).nums('vec')), knots = (d: string, want: number) => { const x = n.data(d); return x && x.len >= want * 4 ? Array.from({ length: want }, (_, i) => f.r.v.getFloat32(x.at + i * 4, f.r.le)) : undefined; };
    const ou = Math.max(2, n.num('orderu')), ov = Math.max(2, n.num('orderv')), cu3: C3 = { n: U, order: type === 0 ? 2 : ou, knots: type === 0 ? undefined : knots('knotsu', U + ou + (cu ? ou - 1 : 0)), closed: cu };
    if (V > 1) { const q = grid(pts, cu3, { n: V, order: ov, knots: knots('knotsv', V + ov + (cv ? ov - 1 : 0)), closed: cv }, Math.min(400, U * Math.min(res, 8)), Math.min(400, V * Math.min(Math.max(1, n.num('resolv')), 8))); const at = P.length / 3; P.push(...q.p.flat()); for (const x of q.faces) L.push(x.map(i => i + at)); }
    else paths.push({ p: type === 0 ? pts : grid(pts, cu3, { n: 1, order: 1, closed: false }, Math.min(4000, U * res), 1).p, closed: cu });
  }
  for (const { p, closed } of paths) {
    const n = p.length, segs = closed ? n : n - 1; if (n < 2) continue;
    if (depth > 0 && !(solid && closed)) { const k = 8 + 4 * Math.min(4, c.num('bevresol')), at = P.length / 3; let up = [0, 0, 1]; for (let i = 0; i < n; i++) { const a = p[(i + n - 1) % n], b = p[(i + 1) % n], q = closed || i && i < n - 1 ? [a, b] : i ? [a, p[i]] : [p[i], b]; let t = q[1].map((x, j) => x - q[0][j]); const tl = Math.hypot(...t) || 1; t = t.map(x => x / tl); let s = [t[1] * up[2] - t[2] * up[1], t[2] * up[0] - t[0] * up[2], t[0] * up[1] - t[1] * up[0]]; if (Math.hypot(...s) < 1e-4) s = Math.abs(t[0]) < .9 ? [0, -t[2], t[1]] : [t[2], 0, -t[0]]; const sl = Math.hypot(...s) || 1; s = s.map(x => x / sl); up = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]]; for (let j = 0; j < k; j++) { const an = j / k * 2 * Math.PI, co = Math.cos(an) * depth, si = Math.sin(an) * depth; P.push(p[i][0] + s[0] * co + up[0] * si, p[i][1] + s[1] * co + up[1] * si, p[i][2] + s[2] * co + up[2] * si); } } for (let i = 0; i < segs; i++) for (let j = 0; j < k; j++) { const a = at + i * k, b = at + (i + 1) % n * k; L.push([a + j, a + (j + 1) % k, b + (j + 1) % k, b + j]); } }
    else if (solid && closed) { sm = false; const hole = paths.some(o => o.p !== p && o.closed && inside(p[0], o.p)), h = out + depth, at = P.length / 3; for (const z of h ? [h, -h] : [0]) for (const q of p) P.push(q[0], q[1], q[2] + z); if (h) for (let i = 0; i < n; i++) L.push([at + i, at + (i + 1) % n, at + n + (i + 1) % n, at + n + i]); if (!hole) { const holes = paths.filter(o => o.p !== p && o.closed && inside(o.p[0], p)), ring = bridged(p, holes.map(o => o.p)); const b = P.length / 3; for (const z of h ? [h, -h] : [0]) for (const q of ring) P.push(q[0], q[1], q[2] + z); L.push(ring.map((_, i) => b + i)); if (h) L.push(ring.map((_, i) => b + 2 * ring.length - 1 - i)); } }
    else if (out > 0) { const at = P.length / 3; for (const z of [out, -out]) for (const q of p) P.push(q[0], q[1], q[2] + z); for (let i = 0; i < segs; i++) L.push([at + i, at + (i + 1) % n, at + n + (i + 1) % n, at + n + i]); }
    else for (let i = 0; i < segs; i++) wire.push(...p[i], ...p[(i + 1) % n]);
  }
  return { g: L.length ? { p: P, ...faces(L), smooth: sm, crease: sm ? undefined : .6 } : undefined, wire };
}
const inside = (q: number[], p: number[][]) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > q[1] !== p[j][1] > q[1] && q[0] < (p[j][0] - p[i][0]) * (q[1] - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
const turned = (p: number[][]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0);
/** Joins holes to the outline with a cut, so that one ring describes both. */
export function bridged(p: number[][], holes: number[][][]) {
  let ring = turned(p) < 0 ? [...p].reverse() : p; const right = (h: number[][]) => h.reduce((m, q, i) => q[0] > h[m][0] ? i : m, 0);
  for (const raw of [...holes].sort((a, b) => b[right(b)][0] - a[right(a)][0])) {
    const h = turned(raw) > 0 ? [...raw].reverse() : raw, k = right(h), q = h[k]; let best = -1, d = Infinity;
    for (let i = 0; i < ring.length; i++) { const e = Math.hypot(ring[i][0] - q[0], ring[i][1] - q[1]); if (e >= d) continue; let clear = true; for (let j = 0; j < ring.length && clear; j++) { const a = ring[j], b = ring[(j + 1) % ring.length]; if (j === i || (j + 1) % ring.length === i) continue; const s = (x: number[], y: number[], z: number[]) => Math.sign((y[0] - x[0]) * (z[1] - x[1]) - (y[1] - x[1]) * (z[0] - x[0])); if (s(q, ring[i], a) !== s(q, ring[i], b) && s(a, b, q) !== s(a, b, ring[i])) clear = false; } if (clear) { d = e; best = i; } }
    if (best < 0) continue; ring = [...ring.slice(0, best + 1), ...h.slice(k), ...h.slice(0, k + 1), ...ring.slice(best)];
  }
  return ring;
}
