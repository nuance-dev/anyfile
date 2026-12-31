import type { Meta } from '../../core/types.ts';

export default [{
  id: 'gdyn', name: 'GIMP paint dynamics', ext: ['gdyn'], group: 'design',
  magic: [{ is: "'# GIMP dynamics file" }],
}] satisfies Meta[];
