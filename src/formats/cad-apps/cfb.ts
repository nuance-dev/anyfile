// Microsoft compound files: a small disk inside a file. Paths are joined with "/".
import type { Bytes } from '../../core/types.ts';
import { Reader } from '../../core/bytes.ts';

export const isCfb = (b: Bytes) => b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0 && b[4] === 0xa1 && b[5] === 0xb1;
export interface Cfb { paths: string[]; clsid: string; has(p: string): boolean; read(p: string): Uint8Array; under(re: RegExp): string[] }

export function cfb(b: Bytes): Cfb {
  if (!isCfb(b)) throw new Error('not a compound file'); const r = new Reader(b), ss = 1 << Math.min(20, r.seek(30).u16()), ms = 1 << Math.min(12, r.u16()); if (ss < 512 || ss > 65536 || ms < 16 || ms > ss) throw new Error('bad sector size');
  const max = Math.ceil(b.length / ss) + 1, sec = (n: number) => b.subarray((n + 1) * ss, (n + 2) * ss), nums = (s: Bytes) => { const v = new DataView(s.buffer, s.byteOffset, s.byteLength), o = new Uint32Array(s.length >> 2); for (let i = 0; i < o.length; i++) o[i] = v.getUint32(i * 4, true); return o; };
  r.seek(48); const dirAt = r.u32(); r.skip(4); const cut = r.u32(), mini = r.u32(); r.skip(4); let more = r.u32(); r.skip(4); const parts: number[] = []; for (let i = 0; i < 109; i++) parts.push(r.u32());
  for (let n = 0; more < max && n < max; n++) { const d = nums(sec(more)); if (!d.length) break; parts.push(...d.subarray(0, -1)); more = d[d.length - 1]; }
  const table = (list: Iterable<number>) => { const o: Uint32Array[] = []; for (const s of list) if (s < max) o.push(nums(sec(s))); const t = new Uint32Array(o.reduce((a, x) => a + x.length, 0)); let n = 0; for (const x of o) { t.set(x, n); n += x.length; } return t; };
  const fat = table(parts.slice(0, max)), chain = (s: number, t: Uint32Array) => { const o: number[] = []; while (s < t.length && o.length <= t.length) { o.push(s); s = t[s]; } return o; };
  const join = (list: number[], size: number, unit: number, from: Bytes, shift: number) => { const o = new Uint8Array(Math.min(size, list.length * unit)); let at = 0; for (const s of list) { if (at >= o.length) break; const q = from.subarray(s * unit + shift, s * unit + shift + Math.min(unit, o.length - at)); o.set(q, at); at += unit; } return o; };
  const dir = join(chain(dirAt, fat), Infinity, ss, b, ss), d = new Reader(dir), count = dir.length >> 7; interface Slot { name: string; type: number; l: number; r: number; kid: number; at: number; size: number }
  const slots: Slot[] = []; for (let i = 0; i < count; i++) { const p = i * 128, n = Math.min(64, d.seek(p + 64).u16()); let name = ''; for (let k = 0; k + 2 < n; k += 2) name += String.fromCharCode(dir[p + k] | dir[p + k + 1] << 8); slots.push({ name, type: dir[p + 66], l: d.seek(p + 68).u32(), r: d.u32(), kid: d.u32(), at: d.seek(p + 116).u32(), size: d.u32() }); }
  if (!slots.length) throw new Error('no directory'); const files = new Map<string, Slot>(), seen = new Set<number>(), todo: [number, string][] = [[slots[0].kid, '']];
  while (todo.length) { const [i, base] = todo.pop()!, s = slots[i]; if (!s || seen.has(i)) continue; seen.add(i); todo.push([s.l, base], [s.r, base]); if (s.type === 1) todo.push([s.kid, `${base}${s.name}/`]); else if (s.type === 2) files.set(base + s.name, s); }
  let small: { t: Uint32Array; from: Uint8Array } | undefined; const ids = dir.subarray(80, 96), hex = (o: number[]) => o.map(k => ids[k].toString(16).padStart(2, '0')).join('');
  const read = (p: string) => { const s = files.get(p); if (!s) throw new Error(`no ${p}`); if (s.size >= cut) return join(chain(s.at, fat), s.size, ss, b, ss); small ??= { t: table(chain(mini, fat)), from: join(chain(slots[0].at, fat), Infinity, ss, b, ss) }; return join(chain(s.at, small.t), s.size, ms, small.from, 0); };
  const paths = [...files.keys()].sort(); return { paths, clsid: `${hex([3, 2, 1, 0])}-${hex([5, 4])}-${hex([7, 6])}`, has: p => files.has(p), read, under: re => paths.filter(p => re.test(p)) };
}
