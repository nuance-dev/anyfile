import { Reader, ascii, concat } from '../../core/bytes.ts';
import type { Bytes, Open } from '../../core/types.ts';
import { asfFile } from './asf.ts';
import { aacSong, dolbySong, dtsSong, file, mpegSong } from './codec.ts';
import { mkvFile } from './mkv.ts';
import { mp4File } from './mp4.ts';
import { oggFile, streaminfo } from './ogg.ts';
import { aiffFile, cafFile, wavFile } from './riff.ts';
import { finish, type Song, type Tags } from './sound.ts';
import { flacPicture, id3, id3Size, merge, tail, vorbis } from './tags.ts';

function flacFile(b: Bytes, tags: Tags): Song {
  if (ascii(b, 0, 4) !== 'fLaC') throw new Error('Not a FLAC file'); const r = new Reader(b, false, 4); let info: ReturnType<typeof streaminfo> | null = null;
  for (;;) {
    if (r.left < 4) throw new Error('This file was cut off');
    const h = r.u8(), n = r.u24(), t = h & 127;
    if (n > r.left) throw new Error('This file was cut off');
    const x = r.bytes(n);
    if (t === 0) {
      if (info || n !== 34) throw new Error('Damaged FLAC settings');
      info = streaminfo(x);
    } else if (!info) throw new Error('Damaged FLAC settings');
    else if (t === 4) vorbis(x, tags);
    else if (t === 6 && (!tags.art || new Reader(x, false).u32() === 3)) tags.art = flacPicture(x) ?? tags.art;
    if (h & 128) break;
  }
  // Even a constant subframe needs a header, a sample and the frame checksum.
  if (r.left < 10 || b[r.pos] !== 0xff || (b[r.pos + 1] & 0xfe) !== 0xf8) throw new Error('There is no sound in this file');
  return { sound: file('flac', b), ...info, tags };
}
/** Files that are nothing but frames, with tags before or after. What is inside decides, not the name. */
async function bare(id: string, b: Bytes): Promise<Song> {
  const tags: Tags = {}; let o = 0; for (let n = id3Size(b); n && o < b.length; n = id3Size(b, o)) { id3(b, o, tags); o += n; } while (o < b.length && !b[o]) o++; const end = tail(b, tags); if (o >= end) throw new Error('There is no sound in this file'); const d = b.subarray(o, end);
  if (ascii(d, 0, 4) === 'fLaC') return flacFile(d, tags); if (ascii(d, 0, 4) === 'RIFF') { const s = await wavFile(d); return { ...s, tags: merge(tags, s.tags ?? {}) }; }
  let s: Song; if (id === 'aac') s = aacSong(d); else if (id === 'ac3' || id === 'eac3') s = await dolbySong(d); else if (id === 'dts') s = await dtsSong(ascii(d, 0, 8) === 'DTSHDHDR' ? stream(d) : d); else s = mpegSong(d); return { ...s, tags };
}
/** The frames inside a DTS-HD master file. */
function stream(b: Bytes): Bytes { const r = new Reader(b, false), out: Bytes[] = []; while (r.left >= 16) { const id = r.str(8), n = r.u64(); if (id === 'STRMDATA') out.push(b.subarray(r.pos, Math.min(b.length, r.pos + n))); r.skip(n + (-n & 3)); } if (!out.length) throw new Error('There is no sound in this file'); return concat(out); }

const open: Open = async (id, { bytes: b }) => {
  if (b.length < 16) throw new Error('Too short'); let s: Song;
  switch (id) {
    case 'wav': case 'bwf': case 'rf64': case 'w64': s = await wavFile(b); break; case 'aiff': case 'aifc': s = await aiffFile(b); break; case 'caf': s = await cafFile(b); break;
    case 'ogg': case 'ogg-opus': case 'ogg-flac': s = oggFile(b); break; case 'm4a': case 'm4b': case 'm4r': case 'alac': s = await mp4File(b, id); break; case 'mka': case 'weba': s = await mkvFile(b); break; case 'wma': s = await asfFile(b); break; case 'flac': s = ascii(b, 0, 4) === 'fLaC' ? flacFile(b, {}) : await bare(id, b); break; default: s = await bare(id, b);
  }
  return finish(s);
};
export default open;
