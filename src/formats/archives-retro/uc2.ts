import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { bad, crc16, dosDate, dosName, gather, Huff, Out, slice, starts, UNKNOWN, until0 } from './kit.ts';

/** UltraCompressor II. Lists everything; files packed against the dictionary that ships only with the program stay closed. */
class Words {
  buf = 0; n = 0; pos = 0; b: Bytes; constructor(b: Bytes) { this.b = b; }
  bit() { if (!this.n) { if (this.pos > this.b.length + 8) bad(); this.buf = (this.b[this.pos] ?? 0) | (this.b[this.pos + 1] ?? 0) << 8; this.pos += 2; this.n = 16; } return this.buf >> --this.n & 1; }
  bits(k: number) { let v = 0; while (k--) v = v * 2 + this.bit(); return v; }
}
const TURN = ['0dcba987654321', '123456789abcd0', '213456789abcd0', '324156789abcd0', '435261789abcd0', '546372819abcd0', '65748392a1bcd0', '768594a3b2c1d0', '8796a5b4c3d201', '98a7b6c5d40321', 'a9b8c7d6054321', 'bac9d807654321', 'cbda0987654321', 'dc0ba987654321'].map(x => [...x].map(c => parseInt(c, 16)));
const START = ([[10, 9], [1, 7], [1, 9], [1, 7], [19, 9], [1, 7], [13, 8], [1, 7], [11, 8], [1, 7], [33, 8], [1, 7], [35, 8], [128, 10], [16, 6], [12, 7], [6, 8], [10, 9], [16, 10], [9, 4], [9, 5], [10, 6]] as const).flatMap(([n, v]) => Array<number>(n).fill(v));
const RUNS = [[9, 0x202, 1, 0x202, 18, 0x260, 128, 0x258], [0x280, 128, 0x258], [9, 0x202, 1, 0x202, 18, 0x338], [0x358]], LX = [...Array(8).fill(0), ...Array(8).fill(1), ...Array(8).fill(3), 6, 9, 11, 15], LB = LX.map((_, i) => 3 + LX.slice(0, i).reduce((a, x) => a + (1 << x), 0));
function unpack(b: Bytes, size: number, master?: Bytes) {
  const r = new Words(b), o = new Out(size + (master?.length ?? 0)); let prev = START; if (master) for (const v of master) o.put(v); const from = o.n;
  while (r.bit()) {
    let len = START;
    if (r.bit()) {
      const type = r.bits(2), t = new Huff(Array.from({ length: 15 }, () => r.bits(3))), want = 344 - 156 + (type & 1 ? 28 : 0) + (type & 2 ? 128 : 0), s: number[] = []; let v = 0; while (s.length < want) { const c = t.read(r); if (c === 14) { for (let k = t.read(r) + 5; k > 0; k--) s.push(v); } else s.push(v = c); }
      len = []; let k = 0; for (const x of RUNS[type]) for (let i = x & 511; i; i--) len.push(x & 512 ? TURN[prev[len.length]]?.[s[k++]] ?? 0 : 0);
    }
    prev = len; const c = new Huff(len.slice(0, 316)), l = new Huff(len.slice(316));
    for (;;) { const s = c.read(r); if (s < 256) { o.put(s); continue; } const g = s - 256, q = Math.floor(g / 15), d = (g % 15 + 1) * 16 ** q + r.bits(q * 4), n = l.read(r); if (d === 64001) break; const k = LB[n] + r.bits(LX[n]); if (o.n >= o.max) break; o.copy(d, k); }
    if (size < 1 << 26 && o.n >= o.max) break;
  }
  return o.done().slice(from);
}
export const uc2 = (b: Bytes) => gather(add => {
  const r = new Reader(b, true, 17), masters = new Map<number, { size: number; packed: number; up: number; off: number }>(), dirs = new Map<number, string>(); r.seek(r.u32()); const n = r.u32(); r.skip(6); const c = new Reader(unpack(n ? r.bytes(n) : b.subarray(r.pos), 1 << 26));
  const name = () => { const x = c.bytes(11), s = dosName(x.subarray(0, 8)).trimEnd(), e = dosName(x.subarray(8)).trimEnd(); return e ? `${s}.${e}` : s; }, tags = (was: string) => { for (let more = 1; more;) { const t = until0(c.bytes(16)), k = c.u32(); more = c.u8(); const d = c.bytes(k); if (starts(t, 'AIP:Win95 LongN')) was = dosName(until0(d)); } return was; };
  const known = (id: number, deep = 0): boolean => id === 1 || deep < 9 && masters.has(id) && known(masters.get(id)!.up, deep + 1), dict = (id: number): Bytes => { if (id === 1) return new Uint8Array(512); const m = masters.get(id)!; return unpack(slice(b, m.off, m.packed), m.size, dict(m.up)); };
  const found: Parameters<typeof add>[0][] = [], need: number[] = [];
  while (c.left) {
    const t = c.u8(); if (t === 4) break; if (t === 3) { const id = c.u32(); c.skip(12); const size = c.u16(); c.skip(2); const packed = c.u32(); c.skip(2); const up = c.u32(); c.skip(4); masters.set(id, { size, packed, up, off: c.u32() }); continue; } if (t !== 1 && t !== 2) bad();
    const up = c.u32(); c.skip(1); const date = dosDate(c.u32()); let nm = name(); c.skip(1); const tagged = c.u8();
    if (t === 1) { if (tagged) nm = tags(nm); const path = (dirs.get(up) ?? '') + nm; dirs.set(c.u32(), path + '/'); found.push({ path, dir: true, date }); need.push(-1); continue; }
    const size = c.u32(), crc = c.u16(), packed = c.u32(); c.skip(2); const id = c.u32(); c.skip(4); const off = c.u32(); if (tagged) nm = tags(nm);
    found.push({ path: (dirs.get(up) ?? '') + nm, size, date, get: () => { if (!known(id)) bad(UNKNOWN); const o = unpack(slice(b, off, packed), size, dict(id)); return crc16(o) === crc ? o : bad(); } }); need.push(id);
  }
  found.forEach((f, i) => { if (need[i] >= 0 && !known(need[i])) f.get = undefined; add(f); });
});
