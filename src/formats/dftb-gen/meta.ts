import type { Meta } from '../../core/types.ts';

// .gen is also a map, a mesh or a ROM. Require the type list and an indexed atom.
const meta: Meta[] = [{
  id: 'dftb-gen', name: 'DFTB+ geometry', ext: ['gen'], group: 'science',
  sniff: head => {
    const text = new TextDecoder().decode(head.subarray(0, 4096));
    const [header, species, atom] = text.replace(/#[^\r\n]*/g, '').split(/[\r\n]+/).map(s => s.trim()).filter(Boolean);
    if (!/^\d+\s+[CSF]$/i.test(header) || !species || !atom) return false;
    const types = species.split(/\s+/), fields = atom.split(/\s+/);
    return types.every(s => /^[a-z]{1,2}$/i.test(s)) && fields.length === 5 &&
      /^\d+$/.test(fields[0]) && /^\d+$/.test(fields[1]) && +fields[1] > 0 && +fields[1] <= types.length &&
      fields.slice(2).every(s => Number.isFinite(Number(s.replace(/[dD]/, 'e'))));
  },
}];
export default meta;
