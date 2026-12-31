// Standard MIDI files, and the wrappers phones and Windows put around them.
import { ascii, decodeText, inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, View } from '../../core/types.ts';

export type Notes = Extract<View, { kind: 'notes' }>;
export interface Midi { notes: Notes; bpm: number; time: string; key: string; names: string[]; words: { t: number; s: string }[]; title: string; copyright: string; programs: number[]; texts: { track: number; s: Bytes }[]; seconds(tick: number): number }

const at = (b: Bytes, s: string, from = 0) => { const c = [...s].map(x => x.charCodeAt(0)); for (let i = from; i + c.length <= b.length; i++) { let k = 0; while (k < c.length && b[i + k] === c[k]) k++; if (k === c.length) return i; } return -1; };
const plain = (b: Bytes) => decodeSung(b).replace(/\0+$/, '');
const decodeSung = (b: Bytes) => { let high = 0; for (const c of b) if (c > 127) high++; if (!high) return ascii(b); try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { /* not UTF-8 */ } try { if (high > 2) return new TextDecoder('shift_jis', { fatal: true }).decode(b); } catch { /* not Japanese */ } return decodeText(b); };

/** Finds the music inside RIFF, MacBinary and XMF wrappers. */
export async function unwrap(b: Bytes): Promise<Bytes> {
  if (ascii(b, 0, 4) === 'MThd') return b;
  if (ascii(b, 0, 4) === 'XMF_') return xmf(b);
  const i = at(b.subarray(0, 1 << 20), 'MThd'); if (i < 0) throw new Error('There is no music in this file.'); return b.subarray(i);
}

/** XMF is a tree of nodes; the song is the node that unpacks to a MIDI file. */
async function xmf(b: Bytes): Promise<Bytes> {
  const i = at(b, 'MThd', 4); if (i >= 0) return b.subarray(i);
  for (let p = 8, n = 0; p < b.length - 6 && n < 400; p++) if ((b[p] & 15) === 8 && b[p] >> 4 <= 7 && (b[p] << 8 | b[p + 1]) % 31 === 0) { n++; try { const o = await inflate(b.subarray(p), 'deflate', 1 << 24); if (ascii(o, 0, 4) === 'MThd') return o; } catch { /* not a packed part */ } }
  throw new Error('The song in this file is locked.');
}

/** Lengths in MIDI put the high seven bits first, unlike most formats. */
const long = (r: Reader) => { let v = 0; for (let i = 0; i < 4; i++) { const c = r.u8(); v = v << 7 | c & 127; if (c < 128) break; } return v; };

