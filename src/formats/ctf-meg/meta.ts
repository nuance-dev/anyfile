import type { Meta } from '../../core/types.ts';

const header = (head: Uint8Array) => /^PATH OF DATASET:[ \t]*\r?\n[^\r\n]*[\r\n]\s*NUMBER OF (MARKERS|CLASSES):\s*\+?\d+\s+CLASSGROUPID:/i
  .exec(new TextDecoder().decode(head.subarray(0, 8192)))?.[1].toUpperCase();

export default [
  { id: 'ctf-markers', name: 'CTF MEG markers', ext: ['mrk'], group: 'science', sniff: h => header(h) === 'MARKERS' },
  { id: 'ctf-classes', name: 'CTF MEG trial classes', ext: ['cls'], group: 'science', sniff: h => header(h) === 'CLASSES' },
] satisfies Meta[];
