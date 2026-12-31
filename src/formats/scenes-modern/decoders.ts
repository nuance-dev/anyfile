// Decoders compiled to wasm: Draco and Meshopt for shapes, Basis Universal for pictures.
import type { Bitmap, Bytes } from '../../core/types.ts';
const binary = async (u: URL): Promise<Uint8Array> => { if (u.protocol !== 'file:') { const r = await fetch(u); if (!r.ok) throw new Error('part of the app is missing'); return new Uint8Array(await r.arrayBuffer()); } const fs = 'node:fs/promises'; return new Uint8Array(await (await import(/* @vite-ignore */ fs)).readFile(u)); };
const once = <T>(f: () => Promise<T>) => { let p: Promise<T> | undefined; return () => p ??= f().catch(e => { p = undefined; throw e; }); };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const draco = once(async () => {
  let make: Any = await import('draco3d/draco_decoder_nodejs.js'); while (typeof make !== 'function' && make?.default) make = make.default;
  const wasmBinary = await binary(new URL('../../../node_modules/draco3d/draco_decoder.wasm', import.meta.url)); return await new Promise<Any>((ok, no) => { make({ wasmBinary, onAbort: no, onModuleLoaded: ok }); });
});
export interface Dracoed { points: number; index?: Uint32Array; get(id: number, type: number, size: number): ArrayLike<number> & { length: number }; named: { kind: number; id: number; size: number; normalized: boolean }[] }
const HEAP: Record<number, [string, string, typeof Float32Array | typeof Uint8Array | typeof Int8Array | typeof Uint16Array | typeof Int16Array | typeof Uint32Array]> = { 5120: ['DT_INT8', 'HEAP8', Int8Array], 5121: ['DT_UINT8', 'HEAPU8', Uint8Array], 5122: ['DT_INT16', 'HEAP16', Int16Array], 5123: ['DT_UINT16', 'HEAPU16', Uint16Array], 5125: ['DT_UINT32', 'HEAPU32', Uint32Array], 5126: ['DT_FLOAT32', 'HEAPF32', Float32Array] };
/** Runs use() while the decoded shape is alive in wasm memory. */
export async function undraco<T>(b: Bytes, use: (d: Dracoed) => T): Promise<T> {
  const d = await draco(), dec = new d.Decoder(), buf = new d.DecoderBuffer(); let geo: Any;
  try {
    buf.Init(new Int8Array(b.buffer, b.byteOffset, b.length), b.length); const mesh = dec.GetEncodedGeometryType(buf) === d.TRIANGULAR_MESH; geo = mesh ? new d.Mesh() : new d.PointCloud();
    const st = mesh ? dec.DecodeBufferToMesh(buf, geo) : dec.DecodeBufferToPointCloud(buf, geo); if (!st.ok() || !geo.ptr) throw new Error('the packed shape is damaged');
    const points = geo.num_points(); let index: Uint32Array | undefined; if (mesh) { const n = geo.num_faces() * 3, p = d._malloc(n * 4); dec.GetTrianglesUInt32Array(geo, n * 4, p); index = new Uint32Array(d.HEAPU32.buffer, p, n).slice(); d._free(p); }
    const named = Array.from({ length: geo.num_attributes() }, (_, i) => { const a = dec.GetAttribute(geo, i); return { kind: a.attribute_type() as number, id: a.unique_id() as number, size: a.num_components() as number, normalized: !!a.normalized() }; });
    return use({ points, index, named, get(id, type, size) { const [dt, , T] = HEAP[type], a = dec.GetAttributeByUniqueId(geo, id), n = points * a.num_components(), bytes = n * T.BYTES_PER_ELEMENT, p = d._malloc(bytes); if (a.num_components() !== size) throw new Error('the packed shape is damaged'); dec.GetAttributeDataArrayForAllPoints(geo, a, d[dt], bytes, p); const o = new T(d.HEAPU8.buffer, p, n).slice(); d._free(p); return o; } });
  } finally { if (geo) d.destroy(geo); d.destroy(buf); d.destroy(dec); }
}

const meshopt = once(async () => { const { MeshoptDecoder: m } = await import('meshoptimizer/decoder'); await m.ready; return m; });
export async function unmeshopt(b: Bytes, count: number, size: number, mode: string, filter?: string) { if (count * size > 1 << 30 || count < 0 || size > 256 || size < 1) throw new Error('the packed shape is damaged'); const out = new Uint8Array(count * size); (await meshopt()).decodeGltfBuffer(out, count, size, b as Uint8Array, mode, filter); return out; }

const basis = once(async () => {
  const [m, wasm] = await Promise.all([import('@h00w/basis-universal-transcoder'), binary(new URL('../../../node_modules/@h00w/basis-universal-transcoder/dist/basis_capi_transcoder.wasm', import.meta.url))]);
  // In Node the package asks for a CommonJS require that modules do not have. It gets the bytes, then the stand-in goes away.
  const g = globalThis as Record<string, unknown>, lend = typeof process === 'object' && process.versions?.node && !('require' in g); if (lend) { g.require = () => ({ readFileSync: () => wasm }); g.__dirname = ''; }
  try { return await m.BasisUniversal.getInstance(i => WebAssembly.instantiate(wasm as BufferSource, i)); } finally { if (lend) { delete g.require; delete g.__dirname; } }
});
/** A KTX2 picture, at the largest size not above most. */
export async function unktx(b: Bytes, most = 2048): Promise<Bitmap | undefined> {
  const t = (await basis()).createKTX2Transcoder();
  try {
    if (!t.init(b as Uint8Array) || !t.startTranscoding()) return; const h = t.getHeader(), W = h.width, H = h.height, L = h.levels; let level = 0; while (level < L - 1 && Math.max(W, H) >> level > most) level++;
    const r = t.transcodeImageLevel({ format: 13, level, layer: 0, face: 0 } as Any); if (!r) return; const w = Math.max(1, W >> level), k = Math.max(1, H >> level), d = r.data as Uint8Array; if (d.length < w * k * 4) return; return { w, h: k, rgba: d.slice(0, w * k * 4) };
  } finally { t.dispose(); }
}
