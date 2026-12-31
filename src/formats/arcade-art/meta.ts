import type { Meta } from '../../core/types.ts';

export default [
  {
    id: 'arcade-art', name: 'MakeCode Arcade sprites', ext: ['jres'], group: 'image',
    sniff: head => {
      if (head[0] !== 123 && head[0] !== 239 && head[0] > 32) return false;
      const s = new TextDecoder().decode(head);
      return /^\s*\{/.test(s) && /"mimeType"\s*:\s*"(?:image\/x-mkcd-f4|application\/mkcd-animation)"/.test(s);
    },
  },
] satisfies Meta[];
