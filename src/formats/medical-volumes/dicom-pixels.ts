// Pixels out of a DICOM file, whatever they were packed with.
import { concat, inflate, Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { jpeg } from './jpeg.ts';
import { fn, load, nums, once, room, type Kind, type Nums } from './kit.ts';
import type { Fields } from './dicom-read.ts';

interface Info { width: number; height: number; bitsPerSample: number; componentCount: number; isSigned?: boolean }
interface Dec { getEncodedBuffer(n: number): Uint8Array; getDecodedBuffer(): Uint8Array; decode(): void; getFrameInfo(): Info; getInterleaveMode?(): number; delete(): void }
type New = new () => Dec; type Boot = (o: object) => Promise<Record<string, New>>; const quiet = { print() {}, printErr() {} };
const LS = once(async () => (await fn<Boot>(await import('@cornerstonejs/codec-charls/decodewasmjs'))({ wasmBinary: await load(new URL('../../../node_modules/@cornerstonejs/codec-charls/dist/charlswasm_decode.wasm', import.meta.url)), ...quiet })).JpegLSDecoder);
const J2 = once(async () => (await fn<Boot>(await import('@cornerstonejs/codec-openjpeg/decodewasmjs'))({ wasmBinary: await load(new URL('../../../node_modules/@cornerstonejs/codec-openjpeg/dist/openjpegwasm_decode.wasm', import.meta.url)), ...quiet })).J2KDecoder);
const HT = once(async () => (await fn<Boot>(await import('@cornerstonejs/codec-openjph/wasmjs'))({ wasmBinary: await load(new URL('../../../node_modules/@cornerstonejs/codec-openjph/dist/openjphjs.wasm', import.meta.url)), ...quiet })).HTJ2KDecoder);

/** Interleaved samples of one frame. ycc: still in brightness and colour difference. */
export interface Frame { a: Nums; ycc: boolean; bits?: number }
export interface Pixels { w: number; h: number; n: number; spp: number; bits: number; stored: number; signed: boolean; photo: string; frame(i: number): Promise<Frame>; film?: Bytes; float: boolean; allocated: number }

function rle(b: Bytes, size: number, per: number): Uint8Array {
  const r = new Reader(b), k = r.u32(), at = Array.from({ length: 15 }, () => r.u32()), n = size * per, out = new Uint8Array(n); if (k < 1 || k > 15) throw new Error('the picture inside is damaged');
  // Each segment is one byte of one colour, the high byte first
  for (let s = 0; s < k && s < per; s++) { let p = at[s], q = 0; const end = s + 1 < k ? at[s + 1] : b.length; while (p < end && q < size) { const c = b[p++]; if (c < 128) { const m = Math.min(c + 1, size - q, b.length - p); for (let i = 0; i < m; i++) out[(q + i) * per + s] = b[p + i]; q += c + 1; p += c + 1; } else if (c > 128) { const v = b[p++], m = Math.min(257 - c, size - q); for (let i = 0; i < m; i++) out[(q + i) * per + s] = v; q += 257 - c; } } } return out;
}
/** Runs of planes to runs of colours. */
const weave = (a: Nums, spp: number): Nums => { const n = Math.floor(a.length / spp), o = new (a.constructor as Uint8ArrayConstructor)(n * spp); for (let c = 0; c < spp; c++) for (let i = 0; i < n; i++) o[i * spp + c] = a[c * n + i]; return o; };

/** A JPEG-LS without its end mark keeps the decoder busy for ever. */
const ends = (b: Bytes) => { for (let i = b.length - 2; i >= Math.max(0, b.length - 16); i--) if (b[i] === 0xff && b[i + 1] === 0xd9) return true; return false; };

async function wasm(D: New, b: Bytes, w: number, h: number): Promise<{ a: Nums; bits: number; n: number }> {
  const d = new D(); try { if (b[1] === 0xd8 && !ends(b)) throw new Error('the picture inside is cut off'); d.getEncodedBuffer(b.length).set(b); try { d.decode(); } catch { throw new Error('the picture inside is damaged'); } const i = d.getFrameInfo(), c = i.componentCount, n = i.width * i.height * c; if (i.width !== w || i.height !== h) throw new Error('the picture inside has another size'); const raw = Uint8Array.from(d.getDecodedBuffer()), a = nums(raw, 0, i.bitsPerSample > 8 ? i.isSigned ? 'i16' : 'u16' : i.isSigned ? 'i8' : 'u8', n); return { a: c > 1 && d.getInterleaveMode?.() === 0 ? weave(a, c) : a, bits: i.bitsPerSample, n: c }; } finally { d.delete(); }
}

export function pixels(s: Fields): Pixels | null {
  const f = s.f, tag = [0x7fe00010, 0x7fe00008, 0x7fe00009].find(t => s.has(t)); if (!tag || !s.num(0x00280010) || !s.num(0x00280011)) return null; const e = s.m.get(tag)!, U = f.syntax.replace('1.2.840.10008.1.2', ''), w = s.num(0x00280011) ?? 0, h = s.num(0x00280010) ?? 0, spp = s.num(0x00280002) ?? 1, alloc = tag === 0x7fe00008 ? 32 : tag === 0x7fe00009 ? 64 : s.num(0x00280100) ?? 16, stored = s.num(0x00280101) ?? alloc, high = s.num(0x00280102) ?? stored - 1, signed = s.num(0x00280103) === 1, photo = s.str(0x00280004) ?? 'MONOCHROME2', plan = s.num(0x00280006) === 1; let n = Math.max(1, parseInt(s.str(0x00280008) ?? '1', 10) || 1); room([w, h, n], 1e11); room([w, h], 4e8); if (spp < 1 || spp > 4) throw new Error('its colours are stored in a way that cannot be read');
  const float = tag !== 0x7fe00010, kind: Kind = float ? alloc === 64 ? 'f64' : 'f32' : `${alloc > 16 && signed ? 'i' : 'u'}${alloc > 8 ? alloc : 8}` as Kind, base = { w, h, spp, bits: alloc, stored, signed, photo, float, allocated: alloc };
  const trim = (a: Nums): Nums => { if (float || alloc > 16) return a; const sh = Math.max(0, high + 1 - stored), m = 2 ** stored - 1; if (!signed) { if (stored === alloc || stored === a.BYTES_PER_ELEMENT * 8) return a instanceof Int16Array ? new Uint16Array(a.buffer, a.byteOffset, a.length) : a; const o = a instanceof Uint8Array ? new Uint8Array(a.length) : new Uint16Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] >> sh & m; return o; } const o = new Int16Array(a.length), k = 32 - stored; for (let i = 0; i < a.length; i++) o[i] = (a[i] >> sh) << k >> k; return o; };
  if (!e.parts) {
    const b = f.b.subarray(e.at, e.at + e.n), half = photo === 'YBR_FULL_422' && spp === 3, bytes = alloc === 1 ? w * h * spp / 8 : w * h * (half ? 2 : spp) * alloc / 8, have = Math.floor(b.length / bytes); const size = Math.ceil(bytes); if (have < n) { if (b.length < size * .02 || !b.length) throw new Error('the picture is cut off'); n = Math.max(1, have + (b.length - have * bytes > bytes * .05 ? 1 : 0)); }
    return { ...base, n, frame: async i => {
      if (alloc === 1) { const o = new Uint8Array(w * h), z = i * w * h; for (let k = 0; k < o.length; k++) o[k] = b[z + k >> 3] >> (z + k & 7) & 1; return { a: o, ycc: false }; }
      let d: Bytes = b.subarray(i * bytes, i * bytes + bytes); if (d.length < bytes) { const o = new Uint8Array(bytes); o.set(d); d = o; } if (alloc === 8 && f.syntax === '1.2.840.10008.1.2.2' && e.vr === 'OW') { const o = new Uint8Array(d.length), z = i * bytes; for (let k = 0; k < o.length; k++) o[k] = b[z + k ^ 1] ?? 0; d = o; }
      if (half) { const o = new Uint8Array(w * h * 3); for (let k = 0, q = 0; q < o.length; k += 4) for (let j = 0; j < 2 && q < o.length; j++) { o[q++] = d[k + j]; o[q++] = d[k + 2]; o[q++] = d[k + 3]; } return { a: o, ycc: true }; }
      const a = trim(nums(d, 0, kind, w * h * spp, f.le)); return { a: plan && spp > 1 ? weave(a, spp) : a, ycc: photo.startsWith('YBR_FULL') };
    } };
  }
  const [bot, ...rest] = e.parts; if (!rest.length) throw new Error('the picture is cut off'); let runs: Bytes[][] = [];
  if (/^\.4\.10[0-9]/.test(U)) return { ...base, n, film: concat(rest), frame: () => { throw new Error('film'); } };
  if (n === 1) runs = [rest]; else if (rest.length === n) runs = rest.map(p => [p]); else {
    const offs = bot.length >= 4 * n ? [...nums(bot, 0, 'u32', n)] : null, starts = offs ? new Set(offs) : null; let pos = 0; for (const p of rest) { const begins = starts ? starts.has(pos) : p[0] === 0xff && (p[1] === 0xd8 || p[1] === 0x4f) || !runs.length; if (begins || !runs.length) runs.push([]); runs[runs.length - 1].push(p); pos += p.length + 8; } }
  n = Math.min(n, runs.length);
  return { ...base, n, frame: async i => {
    const b = runs[i].length === 1 ? runs[i][0] : concat(runs[i]), px = w * h; if (U === '.5') { const by = Math.max(1, alloc >> 3), raw = rle(b, px, spp * by), swapped = nums(raw, 0, kind, px * spp, false); return { a: trim(swapped), ycc: photo.startsWith('YBR_FULL') }; }
    if (U === '.1.98' || f.syntax === '1.2.840.10008.1.2.8.1') { const d = U === '.1.98' ? b : await inflate(b, 'deflate-raw', px * spp * 8 + 1024); if (alloc === 1) { if (d.length * 8 < px) throw new Error('the picture is cut off'); const o = new Uint8Array(px); for (let k = 0; k < px; k++) o[k] = d[k >> 3] >> (k & 7) & 1; return { a: o, ycc: false }; } const a = trim(nums(d, 0, kind, px * spp, true)); return { a: plan && spp > 1 ? weave(a, spp) : a, ycc: photo.startsWith('YBR_FULL') }; }
    const look = b[0] === 0xff && b[1] === 0xd8 ? 0 : 1; // what the bytes are counts for more than what the file calls them
    if (look === 0 && !(b[2] === 0xff && b[3] === 0xf7) && !/^\.4\.8[01]$/.test(U)) {
      const d = jpeg(b); if (!d) { const J = await import('jpeg-js') as unknown as { decode?: Js; default?: { decode: Js } }, r = (J.decode ?? J.default!.decode)(b, { useTArray: true, formatAsRGBA: true, tolerantDecoding: true, maxMemoryUsageInMB: 1500, maxResolutionInMP: 300, colorTransform: false }); if (r.width !== w || r.height !== h) throw new Error('the picture inside has another size'); const o = new Uint8Array(px * spp); for (let k = 0; k < px; k++) for (let c = 0; c < spp; c++) o[k * spp + c] = r.data[k * 4 + c]; return { a: o, ycc: spp === 3 && photo !== 'RGB' }; }
      if (d.w !== w || d.h !== h || d.n !== spp) throw new Error('the picture inside has another size'); const rgb = d.adobe === 0 || d.ids[0] === 82 && d.ids[1] === 71 && d.ids[2] === 66; return { a: trim(d.data), ycc: spp === 3 && (d.adobe === 1 || photo.startsWith('YBR') && !rgb), bits: d.bits };
    }
    const D = /^\.4\.8[01]$/.test(U) || look === 0 ? await LS() : /^\.4\.20[0-9]$/.test(U) ? await HT() : /^\.4\.9[0-3]$/.test(U) ? await J2() : null; if (!D) throw new Error('it is packed in a way that cannot be read'); const r = await wasm(D, b, w, h); if (r.n !== spp) throw new Error('the picture inside has other colours'); return { a: trim(r.a), ycc: photo.startsWith('YBR_FULL'), bits: r.bits };
  } };
}
type Js = (b: Bytes, o: Record<string, unknown>) => { width: number; height: number; data: Uint8Array };
