import type { Bytes, Meta } from '../../core/types.ts';

function header(head: Bytes) {
  const text = new TextDecoder().decode(head.subarray(0, 4096));
  return text.split(/[\r\n]/).map(line => line.trim()).find(line => line && !line.startsWith('#')) ?? '';
}

export default [
  { id: 'gidmesh', name: 'GiD postprocess mesh', ext: ['post.msh'], group: 'science',
    sniff: head => /^mesh\s+(?:"[^"]*"\s+)?dimension\s+[23]\s+elemtype\s+\w+\s+nnode\s+\d+$/i.test(header(head)) },
  { id: 'gidresults', name: 'GiD nodal results', ext: ['post.res'], group: 'science',
    sniff: head => /^gid\s+post\s+results\s+file\s+1\.\d+$/i.test(header(head)) },
] satisfies Meta[];
