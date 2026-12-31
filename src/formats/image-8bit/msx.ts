import { beside, draw, hex, need, rgb, tag, u16, type Decode, type Dot, type Pic } from './pix.ts';
import type { Bytes } from '../../core/types.ts';
const TMS = hex('000000 000000 21c842 5edc78 5455ed 7d76fc d4524d 42ebf5 fc5554 ff7978 d4c154 e6ce80 21b03b c95bba cccccc ffffff');
const t3 = (r: number, g: number, b: number) => rgb(r * 255 / 7, g * 255 / 7, b * 255 / 7);
const V9938 = [0, 0, 0o161, 0o373, 0o117, 0o237, 0o511, 0o267, 0o711, 0o733, 0o661, 0o664, 0o141, 0o625, 0o555, 0o777].map(v => t3(v >> 6, v >> 3 & 7, v & 7));
/** Two bytes a colour: 0rrr0bbb 00000ggg. */
const palette = (b: Bytes, o: number, n: number): number[] | null => { if (b.length < o + n * 2) return null; let any = 0; for (let i = 0; i < n; i++) { if (b[o + i * 2] & 0x88 || b[o + i * 2 + 1] & 0xf8) return null; any |= b[o + i * 2] | b[o + i * 2 + 1]; } return any ? Array.from({ length: n }, (_, i) => t3(b[o + i * 2] >> 4, b[o + i * 2 + 1], b[o + i * 2] & 7)) : null; };
const grb = (v: number) => rgb((v >> 2 & 7) * 255 / 7, (v >> 5) * 255 / 7, [0, 2, 4, 7][v & 3] * 255 / 7);
export const yjkDot = (at: (x: number, y: number) => number, pal: number[] | null, yuv = false): Dot => (x, y) => {
  const v = at(x, y); if (pal && v & 8) return pal[v >> 4]; const q = x & ~3, s = (n: number) => n > 31 ? n - 64 : n, k = s(at(q, y) & 7 | (at(q + 1, y) & 7) << 3), j = s(at(q + 2, y) & 7 | (at(q + 3, y) & 7) << 3), Y = v >> 3 & (pal ? 30 : 31), c = (n: number) => Math.max(0, Math.min(31, Math.floor(n))) * 255 / 31, a = c(Y + k), d = c(Y * 5 / 4 - j / 2 - k / 4);
  return yuv ? rgb(c(Y + j), d, a) : rgb(c(Y + j), a, d);
};
function body(b: Bytes): Bytes {
  if (b[0] === 0xfe) return b.subarray(7); if (b[0] !== 0xfd) throw new Error('not an MSX screen'); const out = new Uint8Array(54272); let o = 0, p = 7;   // Graph Saurus: small numbers are run lengths
  while (p < b.length && o < out.length) { let n = b[p++]; if (n > 15) { out[o++] = n; continue; } if (!n) n = b[p++] || 256; out.fill(b[p++], o, o += n); } return out.subarray(0, Math.min(o, out.length));
}
const lines = (n: number, row: number) => { const h = Math.min(212, Math.floor(n / row)); if (h < 64) throw new Error('cut short'); return h; };
/** Bitmap screens 5 to 12: bytes, bits a dot, where the palette sits. */
async function bitmap(i: Parameters<Decode>[1], b: Bytes, row: number, bits: number, pal: number, side: string): Promise<Pic> {
  const d = body(b), h = lines(Math.min(d.length, row * 212), row), wide = row * 8 / bits > 256 ? 2 : 1, n = 1 << bits; let p = palette(d, pal, bits === 2 ? 4 : 16); const f = await beside(i, side); if (f) p = palette(f, 0, 16) ?? p; const c = p ?? V9938;
  return draw(row * 8 / bits, h, (x, y) => c[d[y * row + Math.floor(x * bits / 8)] >> 8 - bits - (x * bits & 7) & n - 1], 1, wide);
}
/** BitBuster, the packer of the MSX demo scene: LZ77 with gamma coded lengths. */
function bitbuster(b: Bytes, p: number, size: number): Uint8Array {
  const out = new Uint8Array(size); let o = 0, bits = 0, left = 0; const bit = () => { if (!left) { if (p >= b.length) throw new Error('cut short'); bits = b[p++]; left = 8; } left--; const v = bits >> 7 & 1; bits <<= 1; return v; };
  while (o < size) {
    if (!bit()) { out[o++] = b[p++]; continue; }
    let n = 1; while (bit()) { n = n << 1 | bit(); if (n > 65535) return out.subarray(0, o); } n++; let off = b[p++]; if (off & 128) off = off & 127 | (bit() << 3 | bit() << 2 | bit() << 1 | bit()) << 7; off++; if (off > o) throw new Error('damaged'); while (n-- && o < size) { out[o] = out[o - off]; o++; }
  }
  return out;
}
const sized = (b: Bytes, bits: number): [number, number] => { const w = u16(b, 0), h = u16(b, 2), n = Math.ceil(w * h * bits / 8); if (!w || !h || w > 512 || h > 256) throw new Error('not a Graph Saurus shape'); need(b, 4 + n); return [w, h]; };
const shape = (bits: number): Decode => async (b, i) => { const [w, h] = sized(b, bits), f = await beside(i, 'pl' + i.ext.slice(-1)), p = f ? palette(f, 0, 16) ?? V9938 : V9938; return draw(w, h, (x, y) => { const o = (y * w + x) * bits, v = b[4 + (o >> 3)]; return bits === 8 ? grb(v) : p[v >> 8 - bits - (o & 7) & (1 << bits) - 1]; }, 1, 1, { Palette: f || bits === 8 ? undefined : 'Not in this file, standard colors shown' }); };

