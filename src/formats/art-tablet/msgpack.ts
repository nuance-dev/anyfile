import type { Bytes } from '../../core/types.ts';
export class Ext { readonly type: number; readonly data: Uint8Array; constructor(type: number, data: Uint8Array) { this.type = type; this.data = data; } }
export type Pack = null | boolean | number | string | Uint8Array | Ext | Pack[] | Map<Pack, Pack>;

/** One MessagePack value. */
export function msgpack(b: Bytes): Pack {
  const v = new DataView(b.buffer, b.byteOffset, b.length); let p = 0, deep = 0;
  const n = (s: number) => { const x = s === 1 ? v.getUint8(p) : s === 2 ? v.getUint16(p) : v.getUint32(p); p += s; return x; }, bin = (c: number) => { if (p + c > b.length) throw new Error('cut short'); p += c; return b.subarray(p - c, p) as Uint8Array; }, str = (c: number) => new TextDecoder().decode(bin(c)), ext = (c: number) => { const t = v.getInt8(p++); return new Ext(t, bin(c)); };
  const many = (c: number) => { if (c > b.length - p) throw new Error('cut short'); return c; }, list = (c: number) => { const a: Pack[] = []; many(c); while (c--) a.push(get()); return a; }, map = (c: number) => { const m = new Map<Pack, Pack>(); many(c); while (c--) { const k = get(); m.set(k, get()); } return m; };
  const get = (): Pack => { if (++deep > 300) throw new Error('damaged data'); try { return one(); } finally { deep--; } };
  const one = (): Pack => {
    const c = n(1); if (c < 0x80) return c; if (c >= 0xe0) return c - 256; if (c < 0x90) return map(c & 15); if (c < 0xa0) return list(c & 15); if (c < 0xc0) return str(c & 31);
    switch (c) {
      case 0xc0: return null; case 0xc2: return false; case 0xc3: return true; case 0xc4: return bin(n(1)); case 0xc5: return bin(n(2)); case 0xc6: return bin(n(4)); case 0xc7: return ext(n(1)); case 0xc8: return ext(n(2)); case 0xc9: return ext(n(4));
      case 0xca: p += 4; return v.getFloat32(p - 4); case 0xcb: p += 8; return v.getFloat64(p - 8); case 0xcc: return n(1); case 0xcd: return n(2); case 0xce: return n(4); case 0xcf: { const h = n(4); return h * 2 ** 32 + n(4); }
      case 0xd0: p += 1; return v.getInt8(p - 1); case 0xd1: p += 2; return v.getInt16(p - 2); case 0xd2: p += 4; return v.getInt32(p - 4); case 0xd3: p += 8; return Number(v.getBigInt64(p - 8)); case 0xd4: return ext(1); case 0xd5: return ext(2); case 0xd6: return ext(4); case 0xd7: return ext(8); case 0xd8: return ext(16);
      case 0xd9: return str(n(1)); case 0xda: return str(n(2)); case 0xdb: return str(n(4)); case 0xdc: return list(n(2)); case 0xdd: return list(n(4)); case 0xde: return map(n(2)); case 0xdf: return map(n(4)); default: throw new Error('damaged data');
    }
  };
  return get();
}
