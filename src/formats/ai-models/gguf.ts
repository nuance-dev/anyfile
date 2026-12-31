import { Reader } from '../../core/bytes.ts';
import { source } from '../../core/far.ts';
import type { Bytes, Cell, Far, Input, Json, Opened, View } from '../../core/types.ts';
import { show } from './show.ts';
import { numbers, total, type Tensor } from './tensors.ts';

// number, name, values in a block, bytes in a block
const KIND = new Map('0 float32 1 4;1 float16 1 2;2 Q4_0 32 18;3 Q4_1 32 20;6 Q5_0 32 22;7 Q5_1 32 24;8 Q8_0 32 34;9 Q8_1 32 40;10 Q2_K 256 84;11 Q3_K 256 110;12 Q4_K 256 144;13 Q5_K 256 176;14 Q6_K 256 210;15 Q8_K 256 292;16 IQ2_XXS 256 66;17 IQ2_XS 256 74;18 IQ3_XXS 256 98;19 IQ1_S 256 50;20 IQ4_NL 32 18;21 IQ3_S 256 110;22 IQ2_S 256 82;23 IQ4_XS 256 136;24 int8 1 1;25 int16 1 2;26 int32 1 4;27 int64 1 8;28 float64 1 8;29 IQ1_M 256 56;30 bfloat16 1 2;34 TQ1_0 256 54;35 TQ2_0 256 66;39 MXFP4 32 17;40 NVFP4 64 36;41 Q1_0 128 18'.split(';').map(s => { const [n, name, a, b] = s.split(' '); return [+n, { name, per: +a, bytes: +b }] as const; }));
const FTYPE: Record<number, string> = Object.fromEntries('0 float32;1 float16;2 Q4_0;3 Q4_1;7 Q8_0;8 Q5_0;9 Q5_1;10 Q2_K;11 Q3_K_S;12 Q3_K_M;13 Q3_K_L;14 Q4_K_S;15 Q4_K_M;16 Q5_K_S;17 Q5_K_M;18 Q6_K;19 IQ2_XXS;20 IQ2_XS;21 Q2_K_S;22 IQ3_XS;23 IQ3_XXS;24 IQ1_S;25 IQ4_NL;26 IQ3_S;27 IQ3_M;28 IQ2_S;29 IQ2_M;30 IQ4_XS;31 IQ1_M;32 bfloat16;36 TQ1_0;37 TQ2_0;38 MXFP4;39 NVFP4;40 Q1_0'.split(';').map(s => s.split(' ')));

function values(type: number, b: Bytes, n: number): ArrayLike<number> | null {
  const k = KIND.get(type); if (!k) return null; if (k.per === 1) return numbers(k.name, b, n); if ((type !== 2 && type !== 8) || n % 32) return null; const out = new Float32Array(n), r = new Reader(b);
  for (let i = 0; i < n; i += 32) { const d = r.f16(); if (type === 8) for (let j = 0; j < 32; j++) out[i + j] = r.i8() * d; else for (let j = 0; j < 16; j++) { const q = r.u8(); out[i + j] = ((q & 15) - 8) * d; out[i + j + 16] = ((q >> 4) - 8) * d; } } return out;
}
function tensor(name: string, ne: number[], type: number, at: number, file: Far): Tensor { const k = KIND.get(type), shape = ne.slice().reverse(), n = total(ne), size = k ? n / k.per * k.bytes : undefined; return { name, shape, type: k?.name ?? `type ${type}`, size, data: size !== undefined && at + size <= file.size ? most => n > most ? null : values(type, file.get(at, size), n) : undefined }; }

