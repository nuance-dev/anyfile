import type { Bytes, Input } from '../../core/types.ts';
import { Reader, ascii, decodeText } from '../../core/bytes.ts';
import { ALAW, Ima, fits, pcm, planes, type Kind, type Sound } from './pcm.ts';
import { g722, g726 } from './g72x.ts';

const clean = (s: string) => s.replace(/\0[^]*/, '').replace(/[\x00-\x1f]+/g, ' ').trim();
const need = (ok: unknown, what = 'This is not the sound its name says') => { if (!ok) throw new Error(what); };

/* Sun and NeXT */
export function au(b: Bytes): Sound {
  const r = new Reader(b, ascii(b, 0, 4) === 'dns.' || ascii(b, 0, 4) === '\0ds.', 4), at = r.u32(), size = r.u32(), enc = r.u32(), rate = r.u32(), ch = r.u32(), be = !r.le; need(at >= 24 && at <= b.length && ch > 0 && ch <= 64);
  const d = b.subarray(at, size && size !== 0xffffffff ? Math.min(b.length, at + size) : b.length), note = at > 24 ? clean(decodeText(b.subarray(24, Math.min(at, 600)))) : '';
  const kind = ({ 1: 'ulaw', 2: 's8', 3: 's16', 4: 's24', 5: 's32', 6: 'f32', 7: 'f64', 27: 'alaw' } as Record<number, Kind>)[enc], bits = ({ 23: 4, 25: 3, 26: 5 } as Record<number, number>)[enc];
  const s: Sound = { rate, ch: kind ? pcm(d, kind, ch, be) : bits && ch === 1 ? [g726(d, bits, true)] : enc === 24 && ch === 1 ? [g722(d)] : [] }; if (/[a-z]{3}/i.test(note) && /^[\x20-\x7e]+$/.test(note)) s.facts = { Note: note.slice(0, 120) }; return s;
}

/* Creative Voice: one byte as a start, then steps of 4, 2.6 or 2 bits */
export function blaster(d: Bytes, bits: 4 | 3 | 2, st = { p: 0, s: 0, on: false }): Float32Array {
  let i = 0; if (!st.on) { st.p = (d[0] - 128) * 128; i = 1; st.on = true; } const per = bits === 4 ? 2 : bits === 3 ? 3 : 4, o = new Float32Array((d.length - i) * per + i); let k = 0; if (i) o[k++] = st.p / 16384;
  const step = (n: number, w: number, more: number) => { const m = n & (1 << w - 1) - 1, x = m << 7 + st.s + more; st.p = Math.max(-16384, Math.min(16256, st.p + (n >> w - 1 & 1 ? -x : x))); if (m >= 2 * w - 3 && st.s < 3) st.s++; else if (!m && st.s) st.s--; o[k++] = st.p / 16384; };
  for (; i < d.length; i++) { const x = d[i]; if (bits === 4) { step(x >> 4, 4, 0); step(x & 15, 4, 0); } else if (bits === 3) { step(x >> 5, 3, 0); step(x >> 2 & 7, 3, 0); step(x & 3, 2, 0); } else for (let j = 6; j >= 0; j -= 2) step(x >> j & 3, 2, 2); }
  return o;
}
export function voc(b: Bytes): Sound {
  const r = new Reader(b, true, 20); r.seek(r.u16()); const parts: Float32Array[][] = []; let rate = 0, ch = 1, codec = 0, extra: { rate: number; ch: number; codec: number } | null = null, st = { p: 0, s: 0, on: false }, note = '', total = 0;
  const add = (d: Bytes) => { if (!d.length) return; const k = ({ 0: 'u8', 4: 's16', 6: 'alaw', 7: 'ulaw' } as Record<number, Kind>)[codec]; const p = k ? pcm(d, k, ch) : codec >= 1 && codec <= 3 && ch === 1 ? [blaster(d, codec === 1 ? 4 : codec === 2 ? 3 : 2, st)] : null; if (!p) throw new Error('This recording uses a packing that cannot be read yet'); total += p[0].length; parts.push(p); };
  while (r.left > 0) {
    const t = r.u8(); if (!t || r.left < 3) break; const n = Math.min(r.u24(), r.left), e = r.pos + n;
    if (t === 1 && n > 2) { const div = r.u8(); codec = r.u8(); ch = 1; rate ||= Math.round(1e6 / (256 - div)); if (extra) { rate = extra.rate; ch = extra.ch; codec = extra.codec; extra = null; } st = { p: 0, s: 0, on: false }; add(r.bytes(e - r.pos)); }
    else if (t === 2) add(r.bytes(n)); else if (t === 3 && n >= 3) { const z = r.u16() + 1; if (total + z < 5e7) { parts.push(planes(ch, z)); total += z; } }
    else if (t === 5) note ||= clean(decodeText(r.bytes(n))); else if (t === 8 && n >= 4) { const tc = r.u16(), c = r.u8(), m = r.u8(); extra = { ch: m + 1, codec: c, rate: Math.round(256e6 / (65536 - tc) / (m + 1)) }; }
    else if (t === 9 && n >= 12) { rate = r.u32(); const bits = r.u8(); ch = r.u8(); codec = r.u16(); if (codec === 0 && bits === 16) codec = 4; r.skip(4); st = { p: 0, s: 0, on: false }; add(r.bytes(e - r.pos)); } r.seek(e);
  }
  const w = Math.max(1, ...parts.map(p => p.length)), out = planes(w, total); let at = 0; for (const p of parts) { out.forEach((o, c) => o.set(p[c] ?? p[0], at)); at += p[0].length; } return { rate, ch: out, facts: { Note: note.slice(0, 200) || undefined } };
}

