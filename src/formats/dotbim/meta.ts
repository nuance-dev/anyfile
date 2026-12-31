import type { Meta } from '../../core/types.ts';

export default [{
  id: 'dotbim', name: 'Building model (dotbim)', ext: ['bim'], group: 'cad',
  sniff: h => {
    // PLINK variants also use .bim. The mesh array alone can exceed the sniff window.
    const s = new TextDecoder().decode(h.subarray(0, 8192));
    return /^\s*\{/.test(s) && /"mesh_id"\s*:\s*\d/.test(s)
      && (/"meshes"\s*:\s*\[/.test(s) && /"coordinates"\s*:\s*\[/.test(s)
        || /"elements"\s*:\s*\[/.test(s) && /"rotation"\s*:\s*\{\s*"q[xyzw]"/.test(s));
  },
}] satisfies Meta[];
