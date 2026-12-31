// The containers graphics cards read: DDS, KTX, PVR, VTF and friends. Each names a pixel layout and says where the largest copy lies.
import { Reader, ascii, inflate } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { checkSize, decode, enough, flip, masked, size, tone, px, indexed, half, type Px } from './pix.ts';
import { cross, film, grid, packed, sheet, show, wrapped } from './lay.ts';

const bias = (d: Bytes, n: number) => { const o = d.slice(); for (let i = n - 1; i < o.length; i += n) o[i] ^= 0x80; return o; };
/** Signed layouts are the unsigned ones shifted by half. */
export const any = (f: string, d: Bytes, w: number, h: number): Promise<Px> => { const s = /^(r|rg|rgba)(8|16)n$/.exec(f); if (!s) return decode(f, d, w, h); const u = f.slice(0, -1), n = size(u, w, h); return decode(u, bias(enough(d, n), s[2] === '8' ? 1 : 2), w, h); };
const bytes = (f: string, w: number, h: number) => size(/^(r|rg|rgba)(8|16)n$/.test(f) ? f.slice(0, -1) : f, w, h);
const mips = (f: string, w: number, h: number, n: number, d = 1) => { let s = 0; for (let i = 0; i < Math.min(n, 16); i++) s += bytes(f, Math.max(1, w >> i), Math.max(1, h >> i)) * Math.max(1, d >> i); return s; };
const many = (n: number, what = 'layers') => { if (!(n >= 1 && n <= 4096)) throw new Error(`impossible number of ${what}`); return n; };
const ASTC = ['4x4', '5x4', '5x5', '6x5', '6x6', '8x5', '8x6', '8x8', '10x5', '10x6', '10x8', '10x10', '12x10', '12x12'];

type Orientation = boolean | { left: boolean; up: boolean };
function orient(p: Px, turn: Orientation): Px {
  if (typeof turn !== 'boolean' && turn.left) {
    // Reverse pixels, keeping the four channels of each texel together.
    const pixels = new Uint32Array(p.rgba.buffer, p.rgba.byteOffset, p.w * p.h);
    for (let i = 0; i < pixels.length; i += p.w) pixels.subarray(i, i + p.w).reverse();
  }
  return (typeof turn === 'boolean' ? turn : turn.up) ? flip(p) : p;
}

/** Faces, layers and slices into one picture. */
export async function stack(f: string, w: number, h: number, faces: number, layers: number, depth: number, at: (layer: number, face: number, z: number) => Bytes, turn: Orientation = false, extra: Record<string, string | number | undefined> = {}): Promise<Opened> {
  many(layers * faces * depth); const n = bytes(f, w, h), all: Px[] = []; if (n * 4 * layers * faces * depth > 4e9) throw new Error('too large');
  const one = async (l: number, c: number, z: number) => orient(await any(f, at(l, c, z), w, h), turn);
  const room = Math.max(1, Math.floor(1.2e8 / (w * h * (faces === 6 ? 12 : 1)))), L = Math.min(layers, room); let D = Math.min(depth, room);
  for (let l = 0; l < L; l++) { if (faces === 6) { const s: Px[] = []; for (let c = 0; c < 6; c++) s.push(await one(l, c, 0)); all.push(cross(s)); } else for (let z = 0; z < D; z++) all.push(await one(l, 0, z)); }
  return show(grid(all), { Dimensions: `${w} × ${h}`, Compression: packed(f), Faces: faces > 1 ? faces : undefined, Layers: layers > 1 ? layers : undefined, Depth: depth > 1 ? depth : undefined, ...extra });
}

const DXGI: Record<number, string> = { 2: 'rgba32f', 6: 'rgb32f', 10: 'rgba16f', 11: 'rgba16', 13: 'rgba16n', 16: 'rg32f', 24: 'rgb10a2', 26: 'r11g11b10f', 28: 'rgba8', 27: 'rgba8', 29: 'rgba8', 31: 'rgba8n', 34: 'rg16f', 35: 'rg16', 37: 'rg16n', 40: 'r32f', 41: 'r32f', 48: 'rg8', 49: 'rg8', 51: 'rg8n', 54: 'r16f', 55: 'r16', 56: 'r16', 58: 'r16n', 60: 'r8', 61: 'r8', 63: 'r8n', 65: 'a8', 67: 'rgb9e5', 70: 'bc1', 71: 'bc1', 72: 'bc1', 73: 'bc2', 74: 'bc2', 75: 'bc2', 76: 'bc3', 77: 'bc3', 78: 'bc3', 79: 'bc4', 80: 'bc4', 81: 'bc4s', 82: 'bc5', 83: 'bc5', 84: 'bc5s', 85: 'rgb565', 86: 'argb1555', 87: 'bgra8', 88: 'bgrx8', 90: 'bgra8', 91: 'bgra8', 92: 'bgrx8', 93: 'bgrx8', 94: 'bc6h', 95: 'bc6h', 96: 'bc6hs', 97: 'bc7', 98: 'bc7', 99: 'bc7', 115: 'argb4', ...Object.fromEntries(ASTC.flatMap((a, i) => [0, 1, 2].map(k => [133 + i * 4 + k, 'astc' + a]))) };
const FOUR: Record<string, string> = { DXT1: 'bc1', DXT2: 'bc2', DXT3: 'bc2', DXT4: 'bc3', DXT5: 'bc3', RXGB: 'bc3', ATI1: 'bc4', BC4U: 'bc4', BC4S: 'bc4s', ATI2: 'bc5', BC5U: 'bc5', BC5S: 'bc5s', 'ATC ': 'atc', ATCA: 'atce', ATCI: 'atci', 'ETC ': 'etc1', ETC1: 'etc1', ETC2: 'etc2', ETCA: 'etc2a8', ETCP: 'etc2a1', PTC2: 'pvrtc2', PTC4: 'pvrtc4', BC6H: 'bc6h', BC7L: 'bc7', 'BC7\0': 'bc7' };
const D3D: Record<number, string> = { 36: 'rgba16', 110: 'rgba16n', 111: 'r16f', 112: 'rg16f', 113: 'rgba16f', 114: 'r32f', 115: 'rg32f', 116: 'rgba32f' };

