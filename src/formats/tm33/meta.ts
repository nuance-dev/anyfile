import type { Meta } from '../../core/types.ts';

export default [{
  id: 'tm33', name: 'Luminaire photometry (IES TM-33 / ATLA S001)', ext: ['xml'], group: 'science',
  sniff(head) {
    const s = new TextDecoder().decode(head.subarray(0, 65536)).replace(/<!--[\s\S]*?(?:-->|$)/g, '');
    return /^\s*(?:<\?xml\s[^?]*\?>\s*)?<(?:IESTM33(?:-22)?|ATLA_S001_A)(?=[\s>])/.test(s)
      && /<Emitter[\s>]/.test(s) && /<LuminousIntensity[\s>]/.test(s) && /<IntData\s/.test(s);
  },
}] satisfies Meta[];
