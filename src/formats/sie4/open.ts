import type { Cell, Open } from '../../core/types.ts';
import { cp437 } from '../text-art/glyphs.ts';

// SIE 4C §§5, 8, 11. Preserve empty placeholders and quoted braces. An object
// list is one positional field, even when it has several dimension/object pairs.
function fields(line: string, objects: Map<string, string>) {
  const token = /[ \t]+|([{}])|"((?:\\"|[^"\\]|\\(?!"))*)"|([^ \t{}"]+)/y;
  const values: string[] = [];
  let list: string[] | undefined, separated = true;
  while (token.lastIndex < line.length) {
    const match = token.exec(line);
    if (!match || values.length > 16 || (list && list.length > 128)) throw new Error('Invalid SIE fields');
    const [, brace, quoted, plain] = match;
    if (brace === '{') {
      if (list || !separated || values.length !== 2 || !/^#[BR]?TRANS$/.test(values[0])) throw new Error('Unexpected SIE list');
      list = [];
    } else if (brace === '}') {
      if (!list || list.length % 2) throw new Error('Invalid SIE object pair');
      const pairs = [];
      for (let i = 0; i < list.length; i += 2) {
        const key = list[i] + ' = ' + list[i + 1], name = objects.get(key);
        pairs.push(name ? key + ' (' + name + ')' : key);
      }
      values.push(pairs.join(' · '));
      list = undefined;
    } else if (quoted !== undefined || plain !== undefined) {
      if (!separated) throw new Error('Invalid SIE separator');
      const value = plain ?? quoted.replaceAll('\\"', '"');
      if (value.includes('\t')) throw new Error('Invalid SIE text');
      if (list && (!value || (list.length % 2 === 0 && !/^\d+$/.test(value)))) throw new Error('Invalid SIE dimension');
      // Some programs leave the object list out, or write it as an empty text.
      if (!list && values.length === 2 && /^#[BR]?TRANS$/.test(values[0])) { values.push(''); if (!value) { separated = false; continue; } }
      (list ?? values).push(value);
    } else {
      separated = true;
      continue;
    }
    separated = brace === '{';
  }
  if (list) throw new Error('Unclosed SIE object list');
  return values;
}

function date(value: string) {
  if (!/^\d{8}$/.test(value)) throw new Error('Invalid SIE date');
  const iso = value.slice(0, 4) + '-' + value.slice(4, 6) + '-' + value.slice(6);
  const time = Date.parse(iso);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== iso) throw new Error('Invalid SIE date');
  return iso;
}

// Keep cents exact through summation and through the table's number formatting.
function cents(value: string) {
  if (!/^-?(?:\d{1,32}(?:[.,]\d{0,2})?|[.,]\d{1,2})$/.test(value)) throw new Error('Invalid SIE amount');
  const [whole, fraction = ''] = value.split(/[.,]/);
  return BigInt(whole + fraction.padEnd(2, '0'));
}
function money(n: bigint) {
  const s = (n < 0n ? -n : n).toString().padStart(3, '0');
  return (n < 0n ? '-' : '') + s.slice(0, -2) + '.' + s.slice(-2);
}

const supported = new Set(['#FLAGGA', '#FORMAT', '#SIETYP', '#VALUTA', '#KONTO', '#OBJEKT',
  '#VER', '#TRANS', '#RTRANS', '#BTRANS', '#IB', '#UB', '#RES']);