/* Amiga */
const chunks = (b: Bytes) => { const r = new Reader(b, false, 12), m = new Map<string, Bytes>(); while (r.left >= 8) { const id = r.str(4), n = r.u32(); if (!m.has(id)) m.set(id, b.subarray(r.pos, Math.min(b.length, r.pos + n))); r.skip(n + (n & 1)); } return m; };
const FIB = [-34, -21, -13, -8, -5, -3, -2, -1, 0, 1, 2, 3, 5, 8, 13, 21], EXP = [-128, -64, -32, -16, -8, -4, -2, -1, 0, 1, 2, 4, 8, 16, 32, 64];
export function svx(b: Bytes): Sound {
  const c = chunks(b), h = c.get('VHDR'), d = c.get('BODY'), wide = ascii(b, 8, 4) === '16SV'; need(h && d && h.length >= 20); const r = new Reader(h!, false), one = r.u32(), rep = r.u32(); r.skip(4); const rate = r.u16(), oct = r.u8(), pack = r.u8(), stereo = (c.get('CHAN')?.[3] ?? 2) === 6, w = stereo ? 2 : 1, half = Math.floor(d!.length / w), out: Float32Array[] = [];
  for (let k = 0; k < w; k++) {
    const p = d!.subarray(k * half, k * half + half); if (wide) { out.push(pcm(p, 's16', 1, true)[0]); continue; } if (!pack) { out.push(pcm(oct > 1 && one + rep > 0 ? p.subarray(0, one + rep) : p, 's8', 1)[0]); continue; }
    const t = pack === 1 ? FIB : EXP, o = new Float32Array(Math.max(0, p.length - 2) * 2); let x = p[1] << 24 >> 24; for (let i = 2, j = 0; i < p.length; i++) { x = x + t[p[i] >> 4] << 24 >> 24; o[j++] = x / 128; x = x + t[p[i] & 15] << 24 >> 24; o[j++] = x / 128; } out.push(o);
  }
  const txt = (k: string) => c.has(k) ? clean(decodeText(c.get(k)!)) : ''; return { rate, ch: out, title: txt('NAME'), artist: txt('AUTH'), facts: { Note: txt('ANNO').slice(0, 200) || undefined } };
}
export function maud(b: Bytes): Sound {
  const c = chunks(b), h = c.get('MHDR'), d = c.get('MDAT'); need(h && d && h.length >= 20); const r = new Reader(h!, false, 6), bits = r.u16(), src = r.u32(), div = r.u16() || 1; r.skip(2); const ch = r.u16(), pack = r.u16(), k: Kind | undefined = pack === 2 ? 'alaw' : pack === 3 ? 'ulaw' : pack ? undefined : bits === 16 ? 's16' : 'u8'; need(k, 'This recording uses a packing that cannot be read yet');
  const t = c.get('NAME') ?? c.get('ANNO'); return { rate: Math.round(src / div), ch: pcm(d!, k!, ch, true), facts: { Note: t ? clean(decodeText(t)).slice(0, 200) : undefined } };
}

