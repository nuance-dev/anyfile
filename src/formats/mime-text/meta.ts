import type { Bytes, Meta } from '../../core/types.ts';

// Standalone MIME bodies need no header. Emacs writes one even on .txt files.
export const header = /^Content-Type:[ \t]*text\/(richtext|enriched)\r?\n(?:Text-Width: *[0-9]+\r?\n)?\r?\n/i;
const sniff = (type: string) => (h: Bytes) => (h[0] === 67 || h[0] === 99) &&
  header.exec(new TextDecoder().decode(h.subarray(0, 128)))?.[1].toLowerCase() === type;

export default [
  { id: 'mime-richtext', name: 'MIME rich text', group: 'document', ext: ['rtx'], sniff: sniff('richtext') },
  { id: 'mime-enriched', name: 'MIME enriched text', group: 'document', ext: ['txte'], sniff: sniff('enriched') },
] satisfies Meta[];
