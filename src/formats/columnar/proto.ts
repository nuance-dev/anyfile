import type { Bytes } from '../../core/types.ts';
/** A Protocol Buffers message as a map from field number to what was there. Varints are numbers, or bigint when large. */
export type Msg = Map<number, (number | bigint | Bytes)[]>;
export function proto(b: Bytes): Msg {
  const m: Msg = new Map(), v = new DataView(b.buffer, b.byteOffset, b.byteLength); let p = 0;
  const int = () => { let r = 0, k = 1, c; const s = p; do { if (p >= b.length) throw new RangeError('message past the end'); c = b[p++]; r += (c & 127) * k; k *= 128; } while (c & 128 && p - s < 10); if (r <= Number.MAX_SAFE_INTEGER) return r; let x = 0n; for (let i = p - 1; i >= s; i--) x = x << 7n | BigInt(b[i] & 127); return BigInt.asIntN(64, x); };
  while (p < b.length) { const t = Number(int()), f = Math.floor(t / 8), w = t & 7; let x: number | bigint | Bytes; if (w === 0) x = int(); else if (w === 1) { x = v.getFloat64(p, true); p += 8; } else if (w === 5) { x = v.getFloat32(p, true); p += 4; } else if (w === 2) { const n = Number(int()); if (n < 0 || p + n > b.length) throw new RangeError('message past the end'); x = b.subarray(p, p + n); p += n; } else throw new Error('damaged message'); const a = m.get(f); if (a) a.push(x); else m.set(f, [x]); }
  return m;
}
export const num = (m: Msg, f: number, d = 0) => { const x = m.get(f)?.at(-1); return x === undefined || x instanceof Uint8Array ? d : Number(x); };
export const str = (m: Msg, f: number) => { const x = m.get(f)?.at(-1); return x instanceof Uint8Array ? new TextDecoder().decode(x) : ''; };
export const subs = (m: Msg, f: number) => (m.get(f) ?? []).filter((x): x is Bytes => x instanceof Uint8Array).map(proto);
export const strs = (m: Msg, f: number) => (m.get(f) ?? []).filter((x): x is Bytes => x instanceof Uint8Array).map(x => new TextDecoder().decode(x));
/** Repeated whole numbers, packed or not. */
export const nums = (m: Msg, f: number) => (m.get(f) ?? []).flatMap(x => { if (!(x instanceof Uint8Array)) return [Number(x)]; const out: number[] = []; let r = 0, k = 1; for (const c of x) { r += (c & 127) * k; if (c & 128) k *= 128; else { out.push(r); r = 0; k = 1; } } return out; });
