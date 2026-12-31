// The small file system inside Altium documents (compound files).
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
export class Ole {
  private entries: { name: string; type: number; left: number; right: number; child: number; start: number; size: number }[] = []; private fat: Int32Array; private mini: Int32Array; private ss: number; private b: Bytes; private small: Bytes = new Uint8Array(); readonly files = new Map<string, () => Uint8Array>();
  constructor(b: Bytes) {
    this.b = b; const r = new Reader(b); if (r.u32() !== 0xe011cfd0) throw new Error('This is not a compound file.'); r.seek(30); this.ss = 1 << r.u16(); if (this.ss !== 512 && this.ss !== 4096) throw new Error('This file is damaged.'); r.seek(44); const nf = r.u32(), dir = r.u32(); r.seek(60); const mf = r.u32(), nm = r.u32(); let df = r.u32(); const heads: number[] = []; r.seek(76); for (let i = 0; i < 109; i++) heads.push(r.i32());
    const most = Math.ceil(b.length / this.ss) + 1, per = this.ss / 4; for (let k = 0; df < 0xfffffffa && k < most; k++) { r.seek((df + 1) * this.ss); if (r.left < this.ss) break; for (let i = 0; i < per - 1; i++) heads.push(r.i32()); df = r.u32(); }
    const list = heads.filter(h => h >= 0).slice(0, Math.min(nf, most)); this.fat = new Int32Array(list.length * per).fill(-1); list.forEach((s, i) => { const at = (s + 1) * this.ss; for (let k = 0; k < per && at + k * 4 + 4 <= b.length; k++) this.fat[i * per + k] = r.v.getInt32(at + k * 4, true); });
    const d = this.chain(dir, Infinity), dr = new Reader(d); for (let i = 0; i + 128 <= d.length; i += 128) { dr.seek(i + 64); const n = dr.u16(), type = dr.u8(); dr.skip(1); const left = dr.i32(), right = dr.i32(), child = dr.i32(); dr.seek(i + 116); const start = dr.i32(), size = dr.u32(); this.entries.push({ name: new TextDecoder('utf-16le').decode(d.subarray(i, i + Math.max(0, Math.min(64, n) - 2))), type, left, right, child, start, size }); }
    if (!this.entries.length) throw new Error('This file is damaged.'); const m = nm ? this.chain(mf, Infinity) : new Uint8Array(); this.mini = new Int32Array(m.length >> 2); const mv = new DataView(m.buffer, m.byteOffset, m.byteLength); for (let i = 0; i < this.mini.length; i++) this.mini[i] = mv.getInt32(i * 4, true); this.small = this.chain(this.entries[0].start, this.entries[0].size);
    const seen = new Set<number>(), walk = (first: number, path: string) => { const todo = [first]; while (todo.length) { const i = todo.pop()!, e = this.entries[i]; if (!e || i < 0 || seen.has(i)) continue; seen.add(i); todo.push(e.left, e.right); if (e.type === 2) this.files.set(path + e.name, () => this.read(e.start, e.size)); else if (e.type === 1 && path.length < 2000) walk(e.child, path + e.name + '/'); } }; walk(this.entries[0].child, '');
  }
  private chain(s: number, size: number): Uint8Array { const parts: Bytes[] = [], most = Math.ceil(this.b.length / this.ss) + 1; let n = 0; for (let k = 0; s >= 0 && k < most && n < size; k++) { const p = this.b.subarray((s + 1) * this.ss, (s + 2) * this.ss); parts.push(p); n += p.length; s = this.fat[s] ?? -1; } const out = new Uint8Array(Math.min(n, size)); let at = 0; for (const p of parts) { const q = p.subarray(0, out.length - at); out.set(q, at); at += q.length; } return out; }
  private read(s: number, size: number): Uint8Array { if (size >= 4096) return this.chain(s, size); size = Math.min(size, this.small.length); const out = new Uint8Array(size); let at = 0; for (let k = 0; s >= 0 && at < size && k <= this.mini.length; k++) { const p = this.small.subarray(s * 64, Math.min(s * 64 + 64, s * 64 + size - at)); out.set(p, at); at += 64; s = this.mini[s] ?? -1; } return out; }
  get(path: string) { return this.files.get(path)?.() ?? null; }
}
const latin = new TextDecoder('windows-1252'), utf8 = new TextDecoder();
export type Rec = Map<string, string>;
/** |NAME=value|NAME=value, with the UTF-8 twin winning. */
export function props(b: Bytes): Rec { let e = b.length; while (e && b[e - 1] === 0) e--; const s = latin.decode(b.subarray(0, e)), m: Rec = new Map(); for (const p of s.split('|')) { const i = p.indexOf('='); if (i < 0) continue; let k = p.slice(0, i).trim().toUpperCase(), v = p.slice(i + 1); const u = k.startsWith('%UTF8%'); if (u) { k = k.slice(6); v = utf8.decode(Uint8Array.from(v, c => back(c))); m.set(k, v); m.set('\0' + k, ''); } else if (!m.has('\0' + k)) m.set(k, v); } return m; }
const HIGH = new Map(Array.from({ length: 128 }, (_, i) => [latin.decode(Uint8Array.of(i + 128)), i + 128])); const back = (c: string) => HIGH.get(c) ?? c.charCodeAt(0) & 255;
export const N = (r: Rec, k: string, or = 0) => { const v = parseFloat(r.get(k) ?? ''); return Number.isFinite(v) ? v : or; };
export const T = (r: Rec, k: string) => /^T/.test(r.get(k) ?? '');
/** Windows colours are written backwards. */
export const bgr = (v: number) => '#' + [v & 255, v >> 8 & 255, v >> 16 & 255].map(x => x.toString(16).padStart(2, '0')).join('');
