// MPEG-4 sound files. Ordinary AAC plays as it is; this finds the names, the cover and the chapters, and takes out what browsers cannot play.
import { Reader, ascii, concat, decodeText } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { dolbySong, dtsSong, esds, file, partly } from './codec.ts';
import { apple } from './riff.ts';
import { alac } from './simple.ts';
import type { Song, Tags } from './sound.ts';
import { ilst } from './tags.ts';

type Box = { k: string; b: Bytes };
function boxes(b: Bytes): Box[] { const out: Box[] = [], r = new Reader(b, false); while (r.left >= 8) { const at = r.pos; let n = r.u32(); const k = r.str(4); let h = 8; if (n === 1 && r.left >= 8) { n = r.u64(); h = 16; } else if (n === 0) n = b.length - at; if (n < h) break; out.push({ k, b: b.subarray(at + h, Math.min(b.length, at + n)) }); r.seek(at + n); } return out; }
const get = (b: Bytes | undefined, ...path: string[]): Bytes | undefined => { for (const k of path) { if (!b) return; b = boxes(b).find(x => x.k === k)?.b; } return b; };

interface Track { id: number; kind: string; scale: number; length: number; stbl: Bytes; refs: number[] }
const track = (b: Bytes): Track | null => { const h = get(b, 'tkhd'), m = get(b, 'mdia', 'mdhd'), s = get(b, 'mdia', 'minf', 'stbl'), t = get(b, 'mdia', 'hdlr'); if (!h || !m || !s || !t) return null; const v = m[0] === 1 ? 20 : 12, r = new Reader(m, false, v), ref = get(b, 'tref', 'chap'); return { id: new Reader(h, false, h[0] === 1 ? 20 : 12).u32(), kind: ascii(t, 8, 4), scale: r.u32() || 1, length: v === 20 ? r.u64() : r.u32(), stbl: s, refs: ref ? Array.from({ length: ref.length >> 2 }, (_, i) => new Reader(ref, false, i * 4).u32()) : [] }; };
/** Every sample of a track, in order. */
function* samples(b: Bytes, t: Track): Generator<Bytes> {
  const sz = get(t.stbl, 'stsz'), sc = get(t.stbl, 'stsc'), c32 = get(t.stbl, 'stco'), c64 = get(t.stbl, 'co64'); if (!sz || !sc || !(c32 || c64)) return; const z = new Reader(sz, false, 4), one = z.u32(), n = z.u32(), S = new Reader(sc, false, 4), sn = S.u32(), C = new Reader((c32 ?? c64)!, false, 4), cn = C.u32(); let i = 0, run = 0, per = 0, next = 0; const more = () => { if (run < sn && S.left >= 12) { next = S.u32(); const p = S.u32(); S.skip(4); run++; return p; } next = Infinity; return 0; };
  let wait = more(); for (let c = 1; c <= cn && i < n; c++) { while (c >= next && next !== Infinity) { per = wait; wait = more(); } let o = c32 ? C.u32() : C.u64(); for (let k = 0; k < per && i < n; k++, i++) { const l = one || z.u32(); if (o + l > b.length) return; yield b.subarray(o, o + l); o += l; } }
}
/** Chunks of plain samples, whose sizes QuickTime often writes as 1. */
function plain(b: Bytes, t: Track, frame: number): Bytes { const sc = get(t.stbl, 'stsc')!, c = get(t.stbl, 'stco'), c64 = get(t.stbl, 'co64'); const S = new Reader(sc, false, 4), n = S.u32(), runs = Array.from({ length: Math.min(n, S.left / 12 | 0) }, () => { const f = S.u32(), p = S.u32(); S.skip(4); return [f, p]; }), C = new Reader((c ?? c64)!, false, 4), cn = C.u32(), out: Bytes[] = []; for (let i = 1, k = 0; i <= cn; i++) { while (k + 1 < runs.length && runs[k + 1][0] <= i) k++; const o = c ? C.u32() : C.u64(); out.push(b.subarray(o, o + (runs[k]?.[1] ?? 0) * frame)); } return concat(out); }

