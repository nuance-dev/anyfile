import type { Meta } from '../../core/types.ts';

export default [{
  id: 'mbf', name: 'Minesweeper board', ext: ['mbf'], group: 'game',
  // No magic. Only claim unnamed files when a whole, nontrivial board fits the head.
  sniff: b => {
    const w = b[0], h = b[1], n = b[2] << 8 | b[3];
    if (n < 8 || n >= w * h || b.length !== 4 + 2 * n || b.length >= 65536) return false;
    const seen = new Set<number>();
    for (let i = 4; i < b.length; i += 2) {
      const x = b[i], y = b[i + 1];
      if (x >= w || y >= h) return false;
      seen.add(y * w + x);
    }
    return seen.size === n;
  },
}] satisfies Meta[];