export async function dds(b: Bytes, id = 'dds'): Promise<Opened> {
  const r = new Reader(b, true, 4); if (r.u32() !== 124) throw new Error('not a DDS header');
  const flags = r.u32(), h = r.u32(), w = r.u32(), pitch = r.u32(); checkSize(w, h);
  const depth0 = r.u32(), mc = Math.max(1, r.u32()); r.seek(76);
  r.skip(4); const pf = r.u32(), four = r.str(4), bits = r.u32(), m = [r.u32(), r.u32(), r.u32(), r.u32()] as [number, number, number, number]; r.seek(112); const caps2 = r.u32(); r.seek(128);
  let f = '', faces = caps2 & 0x200 ? 6 : 1, layers = 1; const depth = caps2 & 0x200000 ? Math.max(1, depth0) : 1;
  if (pf & 4) { if (four === 'DX10') { const x = r.u32(), dim = r.u32(), misc = r.u32(); layers = Math.max(1, r.u32()); r.skip(4); f = DXGI[x]; if (misc & 4) faces = 6; if (!f) throw new Error(`DXGI layout ${x} is not known`); void dim; } else { f = FOUR[four] ?? D3D[four.charCodeAt(0) | four.charCodeAt(1) << 8 | four.charCodeAt(2) << 16]; if (!f && /^(YUY2|UYVY|RGBG|GRGB)$/.test(four)) f = four; if (!f) throw new Error(`layout ${four} is not known`); } }
  if (id === 'edds') return edds(b, r.pos, f || 'masked', w, h, mc, m, bits);
  const d = b.subarray(r.pos);
  if (f === 'YUY2' || f === 'UYVY') return show(yuv(d, w, h, f === 'UYVY')); if (f === 'RGBG' || f === 'GRGB') throw new Error('packed colour is not known');
  if (!f && pf & 0x20) { const pal = d.slice(0, 1024); return show(indexed(w, h, i => d[1024 + i], pal)); }
  if (f) { const face = mips(f, w, h, mc, depth), one = bytes(f, w, h), s = await stack(f, w, h, faces, layers, depth, (l, c, z) => d.subarray((l * faces + c) * face + z * one)); if (four === 'RXGB' && s.view.kind === 'image') { const a = s.view.rgba!; for (let i = 0; i < a.length; i += 4) { a[i] = a[i + 3]; a[i + 3] = 255; } delete s.also; } return s; }
  const n = bits >> 3; if (![1, 2, 3, 4].includes(n)) throw new Error('unusual pixel size'); const sign = pf & 0x80000, lum = !!(pf & 0x20000), only = !(pf & 0x20040) && !!(pf & 2);
  const mk = (only ? [m[3], 0, 0, 0] : [m[0], m[1], m[2], pf & 3 ? m[3] : 0]) as [number, number, number, number]; if (!mk.some(Boolean)) throw new Error('no colour masks');
  // Legacy DDS writers can align every scanline (also in smaller mips) to a DWORD.
  const padded = (flags & 8) && pitch > w * n && pitch === Math.ceil(w * n / 4) * 4;
  const stride = (width: number) => padded ? Math.ceil(width * n / 4) * 4 : width * n;
  const one = stride(w) * h; let face = 0;
  for (let i = 0; i < Math.min(mc, 16); i++) face += stride(Math.max(1, w >> i)) * Math.max(1, h >> i) * Math.max(1, depth >> i);
  const get = (c: number, z: number) => { let q = d.subarray(c * face + z * one); if (sign) q = bias(enough(q, one), 1); return masked(q, w, h, n, mk, { grey: lum || only, stride: stride(w) }); }, fact = { Dimensions: `${w} × ${h}` };
  if (faces === 6) return show(cross([0, 1, 2, 3, 4, 5].map(c => get(c, 0))), { ...fact, Faces: 6 }); if (one * depth > d.length * 10 || depth > 4096) throw new Error('cut short');
  return show(grid(Array.from({ length: depth }, (_, z) => get(0, z))), { ...fact, Depth: depth > 1 ? depth : undefined });
}
const yuv = (d: Bytes, w: number, h: number, u: boolean): Px => { d = enough(d, (w + 1 >> 1) * 4 * h); const o = px(w, h), st = (w + 1 >> 1) * 4; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = y * st + (x >> 1) * 4, Y = 1.164 * (d[p + (x & 1) * 2 + (u ? 1 : 0)] - 16), U = d[p + (u ? 0 : 1)] - 128, V = d[p + (u ? 2 : 3)] - 128, t = (y * w + x) * 4; o.rgba[t] = Y + 1.596 * V; o.rgba[t + 1] = Y - .392 * U - .813 * V; o.rgba[t + 2] = Y + 2.017 * U; o.rgba[t + 3] = 255; } return o; };