/* Atari ST */
export function avr(b: Bytes): Sound {
  const r = new Reader(b, false, 4), title = clean(decodeText(r.bytes(8))), ch = r.u16() ? 2 : 1, bits = r.u16(), signed = r.u16() !== 0; r.skip(4); const rate = r.u32() & 0xffffff, n = r.u32(), d = b.subarray(128, Math.min(b.length, 128 + n * ch * (bits / 8) || b.length));
  need(bits === 8 || bits === 16); return { rate, ch: pcm(d.length ? d : b.subarray(128), bits === 8 ? signed ? 's8' : 'u8' : signed ? 's16' : 'u16', ch, true), title };
}

/* IRCAM, Paris */
export function ircam(b: Bytes): Sound {
  for (const le of [b[2] !== 2 && b[2] !== 4, b[2] === 2 || b[2] === 4]) { const r = new Reader(b, le, 4), rate = r.f32(), ch = r.u32(), k = ({ 1: 's8', 2: 's16', 3: 's24', 0x40004: 's32', 4: 'f32', 8: 'f64', 0x10001: 'alaw', 0x20001: 'ulaw' } as Record<number, Kind>)[r.u32()]; if (k && rate >= 50 && rate < 1e6 && ch > 0 && ch <= 64) return { rate, ch: pcm(b.subarray(1024), k, ch, !le) }; }
  throw new Error('This is not the sound its name says');
}

/* Speech research */
export async function sphere(b: Bytes): Promise<Sound> {
  const at = parseInt(ascii(b, 8, 8)) || 1024, f: Record<string, string> = {}; for (const l of ascii(b, 16, at - 16).split('\n')) { const m = /^(\w+) -\w+ (.*)$/.exec(l); if (m) f[m[1]] = m[2].trim(); if (l.startsWith('end_head')) break; }
  const ch = +(f.channel_count || 1), w = +(f.sample_n_bytes || 2), code = f.sample_coding || 'pcm', rate = +f.sample_rate, be = f.sample_byte_format === '10', facts = { Speaker: f.speaker_id, Text: f.utterance_id }; let d = b.subarray(at);
  if (/shorten/.test(code)) { const s = (await import('./shorten.ts')).shorten(d); return { rate, ch: s.ch, facts }; } if (/embedded|wavpack/.test(code)) throw new Error('This recording uses a packing that cannot be read yet');
  const n = +(f.sample_count || 0) * w * ch; if (n && n < d.length) d = d.subarray(0, n); return { rate, ch: pcm(d, /ulaw|mu-law/.test(code) ? 'ulaw' : /alaw/.test(code) ? 'alaw' : w === 1 ? 's8' : w === 3 ? 's24' : w === 4 ? 's32' : 's16', ch, be), facts };
}
export function htk(b: Bytes): Sound {
  const r = new Reader(b, false), n = r.u32(), per = r.u32(), w = r.u16(), kind = r.u16(); need(n > 0 && per > 0 && kind === 0 && w === 2 && 12 + n * 2 === b.length); return { rate: Math.round(1e7 / per), ch: pcm(b.subarray(12), 's16', 1, true) };
}

