import type { Meta } from '../../core/types.ts';

export default [
  { id: 'pae', name: 'Plaine & Easie incipit', ext: ['pae'], group: 'music', sniff: b => {
    const s = new TextDecoder().decode(b.subarray(0, 8192)).trimStart();
    if (s.startsWith('{')) return /"clef"\s*:\s*"[GCF][+-][1-5]"/.test(s) && /"data"\s*:\s*"[^"]*[A-G]/.test(s);
    return s.startsWith('@') && /^@clef:\s*[GCF][+-][1-5]\s*$/m.test(s) && /^@data:.*[A-G]/m.test(s);
  } },
  { id: 'gabc', name: 'Gregorian chant (GABC)', ext: ['gabc'], group: 'music', sniff: b => {
    const s = new TextDecoder().decode(b.subarray(0, 16384));
    return /^name:.*;/m.test(s) && /^%%[ \t]*\r?\n\s*\([cf]b?[1-4]\)/m.test(s);
  } },
] satisfies Meta[];