const TOKEN = ['', 'word', 'unknown', 'control', 'special', 'unused', 'byte'];
export const wordsView = (rows: Cell[][], header: string[], total = rows.length): View => ({ kind: 'table', sheets: [{ name: 'Words', header: true, rows: [header, ...rows], total: total + 1 }] });
/** Byte-level vocabularies write every byte as a letter; this turns them back. */
export const unbyte = (() => { const back = new Map<string, number>(); let n = 0; for (let b = 0; b < 256; b++) back.set(String.fromCharCode(b >= 33 && b <= 126 || b >= 161 && b <= 172 || b >= 174 ? b : 256 + n++), b); const d = new TextDecoder(); return (s: string) => { const out: number[] = []; for (const c of s) { const b = back.get(c); if (b === undefined) return s; out.push(b); } return d.decode(Uint8Array.from(out)); }; })();

export async function gguf(input: Input): Promise<Opened> {
  const all = source(input); for (let n = 2 ** 24; n < all.size; n *= 8) try { return await read(all.get(0, n), all); } catch { /* the list of weights is longer than this */ } return read(all.get(0, all.size), all);
}
async function read(bytes: Bytes, all: Far): Promise<Opened> {
  const r = new Reader(bytes); r.skip(4); const v = r.u32(), big = v > 0xffff; if (big) { r.le = false; r.seek(4).u32(); } const ver = big ? 0 : v, len = () => ver === 1 ? r.u32() : r.u64(), str = () => new TextDecoder().decode(r.bytes(len())), nt = len(), nk = len(); if (nt > 1e6 || nk > 1e6) throw new Error('This file is damaged');
  const val = (t: number, d = 0): any => { switch (t) { case 0: return r.u8(); case 1: return r.i8(); case 2: return r.u16(); case 3: return r.i16(); case 4: return r.u32(); case 5: return r.i32(); case 6: return +r.f32().toPrecision(7); case 7: return r.u8() !== 0; case 8: return str(); case 10: return r.u64(); case 11: return r.i64(); case 12: return r.f64(); case 9: { const k = r.u32(), n = len(); if (n > r.left || d > 3) throw new Error('This file is cut short or damaged'); const a: any[] = []; for (let i = 0; i < n; i++) a.push(val(k, d + 1)); return a; } default: throw new Error('This file is damaged'); } };
  const kv: Record<string, any> = {}; for (let i = 0; i < nk; i++) { const k = str(); kv[k] = val(r.u32()); } const info: [string, number[], number, number][] = []; for (let i = 0; i < nt; i++) { const n = str(), d = r.u32(); if (d > 8) throw new Error('This file is damaged'); const ne = Array.from({ length: d }, () => len()); info.push([n, ne, r.u32(), r.u64()]); }
  const al = kv['general.alignment'] || 32, base = Math.ceil(r.pos / al) * al, weights = info.map(([n, ne, t, at]) => tensor(n, ne, t, base + at, all)), a = kv['general.architecture'], g = (k: string) => kv[`${a}.${k}`], num = (x: any) => typeof x === 'number' ? x.toLocaleString('en-US') : undefined;
  const words: string[] = kv['tokenizer.ggml.tokens'] ?? [], score: number[] = kv['tokenizer.ggml.scores'] ?? [], type: number[] = kv['tokenizer.ggml.token_type'] ?? [], gpt = kv['tokenizer.ggml.model'] === 'gpt2', details: Record<string, Json> = {}; for (const [k, x] of Object.entries(kv)) details[k] = Array.isArray(x) && x.length > 60 ? `${x.length.toLocaleString('en-US')} values` : x;
  const some = score.some(x => x), kinds = type.some(t => t !== 1), also = words.length ? [{ name: 'Words', view: wordsView(words.map((w, i): Cell[] => [i, gpt ? unbyte(w) : w.replace(/▁/g, ' '), ...some ? [score[i] ?? null] : [], ...kinds ? [TOKEN[type[i]] ?? ''] : []]), ['Number', 'Text', ...some ? ['Score'] : [], ...kinds ? ['Kind'] : []]) }] : [];

  return show({ weights, also, details, facts: { Model: kv['general.name'], Family: a, Size: kv['general.size_label'], Quantization: weights.length ? FTYPE[kv['general.file_type']] : undefined, 'Context length': num(g('context_length')), Blocks: g('block_count'), 'Attention heads': typeof g('attention.head_count') === 'number' ? g('attention.head_count') : undefined, 'Embedding size': num(g('embedding_length')), Vocabulary: words.length ? words.length.toLocaleString('en-US') : undefined, Licence: kv['general.license'], Adapter: kv['general.type'] === 'adapter' ? 'yes' : undefined, Note: weights.some(t => !t.data) ? 'The file is cut short: some weights are missing' : undefined } });
}

