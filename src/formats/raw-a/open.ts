import type { Open } from '../../core/types.ts';
const open: Open = async (_id, { bytes }) => (await import('./engine.ts')).develop(bytes);
export default open;
