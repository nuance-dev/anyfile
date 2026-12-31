import { concat, Reader, Zip } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { CAP, guess, pairs, words } from './kit.ts';
import { snappy } from './unpack.ts';

interface Item { key: Bytes; seq: number; gone: boolean; value: Bytes }
const latin = (b: Bytes) => { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
const quiet = (s: string) => !/[\x00-\x08\x0e-\x1f\x7f-\x9f]/.test(s);
/** Browsers put a byte before each text that says how it is written. */
export function said(b: Bytes): string {
  if (b.length > 1 && b[0] === 1) { const s = latin(b.subarray(1)); if (quiet(s)) return s; } if (b.length > 2 && b[0] === 0 && b.length % 2) { const s = new TextDecoder('utf-16le').decode(b.subarray(1)); if (quiet(s)) return s; }
  const z = b[0] === 0x5f ? b.indexOf(0) : -1; if (z > 0 && b[z + 1] === 1) { const a = words(b.subarray(1, z)), k = said(b.subarray(z + 1)); if (a) return `${a}  ${k}`; } return guess(b);
}
async function block(b: Bytes, at: number, n: number): Promise<Bytes> { if (at + n + 5 > b.length) throw new Error('cut short'); const d = b.subarray(at, at + n), t = b[at + n]; if (t === 0) return d; if (t === 1) return snappy(d); if (t === 7 || t === 4) return (await import('fzstd')).decompress(t === 7 || d[0] === 0x28 ? d : d.subarray(1)); throw new Error('unknown packing'); }
function* entries(b: Bytes): Generator<[Bytes, Bytes]> { const n = new Reader(b, true, b.length - 4).u32(), end = b.length - 4 - n * 4, r = new Reader(b); let key: Bytes = new Uint8Array(); if (end < 0) throw new Error('damaged'); while (r.pos < end) { const same = r.varint(), more = r.varint(), len = r.varint(); if (same > key.length) throw new Error('damaged'); key = concat([key.subarray(0, same), r.bytes(more)]); yield [key, r.bytes(len)]; } }
const inner = (k: Bytes, value: Bytes): Item => { if (k.length < 8) throw new Error('damaged'); const r = new Reader(k, true, k.length - 8), lo = r.u32(), hi = r.u32(); return { key: k.subarray(0, -8), seq: hi * 0x1000000 + (lo >>> 8), gone: (lo & 255) === 0, value }; };
async function table(b: Bytes, out: Item[]): Promise<boolean> {
  if (b.length < 48 || latin(b.subarray(-8)) !== '\x57\xfb\x80\x8b\x24\x75\x47\xdb') throw new Error('This file is cut short.'); const f = new Reader(b, true, b.length - 48); f.varint(); f.varint(); const at = f.varint(), n = f.varint(); let ok = true;
  for (const [, h] of entries(await block(b, at, n))) { try { const r = new Reader(h), p = r.varint(), l = r.varint(); for (const [k, v] of entries(await block(b, p, l))) out.push(inner(k, v)); } catch { ok = false; } } return ok;
}
/** The log: records cut to fit 32 KB blocks, each a batch of changes. */
function log(b: Bytes, out: Item[]): boolean {
  const r = new Reader(b); let parts: Bytes[] = [], ok = true;
  while (r.left >= 7) {
    const room = 32768 - r.pos % 32768; if (room < 7) { r.skip(room); continue; } r.skip(4); const n = r.u16(), t = r.u8(); if (!t && !n) { r.skip(room - 7); continue; } if (t > 4 || n > room - 7 || n > r.left) { ok = false; break; } const d = r.bytes(n); if (t < 3) parts = []; parts.push(d); if (t === 2 || t === 3) continue;
    try { const q = new Reader(concat(parts)), seq = q.u64(), count = q.u32(); for (let i = 0; i < count; i++) { const tag = q.u8(); if (tag > 1) throw new Error('damaged'); const key = q.bytes(q.varint()); out.push({ key, seq: seq + i, gone: !tag, value: tag ? q.bytes(q.varint()) : new Uint8Array() }); } } catch { ok = false; } parts = [];
  } return ok;
}
function show(items: Item[], facts: Opened['facts'], state = true): Opened { const gone = state && items.some(i => i.gone); return pairs(items.slice(0, CAP).map(i => ({ k: said(i.key), v: i.gone ? null : said(i.value), more: gone ? [i.gone ? 'Deleted' : null] : [] })), facts, ['Key', 'Value', ...(gone ? ['State'] : [])], items.length); }
export async function leveldb(id: string, { bytes }: Input): Promise<Opened> {
  const items: Item[] = []; let ok = true;
  if (id === 'leveldb') ok = await table(bytes, items); else if (id === 'leveldb-log') { ok = log(bytes, items); if (!items.length) throw new Error('This log is damaged or empty.'); }
  else {
    const z = new Zip(bytes); for (const f of z.list()) { if (f.dir || f.size > 2 ** 28 || !/\.(ldb|sst|log)$/i.test(f.path) || /\/LOG/.test(f.path)) continue; try { const b = await z.read(f.path); if (!(/log$/i.test(f.path) ? log(b, items) : await table(b, items))) ok = false; } catch { ok = false; } }
    const last = new Map<string, Item>(); for (const i of items) { const k = latin(i.key), o = last.get(k); if (!o || i.seq >= o.seq) last.set(k, i); } const live = [...last].sort((a, b) => a[0] < b[0] ? -1 : 1).map(e => e[1]).filter(i => !i.gone); if (!last.size) throw new Error('There is nothing to read in this database.'); return show(live, { Damage: ok ? undefined : 'Some parts could not be read' }, false);
  }
  return show(items, { Damage: ok ? undefined : 'Some parts could not be read' });
}
