import type { Cell, Input, Mesh, Opened, View } from '../../core/types.ts';
import { Xml, Zip, decodeText } from '../../core/bytes.ts';
import { ID, apply, build, count, done, lines, move, mul, pictures, rad, scale, turn, type Mat, type Poly, type RGB } from './scene.ts';

// Some programs wrote numbers the way their country does: 1,45 is one number when no point is in sight.
const nums = (s: string | undefined) => { const o: number[] = []; if (!s) return o; const comma = s.includes(',') && !s.slice(0, 2000).includes('.') && /^\s*-?\d+,\d+(\s|$)/.test(s); if (comma) s = s.replace(/,/g, '.'); for (const m of s.matchAll(/[^\s,]+/g)) { const v = +m[0]; o.push(Number.isNaN(v) ? parseFloat(m[0]) || 0 : v); } return o; };
const ref = (s: string | undefined) => (s ?? '').replace(/^.*#/, '');
const turned = (m: number[]) => m.length < 16 ? ID : [0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15].map(i => m[i]);

const unit = (x: number, y: number, z: number) => {
  const length = Math.hypot(x, y, z);
  return length && Number.isFinite(length) ? [x / length, y / length, z / length] : undefined;
};
const unitCross = (a: number[], b: number[]) => unit(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);

/** Build the local pose with the node looking down its negative Z axis. */
function lookAt(text: string) {
  if (text.length > 1024) return;
  const n = text.trim().split(/\s+/, 10).map(Number);
  if (n.length !== 9 || !n.every(Number.isFinite)) return;
  const z = unit(n[0] - n[3], n[1] - n[4], n[2] - n[5]), x = z && unitCross(n.slice(6), z), y = z && x && unitCross(z, x);
  if (x && y && z) return [...x, 0, ...y, 0, ...z, 0, n[0], n[1], n[2], 1];
}

function place(x: Xml) {
  let m = ID;
  for (const k of x.nodes) {
    if (k.is('lookat')) {
      const pose = lookAt(k.text); if (!pose) return;
      m = mul(m, pose);
    } else if (k.is('matrix')) m = mul(m, turned(nums(k.text)));
    else if (k.is('translate')) { const n = nums(k.text); m = mul(m, move(n[0] || 0, n[1] || 0, n[2] || 0)); }
    else if (k.is('rotate')) { const n = nums(k.text); m = mul(m, turn(n[0], n[1], n[2], (n[3] || 0) * rad)); }
    else if (k.is('scale')) { const n = nums(k.text); m = mul(m, scale(n[0] ?? 1, n[1] ?? 1, n[2] ?? 1)); }
  }
  if (m.every(Number.isFinite)) return m;
}

function lens(camera: Xml) {
  const optics = camera.one('optics')?.one('technique_common'), perspective = optics?.one('perspective'), projection = perspective ?? optics?.one('orthographic');
  if (!projection) return;
  const values = ['xfov', 'yfov', 'xmag', 'ymag', 'aspect_ratio', 'znear', 'zfar'].map(key => {
    const s = projection.one(key)?.text.trim();
    return s && Number.isFinite(+s) ? +s : null;
  });
  return { projection: perspective ? 'Perspective' : 'Orthographic', values };
}

export async function dae(input: Input): Promise<Opened> {
  if (input.bytes[0] === 0x50 && input.bytes[1] === 0x4b) {
    const z = new Zip(input.bytes), man = z.has('manifest.xml') ? Xml.parse(await z.text('manifest.xml')).find('dae_root')?.text.trim() : '', name = man && z.has(man.replace(/^\.\//, '').replace(/#.*/, '')) ? man.replace(/^\.\//, '').replace(/#.*/, '') : z.list().find(e => /\.dae$/i.test(e.path))?.path; if (!name) throw new Error('There is no model in this file.');
    return dae({ name, ext: 'dae', bytes: await z.read(name), sibling: async n => { const e = z.list().find(x => x.path.split('/').pop()!.toLowerCase() === n.toLowerCase()); return e ? z.read(e.path) : null; } });
  }
  const root = Xml.parse(decodeText(input.bytes)), doc = root.one('COLLADA'); if (!doc) throw new Error('not a Collada file');
  const ids = new Map<string, Xml>(), walk = (x: Xml, deep: number) => { if (x.attr.id && !ids.has(x.attr.id)) ids.set(x.attr.id, x); if (deep < 400) for (const k of x.nodes) walk(k, deep + 1); }; walk(doc, 0); let near = new Map<string, Xml>();   // some files reuse an id in every shape
  const by = (s: string | undefined) => near.get(ref(s)) ?? ids.get(ref(s)) ?? near.get(ref(s).split('/').pop()!);

  /* Materials */
  const mats = new Map<string, Mat>(), material = (id: string): Mat => {
    const old = mats.get(id); if (old) return old; const x = ids.get(id), out: Mat = { name: x?.attr.name ?? id, color: [.8, .8, .8], rough: .6 }; mats.set(id, out); const fx = by(x?.find('instance_effect')?.attr.url); if (!fx) return out;
    const params = new Map<string, Xml>(); for (const p of fx.all('newparam')) params.set(p.attr.sid, p); const look = (sid: string) => { const p = params.get(sid), s = p?.find('source')?.text.trim(), img = p?.find('instance_image'); return by(img?.attr.url ?? params.get(s ?? '')?.find('init_from')?.text.trim() ?? p?.find('init_from')?.text.trim() ?? sid); };
    const t = ['phong', 'lambert', 'blinn', 'constant'].map(k => fx.find(k)).find(Boolean); if (!t) return out; const d = t.one('diffuse'), pick = d?.one('color') || d?.one('texture') ? d : t.one('emission'), c = nums(pick?.one('color')?.text), tx = pick?.one('texture'); if (c.length > 2) out.color = c.slice(0, 3).map(v => Math.min(1, Math.max(0, v))) as RGB;
    if (tx) { const i = look(tx.attr.texture), f = i?.find('ref')?.text ?? i?.find('init_from')?.text; if (f) { try { out.file = decodeURIComponent(f.trim()); } catch { out.file = f.trim(); } } }
    const tr = t.one('transparent'), tv = t.one('transparency')?.one('float'), v = tv ? +tv.text : 1, tc = nums(tr?.one('color')?.text), zero = /RGB_ZERO/.test(tr?.attr.opaque ?? ''); let a = 1; if (tr || tv) { if (zero) a = 1 - (tc.length > 2 ? (tc[0] + tc[1] + tc[2]) / 3 : 1) * v; else a = (tc.length > 3 ? tc[3] : 1) * v; } if (a > .01 && a < .99) out.opacity = a;
    const s = +(t.one('shininess')?.one('float')?.text ?? 0); if (s) out.rough = Math.max(.25, Math.sqrt(2 / ((s < 1 ? s * 128 : s) + 2))); return out;
  };

  /* Geometry */
  interface Src { a: ArrayLike<number>; stride: number; off: number }
  const arrays = new Map<Xml, ArrayLike<number>>(), source = (s: string | undefined): Src | undefined => { const x = by(s); if (!x) return; if (x.is('vertices')) return source(x.of('input').find(i => i.attr.semantic === 'POSITION')?.attr.source); const ac = x.find('accessor'), fa = ac && by(ac.attr.source) || x.find('float_array'); if (!fa) return; let a = arrays.get(fa); if (!a) arrays.set(fa, a = nums(fa.text)); return { a, stride: Math.max(1, +(ac?.attr.stride ?? 3)), off: +(ac?.attr.offset ?? 0) }; };
  interface Part { g: Poly; sym: string; wire?: boolean }
  const shapes = new Map<Xml, { parts: Part[]; n: number }>(), shape = (x: Xml) => {
    const old = shapes.get(x); if (old) return old; const out: { parts: Part[]; n: number } = { parts: [], n: 0 }; shapes.set(x, out); near = new Map(); const mesh = x.one('mesh') ?? x.one('convex_mesh') ?? x.one('spline'); if (!mesh) return out; near = new Map(mesh.nodes.filter(k => k.attr.id).map(k => [k.attr.id, k]));
    for (const pr of mesh.nodes) {
      if (!['triangles', 'polylist', 'polygons', 'tristrips', 'trifans', 'lines', 'linestrips'].some(k => pr.is(k))) continue;
      const ins = pr.of('input').map(i => ({ sem: i.attr.semantic, off: +(i.attr.offset ?? i.attr.idx ?? 0), src: i.attr.source })), step = Math.max(1, ...ins.map(i => i.off + 1)), vin = ins.find(i => i.sem === 'VERTEX'), vx = by(vin?.src), pos = source(vin?.src); if (!vin || !pos) continue; for (const i of vx?.of('input') ?? []) if (i.attr.semantic !== 'POSITION') ins.push({ sem: i.attr.semantic, off: vin.off, src: i.attr.source });
      const n = pos.a.length / pos.stride | 0, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) p[i * 3 + j] = pos.a[i * pos.stride + pos.off + j] || 0; out.n = n;
      const raw: number[][] = pr.is('polygons') ? [...pr.of('p'), ...pr.of('ph').map(h => h.one('p')!).filter(Boolean)].map(q => nums(q.text)) : pr.of('p').map(q => nums(q.text)), corner: number[] = [], at = [0], flat = raw.length === 1 ? raw[0] : raw.flat(); let base = 0;
      const put = (l: number[]) => { corner.push(...l); at.push(corner.length); };
      if (pr.is('polylist')) { let c = 0; for (const k of nums(pr.one('vcount')?.text)) { if ((c + k) * step > flat.length) break; for (let i = 0; i < k; i++) corner.push(c + i); at.push(corner.length); c += k; } } else if (pr.is('triangles')) for (let i = 0; i + 2 < flat.length / step; i += 3) put([i, i + 1, i + 2]); else if (pr.is('lines')) for (let i = 0; i + 1 < flat.length / step; i += 2) put([i, i + 1]);
      else for (const q of raw) { const k = q.length / step | 0; if (pr.is('polygons')) put(Array.from({ length: k }, (_, i) => base + i)); else if (pr.is('tristrips')) for (let i = 0; i < k - 2; i++) put(i & 1 ? [base + i + 1, base + i, base + i + 2] : [base + i, base + i + 1, base + i + 2]); else if (pr.is('trifans')) for (let i = 1; i < k - 1; i++) put([base, base + i, base + i + 1]); else for (let i = 0; i < k - 1; i++) put([base + i, base + i + 1]); base += k; }
      const v = Uint32Array.from(corner, c => flat[c * step + vin.off]), attr = (sem: string, w: number) => { const i = ins.find(q => q.sem === sem), s = i && source(i.src); if (!s || !s.a.length) return; const o = new Float32Array(corner.length * w); for (let c = 0; c < corner.length; c++) for (let j = 0; j < w; j++) o[c * w + j] = s.a[flat[corner[c] * step + i.off] * s.stride + s.off + j] || 0; return o; };
      const uv = attr('TEXCOORD', 2), nor = attr('NORMAL', 3), col = attr('COLOR', 3); if (uv) for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - uv[i]; out.parts.push({ g: { p, v, at, uv, nor: nor?.some(q => q) ? nor : undefined, col: col?.every(q => q > .99) ? undefined : col }, sym: pr.attr.material ?? '', wire: pr.is('lines') || pr.is('linestrips') });
    }
    near = new Map(); return out;
  };

  /* The scene */
  const axis = doc.one('asset')?.one('up_axis')?.text.trim(), X = axis === 'X_UP' ? [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] : null;
  const rows: Cell[][] = [['Camera', 'Projection', 'X', 'Y', 'Z', 'Forward X', 'Forward Y', 'Forward Z', 'Up X', 'Up Y', 'Up Z', 'X FOV (°)', 'Y FOV (°)', 'X mag', 'Y mag', 'Aspect', 'Near', 'Far']];
  const lenses = new Map<Xml, ReturnType<typeof lens>>(), poses = new Map<Xml, ReturnType<typeof place>>(), path = new Set<Xml>();
  let skipped = false;
  const camera = (inst: Xml, m: number[], name?: string) => {
    const url = inst.attr.url, c = url?.startsWith('#') && by(url);
    if (!c || !c.is('camera')) { skipped = true; return; }
    if (!lenses.has(c)) lenses.set(c, lens(c));
    const l = lenses.get(c), w = X ? mul(X, m) : m;
    const forward = unit(-w[8], -w[9], -w[10]), right = forward && unitCross(forward, w.slice(4, 7)), up = forward && right && unitCross(right, forward);
    if (!l || !forward || !up) { skipped = true; return; }
    rows.push([(name || c.attr.name || c.attr.id).slice(0, 120), l.projection, ...w.slice(12, 15), ...forward, ...up, ...l.values]);
  };
  const todo: { part: Part; m: number[]; mat: Mat; name?: string }[] = [], bones: number[] = [], world = new Map<Xml, number[]>(), later: (() => void)[] = []; let budget = 20000, instances = 20000;
  let partsLeft = 100000;
  const use = (inst: Xml, geo: Xml | undefined, m: number[], name?: string, bend?: (g: Poly) => Poly) => {
    if (!geo) return;
    const bind = new Map<string, string>();
    for (const i of inst.all('instance_material')) bind.set(i.attr.symbol, ref(i.attr.target));
    for (const part of shape(geo).parts) {
      if (--partsLeft < 0) { skipped = true; break; }
      const id = bind.get(part.sym) ?? (bind.size === 1 && !part.sym ? [...bind.values()][0] : part.sym);
      todo.push({ part: bend ? { ...part, g: bend(part.g) } : part, m, mat: material(id), name: name ?? geo.attr.name });
    }
  };
  const node = (x: Xml, m0: number[], deep: number) => {
    if (--budget < 0 || deep > 200 || path.has(x)) { skipped = true; return; }
    if (!poses.has(x)) poses.set(x, place(x));
    const local = poses.get(x), m = local && mul(m0, local);
    if (!m || !m.every(Number.isFinite)) { skipped = true; return; }
    // Detect cycles along this path while allowing siblings to reuse a node.
    path.add(x);
    if (!world.has(x)) world.set(x, m); const name = x.attr.name;
    for (const k of x.nodes) {
      if (budget < 0) break;
      if ((k.is('instance_camera') || k.is('instance_geometry') || k.is('instance_controller') || k.is('instance')) && --instances < 0) { skipped = true; break; }
      if (k.is('instance_camera')) {
        camera(k, m, name);
      } else if (k.is('node')) {
        node(k, m, deep + 1);
        const b = world.get(k);
        if (b && x.attr.type === 'JOINT' && k.attr.type === 'JOINT') bones.push(m[12], m[13], m[14], b[12], b[13], b[14]);
      } else if (k.is('instance_node') || k.is('instance') && by(k.attr.url)?.is('node')) {
        const t = by(k.attr.url); if (t?.is('node')) node(t, m, deep + 1);
      } else if (k.is('instance_geometry') || k.is('instance') && by(k.attr.url)?.is('geometry')) use(k, by(k.attr.url), m, name);
      else if (k.is('instance_controller')) later.push(() => {
        let c = by(k.attr.url), skin = c?.one('skin'), geo = by((skin ?? c?.one('morph'))?.attr.source); if (geo?.one('morph')) geo = by(geo.one('morph')!.attr.source); if (geo?.one('skin')) geo = by(geo.one('skin')!.attr.source); if (!skin) return use(k, geo, m, name);
        const js = skin.one('joints')?.of('input') ?? [], bsm = turned(nums(skin.one('bind_shape_matrix')?.text)), nameSrc = by(js.find(i => i.attr.semantic === 'JOINT')?.attr.source), names = (nameSrc?.find('Name_array') ?? nameSrc?.find('IDREF_array'))?.text.trim().split(/\s+/) ?? [], inv = source(js.find(i => i.attr.semantic === 'INV_BIND_MATRIX')?.attr.source), vw = skin.one('vertex_weights'), wi = vw?.of('input') ?? [], ws = source(wi.find(i => i.attr.semantic === 'WEIGHT')?.attr.source), jo = +(wi.find(i => i.attr.semantic === 'JOINT')?.attr.offset ?? 0), wo = +(wi.find(i => i.attr.semantic === 'WEIGHT')?.attr.offset ?? 1), step = Math.max(1, ...wi.map(i => +i.attr.offset + 1)), vc = nums(vw?.one('vcount')?.text), vv = nums(vw?.one('v')?.text);
        const roots = k.of('skeleton').map(s => by(s.text.trim())).filter(Boolean) as Xml[], find = (n: string) => { for (const r of roots) { if (r.attr.sid === n || r.attr.id === n) return r; const f = r.all('node').find(q => q.attr.sid === n || q.attr.id === n); if (f) return f; } for (const q of world.keys()) if (q.attr.sid === n || q.attr.id === n) return q; };
        const M = names.map((n, i) => { const j = find(n), w = j && world.get(j); return w && inv && inv.a.length >= (i + 1) * 16 ? mul(mul(w, turned(Array.from({ length: 16 }, (_, q) => inv.a[i * 16 + q]))), bsm) : null; }); if (!ws || M.some(q => !q)) return use(k, geo, mul(m, bsm), name);
        const done = new Map<ArrayLike<number>, Float32Array>(); use(k, geo, ID, name, g => { let p = done.get(g.p); if (!p) { p = new Float32Array(g.p.length); let c = 0; for (let i = 0; i < p.length / 3; i++) { let t = 0; const o = [0, 0, 0]; for (let q = 0; q < (vc[i] ?? 0); q++, c++) { const j = vv[c * step + jo], w = ws.a[vv[c * step + wo]] || 0, mm = M[j]; if (!mm) continue; const a = apply(mm, g.p[i * 3], g.p[i * 3 + 1], g.p[i * 3 + 2]); t += w; for (let z = 0; z < 3; z++) o[z] += a[z] * w; } const a = t ? o.map(q => q / t) : apply(bsm, g.p[i * 3], g.p[i * 3 + 1], g.p[i * 3 + 2]); p.set(a, i * 3); } done.set(g.p, p); } return { ...g, p, nor: undefined }; });
      });
    }
    path.delete(x);
  };
  const scene = doc.one('scene'), selected = scene?.one('instance_visual_scene');
  const vs = selected ? by(selected.attr.url) : doc.find('visual_scene');
  if (selected && !vs?.is('visual_scene')) throw new Error('The selected scene is missing.');
  for (const n of (vs ?? scene)?.of('node') ?? []) node(n, ID, 0);
  for (const f of later) f();
  // A camera-only scene must not inherit unplaced geometry from the library.
  if (!todo.length && !vs && !skipped && rows.length === 1) for (const g of doc.all('geometry')) use(g, g, ID);
  const missing = await pictures(todo.map(t => t.mat), input), made = new Map<Poly, Map<Mat, Mesh[]>>(), out: Mesh[] = [];
  for (const { part, m, mat, name } of todo) { let q = made.get(part.g); if (!q) made.set(part.g, q = new Map()); let l = q.get(mat); if (!l) q.set(mat, l = part.wire ? [wires(part.g, mat.color)] : build(mat.texture ? { ...part.g, col: undefined } : part.g, [mat])); for (const k of l) out.push({ ...k, matrix: X ? mul(X, m) : m, name }); }
  if (!out.some(k => k.positions.length) && bones.length) out.push(lines(bones));
  const cameras: View | undefined = rows.length > 1 ? { kind: 'table', sheets: [{ name: 'Cameras', rows, header: true }] } : undefined;
  const tool = doc.one('asset')?.find('authoring_tool')?.text.trim();
  const facts = { Made: tool?.split(/[;|(]| v?\d/)[0].trim().slice(0, 40) || undefined, Pictures: missing ? `${missing} not next to the file` : undefined,
    Cameras: rows.length - 1 || undefined, 'Not shown': skipped ? 'Some scene nodes or cameras' : undefined };
  if (cameras && !out.some(k => k.positions.length)) return { view: cameras, facts };
  const l = done(out, 'There is no model in this file.');
  return { view: { kind: 'mesh', meshes: l, up: axis === 'Z_UP' ? 'z' : 'y' }, facts: { ...facts, Triangles: count(l) }, also: cameras && [{ name: 'Cameras', view: cameras }] };
}
const wires = (g: Poly, color?: RGB): Mesh => { const s: number[] = []; for (let f = 0; f < g.at.length - 1; f++) for (let i = g.at[f]; i < g.at[f + 1] - 1; i++) for (const q of [g.v[i], g.v[i + 1]]) s.push(g.p[q * 3] || 0, g.p[q * 3 + 1] || 0, g.p[q * 3 + 2] || 0); return lines(s, undefined, color); };
