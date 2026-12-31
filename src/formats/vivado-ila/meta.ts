import type { Meta } from '../../core/types.ts';

export default [{
  id: 'vivado-ila', name: 'Logic analyser capture (Vivado ILA)', ext: ['csv'], group: 'electronics',
  // A consistent column count also matches generic CSV, even without an extension.
  magic: [{ is: "'Sample in Buffer,Sample in Window,TRIGGER," },
    { at: 3, is: "'Sample in Buffer,Sample in Window,TRIGGER," }],
  sniff: head => {
    if (head[0] !== 83 && head[0] !== 0xef) return false;
    const s = new TextDecoder().decode(head.subarray(0, 65536));
    return /^Sample in Buffer,Sample in Window,TRIGGER,[^\r\n]+\r?\n[ \t]*Radix - UNSIGNED,UNSIGNED,UNSIGNED,/.test(s);
  },
}] satisfies Meta[];
