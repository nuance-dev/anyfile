import type { Meta } from '../../core/types.ts';

export default [{
  id: 'gdml', name: 'Geant4 detector geometry (GDML)', group: '3d', ext: ['gdml'],
  sniff: head => {
    const s = new TextDecoder().decode(head.subarray(0, 4096));
    let i = 0;
    while (i < s.length) {
      if (/\s/.test(s[i])) { i++; continue; }
      const end = s.startsWith('<!--', i) ? '-->' : s.startsWith('<?xml', i) ? '?>' : '';
      if (!end) return /^<gdml[\s>]/.test(s.slice(i));
      const at = s.indexOf(end, i + 2);
      if (at < 0) return false;
      i = at + end.length;
    }
    return false;
  },
}] satisfies Meta[];
