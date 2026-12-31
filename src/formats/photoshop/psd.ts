// The Photoshop file structure: header, resources, layer records, channel rows. No drawing here.
import { Reader, ascii, inflate } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

export type Row = Uint8Array | Float32Array;                                    // samples on a 0..255 scale, whatever the depth
export interface Mask { top: number; left: number; bottom: number; right: number; back: number; off: boolean; invert: boolean; rendered: boolean; density: number; feather: number; vDensity: number; vFeather: number; real?: Mask }
export interface Layer {
  name: string; top: number; left: number; bottom: number; right: number; chans: { id: number; data: Bytes }[];
  blend: string; opacity: number; fill: number; clip: boolean; hidden: boolean; mask?: Mask; blocks: Map<string, Bytes>; kids?: Layer[]; ranges: Bytes;
}
export interface Doc {
  psb: boolean; w: number; h: number; channels: number; depth: number; mode: number; palette: Bytes; res: Map<number, Bytes>;
  layers: Layer[]; count: number; blocks: Map<string, Bytes>; mergedAlpha: boolean; merged: number; bytes: Bytes; names: string[];
}

const LONG = new Set(['LMsk', 'Lr16', 'Lr32', 'Layr', 'Mt16', 'Mt32', 'Mtrn', 'Alph', 'FMsk', 'lnk2', 'FEid', 'FXid', 'PxSD', 'cinf']);
const isSig = (b: Bytes, p: number) => b[p] === 0x38 && b[p + 1] === 0x42 && (b[p + 2] === 0x49 && b[p + 3] === 0x4d || b[p + 2] === 0x36 && b[p + 3] === 0x34);

export function blocks(r: Reader, end: number, psb: boolean, out = new Map<string, Bytes>()) {
  while (r.pos + 12 <= end) {
    if (!isSig(r.b, r.pos)) { r.skip(1); if (!isSig(r.b, r.pos)) { r.skip(1); if (!isSig(r.b, r.pos)) { r.skip(1); if (!isSig(r.b, r.pos)) break; } } }
    r.skip(4); const key = r.str(4), n = psb && LONG.has(key) ? r.u64() : r.u32(); if (n > end - r.pos) break;
    const data = r.bytes(n); if (!out.has(key)) out.set(key, data);
  }
  return out;
}

function mask(r: Reader, both: boolean): Mask | undefined {
  const n = r.u32(), end = r.pos + n; if (!n) return; const box = () => ({ top: r.i32(), left: r.i32(), bottom: r.i32(), right: r.i32() });
  const flags = (f: number) => ({ off: !!(f & 2), invert: !!(f & 4), rendered: !!(f & 8) }), b = box(), back = r.u8(), f = r.u8(), m: Mask = { ...b, back, ...flags(f), density: 1, feather: 0, vDensity: 1, vFeather: 0 };
  if (both && n >= 36) { const rf = r.u8(), rb = r.u8(), x = box(); m.real = { ...m, real: undefined, ...x, back: rb, ...flags(rf) }; }
  if (f & 16 && r.pos < end) { const p = r.u8(); if (p & 1) m.density = r.u8() / 255; if (p & 2) m.feather = r.f64(); if (p & 4) m.vDensity = r.u8() / 255; if (p & 8) m.vFeather = r.f64(); }
  r.seek(end); return m;
}

