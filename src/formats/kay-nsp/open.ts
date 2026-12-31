import { Reader } from '../../core/bytes.ts';
import type { Bytes, Open } from '../../core/types.ts';
import { MOST, pcm, show } from '../audio-rare/pcm.ts';

// Kay CSL stores 16-bit little-endian samples in word-aligned chunks.
// https://www-mmsp.ece.mcgill.ca/Documents/AudioFormats/CSL/CSL.html
const open: Open = (_, { bytes }) => {
  const r = new Reader(bytes);
  const damaged = new Error('This speech recording is damaged');
  if (bytes.length < 12 || r.str(8) !== 'FORMDS16' || r.u32() !== bytes.length - 12) throw damaged;

  let rate = 0, length = 0, recorded = '', note = '';
  const signals = new Map<string, Bytes>();
  for (let count = 0; !r.end; count++) {
    if (count >= 4096 || r.left < 8) throw damaged;
    const id = r.str(4), size = r.u32();
    if (size + (size & 1) > r.left) throw damaged;
    const data = r.bytes(size);
    r.align(2);
    if (id === 'HEDR' || id === 'HDR8') {
      if (rate || size !== (id === 'HEDR' ? 32 : 44)) throw damaged;
      const header = new Reader(data);
      recorded = header.text(20).trim();
      rate = header.u32();
      length = header.u32();
      if (rate < 3000 || rate > 192000) throw new Error('This recording has an unsupported sample rate');
    } else if (id === 'NOTE') {
      note = new Reader(data).text(Math.min(size, 512), 'latin1').trim();
    } else if (id.startsWith('SD')) {
      if (id !== 'SDA_' && id !== 'SD_B' && id !== 'SDAB') throw new Error('This recording uses an unsupported channel layout');
      if (signals.has(id) || !size || size % (id === 'SDAB' ? 4 : 2)) throw damaged;
      signals.set(id, data);
    }
  }

  // A and B may have individual chunks, or share a single interleaved chunk.
  const ab = signals.get('SDAB'), a = signals.get('SDA_'), b = signals.get('SD_B');
  if (!rate || !signals.size || (ab && signals.size !== 1) || (a && b && a.length !== b.length)) throw damaged;
  const parts = ab ? [ab] : [a, b].filter((s): s is Bytes => !!s);
  const total = parts.reduce((n, part) => n + part.length, 0);
  const channels = ab ? 2 : parts.length;
  const frames = total / (2 * channels);
  // WaveSurfer writes a frame count in the header where the specification lists bytes.
  if (length !== frames && length !== total) throw damaged;
  if (total > 2 * MOST) throw new Error('This recording is too long to play');
  const ch = parts.flatMap(part => pcm(part, 's16', ab ? 2 : 1));
  return show({ rate, ch, facts: { Recorded: recorded || undefined, Note: note || undefined, Channels: ch.length === 2 ? 'A and B' : a ? 'A' : 'B' } });
};

export default open;
