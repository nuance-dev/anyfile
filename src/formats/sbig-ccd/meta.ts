import type { Meta } from '../../core/types.ts';

export default [
  { id: 'sbig-st4', name: 'SBIG ST-4 raw photo', ext: ['st4'], group: 'raw',
    sniff: b => b.length === 31872 && b[31680] === 118 && /^ *\d+ *$/.test(String.fromCharCode(...b.subarray(31759, 31769))) },
  { id: 'sbig-ccd', name: 'SBIG Type 3 raw photo', ext: ['st7', 'st8'], group: 'raw',
    sniff: b => b.length >= 2048 && b[0] === 83 && /^ST-[78] (?:Compressed )?Image[\r\n]+File_version = 3[\r\n]/.test(String.fromCharCode(...b.subarray(0, 64))) },
] satisfies Meta[];
