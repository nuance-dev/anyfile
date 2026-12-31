import type { Cell, Open } from '../../core/types.ts';
import { ipacType } from './meta.ts';

// https://irsa.ipac.caltech.edu/applications/DDGEN/Doc/ipac_tbl.html
const open: Open = (_, { bytes }) => {
  if (bytes.length > 64 * 1024 * 1024) throw new Error('IPAC table is too large');
  const text = new TextDecoder().decode(bytes);
  let at = 0;
  function line() {
    const end = text.indexOf('\n', at);
    const s = text.slice(at, end < 0 ? text.length : end);
    at += s.length + 1;
    if (s.length > 65536 || !/^[\x20-\x7e]*\r?$/.test(s)) throw new Error('Invalid IPAC line');
    return s.endsWith('\r') ? s.slice(0, -1) : s;
  }

  while (text[at] === '\\') {
    line();
    if (at > 1024 * 1024) throw new Error('IPAC preamble is too long');
  }
  const headers: string[][] = [];
  const bars: number[] = [];
  while (text[at] === '|') {
    const s = line().trimEnd();
    if (headers.length === 4 || !s.endsWith('|')) throw new Error('Invalid IPAC header');
    if (!headers.length) {
      for (let i = 0; i < s.length; i++) if (s[i] === '|') bars.push(i);
      if (bars.length < 2 || bars.length > 1025) throw new Error('Invalid IPAC column count');
    }
    const fields = s.slice(1, -1).split('|');
    if (fields.length !== bars.length - 1 || bars.some(i => s[i] !== '|')) throw new Error('Misaligned IPAC header');
    headers.push(fields.map(f => f.trim()));
  }
  const header = text.slice(0, at);
  const [names, types, units, nulls] = headers;
  if (!names || names.includes('') || new Set(names).size !== names.length) throw new Error('Invalid IPAC column names');
  if (types && !types.every(ipacType)) throw new Error('Invalid IPAC column types');

  const rows: Cell[][] = [names.map((n, i) => units?.[i] ? n + ' (' + units[i] + ')' : n)];
  let missing = 0;
  while (at < text.length) {
    if (rows.length > 100000 || rows.length * names.length > 1000000) throw new Error('Too many IPAC cells');
    const s = line();
    // Data never occupy a bar position. Only trailing padding can be omitted.
    if (!s.trim() || s.trimEnd().length > bars[bars.length - 1] || s.length <= bars[bars.length - 2] + 1 ||
        bars.some(i => i < s.length && s[i] !== ' ')) throw new Error('Misaligned IPAC row');
    rows.push(names.map((_, i) => {
      const value = s.slice(bars[i] + 1, bars[i + 1]).trim();
      // The null marker is an exact string. Keep IDs and decimal precision intact.
      if (value === nulls?.[i]) { missing++; return null; }
      return value;
    }));
  }
  if (rows.length === 1) throw new Error('No IPAC data rows');
  return { view: { kind: 'table', sheets: [{ name: 'Catalog', rows, header: true }] },
    also: [{ name: 'Header', view: { kind: 'text', text: header } }],
    facts: { Rows: rows.length - 1, Columns: names.length, 'Null values': missing } };
};
export default open;