export const msx: Record<string, Decode> = {
  'msx-sc2': b => { const d = body(b); need(d, 0x3800); const p = palette(d, 0x1b80, 16) ?? TMS; return draw(256, 192, (x, y) => { const c = d[0x1800 + (y >> 3) * 32 + (x >> 3)], o = (y >> 6) * 2048 + c * 8 + (y & 7), k = d[0x2000 + o]; return p[d[o] >> 7 - (x & 7) & 1 ? k >> 4 : k & 15]; }); },
  'msx-sc3': b => { const d = body(b); need(d, 0xb00); const p = palette(d, 0x2020, 16) ?? TMS; return draw(64, 48, (x, y) => { const v = d[d[0x800 + (y >> 1) * 32 + (x >> 1)] * 8 + (y & 7)]; return p[x & 1 ? v & 15 : v >> 4]; }, 4, 4); },
  'msx-sc5': (b, i) => bitmap(i, b, 128, 4, 0x7680, 'pl5'), 'msx-sc6': (b, i) => bitmap(i, b, 128, 2, 0x7680, 'pl6'), 'msx-sc7': (b, i) => bitmap(i, b, 256, 4, 0xfa80, 'pl7'),
  'msx-sc8': b => { const d = body(b); return draw(256, lines(d.length, 256), (x, y) => grb(d[y * 256 + x])); },
  'msx-sc10': b => { const d = body(b); return draw(256, lines(d.length, 256), yjkDot((x, y) => d[y * 256 + x], palette(d, 0xfa80, 16) ?? V9938)); },
  'msx-sc12': b => { const d = body(b); return draw(256, lines(d.length, 256), yjkDot((x, y) => d[y * 256 + x], null)); },
  'msx-palette': b => { need(b, 256); const sets = Array.from({ length: 8 }, (_, i) => palette(b, i * 32, 16)), kept = sets.filter((s, i) => s && !sets.slice(0, i).some(t => t && t.every((c, k) => c === s[k]))) as number[][]; if (!kept.length) throw new Error('no colors'); return draw(16 * 24, kept.length * 32, (x, y) => kept[y >> 5][Math.floor(x / 24)], 2, 2, { Colors: 16, Palettes: kept.length > 1 ? kept.length : undefined }); },
  'saurus-5': shape(4), 'saurus-6': shape(2), 'saurus-7': shape(4), 'saurus-8': shape(8),
  g9b: b => {
    if (!tag(b, 'G9B')) throw new Error('not G9B'); const head = 5 + u16(b, 3), bits = b[5], mode = b[6] >> 6, n = b[7], w = u16(b, 8), h = u16(b, 10), packed = b[12], row = Math.ceil(w * bits / 8), at = head + n * 3;
    if (!w || !h || w > 2048 || h > 2048 || ![2, 4, 8, 16].includes(bits)) throw new Error('bad size'); let d: Bytes = b.subarray(at);
    if (packed) { const o = new Uint8Array(row * h); let p = at + 1, k = 0; while (p + 2 <= b.length && k < o.length) { const len = u16(b, p); p += 2; if (!len) break; const part = bitbuster(b, p, Math.min(16384, o.length - k)); o.set(part, k); k += part.length; p += len; } d = o; }
    need(d, row * h); const five = (v: number) => (v & 31) * 255 / 31, pal = n ? Array.from({ length: n }, (_, i) => rgb(five(b[head + i * 3]), five(b[head + i * 3 + 1]), five(b[head + i * 3 + 2]))) : null;
    if (bits === 16) return draw(w, h, (x, y) => { const v = u16(d, y * row + x * 2); return rgb(five(v >> 5), five(v >> 10), five(v)); });
    if (bits === 8 && mode > 1) return draw(w, h, yjkDot((x, y) => d[y * row + x], pal, mode === 3)); if (bits === 8 && mode === 1) return draw(w, h, (x, y) => grb(d[y * row + x]));
    return draw(w, h, (x, y) => pal?.[d[y * row + Math.floor(x * bits / 8)] >> 8 - bits - (x * bits & 7) & (1 << bits) - 1] ?? 0);
  },
};
