import type { Meta } from '../../core/types.ts';

export default [{
  id: 'uvj', name: 'UVJ resin print', group: '3d', ext: ['uvj'], far: true,
  sniff(head) {
    if (head[0] !== 80 || head[1] !== 75 || head[2] !== 3 || head[3] !== 4) return false;
    const s = new TextDecoder('latin1').decode(head);
    return s.includes('slice/00000000.png') && (s.includes('config.json') || s.includes('slice/00000001.png'));
  },
}] satisfies Meta[];
