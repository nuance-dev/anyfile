// Exact shapes are turned into triangles by Open CASCADE. It is a separate wasm file, replaceable, under the LGPL.
import type { Mesh } from '../../core/types.ts';
import { bytesOf, fn, once } from './wasm.ts';

interface Made { name: string; color?: number[]; brep_faces: { first: number; last: number; color: number[] | null }[]; attributes: { position: { array: number[] }; normal?: { array: number[] } }; index: { array: number[] } }
interface Node { name: string; meshes: number[]; children: Node[] }
interface Result { success: boolean; root: Node; meshes: Made[] }
type Read = (b: Uint8Array, o: object) => Result;
interface Engine { ReadStepFile: Read; ReadIgesFile: Read; ReadBrepFile: Read }
const engine = once(async () => fn<(o: object) => Promise<Engine>>(await import('occt-import-js'))({ wasmBinary: await bytesOf(new URL('../../../node_modules/occt-import-js/dist/occt-import-js.wasm', import.meta.url)), print() {}, printErr() {} }));

export interface Part { mesh: Mesh; lines: Float32Array }
export interface Solid { parts: Part[]; faces: number }
const srgb = (v: number) => v <= .0031308 ? v * 12.92 : 1.055 * Math.min(1, v) ** (1 / 2.4) - .055, EDGE: [number, number, number] = [.16, .17, .19];

export async function solid(kind: 'Step' | 'Iges' | 'Brep', bytes: Uint8Array): Promise<Solid> {
  if (kind === 'Brep') {   // a place that is not in the list of places sends the engine through all its memory
    const t = new TextDecoder('latin1').decode(bytes), n = +(/^Locations\s+(\d+)/m.exec(t)?.[1] ?? 0), from = t.indexOf('TShapes'); if (from > 0) for (const l of t.slice(from).matchAll(/^(?:[+-]\d+ \d+ )+\*/gm)) for (const m of l[0].matchAll(/ (\d{4,}) /g)) if (+m[1] > n) throw new Error('This model is damaged.');
  }
  const e = await engine(), big = bytes.length > 12e6; let r: Result;
  try { r = e[`Read${kind}File`](bytes, { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: big ? .002 : .0006, angularDeflection: big ? .5 : .28 }); } catch { throw new Error('This model is damaged.'); }
  if (!r?.success || !r.meshes?.length) throw new Error('There is no solid or surface in this file.');
  return finish(r.meshes);
}

/** What people see: every part, and the lines where its faces meet. */
export const drawn = (s: Solid): Mesh[] => { const lines = s.parts.flatMap(p => p.lines.length ? [p.lines] : []); return [...s.parts.map(p => p.mesh), ...(lines.length ? [ink(joined(lines))] : [])]; };
export const ink = (positions: Float32Array, color: [number, number, number] | undefined = EDGE): Mesh => ({ positions, mode: 'lines', color, size: 1 });
export const joined = (l: Float32Array[]) => { const o = new Float32Array(l.reduce((a, x) => a + x.length, 0)); let n = 0; for (const x of l) { o.set(x, n); n += x.length; } return o; };

function finish(made: Made[]): Solid {
  const parts: Part[] = []; let faces = 0, tris = 0; for (const m of made) tris += m.index.array.length / 3;
  for (const m of made) {
    const positions = Float32Array.from(m.attributes.position.array), indices = Uint32Array.from(m.index.array), nor = m.attributes.normal?.array, base = paint(m.color); if (!indices.length) continue; faces += m.brep_faces.length;
    const own = m.brep_faces.map(f => paint(f.color) ?? base), mixed = own.some(c => String(c) !== String(own[0])); let colors: Float32Array | undefined, color = own.length ? own[0] : base;
    if (mixed) { colors = new Float32Array(positions.length).fill(.72); m.brep_faces.forEach((f, i) => { const c = own[i]; if (c) for (let k = f.first * 3; k < f.last * 3 + 3 && k < indices.length; k++) colors!.set(c, indices[k] * 3); }); color = undefined; }
    const lines: number[] = []; if (tris < 2.5e6) outline(positions, indices, m.brep_faces, lines);
    parts.push({ mesh: { positions, indices, normals: nor?.length === positions.length ? Float32Array.from(nor) : undefined, colors, color, name: m.name || undefined }, lines: Float32Array.from(lines) });
  }
  if (!parts.length) throw new Error('There is no solid or surface in this file.');
  return { parts, faces };
}
// Plain black is what files without a colour come out as.
const paint = (c?: number[] | null) => c && (c[0] || c[1] || c[2]) ? c.slice(0, 3).map(srgb) as [number, number, number] : undefined;

/** The lines where faces meet. A face that meets itself, like the seam of a cylinder, gets none. */
function outline(p: Float32Array, ix: Uint32Array, faces: Made['brep_faces'], out: number[]) {
  const n = p.length / 3, id = new Uint32Array(n), at = new Map<string, number>(); for (let i = 0; i < n; i++) { const k = `${p[i * 3]},${p[i * 3 + 1]},${p[i * 3 + 2]}`, j = at.get(k); if (j === undefined) { at.set(k, i); id[i] = i; } else id[i] = j; }
  const done = new Set<number>();
  for (const f of faces) {
    const seen = new Map<number, number>();
    for (let t = f.first * 3; t < f.last * 3 + 3 && t + 2 < ix.length; t += 3) for (let k = 0; k < 3; k++) { const a = id[ix[t + k]], b = id[ix[t + (k + 1) % 3]]; if (a === b) continue; const key = a < b ? a * n + b : b * n + a; seen.set(key, (seen.get(key) ?? 0) + 1); }
    for (const [key, c] of seen) if (c === 1 && !done.has(key)) { done.add(key); const a = Math.floor(key / n) * 3, b = key % n * 3; out.push(p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2]); }
  }
}
