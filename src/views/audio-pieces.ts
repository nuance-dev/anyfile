// Decoding an hour of sound at once takes gigabytes. These cut a file into pieces a decoder accepts on their own, about a minute each.
type B = Uint8Array;
const join = (...p: B[]) => { const o = new Uint8Array(p.reduce((a, b) => a + b.length, 0)); let i = 0; for (const b of p) { o.set(b, i); i += b.length; } return o; };
const tag = (b: B, o: number, s: string) => { for (let i = 0; i < s.length; i++) if (b[o + i] !== s.charCodeAt(i)) return false; return true; };
const u32 = (b: B, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0, le32 = (b: B, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

const RATE = [[11025, 12000, 8000], [0, 0, 0], [22050, 24000, 16000], [44100, 48000, 32000]], KB = [[0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]];
/** Length of the MPEG layer 3 frame at o, or 0. */
const mp3 = (b: B, o: number) => { if (b[o] !== 255 || (b[o + 1] & 0xe6) !== 0xe2) return 0; const v = (b[o + 1] >> 3) & 3, r = RATE[v][(b[o + 2] >> 2) & 3], k = KB[v === 3 ? 0 : 1][b[o + 2] >> 4]; return r && k ? Math.floor((v === 3 ? 144000 : 72000) * k / r) + ((b[o + 2] >> 1) & 1) : 0; };
const adts = (b: B, o: number) => b[o] === 255 && (b[o + 1] & 0xf6) === 0xf0 ? ((b[o + 3] & 3) << 11) | (b[o + 4] << 3) | (b[o + 5] >> 5) : 0;
function* walk(b: B, o: number, len: (b: B, o: number) => number, per: number): Generator<B> { let s = o, n = 0; while (o < b.length) { const l = len(b, o); if (l < 7 || (o + l < b.length && !len(b, o + l))) { let e = o + 1; while (e < b.length && !(len(b, e) && len(b, e + len(b, e)))) e++; if (n) yield b.subarray(s, o); s = o = e; n = 0; continue; } o += l; if (++n >= per) { yield b.subarray(s, Math.min(o, b.length)); s = o; n = 0; } } if (n) yield b.subarray(s); }

const CRC = Uint8Array.from({ length: 256 }, (_, i) => { for (let k = 0; k < 8; k++) i = i & 128 ? (i << 1) ^ 7 : i << 1; return i; });
const flacAt = (b: B, o: number) => { if (b[o] !== 255 || (b[o + 1] & 0xfe) !== 0xf8 || b[o + 3] & 1) return false; const s = b[o + 2] >> 4, r = b[o + 2] & 15, u = b[o + 4]; if (!s || r === 15) return false; let e = o + 5; for (let m = 0x40; u & 0x80 && u & m; m >>= 1) e++; e += s === 6 ? 1 : s === 7 ? 2 : 0; e += r === 12 ? 1 : r > 12 ? 2 : 0; let c = 0; for (let i = o; i < e; i++) c = CRC[c ^ b[i]]; return c === b[e]; };
function* flac(b: B): Generator<B> { let o = 4, info: B | null = null; for (; o + 4 < b.length;) { const h = b[o], l = u32(b, o) & 0xffffff; if ((h & 127) === 0) info = b.slice(o + 4, o + 38); o += 4 + l; if (h & 128) break; } if (!info) return; info[13] &= 0xf0; info.fill(0, 14); const head = join(Uint8Array.of(0x66, 0x4c, 0x61, 0x43, 0x80, 0, 0, 34), info); while (o < b.length) { let e = Math.min(b.length, o + (6 << 20)); while (e < b.length && !flacAt(b, e)) e++; yield join(head, b.subarray(o, e)); o = e; } }

function* ogg(b: B): Generator<B> { let o = 0, head = 0, s = 0; while (o + 27 < b.length && tag(b, o, 'OggS')) { const n = b[o + 26]; let l = 27 + n; for (let i = 0; i < n; i++) l += b[o + 27 + i]; const g = le32(b, o + 6) + le32(b, o + 10); if (!head && g !== 0) head = s = o; o += l; if (head && o - s > 1 << 20) { yield s === head ? b.subarray(0, o) : join(b.subarray(0, head), b.subarray(s, o)); s = o; } } if (head && o > s) yield join(b.subarray(0, head), b.subarray(s, Math.min(o, b.length))); }

function* riff(b: B): Generator<B> { let o = 12, fmt: B | null = null; while (o + 8 < b.length) { const l = le32(b, o + 4); if (tag(b, o, 'fmt ')) fmt = b.subarray(o + 8, o + 8 + l); if (tag(b, o, 'data') && fmt) { const al = Math.max(1, fmt[12] | (fmt[13] << 8)), rate = le32(fmt, 8), size = Math.max(al, Math.floor(rate * 60 / al) * al), end = Math.min(b.length, l === 0xffffffff || !l ? b.length : o + 8 + l); for (let p = o + 8; p < end; p += size) { const d = b.subarray(p, Math.min(end, p + size)), h = new Uint8Array(28 + fmt.length), v = new DataView(h.buffer), put = (i: number, t: string) => { for (let k = 0; k < 4; k++) h[i + k] = t.charCodeAt(k); }; put(0, 'RIFF'); v.setUint32(4, h.length - 8 + d.length, true); put(8, 'WAVE'); put(12, 'fmt '); v.setUint32(16, fmt.length, true); h.set(fmt, 20); put(20 + fmt.length, 'data'); v.setUint32(24 + fmt.length, d.length, true); yield join(h, d); } return; } o += 8 + l + (l & 1); } }

/** AAC inside MP4 (podcasts, audiobooks): its frames, wrapped as a plain AAC stream. */
function* mp4(b: B): Generator<B> {
  const kids = function* (o: number, e: number): Generator<[string, number, number]> { while (o + 8 <= e) { let l = u32(b, o), h = 8; if (l === 1) { l = u32(b, o + 8) * 2 ** 32 + u32(b, o + 12); h = 16; } if (!l) l = e - o; if (l < h) return; yield [String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]), o + h, Math.min(e, o + l)]; o += l; } };
  const find = (r: [number, number], ...path: string[]): [number, number] | null => { for (const p of path) { let hit: [number, number] | null = null; for (const [n, s, e] of kids(...r)) if (n === p) { hit = [s, e]; break; } if (!hit) return null; r = hit; } return r; };
  const moov = find([0, b.length], 'moov'); if (!moov) return;
  for (const [n, s, e] of kids(...moov)) {
    if (n !== 'trak') continue; const st = find([s, e], 'mdia', 'minf', 'stbl'), sd = st && find(st, 'stsd'), sz = st && find(st, 'stsz'), sc = st && find(st, 'stsc'), co = st && (find(st, 'stco') ?? find(st, 'co64')); if (!st || !sd || !sz || !sc || !co || !tag(b, sd[0] + 12, 'mp4a')) continue;
    let cfg = 0; for (let i = sd[0] + 44; i < sd[1] - 4; i++) if (tag(b, i, 'esds')) { let k = i + 8; const enter = (t: number, skip: number) => { if (b[k] !== t) return false; k++; while (b[k] & 128) k++; k += 1 + skip; return true; }; if (enter(3, 3) && enter(4, 13) && enter(5, 0)) cfg = (b[k] << 8) | b[k + 1]; break; } if (!cfg) return;
    const obj = cfg >> 11, fr = (cfg >> 7) & 15, ch = (cfg >> 3) & 15; if (fr > 12 || !ch) return; const wide = !!find(st, 'co64'), one = u32(b, sz[0] + 4), N = Math.min(u32(b, sz[0] + 8), one ? Infinity : (sz[1] - sz[0] - 12) >> 2), C = Math.min(u32(b, co[0] + 4), (co[1] - co[0] - 8) / (wide ? 8 : 4)), R = Math.min(u32(b, sc[0] + 4), (sc[1] - sc[0] - 8) / 12);
    let i = 0, r = 0, parts: B[] = []; for (let c = 0; c < C && i < N; c++) { while (r + 1 < R && u32(b, sc[0] + 8 + (r + 1) * 12) <= c + 1) r++; let o = wide ? u32(b, co[0] + 8 + c * 8) * 2 ** 32 + u32(b, co[0] + 12 + c * 8) : u32(b, co[0] + 8 + c * 4); for (let k = u32(b, sc[0] + 12 + r * 12); k > 0 && i < N; k--, i++) { const l = one || u32(b, sz[0] + 12 + i * 4), f = l + 7; if (o + l > b.length || f > 8191) return; parts.push(Uint8Array.of(255, 0xf1, (Math.min(3, Math.max(0, (obj > 4 ? 2 : obj) - 1)) << 6) | (fr << 2) | (ch >> 2), ((ch & 3) << 6) | (f >> 11), (f >> 3) & 255, ((f & 7) << 5) | 31, 0xfc), b.subarray(o, o + l)); o += l; if (parts.length >= 5000) { yield join(...parts); parts = []; } } }
    if (parts.length) yield join(...parts); return;
  }
}

export function pieces(b: B): Generator<B> | null {
  let o = 0; if (tag(b, 0, 'ID3')) o = 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127));
  if (tag(b, 0, 'RIFF') || tag(b, 0, 'RF64')) return riff(b); if (tag(b, 0, 'fLaC')) return flac(b); if (tag(b, 0, 'OggS')) return ogg(b); if (tag(b, 4, 'ftyp')) return mp4(b);
  for (let i = o; i < Math.min(b.length, o + 65536); i++) { if (mp3(b, i) && mp3(b, i + mp3(b, i))) return walk(b, i, mp3, 2400); if (adts(b, i) > 7 && adts(b, i + adts(b, i)) > 7) return walk(b, i, adts, 2600); }
  return null;
}