export function readMidi(b: Bytes): Midi {
  const file = new Reader(b, false); if (file.str(4) !== 'MThd') throw new Error('This is not a MIDI file.'); const hl = file.u32(); const format = file.u16(); file.u16(); const div = file.u16(); file.seek(8 + hl);
  interface Raw { on: number; off: number; n: number; v: number; ch: number; tr: number; pr: number }
  const raw: Raw[] = [], tempi: { tick: number; us: number }[] = [], words: { tick: number; s: string; lyric: boolean; tr: number }[] = [], texts: Midi['texts'] = [], names: string[] = []; let time = '', key = '', copyright = '', last = 0, tr = 0, base = 0;
  const smpte = div & 0x8000 ? (256 - (div >> 8)) * (div & 255) : 0, prog = new Uint8Array(16), used = new Set<number>();
  while (file.left >= 8 && tr < 4096) {
    const id = file.str(4), len = Math.min(file.u32(), file.left);
    if (id !== 'MTrk') { file.skip(len); if (!/^[\x20-\x7e]{4}$/.test(id)) break; continue; }
    // A truncated event must never consume bytes from the next chunk.
    const r = new Reader(file.bytes(len), false);
    let tick = format === 2 ? base : 0, run = 0; const held = new Map<number, Raw[]>();
    try {
      while (!r.end) {
        tick += long(r); let s = r.u8(); if (s < 0x80) { if (!run) break; r.pos--; s = run; } else if (s < 0xf0) run = s;
        if (s === 0xff) {
          const t = r.u8(), n = long(r), d = r.bytes(Math.min(n, r.left)); if (t === 0x2f) break;
          if (t === 0x51 && d.length >= 3) tempi.push({ tick, us: d[0] << 16 | d[1] << 8 | d[2] }); else if (t === 3) names[tr] ??= plain(d).trim(); else if (t === 2) copyright ||= plain(d).trim();
          else if (t === 5) words.push({ tick, s: plain(d), lyric: true, tr }); else if (t === 1) { const x = plain(d); words.push({ tick, s: x, lyric: false, tr }); if (d[0] === 68 && d[1] === 77) texts.push({ track: tr, s: d }); }
          else if (t === 0x58 && d.length >= 2) time ||= `${d[0]}/${2 ** Math.min(d[1], 7)}`; else if (t === 0x59 && d.length >= 2) { const k = d[0] << 24 >> 24; if (k >= -7 && k <= 7) key ||= (d[1] ? ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯'][k + 7] + ' minor' : ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯'][k + 7] + ' major'); }
          continue;
        }
        if (s === 0xf0 || s === 0xf7) { r.skip(long(r)); continue; } if (s > 0xf0) { r.skip(s === 0xf2 ? 2 : s === 0xf1 || s === 0xf3 ? 1 : 0); continue; }
        const ch = s & 15, k = s >> 4, a = r.u8(), v = k === 12 || k === 13 ? 0 : r.u8();
        if (k === 12) prog[ch] = a; else if (k === 9 && v) { const n: Raw = { on: tick, off: -1, n: a, v: v / 127, ch, tr, pr: prog[ch] }; raw.push(n); used.add(prog[ch]); const key = ch << 8 | a, h = held.get(key); h ? h.push(n) : held.set(key, [n]); if (raw.length > 2e6) throw new Error('too many notes'); }
        else if (k === 8 || k === 9) { const n = held.get(ch << 8 | a)?.shift(); if (n) n.off = tick; }
      }
    } catch (e) { if (!(e instanceof RangeError)) throw e; }
    for (const h of held.values()) for (const n of h) n.off = tick; last = Math.max(last, tick); if (format === 2) base = tick; tr++;
  }
  if (!raw.length && !words.length) throw new Error('There are no notes in this file.');
  tempi.sort((x, y) => x.tick - y.tick); const marks: { tick: number; t: number; k: number }[] = [{ tick: 0, t: 0, k: smpte ? 1 / smpte : .5 / (div || 480) }];
  if (!smpte) for (const m of tempi) { const p = marks[marks.length - 1]; marks.push({ tick: m.tick, t: p.t + (m.tick - p.tick) * p.k, k: Math.max(1, m.us) / 1e6 / (div || 480) }); }
  const sec = (tick: number) => { let a = 0, z = marks.length - 1; while (a < z) { const m = a + z + 1 >> 1; marks[m].tick <= tick ? a = m : z = m - 1; } return marks[a].t + (tick - marks[a].tick) * marks[a].k; };
  const tracks = new Map<string, Notes['tracks'][number]>(), many = new Set(raw.map(n => n.tr)).size, chans = new Map<number, Set<number>>(); for (const n of raw) { let s = chans.get(n.tr); if (!s) chans.set(n.tr, s = new Set()); s.add(n.ch); }
  for (const n of raw) { const drum = n.ch === 9, split = chans.get(n.tr)!.size > 1, id = `${n.tr}:${n.ch}:${many < 2 || split || drum ? 0 : n.pr}`; let t = tracks.get(id); if (!t) { const own = names[n.tr]; tracks.set(id, t = { name: split && !own ? (drum ? 'Drums' : GM[n.pr >> 3]) : own && !(split && many < 2) ? own : drum ? 'Drums' : GM[n.pr >> 3], notes: [], drum: drum || undefined, program: n.pr }); } const s = sec(n.on); t.notes.push({ t: s, d: Math.max(.01, sec(n.off) - s), n: n.n, v: n.v }); }
  const sung = words.some(w => w.lyric) ? words.filter(w => w.lyric) : words.filter(w => w.s[0] !== '@' && w.tick > 0); sung.sort((x, y) => x.tick - y.tick); const titles = words.filter(w => /^@T/.test(w.s)).map(w => w.s.slice(2).trim());
  // In format 1 the first track can name the sequence even with a single instrument.
  const sequence = (format === 1 || many !== 1) && !chans.has(0) ? names[0] : undefined;
  return { notes: { kind: 'notes', tracks: [...tracks.values()], length: sec(last) }, bpm: tempi.length ? Math.round(6e7 / Math.max(1, tempi[0].us)) : 120, time, key, names: names.filter(Boolean), words: sung.map(w => ({ t: sec(w.tick), s: w.s })), title: titles[0] || sequence || '', copyright, programs: [...used], texts, seconds: sec };
}
const GM = ['Piano', 'Bells', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Lead', 'Pad', 'Effects', 'World', 'Percussion', 'Sounds'];

/** Karaoke words: "/" starts a line, "\" a verse. */
export function sungText(w: Midi['words']): string { let s = ''; for (const x of w) s += x.s.replace(/^\\/, '\n\n').replace(/^\//, '\n').replace(/[\r\n]+/g, '\n'); return s.replace(/\n{3,}/g, '\n\n').trim(); }
