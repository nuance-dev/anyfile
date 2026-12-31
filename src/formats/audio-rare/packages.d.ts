declare module '@caitun/speex/wasm/speex-wasm.js' { const make: (o: object) => Promise<unknown>; export default make; }
declare module 'carta3' { export function createWave(frames: Uint8Array[], o: { bitrateKbps: number }): Uint8Array; export function decodeWavePcm(b: Uint8Array): Float32Array[]; }
declare module 'carta1' { export function decodeAeaPcm(b: Uint8Array): Promise<Float32Array[]>; }
