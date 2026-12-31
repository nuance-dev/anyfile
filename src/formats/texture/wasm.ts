// Block decoders compiled to wasm. The binary is read here because the same code runs in a worker and in Node.
const binary = async (u: URL): Promise<Uint8Array> => { if (u.protocol !== 'file:') { const r = await fetch(u); if (!r.ok) throw new Error('decoder missing'); return new Uint8Array(await r.arrayBuffer()); } const fs = 'node:fs/promises'; return new Uint8Array(await (await import(/* @vite-ignore */ fs)).readFile(u)); };
type Dec = (d: Uint8Array, w: number, h: number, a?: number | boolean, b?: number) => ArrayLike<number> | null;
interface Tex { [k: string]: Dec }
let tex: Promise<Tex> | undefined, basis: Promise<import('@h00w/basis-universal-transcoder').BasisUniversal> | undefined;

export const texture = () => tex ??= (async () => {
  // By address, because the package tells bundlers to swap this file for an empty one in browsers.
  const js = new URL('../../../node_modules/texture2ddecoder-wasm/wasm/texture2ddecoder.js', import.meta.url).href, wasm = new URL('../../../node_modules/texture2ddecoder-wasm/wasm/texture2ddecoder.wasm', import.meta.url).href;
  const { default: make } = await import(/* @vite-ignore */ js) as { default: (o: object) => Promise<Tex> };
  return make({ locateFile: () => wasm });
})();

export const transcoder = async () => {
  const b = await (basis ??= (async () => {
    const [m, wasm] = await Promise.all([import('@h00w/basis-universal-transcoder'), binary(new URL('../../../node_modules/@h00w/basis-universal-transcoder/dist/basis_capi_transcoder.wasm', import.meta.url))]);
    // In Node the package asks for a CommonJS require that modules do not have. It gets the bytes, then the stand-in goes away.
    const g = globalThis as Record<string, unknown>, lend = typeof process === 'object' && process.versions?.node && !('require' in g); if (lend) { g.require = () => ({ readFileSync: () => wasm }); g.__dirname = ''; }
    try { return await m.BasisUniversal.getInstance(i => WebAssembly.instantiate(wasm as BufferSource, i)); } finally { if (lend) { delete g.require; delete g.__dirname; } }
  })());
  return b.createKTX2Transcoder();
};
