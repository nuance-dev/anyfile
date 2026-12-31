import type { Bytes } from '../../core/types.ts';
import { Reader, ascii, decodeText } from '../../core/bytes.ts';
import { clamp16, fits, named, pcm, planes, tags, type Sound } from './pcm.ts';
import { dfpwm, g722, g726, oki } from './g72x.ts';
import { join } from './shorten.ts';
import { bytesOf } from './wasm.ts';

type Pkg = (b: Uint8Array) => Promise<{ channelData: Float32Array[]; sampleRate: number }>;
const run = async (p: Promise<{ default: unknown }>, b: Bytes): Promise<Sound> => { const r = await ((await p).default as Pkg)(b.slice()); return { rate: r.sampleRate, ch: r.channelData }; }, SHORT = 'This sound is damaged';
export const wavpack = async (b: Bytes): Promise<Sound> => { const t = tags(b), s = await run(import('@audio/decode-wavpack'), b.subarray(t.start)); return { ...s, ...named(t) }; };
export const musepack = async (b: Bytes): Promise<Sound> => { const t = tags(b), s = await run(import('@audio/decode-mpc'), b.subarray(t.start, t.end)); return { ...s, ...named(t) }; };
export const amr = (b: Bytes) => { if (/^#!AMR(-WB)?_MC/.test(ascii(b, 0, 12))) throw new Error('This sound uses a packing that cannot be read yet'); return run(import('@audio/decode-amr'), b); };
export async function gsm(b: Bytes): Promise<Sound> { const n = Math.floor(b.length / 33); let good = 0; for (let i = 0; i < n; i++) if (b[i * 33] >> 4 === 13) good++; if (!n || good < n) throw new Error('This is not a phone recording'); return run(import('@audio/decode-gsm'), b.subarray(0, n * 33)); }

/** Speex in Ogg. */
export async function speex(b: Bytes): Promise<Sound> {
  const packs: Bytes[] = []; let p = 0, part: Bytes[] = [], end = 0; const serial = ascii(b, 14, 4); while (p + 27 < b.length && ascii(b, p, 4) === 'OggS') { const n = b[p + 26]; let q = p + 27 + n; const mine = ascii(b, p + 14, 4) === serial, v = new Reader(b, true, p + 6).i64(); if (mine && v > 0) end = v; for (let i = 0; i < n; i++) { const l = b[p + 27 + i]; if (mine) { part.push(b.subarray(q, Math.min(b.length, q + l))); if (l < 255) { let m = 0; for (const x of part) m += x.length; const o = new Uint8Array(m); m = 0; for (const x of part) { o.set(x, m); m += x.length; } packs.push(o); part = []; } } q += l; } p = q; }
  const h = packs[0]; if (!h || ascii(h, 0, 8) !== 'Speex   ' || h.length < 80) throw new Error(SHORT); const r = new Reader(h, true, 36), rate = r.u32(), mode = r.u32(); r.skip(4); const ch = r.u32(); r.skip(4); const size = r.u32(); r.skip(4); const per = r.u32() || 1, extra = r.u32(); if (mode > 2 || !(ch === 1 || ch === 2) || per > 20 || rate < 4000 || rate > 96000) throw new Error(SHORT);
  const wasm = await bytesOf(new URL('../../../node_modules/@caitun/speex/dist/wasm/speex-wasm.wasm', import.meta.url)), [{ SpeexDecoder }, mod] = await Promise.all([import('@caitun/speex'), import('@caitun/speex/wasm/speex-wasm.js')]);
  const make = mod.default as (o: object) => Promise<unknown>, dec = await SpeexDecoder.create({ sampleRate: [8000, 16000, 32000][mode], moduleFactory: () => make({ instantiateWasm: (imp: WebAssembly.Imports, ok: (i: WebAssembly.Instance) => void) => { void WebAssembly.instantiate(wasm as BufferSource, imp).then(x => ok((x as unknown as WebAssembly.WebAssemblyInstantiatedSource).instance)); return {}; } }) } as object);
  const out: Float32Array[] = [], side: number[] = []; try { for (const x of packs.slice(2 + extra)) if (x.length && x.length <= 512) for (const f of frames(x, mode, per, ch === 2, side)) out.push(dec.decode(f)); } finally { dec.close(); } if (!out.length) throw new Error(SHORT); let s = join(out); if (end > 0 && end < s.length && s.length - end < size * per * 2) s = s.slice(0, end);
  const c = packs[1], tag = (k: string) => { const m = c ? decodeText(c).match(new RegExp(`${k}=([^\\x00-\\x1f]+)`, 'i')) : null; return m?.[1]; }; return { rate: [8000, 16000, 32000][mode], ch: ch === 2 ? spread(s, out.map(x => x.length), side) : [s], title: tag('title'), artist: tag('artist') };
}
/** Stereo is one voice plus, for every frame, how far it leans to a side. */
function spread(s: Float32Array, sizes: number[], side: number[]): Float32Array[] {
  const l = new Float32Array(s.length), r = new Float32Array(s.length); let bal = 1, e = .5, a = 1, b = 1, p = 0; sizes.forEach((n, f) => { const v = side[f] ?? -1; if (v >= 0) { bal = Math.exp((v >> 7 ? -1 : 1) * .25 * (v >> 2 & 31)); e = [.25, .315, .397, .5][v & 3]; } const right = 1 / Math.sqrt(e * (1 + bal)), left = Math.sqrt(bal) * right; for (const z = Math.min(s.length, p + n); p < z; p++) { a = .98 * a + .02 * left; b = .98 * b + .02 * right; l[p] = a * s[p]; r[p] = b * s[p]; } }); return [l, r];
}
const NB = [5, 43, 119, 160, 220, 300, 364, 492, 79], WB = [4, 36, 112, 192, 352];
/** A packet can hold several frames that end in the middle of a byte; the decoder takes one at a time. */
function frames(x: Bytes, mode: number, per: number, two: boolean, side: number[]): Bytes[] {
  if (per === 1 && !two) return [x]; const n = x.length * 8, at = (p: number, k: number) => { let v = 0; for (let i = 0; i < k; i++) v = v << 1 | (p + i < n ? x[p + i >> 3] >> 7 - (p + i & 7) & 1 : 1); return v; }, out: Bytes[] = []; let p = 0;
  for (let f = 0; f < per && p < n; f++) { const s = p; if (at(p, 1)) break; let q = p, lean = -1; for (;;) { if (at(q, 1)) { const w = WB[at(q + 1, 3)] ?? 4; q += w; continue; } const m = at(q + 1, 4); if (m === 15) break; if (m === 14) { const id = at(q + 5, 4); if (id === 9) lean = at(q + 9, 8); q += 9 + [1, 1, 4, 4, 4, 4, 4, 4, 8, 8, 16, 16, 32, 32, 64, 64][id]; continue; } if (m === 13) { q += 10 + at(q + 5, 5) * 8 + 4 - 5; continue; } if (m > 8) return out; q += NB[m]; break; } for (let l = 0; l < mode && at(q, 1); l++) q += WB[at(q + 1, 3)] ?? 4; const o = new Uint8Array(q - s + 7 + 5 >> 3); for (let i = 0; i < q - s; i++) if (at(s + i, 1)) o[i >> 3] |= 128 >> (i & 7); for (let i = q - s, k = 0; i < o.length * 8; i++, k++) if (k) o[i >> 3] |= 128 >> (i & 7); out.push(o); side.push(lean); if (q <= p) break; p = q; }
  return out;
}

/** How rough a curve is: real sound moves little from one sample to the next, wrong guesses do not. */
const rough = (s: Float32Array) => { let d = 0, e = 1e-9; for (let i = 1; i < s.length; i++) { d += (s[i] - s[i - 1]) ** 2; e += s[i] ** 2; } return d / e; };
const sure = (s: Float32Array, most = .9) => { let e = 0; for (const x of s) e = Math.max(e, Math.abs(x)); if (e < .002 || rough(s) > most) throw new Error('This is not the sound its name says'); return s; };
export function adpcm(b: Bytes, ext: string): Sound {
  if (ext === 'g722') return { rate: 16000, ch: [sure(g722(b.subarray(0, 2e7)))] }; const set = ext === 'g721' ? [4] : ext === 'g723' ? [3, 5] : [4, 2, 3, 5]; let best = Infinity, pick: [number, boolean] = [4, false]; for (const n of set) for (const low of [false, true]) { const v = rough(g726(b, n, low, 40000)); if (v < best * .97) { best = v; pick = [n, low]; } }
  return { rate: 8000, ch: [sure(g726(b.subarray(0, 2e7), ...pick))], facts: { Packing: `${pick[0] * 8} kbit/s` } };
}
export function dialogic(b: Bytes): Sound { if (/^(VOX |#|\{|<)/.test(ascii(b, 0, 4)) || ascii(b, 0, 6) === 'Voxel ') throw new Error('This is not a phone recording'); const s = oki(b.subarray(0, 2e7)); let hit = 0; for (const x of s) if (Math.abs(x) > .99) hit++; if (hit > s.length * .02) throw new Error('This is not a phone recording'); return { rate: 8000, ch: [sure(s)] }; }
export const tape = (b: Bytes): Sound => ({ rate: 48000, ch: [sure(dfpwm(b), .5)] });

/** Quite OK Audio. */
export function qoa(b: Bytes): Sound {
  const r = new Reader(b, false, 4), all = r.u32(), ch = b[8], rate = b[9] << 16 | b[10] << 8 | b[11]; if (!(ch > 0 && ch <= 8) || !rate) throw new Error(SHORT); const n = Math.min(all ? fits(all, ch) : 1e9, Math.ceil(b.length / 8 / ch) * 20), out = planes(ch, n), W = Array.from({ length: ch }, () => new Int32Array(8)); let at = 0, p = 8;
  const D = Array.from({ length: 16 }, (_, s) => { const f = Math.round((s + 1) ** 2.75); return [.75, -.75, 2.5, -2.5, 4.5, -4.5, 7, -7].map(m => m < 0 ? -Math.round(-m * f) : Math.round(m * f)); });
  while (p + 8 + ch * 16 <= b.length && at < n) { const m = b[p + 4] << 8 | b[p + 5]; if (b[p] !== ch || !m || m > 5120) break; let q = p + 8; for (let c = 0; c < ch; c++) for (let i = 0; i < 8; i++, q += 2) W[c][i] = (b[q] << 8 | b[q + 1]) << 16 >> 16;
    for (let s = 0; s < m; s += 20) for (let c = 0; c < ch; c++, q += 8) { if (q + 8 > b.length) { at += s; return { rate, ch: out.map(o => o.slice(0, at)) }; } const w = W[c], t = D[b[q] >> 4], o = out[c]; for (let i = 0; i < 20; i++) { const bit = 4 + i * 3, y = q + (bit >> 3), v = (b[y] << 8 | (b[y + 1] ?? 0)) >> 13 - (bit & 7) & 7; if (s + i >= m) break; let e = 0; for (let k = 0; k < 4; k++) e += Math.imul(w[k], w[4 + k]); const d = t[v], z = clamp16((e >> 13) + d), g = d >> 4; for (let k = 0; k < 4; k++) w[4 + k] += w[k] < 0 ? -g : g; w[0] = w[1]; w[1] = w[2]; w[2] = w[3]; w[3] = z; if (at + s + i < n) o[at + s + i] = z / 32768; } } at += m; p = q; }
  if (!at) throw new Error(SHORT); return { rate, ch: at < n ? out.map(o => o.slice(0, at)) : out, frames: all > n && at >= n ? all : undefined };
}

/* Sony */
const wave3 = async (d: Bytes, block: number, joint: boolean): Promise<Sound> => { const { createWave, decodeWavePcm } = await import('carta3'), kbps = block === 384 ? 132 : block === 304 ? 105 : block === 192 ? 66 : 0; if (!kbps || kbps === 66 !== joint) throw new Error('This sound uses a packing that cannot be read yet'); const f = Array.from({ length: Math.min(Math.floor(d.length / block), 40000) }, (_, i) => d.slice(i * block, i * block + block)); if (f.length < 2) throw new Error(SHORT); return { rate: 44100, ch: decodeWavePcm(createWave(f, { bitrateKbps: kbps })) }; };
export async function atrac3(b: Bytes): Promise<Sound> {
  const r = new Reader(b, true, 12); let f = 0, d: Bytes | null = null; while (r.left >= 8) { const id = r.str(4), n = r.u32(); if (id === 'fmt ') f = r.pos; if (id === 'data') d = b.subarray(r.pos, r.pos + n); r.skip(n + (n & 1)); } if (!f || !d) throw new Error(SHORT); const tag = r.seek(f).u16(), ch = r.u16(), rate = r.u32(), block = r.seek(f + 12).u16(); if (tag !== 0x270 || ch !== 2 || rate !== 44100) throw new Error('This sound uses a newer packing from Sony that cannot be read yet'); return wave3(d, block, r.seek(f + 24).u16() !== 0);
}
export async function oma(b: Bytes): Promise<Sound> {
  const x = b.slice(); let at = 0, t: ReturnType<typeof tags> | null = null; if (/^ea3/i.test(ascii(b, 0, 3))) { x.set([73, 68, 51]); t = tags(x); at = t.start; } if (ascii(b, at, 3) !== 'EA3') { const p = ascii(b, at, 4096).indexOf('EA3'); if (p < 0) throw new Error(SHORT); at += p; } const id = b[at + 6] << 8 | b[at + 7]; if (id !== 0xffff && id !== 0xff80) throw new Error('This song is locked to the player it was bought for'); const kind = b[at + 32], p = b[at + 33] << 16 | b[at + 34] << 8 | b[at + 35], d = b.subarray(at + 96); if (kind === 4) return { rate: 44100, ch: pcm(d, 's16', 2, true), ...t && named(t) };
  if (kind !== 0 || (p >> 13 & 7) !== 1) throw new Error('This song uses a newer packing from Sony that cannot be read yet'); return { ...await wave3(d, (p & 0x3ff) * 8, !!(p >> 17 & 1)), ...t && named(t) };
}
export async function minidisc(b: Bytes): Promise<Sound> { const { decodeAeaPcm } = await import('carta1'), x = b.subarray(0, 2048 + 212 * 100000).slice(), v = new DataView(x.buffer), ch = x[264], units = Math.floor((x.length - 2048) / 212 / (ch || 1)); if (v.getUint32(268, true) || v.getUint32(272, true)) { v.setUint32(268, 0, true); v.setUint32(272, 0, true); } if (units < 1) throw new Error(SHORT); return { rate: 44100, ch: await decodeAeaPcm(x), title: ascii(b, 4, 256).replace(/\0[^]*/, '').trim() }; }
