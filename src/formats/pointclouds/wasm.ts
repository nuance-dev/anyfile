// The LAZ engine. The binary is read here because the same code runs in a worker and in Node.
const bytesOf = async (u: URL): Promise<Uint8Array> => { if (u.protocol !== 'file:') { const r = await fetch(u); if (!r.ok) throw new Error('A part of the app did not load.'); return new Uint8Array(await r.arrayBuffer()); } const fs = 'node:fs/promises'; return new Uint8Array(await (await import(/* @vite-ignore */ fs)).readFile(u)); };
interface Point { getPoint(to: number): void; delete(): void }
export interface Laz { HEAPU8: Uint8Array; _malloc(n: number): number; _free(p: number): void; LASZip: new () => Point & { open(p: number, n: number): void; getCount(): number; getPointLength(): number }; ChunkDecoder: new () => Point & { open(format: number, length: number, p: number): void } }
let code: Promise<Uint8Array> | undefined;
/** A fresh engine each time: a damaged file kills the one it was given to. */
export async function laz(): Promise<Laz> {
  let m = await import('laz-perf/lib/worker/laz-perf.js').catch(() => { throw new Error('A part of the app did not load.'); }) as unknown as { default?: unknown }; while (typeof m !== 'function' && m.default) m = m.default as typeof m;
  const wasmBinary = await (code ??= bytesOf(new URL('../../../node_modules/laz-perf/lib/worker/laz-perf.wasm', import.meta.url)).catch(e => { code = undefined; throw e; }));
  const g = globalThis as Record<string, unknown>, bare = typeof g.importScripts !== 'function', self = g.self; if (bare) { g.importScripts = () => {}; g.self ??= { location: { href: '' } }; }   // it refuses to start where it does not see a worker
  try { return await (m as unknown as (o: object) => Promise<Laz>)({ wasmBinary, print() {}, printErr() {} }); } finally { if (bare) { delete g.importScripts; if (self === undefined) delete g.self; } }
}
