// Leica LIF: one XML tree that names every picture, then their pixels, block after block.
import { Reader, Xml } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { numbers, table, type Chan, type Num, type Rgb, type Stack } from './kit.ts';

const LUT: Record<string, Rgb> = { red: [255, 0, 0], green: [0, 255, 0], blue: [0, 60, 255], cyan: [0, 255, 255], magenta: [255, 0, 255], yellow: [255, 255, 0], gray: [255, 255, 255], grey: [255, 255, 255] };
export const lut = (s = ''): Rgb | undefined => { const k = s.toLowerCase(); if (LUT[k]) return LUT[k]; const m = /^lut_(\d+)/.exec(k); return m || !k ? undefined : /glow|orange/.test(k) ? [255, 150, 40] : undefined; };
export async function lif(b: Bytes): Promise<Opened> {
  const r = new Reader(b), wide = (n: number) => new TextDecoder('utf-16le').decode(r.bytes(n * 2)); if (r.u32() !== 0x70) throw new Error('not LIF'); r.skip(4); if (r.u8() !== 0x2a) throw new Error('not LIF'); const x = Xml.parse(wide(r.u32())), version = +(x.find('LMSDataContainerHeader')?.attr.Version ?? 1), blocks = new Map<string, [number, number]>();
  while (r.left > 12) { if (r.u32() !== 0x70) break; r.skip(4); if (r.u8() !== 0x2a) break; const n = version >= 2 ? r.u64() : r.u32(); if (r.u8() !== 0x2a) break; const id = wide(r.u32()); blocks.set(id, [r.pos, n]); r.skip(n); }
  const stacks: Stack[] = [], walk = (e: Xml, path: string[]) => {
    const own = e.attr.Name, trail = path.length || own ? [...path, own ?? ''] : path, im = e.one('Data')?.one('Image')?.one('ImageDescription') ?? e.one('Data')?.find('ImageDescription'), mem = e.one('Memory')?.attr.MemoryBlockID, at = mem ? blocks.get(mem) : undefined;
    if (im && at && at[1] > 0) {
      const ch = im.one('Channels')?.of('ChannelDescription') ?? [], dims = im.one('Dimensions')?.of('DimensionDescription').map(d => ({ id: +d.attr.DimID, n: Math.max(1, +d.attr.NumberOfElements), len: +d.attr.Length * (d.attr.Unit === 'm' || !d.attr.Unit ? 1e6 : 1), step: +d.attr.BytesInc })) ?? [], X = dims.find(d => d.id === 1), Y = dims.find(d => d.id === 2) ?? dims.find(d => d.id === 3), bits = +(ch[0]?.attr.Resolution ?? 8), float = ch[0]?.attr.DataType === '1', B = float ? bits > 32 ? 8 : 4 : bits > 16 ? 4 : bits > 8 ? 2 : 1, type = float ? B === 8 ? 'f64' : 'f32' : B === 1 ? 'u8' : B === 2 ? 'u16' : 'u32';
      if (X && Y && ch.length) {
        const rgb = ch.length === 3 && ch.every((c, i) => +c.attr.ChannelTag === i + 1), Z = Y.id === 3 ? undefined : dims.find(d => d.id === 3), T = dims.find(d => d.id === 4), M = dims.find(d => d.id === 10), inc = ch.map(c => +c.attr.BytesInc || 0), w = X.n, h = Y.n, per = (d?: { n: number; len: number }) => d ? Math.abs(d.len) / Math.max(1, d.n - 1) : 0;
        const plane = (off: number): Num => { const n = w * h; if (X.step === B && Y.step === w * B) return numbers(b.subarray(at[0] + off, Math.min(b.length, at[0] + off + n * B)), type, n); const o = numbers(new Uint8Array(), type, n), z = new Uint8Array(o.buffer), out = type === 'f64' ? null : z.length >= n * B ? z : new Uint8Array(n * B); if (!out) throw new Error('unusual pixels'); for (let y = 0, q = 0; y < h; y++) for (let i = 0, p = at[0] + off + y * Y.step; i < w; i++, p += X.step, q += B) for (let k = 0; k < B; k++) out[q + k] = b[p + k] ?? 0; return numbers(out, type, n); };
        for (let m = 0; m < Math.min(M?.n ?? 1, 200); m++) { const base = m * (M?.step ?? 0); stacks.push({ name: trail.slice(1).filter(Boolean).join(' / ') + (M && M.n > 1 ? ` ${m + 1}` : ''), w, h, z: Z?.n ?? 1, t: T?.n ?? 1, rgb, size: per(X) ? [per(X), per(Y), per(Z) || per(X)] : undefined, ch: rgb ? [{}] : ch.map((c): Chan => ({ color: lut(c.attr.LUTName), name: c.attr.LUTName && !/^gr[ae]y$/i.test(c.attr.LUTName) ? c.attr.LUTName : undefined })), get: (c, z, t) => { const off = base + z * (Z?.step ?? 0) + t * (T?.step ?? 0); if (!rgb) return plane(off + inc[c]); const p = [0, 1, 2].map(k => plane(off + inc[k])), o = new (p[0].constructor as new (n: number) => Num)(w * h * 3); for (let i = 0, q = 0; i < w * h; i++) { o[q++] = p[0][i]; o[q++] = p[1][i]; o[q++] = p[2][i]; } return o; } }); }
      }
    }
    for (const k of e.one('Children')?.of('Element') ?? []) walk(k, trail);
  };
  for (const e of x.find('LMSDataContainerHeader')?.of('Element') ?? x.all('Element').slice(0, 1)) walk(e, []); if (!stacks.length) throw new Error('no pictures inside'); return table(stacks);
}
