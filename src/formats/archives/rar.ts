// RAR up to version 4: the list, and what version 2.9 and later packed. RAR 5 goes through libarchive.
import type { Bytes, Entry } from '../../core/types.ts';
import { crc32 } from './crc.ts';
import { type Arc, Locked, names, Shelf, tidy } from './arc.ts';
import { Grow, le16, le32 } from './out.ts';
import { Ppmd } from './ppmd.ts';

interface Item extends Entry { size: number; parts: Bytes[]; ver: number; method: number; solid: boolean; crc: number; order: number; whole: boolean }
export function rar4(vols: Bytes[]): Arc {
  const shelf = new Shelf<Item>(), all: Item[] = []; let note = '', cut = false, sealed = false, open: Item | null = null, cmt: Item | null = null, version = 0;
  for (const b of vols) {
    let p = 7; for (let n = 0; p + 7 <= b.length && n < 1e6; n++) {
      const type = b[p + 2], flags = le16(b, p + 3), size = le16(b, p + 5); if (type < 0x72 || type > 0x7b || size < 7) { cut = true; break; } if (type === 0x73 && flags & 0x80) { sealed = true; break; } if (type === 0x7b) break; let q = p + 7; let pack = flags & 0x8000 || type === 0x74 || type === 0x7a ? le32(b, q) : 0;
      if (type === 0x74 || type === 0x7a) {
        let un = le32(b, q + 4); const crc = le32(b, q + 9), t = le32(b, q + 13), ver = b[q + 17], method = b[q + 18], nl = le16(b, q + 19); q += 25; if (flags & 0x100) { pack += le32(b, q) * 2 ** 32; un += le32(b, q + 4) * 2 ** 32; q += 8; } const raw = b.subarray(q, q + nl), dir = (flags & 0xe0) === 0xe0 && type === 0x74; let path = tidy(label(raw, !!(flags & 0x200)).replace(/\\/g, '/')); if (dir) path = path.replace(/\/?$/, '/');
        const body = b.subarray(p + size, p + size + pack), d = t >>> 16, date = Date.UTC((d >> 9) + 1980, (d >> 5 & 15) - 1, d & 31, t >> 11 & 31, t >> 5 & 63, (t & 31) * 2); if (p + size + pack > b.length) cut = true; version = Math.max(version, ver);
        if (flags & 1 && open) { open.parts.push(body); open.crc = crc; } else { const it: Item = { path, size: un, dir: dir || undefined, date, encrypted: !!(flags & 4), parts: [body], ver, method, solid: !!(flags & 0x10), crc, order: 0, whole: !(flags & 1) }; if (type === 0x7a) { if (path === 'CMT') cmt = it; } else { it.order = all.length; all.push(it); shelf.add(it); open = it; } } if (!(flags & 2) && type === 0x74) open = null; else if (flags & 2) cut = b === vols[vols.length - 1] || cut;
      }
      p += size + pack;
    }
  }
  if (sealed) throw new Locked(); if (!all.length) throw new Error('damaged');
  const run = (it: Item, u: Unpack) => { let n = 0; for (const x of it.parts) n += x.length; const d = it.parts.length === 1 ? it.parts[0] : new Uint8Array(n); if (it.parts.length > 1) { n = 0; for (const x of it.parts) { (d as Uint8Array).set(x, n); n += x.length; } } if (it.method === 0x30) { u.plain(d.subarray(0, it.size)); return d.slice(0, it.size); } if (it.ver < 29) throw new Error('packed by a RAR from the nineties'); const r = u.file(d, it.size, it.solid); if ((crc32(r) ^ it.crc) !== 0) throw new Error('damaged'); return r; };
  if (cmt && !cmt.encrypted) try { note = names([run(cmt, new Unpack())])[0].trim(); } catch { /* old ways of writing comments */ }
  const kept = new Map<number, Uint8Array>(); let held = 0, u = new Unpack(), at = 0;
  return { files: shelf.list, note: note || undefined, cut, facts: { Packing: version && version < 29 ? `RAR ${version / 10}` : undefined }, read(path) {
    const it = shelf.get(path); if (it.encrypted) throw new Locked(); if (it.dir) throw new Error('a folder'); if (!it.whole) throw new Error('begins in another part'); const was = kept.get(it.order); if (was) return was;
    // In a solid archive each file leans on the ones before it.
    let from = it.order; while (from > 0 && all[from].solid) from--; if (at > from && at <= it.order) from = at; else u = new Unpack(); let r = new Uint8Array() as Uint8Array;
    for (let i = from; i <= it.order; i++) { const x = all[i]; if (x.dir || !x.size && i !== it.order) continue; r = run(x, u); at = i + 1; kept.set(i, r); held += r.length; for (const [k, v] of kept) { if (held < 2.56e8 || k === i) break; kept.delete(k); held -= v.length; } } return r;
  } };
}
/** Names carry their Unicode form packed behind the plain one. */
function label(b: Bytes, uni: boolean): string {
  const z = b.indexOf(0); if (!uni || z < 0) return names([(z < 0 ? b : b.subarray(0, z)) as Uint8Array])[0]; let p = z + 1, s = '', flags = 0, left = 0, n = 0; const hi = b[p++];
  while (p < b.length) { if (!left) { flags = b[p++]; left = 8; } left -= 2; const k = flags >> left & 3; if (p >= b.length) break; if (k === 0) { s += String.fromCharCode(b[p++]); n++; } else if (k === 1) { s += String.fromCharCode(b[p++] | hi << 8); n++; } else if (k === 2) { s += String.fromCharCode(b[p] | b[p + 1] << 8); p += 2; n++; } else { let l = b[p++]; if (l & 128) { const c = b[p++]; for (l = (l & 127) + 2; l && n < z; l--, n++) s += String.fromCharCode((b[n] + c & 255) | hi << 8); } else for (l += 2; l && n < z; l--, n++) s += String.fromCharCode(b[n]); } }
  return s;
}