/** Enfusion keeps a DDS header, then a list of copies (smallest first), each stored plainly or in linked LZ4 blocks. */
async function edds(b: Bytes, at: number, f: string, w: number, h: number, n: number, m: [number, number, number, number], bits: number): Promise<Opened> {
  const { lz4 } = await import('./lz.ts'), r = new Reader(b, true, at), list = Array.from({ length: Math.min(n, 16) }, () => ({ kind: r.str(4), n: r.u32() })), need = f === 'masked' ? w * h * (bits >> 3) : size(f, w, h); let d: Bytes = b.subarray(0, 0);
  for (const c of list) { d = r.bytes(c.n); if (c.kind === 'LZ4 ') { const q = new Reader(d), total = q.u32(); if (total > need * 2 + 64) throw new Error('damaged'); const out = new Uint8Array(total); let o = 0; while (q.left > 4 && o < total) { const len = q.u24(); q.u8(); o = lz4(q.bytes(len), out, o); } d = out; } else if (c.kind !== 'COPY') throw new Error('unknown packing'); }
  return show(f === 'masked' ? masked(d, w, h, bits >> 3, m) : await any(f, d, w, h), { Compression: packed(f) });
}

const GL: Record<number, string> = { 0x83f0: 'bc1x', 0x83f1: 'bc1', 0x83f2: 'bc2', 0x83f3: 'bc3', 0x8c4c: 'bc1x', 0x8c4d: 'bc1', 0x8c4e: 'bc2', 0x8c4f: 'bc3', 0x8dbb: 'bc4', 0x8dbc: 'bc4s', 0x8dbd: 'bc5', 0x8dbe: 'bc5s', 0x8c70: 'bc4', 0x8c72: 'bc5', 0x8e8c: 'bc7', 0x8e8d: 'bc7', 0x8e8e: 'bc6hs', 0x8e8f: 'bc6h', 0x8d64: 'etc1', 0x9270: 'eacr', 0x9271: 'eacrs', 0x9272: 'eacrg', 0x9273: 'eacrgs', 0x9274: 'etc2', 0x9275: 'etc2', 0x9276: 'etc2a1', 0x9277: 'etc2a1', 0x9278: 'etc2a8', 0x9279: 'etc2a8', 0x8c00: 'pvrtc4', 0x8c01: 'pvrtc2', 0x8c02: 'pvrtc4', 0x8c03: 'pvrtc2', 0x8a54: 'pvrtc2', 0x8a55: 'pvrtc4', 0x8a56: 'pvrtc2', 0x8a57: 'pvrtc4', 0x8c92: 'atc', 0x8c93: 'atce', 0x87ee: 'atci', ...Object.fromEntries(ASTC.flatMap((a, i) => [[0x93b0 + i, 'astc' + a], [0x93d0 + i, 'astc' + a]])) };
const GLF: Record<number, string> = { 0x1903: 'r', 0x8d94: 'r', 0x1906: 'a', 0x1909: 'l', 0x190a: 'la', 0x8227: 'rg', 0x1907: 'rgb', 0x1908: 'rgba', 0x80e0: 'bgr', 0x80e1: 'bgra' }, GLT: Record<number, string> = { 0x1401: '8', 0x1403: '16', 0x140b: '16f', 0x8d61: '16f', 0x1406: '32f' }, GLP: Record<number, string> = { 0x8363: 'rgb565', 0x8364: 'bgr565', 0x8033: 'rgba4', 0x8034: 'rgb5a1', 0x8366: 'argb1555', 0x8365: 'argb4', 0x8c3b: 'r11g11b10f', 0x8c3e: 'rgb9e5', 0x8368: 'rgb10a2', 0x8367: 'rgba8' };
const swap = (b: Bytes, n: number) => { const o = b.slice(); for (let i = 0; i + n <= o.length; i += n) o.subarray(i, i + n).reverse(); return o; };

function ktxShape(r: Reader) {
  const w = r.u32(), h = Math.max(1, r.u32()), depth = Math.max(1, r.u32()), array = r.u32();
  const layers = Math.max(1, array), faces = r.u32(), levels = Math.max(1, r.u32());
  checkSize(w, h);
  if (faces !== 1 && faces !== 6) throw new Error('invalid face count');
  many(layers * faces * depth);
  if (levels > 1 + Math.floor(Math.log2(Math.max(w, h, depth)))) throw new Error('invalid mip level count');
  return { w, h, depth, array, layers, faces, levels };
}

