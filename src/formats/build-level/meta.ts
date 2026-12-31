import type { Meta } from '../../core/types.ts';

export default [{
  id: 'build-map', name: 'Build engine level', ext: ['map'], group: 'game',
  // The version alone is common. Check the start, the first sector and, if in reach, the wall table.
  sniff: h => {
    if (h.length < 162 || (h[0] !== 7 && h[0] !== 8)) return false;
    const v = new DataView(h.buffer, h.byteOffset, h.byteLength), word = (p: number) => v.getUint16(p, true);
    const sectors = word(20), walls = 22 + sectors * 40;
    if (v.getUint32(0, true) !== h[0] || word(16) >= 2048 || word(18) >= sectors ||
        sectors > (h[0] === 7 ? 1024 : 4096) || word(22) !== 0 || word(24) < 3 || word(24) > 16384) return false;
    return walls + 2 > h.length || (word(walls) >= Math.max(word(24), 3 * sectors) && word(walls) <= 16384);
  },
}] satisfies Meta[];
