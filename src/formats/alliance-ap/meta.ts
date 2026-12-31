import type { Meta } from '../../core/types.ts';

// Alliance logical and physical files share a version line. P identifies the physical view.
export default [{
  id: 'alliance-ap', name: 'Chip layout (Alliance AP)', ext: ['ap'], group: 'electronics',
  sniff: head => head[0] === 86 && /^V +ALLIANCE +(?:2\.2 +SETUP *: *2|: *6) *\r?\nH +[^,\r\n]+, *P *,/.test(new TextDecoder().decode(head.subarray(0, 256))),
}] satisfies Meta[];
