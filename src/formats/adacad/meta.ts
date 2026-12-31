import type { Meta } from '../../core/types.ts';

export default [{
  id: 'adacad', name: 'AdaCAD weaving workspace', group: 'design', ext: ['ada'],
  sniff: head => {
    const s = new TextDecoder().decode(head);
    return /^\s*\{/.test(s) && /"type"\s*:\s*"mixer"/.test(s) && /"draft_nodes"\s*:\s*\[/.test(s)
      && /"(?:compressed_draft|loom_settings)"\s*:/.test(s);
  },
}] satisfies Meta[];
