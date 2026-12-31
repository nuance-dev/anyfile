import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { ascii } from '../../core/bytes.ts';
import { cap, Dev, GONE, nul, Runs, spread, u16s, type Kid, type Vol } from './dev.ts';
import { zlib } from './unpack.ts';

const utf = new TextDecoder(), B = 2048;
/** ISO 9660 with its long names: Rock Ridge from Unix, Joliet from Windows. start is the first sector of the session. */
export function iso(d: Dev, start = 0): Vol {
  let pvd: Reader | null = null, svd: Reader | null = null, boot = 0;
  for (let i = 16; i < 80; i++) { const r = d.r((start + i) * B, B), t = r.u8(); if (r.str(5) !== 'CD001') { if (i === 16) throw new Error('This is not a CD.'); break; } if (t === 1) pvd ??= r; if (t === 2) { const e = ascii(r.b, 88, 3); if (e === '%/@' || e === '%/C' || e === '%/E') svd ??= r; } if (t === 0 && ascii(r.b, 7, 23) === 'EL TORITO SPECIFICATION') boot = r.seek(71).u32(); if (t === 255) break; }
  if (!pvd) throw new Error('This is not a CD.'); const bs = pvd.seek(128).u16() || B; if (bs < 512 || bs > 32768) throw new Error('This CD makes no sense.');
  let skip = 0, ridge = false; { const at = pvd.seek(158).u32(), e = d.r(at * bs, Math.min(255, B)), l = e.b[0]; const nl = e.b[32], q = 33 + nl + (nl & 1 ? 0 : 1); if (l > q + 7 && ascii(e.b, q, 2) === 'SP') skip = e.b[q + 6]; for (const x of susp(d, e.b.subarray(q + 0, l), bs, 0)) if (x.id === 'SP' || x.id === 'RR' || x.id === 'ER' || x.id === 'PX') ridge = true; }
  if (!ridge) { const e = list(pvd.seek(158).u32(), pvd.seek(166).u32(), false, true); ridge = e.some(k => k.rr); } const joliet = !ridge && !!svd, top = joliet ? svd! : pvd;
  function list(at: number, len: number, jo: boolean, probe = false): (Kid & { rr?: boolean })[] {
    const out: (Kid & { rr?: boolean })[] = [], b = d.some(at * bs, Math.min(cap(len), 2 ** 26)); let part: { at: number; n: number }[] = [];
    for (let p = 0; p < b.length;) {
      const l = b[p]; if (l < 34) { p = (Math.floor(p / B) + 1) * B; continue; } if (p + l > b.length) break; const r = new Reader(b, true, p + 2), xa = b[p + 1], lba = r.u32() + xa; r.skip(4); const size = r.u32(); r.skip(4); const [Y, M, D, h, mi, s, tz] = r.bytes(7), fl = r.u8(); r.skip(6); const nl = r.u8(), nb = b.subarray(p + 33, p + 33 + nl), su = b.subarray(p + 33 + nl + (nl & 1 ? 0 : 1) + skip, p + l); p += l; if (nl === 1 && nb[0] < 2) continue;
      let name = jo ? u16s(nb, false) : ascii(nb), link: string | undefined, dir = !!(fl & 2), go = lba, rr = false, zf = 0, alt = '', sl = '', slCut = false; name = name.replace(/;\d*$/, ''); if (!jo && !ridge && name.endsWith('.')) name = name.slice(0, -1); let date = Y || M ? Date.UTC(1900 + Y, M - 1, D, h, mi, s) - (tz << 24 >> 24) * 900000 : undefined, gone = false;
      if (!jo && (ridge || probe)) for (const x of susp(d, su, bs, 0)) {
        if (x.id === 'NM') { rr = true; if (!(x.b[0] & 6)) alt += utf.decode(x.b.subarray(1)); } else if (x.id === 'PX') { rr = true; const m = new Reader(x.b).u32() & 0xf000; if (m === 0xa000) link = ''; }
        else if (x.id === 'SL') for (let q = 1; q + 2 <= x.b.length;) { const f = x.b[q], n = x.b[q + 1], t = f & 2 ? '.' : f & 4 ? '..' : f & 8 ? '' : utf.decode(x.b.subarray(q + 2, q + 2 + n)); sl += t; slCut = !!(f & 1); if (!slCut) sl += '/'; q += 2 + n; }
        else if (x.id === 'TF' && x.b[0] & 2 && !(x.b[0] & 128)) { const q = 1 + (x.b[0] & 1 ? 7 : 0), t = x.b; if (t[q]) date = Date.UTC(1900 + t[q], t[q + 1] - 1, t[q + 2], t[q + 3], t[q + 4], t[q + 5]) - (t[q + 6] << 24 >> 24) * 900000; }
        else if (x.id === 'CL') { go = new Reader(x.b).u32(); dir = true; } else if (x.id === 'RE') gone = true; else if (x.id === 'ZF' && ascii(x.b, 0, 2) === 'pz') zf = new Reader(x.b, true, 4).u32();
      }
      if (gone) continue; if (alt) name = alt; if (link !== undefined) link = sl.replace(/(.)\/$/, '$1'); part.push({ at: lba * bs, n: size }); if (fl & 128 && !dir) continue; const runs = part; part = []; const total = runs.reduce((a, x) => a + x.n, 0), film = !dir && link === undefined && total ? d.film?.(lba * bs, total) : null; if (film) { out.push({ name, date, rr, size: film.size, get: () => film.get() }); continue; } const all = (): Bytes => { const v = runs.length === 1 ? d.get(runs[0].at, cap(total)) : new Runs(d, runs).get(0, cap(total)); return zf ? unz(v, zf) : v; };
      out.push({ name, date, link, rr, size: zf || total, key: dir ? go : undefined, get: dir ? undefined : all, list: dir ? () => { let n = total; if (go !== lba) n = d.r(go * bs + 10, 4).u32(); return list(go, n, jo); } : undefined });
    }
    return out;
  }
  const at = top.seek(158).u32(), kids: Kid[] = list(at, top.seek(166).u32(), joliet);
  if (boot) try { const c = d.r(boot * B, 64), kind = c.seek(33).u8() & 15, lba = c.seek(40).u32(), n = [0, 1228800, 1474560, 2949120][kind]; if (c.b[0] === 1 && c.b[32] === 0x88 && n) kids.push({ name: 'Boot floppy.img', size: n, get: () => d.get(lba * B, n) }); } catch { /* a damaged start-up record */ }
  const label = joliet ? nul(u16s(svd!.b.subarray(40, 72), false)) : nul(ascii(pvd.b, 40, 32)); return { type: joliet ? 'Joliet' : ridge ? 'Rock Ridge' : 'ISO 9660', label, items: spread(kids, at) };
}
/** Notes hung on a file's record. They may go on in another sector. */
function susp(d: Dev, b: Bytes, bs: number, deep: number): { id: string; b: Bytes }[] {
  const out: { id: string; b: Bytes }[] = []; let ce: number[] | null = null; for (let p = 0; p + 4 <= b.length;) { const l = b[p + 2]; if (l < 4 || p + l > b.length || b[p] < 65 || b[p] > 90) break; const id = ascii(b, p, 2), v = b.subarray(p + 4, p + l); if (id === 'ST') break; if (id === 'CE' && v.length >= 24) { const r = new Reader(v), a = r.u32(); r.skip(4); const o = r.u32(); r.skip(4); ce = [a, o, r.u32()]; } else out.push({ id, b: v }); p += l; }
  if (ce && deep < 8) try { out.push(...susp(d, d.get(ce[0] * bs + ce[1], Math.min(ce[2], 32768)), bs, deep + 1)); } catch { /* the rest is lost */ } return out;
}
function unz(b: Bytes, size: number): Bytes { const r = new Reader(b, true, 8), n = cap(r.u32()), h = r.u8() * 4, bs = 2 ** r.u8(), out = new Uint8Array(Math.min(n, size)); for (let i = 0; i * bs < out.length; i++) { const a = r.seek(h + i * 4).u32(), z = r.u32(); if (z > a) out.set(zlib(b.subarray(a, z), Math.min(bs, out.length - i * bs)), i * bs); } return out; }