const open: Open = (_, { bytes }) => {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('SIE file exceeds 16 MiB');
  const accounts = new Map<string, string>(), objects = new Map<string, string>();
  const journal: Cell[][] = [['Voucher', 'Date', 'Account', 'Account name', 'Debit', 'Credit', 'Text', 'Dimension = object', 'Quantity']];
  const vouchers: Cell[][] = [['Voucher', 'Date', 'Description', 'Debit', 'Credit', 'Difference', 'Postings', 'Registered']];
  const balances: Cell[][] = [['Year offset', 'Account', 'Account name', 'Balance', 'Amount', 'Quantity']];
  const kinds = new Map([['#IB', 'Opening'], ['#UB', 'Closing'], ['#RES', 'Result']]);
  let voucher: { id: string; day: string; text: string; registered: string; start: number; debit: bigint; credit: bigint } | undefined;
  let flag = false, body = false, format = false, type = '', currency = '', records = 0, size = 0;
  let removed = 0, supplements = 0, unbalanced = 0, omitted = 0;
  function add(sheet: Cell[][], row: Cell[]) {
    for (const cell of row) if (typeof cell === 'string') size += cell.length;
    if (size > 16_000_000) throw new Error('SIE table too large');
    sheet.push(row);
  }

  // The format asks for the old PC character set. Newer programs write UTF-8 and still say PC8.
  let utf8: TextDecoder | undefined; if (bytes.some(c => c > 127)) try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); utf8 = new TextDecoder(); } catch { /* the old set */ }
  for (let start = 0; start < bytes.length;) {
    let end = bytes.indexOf(10, start);
    if (end < 0) end = bytes.length;
    if (end - start > 8192 || ++records > 100000) throw new Error('SIE record limit exceeded');
    const raw = bytes.subarray(start, end > start && bytes[end - 1] === 13 ? end - 1 : end);
    start = end + 1;
    if (raw.some(c => c === 127 || (c < 32 && c !== 9))) throw new Error('Invalid SIE control character');
    const line = (utf8 ? utf8.decode(raw) : cp437(raw)).trim();
    if (!line) continue;
    if (voucher && !body) {
      if (line === '{') { body = true; continue; }
      // A voucher without a block has no postings.
      add(vouchers, [voucher.id, voucher.day, voucher.text, money(0n), money(0n), money(0n), 0, voucher.registered]);
      voucher = undefined;
    }
    if (line === '}') {
      if (!voucher || journal.length === voucher.start) throw new Error('Empty or unexpected SIE block');
      const { id, day, text, debit, credit, start: first, registered } = voucher;
      if (debit !== credit) unbalanced++;
      add(vouchers, [id, day, text, money(debit), money(credit), money(debit - credit), journal.length - first, registered]);
      voucher = undefined;
      body = false;
      continue;
    }

    if (!flag) {
      if (!/^#FLAGGA[ \t]+(?:[01]|"[01]")$/.test(line)) throw new Error('Missing SIE flag');
      flag = true;
      continue;
    }
    // Other export records (e.g. object budgets) have their own list syntax.
    const label = /^#[A-Z]+(?=[ \t]|$)/i.exec(line)?.[0].toUpperCase();
    if (!label) throw new Error('Invalid SIE record');
    if (!voucher && !supported.has(label)) {
      omitted++;
      continue;
    }
    const inline = label === '#VER' && /[ \t]\{$/.test(line);
    const [tag, ...v] = fields(label + line.slice(label.length, inline ? -1 : undefined).trimEnd(), objects);
    if (voucher) {
      if (!/^#[BR]?TRANS$/.test(tag) || !v[0] || v.length < 3 || v.length > 7) throw new Error('Invalid SIE posting');
      const amount = cents(v[2]), day = v[3] ? date(v[3]) : voucher.day;
      // The effective journal consists only of TRANS. RTRANS duplicates the
      // next TRANS for older readers, BTRANS records a deleted posting.
      if (tag === '#RTRANS') { supplements++; continue; }
      if (tag === '#BTRANS') { removed++; continue; }
      if (amount < 0n) voucher.credit -= amount;
      else voucher.debit += amount;
      add(journal, [voucher.id, day, v[0], accounts.get(v[0]) ?? '', amount >= 0n ? money(amount) : null,
        amount < 0n ? money(-amount) : null, v[4] ?? '', v[1], v[5] ?? '']);
    } else if (tag === '#FORMAT') {
      if (format || v.length !== 1 || v[0] !== 'PC8') throw new Error('Expected SIE PC8 encoding');
      format = true;
    } else if (tag === '#SIETYP') {
      if (type || v.length !== 1 || !/^[1-4]$/.test(v[0])) throw new Error('Expected SIE type 1 to 4');
      type = v[0];
    } else if (tag === '#VALUTA') {
      if (currency || v.length !== 1 || !/^[A-Z]{3}$/.test(v[0] ?? '')) throw new Error('Invalid SIE currency');
      currency = v[0];
    } else if (tag === '#KONTO') {
      if (!v[0] || !v[1] || accounts.has(v[0])) throw new Error('Invalid SIE account');
      accounts.set(v[0], v[1]);
    } else if (tag === '#OBJEKT') {
      const key = v[0] + ' = ' + v[1];
      if (!/^\d+$/.test(v[0]) || !v[1] || !v[2] || v[2].length > 256) throw new Error('Invalid SIE object');
      // A repeated object is renamed, as accounting programs read it.
      objects.set(key, v[2]);
    } else if (kinds.has(tag)) {
      if (!/^-?\d+$/.test(v[0]) || !v[1]) throw new Error('Invalid SIE balance');
      add(balances, [v[0], v[1], accounts.get(v[1]) ?? '', kinds.get(tag)!, money(cents(v[2])), v[3] ?? '']);
    } else if (tag === '#VER') {
      if (!format || !type || v.length > 6) throw new Error('Invalid SIE voucher');
      const id = [v[0], v[1] || '(unnumbered ' + vouchers.length + ')'].filter(Boolean).join(' ');
      voucher = { id, day: date(v[2]), text: v[3] ?? '', registered: v[4] ? date(v[4]) : '', start: journal.length, debit: 0n, credit: 0n };
      body = inline;
    } else throw new Error('Unexpected SIE record');
  }
  if (voucher || journal.length === 1 && balances.length === 1) throw new Error('Incomplete or missing SIE journal');
  function sheet(name: string, rows: Cell[][]) {
    const header = rows[0];
    for (let col = header.length - 1; col >= 0; col--) {
      if (['Debit', 'Credit', 'Amount'].includes(String(header[col]))) header[col] += ' (' + (currency || 'SEK') + ')';
      else if (rows.every((row, i) => !i || row[col] === '')) for (const row of rows) row.splice(col, 1);
    }
    return { name, rows, header: true };
  }
  // Types 1 to 3 carry the balances only.
  const sheets = journal.length > 1 ? [sheet('Postings', journal), sheet('Vouchers', vouchers)] : [];
  if (balances.length > 1) sheets.push(sheet('Balances', balances));
  return { view: { kind: 'table', sheets }, facts: {
    Type: type && type !== '4' ? `SIE ${type}, balances only` : undefined, Currency: currency || 'SEK', Vouchers: vouchers.length - 1 || undefined, Postings: journal.length - 1 || undefined,
    'Unbalanced vouchers': unbalanced || undefined, 'Removed postings excluded': removed || undefined,
    'Supplement markers excluded': supplements || undefined, 'Other records omitted': omitted || undefined,
  } };
};
export default open;