/* Studio samplers and editors of the nineties */
export function paris(b: Bytes): Sound {
  const r = new Reader(b, b[0] === 0x66, 8), little = r.u32() === 1, rate = r.u32(), f = r.u32(), ch = r.u32(), d = b.subarray(2048); need(f <= 2 && ch > 0 && ch <= 64); if (f !== 1) return { rate, ch: pcm(d, f ? 's8' : 's16', ch, !little) };
  // 24 bits come in blocks of 32 bytes: ten samples and two bytes of nothing, in words of four that may be turned around.
  const blocks = Math.floor(d.length / 32 / ch), n = fits(blocks * 10, ch), out = planes(ch, n), x = little ? 0 : 3; for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const p = Math.floor(i / 10) * 32 * ch + c * 32, q = i % 10 * 3; out[c][i] = (d[p + (q ^ x)] << 8 | d[p + (q + 1 ^ x)] << 16 | d[p + (q + 2 ^ x)] << 24) / 2147483648; } return { rate, ch: out };
}
export function pvf(b: Bytes): Sound {
  const z = b.indexOf(10, 5), m = /^(\d+) (\d+) (\d+)/.exec(ascii(b, 5, Math.min(60, z - 5))); need(z > 0 && m); const ch = +m![1], rate = +m![2], bits = +m![3], d = b.subarray(z + 1);
  if (b[3] === 0x32) { const v = ascii(d).trim().split(/\s+/).map(Number), n = Math.floor(v.length / ch), out = planes(ch, n); for (let i = 0; i < n * ch; i++) out[i % ch][Math.floor(i / ch)] = v[i] / 2 ** (bits - 1); return { rate, ch: out }; } need(bits === 8 || bits === 16 || bits === 32); return { rate, ch: pcm(d, `s${bits}` as Kind, ch, true) };
}
export function sds(b: Bytes): Sound {
  const r = new Reader(b, true, 6), bits = r.u8(), s7 = () => r.u8() | r.u8() << 7 | r.u8() << 14, period = s7(), n = s7(); need(bits >= 8 && bits <= 28 && period > 0); const w = Math.ceil(bits / 7), o: number[] = [], top = 2 ** (bits - 1);
  for (let p = 21; p + 126 <= b.length && o.length < n; p++) { if (b[p] !== 0xf0 || b[p + 1] !== 0x7e || b[p + 3] !== 2 && b[p + 126] !== 0xf7) continue; for (let q = p + 5; q + w <= p + 125 && o.length < n; q += w) { let v = 0; for (let k = 0; k < w; k++) v = v * 128 + b[q + k]; o.push(Math.floor(v / 2 ** (w * 7 - bits)) / top - 1); } p += 126; }
  return { rate: Math.round(1e9 / period), ch: [Float32Array.from(o)] };
}
export function sampleVision(b: Bytes): Sound {
  const r = new Reader(b, true, 112), n = r.u32(), end = 116 + n * 2; need(n > 0 && end <= b.length + 2); let rate = 44100; if (end + 2 + 88 + 112 + 5 <= b.length) for (const at of [end + 203, end + 204]) { const v = at + 4 <= b.length ? r.seek(at).u32() : 0; if (v >= 1000 && v < 2e5) { rate = v; break; } } return { rate, ch: pcm(b.subarray(116, end), 's16', 1), title: clean(ascii(b, 82, 30)), facts: { Note: clean(ascii(b, 22, 60)) || undefined } };
}
export function tx16w(b: Bytes): Sound {
  const len = b[24] | b[25] << 8 | (b[26] & 1) << 16, more = b[27] | b[28] << 8 | (b[29] & 1) << 16, rate = [0, 100000 / 3, 50000, 50000 / 3][b[23]] || (((b[26] & 0xfe) === 6) ? 100000 / 3 : (b[26] & 0xfe) === 0x10 ? 50000 : 50000 / 3), d = b.subarray(32), n = Math.min(Math.floor(d.length / 3) * 2, len + more || 1e9), o = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = (i >> 1) * 3; o[i] = (i & 1 ? (d[p + 2] << 8 | (d[p + 1] & 15) << 4) : (d[p] << 8 | d[p + 1] & 0xf0)) << 16 >> 16; o[i] /= 32768; } return { rate: Math.round(rate), ch: [o] };
}
export function xi(b: Bytes): Sound {
  const r = new Reader(b, true, 296), n = r.u16(), title = clean(ascii(b, 21, 22)); need(n > 0 && n <= 128); const heads = Array.from({ length: n }, () => { const len = r.u32(); r.skip(8); r.skip(1); const fine = r.i8(), type = r.u8(); r.skip(1); const note = r.i8(); r.skip(1); return { len, fine, type, note, name: clean(r.str(22)) }; }), all: Sound[] = [];
  for (const h of heads) { const d = r.bytes(Math.min(n === 1 && h.len * 2 < r.left ? r.left : h.len, r.left)), wide = !!(h.type & 16), st = !!(h.type & 32), m = Math.floor(d.length / (wide ? 2 : 1)); if (!m) continue; const o = new Float32Array(m); let x = 0; for (let i = 0; i < m; i++) { if (wide) { x = x + (d[i * 2] | d[i * 2 + 1] << 8) << 16 >> 16; o[i] = x / 32768; } else { x = x + d[i] << 24 >> 24; o[i] = x / 128; } } all.push({ rate: Math.round(8363 * 2 ** ((h.note + h.fine / 128) / 12)), ch: st ? [o.slice(0, m >> 1), o.slice(m >> 1, (m >> 1) * 2)] : [o], title: h.name }); }
  need(all.length); return { ...all[0], title: title || all[0].title, facts: { Samples: all.length > 1 ? all.length : undefined, 'Made with': clean(ascii(b, 44, 20)) || undefined }, also: all.length > 1 ? all.slice(1, 4).map((s, i) => ({ name: s.title || `Sample ${i + 2}`, view: { kind: 'audio' as const, rate: s.rate, channels: s.ch, title: s.title } })) : undefined };
}
export async function soundDesigner({ name, bytes: b, sibling }: Input): Promise<Sound> {
  let d = b, fork: Bytes | null = null; const mac = ascii(b, 65, 4) === 'Sd2f' && !b[0] && b[1] > 0 && b[1] < 64; if (mac) { const r = new Reader(b, false, 83), n = r.u32(), m = r.u32(), at = 128 + Math.ceil(n / 128) * 128; d = b.subarray(128, 128 + n); fork = b.subarray(at, at + m); }
  for (const s of [`._${name}`, `${name}.rsrc`, `.AppleDouble/${name}`]) if (!fork) { const x = await sibling(s); if (x) { fork = x; if (ascii(x, 0, 4) === '\x00\x05\x16\x07') { const r = new Reader(x, false, 24); for (let n = r.u16(); n > 0; n--) { const id = r.u32(), at = r.u32(), len = r.u32(); if (id === 2) fork = x.subarray(at, at + len); } } } }
  need(fork, 'The part that says how to play this sound is missing: it lives in a second file on a Mac'); const r = new Reader(fork!, false), at = r.u32(), map = r.u32(), tl = r.seek(map + 24).u16(), T = map + tl, f: Record<number, string> = {}; r.seek(T); for (let k = r.u16() + 1, i = 0; i < Math.min(k, 200); i++) { r.seek(T + 2 + i * 8); const id = r.str(4), c = r.u16() + 1, o = r.u16(); if (id !== 'STR ') continue; for (let j = 0; j < Math.min(c, 500); j++) { r.seek(T + o + j * 12); const n = r.u16(); r.skip(2); const q = at + (r.u32() & 0xffffff); r.seek(q + 4); f[n] = r.str(r.u8()); } }
  const w = parseInt(f[1000]), rate = Math.round(parseFloat(f[1001])), ch = parseInt(f[1002]); need(w >= 1 && w <= 4 && rate && ch); return { rate, ch: pcm(d, (['s8', 's16', 's24', 's32'] as Kind[])[w - 1], ch, true) };
}

