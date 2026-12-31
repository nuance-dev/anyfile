import type { Meta } from '../../core/types.ts';

export default [
  { id: 'dspreset', name: 'Decent Sampler preset', ext: ['dspreset'], group: 'music',
    sniff: h => (h[0] === 60 || h[0] === 0xef || h[0] <= 32) &&
      /^\s*(?:<\?xml\s[^>]*>\s*)?(?:<!--(?:[^-]|-(?!->))*-->\s*)*<DecentSampler[\s>]/.test(new TextDecoder().decode(h.subarray(0, 4096))) },
] satisfies Meta[];
