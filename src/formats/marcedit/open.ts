import type { Cell, Open } from '../../core/types.ts';
import { marcCard, type Field } from '../rare-industry/records.ts';

// MarcBreaker's text format uses backslashes for blanks and $ for subfield boundaries.
// Split first so an escaped dollar sign stays part of the value.
const escapes: Record<string, string> = { '{dollar}': '$', '{bsol}': '\\', '\\': ' ' };
const decode = (s: string) => s.replace(/\{dollar\}|\{bsol\}|\\/g, m => escapes[m]);

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('This MarcEdit catalogue exceeds 8 MiB.');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const cards: ReturnType<typeof marcCard>[] = [];
  const rows: Cell[][] = [['Record', 'Field', 'Tag', 'Ind 1', 'Ind 2', 'Code', 'Value']];
  let leader = '', fields: Field[] = [], unknown = false;
  function finish() {
    if (!leader) return;
    if (!fields.some(f => f.subs.length)) throw new Error('A MarcEdit record has no data fields.');
    const card = marcCard(leader, fields);
    card.lines = card.lines.filter(([, value]) => value);
    cards.push(card);
    fields = [];
  }
  function row(tag: string, ind: string, code: string, value: string) {
    if (rows.length > 100_000) throw new Error('Too many MarcEdit fields or subfields.');
    rows.push([cards.length + 1, fields.length, tag, ind[0] ?? '', ind[1] ?? '', code, value]);
  }

  for (const [line] of source.matchAll(/[^\r\n]+/g)) {
    if (line.length > 65_536) throw new Error('A MarcEdit field is too long.');
    if (/^=LDR  /.test(line)) {
      finish();
      if (cards.length >= 5000) throw new Error('Too many MarcEdit records.');
      if (!/^=LDR  \d{5}[ -~]{19}$/.test(line)) throw new Error('Invalid MarcEdit leader.');
      leader = decode(line.slice(6));
      row('LDR', '', '', leader);
      continue;
    }
    if (!leader || !/^=\d{3}  ./.test(line)) throw new Error('Invalid MarcEdit record line.');
    const tag = line.slice(1, 4), data = line.slice(6);
    if (/\{(?!dollar\}|bsol\})[^{}\s]{1,32}\}/.test(data)) unknown = true;
    if (tag < '010') {
      const raw = decode(data);
      fields.push({ tag, ind: '', raw, subs: [] });
      row(tag, '', '', raw);
      continue;
    }
    if (!/^[a-z0-9\\ ]{2}\$/i.test(data)) throw new Error('Missing MarcEdit indicators or subfields.');
    const ind = data.slice(0, 2), subs: Field['subs'] = [];
    fields.push({ tag, ind: decode(ind), subs });
    for (const part of data.slice(3).split('$')) {
      if (!/^[a-z0-9]/i.test(part)) throw new Error('Invalid MarcEdit subfield code.');
      const code = part[0], value = decode(part.slice(1));
      subs.push([code, value]);
      row(tag, ind, '$' + code, value);
    }
  }
  finish();
  if (!cards.length) throw new Error('No MarcEdit records found.');
  return {
    view: { kind: 'cards', cards },
    facts: { Records: cards.length, 'Character codes': unknown ? 'Unrecognised brace mnemonics shown literally' : undefined },
    also: [
      { name: 'Fields', view: { kind: 'table', sheets: [{ name: 'Fields', header: true, rows }] } },
      { name: 'Source', view: { kind: 'text', text: source } },
    ],
  };
};

export default open;
