import type { Meta } from '../../core/types.ts';

// IRSA allows any nonempty prefix of a type name.
const typeNames = ['int', 'long', 'float', 'double', 'real', 'char', 'date'];
export function ipacType(s: string) {
  const prefix = s.trim().toLowerCase();
  return !!prefix && typeNames.some(t => t.startsWith(prefix));
}

export default [
  { id: 'ipac', name: 'IPAC astronomy table', ext: ['tbl', 'ipac'], group: 'science', sniff: head => {
    if (head[0] !== 0x5c && head[0] !== 0x7c) return false;
    const lines = new TextDecoder().decode(head).split(/\r?\n/);
    const i = lines.findIndex(line => !line.startsWith('\\'));
    if (i < 0 || i + 1 >= lines.length) return false;
    const names = lines[i].trimEnd(), types = lines[i + 1].trimEnd();
    if (!names.startsWith('|') || !names.endsWith('|') || names.length < 3 || types.length !== names.length) return false;
    for (let j = 0; j < names.length; j++) if ((names[j] === '|') !== (types[j] === '|')) return false;
    return types.slice(1, -1).split('|').every(ipacType);
  } },
] satisfies Meta[];
