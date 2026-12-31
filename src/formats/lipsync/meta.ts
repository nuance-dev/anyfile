import type { Meta } from '../../core/types.ts';

export default [
  { id: 'papagayo', name: 'Papagayo lip sync', ext: ['pgo'], group: 'video', magic: [{ is: "'lipsync version 1\n" }, { is: "'lipsync version 1\r" }] },
  { id: 'moho-switch', name: 'Moho switch data', ext: ['dat'], group: 'video', magic: [{ is: "'MohoSwitch1\n" }, { is: "'MohoSwitch1\r" }] },
] satisfies Meta[];
