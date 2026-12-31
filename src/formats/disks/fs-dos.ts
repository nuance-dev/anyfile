import type { Bytes } from '../../core/types.ts';
import { ascii, Reader } from '../../core/bytes.ts';
import { cap, chars, Dev, GONE, MOST, nul, Runs, spread, u16s, type Kid, type Vol } from './dev.ts';
import { lznt1 } from './unpack.ts';

const dosDate = (d: number, t: number) => d ? Date.UTC((d >> 9) + 1980, (d >> 5 & 15) - 1, d & 31, t >> 11, t >> 5 & 63, (t & 31) * 2) : undefined;
interface Shape { bits: 12 | 16 | 32; ss: number; spc: number; res: number; nf: number; fs: number; root: number; total: number; n: number; r32: number }
/** The numbers at the start of a FAT disk, or null when they cannot be true. Old floppies have none and are known by size. */
export function fatShape(b: Bytes, size: number): Shape | null {
  if (b.length < 512) return null; const r = new Reader(b), ss = r.seek(11).u16(), spc = r.u8(), res = r.u16(), nf = r.u8(), root = r.u16(), t16 = r.u16(), media = r.u8(), f16 = r.u16(), total = t16 || r.seek(32).u32(), fs = f16 || r.seek(36).u32();
  const ok = [512, 1024, 2048, 4096, 128, 256].includes(ss) && spc && !(spc & spc - 1) && res && nf >= 1 && nf <= 4 && fs && total > 0 && (media >= 0xf0 || media === 0) && (root || !f16) && (b[0] === 0xeb || b[0] === 0xe9 || b[0] === 0x60 || b[0] === 0 || b[0] === 0x90);
  if (ok) { const n = Math.floor((total - res - nf * fs - Math.ceil(root * 32 / ss)) / spc); if (n < 1) return null; const bits = !f16 ? 32 : n < 4085 ? 12 : n < 65525 ? 16 : 32; return { bits, ss, spc, res, nf, fs, root, total, n, r32: bits === 32 ? r.seek(44).u32() : 0 }; }
  const old: Record<number, number[]> = { 163840: [1, 1, 64, 0xfe], 184320: [1, 2, 64, 0xfc], 327680: [2, 1, 112, 0xff], 368640: [2, 2, 112, 0xfd], 737280: [2, 3, 112, 0xf9], 1228800: [1, 7, 224, 0xf9], 1474560: [1, 9, 224, 0xf0] }, o = old[size]; if (!o || b[512] !== o[3] || b[513] !== 255 || b[514] !== 255) return null;
  const total2 = size / 512; return { bits: 12, ss: 512, spc: o[0], res: 1, nf: 2, fs: o[1], root: o[2], total: total2, n: Math.floor((total2 - 1 - 2 * o[1] - o[2] / 16) / o[0]), r32: 0 };
}
/** Stop before a repeated cluster. A directory can still show its prefix, but a
 * file must have enough distinct clusters for all its initialized bytes. */
function chains(d: Dev, base: number, cs: number, n: number, next: (c: number) => number) {
  const more: { Warning?: string } = {};
  function chain(c: number, bytes: number) {
    const runs: { at: number; n: number }[] = [], seen = new Set<number>();
    let previous = -2;
    while (bytes > 0 && c >= 2 && c < n + 2) {
      if (seen.has(c)) { more.Warning = 'A cluster chain loops back on itself.'; break; }
      seen.add(c);
      if (c === previous + 1) runs[runs.length - 1].n += cs;
      else {
        if (runs.length >= MOST) throw new Error('Too many fragments on this disk.');
        runs.push({ at: base + (c - 2) * cs, n: cs });
      }
      bytes -= cs; if (bytes <= 0) break;
      previous = c; c = next(c);
    }
    return new Runs(d, runs);
  }
  return { chain, more };
}