/* Small machines */
export function psion(b: Bytes): Sound { const n = new Reader(b, false, 18).u32(), d = b.subarray(32); return { rate: 8000, ch: [Float32Array.from(n && n < d.length ? d.subarray(0, n) : d, x => ALAW[x])] }; }
export function lego(b: Bytes): Sound { const r = new Reader(b, false), kind = r.u16(), n = r.u16(), rate = r.u16(); r.skip(2); need((kind === 0x100 || kind === 0x101) && n && 8 + n <= b.length + 1 && rate >= 1000 && rate <= 24000); const d = b.subarray(8, 8 + n); if (kind === 0x100) return { rate, ch: pcm(d, 'u8', 1) }; const m = new Ima(), o = new Float32Array(d.length * 2); d.forEach((x, i) => { o[i * 2] = m.next(x >> 4) / 32768; o[i * 2 + 1] = m.next(x & 15) / 32768; }); return { rate, ch: [o] }; }
export function macSound(b: Bytes): Sound {
  const r = new Reader(b, false), f = r.u16(); need(f === 1 || f === 2); if (f === 1) r.skip(r.u16() * 6); else r.skip(2); const n = r.u16(); let at = 0; for (let i = 0; i < Math.min(n, 100); i++) { const c = r.u16(), p2 = r.skip(2).u32(); if (c === 0x8051 || c === 0x8050) { at = p2; break; } } need(at && at + 22 < b.length);
  r.seek(at + 4); const len = r.u32(), rate = r.u32() / 65536; r.skip(8); const enc = r.u8(); r.skip(1); if (enc === 0) return { rate: Math.round(rate), ch: pcm(b.subarray(r.pos, r.pos + len), 'u8', 1) }; need(enc === 0xff, 'This recording uses a packing that cannot be read yet'); const frames = r.u32(); r.skip(22); const bits = r.u16(); r.skip(14); return { rate: Math.round(rate), ch: pcm(b.subarray(r.pos, r.pos + frames * len * bits / 8), bits === 16 ? 's16' : 'u8', len, true) };
}
export function raw(id: string, b: Bytes): Sound { const s = pcm(b.subarray(0, 4e7), id === 'sln' ? 's16' : id === 'raw-alaw' ? 'alaw' : 'ulaw', 1)[0]; let d = 0, e = 0; for (let i = 1; i < s.length; i++) { d += (s[i] - s[i - 1]) ** 2; e += s[i] ** 2; } need(e > 0 && d < e * 1.2); return { rate: 8000, ch: [s] }; }