// Only interpret actual keys. Comments and arbitrary binary values can also contain "T=u".
function ktxMetadata(data: Bytes, legacy: boolean, le = true) {
  const r = new Reader(data, le);
  let left = false, up = false, anim = false, count = 0;
  while (r.left > 0) {
    const entry = r.bytes(r.u32()); r.align(4);
    if (entry.length < 2 || r.left < 0 || ++count > 4096) throw new Error('invalid metadata');
    if (ascii(entry, 0, 12) === 'KTXanimData\0') anim = true;
    if (ascii(entry, 0, 15) !== 'KTXorientation\0') continue;
    const value = ascii(entry, 15, 12).split('\0')[0];
    const axes = legacy ? /^S=([rl])(?:,T=([du]))?(?:,R=[io])?$/.exec(value) : /^([rl])([du])?[io]?$/.exec(value);
    if (axes) { left = axes[1] === 'l'; up = axes[2] === 'u'; }
  }
  return { left, up, anim };
}

export async function ktx(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true, 12); r.le = r.u32() === 0x04030201;
  const type = r.u32(), ts = r.u32(), fmt = r.u32(), int = r.u32(); r.u32();
  const { w, h, depth, layers, faces, array } = ktxShape(r);
  const meta = ktxMetadata(r.bytes(r.u32()), true, r.le);
  let f = type ? GLP[type] ?? (GLF[fmt] ?? '?') + (GLT[type] ?? '?') : GL[int]; if (!f || f.includes('?')) throw new Error(`layout ${int} is not known`); if (/^l(16|32)/.test(f)) f = f.replace('l', 'r');
  const imageSize = r.u32(), row = type ? bytes(f, w, 1) : 0, st = Math.ceil(row / 4) * 4;
  const n = type ? st * h : Math.ceil(bytes(f, w, h) / 4) * 4;
  // imageSize covers one face for a non-array cube, otherwise the entire level.
  const total = n * depth * layers * faces;
  if (imageSize !== (faces === 6 && !array ? n : total)) throw new Error('invalid base level size');
  const level = r.bytes(total);
  return stack(f, w, h, faces, layers, depth, (l, c, z) => {
    const at = ((l * faces + c) * depth + z) * n;
    let d = level.subarray(at, at + n);
    if (st !== row) {
      const tight = new Uint8Array(row * h);
      for (let y = 0; y < h; y++) tight.set(d.subarray(y * st, y * st + row), y * row);
      d = tight;
    }
    return type && ts > 1 && !r.le ? swap(d, ts) : d;
  }, meta);
}

const VK: Record<number, string> = { 2: 'rgba4', 3: 'bgra4', 4: 'rgb565', 5: 'bgr565', 6: 'rgb5a1', 7: 'bgr5a1', 8: 'argb1555', 9: 'r8', 10: 'r8n', 15: 'r8', 16: 'rg8', 17: 'rg8n', 22: 'rg8', 23: 'rgb8', 29: 'rgb8', 30: 'bgr8', 36: 'bgr8', 37: 'rgba8', 38: 'rgba8n', 43: 'rgba8', 44: 'bgra8', 50: 'bgra8', 51: 'rgba8', 57: 'rgba8', 58: 'bgr10a2', 64: 'rgb10a2', 70: 'r16', 76: 'r16f', 77: 'rg16', 83: 'rg16f', 84: 'rgb16', 90: 'rgb16f', 91: 'rgba16', 97: 'rgba16f', 100: 'r32f', 103: 'rg32f', 106: 'rgb32f', 109: 'rgba32f', 122: 'r11g11b10f', 123: 'rgb9e5', 131: 'bc1x', 132: 'bc1x', 133: 'bc1', 134: 'bc1', 135: 'bc2', 136: 'bc2', 137: 'bc3', 138: 'bc3', 139: 'bc4', 140: 'bc4s', 141: 'bc5', 142: 'bc5s', 143: 'bc6h', 144: 'bc6hs', 145: 'bc7', 146: 'bc7', 147: 'etc2', 148: 'etc2', 149: 'etc2a1', 150: 'etc2a1', 151: 'etc2a8', 152: 'etc2a8', 153: 'eacr', 154: 'eacrs', 155: 'eacrg', 156: 'eacrgs', 1000054000: 'pvrtc2', 1000054001: 'pvrtc4', 1000054004: 'pvrtc2', 1000054005: 'pvrtc4', ...Object.fromEntries(ASTC.flatMap((a, i) => [[157 + i * 2, 'astc' + a], [158 + i * 2, 'astc' + a], [1000066000 + i, 'astc' + a]])) };

