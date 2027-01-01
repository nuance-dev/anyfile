import type { Meta } from '../../core/types.ts';

export default [{
  id: 'jflap', name: 'JFLAP automaton', ext: ['jff'], group: 'design',
  sniff(head) {
    const s = new TextDecoder().decode(head.subarray(0, 4096));
    return /<structure>\s*<type>\s*(fa|pda|turing|mealy|moore)\s*<\/type>/.test(s) && /<(automaton>|state\s|block\s)/.test(s);
  },
}] satisfies Meta[];
