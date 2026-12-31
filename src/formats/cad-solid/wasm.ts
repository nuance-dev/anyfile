// Engines compiled to wasm. The binaries are read here because the same code runs in a worker and in Node.
export const bytesOf = async (u: URL): Promise<Uint8Array> => { if (u.protocol !== 'file:') { const r = await fetch(u); if (!r.ok) throw new Error('part of the app is missing'); return new Uint8Array(await r.arrayBuffer()); } const fs = 'node:fs/promises'; return new Uint8Array(await (await import(/* @vite-ignore */ fs)).readFile(u)); };
/** The function a package exports, however the bundler wrapped it. */
export const fn = <T>(m: unknown): T => { let x = m as { default?: unknown }; for (let i = 0; i < 3 && typeof x !== 'function' && x?.default; i++) x = x.default as typeof x; return x as T; };
export const once = <T>(f: () => Promise<T>) => { let p: Promise<T> | undefined; return () => p ??= f().catch(e => { p = undefined; throw e; }); };
