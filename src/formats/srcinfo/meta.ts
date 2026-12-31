import type { Meta } from '../../core/types.ts';

export default [{
  id: 'srcinfo', name: 'Arch Linux package source manifest', group: 'config', ext: ['srcinfo'], names: ['.SRCINFO'],
  sniff(head) {
    if (!head.includes(61)) return false;
    const text = new TextDecoder().decode(head.subarray(0, 65536));
    return /^[ \t]*pkgbase[ \t]+=[ \t]+\S/m.test(text) && /^[ \t]*pkgver[ \t]+=[ \t]+\S/m.test(text)
      && /^[ \t]*pkgrel[ \t]+=[ \t]+\d/m.test(text) && /^[ \t]*pkgname[ \t]+=[ \t]+\S/m.test(text);
  },
}] satisfies Meta[];
