import type { Open, Opened } from '../../core/types.ts';
const read: Open = async (id, input) => {
  switch (id) {
    case 'dicom': case 'dicomdir': return (await import('./dicom.ts')).default(input);
    case 'nifti': case 'nifti2': case 'analyze': return (await import('./nifti.ts')).nifti(input);
    case 'minc': case 'minc2': return (await import('./minc.ts')).default(input);
    case 'trk': case 'tck': case 'trx': case 'tt': return (await import('./lines.ts')).default(id, input);
    case 'gifti': case 'mz3': case 'freesurfer-surface': case 'freesurfer-values': case 'freesurfer-annot': case 'brainvoyager-srf': return (await import('./surfaces.ts')).default(id, input);
    default: return (await import('./grids.ts')).default(id, input);
  }
};
/** Programs sign the note fields of a scan with their names and versions; that says nothing about the scan. */
const SIGNED = /^(fsl|spm|nrrd|afni|nibabel|itk|ants|mrtrix|freesurfer|5\.0|\d[\d.:a-f-]*$|no patient)|\bv?\d+\.\d+\.\d+/i;
const tell = (f: Opened['facts'] = {}) => Object.fromEntries(Object.entries(f).map(([k, v]) => { if (typeof v !== 'string') return [k, v]; if (k !== 'Bundles') v = v.replace(/(https?:\/\/|www\.)\S+/g, '').replace(/\^+/g, ' ').replace(/\s+/g, ' ').trim(); return [k, k === 'About' && SIGNED.test(v) || k === 'Study' && /^e\+\d+$/.test(v) ? undefined : v]; }));
/** People get one plain sentence; what a decoder says to itself stays inside. */
const plain = (e: unknown) => { const m = (e as Error)?.message ?? ''; return new Error(/^(the|its?|this|there) [^{}\[\]]*[a-z)]$/i.test(m) ? `${m[0].toUpperCase()}${m.slice(1)}.` : /^[A-Z][^{}\[\]]*\.$/.test(m) ? m : 'This file is damaged or incomplete.', { cause: e }); };
const open: Open = async (id, input) => { try { const o = await read(id, input); return { ...o, facts: tell(o.facts) }; } catch (e) { throw plain(e); } };
export default open;
