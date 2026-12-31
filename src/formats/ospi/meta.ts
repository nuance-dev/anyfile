import type { Meta } from '../../core/types.ts';

export default [{
  id: 'ospi', name: 'OSPI imposition plan', ext: ['json'], group: 'design',
  sniff(head) {
    const s = new TextDecoder().decode(head.subarray(0, 65536));
    if (!/^\s*\{/.test(s) || !/"plan"\s*:\s*\[/.test(s) || !/"slots"\s*:\s*\[/.test(s)
      || !/"page_width"\s*:/.test(s) || !/"page_height"\s*:/.test(s) || !/"(?:remote_)?file"\s*:/.test(s)) return false;
    try {
      const { plan } = JSON.parse(s);
      return Array.isArray(plan) && plan.some(sheet => typeof sheet?.page_width === 'number'
        && typeof sheet.page_height === 'number' && Array.isArray(sheet.slots)
        && sheet.slots.some((slot: { left?: unknown; top?: unknown; file?: unknown; remote_file?: { url?: unknown } }) => typeof slot?.left === 'number' && typeof slot.top === 'number'
          && (typeof slot.file === 'string' || typeof slot.remote_file?.url === 'string')));
    } catch {
      // A long plan can extend beyond the detector's window.
      return head.length >= 65536 && /^\s*\{\s*"plan"\s*:\s*\[/.test(s) && /"left"\s*:/.test(s) && /"top"\s*:/.test(s);
    }
  },
}] satisfies Meta[];
