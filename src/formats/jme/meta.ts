import type { Meta } from '../../core/types.ts';

// JME has no magic. Require both counts and two atom triples before claiming an unnamed drawing.
const atom = String.raw`\[?[A-Z][a-z]?(?:H\d?)?[+-]?\d?\]?\s+[-+]?\d+(?:\.\d+)?\s+[-+]?\d+(?:\.\d+)?`;
const start = new RegExp(String.raw`^\s*[1-9]\d{0,3}\s+\d{1,4}\s+${atom}\s+${atom}(?:\s|[|>]|$)`);

export default [
  { id: 'jme', name: 'JME chemical drawing', ext: ['jme'], group: 'science',
    sniff: h => start.test(new TextDecoder().decode(h.subarray(0, 256))) },
] satisfies Meta[];
