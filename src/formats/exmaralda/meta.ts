import type { Meta } from '../../core/types.ts';

export default [{
  id: 'exmaralda', name: 'EXMARaLDA Basic Transcription', ext: ['exb'], group: 'subtitle',
  sniff(head) {
    const encoding = head[0] === 255 && head[1] === 254 ? 'utf-16le' :
      head[0] === 254 && head[1] === 255 ? 'utf-16be' : 'utf-8';
    const s = new TextDecoder(encoding).decode(head.subarray(0, 4096));
    let i = 0;
    for (;;) {
      while (s.charCodeAt(i) <= 32) i++;
      const close = s.startsWith('<?', i) ? '?>' : s.startsWith('<!--', i) ? '-->' :
        s.startsWith('<!DOCTYPE basic-transcription ', i) ? '>' : '';
      if (!close) return /^<basic-transcription(?=[\s>])/.test(s.slice(i));
      const end = s.indexOf(close, i + 2);
      if (end < 0) return false;
      i = end + close.length;
    }
  },
}] satisfies Meta[];