export function fat(d: Dev): Vol {
  const s = fatShape(d.some(0, 4096), d.size); if (!s) throw new Error('This is not a FAT disk.'); const { ss, spc, bits, n } = s, cs = ss * spc, F = d.some(s.res * ss, Math.min(s.fs * ss, 2 ** 28)), first = s.res + s.nf * s.fs, data = first + Math.ceil(s.root * 32 / ss), fr = new Reader(F);
  const next = (c: number) => { const p = bits === 12 ? c + (c >> 1) : bits === 16 ? c * 2 : c * 4; if (p + (bits === 32 ? 4 : 2) > F.length) return -1; const v = bits === 12 ? fr.seek(p).u16() >> (c & 1 ? 4 : 0) & 0xfff : bits === 16 ? fr.seek(p).u16() : fr.seek(p).u32() & 0xfffffff; return v < 2 || v >= n + 2 ? -1 : v; };
  const { chain, more } = chains(d, data * ss, cs, n, next);
  const directory = (c: number) => { const x = chain(c, 2 ** 24); return x.get(0, Math.min(x.size, 2 ** 24)); };
  let label = '';
  const list = (b: Bytes): Kid[] => {
    const out: Kid[] = []; let long: string[] = [], sum = -1;
    for (let p = 0; p + 32 <= b.length; p += 32) {
      if (out.length >= MOST) break;
      const f = b[p], a = b[p + 11]; if (!f) break; if (f === 0xe5) { long = []; continue; } const r = new Reader(b, true, p);
      if ((a & 0x3f) === 15) { const k = f & 31; if (f & 64) { long = []; sum = b[p + 13]; } if (k && b[p + 13] === sum) { const t = new Uint8Array(26); t.set(b.subarray(p + 1, p + 11)); t.set(b.subarray(p + 14, p + 26), 10); t.set(b.subarray(p + 28, p + 32), 22); long[k - 1] = u16s(t); } continue; }
      let c = 0; for (let i = 0; i < 11; i++) c = ((c & 1) << 7) + (c >> 1) + b[p + i] & 255; const raw = b.slice(p, p + 11); if (raw[0] === 5) raw[0] = 0xe5; if (a & 8) { label ||= chars(raw, 'dos').trim(); long = []; continue; }
      if (raw[0] < 33 || raw.some(x => x < 32)) { long = []; continue; } let stem = chars(raw.subarray(0, 8), 'dos').trimEnd(), ex = chars(raw.subarray(8), 'dos').trimEnd(); const low = b[p + 12]; if (low & 8) stem = stem.toLowerCase(); if (low & 16) ex = ex.toLowerCase(); let name = stem + (ex ? '.' + ex : ''); if (long.length && c === sum && !long.includes(undefined as never)) name = long.join('').replace(/\0[\s\S]*$/, ''); long = []; if (name === '.' || name === '..') continue;
      const at = r.seek(p + 26).u16() + (bits === 32 ? r.seek(p + 20).u16() * 65536 : 0), size = r.seek(p + 28).u32(), date = dosDate(r.seek(p + 24).u16(), r.seek(p + 22).u16()); if (size > n * cs) { more.Warning = 'Some entries have invalid lengths and were skipped.'; continue; }
      out.push(a & 16 ? { name, date, key: at, list: () => list(directory(at)) } : { name, date, size, get: () => { if (!size) return new Uint8Array(); return chain(at, cap(size)).get(0, size); } });
    } return out;
  };
  const top = bits === 32 ? directory(s.r32) : d.get(first * ss, s.root * 32);
  return { type: `FAT${bits}`, items: spread(list(top), bits === 32 ? s.r32 : undefined), label, more };
}

