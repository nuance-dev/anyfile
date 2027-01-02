import type { Open } from '../../core/types.ts';
const open: Open = async (id, { bytes, sibling }) => {
  try {
    if (id === 'rtf') return await (await import('./rtf.ts')).rtf(bytes, sibling);
    if (id === 'wri' || id === 'word-dos') return await (await import('./dos.ts')).dos(bytes);
    if (id === 'wps' || id === 'wps-early') return await (await import('./works.ts')).works(bytes);
    if (id === 'framework') return (await import('./framework.ts')).read(bytes);
    if (id === 'word-mac') return await (await import('./mac.ts')).mac(bytes);
    return await (await import('./word.ts')).word(bytes);
  } catch (e) {
    // The readers speak in whole sentences; what lies below them does not.
    if (e instanceof Error && /^[A-Z].*\.$/.test(e.message)) throw e;
    throw new Error('This document is damaged.', { cause: e });
  }
};
export default open;
