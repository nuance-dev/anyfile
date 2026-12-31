import type { Meta } from '../../core/types.ts';

export default [{
  id: 'brat', name: 'brat standoff annotations', ext: ['ann'], group: 'data',
  sniff: head => {
    if (head[0] !== 0xef && !'TERAMN#*'.includes(String.fromCharCode(head[0]))) return false;
    const text = new TextDecoder().decode(head.subarray(0, 4096));
    return /^(?:[TERAMN#]\d{1,12}|\*)\t/.test(text) &&
      /^T\d{1,12}\t\S+ \d+ \d+(?:;\d+ \d+)*\t[^\r\n]+/m.test(text);
  },
}] satisfies Meta[];