export async function ktx2(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true, 12), vk = r.u32(); r.u32();
  const { w, h, depth, layers, faces, levels } = ktxShape(r);
  const sc = r.u32(), dfdAt = r.u32(), dfdN = r.u32(), kvAt = r.u32(), kvN = r.u32(); r.seek(80);
  const at = r.u64(), len = r.u64(), raw = r.u64();
  const dataStart = Math.max(80 + levels * 24, dfdAt + dfdN, kvAt + kvN);
  if (at < dataStart || at + len > b.length) throw new Error('invalid base level range');
  // KTX2 stores smaller levels before level zero, in reverse index order.
  let limit = at;
  for (let i = 1; i < levels; i++) {
    const start = r.u64(), size = r.u64(); r.skip(8);
    if (start < dataStart || start + size > limit) throw new Error('invalid mip level range');
    limit = start;
  }
  const meta = ktxMetadata(r.seek(kvAt).bytes(kvN), false), model = b[dfdAt + 12];
  if (vk === 0 || sc === 1 || sc > 3) return universal(b, w, h, faces, layers, meta, meta.anim, model);
  const f = VK[vk]; if (!f) throw new Error(`layout ${vk} is not known`);
  const n = bytes(f, w, h), total = n * faces * layers * depth;
  if (total > 1e9) throw new Error('too large');
  if (raw !== total || (!sc && len !== total)) throw new Error('invalid base level size');
  let d: Bytes = r.seek(at).bytes(len);
  if (sc === 2) d = (await import('fzstd')).decompress(d as Uint8Array, new Uint8Array(total)); if (sc === 3) d = await inflate(d, 'deflate', total);
  return stack(f, w, h, faces, layers, depth, (l, c, z) => d.subarray(((l * faces + c) * depth + z) * n), meta);
}
const KIND: Record<number, string> = { 163: 'Basis Universal, small', 166: 'Basis Universal, fine', 167: 'Basis Universal, high dynamic range' };
async function universal(b: Bytes, w: number, h: number, faces: number, layers: number, turn: Orientation, anim: boolean, model: number): Promise<Opened> {
  const { transcoder } = await import('./wasm.ts'), t = await transcoder(); many(layers * faces);
  try {
    if (!t.init(b as Uint8Array)) throw new Error('damaged'); if (!t.startTranscoding()) throw new Error('damaged'); const hdr = t.getBasisTextureFormat() >= 2, all: Px[] = [], room = Math.max(1, Math.floor(1.5e8 / (w * h * (faces === 6 ? 2 : 1))));
    for (let l = 0; l < Math.min(layers, room); l++) { const s: Px[] = []; for (let c = 0; c < faces; c++) { const x = t.transcodeImageLevel({ format: hdr ? 25 : 13, level: 0, layer: l, face: c }); if (!x) { if (all.length) break; throw new Error('damaged'); } const o = px(w, h); if (hdr) { const q = new Uint16Array(x.data.slice().buffer), v = new Float32Array(w * h * 4); for (let i = 0; i < v.length; i++) v[i] = half(q[i]); tone(v, o); } else o.rgba.set(x.data.subarray(0, o.rgba.length)); s.push(orient(o, turn)); } if (s.length === faces) all.push(faces === 6 ? cross(s) : s[0]); }
    const facts = { Dimensions: `${w} × ${h}`, Compression: KIND[model] ?? 'Basis Universal', Faces: faces > 1 ? 6 : undefined };
    return anim && all.length > 1 ? film(all, 66, facts) : show(grid(all), { ...facts, Layers: layers > 1 ? layers : undefined });
  } finally { t.dispose(); }
}

