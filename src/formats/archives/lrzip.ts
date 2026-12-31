// lrzip and rzip: long repeats are taken out first, over the whole file, and what is left goes through an ordinary compressor.
import type { Bytes } from '../../core/types.ts';
import { unzlibSync } from 'fflate';
import { bunzip2, lzo } from './codecs.ts';
import { lzma } from './lzma.ts';
import { be32, Grow, le32, le64 } from './out.ts';
import { unzpaq } from './zpaq.ts';

const num = (b: Bytes, p: number, n: number) => { let v = 0; for (let i = 0; i < n; i++) v += (b[p + i] ?? 0) * 256 ** i; return v; };
function unpack(kind: number, d: Bytes, size: number, props: Bytes): Uint8Array {
  let r: Uint8Array; switch (kind) {
    case 3: r = d as Uint8Array; break; case 4: r = bunzip2(d); break; case 5: { const o = new Grow(size); lzo(d, o); r = o.done(); break; }
    case 6: r = lzma(d, props, size); break; case 7: r = unzlibSync(d as Uint8Array); break; case 8: r = unzpaq(d); break; default: throw new Error('damaged');
  }
  if (r.length !== size) throw new Error('damaged'); return r;
}
/** Two streams: orders (copy this far back, or take that many) and the bytes that were new. */
class Stream {
  private next: number; private buf: Uint8Array = new Uint8Array(0); private at = 0; private readonly load: (at: number) => { data: Uint8Array; next: number };
  constructor(first: number, load: (at: number) => { data: Uint8Array; next: number }) { this.next = first; this.load = load; }
  private fill() { if (!this.next) throw new Error('cut short'); const r = this.load(this.next); if (r.next && r.next <= this.next) throw new Error('damaged'); this.next = r.next; this.buf = r.data; this.at = 0; }
  take(n: number, to: (b: Bytes) => void) { while (n) { if (this.at >= this.buf.length) this.fill(); const k = Math.min(n, this.buf.length - this.at); if (!k) throw new Error('damaged'); to(this.buf.subarray(this.at, this.at + k)); this.at += k; n -= k; } }
  num(n: number) { let v = 0, m = 1; this.take(n, b => { for (const c of b) { v += c * m; m *= 256; } }); return v; }
}
function weave(out: Grow, ops: Stream, raw: Stream, width: number) {
  for (;;) { const t = ops.num(1), n = ops.num(2); if (t) { const d = ops.num(width); let k = n; while (k) { const s = Math.min(k, d); if (!s) throw new Error('damaged'); out.copy(d, s); k -= s; } } else { if (!n) break; raw.take(n, x => out.add(x)); } } ops.num(4);
}

export function lrzip(b: Bytes): Uint8Array {
  const major = b[4], minor = b[5]; if (major !== 0 || minor < 6) throw new Error('an old version of lrzip'); if (b[22]) throw new Error('locked with a password'); const out = new Grow(le64(b, 6)), props = b.subarray(16, 21); let p = 24; const total = b.length - (b[21] ? 16 : 0);
  return out.keep(() => {
    for (;;) {
      const w = b[p], last = b[p + 1]; if (w < 1 || w > 8) throw new Error('damaged'); p += 2 + w; const base = p, head = 1 + w * 3; let far = p + head * 2;
      const load = (at: number) => { const q = base + at, kind = b[q], pk = num(b, q + 1, w), un = num(b, q + 1 + w, w), from = q + head; if (from + pk > b.length) throw new Error('cut short'); far = Math.max(far, from + pk); return { data: unpack(kind, b.subarray(from, from + pk), un, props), next: num(b, q + 1 + w * 2, w) }; };
      const s = [0, 1].map(i => new Stream(num(b, base + head * i + 1 + w * 2, w), load)); weave(out, s[0], s[1], w); p = far; if (last || p >= total) break;
    }
  });
}
export function rzip(b: Bytes): Uint8Array {
  if (b[4] !== 2) throw new Error('another version of rzip'); const total = be32(b, 6), out = new Grow(total); let p = 24;
  return out.keep(() => {
    while (out.n < total) {
      const base = p; let far = p + 26; const load = (at: number) => { const q = base + at, pk = le32(b, q + 1), un = le32(b, q + 5), from = q + 13; if (from + pk > b.length) throw new Error('cut short'); far = Math.max(far, from + pk); return { data: unpack(b[q], b.subarray(from, from + pk), un, b), next: le32(b, q + 9) }; };
      const s = [0, 1].map(i => new Stream(le32(b, base + 13 * i + 9), load)); weave(out, s[0], s[1], 4); if (far <= p) throw new Error('damaged'); p = far;
    }
  });
}
