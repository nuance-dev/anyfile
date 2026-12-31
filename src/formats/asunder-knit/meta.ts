import type { Meta } from '../../core/types.ts';

export default [{
  id: 'asunder-knit', name: 'Asunder Knit chart', ext: ['knit'], group: 'design',
  sniff(head) {
    const zip = head[0] === 80 && head[1] === 75 && head[2] === 3 && head[3] === 4;
    if (!zip && !head.subarray(0, 64).includes(123)) return false;
    const s = new TextDecoder().decode(head);
    // Deflated manifests may hide the plugin name. Leave those to the extension.
    if (zip) return s.includes('manifest.json') && s.includes('KNIT_CHART_STATE');
    return /^\s*\{/.test(s) && /"knittingMode"\s*:/.test(s) && /"castOnWidth"\s*:/.test(s) && /"rows"\s*:\s*\[/.test(s);
  },
}] satisfies Meta[];
