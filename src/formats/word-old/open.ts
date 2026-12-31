import type { Bytes, Open, Opened } from '../../core/types.ts';
type DOS = typeof import('./dos.ts');
const OLD: Record<string, keyof DOS> = { wordstar: 'wordstar', 'wordstar-2000': 'wordstar2000', multimate: 'multimate', displaywrite: 'rft', 'samna-word': 'samna', 'lotus-manuscript': 'manuscript', 'pfs-write': 'pfswrite', 'first-choice': 'firstchoice', 'q-and-a-write': 'qanda', sprint: 'sprint', volkswriter: 'volkswriter', ceowrite: 'ceowrite', 'wps-plus': 'wpsplus', 'wang-iwp': 'wang', wordmarc: 'wordmarc', 'pc-type': 'pctype', 'st-writer': 'stwriter', deskmate: 'deskmate', quill: 'quill', 'appleworks-2': 'appleworks2' };
const read: Open = async (id, { bytes }) => {
  if (OLD[id]) return ((await import('./dos.ts'))[OLD[id]] as (b: Bytes) => Opened)(bytes);
  switch (id) {
    case 'ami-pro': return (await import('./tagged.ts')).amipro(bytes);
    case 'text602': return (await import('./tagged.ts')).t602(bytes);
    case 'word-pro': return (await import('./lwp.ts')).wordpro(bytes);
    case 'macwrite': return (await import('./mac.ts')).macwrite(bytes);
    case 'clarisworks': return (await import('./mac.ts')).clarisworks(bytes);
    case 'abiword': return (await import('./xml.ts')).abiword(bytes);
    case 'kword': return (await import('./xml.ts')).kword(bytes);
    case 'uof': return (await import('./xml.ts')).uof(bytes);
    case 'hwp': return (await import('./hwp.ts')).hwp5(bytes);
    case 'hwp-3': return (await import('./hwp.ts')).hwp3(bytes);
    case 'hwpx': return (await import('./hwp.ts')).hwpx(bytes);
  }
  return (await import('./wp.ts')).wordperfect(id === 'wordperfect-4' ? 'wp4' : id, bytes);
};
/** Whatever breaks inside, people read one sentence. */
const open: Open = async (id, input) => { try { return await read(id, input); } catch (e) { const m = (e as Error)?.message ?? ''; throw /\.$/.test(m) || /^not [A-Z]/.test(m) ? e : new Error(m === 'nothing to read' ? 'There is no text in this file.' : 'This file is damaged or cut short.'); } };
export default open;
