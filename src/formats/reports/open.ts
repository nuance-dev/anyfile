import type { Open } from '../../core/types.ts';
const open: Open = async (id, input) => id[0] === 'p' ? (await import('./powerbi.ts')).powerbi(id, input) : (await import('./tableau.ts')).tableau(id, input);
export default open;