/** The formats before GGUF: whisper.cpp files, and the first llama.cpp ones. */
export async function ggml(input: Input): Promise<Opened> {
  const all = source(input), r = new Reader(all.get(0, 2 ** 25)), magic = r.u32(), llama = magic === 0x67676a74 || magic === 0x67676d66, d = new TextDecoder(), broken = () => new Error('This file is cut short or damaged'), words: Cell[][] = [], weights: Tensor[] = [];
  const list = (scored: boolean, n: number) => { if (n > 1e6) throw broken(); for (let i = 0; i < n; i++) { const l = r.u32(); if (l > 4096) throw broken(); const s = d.decode(r.bytes(l)); words.push(scored ? [i, s, r.f32()] : [i, s]); } };
  const tensors = (pad: number) => { for (let p = r.pos; all.size - p > 12;) { const r = new Reader(all.get(p, 2048)), nd = r.u32(), nl = r.u32(), t = r.u32() % 1000; if (nd > 4 || nl > 1024 || !KIND.has(t)) throw broken(); const ne = Array.from({ length: nd }, () => r.u32()), name = d.decode(r.bytes(nl)), q = p + r.pos, at = pad ? Math.ceil(q / pad) * pad : q, w = tensor(name, ne, t, at, all); weights.push(w); p = at + w.size!; if (weights.length > 1e5) throw broken(); } };
  if (llama) {
    const v = r.u32(), [nv, embd, , heads, layers, , f] = Array.from({ length: 7 }, () => r.u32()); if (nv > 1e6 || layers > 2000) throw broken(); list(v >= 1, nv); tensors(magic === 0x67676a74 ? 32 : 0);
    return show({ weights, also: [{ name: 'Words', view: wordsView(words, ['Number', 'Text', 'Score']) }], facts: { Family: 'llama', Quantization: FTYPE[f % 1000], Blocks: layers, 'Attention heads': heads, 'Embedding size': embd, Vocabulary: nv.toLocaleString('en-US') } });
  }
  const h = Array.from({ length: 11 }, () => r.u32()), [nv, actx, astate, ahead, alayer, tctx, , , tlayer, mels, f] = h, nm = r.u32(), nf = r.u32(); if (nm !== mels || nm * nf > 1e6 || nv > 1e6 || alayer > 200) throw new Error('This is not a model this reader knows');
  const bank = numbers('float32', r.bytes(nm * nf * 4), nm * nf)!, n = r.u32(); list(false, n); tensors(0); const size = ({ 4: 'tiny', 6: 'base', 12: 'small', 24: 'medium', 32: 'large' } as Record<number, string>)[alayer];
  const ear: View = { kind: 'chart', x: 'Frequency (Hz)', y: 'Weight', series: Array.from({ length: Math.min(nm, 128) }, (_, i) => ({ x: Float32Array.from({ length: nf }, (_, k) => k * 8000 / (nf - 1)), y: Float32Array.from({ length: nf }, (_, k) => bank[i * nf + k]) })) };
  return show({ weights, also: [{ name: 'Words', view: wordsView(words, ['Number', 'Text']) }, { name: 'Hearing', view: ear }], facts: { Model: `Whisper${size ? ` ${size}` : ''}${nv === 51864 ? ', English only' : ''}`, Precision: FTYPE[f % 1000], 'Sound blocks': alayer, 'Text blocks': tlayer, 'Attention heads': ahead, 'Embedding size': astate, 'Listens to': `${actx / 50} seconds at a time`, 'Longest text': tctx, Vocabulary: nv.toLocaleString('en-US'), Note: weights.length ? undefined : 'This file has the vocabulary but no weights' } });
}

