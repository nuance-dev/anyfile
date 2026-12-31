import type { Meta } from '../../core/types.ts';

export default [{
  id: 'cubism-motion3', name: 'Live2D Cubism motion', ext: ['motion3.json'], group: 'design',
  sniff(head) {
    if (!head.subarray(0, 65536).includes(123)) return false;
    const s = new TextDecoder().decode(head.subarray(0, 65536));
    return /^\s*\{/.test(s) && /"Version"\s*:\s*3\s*[,}]/.test(s) && /"Meta"\s*:\s*\{/.test(s)
      && /"TotalSegmentCount"\s*:/.test(s) && /"Curves"\s*:\s*\[/.test(s) && /"Segments"\s*:\s*\[/.test(s);
  },
}] satisfies Meta[];
