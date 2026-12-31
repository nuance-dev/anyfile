// An Inventor assembly only names its parts, but it keeps the scene that was last on screen: every triangle, place and colour, packed with bzip2.
import type { Input, Mesh, Opened } from '../../core/types.ts';
import { bunzip2 } from '../statistics/bzip2.ts';
import { cfb, type Cfb } from './cfb.ts';
import { lines, pictures, preview, type RGB } from './see.ts';

const wide = new TextDecoder('utf-16le'), KEEP = ['OGSInventorRenderNode', 'InvRNSrlEM', 'InventorOGSLODNode', 'InvLODNodeSrlEM', 'OGSBridge::NestedSubNode', 'InvNSNSrlEM', 'OGSBridge::SubRenderNode', 'SimpleMesh', 'VertexFormat', 'VertexBuffer', 'AIndexBuffer', 'AdvancedMaterialEffectInstance', 'InventorAdvancedEffectInstance', 'DiffuseColor', 'WorldSerializerEndMark'], known = new Set(KEEP), LONG = new Set(KEEP.map(k => k.length));
const CLOSE: Record<string, string> = { InvRNSrlEM: 'OGSInventorRenderNode', InvLODNodeSrlEM: 'InventorOGSLODNode', InvNSNSrlEM: 'OGSBridge::NestedSubNode' };
type Matrix = number[];
const by = (a: Matrix, b: Matrix) => { const o = new Array<number>(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[r * 4 + c] += a[r * 4 + k] * b[k * 4 + c]; return o; };
interface Format { size: number; pos: number; nor: number }
interface Shape { v?: { at: number; bytes: number; stream: number; format: Format }; i?: { at: number; bytes: number; stream: number }; mesh?: Mesh }

function scene(b: Uint8Array): { meshes: Mesh[]; parts: number; lost: number } {
  const all = new DataView(b.buffer, b.byteOffset, b.byteLength), streams: Uint8Array[] = []; let world: Uint8Array | undefined;
  for (let p = 0; p + 12 < b.length;) { const n = all.getUint32(p, true); if (!n || n > 1000 || p + 12 + n > b.length) break; const name = wide.decode(b.subarray(p + 4, p + 4 + n)), size = all.getUint32(p + 4 + n, true), at = p + 12 + n, d = b.subarray(at, at + size); if (/^stream_mesh_\d+$/.test(name)) streams[+name.slice(12)] = d; else if (name === 'world') world = d; p = at + size; }
  if (!world) throw new Error('no scene'); const w = world, v = new DataView(w.buffer, w.byteOffset, w.byteLength), u = (p: number) => p + 4 <= w.length ? v.getUint32(p, true) : 0;
  const text = (p: number) => { const n = u(p); if (!LONG.has(n) || p + 4 + n * 2 > w.length || w[p + 5] || w[p + 4] < 0x41) return ''; return wide.decode(w.subarray(p + 4, p + 4 + n * 2)); };
  const matrix = (p: number): Matrix | null => { if (p + 64 > w.length) return null; const m = Array.from({ length: 16 }, (_, i) => v.getFloat32(p + i * 4, true)); return m.every(x => Number.isFinite(x) && Math.abs(x) < 1e7) && m[15] === 1 ? m : null; };
  const formats = new Map<string, Format>(), shapes = new Map<string, Shape>(), paints = new Map<string, RGB>(), up: { name: string; m: Matrix | null }[] = [], placed: { shape: Shape; paint?: string; m: Matrix | null }[] = []; let own: Matrix | null = null, now: typeof placed[number] | undefined, fresh = false, inBuffer = false, paint = '', parts = 0;
  for (let p = 0; p + 8 < w.length; p++) {
    const name = text(p); if (!known.has(name)) continue; let q = p + 4 + name.length * 2, id = ''; if (u(q) === 16) { id = wide.decode(w.subarray(q + 4, q + 36)); q += 36; }
    if (name in CLOSE) { while (up.length && up.pop()!.name !== CLOSE[name]); own = null; }
    else if (/Node$/.test(name)) { const m = matrix(q + 1); if (name === 'OGSBridge::SubRenderNode') own = m; else { if (name === 'OGSInventorRenderNode' && !up.length) parts++; up.push({ name, m }); own = null; } }
    else if (name === 'SimpleMesh') { fresh = !shapes.has(id); const s = shapes.get(id) ?? {}; shapes.set(id, s); let m = own; for (let i = up.length; i--;) if (up[i].m) m = m ? by(m, up[i].m!) : up[i].m; now = { shape: s, m }; placed.push(now); inBuffer = false; }
    else if (name === 'VertexFormat') {
      let f = formats.get(id); if (!f) { const n = u(q); f = { size: 0, pos: -1, nor: -1 }; if (n && n < 20) for (let i = 0; i < n; i++) { const kind = u(q + 4 + i * 24), use = u(q + 8 + i * 24), at = u(q + 12 + i * 24); f.size = Math.max(f.size, at + kind + 1); if (kind === 2 && !use) f.pos = at; if (kind === 2 && use === 1) f.nor = at; } formats.set(id, f); q += 4 + n * 24; }
      if (inBuffer && now && fresh) now.shape.v = { stream: u(q + 4), at: u(q + 8), bytes: u(q + 12), format: f }; inBuffer = false;
    } else if (name === 'VertexBuffer') inBuffer = true; else if (name === 'AIndexBuffer') { if (now && fresh) now.shape.i = { stream: u(q + 1), at: u(q + 5), bytes: u(q + 9) }; }
    else if (/EffectInstance$/.test(name)) { paint = id; if (now) now.paint = id; now = undefined; }
    else if (name === 'DiffuseColor' && !paints.has(paint)) { const c = [0, 1, 2].map(i => v.getFloat32(p + 28 + 8 + i * 4, true)); if (c.every(x => x >= 0 && x <= 1.001)) paints.set(paint, c as RGB); }
    p = q - 1;
  }
  let lost = 0; const meshes: Mesh[] = [];
  for (const { shape: s, paint: c, m } of placed) {
    if (!s.mesh && s.v) {
      const d = streams[s.v.stream], { at, bytes, format: f } = s.v, n = f.size ? Math.floor(bytes / (f.size * 4)) : 0; if (!d || !n || f.pos < 0 || at + bytes > d.length) { lost++; continue; }
      const g = new DataView(d.buffer, d.byteOffset, d.byteLength), take = (from: number) => { const o = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) o[i * 3 + k] = g.getFloat32(at + (i * f.size + from + k) * 4, true); return o; };
      const k = s.i, e = k && streams[k.stream]; let indices: Uint32Array | undefined; if (k && e && k.at + k.bytes <= e.length) { const x = new DataView(e.buffer, e.byteOffset, e.byteLength), wideIndex = n > 65536, z = wideIndex ? 4 : 2; indices = new Uint32Array(k.bytes / z); for (let i = 0; i < indices.length; i++) { const j = wideIndex ? x.getUint32(k.at + i * 4, true) : x.getUint16(k.at + i * 2, true); indices[i] = j < n ? j : 0; } }
      const positions = take(f.pos); if (f.nor < 0) { let l = positions; if (indices) { l = new Float32Array(indices.length * 3); indices.forEach((j, i) => { l[i * 3] = positions[j * 3]; l[i * 3 + 1] = positions[j * 3 + 1]; l[i * 3 + 2] = positions[j * 3 + 2]; }); } s.mesh = lines(l); } else s.mesh = { positions, normals: take(f.nor), indices };
    }
    if (!s.mesh) { lost++; continue; } meshes.push({ ...s.mesh, ...(s.mesh.mode === 'lines' ? {} : { color: paints.get(c ?? '') ?? [.72, .73, .75] }), matrix: m ?? undefined });
  }
  return { meshes, parts, lost };
}

