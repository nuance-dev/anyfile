import type { Bytes, Meta } from '../../core/types.ts';

// Same grammar. A pin belongs to a symbol, unless a component encloses it.
function kind(head: Bytes, name: string) {
  if (head[0] !== 118 && head[0] !== 239) return;
  const text = new TextDecoder().decode(head.subarray(0, 4096));
  if (!/^v[ \t]+\d{8}[ \t]+[12][ \t]*\r?\n[CNUPTLBVAHG][ \t]+-?\d/.test(text)) return;
  return /^([PCNU])\s+-?\d/m.exec(text)?.[1] === 'P' || /\.sym$/i.test(name) ? 'symbol' : 'sheet';
}

export default [
  { id: 'geda-sch', name: 'gEDA schematic', ext: ['sch'], group: 'electronics', sniff: (h, n) => kind(h, n) === 'sheet' },
  { id: 'geda-sym', name: 'gEDA symbol', ext: ['sym'], group: 'electronics', sniff: (h, n) => kind(h, n) === 'symbol' },
] satisfies Meta[];