/** A .basis file holds the same streams as a KTX2, so each picture is rewritten as one and read by the same decoder. */
export async function basis(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true, 14), slices = r.u24(), images = r.u24(), fmt = r.u8(), flags = r.u16(), type = r.u8(), us = r.u24(); r.skip(12); const ne = r.u16(), ea = r.u32(), en = r.u24(), ns = r.u16(), sa = r.u32(), sn = r.u24(), ta = r.u32(), tn = r.u32(), da = r.u32(), up = !!(flags & 2);
  if (slices > 65535 || !images) throw new Error('damaged'); const list = Array.from({ length: slices }, (_, i) => { r.seek(da + i * 23); return { image: r.u24(), level: r.u8(), flags: r.u8(), w: r.u16(), h: r.u16(), bx: r.u16(), by: r.u16(), at: r.u32(), n: r.u32() }; }).filter(s => s.level === 0), etc = fmt === 0;
  const pack = (L: typeof list, count: number, anim: boolean) => {
    const alpha = L.some(s => s.flags & 1), per = etc && alpha ? 2 : 1, { w, h } = L[0], data = L.reduce((n, s) => n + s.n, 0), kv = anim ? 'KTXanimData\0'.padEnd(24, '\0') : '', kvN = anim ? 28 : 0, dfdN = etc && alpha ? 60 : 44, sgd = etc ? 20 + count * 20 + en + sn + tn : 0, at = Math.ceil((104 + dfdN + kvN) / 8) * 8, body = Math.ceil((at + sgd) / 16) * 16, o = new Uint8Array(body + data), v = new DataView(o.buffer), u = (p: number, x: number) => v.setUint32(p, x, true);
    o.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 13, 10, 26, 10]); [0, 1, w, h, 0, count > 1 || anim ? count : 0, 1, 1, etc ? 1 : 0, 104, dfdN, kvN ? 104 + dfdN : 0, kvN].forEach((x, i) => u(12 + i * 4, x)); u(64, sgd ? at : 0); u(72, sgd); u(80, body); u(88, data); u(96, etc ? 0 : data);
    const D = 104; u(D, dfdN); u(D + 8, 2 | dfdN - 4 << 16); o.set([etc ? 163 : fmt === 2 ? 167 : 166, 1, fmt === 2 ? 1 : 2, 0, 3, 3, 0, 0, etc ? 0 : 16], D + 12); const smp = (i: number, ch: number, bit: number, n: number) => { const p = D + 28 + i * 16; v.setUint16(p, bit, true); o[p + 2] = n - 1; o[p + 3] = ch; u(p + 12, 0xffffffff); }; if (etc) { smp(0, 0, 0, 64); if (alpha) smp(1, 15, 64, 64); } else smp(0, 3, 0, 128);
    if (kv) { u(D + dfdN, 24); for (let i = 0; i < 24; i++) o[D + dfdN + 4 + i] = kv.charCodeAt(i); u(D + dfdN + 16, 1); u(D + dfdN + 20, 15); }
    let p = body; const off: [number, number][] = L.map(s => { o.set(b.subarray(s.at, s.at + s.n), p); const q = p - body; p += s.n; return [q, s.n]; });
    if (etc) { v.setUint16(at, ne, true); v.setUint16(at + 2, ns, true); u(at + 4, en); u(at + 8, sn); u(at + 12, tn); for (let i = 0; i < count; i++) { const q = at + 20 + i * 20, [a, n] = off[i * per]; u(q, anim && !(L[i * per].flags & 2) ? 2 : 0); u(q + 4, a); u(q + 8, n); if (per === 2) { u(q + 12, off[i * 2 + 1][0]); u(q + 16, off[i * 2 + 1][1]); } } let q = at + 20 + count * 20; for (const [a, n] of [[ea, en], [sa, sn], [ta, tn]]) { o.set(b.subarray(a, a + n), q); q += n; } }
    return o;
  };
  const { w, h } = list[0], same = list.every(s => s.w === w && s.h === h), total = list.reduce((n, s) => n + s.n, 0); if (total > b.length * 4) throw new Error('damaged'); if (fmt === 2 || fmt === 3) return stack(fmt === 2 ? 'astc4x4' : 'astc6x6', w, h, 1, 1, 1, () => b.subarray(list[0].at), up); if (fmt > 1) throw new Error('this Basis variant is not known');
  if (images === 1 || (same && type === 3)) return universal(pack(list, images, type === 3), w, h, 1, images, up, type === 3, etc ? 163 : fmt === 2 ? 167 : 166).then(o => { if (o.view.kind === 'image' && o.view.frames) o.view.frames.forEach(f => f.ms = us ? us / 1000 : 66); return o; });
  const out: Px[] = []; for (let i = 0; i < Math.min(images, 512); i++) { const L = list.filter(s => s.image === i); if (!L.length) continue; const v = (await universal(pack(L, 1, false), L[0].w, L[0].h, 1, 1, up, false, 163)).view; if (v.kind === 'image') out.push({ w: v.w, h: v.h, rgba: v.rgba as Uint8ClampedArray, name: `${i + 1}` }); }
  const facts = { Dimensions: `${w} × ${h}`, Compression: KIND[etc ? 163 : 166] }; return type === 2 && images === 6 && same ? show(cross(out), { ...facts, Faces: 6 }) : same ? show(grid(out), { ...facts, Layers: images }) : sheet(out);
}