export function exfat(d: Dev): Vol {
  const r = d.r(0, 512); if (r.seek(3).str(8) !== 'EXFAT   ') throw new Error('This is not an exFAT disk.');
  const volume = r.seek(72).u64(), fo = r.u32(), fl = r.u32(), heap = r.u32(), n = r.u32(), root = r.u32();
  r.seek(108); const shift = r.u8(), per = r.u8();
  if (shift < 9 || shift > 12 || shift + per > 25) throw new Error(GONE);
  const ss = 2 ** shift, cs = ss * 2 ** per, base = heap * ss;
  if (fo < 24 || fo + fl > heap || (n + 2) * 4 > fl * ss || n > 0xfffffff5 ||
      heap + n * 2 ** per > volume || root < 2 || root >= n + 2) throw new Error(GONE);
  // Read one FAT sector at a time, never an allocation sized by the whole volume.
  let page = -1, table: Reader, label = '';
  const { chain, more } = chains(d, base, cs, n, c => {
    const sector = Math.floor(c * 4 / ss);
    if (page !== sector) { table = d.r((fo + sector) * ss, ss); page = sector; }
    return table.seek(c * 4 % ss).u32();
  });
  const stream = (c: number, size: number, flat: boolean) => flat ? d.part(base + (c - 2) * cs, size) : chain(c, size);
  const directory = (c: number, size: number, flat: boolean) => {
    const limit = Math.min(size, 2 ** 28), x = stream(c, limit, flat);
    return x.get(0, Math.min(limit, x.size));
  };
  const list = (b: Bytes): Kid[] => {
    const out: Kid[] = [];
    for (let p = 0; p + 32 <= b.length; p += 32) {
      if (out.length >= MOST) break;
      const t = b[p]; if (!t) break; if (t === 0x83) label = u16s(b.subarray(p + 2, p + 2 + Math.min(b[p + 1], 15) * 2)); if (t !== 0x85) continue;
      const k = b[p + 1]; if (k < 2 || p + (k + 1) * 32 > b.length) continue; const e = new Reader(b, true, p + 4), at = e.u16(); e.seek(p + 12); const tm = e.u16(), dt = e.u16(), s = p + 32; if (b[s] !== 0xc0) continue;
      const fl = b[s + 1], nl = b[s + 3], valid = e.seek(s + 8).u64(), c = e.seek(s + 20).u32(), size = e.u64(), tz = b[p + 23];
      let name = ''; for (let i = 2; i <= k && name.length < nl; i++) if (b[p + i * 32] === 0xc1) name += u16s(b.subarray(p + i * 32 + 2, p + i * 32 + 32)); name = name.slice(0, nl);
      let date = dosDate(dt, tm); if (date && tz & 128) date -= (tz << 25 >> 25) * 900000; p += k * 32; const flat = !!(fl & 2), dir = !!(at & 16);
      if (!nl || name.length !== nl || valid > size || size > n * cs || (dir && (!size || valid !== size || size % cs)) ||
          (size && (c < 2 || c >= n + 2 || (flat && size > (n + 2 - c) * cs)))) {
        more.Warning = 'Some entries have invalid lengths or clusters and were skipped.'; continue;
      }
      out.push(dir ? { name, date, key: c, list: () => list(directory(c, size, flat)) } : { name, date, size, get: () => {
        cap(size);
        const bytes = valid ? stream(c, valid, flat).get(0, valid) : new Uint8Array();
        if (valid === size) return bytes;
        const out = new Uint8Array(size); out.set(bytes); return out;
      } });
    } return out;
  };
  const items = spread(list(directory(root, 2 ** 28, false)), root);
  return { type: 'exFAT', label, items, more };
}

