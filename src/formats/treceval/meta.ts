import type { Bytes, Meta } from '../../core/types.ts';

const first = (head: Bytes) => new TextDecoder().decode(head.subarray(0, 4096))
  .trimStart().split(/[\r\n]/, 1)[0].trimEnd().split(/[ \t]+/, 7);

export default [
  { id: 'trecrun', name: 'TREC retrieval run', ext: ['trec'], group: 'table',
    sniff(head) {
      const f = first(head);
      return f.length === 6 && f[1] === 'Q0' && /^\d+$/.test(f[3]) && Number.isFinite(+f[4]);
    } },
  // Four whitespace-separated fields alone are too common to identify a judgment file.
  { id: 'qrels', name: 'TREC relevance judgments', ext: ['qrels'], group: 'table', names: ['qrels'],
    sniff(head, name) {
      if (!/(^|[./\\_-])qrels([._-]|$)/i.test(name)) return false;
      const f = first(head);
      return f.length === 4 && /^[+-]?\d+$/.test(f[3]);
    } },
] satisfies Meta[];