const PV3 = ['pvrtc2', 'pvrtc2', 'pvrtc4', 'pvrtc4', '', '', 'etc1', 'bc1', 'bc2', 'bc2', 'bc3', 'bc3', 'bc4', 'bc5', 'bc6h', 'bc7', '', '', '', 'rgb9e5', '', '', 'etc2', 'etc2a8', 'etc2a1', 'eacr', 'eacrg', ...ASTC.map(a => 'astc' + a)];
const PV2: Record<number, string> = { 0: 'argb4', 1: 'argb1555', 2: 'rgb565', 3: 'xrgb1555', 4: 'bgr8', 5: 'bgra8', 7: 'l8', 12: 'pvrtc2', 13: 'pvrtc4', 16: 'rgba4', 17: 'rgb5a1', 18: 'rgba8', 19: 'rgb565', 20: 'xrgb1555', 21: 'rgb8', 22: 'l8', 23: 'la8', 24: 'pvrtc2', 25: 'pvrtc4', 26: 'bgra8', 27: 'l8', 32: 'bc1', 33: 'bc2', 34: 'bc2', 35: 'bc3', 36: 'bc3', 54: 'etc1' };
export async function pvr(b: Bytes): Promise<Opened> {
  const r = new Reader(b); if (r.u32() !== 0x03525650) {
    r.seek(0); const hs = r.u32(), h = r.u32(), w = r.u32(), mc = r.u32() + 1, fl = r.u32(); r.seek(48); const n = hs >= 52 ? Math.max(1, r.u32()) : 1, f = PV2[fl & 255]; if (!f) throw new Error(`layout ${fl & 255} is not known`); const cube = fl & 0x1000 && n === 6, one = mips(f, w, h, fl & 0x100 ? mc : 1);
    return stack(f, w, h, cube ? 6 : 1, cube ? 1 : n, 1, (l, c) => b.subarray(hs + (l + c) * one), !!(fl & 0x10000));
  }
  r.u32(); const code = r.u32(), hi = r.u32(); r.u32(); const ch = r.u32(), h = r.u32(), w = r.u32(), depth = Math.max(1, r.u32()), surf = Math.max(1, r.u32()), faces = r.u32() === 6 ? 6 : 1; r.u32(); const ms = r.u32(), me = r.pos + ms; let turn = false;
  while (r.pos + 12 <= me) { r.u32(); const key = r.u32(), n = r.u32(); if (key === 3 && n >= 2) turn = b[r.pos + 1] === 1; r.skip(n); } r.seek(me);
  let f = hi ? '' : PV3[code]; if (hi) { const c = ascii(b, 8, 4).replace(/\0/g, ''), bits = [...b.subarray(12, 12 + c.length)], fl = ch >= 12 ? 'f' : ''; const names: Record<string, string> = { 'rgb565': 'rgb565', 'rgba4444': 'rgba4', 'rgba5551': 'rgb5a1', 'argb4444': 'argb4', 'argb1555': 'argb1555', 'abgr2101010': 'rgb10a2', 'bgr101111': 'r11g11b10f' }; f = names[c + bits.join('')] ?? (c === 'i' ? 'l' : c) + bits[0] + fl; }
  if (!f) throw new Error(`layout ${code} is not known`); const one = bytes(f, w, h); return stack(f, w, h, faces, surf, depth, (l, c, z) => b.subarray(r.pos + ((l * faces + c) * depth + z) * one), turn);
}

const VT: Record<number, string> = { 0: 'rgba8', 1: 'abgr8', 2: 'rgb8', 3: 'bgr8', 4: 'bgr565', 5: 'l8', 6: 'la8', 8: 'a8', 9: 'rgb8', 10: 'bgr8', 11: 'gbar', 12: 'bgra8', 13: 'bc1x', 14: 'bc2', 15: 'bc3', 16: 'bgrx8', 17: 'rgb565', 18: 'xrgb1555', 19: 'argb4', 20: 'bc1', 21: 'argb1555', 22: 'rg8', 23: 'rgba8', 24: 'rgba16f', 25: 'rgba12', 26: 'rgba8', 27: 'r32f', 28: 'rgb32f', 29: 'rgba32f', 34: 'bc5', 35: 'bc4', 37: 'bc5', 38: 'bc4', 70: 'bc7', 71: 'bc6h' };
export async function vtf(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true, 4), maj = r.u32(), min = r.u32(), hs = r.u32(), w = r.u16(), h = r.u16(), fl = r.u32(), frames = many(Math.max(1, r.u16()), 'frames'), first = r.u16(); if (maj !== 7) throw new Error('unknown version'); r.seek(52); const code = r.u32(), mc = r.u8(), lf = r.i32(), lw = r.u8(), lh = r.u8(), depth = min >= 2 ? Math.max(1, r.u16()) : 1;
  let f = VT[code], at = hs + (lf >= 0 && lw && lh ? size('bc1', lw, lh) : 0); if (!f) throw new Error(`layout ${code} is not known`);
  if (min >= 3) { r.seek(68); const n = Math.min(r.u32(), 32); r.seek(80); for (let i = 0; i < n; i++) { const tag = r.u24(), k = r.u8(), o = r.u32(); if (tag === 0x30 && !(k & 2)) at = o; } }
  const real = f === 'gbar' ? 'rgba8' : f === 'rgba12' ? 'rgba16' : f, one = bytes(real, w, h), faces = fl & 0x4000 ? (min < 5 && first !== 0xffff ? 7 : 6) : 1; for (let i = Math.min(mc, 16) - 1; i > 0; i--) at += bytes(real, Math.max(1, w >> i), Math.max(1, h >> i)) * Math.max(1, depth >> i) * frames * faces;
  if (at + one * .1 > b.length) throw new Error('cut short'); const get = async (n: number, c = 0, z = 0): Promise<Px> => { const d = b.subarray(at + ((n * faces + c) * depth + z) * one); if (f === 'gbar') return masked(d, w, h, 4, [0xff000000, 0xff, 0xff00, 0xff0000]); if (f === 'rgba12') { const q = new Reader(enough(d, one)), v = new Float32Array(w * h * 4); for (let i = 0; i < v.length; i++) v[i] = q.u16() / 4096; return tone(v, px(w, h)); } return any(f, d, w, h); };
  const facts = { Dimensions: `${w} × ${h}`, Compression: packed(f), Version: `7.${min}` };
  if (faces >= 6) { const s: Px[] = []; for (let c = 0; c < 6; c++) s.push(await get(0, c)); return show(cross(s), { ...facts, Faces: 6 }); }
  if (depth > 1) { const s: Px[] = []; for (let z = 0; z < Math.min(depth, 512); z++) s.push(await get(0, 0, z)); return show(grid(s), { ...facts, Depth: depth }); }
  const s: Px[] = []; for (let n = 0; n < Math.min(frames, Math.max(1, Math.floor(1e8 / (w * h)))); n++) { if (n && at + n * one >= b.length) break; s.push(await get(n)); } return film(s, 66, facts);
}

