import type { Meta } from '../../core/types.ts';

export default [{
  id: 'fold', name: 'Origami pattern or model (FOLD)', group: 'design', ext: ['fold'],
  sniff(head) {
    const s = new TextDecoder().decode(head);
    return /^\s*\{/.test(s) && /"vertices_coords"\s*:\s*\[/.test(s)
      && /"(?:edges_vertices|faces_vertices)"\s*:\s*\[/.test(s);
  },
}] satisfies Meta[];
