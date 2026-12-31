// The boxes comics come in. What the bytes say counts, not the name: many a .cbz is really a RAR.
import { ascii, Zip } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

export interface Box { files: { path: string; size: number }[]; read(path: string): Promise<Uint8Array> }
export const packing = (b: Bytes) => ascii(b, 0, 2) === 'PK' ? 'zip' : ascii(b, 0, 4) === 'Rar!' ? 'rar' : b[0] === 0x37 && b[1] === 0x7a && b[2] === 0xbc && b[3] === 0xaf ? '7z' : ascii(b, 7, 7) === '**ACE**' ? 'ace' : ascii(b, 257, 5) === 'ustar' || (b[0] === 0x1f && b[1] === 0x8b) || ascii(b, 0, 3) === 'BZh' || (b[0] === 0xfd && ascii(b, 1, 4) === '7zXZ') || oldTar(b) ? 'tar' : '';
/** Tar from before it had a signature: the sum of the header is written in the header. */
function oldTar(b: Bytes) { if (b.length < 512 || !b[0]) return false; let n = 0; for (let i = 0; i < 512; i++) n += i >= 148 && i < 156 ? 32 : b[i]; const t = ascii(b, 148, 8).replace(/[\0 ]/g, ''); return /^[0-7]+$/.test(t) && parseInt(t, 8) === n; }

interface Lib { _malloc(n: number): number; _free(p: number): void; HEAPU8: Uint8Array; cwrap(name: string, ret: string | null, args: string[]): (...a: (number | string)[]) => number & string }
async function code(): Promise<Uint8Array> {
  const u = new URL('../../../node_modules/libarchive-wasm/dist/libarchive.wasm', import.meta.url); if (u.protocol !== 'file:') { const r = await fetch(u); if (!r.ok) throw new Error('The unpacker could not be loaded'); return new Uint8Array(await r.arrayBuffer()); }
  const fs = (globalThis as unknown as { process: { getBuiltinModule(n: string): { readFileSync(u: URL): Uint8Array } } }).process.getBuiltinModule('node:fs'); return new Uint8Array(fs.readFileSync(u));
}
let lib: Promise<ReturnType<typeof bind>> | undefined;
const bind = (m: Lib) => { const n = 'number'; return { m, fresh: m.cwrap('archive_read_new', n, []), filters: m.cwrap('archive_read_support_filter_all', n, [n]), formats: m.cwrap('archive_read_support_format_all', n, [n]), open: m.cwrap('archive_read_open_memory', n, [n, n, n]), next: m.cwrap('archive_read_next_entry', n, [n]), read: m.cwrap('archive_read_data', n, [n, n, n]), free: m.cwrap('archive_read_free', n, [n]), error: m.cwrap('archive_error_string', 'string', [n]), type: m.cwrap('archive_entry_filetype', n, [n]), path: m.cwrap('archive_entry_pathname_utf8', 'string', [n]), size: m.cwrap('archive_entry_size', n, [n]), locked: m.cwrap('archive_entry_is_encrypted', n, [n]) }; };
const library = () => lib ??= (async () => { let f = await import('libarchive-wasm/dist/libarchive.js') as unknown; for (let i = 0; i < 2 && typeof f !== 'function'; i++) f = (f as { default: unknown }).default; return bind(await (f as (o: object) => Promise<Lib>)({ wasmBinary: await code(), print() {}, printErr() {} })); })().catch(e => { lib = undefined; throw e; });

const KEEP = 192e6, WHY = 'This comic could not be unpacked';
async function other(b: Bytes): Promise<Box> {
  const L = await library(), mem = L.m._malloc(b.length); if (!mem) throw new Error('This comic is too big to unpack'); L.m.HEAPU8.set(b, mem);
  const start = (): number => { const a = L.fresh(); L.filters(a); L.formats(a); if (L.open(a, mem, b.length)) { const e = L.error(a); L.free(a); throw new Error(/passphrase|encrypt/i.test(e) ? 'This comic is locked with a password' : WHY); } return a; };
  /** The next real file, with its place in the row of all files. */
  const step = (a: number) => { for (let n = 0; n < 1e5; n++) { const e = L.next(a); if (!e) return 0; if (L.type(e) === 0x8000) return e; } return 0; };
  const files: { path: string; size: number }[] = []; let locked = false, a = start(); for (let e = step(a); e && files.length < 50000; e = step(a)) { locked ||= !!L.locked(e); files.push({ path: L.path(e) || `${files.length}`, size: L.size(e) }); } const why = L.error(a); L.free(a); a = 0;
  if (locked || (!files.length && /passphrase|encrypt/i.test(why ?? ''))) { L.m._free(mem); throw new Error('This comic is locked with a password'); } if (!files.length) { L.m._free(mem); throw new Error(WHY); }
  // One pass through the archive, kept open between pages: solid archives can only be read from front to back.
  const kept = new Map<number, Uint8Array>(); let held = 0, at = 0; const buf = L.m._malloc(1 << 18);
  const take = (size: number): Uint8Array => { let o = new Uint8Array(size > 0 && size < 1 << 28 ? size : 1 << 16), n = 0; for (;;) { const r = L.read(a, buf, 1 << 18); if (r < 0) throw new Error(n ? 'This page is damaged' : WHY); if (!r) break; if (n + r > o.length) { if (n + r > 1 << 29) throw new Error(WHY); const t = new Uint8Array(Math.max(n + r, o.length * 2)); t.set(o); o = t; } o.set(L.m.HEAPU8.subarray(buf, buf + r), n); n += r; } return o.length === n ? o : o.slice(0, n); };
  return { files, async read(path) {
    const i = files.findIndex(f => f.path === path); if (i < 0) throw new Error('This page is missing'); const k = kept.get(i); if (k) return k; if (!a || at > i) { if (a) L.free(a); a = start(); at = 0; }
    for (;;) { const e = step(a); if (!e) { L.free(a); a = 0; throw new Error(WHY); } const n = at++; let d: Uint8Array; try { d = take(files[n].size); } catch (x) { if (n === i) throw x; continue; } if (n === i || d.length < 8e6) { kept.set(n, d); held += d.length; for (const [q, v] of kept) { if (held < KEEP || q === n) break; kept.delete(q); held -= v.length; } } if (n === i) return d; }
  } };
}

export async function unpack(b: Bytes): Promise<Box> {
  const k = packing(b); if (!k) throw new Error('This comic is damaged or empty');
  if (k === 'zip') { try { const z = new Zip(b), l = z.list().filter(e => !e.dir); if (l.length && l.every(e => !e.encrypted && (e.method === 0 || e.method === 8))) return { files: l, read: p => z.read(p) }; if (l.some(e => e.encrypted)) throw new Error('This comic is locked with a password'); } catch (e) { if (/password/.test((e as Error).message)) throw e; } }
  if (k === 'ace') { const { ace } = await import('./ace.ts'), l = ace(b); return { files: l, async read(p) { const f = l.find(f => f.path === p); if (!f) throw new Error('This page is missing'); return f.read(); } }; }
  return other(b);
}
