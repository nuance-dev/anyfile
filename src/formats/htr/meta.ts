import type { Meta } from '../../core/types.ts';

export default [{
  id: 'htr', name: 'Motion Analysis skeleton (HTR)', ext: ['htr'], group: '3d',
  sniff: head => {
    const s = new TextDecoder().decode(head.subarray(0, 4096)).replace(/#[^\r\n]*/g, '');
    return /^\s*\[header\]\s/i.test(s) && /^\s*NumSegments[ \t]+\d+\s/im.test(s)
      && /^\s*\[SegmentNames&Hierarchy\]\s/im.test(s) && !/^\s*FileType[ \t]+gtr\b/im.test(s);
  },
}] satisfies Meta[];
