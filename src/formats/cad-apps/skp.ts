// SketchUp models of every age, read by openskp (MIT): real faces, paint, textures and placed components.
import type { Bitmap, Input, Mesh, Opened } from '../../core/types.ts';
import type { InstancedNode, InstancedMeshResource, LocalPrimitive } from 'openskp';
import { lines, preview, pictures, type RGB } from './see.ts';

interface Paint { name?: string; pbrMetallicRoughness?: { baseColorFactor?: number[]; baseColorTexture?: { index: number } } }
const times = (a: number[], b: number[]) => { const o = new Array<number>(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };

/** Both sides of a face are stored as two sheets in one place. One is kept: the painted one, or the front. */
function sheets(r: InstancedMeshResource, paint: Paint[]) {
  const named = (p: LocalPrimitive) => !p.unpaintedBack && !!paint[p.materialIndex]?.name, taken = new Set<string>(), back = new Map(r.primitives.map(p => [p, new Set(p.backTriangles ?? [])])), kept = new Map<LocalPrimitive, number[]>();
  const pass = (want: (p: LocalPrimitive, back: boolean) => boolean) => { for (const p of r.primitives) for (let t = 0; t + 2 < p.indices.length; t += 3) {
    if (!want(p, !!p.unpaintedBack || back.get(p)!.has(t / 3))) continue; const v = [p.indices[t], p.indices[t + 1], p.indices[t + 2]], key = v.map(i => `${p.positions[i * 3]},${p.positions[i * 3 + 1]},${p.positions[i * 3 + 2]}`).sort().join(' ');
    if (taken.has(key)) continue; taken.add(key); let k = kept.get(p); if (!k) kept.set(p, k = []); k.push(...v); } };
  pass((p, b) => named(p) && !b); pass((p, b) => named(p) && b); pass((p, b) => !named(p) && !b); pass(p => !named(p)); return kept;
}
/** Where two faces meet at an angle, or a face ends. */
function creases(kept: Map<LocalPrimitive, number[]>): Float32Array {
  const ids = new Map<string, number>(), at: number[] = [], edge = new Map<number, number[]>(), N = 2 ** 26;
  for (const [p, f] of kept) for (let t = 0; t < f.length; t += 3) {
    const v = [0, 1, 2].map(k => { const i = f[t + k] * 3, s = [0, 1, 2].map(c => Math.round(p.positions[i + c] * 1e4)).join(); let id = ids.get(s); if (id === undefined) { ids.set(s, id = at.length / 3); at.push(p.positions[i], p.positions[i + 1], p.positions[i + 2]); } return id; });
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue; const [a, b, c] = v.map(i => at.slice(i * 3, i * 3 + 3)), u = b.map((x, i) => x - a[i]), w = c.map((x, i) => x - a[i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
    for (let k = 0; k < 3; k++) { const x = v[k], y = v[(k + 1) % 3], key = Math.min(x, y) * N + Math.max(x, y); let e = edge.get(key); if (!e) edge.set(key, e = []); e.push(n[0] / l, n[1] / l, n[2] / l); }
  }
  const out: number[] = []; for (const [key, n] of edge) { let show = n.length === 3; for (let i = 3; i < n.length && !show; i += 3) show = Math.abs(n[0] * n[i] + n[1] * n[i + 1] + n[2] * n[i + 2]) < .87; if (show) { const a = Math.floor(key / N) * 3, b = key % N * 3; out.push(at[a], at[a + 1], at[a + 2], at[b], at[b + 1], at[b + 2]); } }
  return Float32Array.from(out);
}

export async function sketchup(input: Input): Promise<Opened> {
  const { buildInstancedScene } = await import('openskp'), b = input.bytes; let part = false, scene;
  try { scene = buildInstancedScene(b as Uint8Array, { originalTextures: true, respectEdgeVisibility: true, onLog: (level, m) => { if (level === 'warn' && /only in part|stopped early/i.test(m)) part = true; } }); }
  catch { const p = pictures(b)[0]; if (p) return preview(p); throw new Error('This SketchUp model is damaged.'); }
  const paint = scene.gltfMaterials as Paint[], textures = scene.textures.map((t): Bitmap | undefined => /jpeg|png|webp|gif|bmp/.test(t.mimeType) ? { w: 0, h: 0, blob: { type: t.mimeType, data: t.data as Bitmap['rgba'] & Uint8Array } } : undefined);
  const drawn = new Map(scene.meshResources.map(r => { const kept = sheets(r, paint), made: Omit<Mesh, 'matrix'>[] = [...kept].map(([p, f]) => {
    const m = paint[p.materialIndex], c = m?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1], tex = m?.pbrMetallicRoughness?.baseColorTexture; const t = tex && textures[tex.index];
    return { positions: p.positions, normals: p.normals, indices: Uint32Array.from(f), uvs: t ? p.uvs : undefined, texture: t, color: c.slice(0, 3) as RGB, opacity: c[3] < 1 ? c[3] : undefined, rough: .85, metal: 0 }; });
    const ink = creases(kept); if (ink.length) made.push(lines(ink)); return [r.id, made] as const; }));
  const loose = new Map((scene.curveResources ?? []).map(r => { const o: number[] = []; for (const c of r.curves) for (let i = 1; i < c.pointsM.length + (c.closed ? 1 : 0); i++) o.push(...c.pointsM[i - 1], ...c.pointsM[i % c.pointsM.length]); return [r.id, Float32Array.from(o)] as const; }));
  const meshes: Mesh[] = []; let hidden = 0, placed = 0;
  const walk = (n: InstancedNode, m: number[], deep: number) => {
    if (deep > 200 || meshes.length > 6e4) return; if (n.hidden || deep && scene.layerHidden[n.layer]) { hidden++; return; } const w = deep ? times(m, n.matrix) : n.matrix; if (deep) placed++;
    for (const g of drawn.get(n.meshResourceId ?? '') ?? []) meshes.push({ ...g, matrix: w, name: n.nameIsGenerated ? undefined : n.name || n.definitionName || undefined }); const l = loose.get(n.curveResourceId ?? ''); if (l?.length) meshes.push(lines(l, w)); for (const c of n.children) walk(c, w, deep + 1);
  };
  walk(scene.sceneHierarchy, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0);
  if (!meshes.length) { const p = pictures(b)[0]; if (p) return preview(p); throw new Error('There is nothing to see in this model.'); }
  const s = scene.bounds?.size, year = /\{(\d+)\.\d+\.\d+\}/.exec(new TextDecoder('utf-16le').decode(b.subarray(0, 200)) + new TextDecoder('utf-16le').decode(b.subarray(1, 201)))?.[1];
  return { view: { kind: 'mesh', meshes, up: 'y' }, facts: { Size: s && `${[s[0], s[2], s[1]].map(x => +x.toFixed(2)).join(' × ')} m`, Components: placed || undefined, 'Hidden parts': hidden || undefined, 'Left out': part ? 'Some of this file could not be read' : undefined, 'Saved with': year && `SketchUp ${+year > 12 ? 2000 + +year : year}` } };
}
