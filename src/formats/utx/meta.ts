import type { Meta } from '../../core/types.ts';

export default [{
  id: 'utx', name: 'Universal Terminology eXchange (UTX)', ext: ['utx'], group: 'data',
  sniff: head => {
    if (head[0] !== 35 && head[0] !== 0xef) return false;
    const s = new TextDecoder().decode(head.subarray(0, 8192));
    return /^#UTX 1\.20(?=[;\r\n])/.test(s) && /(?:^#|\t)term:[a-zA-Z]{2,8}(?=[-\t\r\n])/m.test(s)
      || /^#UTX 1\.11;/.test(s) && /^#src\ttgt\tsrc:pos(?=[\t\r\n])/m.test(s);
  },
}] satisfies Meta[];
