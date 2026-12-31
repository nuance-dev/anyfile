import type { Cell, Open } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';

const lists = new Map(Object.entries({
  ACCNT: 'Accounts', CUST: 'Customers', VEND: 'Vendors', INVITEM: 'Items', EMP: 'Employees', CLASS: 'Classes',
}));
const labels = new Map(Object.entries({
  DATE: 'Date', TRNSTYPE: 'Type', DOCNUM: 'Document', ACCNT: 'Account', AMOUNT: 'Amount',
  NAME: 'Name', MEMO: 'Memo', CLASS: 'Class', ACCNTTYPE: 'Account type', ACCNUM: 'Number', DESC: 'Description',
}));

// Each record type declares its own field order. Merge only like-named fields on the same sheet.
type Row = Map<string, string>;
function table(name: string, records: Row[]) {
  const used = new Set<string>();
  for (const record of records) for (const key of record.keys()) {
    used.add(key);
    if (used.size > 256 || used.size * records.length > 1000000) throw new Error('IIF table too wide');
  }
  const order = new Set(['Entry', 'Line', ...labels.keys(), ...used]);
  const fields = [...order].filter(f => used.has(f));
  const rows: Cell[][] = [fields.map(f => labels.get(f) ?? f)];
  for (const record of records) rows.push(fields.map(f => record.get(f) ?? null));
  return { name, header: true, rows };
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 32 * 1024 * 1024) throw new Error('IIF file too large');
  const journal: Row[] = [], sheets = new Map<string, Row[]>([['Transactions', journal]]);
  const headers = new Map<string, string[]>();
  let entry: Row[] = [], transactions = 0, skipped = 0, lines = 0, cells = 0;
  const discard = () => { skipped += entry.length; entry = []; };

  for (const [line] of decodeText(bytes).matchAll(/[^\r\n]+/g)) {
    if (++lines > 100000 || line.length > 65536) throw new Error('IIF record limit exceeded');
    if (line.startsWith(';') || !line.trim()) continue;
    const [code, ...values] = line.split('\t', 258).map(v =>
      v.length >= 2 && v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1).replaceAll('""', '"') : v);
    if (values.length > 256 || (cells += values.length) > 1000000) throw new Error('Too many IIF fields');
    const tag = code.toUpperCase();
    if (tag.startsWith('!')) {
      discard();
      const type = tag.slice(1);
      if (type === 'TRNS' || type === 'SPL' || lists.has(type)) {
        const fields = values.map(v => v.trim().toUpperCase());
        while (fields.length && !fields.at(-1)) fields.pop();
        if (fields.some(f => !f || f.length > 128) || new Set(fields).size !== fields.length) throw new Error('Ambiguous IIF header');
        headers.set(type, fields);
      }
      continue;
    }

    // Never present a partial posting as a complete transaction.
    if (tag === 'ENDTRNS') {
      if (entry.length >= 2 && !values.some(Boolean)) {
        transactions++;
        for (const record of entry) journal.push(record);
        entry = [];
      } else { discard(); skipped++; }
      continue;
    }
    if (tag !== 'SPL') discard();
    const fields = headers.get(tag);
    if (!fields || (tag === 'SPL' && !entry.length) || values.slice(fields.length).some(Boolean)) {
      discard(); skipped++; continue;
    }
    const record = new Map<string, string>();
    for (let i = 0; i < values.length; i++) if (values[i]) record.set(fields[i], values[i]);
    if (tag === 'TRNS' || tag === 'SPL') {
      if (!record.has('ACCNT') || !record.has('AMOUNT')) { discard(); skipped++; continue; }
      record.set('Entry', String(transactions + 1));
      record.set('Line', tag === 'TRNS' ? 'Main' : 'Split');
      entry.push(record);
    } else {
      if (!record.has('NAME')) { skipped++; continue; }
      const name = lists.get(tag)!;
      if (!sheets.has(name)) sheets.set(name, []);
      sheets.get(name)!.push(record);
    }
  }
  discard();
  const tables = [];
  for (const [name, records] of sheets) if (records.length) tables.push(table(name, records));
  if (!tables.length) throw new Error('No complete IIF transactions or lists');
  return { view: { kind: 'table', sheets: tables }, facts: { Transactions: transactions, 'Records omitted': skipped || undefined } };
};
export default open;
