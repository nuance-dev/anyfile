import type { Input, Mesh, Opened } from '../../core/types.ts';
import { Node, tree } from './fbx-file.ts';
import { grid } from './curves.ts';
import { ID, build, count, done, euler, faces, inverse, lines, move, mul, picture, pictures, rad, scale, type Mat, type Poly, type RGB } from './scene.ts';

const ORDER = ['XYZ', 'XZY', 'YZX', 'YXZ', 'ZXY', 'ZYX', 'XYZ'];
/** Properties by name, old and new style. */
const props = (n: Node | undefined) => { const m = new Map<string, (string | number)[]>(); for (const k of n?.one('Properties70')?.of('P') ?? []) m.set(String(k.props[0]), k.props.slice(4) as number[]); for (const k of n?.one('Properties60')?.of('Property') ?? []) m.set(String(k.props[0]), k.props.slice(3) as number[]); return m; };
type Props = ReturnType<typeof props>;
const v3 = (p: Props, n: string, d = 0): RGB => { const v = p.get(n); return v && v.length > 2 ? [+v[0], +v[1], +v[2]] : [d, d, d]; };

export async function fbx(input: Input): Promise<Opened> {
  const { root, version } = await tree(input.bytes), objects = new Map<string, Node>(), up = new Map<string, { to: string; as: string }[]>(), down = new Map<string, { id: string; as: string }[]>(), idOf = new Map<Node, string>();
  for (const o of root.of('Objects')) for (const k of o.kids) { if (!k.props.length) continue; const id = String(k.props[0]); objects.set(id, k); idOf.set(k, id); }
  if (!objects.size) throw new Error('There is no model in this FBX file.');
  for (const c of root.of('Connections')) for (const k of [...c.of('C'), ...c.of('Connect')]) { const a = String(k.props[1]), b = String(k.props[2]), as = String(k.props[3] ?? ''); (up.get(a) ?? up.set(a, []).get(a)!).push({ to: b, as }); (down.get(b) ?? down.set(b, []).get(b)!).push({ id: a, as }); }
  const kids = (id: string, name: string) => (down.get(id) ?? []).filter(c => objects.get(c.id)?.name === name), kind = (n: Node) => String(n.props[n.props.length - 1] ?? ''), label = (n: Node) => String(n.props[version >= 7000 ? 1 : 0]).split('::').pop() ?? '';

  const local = (p: Props) => { const T = v3(p, 'Lcl Translation'), R = v3(p, 'Lcl Rotation'), S = v3(p, 'Lcl Scaling', 1), on = +(p.get('RotationActive')?.[0] ?? 1), e = (r: RGB, o = 'XYZ') => euler(r[0] * rad, r[1] * rad, r[2] * rad, o), m = (v: RGB, s = 1) => move(v[0] * s, v[1] * s, v[2] * s), rp = v3(p, 'RotationPivot'), sp = v3(p, 'ScalingPivot'); return [m(T), m(v3(p, 'RotationOffset')), m(rp), on ? e(v3(p, 'PreRotation')) : ID, e(R, on ? ORDER[+(p.get('RotationOrder')?.[0] ?? 0)] ?? 'XYZ' : 'XYZ'), on ? inverse(e(v3(p, 'PostRotation'))) : ID, m(rp, -1), m(v3(p, 'ScalingOffset')), m(sp), scale(S[0], S[1], S[2]), m(sp, -1)].reduce(mul); };
  const cache = new Map<string, { m: number[]; on: boolean }>(), world = (id: string, deep = 0): { m: number[]; on: boolean } => {
    let w = cache.get(id); if (w) return w; const n = objects.get(id); if (!n || n.name !== 'Model' || deep > 200) return { m: ID, on: true }; const p = props(n), par = up.get(id)?.find(c => objects.get(c.to)?.name === 'Model' && c.to !== id), P = par ? world(par.to, deep + 1) : { m: ID, on: true }; let on = P.on && +(p.get('Visibility')?.[0] ?? 1) !== 0;
    const pn = par && objects.get(par.to); if (pn && (kind(pn) === 'LodGroup' || kind(pn) === 'LODGroup') && kids(par.to, 'Model')[0]?.id !== id) on = false; cache.set(id, w = { m: mul(P.m, local(p)), on }); return w;
  };

  const mats = new Map<string, Mat>(), material = (id: string): Mat => {
    const old = mats.get(id); if (old) return old; const n = objects.get(id)!, p = props(n), c = ['Maya|base_color', 'Maya|baseColor', '3dsMax|main|basecolor', '3dsMax|main|base_color', '3dsMax|Parameters|base_color', 'DiffuseColor', 'Diffuse'].map(k => p.get(k)).find(v => v && v.length > 2), f = +(p.get('DiffuseFactor')?.[0] ?? 1), out: Mat = { name: label(n), rough: .55 }; mats.set(id, out);
    if (c) out.color = [+c[0] * f, +c[1] * f, +c[2] * f].map(x => Math.min(1, Math.max(0, x))) as RGB; const num = (k: string) => { const v = p.get(k)?.[0]; return v === undefined ? undefined : +v; };
    const o = num('Opacity'), t = num('TransparencyFactor'), tc = v3(p, 'TransparentColor', 1), fade = o ?? (t === undefined ? 1 : 1 - t * (tc[0] + tc[1] + tc[2]) / 3); if (fade > 0 && fade < 1) out.opacity = fade;
    const me = num('Maya|metallic') ?? num('Maya|metalness') ?? num('3dsMax|main|metalness') ?? num('3dsMax|Parameters|metalness'), ro = num('Maya|roughness') ?? num('Maya|specularRoughness') ?? num('3dsMax|main|roughness') ?? num('3dsMax|Parameters|roughness'), sh = num('ShininessExponent') ?? num('Shininess'); if (me !== undefined) out.metal = me; if (ro !== undefined) out.rough = ro; else if (sh) out.rough = Math.max(.2, Math.sqrt(2 / (sh + 2)));
    for (const l of (down.get(id) ?? []).filter(x => /^(DiffuseColor|Diffuse|Maya\|(TEX_color_map|base_?[cC]olor)|3dsMax\|.*base_?color(_map)?)$/.test(x.as))) { let x = objects.get(l.id), xid = l.id; if (x?.name === 'LayeredTexture') { xid = kids(l.id, 'Texture')[0]?.id ?? ''; x = objects.get(xid); } if (x?.name !== 'Texture') continue; paint(out, x, xid); break; }
    return out;
  };
  const paint = (out: Mat, x: Node, id: string) => { const v = kids(id, 'Video').map(c => objects.get(c.id)!)[0], raw = v?.one('Content')?.props; let b = raw?.[0]; if (typeof b === 'string' && b.length > 40) { try { b = Uint8Array.from(atob(raw!.join('').replace(/[^A-Za-z0-9+/=]/g, '').replace(/=+(?!$)/g, '')), c => c.charCodeAt(0)); } catch { b = undefined; } } out.texture = b instanceof Uint8Array ? picture(b) : undefined; out.file = x.str('RelativeFilename') || x.str('FileName') || v?.str('RelativeFilename'); };

  const layer = (g: Node, el: string, data: string, index: string, w: number, v: Uint32Array, at: Uint32Array, raw: Uint32Array): Float32Array | undefined => {
    const l = g.one(el); if (!l) return; const d = l.nums(data), ix = l.str('ReferenceInformationType') === 'Direct' ? null : l.nums(index), how = l.str('MappingInformationType'); if (!d.length) return; const o = new Float32Array(v.length * w), size = data === 'Colors' ? 4 : w;
    for (let f = 0; f < at.length - 1; f++) for (let i = at[f]; i < at[f + 1]; i++) { let k = how === 'ByPolygonVertex' ? raw[i] : /^ByVert/.test(how) ? v[i] : how === 'ByPolygon' ? f : how === 'AllSame' ? 0 : -1; if (k < 0) return; if (ix?.length) k = ix[k] ?? 0; for (let j = 0; j < w; j++) o[i * w + j] = d[k * size + j] || 0; } return o;
  };
  const read = (g: Node): { g: Poly; hasUV: boolean } | null => {
    const p = g.nums('Vertices'), pv = g.nums('PolygonVertexIndex'); if (!p.length || !pv.length) return null; const v = new Uint32Array(pv.length), ends = [0]; for (let i = 0; i < pv.length; i++) { const x = pv[i]; if (x < 0) { v[i] = ~x; ends.push(i + 1); } else v[i] = x; } const at = Uint32Array.from(ends), raw = Uint32Array.from({ length: v.length }, (_, i) => i);
    const nor = layer(g, 'LayerElementNormal', 'Normals', g.one('LayerElementNormal')?.one('NormalsIndex') ? 'NormalsIndex' : 'NormalIndex', 3, v, at, raw), uv = layer(g, 'LayerElementUV', 'UV', 'UVIndex', 2, v, at, raw), col = layer(g, 'LayerElementColor', 'Colors', 'ColorIndex', 3, v, at, raw); if (uv) for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - uv[i];
    const lm = g.one('LayerElementMaterial'), m = lm?.nums('Materials') ?? [], mat = new Uint32Array(at.length - 1); if (m.length) for (let f = 0; f < mat.length; f++) mat[f] = Math.max(0, m[lm!.str('MappingInformationType') === 'AllSame' ? 0 : f] ?? 0);
    return { g: { p, v, at, uv, col: col?.every(x => x > .99) ? undefined : col, mat, nor: nor?.some(x => x) ? nor : undefined }, hasUV: !!uv };
  };

  const geo = new Map<string, ReturnType<typeof read>>(), todo: { g: Poly; mats: Mat[]; m: number[]; name: string }[] = [], wire: Mesh[] = [], bones: number[] = []; let hidden = 0;
  for (const [id, n] of objects) {
    if (n.name !== 'Model') continue; const w = world(id), shapes = kids(id, 'Geometry').map(c => [c.id, objects.get(c.id)!] as const); if (n.one('Vertices') || n.one('Points')) shapes.push([id, n]);
    if (/Limb|Skeleton/.test(kind(n))) { const par = up.get(id)?.find(c => /Limb|Skeleton|Root/.test(kind(objects.get(c.to) ?? n)) && objects.get(c.to)?.name === 'Model'); if (par) { const a = world(par.to).m; bones.push(a[12], a[13], a[14], w.m[12], w.m[13], w.m[14]); } }
    if (!shapes.length) continue; if (!w.on) { hidden++; continue; } const p = props(n), e = v3(p, 'GeometricRotation'), t = v3(p, 'GeometricTranslation'), s = v3(p, 'GeometricScaling', 1), m = mul(w.m, mul(mul(move(t[0], t[1], t[2]), euler(e[0] * rad, e[1] * rad, e[2] * rad)), scale(s[0], s[1], s[2]))), own = kids(id, 'Material').map(c => material(c.id));
    if (!own.some(x => x.texture || x.file)) { const x = kids(id, 'Texture')[0]; if (x && own[0]) paint(own[0], objects.get(x.id)!, x.id); }
    for (const [gid, g] of shapes) {
      const points = g.nums('Points'), type = kind(g);
      if (points.length && /Nurb/i.test(type + g.str('Type') + g.str('GeometryVersion'))) {
        const pts = Array.from({ length: points.length / 4 | 0 }, (_, i) => [points[i * 4], points[i * 4 + 1], points[i * 4 + 2], points[i * 4 + 3] || 1]), o = g.nums(g.one('NurbsSurfaceOrder') ? 'NurbsSurfaceOrder' : 'Order'), d = g.nums('Dimensions'), f = g.one('Form')?.props ?? [], fix = (q: ArrayLike<number>) => { const a = Array.from(q); return a.length ? a : undefined; };
        if (d.length > 1 && d[0] * d[1] <= pts.length) { const k = grid(pts, { n: d[0], order: o[0], knots: fix(g.nums('KnotVectorU')) }, { n: d[1], order: o[1], knots: fix(g.nums('KnotVectorV')) }, Math.min(300, d[0] * 6), Math.min(300, d[1] * 6)); todo.push({ g: { p: k.p.flat(), ...faces(k.faces), smooth: true }, mats: own, m, name: label(n) }); }
        else { if (f[0] === 'Periodic') { const o1 = (o[0] || 4) - 1; for (let i = 0; i < o1; i++) pts.push(pts[i]); } if (f[0] === 'Closed') pts.push(pts[0]); const k = grid(pts, { n: pts.length, order: o[0] || 4, knots: fix(g.nums('KnotVector')) }, { n: 1, order: 1 }, Math.min(4000, pts.length * 10), 1).p; wire.push(lines(k.slice(1).flatMap((q, i) => [...k[i], ...q]), m, undefined, label(n))); } continue;
      }
      const lp = g.nums('PointsIndex'); if (points.length && lp.length) { const seg: number[] = []; let last = -1; for (let i = 0; i < lp.length; i++) { const x = lp[i] < 0 ? ~lp[i] : lp[i]; if (last >= 0) for (const q of [last, x]) seg.push(points[q * 3], points[q * 3 + 1], points[q * 3 + 2]); last = lp[i] < 0 ? -1 : x; } wire.push(lines(seg, m)); continue; }
      let k = geo.get(gid); if (k === undefined) geo.set(gid, k = read(g)); if (k) todo.push({ g: k.g, mats: own, m, name: label(n) });
    }
  }
  const missing = await pictures(todo.flatMap(t => t.mats), input), made = new Map<string, Mesh[]>(), key = new Map<Poly, number>(); const meshes: Mesh[] = [];
  for (const { g, mats: own, m, name } of todo) { if (!key.has(g)) key.set(g, key.size); const k = key.get(g) + own.map(x => x.name).join('\n'); let l = made.get(k); if (!l) made.set(k, l = build(own.some(x => x.texture) ? { ...g, col: undefined } : g, own)); for (const x of l) meshes.push({ ...x, matrix: m, name }); }
  const gs = props(root.one('GlobalSettings') ?? objects.get('GlobalSettings')), axis = +(gs.get('UpAxis')?.[0] ?? 1); let all = [...meshes, ...wire], only = ''; if (!all.some(x => x.positions.length) && bones.length) { all = [lines(bones)]; only = 'skeleton only'; }
  const app = props(root.one('FBXHeaderExtension')?.one('SceneInfo')).get('LastSaved|ApplicationName')?.[0];
  const l = done(all, hidden ? 'Everything in this scene is hidden.' : 'There is no model in this FBX file.'); return { view: { kind: 'mesh', meshes: l, up: axis === 2 ? 'z' : 'y' }, facts: { Made: app ? String(app).replace(/\s*\(.*/, '') : undefined, Triangles: count(l) !== '0' ? count(l) : undefined, Shown: only || undefined, Pictures: missing ? `${missing} not next to the file` : undefined } };
}