const LB = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224], LX = LB.map((_, i) => i < 8 ? 0 : (i >> 2) - 1), OX = Array.from({ length: 60 }, (_, i) => i < 4 ? 0 : i < 36 ? (i >> 1) - 1 : i < 48 ? 16 : 18), OB: number[] = []; for (let i = 0, v = 0; i < 60; i++) { OB.push(v); v += 2 ** OX[i]; } const SB = [0, 4, 8, 16, 32, 64, 128, 192], SX = [2, 2, 3, 4, 5, 6, 6, 6], WIN = 1 << 22;
type Tree = { limit: Int32Array; base: Int32Array; sym: Uint16Array };
interface Filter { at: number; len: number; kind: string; r: number[] }
class Unpack {
  private b: Bytes = new Uint8Array(0); private p = 0; private acc = 0; private have = 0; private lens = new Uint8Array(404); private main!: Tree; private off!: Tree; private low!: Tree; private len!: Tree; private ppm: Ppmd | null = null; private text = false; private ready = false; private esc = 2; private old = [0, 0, 0, 0]; private lastLen = 0; private lastOff = 0; private lastLow = 0; private repeat = 0; private past: Uint8Array = new Uint8Array(0);
  private programs: { kind: string; len: number }[] = []; private lastProgram = 0;
  private bits(n: number): number { if (n > 16) return this.bits(n - 16) * 65536 + this.bits(16); while (this.have < n) { if (this.p > this.b.length + 8) throw new Error('cut short'); this.acc = (this.acc << 8 | (this.b[this.p++] ?? 0)) & 0xffffff; this.have += 8; } this.have -= n; return this.acc >> this.have & (1 << n) - 1; }
  private align() { this.p -= this.have >> 3; this.have = 0; }
  private tree(l: Uint8Array): Tree { const limit = new Int32Array(17).fill(-1), base = new Int32Array(17), sym = new Uint16Array(l.length); let code = 0, k = 0; for (let n = 1; n < 16; n++) { base[n] = k - code; for (let i = 0; i < l.length; i++) if (l[i] === n) { sym[k++] = i; code++; } limit[n] = code - 1; code <<= 1; } return { limit, base, sym }; }
  private sym(t: Tree): number { while (this.have < 15) { if (this.p > this.b.length + 8) throw new Error('cut short'); this.acc = (this.acc << 8 | (this.b[this.p++] ?? 0)) & 0xffffff; this.have += 8; } const { acc, have } = this; for (let l = 1; l < 16; l++) { const c = acc >> have - l & (1 << l) - 1; if (c <= t.limit[l]) { this.have = have - l; return t.sym[c + t.base[l]]; } } throw new Error('damaged'); }
  private tables() {
    this.align(); if (this.bits(1)) {
      const f = this.bits(7), mem = f & 32 ? this.bits(8) + 1 : 0; this.esc = f & 64 ? this.bits(8) : this.esc; if (f & 32) { let o = (f & 31) + 1; if (o > 16) o = 16 + (o - 16) * 3; const was = this.ppm?.esc ?? 0; this.ppm = new Ppmd(this.b, true, mem * 2 ** 20, o); this.ppm.esc = was; } if (!this.ppm) throw new Error('damaged'); if (f & 64) this.ppm.esc = this.esc; this.align(); this.ppm.feed(this.b, this.p); this.text = true; this.ready = false; return;
    }
    this.text = false; this.lastLow = this.repeat = 0; if (!this.bits(1)) this.lens.fill(0); const pre = new Uint8Array(20); for (let i = 0; i < 20;) { const v = this.bits(4); if (v === 15) { const z = this.bits(4); if (z) { i += z + 2; continue; } } pre[i++] = v; }
    const t = this.tree(pre), l = this.lens; for (let i = 0; i < 404;) { const s = this.sym(t); if (s < 16) { l[i] = l[i] + s & 15; i++; continue; } const n = s & 1 ? this.bits(7) + 11 : this.bits(3) + 3, v = s < 18 ? l[i - 1] ?? 0 : 0; for (let j = 0; j < n && i < 404; j++) l[i++] = v; }
    this.main = this.tree(l.subarray(0, 299)); this.off = this.tree(l.subarray(299, 359)); this.low = this.tree(l.subarray(359, 376)); this.len = this.tree(l.subarray(376, 404)); this.ready = true;
  }
  plain(d: Bytes) { this.keep(d); }
  private keep(d: Bytes) { if (d.length >= WIN) this.past = d.slice(d.length - WIN); else { const k = Math.min(this.past.length, WIN - d.length), t = new Uint8Array(k + d.length); t.set(this.past.subarray(this.past.length - k)); t.set(d, k); this.past = t; } }
  file(d: Bytes, size: number, solid: boolean): Uint8Array {
    this.b = d; this.p = this.have = this.acc = 0; if (!solid) { this.past = new Uint8Array(0); this.ready = false; this.text = false; this.ppm = null; this.esc = 2; this.lens.fill(0); this.old = [0, 0, 0, 0]; this.lastLen = this.lastOff = 0; this.programs = []; this.lastProgram = 0; }
    const out = new Grow(size + this.past.length), filters: Filter[] = []; out.add(this.past); const base = out.n, end = base + size; if (!this.ready) this.tables(); const old = this.old;
    const byte = () => { const c = this.ppm!.decode(); if (c < 0) throw new Error('damaged'); return c; };
    for (let guard = 0; ; guard++) {
      if (out.n > end + 1024) throw new Error('damaged'); if (out.n >= end && this.p >= d.length + 4) break;
      if (this.text) {
        const c = this.ppm!.decode(); if (c < 0) break; if (c !== this.esc) { out.put(c); continue; } const k = byte();
        if (k === 0) { this.p = this.ppm!.pos; this.have = 0; this.tables(); } else if (k === 2) break; else if (k === 3) filters.push(this.filter(byte, out.n - base)); else if (k === 4) { let o = 0; for (let i = 0; i < 3; i++) o = o * 256 + byte(); const n = byte(); out.copy(o + 2, n + 32); } else if (k === 5) out.copy(1, byte() + 4); else out.put(c); continue;
      }
      const s = this.sym(this.main); if (s < 256) { out.put(s); continue; }
      if (s === 256) { if (this.bits(1)) { this.tables(); continue; } this.ready = !this.bits(1); break; }
      if (s === 257) { const f = this.filter(() => this.bits(8), out.n - base); filters.push(f); continue; }
      let o: number, n: number;
      if (s === 258) { if (!this.lastLen) continue; o = this.lastOff; n = this.lastLen; }
      else if (s < 263) { const i = s - 259; o = old[i]; const l = this.sym(this.len); n = LB[l] + 2 + this.bits(LX[l]); old.splice(i, 1); old.unshift(o); }
      else if (s < 271) { o = SB[s - 263] + 1 + this.bits(SX[s - 263]); n = 2; old.pop(); old.unshift(o); }
      else { n = LB[s - 271] + 3 + this.bits(LX[s - 271]); const k = this.sym(this.off); o = OB[k] + 1; if (k > 9) { if (OX[k] > 4) o += this.bits(OX[k] - 4) * 16; if (this.repeat) { this.repeat--; o += this.lastLow; } else { const v = this.sym(this.low); if (v === 16) { this.repeat = 15; o += this.lastLow; } else { o += v; this.lastLow = v; } } } else o += this.bits(OX[k]); if (o >= 0x40000) n++; if (o >= 0x2000) n++; old.pop(); old.unshift(o); }
      this.lastOff = o; this.lastLen = n; out.copy(o, n);
    }
    const raw = out.b.subarray(base, Math.min(out.n, end)), r = raw.slice(); this.keep(out.b.subarray(base, out.n)); for (const f of filters) if (f.at + f.len <= r.length) apply(r, f); return r;
  }
  /** Small programs that undo a filter. Only the ones RAR itself writes are known, by the sum of their code. */
  private filter(next: () => number, at: number): Filter {
    const f = next(); let n = (f & 7) + 1; if (n === 7) n = next() + 7; else if (n === 8) n = next() * 256 + next(); const c = Uint8Array.from({ length: n }, next); let bit = 0;
    const bits = (k: number) => { let v = 0; while (k--) { v = v * 2 + ((c[bit >> 3] ?? 0) >> 7 - (bit & 7) & 1); bit++; } return v; }, num = () => { const k = bits(2); if (!k) return bits(4); if (k === 1) { const v = bits(8); return v >= 16 ? v : (0xffffff00 | v << 4 | bits(4)) >>> 0; } return bits(k === 2 ? 16 : 32); };
    let i = this.lastProgram; if (f & 128) { i = num(); if (!i) this.programs = []; else i--; if (i > this.programs.length) throw new Error('damaged'); this.lastProgram = i; } let start = num() + at; if (f & 64) start += 258; let g = this.programs[i]; const len = f & 32 ? num() : g?.len ?? 0, r = [0, 0, 0, 0, len, 0, 0]; if (f & 16) { const m = bits(7); for (let k = 0; k < 7; k++) if (m >> k & 1) r[k] = num(); }
    if (!g) { const l = num(); if (!l || l > 65536) throw new Error('damaged'); const code = Uint8Array.from({ length: l }, () => bits(8)); g = { kind: ({ '1d0e06077d': 'delta', '35ad576887': 'e8', '393cd7e57e': 'e9', '951c2c5dc8': 'rgb', 'd8bc85e701': 'audio' } as Record<string, string>)[l.toString(16) + (crc32(code) >>> 0).toString(16).padStart(8, '0')] ?? '', len }; this.programs.push(g); } g.len = len; if (!g.kind) throw new Error('packed in a way that is not known here'); return { at: start, len: r[4], kind: g.kind, r };
  }
}
function apply(all: Uint8Array, f: Filter) {
  const b = all.subarray(f.at, f.at + f.len), n = b.length, src = b.slice(), ch = f.r[0]; let p = 0;
  if (f.kind === 'e8' || f.kind === 'e9') { for (let i = 0; i + 5 <= n; i++) if (b[i] === 0xe8 || f.kind === 'e9' && b[i] === 0xe9) { const cur = f.at + i + 1, v = le32(b, i + 1) | 0; let w = v; if (v < 0 && cur + v >= 0) w = v + 0x1000000; else if (v >= 0 && v < 0x1000000) w = v - cur; b[i + 1] = w; b[i + 2] = w >> 8; b[i + 3] = w >> 16; b[i + 4] = w >> 24; i += 4; } return; }
  if (f.kind === 'rgb') { const back = ch; for (let c = 0; c < 3; c++) { let v = 0; for (let j = c; j < n; j += 3) { const q = j - back; if (q >= 0) { const up = b[q + 3 - 0] ?? 0, left = b[q], d1 = Math.abs(up - left), d2 = Math.abs(v - left), d3 = Math.abs(up - left + v - left); if (d1 > d2 || d1 > d3) v = d2 <= d3 ? up : left; } v = v - src[p++] & 255; b[j] = v; } } for (let i = f.r[1]; i < n - 2; i += 3) { b[i] += b[i + 1]; b[i + 2] += b[i + 1]; } return; }
  if (ch < 1 || ch > 1024) throw new Error('damaged'); if (f.kind === 'delta') { for (let c = 0; c < ch; c++) { let v = 0; for (let j = c; j < n; j += ch) b[j] = v = v - src[p++] & 255; } return; }
  for (let c = 0; c < ch; c++) {
    const w = [0, 0, 0], d = [0, 0, 0], e = new Float64Array(7); let last = 0, lastD = 0, k = 0;
    for (let j = c; j < n; j += ch) { const x = src[p++] << 24 >> 24; d[2] = d[1]; d[1] = lastD - d[0]; d[0] = lastD; const guess = 8 * last + w[0] * d[0] + w[1] * d[1] + w[2] * d[2] >> 3 & 255, v = guess - x & 255, y = x * 8; e[0] += Math.abs(y); for (let i = 0; i < 3; i++) { e[1 + i * 2] += Math.abs(y - d[i]); e[2 + i * 2] += Math.abs(y + d[i]); } lastD = v - last << 24 >> 24; b[j] = last = v; if (!(k++ & 31)) { let m = 0; for (let i = 1; i < 7; i++) if (e[i] < e[m]) m = i; e.fill(0); if (m) { const i = m - 1 >> 1; if (m & 1) { if (w[i] >= -16) w[i]--; } else if (w[i] < 16) w[i]++; } } }
  }
}
