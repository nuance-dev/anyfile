// RAR, and the rare corners of 7z and ZIP, through libarchive.
import type { Bytes, Entry } from '../../core/types.ts';
import { type Arc, Locked, tidy } from './arc.ts';

interface Lib { _malloc(n: number): number; _free(p: number): void; HEAPU8: Uint8Array; cwrap(name: string, ret: string | null, args: string[]): (...a: (number | string)[]) => number & string }
async function code(): Promise<Uint8Array> {
  const u = new URL('../../../node_modules/libarchive-wasm/dist/libarchive.wasm', import.meta.url); if (u.protocol !== 'file:') { const r = await fetch(u); if (!r.ok) throw new Error('The unpacker could not be loaded'); return new Uint8Array(await r.arrayBuffer()); }
  const fs = (globalThis as unknown as { process: { getBuiltinModule(n: string): { readFileSync(u: URL): Uint8Array } } }).process.getBuiltinModule('node:fs'); return new Uint8Array(fs.readFileSync(u));
}
let lib: Promise<ReturnType<typeof bind>> | undefined;
const bind = (m: Lib) => { const n = 'number', e = (s: string) => m.cwrap(`archive_entry_${s}`, n, [n]); return { m, fresh: m.cwrap('archive_read_new', n, []), filters: m.cwrap('archive_read_support_filter_all', n, [n]), formats: m.cwrap('archive_read_support_format_all', n, [n]), open: m.cwrap('archive_read_open_memory', n, [n, n, n]), next: m.cwrap('archive_read_next_entry', n, [n]), read: m.cwrap('archive_read_data', n, [n, n, n]), free: m.cwrap('archive_read_free', n, [n]), error: m.cwrap('archive_error_string', 'string', [n]), type: e('filetype'), path: m.cwrap('archive_entry_pathname_utf8', 'string', [n]), size: e('size'), date: e('mtime'), locked: e('is_encrypted') }; };
const load = () => lib ??= (async () => { let f = await import('libarchive-wasm/dist/libarchive.js') as unknown; for (let i = 0; i < 2 && typeof f !== 'function'; i++) f = (f as { default: unknown }).default; return bind(await (f as (o: object) => Promise<Lib>)({ wasmBinary: await code(), print() {}, printErr() {} })); })().catch(e => { lib = undefined; throw e; });

const KEEP = 256e6;
export async function library(b: Bytes): Promise<Arc & { nth(i: number): Uint8Array }> {
  const L = await load(), mem = L.m._malloc(b.length); if (!mem) throw new Error('too big to unpack here'); L.m.HEAPU8.set(b, mem);
  const start = () => { const a = L.fresh(); L.filters(a); L.formats(a); if (L.open(a, mem, b.length)) { const e = L.error(a) ?? ''; L.free(a); throw /passphrase|encrypt/i.test(e) ? new Locked() : new Error('damaged'); } return a; };
  const files: Entry[] = []; let a = 0, why = ''; try { a = start(); for (let e = L.next(a); e && files.length < 3e5; e = L.next(a)) { const dir = L.type(e) === 0x4000, p = tidy(((L.path(e) as string | null) || `file ${files.length + 1}`).replace(/\\/g, '/')); files.push({ path: dir && !p.endsWith('/') ? p + '/' : p, dir, size: dir ? undefined : L.size(e), date: L.date(e) * 1000, encrypted: !!L.locked(e) }); } why = L.error(a) ?? ''; } catch (e) { L.m._free(mem); throw e; } finally { if (a) L.free(a); a = 0; }
  if (!files.length) { L.m._free(mem); throw /passphrase|encrypt/i.test(why) ? new Locked() : new Error('damaged'); }
  // One pass, kept open between files: solid archives can only be read from front to back.
  const kept = new Map<number, Uint8Array>(); let held = 0, at = 0; const buf = L.m._malloc(1 << 18);
  const take = (size: number): Uint8Array => { let o = new Uint8Array(size > 0 && size < 1 << 28 ? size : 1 << 16), n = 0; for (;;) { const r = L.read(a, buf, 1 << 18); if (r < 0) throw /passphrase|encrypt/i.test(L.error(a) ?? '') ? new Locked() : new Error('damaged'); if (!r) break; if (n + r > o.length) { if (n + r > 1 << 30) throw new Error('too big to unpack here'); const t = new Uint8Array(Math.max(n + r, o.length * 2)); t.set(o); o = t; } o.set(L.m.HEAPU8.subarray(buf, buf + r), n); n += r; } return o.length === n ? o : o.slice(0, n); };
  return { files, cut: !!why && !/passphrase|encrypt/i.test(why), read: path => pick(files.findLastIndex(f => f.path === path)), nth: i => pick(i) };
  function pick(i: number): Uint8Array {
    if (i < 0) throw new Error('not in here'); if (files[i].encrypted) throw new Locked(); const k = kept.get(i); if (k) return k; if (!a || at > i) { if (a) L.free(a); a = start(); at = 0; }
    for (;;) { const e = L.next(a); if (!e) { L.free(a); a = 0; throw new Error('damaged'); } const n = at++; if (files[n].dir || n !== i && (files[n].size ?? 0) > 8e6) continue; let d: Uint8Array; try { d = take(files[n].size ?? 0); } catch (x) { if (n === i) throw x; continue; } kept.set(n, d); held += d.length; for (const [q, v] of kept) { if (held < KEEP || q === n) break; kept.delete(q); held -= v.length; } if (n === i) return d; }
  }
}
