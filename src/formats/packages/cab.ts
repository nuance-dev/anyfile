// Microsoft cabinets, as found loose and inside installers.
import type { Bytes } from '../../core/types.ts';
import { Reader } from '../../core/bytes.ts';
import { Vol } from './vol.ts';

const bad = () => new Error('The packed data is damaged.');
/** Canonical codes, looked up bit by bit from a full table for the short ones. */
function codes(len: Uint8Array) { const count = new Uint16Array(18), first = new Uint32Array(18), start = new Uint16Array(18), sym = new Uint16Array(len.length); for (const l of len) if (l) count[l]++; let c = 0, s = 0; for (let l = 1; l < 18; l++) { first[l] = c; start[l] = s; c = c + count[l] << 1; s += count[l]; } const at = start.slice(); len.forEach((l, i) => { if (l) sym[at[l]++] = i; }); return { count, first, start, sym, any: s > 0 }; }
type Codes = ReturnType<typeof codes>;

class Lzx {
  private win: Uint8Array; private mask: number; private w = 0; private slots: number; private main: Uint8Array; private len = new Uint8Array(249); private mt!: Codes; private lt!: Codes; private at!: Codes; private r = [1, 1, 1]; private left = 0; private kind = 0; private odd = false; private began = false; private e8 = 0; private pos = 0; private b!: Bytes; private p = 0; private buf = 0; private have = 0;
  constructor(bits: number) { if (bits < 15 || bits > 21) throw bad(); this.win = new Uint8Array(1 << bits); this.mask = (1 << bits) - 1; this.slots = [30, 32, 34, 36, 38, 42, 50][bits - 15]; this.main = new Uint8Array(256 + this.slots * 8); }
  private fill() { this.buf = this.buf << 16 | (this.b[this.p] ?? 0) | (this.b[this.p + 1] ?? 0) << 8; this.p += 2; this.have += 16; if (this.p > this.b.length + 8) throw bad(); }
  private bits(n: number): number { if (n > 16) return this.bits(n - 16) * 65536 + this.bits(16); if (!n) return 0; if (this.have < n) this.fill(); this.have -= n; const v = this.buf >>> this.have & (1 << n) - 1; this.buf &= (1 << this.have) - 1; return v; }
  private sym(t: Codes) { let c = 0; for (let l = 1; l < 17; l++) { if (!this.have) this.fill(); this.have--; c = c << 1 | this.buf >>> this.have & 1; this.buf &= (1 << this.have) - 1; const d = c - t.first[l]; if (d < t.count[l]) return t.sym[t.start[l] + d]; } throw bad(); }
  private lens(a: Uint8Array, from: number, to: number) { const p = new Uint8Array(20); for (let i = 0; i < 20; i++) p[i] = this.bits(4); const t = codes(p); for (let i = from; i < to;) { const s = this.sym(t); if (s === 17 || s === 18) { let n = s === 17 ? this.bits(4) + 4 : this.bits(5) + 20; while (n-- && i < to) a[i++] = 0; } else if (s === 19) { let n = this.bits(1) + 4; const v = (a[i] - this.sym(t) + 17) % 17; while (n-- && i < to) a[i++] = v; } else a[i] = (a[i++] - s + 17) % 17; } }
  frame(b: Bytes, size: number): Uint8Array {
    this.b = b; this.p = this.buf = this.have = 0; const { win, mask, r } = this, begin = this.w; if (!this.began) { this.began = true; if (this.bits(1)) this.e8 = this.bits(32) | 0; } let n = 0;
    while (n < size) {
      if (!this.left) {
        if (this.odd) { this.p++; this.odd = false; } this.kind = this.bits(3); this.left = this.bits(24); if (this.kind === 1 || this.kind === 2) { if (this.kind === 2) { const a = new Uint8Array(8); for (let i = 0; i < 8; i++) a[i] = this.bits(3); this.at = codes(a); } this.lens(this.main, 0, 256); this.lens(this.main, 256, this.main.length); this.mt = codes(this.main); this.lens(this.len, 0, 249); this.lt = codes(this.len); }
        else if (this.kind === 3) { if (!this.have) this.p += 2; else if (this.have >= 16) this.p -= 2; this.have = this.buf = 0; for (let i = 0; i < 3; i++) { r[i] = (b[this.p] | b[this.p + 1] << 8 | b[this.p + 2] << 16 | b[this.p + 3] << 24) >>> 0; this.p += 4; } this.odd = !!(this.left & 1); } else throw bad(); if (!this.left) continue;
      }
      let k = Math.min(this.left, size - n); this.left -= k; n += k;
      if (this.kind === 3) { if (this.p + k > b.length) throw bad(); while (k--) { win[this.w] = b[this.p++]; this.w = this.w + 1 & mask; } continue; }
      while (k > 0) {
        const s = this.sym(this.mt); if (s < 256) { win[this.w] = s; this.w = this.w + 1 & mask; k--; continue; } let l = s - 256 & 7; const slot = s - 256 >> 3; if (l === 7) l += this.sym(this.lt); l += 2; let d: number;
        if (slot === 0) d = r[0]; else if (slot === 1) { d = r[1]; r[1] = r[0]; r[0] = d; } else if (slot === 2) { d = r[2]; r[2] = r[0]; r[0] = d; }
        else { const x = slot < 4 ? 0 : slot < 36 ? (slot >> 1) - 1 : 17, base = slot < 4 ? slot : slot < 36 ? (2 | slot & 1) * 2 ** x : 262144 + (slot - 36) * 131072; d = base - 2 + (this.kind === 2 && x >= 3 ? this.bits(x - 3) * 8 + this.sym(this.at) : this.bits(x)); r[2] = r[1]; r[1] = r[0]; r[0] = d; }
        if (d > win.length || !d) throw bad(); k -= l; if (k < 0) { if (this.left + k < 0) throw bad(); this.left += k; n -= k; if (n > size) throw bad(); } let f = this.w - d & mask; while (l--) { win[this.w] = win[f]; f = f + 1 & mask; this.w = this.w + 1 & mask; }
      }
    }
    const out = new Uint8Array(size); for (let i = 0; i < size; i++) out[i] = win[begin + i & mask]; const pos = this.pos; this.pos += size;
    // Calls in machine code were stored as absolute addresses.
    if (this.e8 && pos < 0x40000000 && size > 10) { const v = new DataView(out.buffer); for (let i = 0; i < size - 10; i++) if (out[i] === 0xe8) { const c = pos + i, a = v.getInt32(i + 1, true); if (a >= -c && a < this.e8) v.setInt32(i + 1, a >= 0 ? a - c : a + this.e8, true); i += 4; } } return out;
  }
}

