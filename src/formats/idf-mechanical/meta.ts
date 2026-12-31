import type { Bytes, Meta } from '../../core/types.ts';

function fileType(head: Bytes) {
  const start = new TextDecoder().decode(head.subarray(0, 4096)).replace(/^#[^\r\n]*/gm, '');
  return /^\s*\.HEADER[ \t]*[\r\n]+\s*(BOARD|LIBRARY)_FILE[ \t]+3(?:\.0+)?\s/i.exec(start)?.[1].toUpperCase();
}

export default [
  { id: 'idf-board', name: 'Mechanical board drawing (IDF 3)', ext: ['emn'], group: 'cad', sniff: h => fileType(h) === 'BOARD' },
  { id: 'idf-library', name: 'Component outlines (IDF 3)', ext: ['emp'], group: 'cad', sniff: h => fileType(h) === 'LIBRARY' },
] satisfies Meta[];
