import type { Meta } from '../../core/types.ts';

export default [{
  id: 'floorplanner', name: 'Floorplanner floor plan (FML)', group: 'cad', ext: ['fml', 'json'],
  sniff: head => {
    const s = new TextDecoder().decode(head.subarray(0, 65536));
    if (!/^\s*\{/.test(s)) return false;
    const project = /"floors"\s*:\s*\[/.test(s) && /"designs"\s*:\s*\[/.test(s);
    // A long wall or item list can push the other lists out of the first 64 KiB.
    const walls = /"walls"\s*:\s*\[/.test(s) && /"a"\s*:\s*\{/.test(s) && /"b"\s*:\s*\{/.test(s);
    const furniture = /"items"\s*:\s*\[/.test(s) && /"refid"\s*:/.test(s);
    return (walls || furniture) && (project || /"(az|bz)"\s*:\s*\{/.test(s)
      || /"(balance|z_height)"\s*:/.test(s) || /"areas"\s*:\s*\[/.test(s) && /"surfaces"\s*:\s*\[/.test(s));
  },
}] satisfies Meta[];
