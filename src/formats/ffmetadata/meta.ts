import type { Meta } from '../../core/types.ts';

export default [{
  id: 'ffmetadata', name: 'FFmpeg chapters and tags', ext: ['ffmeta', 'ffmetadata'], group: 'video',
  sniff: h => (h[0] === 59 || h[0] === 0xef) && /^;FFMETADATA1[\r\n]/.test(new TextDecoder().decode(h.subarray(0, 16))),
}] satisfies Meta[];
