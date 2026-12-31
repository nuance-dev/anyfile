import { decodeText } from '../../core/bytes.ts';
import type { Bytes, Open, Opened } from '../../core/types.ts';
const syntax = (b: Bytes): Opened => { const text = decodeText(b).replace(/^\ufeff/, ''); return { view: { kind: 'text', text }, facts: { Lines: text.split('\n').length } }; };
const read = async (id: string, b: Bytes, name: string): Promise<Opened> => {
  switch (id) {
    case 'sas7bdat': return (await import('./sas.ts')).sas7bdat(b);
    case 'sas7bcat': return (await import('./sas.ts')).sas7bcat(b);
    case 'sas-xpt': return (await import('./sas.ts')).xpt(b);
    case 'spss-sav': case 'zsav': return (await import('./spss.ts')).sav(b);
    case 'spss-por': return (await import('./spss.ts')).por(b);
    case 'spss-spv': return (await import('./spv.ts')).spv(b);
    case 'spss-syntax': return syntax(b);
    case 'stata-dta': return (await import('./stata.ts')).dta(b);
    case 'smcl': return (await import('./stata.ts')).smcl(b);
    case 'rdata': case 'rds': return (await import('./r.ts')).rdata(b, name);
    case 'jmp': return (await import('./jmp.ts')).jmp(b);
    case 'jamovi': return (await import('./office.ts')).omv(b);
    case 'jasp': return (await import('./office.ts')).jasp(b);
    case 'prism': return (await import('./prism.ts')).prism(b);
    case 'pzfx': return (await import('./prism.ts')).pzfx(b);
    case 'origin': return (await import('./opj.ts')).opj(b);
    case 'statistica': return (await import('./survey.ts')).sta(b);
    case 'eviews': return (await import('./survey.ts')).wf1(b);
    case 'gretl': return (await import('./survey.ts')).gdt(b);
    case 'epidata-epx': return (await import('./survey.ts')).epx(b);
    case 'epidata-rec': return (await import('./survey.ts')).rec(b);
    case 'minitab-mtp': return (await import('./survey.ts')).mtp(b);
  }
  throw new Error('This file cannot be read.');
};
/** A reader that runs off the end speaks in offsets; people get a sentence. */
const open: Open = async (id, { bytes, name }) => { try { return await read(id, bytes, name); } catch (e) { if (e instanceof Error && e.constructor === Error && /^[A-Z].*\.$/.test(e.message)) throw e; throw new Error('This file is damaged or cut short.', { cause: e }); } };
export default open;
