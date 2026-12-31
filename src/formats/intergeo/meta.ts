import type { Meta } from '../../core/types.ts';

const metas: Meta[] = [{
  id: 'intergeo', name: 'Intergeo construction', ext: ['i2g'], group: 'science',
  sniff(head, name) {
    if (head[0] === 80 && head[1] === 75 && head[2] === 3 && head[3] === 4) {
      // Match a member name in a ZIP local header, not a mention inside another document.
      const path = 'construction/intergeo.xml';
      for (let i = 0; i + 30 + path.length <= head.length; i++) {
        if (head[i] !== 80 || head[i + 1] !== 75 || head[i + 2] !== 3 || head[i + 3] !== 4) continue;
        if (head[i + 26] === path.length && !head[i + 27] &&
            new TextDecoder().decode(head.subarray(i + 30, i + 30 + path.length)) === path) return true;
      }
      return false;
    }
    if (!/^(?:.*[/\\])?intergeo\.xml$/i.test(name) && !/\.i2g$/i.test(name)) return false;
    const text = new TextDecoder().decode(head.subarray(0, 4096));
    return /<construction[\s>]/.test(text) && /<elements[\s>]/.test(text);
  },
}];
export default metas;