function layers(r: Reader, end: number, psb: boolean): { list: Layer[]; alpha: boolean } {
  const c = r.i16(), n = Math.abs(c), list: Layer[] = [], sizes: { id: number; n: number }[][] = [];
  for (let i = 0; i < n && r.pos < end; i++) {
    const top = r.i32(), left = r.i32(), bottom = r.i32(), right = r.i32(), nc = r.u16(), cs: { id: number; n: number }[] = []; if (nc > 80) throw new Error('damaged layers');
    for (let k = 0; k < nc; k++) cs.push({ id: r.i16(), n: psb ? r.u64() : r.u32() });
    r.skip(4); const blend = r.str(4), opacity = r.u8(), clip = r.u8() === 1, flags = r.u8(); r.skip(1); const x = r.u32(), stop = r.pos + x; if (stop > end) throw new Error('damaged layers');
    const m = mask(r, cs.some(c => c.id === -3)), rn = r.u32(), ranges = r.bytes(rn), nl = r.u8(); let name = r.str(nl); r.skip((4 - (nl + 1) % 4) % 4);
    const b = blocks(r, stop, psb), u = b.get('luni'); if (u && u.length >= 4) { const l = new Reader(u, false), k = Math.min(l.u32(), l.left >> 1); name = new TextDecoder('utf-16be').decode(l.bytes(k * 2)).replace(/\0+$/, ''); }
    list.push({ name, top, left, bottom, right, chans: [], blend, opacity: opacity / 255, fill: (b.get('iOpa')?.[0] ?? 255) / 255, clip, hidden: !!(flags & 2), mask: m, blocks: b, ranges }); sizes.push(cs); r.seek(stop);
  }
  list.forEach((l, i) => { for (const s of sizes[i]) { const e = Math.min(r.b.length, r.pos + s.n); l.chans.push({ id: s.id, data: r.b.subarray(Math.min(r.pos, e), e) }); r.seek(e); } });
  return { list, alpha: c < 0 };
}

/** The flat list, bottom first, with folders closed by a hidden divider: folded into a tree. */
function tree(flat: Layer[]): Layer[] {
  const root: Layer[] = [], stack = [root];
  for (const l of flat) {
    const s = l.blocks.get('lsct') ?? l.blocks.get('lsdk'), type = s && s.length >= 4 ? s[3] : 0;
    if (type === 3) stack.push([]);
    else if (type === 1 || type === 2) { l.kids = stack.length > 1 ? stack.pop()! : []; if (s!.length >= 12) l.blend = ascii(s!, 8, 4); stack[stack.length - 1].push(l); }
    else stack[stack.length - 1].push(l);
  }
  while (stack.length > 1) { const k = stack.pop()!; stack[stack.length - 1].push(...k); }
  return root;
}

export function parse(bytes: Bytes): Doc {
  const r = new Reader(bytes, false); if (r.str(4) !== '8BPS') throw new Error('not a Photoshop file');
  const v = r.u16(), psb = v === 2; r.skip(6); const channels = r.u16(), h = r.u32(), w = r.u32(), depth = r.u16(), mode = r.u16();
  if (!w || !h || w > 300000 || h > 300000 || !channels || channels > 56 || ![1, 8, 16, 32].includes(depth)) throw new Error('damaged header');
  const palette = r.bytes(r.u32()), res = new Map<number, Bytes>(), re = r.u32() + r.pos;
  while (r.pos + 12 <= Math.min(re, bytes.length)) { r.skip(4); const id = r.u16(), nl = r.u8(); r.skip(nl + (nl & 1 ? 0 : 1)); const n = r.u32(); if (n > r.left) break; const d = r.bytes(n); if (!res.has(id)) res.set(id, d); r.skip(n & 1); }
  r.seek(re); const doc: Doc = { psb, w, h, channels, depth, mode, palette, res, layers: [], count: 0, blocks: new Map(), mergedAlpha: false, merged: bytes.length, bytes, names: [] };
  if (r.left < 4) return doc;
  const ln = psb ? r.u64() : r.u32(), le = r.pos + ln; doc.merged = le; let flat: Layer[] = [];
  if (ln) try {
    const n = psb ? r.u64() : r.u32(), e = r.pos + n; if (n) { const x = layers(r, Math.min(e, bytes.length), psb); flat = x.list; doc.mergedAlpha = x.alpha; }
    r.seek(e); if (r.pos + 4 <= le) { r.skip(r.u32()); blocks(r, Math.min(le, bytes.length), psb, doc.blocks); }
    const deep = doc.blocks.get('Lr16') ?? doc.blocks.get('Lr32') ?? doc.blocks.get('Layr'); if (!flat.length && deep?.length) { const q = new Reader(deep, false), x = layers(q, deep.length, psb); flat = x.list; doc.mergedAlpha = x.alpha; }
    if (doc.blocks.has('Mtrn') || doc.blocks.has('Mt16') || doc.blocks.has('Mt32')) doc.mergedAlpha = true;
  } catch { /* damaged layers: the finished picture after them may still be whole */ }
  doc.layers = tree(flat); doc.count = flat.filter(l => !l.kids && l.blocks.get('lsct')?.[3] !== 3).length;
  const an = res.get(1045); if (an) { const q = new Reader(an, false); while (q.left >= 4) { const k = q.u32(); if (k * 2 > q.left) break; doc.names.push(new TextDecoder('utf-16be').decode(q.bytes(k * 2)).replace(/\0+$/, '')); } }
  else if (res.get(1006)) { const q = new Reader(res.get(1006)!, false); while (q.left > 1) { const k = q.u8(); if (k > q.left) break; doc.names.push(q.str(k)); } }
  return doc;
}

