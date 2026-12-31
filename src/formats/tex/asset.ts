/** A file of ours. The checker runs in Node, where fetch() does not read files. */
export async function asset(u: URL): Promise<Uint8Array> {
  if (u.protocol === 'file:') { const fs = (globalThis as unknown as { process: { getBuiltinModule(n: string): { readFileSync(u: URL): Uint8Array } } }).process.getBuiltinModule('node:fs'); return new Uint8Array(fs.readFileSync(u)); }
  const r = await fetch(u); if (!r.ok) throw new Error(`no ${u}`); return new Uint8Array(await r.arrayBuffer());
}