const nt = (lo: number, hi: number) => (hi * 2 ** 32 + lo) / 1e4 - 11644473600000;
interface Attr { type: number; name: string; flags: number; size: number; valid: number; unit: number; vcn: number; res?: Bytes; runs?: { at: number; n: number }[] }
export function ntfs(d: Dev): Vol {
  const b = d.r(0, 512); if (b.seek(3).str(8) !== 'NTFS    ') throw new Error('This is not an NTFS disk.'); const ss = b.seek(11).u16(), sp = b.u8(), cs = ss * (sp > 128 ? 2 ** (256 - sp) : sp), mft = b.seek(48).u64() * cs, rs = b.seek(64).i8(), rec = rs < 0 ? 2 ** -rs : rs * cs; if (!cs || cs > 2 ** 22 || rec < 256 || rec > 65536 || ![512, 1024, 2048, 4096].includes(ss)) throw new Error('This disk makes no sense.');
  const fix = (raw: Bytes, sig: string): Bytes | null => { if (ascii(raw, 0, 4) !== sig) return null; const o = raw.slice(), r = new Reader(o, true, 4), u = r.u16(), n = r.u16(); for (let i = 1; i < n; i++) { const e = i * 512 - 2; if (e + 2 > o.length || u + i * 2 + 2 > o.length) break; if (o[e] !== o[u] || o[e + 1] !== o[u + 1]) return null; o[e] = o[u + i * 2]; o[e + 1] = o[u + i * 2 + 1]; } return o; };
  const attrs = (o: Bytes, from: number): Attr[] => {
    const out: Attr[] = []; for (let p = from, g = 0; p + 24 <= o.length && g < 512; g++) {
      const r = new Reader(o, true, p), type = r.u32(), len = r.u32(); if (type === 0xffffffff || len < 24 || p + len > o.length) break; const non = r.u8(), nl = r.u8(), no = r.u16(), flags = r.u16(); r.skip(2); const a: Attr = { type, name: nl ? u16s(o.subarray(p + no, p + no + nl * 2)) : '', flags, size: 0, valid: 0, unit: 0, vcn: 0 };
      if (!non) { const n = r.u32(), at = r.u16(); if (p + at + n > o.length) break; a.size = a.valid = n; a.res = o.subarray(p + at, p + at + n); }
      else { a.vcn = r.u64(); r.skip(8); const ro = r.u16(); a.unit = r.u16(); r.skip(4); r.skip(8); a.size = r.u64(); a.valid = r.u64(); a.runs = []; let q = p + ro, lcn = 0; while (q < p + len && o[q]) { const h = o[q++], ln = h & 15, on = h >> 4; if (ln > 7 || on > 7 || q + ln + on > p + len) break; let n = 0, k = 0; for (let i = 0; i < ln; i++) n += o[q + i] * 2 ** (8 * i); q += ln; for (let i = 0; i < on; i++) k += o[q + i] * 2 ** (8 * i); if (on && o[q + on - 1] & 128) k -= 2 ** (8 * on); q += on; lcn += k; if (!(n > 0 && n < 2 ** 40)) break; a.runs.push({ at: on ? lcn * cs : -1, n: n * cs }); } }
      out.push(a); p += len; } return out; };
  const body = (parts: Attr[]): Dev | Bytes => { const a = parts[0]; if (a.res) return a.res; parts.sort((x, y) => x.vcn - y.vcn); return new Runs(d, parts.flatMap(x => x.runs!)); };
  const load = (parts: Attr[]): Bytes => {
    const a = parts[0], x = body(parts); if (!(x instanceof Dev)) return x; const size = cap(a.size); if (a.flags & 0x4000) throw new Error('This file is locked to the Windows account that made it.'); const o = new Uint8Array(size);
    if (!(a.flags & 0xff) || !a.unit) { const n = Math.min(a.valid, size); if (x.size < n) throw new Error(GONE); if (n) o.set(x.get(0, n)); return o; }
    const unit = cs * 2 ** Math.min(a.unit, 8), R = (x as Runs).runs; let k = 0; for (let p = 0; p < size; p += unit) { const m = Math.min(unit, size - p); while (k < R.length && R[k].from + R[k].n <= p) k++; let have = 0; for (let j = k; j < R.length && R[j].from < p + unit; j++) if (R[j].at >= 0) have += Math.min(p + unit, R[j].from + R[j].n) - Math.max(p, R[j].from); if (!have) continue; if (have >= unit) o.set(x.get(p, m), p); else o.set(lznt1(x.get(p, have), m), p); } return o; };
  const m0 = fix(d.get(mft, rec), 'FILE'); if (!m0) throw new Error(GONE); const first = attrs(m0, new Reader(m0, true, 20).u16()).filter(a => a.type === 0x80 && !a.name); if (!first.length) throw new Error(GONE);
  let M = new Runs(d, first[0].runs ?? []); const record = (i: number) => { try { return fix(M.get(i * rec, rec), 'FILE'); } catch { return null; } };
  const full = (o: Bytes): Attr[] => { const l = attrs(o, new Reader(o, true, 20).u16()), al = l.find(a => a.type === 0x20); if (!al) return l; let lb: Bytes; try { lb = al.res ?? new Runs(d, al.runs!).get(0, cap(Math.min(al.size, 2 ** 20))); } catch { return l; } const me = new Reader(o, true, 44).u32(), seen = new Set([me]); for (let p = 0; p + 26 <= lb.length;) { const r = new Reader(lb, true, p + 4), n = r.u16(); r.seek(p + 16); const ref = r.u32(); if (n < 26) break; p += n; if (seen.has(ref)) continue; seen.add(ref); const e = record(ref); if (e) l.push(...attrs(e, new Reader(e, true, 20).u16())); } return l; };
  { const all = full(m0).filter(a => a.type === 0x80 && !a.name && a.runs); if (all.length > 1) M = new Runs(d, all.sort((a, z) => a.vcn - z.vcn).flatMap(a => a.runs!)); }
  // The table of files names each one's folder, so one pass over it gives the whole tree.
  const size = Math.min(first[0].size, M.size), under = new Map<number, Kid[]>(); let label = '';
  for (let i = 0; i < Math.min(size / rec, 2e6); i++) {
    const o = record(i); if (!o) continue; const h = new Reader(o, true, 22); const fl = h.u16(), base = h.seek(32).u32(); if (!(fl & 1) || base) continue; let l: Attr[]; try { l = full(o); } catch { continue; }
    if (i === 3) { const v = l.find(a => a.type === 0x60)?.res; if (v) label = u16s(v); } if (i < 24 && i !== 5) continue; const dir = !!(fl & 2), streams = new Map<string, Attr[]>(); for (const a of l) if (a.type === 0x80) { const k = streams.get(a.name); if (k) k.push(a); else streams.set(a.name, [a]); }
    const main = streams.get('')?.sort((a, z) => a.vcn - z.vcn), rp = l.find(a => a.type === 0xc0)?.res; let link: string | undefined, odd = ''; if (rp && rp.length > 8) { const r = new Reader(rp), t = r.u32(); if (t === 0xa000000c || t === 0xa0000003) { r.seek(8); r.skip(4); const po = r.u16(), pl = r.u16(), q = (t === 0xa000000c ? 20 : 16) + po; link = u16s(rp.subarray(q, q + pl)).replace(/\\/g, '/'); } else if (t === 0x80000017) odd = 'This file is packed in the Windows way for system files, which cannot be opened yet.'; else if ((t & 0xffff0fff) >>> 0 === 0x9000001a) odd = 'This file is kept online, not on this disk.'; }
    if (!dir && link === undefined && main?.[0].res && main[0].res.length > 8 && ascii(main[0].res, 0, 8) === 'IntxLNK\x01') link = u16s(main[0].res.subarray(8)); const seen = new Set<string>(), all = l.filter(a => a.type === 0x30 && a.res && a.res.length >= 66); for (const a of all) { const v = a.res!, r = new Reader(v), up = r.u32(), hi = r.u16(), nl = v[64], sp = v[65]; if (sp === 2 && all.some(x => x !== a && x.res![65] !== 2 && new Reader(x.res!).u32() === up)) continue; const name = u16s(v.subarray(66, 66 + nl * 2)), key = up + '/' + name; if (hi || seen.has(key) || i === 5) continue; seen.add(key); r.seek(16); const date = nt(r.u32(), r.u32()); let kids = under.get(up); if (!kids) under.set(up, kids = []);
      kids.push(dir && link === undefined ? { name, date, key: i, list: () => under.get(i) ?? [] } : { name, date, link, size: main?.[0].size ?? 0, get: () => { if (odd) throw new Error(odd); return main ? load(main) : new Uint8Array(); } });
      if (!dir) for (const [k, s] of streams) if (k && k !== 'Zone.Identifier' && !/^(WofCompressedData|ms-properties|\$|com\.|AFP_|SmartScreen)/i.test(k)) kids.push({ name: `${name}:${k}`, date, size: s[0].size, get: () => load(s) }); }
  }
  return { type: 'NTFS', label: nul(label), items: spread(under.get(5) ?? [], 5) };
}
