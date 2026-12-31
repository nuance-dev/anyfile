import type { Meta } from '../../core/types.ts';

export default [{
  id: 'dps-sidecar', name: 'Adobe DPS folio contents', ext: ['xml'], group: 'document',
  sniff: h => {
    const s = new TextDecoder().decode(h.subarray(0, 8192));
    if (!s.includes('<sidecar')) return false;
    return /^\s*(?:<\?xml\s[^>]*>\s*)?(?:<!--(?:[^-]|-(?!->))*-->\s*)*<sidecar\s*>/.test(s)
      && /<entry\s*>/.test(s) && /<folderName\s*>/.test(s);
  },
}] satisfies Meta[];
