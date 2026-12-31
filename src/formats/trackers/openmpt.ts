import type { Bytes, Opened, View } from '../../core/types.ts';
import { Roll, sheet } from './roll.ts';

type Fn = (...a: number[]) => number;
interface Lib { HEAPU8: Uint8Array; HEAPF32: Float32Array; UTF8ToString(p: number): string; _malloc: Fn; _free: Fn; [k: `_openmpt_${string}`]: Fn }
let lib: Promise<Lib> | null = null;
// By address: the wasm sits inside this file as text, and a bundler must not rewrite it.
const load = () => lib ??= (async () => { const url = new URL('../../../node_modules/chiptune3/libopenmpt.worklet.js', import.meta.url).href; const { default: make } = await import(/* @vite-ignore */ url) as { default: (o?: object) => Promise<Lib> }; return make({ printErr: () => {}, print: () => {} }); })();
export const RATE = 44100, MOST = 600;
const BLOCK = 256;

export async function module(bytes: Bytes): Promise<Opened> {
  let m: Lib; try { m = await load(); } catch (e) { lib = null; throw e; }
  try { return play(m, bytes); } catch (e) { if (e instanceof WebAssembly.RuntimeError || /abort|memory/i.test(String(e))) lib = null; throw e; }
}

function play(m: Lib, bytes: Bytes): Opened {
  const bag: number[] = [], cstr = (s: string) => { const p = m._malloc(s.length + 1); bag.push(p); for (let i = 0; i < s.length; i++) m.HEAPU8[p + i] = s.charCodeAt(i); m.HEAPU8[p + s.length] = 0; return p; }, text = (p: number) => { if (!p) return ''; const s = m.UTF8ToString(p); m._openmpt_free_string(p); return s; };
  const src = m._malloc(bytes.length); if (!src) throw new Error('not enough memory'); m.HEAPU8.set(bytes, src); const quiet = [0, 0, 0, 0, 0, 0, 0] as const, mod = m._openmpt_module_create_from_memory2(src, bytes.length, ...quiet); m._free(src); if (!mod) throw new Error('This is not a song this app can read');
  try {
    const meta = (k: string) => text(m._openmpt_module_get_metadata(mod, cstr(k))).replace(/\r\n?/g, '\n'), C = m._openmpt_module_get_num_channels(mod), S = m._openmpt_module_get_num_samples(mod), I = m._openmpt_module_get_num_instruments(mod);
    const names = Array.from({ length: Math.min(I || S, 4000) }, (_, i) => text(I ? m._openmpt_module_get_instrument_name(mod, i) : m._openmpt_module_get_sample_name(mod, i)));
    m._openmpt_module_set_repeat_count(mod, 0); const guess = Math.min(MOST, m._openmpt_module_get_duration_seconds(mod) || MOST), L: Float32Array[] = [], R: Float32Array[] = [], out = m._malloc(BLOCK * 8); bag.push(out);
    // The notes are read off the player while it plays, so jumps, delays and tempo changes land where they are heard.
    const roll = new Roll(), ins = new Array<number>(C).fill(0), cell = (p: number, r: number, c: number, k: number) => m._openmpt_module_get_pattern_row_channel_command(mod, p, r, c, k), fresh = new Uint8Array(C), quietFor = new Uint8Array(C), begun = performance.now(); let n = 0, at = '', cut = false, last: { c: number; n: number; t: number }[] = [];
    let bl = new Float32Array(1 << 20), br = new Float32Array(1 << 20), fill = 0; const seal = () => { if (fill) { L.push(bl.slice(0, fill)); R.push(br.slice(0, fill)); fill = 0; } };
    for (let b = 0; ; b++) {
      const got = m._openmpt_module_read_interleaved_float_stereo(mod, RATE, BLOCK, out); if (!got) break; const h = m.HEAPF32, o = out >> 2, t = n / RATE; if (fill + got > bl.length) seal();
      for (let i = 0; i < got; i++) { bl[fill + i] = h[o + i * 2]; br[fill + i] = h[o + i * 2 + 1]; } fill += got; n += got;
      for (const x of last) { const vu = m._openmpt_module_get_current_channel_vu_mono(mod, x.c); roll.on(x.c, x.t, x.n, vu > 0 ? .25 + vu * .9 : .5, ins[x.c], names[ins[x.c] - 1] ?? ''); fresh[x.c] = 1; } last = [];
      const ord = m._openmpt_module_get_current_order(mod), row = m._openmpt_module_get_current_row(mod), key = `${ord}:${row}`;
      if (key !== at) { at = key; const p = m._openmpt_module_get_current_pattern(mod); for (let c = 0; c < C; c++) { const i = cell(p, row, c, 1), k = cell(p, row, c, 0); if (i) ins[c] = i; if (k > 0 && k <= 128) last.push({ c, n: k - 1, t }); else if (k > 128) roll.off(c, t); } }
      else if (b % 6 === 0) for (let c = 0; c < C; c++) if (fresh[c]) { if (m._openmpt_module_get_current_channel_vu_mono(mod, c) < .012) { if (++quietFor[c] > 1) { roll.off(c, t); fresh[c] = 0; quietFor[c] = 0; } } else quietFor[c] = 0; }
      if (n >= MOST * RATE || (b % 512 === 0 && performance.now() - begun > 25000)) { cut = true; break; }
    }
    seal(); if (!n) throw new Error('This song is empty'); const join = (p: Float32Array[]) => { const a = new Float32Array(n); let k = 0; for (const x of p) { a.set(x, k); k += x.length; } return a; }, left = join(L), right = join(R); let top = 0; for (let i = 0; i < n; i++) { const a = Math.abs(left[i]), b = Math.abs(right[i]); if (a > top) top = a; if (b > top) top = b; }
    if (!(top < 100)) throw new Error('This song is damaged'); if (top > 1) for (const c of [left, right]) for (let i = 0; i < n; i++) c[i] /= top;
    const also: Opened['also'] = [], notes = top > 1e-4 ? roll.view(n / RATE) : null; if (notes) also.push({ name: 'Notes', view: notes });
    const orders: number[] = []; for (let i = 0, O = Math.min(1024, m._openmpt_module_get_num_orders(mod)); i < O; i++) { const p = m._openmpt_module_get_order_pattern(mod, i); if (p >= 0 && p < m._openmpt_module_get_num_patterns(mod) && !orders.includes(p)) orders.push(p); }
    const pat = sheet(orders.length, o => m._openmpt_module_get_pattern_num_rows(mod, orders[o]), Array.from({ length: C }, (_, c) => text(m._openmpt_module_get_channel_name(mod, c))), (o, c, r) => text(m._openmpt_module_format_pattern_row_channel(mod, orders[o], r, c, 0, 1)), o => `Pattern ${orders[o]}`); if (pat) also.push({ name: 'Patterns', view: pat });
    const words = [meta('message_raw').trimEnd(), names.some(s => s.trim()) ? names.map((s, i) => `${String(i + 1).padStart(2, '0')}  ${s.trimEnd()}`).join('\n').replace(/(\n\d+ +)+$/, '') : ''].filter(s => s.trim()).join('\n\n\n'); if (words) also.push({ name: 'Words', view: { kind: 'text', text: words + '\n', wrap: true } as View });
    const songs = m._openmpt_module_get_num_subsongs(mod), first = meta('title').trim(), tool = meta('tracker').trim(), len = m._openmpt_module_get_duration_seconds(mod);
    return { view: { kind: 'audio', rate: RATE, channels: [left, right], title: first || undefined, artist: meta('artist').trim() || undefined }, also, facts: { 'Made with': tool && !/^(unknown|generic)/i.test(tool) ? tool : undefined, Channels: C, [I ? 'Instruments' : 'Sounds']: names.length, Songs: songs > 1 ? `${songs}, this is the first` : undefined, Plays: cut && len > guess ? 'The first ten minutes' : undefined } };
  } finally { for (const p of bag) m._free(p); m._openmpt_module_destroy(mod); }
}