export async function cab(b: Bytes): Promise<{ vol: Vol; names: { name: string; at: number; size: number; folder: number }[] }> {
  const { inflateSync } = await import('fflate'), r = new Reader(b); if (r.str(4) !== 'MSCF') throw new Error('This is not the archive it claims to be.'); r.seek(16); const filesAt = r.u32(); r.seek(26); const nd = r.u16(), nf = r.u16(), flags = r.u16(); r.skip(4); let extra = 0, dx = 0; if (flags & 4) { extra = r.u16(); r.u8(); dx = r.u8(); r.skip(extra); extra = r.pos; } if (flags & 1) { r.cstr(); r.cstr(); } if (flags & 2) { r.cstr(); r.cstr(); }
  void extra; const fx = flags & 4 ? b[38] : 0, folders = Array.from({ length: nd }, () => { const f = { at: r.u32(), blocks: r.u16(), type: r.u16(), data: null as Uint8Array | null }; r.skip(fx); return f; });
  const open = (i: number) => {
    const f = folders[i]; if (!f) throw new Error('This file continues in another cabinet.'); if (f.data) return f.data; const parts: Uint8Array[] = [], kind = f.type & 15, z = kind === 3 ? new Lzx(f.type >> 8 & 31) : null; let n = 0, dict: Uint8Array | undefined; r.seek(f.at); if (kind > 3 || kind === 2) throw new Error('This cabinet is packed in a way that is not supported.');
    for (let k = 0; k < f.blocks; k++) { r.u32(); const c = r.u16(), u = r.u16(); r.skip(dx); const d = r.bytes(c); if (u > 32768) throw bad(); let o: Uint8Array; if (kind === 0) o = d as Uint8Array; else if (kind === 1) { o = inflateSync(d.subarray(2) as Uint8Array, { out: new Uint8Array(u), dictionary: dict }); dict = o; } else o = z!.frame(d, u); parts.push(o); n += o.length; if (n > 1.5e9) throw new Error('This file is too big to open from here.'); }
    const all = new Uint8Array(n); let o = 0; for (const x of parts) { all.set(x, o); o += x.length; } return f.data = all;
  };
  const vol = new Vol(), names: { name: string; at: number; size: number; folder: number }[] = []; r.seek(filesAt); for (let i = 0; i < nf; i++) { const size = r.u32(), at = r.u32(), folder = r.u16(), d = r.u16(), t = r.u16(), a = r.u16(), s = r.pos, raw = r.cstr(), name = (a & 0x80 ? raw : new TextDecoder('windows-1252').decode(b.subarray(s, r.pos - 1))).replace(/\\/g, '/'); names.push({ name, at, size, folder }); vol.add({ path: name, size, date: Date.UTC((d >> 9) + 1980, (d >> 5 & 15) - 1, d & 31, t >> 11, t >> 5 & 63, (t & 31) * 2), get: () => { const x = open(folder); if (at + size > x.length) throw bad(); return x.subarray(at, at + size); } }); }
  return { vol, names };
}