export async function mp4File(b: Bytes, id: string): Promise<Song> {
  const top = boxes(b), moov = top.find(x => x.k === 'moov')?.b; if (!moov) throw new Error('This file was cut off before it was finished'); const tracks = boxes(moov).filter(x => x.k === 'trak').map(x => track(x.b)).filter(t => !!t), t = tracks.find(x => x.kind === 'soun'); if (!t) throw new Error('There is no sound in this file');
  if (tracks.some(x => x.kind === 'vide' && !tracks.some(y => y.refs.includes(x.id))) && !/^m4|alac/.test(id)) throw new Error('This is a film'); const tags: Tags = {}, meta = get(moov, 'udta', 'meta'); if (meta) { const l = get(meta.subarray(4), 'ilst') ?? get(meta, 'ilst'); if (l) ilst(l, tags); }
  const chpl = get(moov, 'udta', 'chpl'), list = tracks.find(x => t.refs.includes(x.id) && x.kind === 'text');
  if (list) try { const tts = new Reader(get(list.stbl, 'stts')!, false, 4), n = tts.u32(), times: number[] = []; let at = 0; for (let i = 0; i < n && times.length < 10000; i++) { const c = tts.u32(), d = tts.u32(); for (let k = 0; k < c && times.length < 10000; k++) { times.push(at / list.scale); at += d; } } let i = 0; tags.chapters = []; for (const s of samples(b, list)) { if (i >= times.length) break; tags.chapters.push({ t: times[i++], name: s.length > 2 ? decodeText(s.subarray(2, 2 + (s[0] << 8 | s[1]))) : '' }); } } catch { /* the other list may be whole */ }
  if (!tags.chapters?.length && chpl) try { const r = new Reader(chpl, false, chpl[0] === 1 ? 8 : 4), n = r.u8(); tags.chapters = Array.from({ length: n }, () => ({ t: r.u64() / 1e7, name: r.text(r.u8()) })); } catch { /* cut short */ }
  const stsd = get(t.stbl, 'stsd'), e = stsd && boxes(stsd.subarray(8))[0]; if (!e || e.b.length < 28) throw new Error('The sound is not described'); const r = new Reader(e.b, false, 8), ver = r.u16(); r.skip(6); let ch = r.u16(), bits = r.u16(); r.skip(4); let rate = r.u32() / 65536; if (ver === 2 && e.b.length >= 64) { r.seek(32); rate = r.f64(); ch = r.u32(); r.skip(4); bits = r.u32(); }
  const inner = e.b.subarray(ver === 1 ? 44 : ver === 2 ? 64 : 28), wrap = get(inner, 'wave'), part = (k: string) => get(inner, k) ?? get(wrap, k), secs = t.length / t.scale, base = { rate, ch, tags }, whole = (type = 'mp4'): Song => { let n = 0; try { for (const s of samples(b, t)) n += s.length; } catch { /* only for the facts */ } return { ...base, sound: file(type, b), kbps: secs > 0 && n ? n * 8 / secs / 1000 : undefined }; };
  switch (e.k) {
    case 'mp4a': { const d = part('esds'); if (d) { const x = esds(d.subarray(4)); if (x.type === 0x40 || x.type >= 0x66 && x.type <= 0x68) { const c = x.config; if (c.length > 1) { const k = c[1] >> 3 & 15, f = (c[0] & 7) << 1 | c[1] >> 7; if (k) base.ch = k === 7 ? 8 : k; const R = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000][f]; if (R && c[0] >> 3 !== 5) base.rate = R; } } } return whole(); }
    case 'alac': { const k = part('alac'); if (!k) throw new Error('The lossless settings are missing'); const a = alac(samples(b, t), k.subarray(4)); return { ...base, rate: a.sink.rate, ch: a.sink.ch, bits: a.bits, sound: a.sink.sound(0, Math.round(secs * a.sink.rate) || undefined), facts: partly(a.sink) }; }
    case 'ac-3': case 'ec-3': return { ...await dolbySong(concat([...samples(b, t)])), tags }; case 'dtsc': case 'dtsh': case 'dtsl': case 'dtse': return { ...await dtsSong(concat([...samples(b, t)])), tags };
    case 'drms': case 'enca': return { ...whole(), facts: { Locked: 'It only plays in the shop app it was bought with' } }; case 'fLaC': case 'Opus': case '.mp3': return whole();
  }
  const size = Math.max(1, Math.ceil(bits / 8)), wide = ({ in24: 3, in32: 4, fl32: 4, fl64: 8, ulaw: 1, alaw: 1 } as Record<string, number>)[e.k] ?? size, s = apple(e.k, e.k === 'ima4' ? concat([...cutChunks(b, t, ch)]) : plain(b, t, wide * ch), rate, ch, bits); if (!s) throw new Error(`The sound inside is coded in a way that cannot be played here (${e.k.trim()})`); return { ...s, tags };
}
const cutChunks = (b: Bytes, t: Track, ch: number) => [plain(b, t, 34 * ch / 64)];