/** The files an assembly is made of, by name. */
function named(c: Cfb): string[] { if (!c.has('UFRxDoc')) return []; const d = c.read('UFRxDoc'), out = new Set<string>(); let own = ''; for (const k of [0, 1]) for (const [path] of wide.decode(d.subarray(k, d.length - (d.length - k & 1))).matchAll(/(?:[A-Z]:|\\)\\[^:*?"<>|\0-\x1f]{1,300}?\.i(?:pt|am)/gi)) { if (/\\Templates\\/i.test(path)) continue; own ||= path; if (path !== own) out.add(path.split('\\').pop()!); } return [...out]; }

export async function assembly({ bytes }: Input): Promise<Opened> {
  const c = cfb(bytes), files = named(c), facts = { 'Made of': files.length ? `${files.length} ${files.length > 1 ? 'files' : 'file'}` : undefined }, also: Opened['also'] = files.length ? [{ name: 'Files', view: { kind: 'text', text: files.sort((a, b) => a.localeCompare(b)).join('\n') } }] : undefined;
  const kept = c.paths.find(p => /OGSCache\/.*DefaultScene\/streams$/.test(p));
  if (kept) try { const s = scene(bunzip2(c.read(kept))); if (s.meshes.some(m => m.mode !== 'lines')) return { view: { kind: 'mesh', meshes: s.meshes, up: 'z' }, facts: { Parts: s.parts, 'Pieces not drawn': s.lost || undefined, Shown: 'as it was last saved', ...facts }, also }; } catch { /* the picture, then */ }
  const p = c.paths.map(p => pictures(c.read(p))[0]).filter(Boolean).sort((a, z) => z.length - a.length)[0]; if (p) return { ...preview(p, facts), also };
  if (also) return { view: also[0].view, facts: { Shown: 'only the names of its parts: they are in files of their own', ...facts } }; throw new Error('This assembly keeps no drawing of itself.');
}