export async function astc(b: Bytes): Promise<Opened> {
  const [, , , , bw, bh, bd] = b, r = new Reader(b, true, 7), w = r.u24(), h = r.u24(), d = r.u24(); if (bd > 1) throw new Error('solid blocks are not known'); const f = `astc${bw}x${bh}`; if (!ASTC.includes(f.slice(4))) throw new Error('unknown block size'); const n = size(f, w, h);
  return stack(f, w, h, 1, 1, Math.max(1, d), (_l, _c, z) => b.subarray(16 + z * n));
}
export async function pkm(b: Bytes): Promise<Opened> {
  const r = new Reader(b, false, 6), code = r.u16(); r.skip(4); const w = r.u16(), h = r.u16(), f = ['etc1', 'etc2', 'etc2a8', 'etc2a8', 'etc2a1', 'eacr', 'eacrg', 'eacrs', 'eacrgs'][code]; if (!f) throw new Error('unknown layout'); return stack(f, w, h, 1, 1, 1, () => b.subarray(16));
}
export async function crn(b: Bytes): Promise<Opened> {
  const r = new Reader(b, false, 12), w = r.u16(), h = r.u16(); r.u8(); const faces = r.u8(), code = r.u8(), f = ['bc1x', 'bc2', 'bc3', 'bc3', 'bc3', 'bc3', 'bc3', 'bc5', 'bc5', 'bc4', 'etc1', 'etc2', 'etc2a8', 'etc1', 'etc2a8'][code]; if (!f) throw new Error('unknown layout'); px(w, h);
  const { texture } = await import('./wasm.ts'), t = await texture() as unknown as Record<string, (d: Uint8Array, l: number) => Uint8Array | null>, tries: Px[] = [];
  // Unity changed the bit stream without changing the header, so both readings are tried and the calmer picture is the true one.
  for (const k of code > 9 ? ['unpack_unity_crunch'] : ['unpack_crunch', 'unpack_unity_crunch']) try { const d = t[k](b as Uint8Array, 0); if (d) tries.push(await any(f, d.slice(), w, h)); } catch { /* the other one */ }
  const rough = (p: Px) => { let s = 0; const a = p.rgba; for (let i = 0; i + 7 < a.length; i += 4) s += Math.abs(a[i] - a[i + 4]) + Math.abs(a[i + 1] - a[i + 5]) + Math.abs(a[i + 2] - a[i + 6]); return s; }; if (!tries.length) throw new Error('damaged'); tries.sort((a, c) => rough(a) - rough(c)); return show(tries[0], { Compression: `Crunched ${packed(f)}`, Faces: faces > 1 ? faces : undefined });
}

const GD = ['l8', 'la8', 'r8', 'rg8', 'rgb8', 'rgba8', 'rgba4', 'rgb565', 'r32f', 'rg32f', 'rgb32f', 'rgba32f', 'r16f', 'rg16f', 'rgb16f', 'rgba16f', 'rgb9e5', 'bc1', 'bc2', 'bc3', 'bc4', 'bc5', 'bc7', 'bc6hs', 'bc6h'], GD3 = [...GD, 'pvrtc2', 'pvrtc2', 'pvrtc4', 'pvrtc4', 'etc1', 'eacr', 'eacrs', 'eacrg', 'eacrgs', 'etc2', 'etc2a8', 'etc2a1'], GD4 = [...GD, 'etc1', 'eacr', 'eacrs', 'eacrg', 'eacrgs', 'etc2', 'etc2a8', 'etc2a1', 'etc2a8', 'bc3', 'astc4x4', 'astc4x4', 'astc8x8', 'astc8x8'];
export async function godot(b: Bytes, id: string): Promise<Opened> {
  const r = new Reader(b, true, 4);
  if (id === 'stex') { const w = r.u16(), cw = r.u16(), h = r.u16(), ch = r.u16(); r.u32(); const df = r.u32(); if (df & 0x300000) { r.u32(); const n = r.u32(); r.skip(4); return wrapped(r.bytes(n - 4), {}, w, h); } const f = GD3[df & 0xfffff]; if (!f) throw new Error('unknown layout'); void cw; void ch; return stack(f, w, h, 1, 1, 1, () => b.subarray(r.pos)); }
  r.u32(); r.skip(28); const kind = r.u32(), w = r.u16(), h = r.u16(); r.u32(); const f = GD4[r.u32()];
  if (kind === 1 || kind === 2) return wrapped(r.bytes(r.u32()), {}, w, h); if (kind === 3) { const n = r.u32(), d = r.bytes(n), k = d[0] === 0x73 ? 0 : d[4] === 0x73 ? 4 : d[0] === 0xab ? 0 : 4; return d[k] === 0xab ? ktx2(d.subarray(k)) : basis(d.subarray(k)); }
  if (!f) throw new Error('unknown layout'); return stack(f, w, h, 1, 1, 1, () => b.subarray(r.pos));
}
