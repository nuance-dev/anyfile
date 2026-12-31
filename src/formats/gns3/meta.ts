import type { Meta } from '../../core/types.ts';

export default [{
  id: 'gns3', name: 'GNS3 network topology', ext: ['gns3'], group: 'config',
  sniff(head) {
    const s = new TextDecoder().decode(head);
    return /^\s*\{/.test(s) && /"topology"\s*:\s*\{/.test(s) && /"project_id"\s*:/.test(s)
      && /"revision"\s*:\s*\d/.test(s) && /"node_type"\s*:/.test(s) && /"compute_id"\s*:/.test(s);
  },
}] satisfies Meta[];
