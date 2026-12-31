import type { Meta } from '../../core/types.ts';

export default [{
  id: 'minix', name: 'MINIX filesystem image', group: 'disk', ext: ['minix', 'img'], far: true,
  sniff(b) {
    if (b.length < 1056) return false;
    const s = new DataView(b.buffer, b.byteOffset + 1024, 32);
    const word = (p: number) => s.getUint16(p, true);
    // The two-byte magic alone is too short. Check the map counts and zone layout too.
    const v3 = word(24) === 0x4d5a && [1024, 2048, 4096].includes(word(28));
    const p = v3 ? 6 : 4;
    return (v3 || [0x137f, 0x138f, 0x2468, 0x2478].includes(word(16))) &&
      word(p) > 0 && word(p + 2) > 0 && word(p + 4) > 2 + word(p) + word(p + 2) && word(p + 6) === 0;
  },
}] satisfies Meta[];
