import type { Meta } from '../../core/types.ts';
const magic = ['AC1012', 'AC1013', 'AC1014', 'AC1015', 'AC1018', 'AC1021', 'AC1024', 'AC1027', 'AC1032'].map(v => ({ is: `'${v}` }));
export default [
  { id: 'dwg', name: 'AutoCAD drawing', ext: ['dwg', 'sv$'], group: 'cad', magic },
  { id: 'dwt', name: 'AutoCAD template', ext: ['dwt'], group: 'cad', magic },
  { id: 'dws', name: 'AutoCAD standards', ext: ['dws'], group: 'cad', magic },
] satisfies Meta[];
