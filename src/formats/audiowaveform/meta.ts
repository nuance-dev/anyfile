import type { Meta } from '../../core/types.ts';

export default [
  {
    id: 'audiowaveform', name: 'BBC audiowaveform peaks', ext: ['dat'], group: 'audio',
    sniff(h) {
      if (h.length < 22 || (h[0] !== 1 && h[0] !== 2)) return false;
      const d = new DataView(h.buffer, h.byteOffset, h.length), v = d.getInt32(0, true);
      if ((v !== 1 && v !== 2) || (v === 2 && h.length < 26) || d.getUint32(4, true) > 1) return false;
      const rate = d.getInt32(8, true), step = d.getInt32(12, true), n = d.getUint32(16, true);
      const channels = v === 1 ? 1 : d.getInt32(20, true), start = v === 1 ? 20 : 24;
      if (rate < 1 || rate > 1000000 || step < 1 || !n || channels < 1 || channels > 32 || n * channels > 8388608) return false;
      const width = h[4] ? 1 : 2, end = start + 2 * width * channels * n;
      if (end < h.length || (h.length < 65536 && end !== h.length)) return false;
      for (let p = start; p + 2 * width <= Math.min(h.length, start + 64); p += 2 * width) {
        if (width === 1 ? d.getInt8(p) > d.getInt8(p + 1) : d.getInt16(p, true) > d.getInt16(p + 2, true)) return false;
      }
      return true;
    },
  },
  {
    id: 'audiowaveform-json', name: 'BBC audiowaveform peaks (JSON)', ext: ['json'], group: 'audio',
    sniff(h) {
      if (!h.subarray(0, 512).includes(123)) return false;
      const s = new TextDecoder().decode(h);
      return /^\s*\{/.test(s) && /"samples_per_pixel"\s*:/.test(s) && /"sample_rate"\s*:/.test(s)
        && /"bits"\s*:\s*(8|16)\b/.test(s) && /"data"\s*:\s*\[/.test(s);
    },
  },
] satisfies Meta[];