const cs0 = (b: Bytes) => b[0] === 16 ? u16s(b.subarray(1), false) : ascii(b, 1), dstr = (b: Bytes) => { const n = b[b.length - 1]; return n > 1 && n < b.length ? cs0(b.subarray(0, n)).replace(/\0/g, '').trim() : ''; };
const when = (r: Reader) => { const t = r.u16(), y = r.i16(), a = r.bytes(5); r.skip(3); let z = t & 0xfff; if (z & 0x800) z -= 0x1000; return Date.UTC(y, a[0] - 1, a[1], a[2], a[3], a[4]) - (z === -2047 ? 0 : z * 60000); };
/** UDF, on DVDs, Blu-rays and some memory cards. */
export function udf(d: Dev): Vol {
  let S = 0, av: Reader | null = null; for (const s of [2048, 512, 4096]) for (const p of [256, Math.floor(d.size / s) - 1, Math.floor(d.size / s) - 257, 512]) { if (av || p < 1 || (p + 1) * s > d.size) continue; const r = d.r(p * s, 512); if (r.u16() === 2 && r.seek(12).u32() === p) { av = r; S = s; } } if (!av) throw new Error('This is not a UDF disc.');
  const parts = new Map<number, { at: number; n: number }>(); let lvd: Reader | null = null, label = '';
  for (const o of [16, 24]) { let n = Math.floor(av.seek(o).u32() / S), p = av.u32(); if (lvd) break; for (let i = 0, g = 0; i < Math.min(n, 512) && g < 2048; i++, g++, p++) { let r: Reader; try { r = d.r(p * S, S); } catch { break; } const t = r.u16(); if (t === 8 || !t) break; if (t === 3) { n = Math.floor(r.seek(20).u32() / S); p = r.u32() - 1; i = -1; } if (t === 5) { r.seek(22); const k = r.u16(); r.seek(188); const at = r.u32(); parts.set(k, { at, n: r.u32() }); } if (t === 6) lvd = r; if (t === 1) label ||= dstr(r.b.subarray(24, 56)); } }
  if (!lvd) throw new Error(GONE); label = dstr(lvd.b.subarray(84, 212)) || label; if (lvd.seek(212).u32() !== S) throw new Error('This disc makes no sense.'); const maps: Dev[] = []; const late: (() => void)[] = []; lvd.seek(268);
  for (let k = 0, n = Math.min(lvd.u32(), 8), q = 440; k < n; k++) { const t = lvd.b[q], l = lvd.b[q + 1]; if (l < 6) break; const r = new Reader(lvd.b, true, q); if (t === 1) { const p = parts.get(r.seek(q + 4).u16()); if (!p) throw new Error(GONE); maps.push(d.part(p.at * S, Math.min(p.n * S, d.size - p.at * S))); }
    else { const id = ascii(lvd.b, q + 5, 23), num = r.seek(q + 38).u16(), base = parts.get(num); if (!base) throw new Error(GONE); const phys = d.part(base.at * S, Math.min(base.n * S, d.size - base.at * S)), me = maps.length; maps.push(phys);
      if (id.startsWith('*UDF Metadata')) { const main = r.seek(q + 40).u32(), mirror = r.u32(); late.push(() => { try { maps[me] = node(phys, main, () => phys).dev; } catch { maps[me] = node(phys, mirror, () => phys).dev; } }); }
      else if (id.startsWith('*UDF Virtual')) late.push(() => { const f = node(phys, Math.floor(d.size / S) - 1 - base.at, () => phys), b = f.dev.get(0, cap(f.size)), v2 = f.type === 248, h = v2 ? new Reader(b).u16() : 0, v = new Reader(b), n = v2 ? (b.length - h) / 4 : (b.length - 36) / 4; maps[me] = new Runs(phys, Array.from({ length: Math.floor(n) }, (_, i) => { const a = v.seek(h + i * 4).u32(); return { at: a === 0xffffffff ? -1 : a * S, n: S }; })); }); }
    q += l; }
  /** A file entry: where its bytes are. */
  function node(v: Dev, block: number, ref: (n: number) => Dev): { size: number; dev: Dev; type: number; date: number } {
    const r = v.r(block * S, S), t = r.u16(); if (t !== 261 && t !== 266) throw new Error(GONE); const type = r.seek(27).u8(), fl = r.seek(34).u16() & 7, size = r.seek(56).u64(), x = t === 266, date = when(r.seek(x ? 92 : 84)), el = r.seek(x ? 208 : 168).u32(), al = r.u32(), at = (x ? 216 : 176) + el; if (at + al > S) throw new Error(GONE);
    if (fl === 3) return { size, type, date, dev: v.part(block * S + at, al) }; const runs: { at: number; n: number; d?: Dev }[] = []; let a: Reader = new Reader(r.b.subarray(at, at + al)); const w = fl === 0 ? 8 : fl === 1 ? 16 : 20;
    for (let g = 0; a.left >= w && g < 1e6; g++) { let n = a.u32(); const k = n >>> 30; n &= 0x3fffffff; if (w === 20) a.skip(8); const p = a.u32(), on = w === 8 ? v : ref(a.u16()); if (w !== 8) a.skip(6); if (!n) break; if (k === 3) { const c = on.r(p * S, S); if (c.u16() !== 258) break; const m = c.seek(20).u32(); a = new Reader(c.b.subarray(24, 24 + m)); continue; } runs.push({ at: k ? -1 : p * S, n, d: on }); } return { size, type, date, dev: new Runs(v, runs, size) };
  }
  const ref = (n: number) => maps[n] ?? maps[0]; for (const f of late) f();
  const fb = lvd.seek(252).u32(), F = ref(lvd.u16()).r(fb * S, 512); if (F.u16() !== 256) throw new Error(GONE); F.seek(404); const rb = F.u32(), rp = F.u16();
  const kids = (p: number, b: number): Kid[] => { const f = node(ref(p), b, ref), all = f.dev.get(0, cap(f.size)), out: Kid[] = []; for (let q = 0; q + 38 <= all.length;) { const r = new Reader(all, true, q); if (r.u16() !== 257) break; const ch = r.seek(q + 18).u8(), nl = r.u8(); r.skip(4); const cb = r.u32(), cp = r.u16(); r.seek(q + 36); const iu = r.u16(), n0 = q + 38 + iu, nb = all.subarray(n0, n0 + nl); q = q + (38 + iu + nl + 3 & ~3); if (ch & 12 || !nl) continue; const name = cs0(nb); let e: ReturnType<typeof node>; try { e = node(ref(cp), cb, ref); } catch { continue; } out.push(ch & 2 ? { name, date: e.date, key: `${cp}:${cb}`, list: () => kids(cp, cb) } : { name, date: e.date, size: e.size, get: () => e.dev.get(0, cap(e.size)) }); } return out; };
  return { type: 'UDF', label, items: spread(kids(rp, rb), `${rp}:${rb}`) };
}