export function unpack(b: Bytes, p: number, end: number, out: Uint8Array) {
  let o = 0; end = Math.min(end, b.length);
  while (p < end && o < out.length) { let n = b[p++]; if (n < 128) { n++; for (; n && p < end && o < out.length; n--) out[o++] = b[p++]; } else if (n > 128) { const v = b[p++]; for (n = 257 - n; n && o < out.length; n--) out[o++] = v; } }
  out.fill(0, o);
}

/** Rows of planar samples, decoded when asked for. `data` starts at the compression word. */
export async function rows(data: Bytes, w: number, h: number, planes: number, depth: number, psb: boolean) {
  const comp = data[0] << 8 | data[1], stride = depth === 1 ? w + 7 >> 3 : w * depth / 8, v = new DataView(data.buffer, data.byteOffset, data.byteLength); let src = data.subarray(2), at: Float64Array | null = null, whole = true;
  if (data.length < 2 || comp > 3) throw new Error('unknown packing');
  if (comp === 1) { const k = psb ? 4 : 2, n = planes * h; if (2 + n * k > data.length) throw new Error('cut short'); at = new Float64Array(n + 1); at[0] = 2 + n * k; for (let i = 0; i < n; i++) at[i + 1] = at[i] + (psb ? v.getUint32(2 + i * 4) : v.getUint16(2 + i * 2)); whole = at[n] <= data.length + 1; }
  else { if (comp > 1) src = await inflate(src, 'deflate', stride * h * planes); whole = src.length >= stride * h * planes; }
  const line = new Uint8Array(stride), lv = new DataView(line.buffer), tmp = new Uint8Array(stride);
  const read = (c: number, y: number, out: Row) => {
    const i = c * h + y;
    if (at) unpack(data, at[i], at[i + 1], line); else { const s = src.subarray(i * stride, (i + 1) * stride); line.set(s); line.fill(0, s.length); }
    if (comp === 3) {
      if (depth === 8) for (let x = 1; x < w; x++) line[x] += line[x - 1];
      else if (depth === 16) for (let x = 1; x < w; x++) lv.setUint16(x * 2, lv.getUint16(x * 2) + lv.getUint16(x * 2 - 2) & 65535);
      else if (depth === 32) { for (let x = 1; x < stride; x++) line[x] += line[x - 1]; tmp.set(line); for (let x = 0; x < w; x++) { line[x * 4] = tmp[x]; line[x * 4 + 1] = tmp[x + w]; line[x * 4 + 2] = tmp[x + 2 * w]; line[x * 4 + 3] = tmp[x + 3 * w]; } }
    }
    if (depth === 8) out.set(line); else if (depth === 16) for (let x = 0; x < w; x++) out[x] = (line[x * 2] << 8 | line[x * 2 + 1]) / 257;
    else if (depth === 32) for (let x = 0; x < w; x++) out[x] = lv.getFloat32(x * 4) * 255; else for (let x = 0; x < w; x++) out[x] = line[x >> 3] >> (7 - (x & 7)) & 1 ? 0 : 255;
    return out;
  };
  return { read, whole };
}
export const row = (depth: number, w: number): Row => depth > 8 ? new Float32Array(w) : new Uint8Array(w);
