import type { Cell, Open } from '../../core/types.ts';

// BGCI ITF2, sections A–G. A transfer contains one header and a sequence of
// accessions. Commas, line breaks and record markers inside quotes are data.
type Fields = Record<string, string>;
const status = { C: 'Current', D: 'Dead', T: 'Transferred', S: 'Stored dormant', O: 'Other' };
const material = { P: 'Whole plant', S: 'Seed or spore', V: 'Vegetative part', T: 'Tissue culture', O: 'Other' };
const origin = new Map([['W', 'Wild'], ['Z', 'Propagated from wild stock in cultivation'], ['G', 'Non-wild'], ['U', 'Unknown']]);

function flags(value: string, labels: Fields) {
  if (!value || value.length > 5 || ![...value].every(c => Object.hasOwn(labels, c))) return value;
  return [...value].map(c => labels[c]).join(', ');
}

function date(value: string) {
  // The sender may know only the year or the year and month.
  return value?.replace(/^(\d{4})(\d\d)(\d\d)?$/, (_, y, m, d) => d ? `${y}-${m}-${d}` : `${y}-${m}`);
}

function card(r: Fields) {
  const hybrid = (flag: string) => flag === 'x' ? '×' : flag === '+' ? '+' : '';
  const name = r.fulnam || [hybrid(r.genhyb), r.gen, hybrid(r.sphyb), r.spql, r.sp, r.spau,
    r.isprk, r.isp, r.ispau, r.isp2rk, r.isp2, r.isp2au, r.cul && `‘${r.cul}’`].filter(Boolean).join(' ');
  const lines: [string, string][] = [];
  function add(label: string, value: string) { if (value) lines.push([label, value]); }
  add('Accession', r.insid + ' · ' + r.accid);
  add('Family', r.fam);
  add('Status', flags(r.accsta, status));
  add('Material', flags(r.acct, material));
  add('Minimum specimens', r.accspe);
  add('Common name', r.vernam);
  add('Identification qualifier', r.idql);
  add('Provenance', origin.get(r.prot) ?? r.prot);
  add('Origin', [r.loc, r.sru, r.pru, r.cou || r.iso].filter(Boolean).join(', '));
  add('Collected', date(r.cdat));
  add('Collector', [r.cnam, r.cnam2, r.cid].filter(Boolean).join(' · '));
  add('Habitat', r.hab);
  add('Collection notes', r.cnot);
  add('Notes', r.misc);
  return { title: name || r.vernam || r.accid, lines };
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('ITF2 exceeds 8 MiB.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const start = /^\s*startfile\s*,?\s*/.exec(text);
  if (!start || /[\x00-\x08\x0b-\x0c\x0e-\x1f]/.test(text)) throw new Error('Invalid ITF2 file.');
  let pos = start[0].length;
  // Stop at each delimiter before validating a number. Keep numeric IDs as
  // strings so accession numbers such as 0007 survive the round trip.
  const field = /([a-z][a-z0-9]{0,31}?)\s*(?:"([^"]*)"\s*|([+-]?\d[\d.\s]*)),\s*/y;
  const rows: Cell[][] = [['Record', 'Code', 'Value']];
  function fields(record: number) {
    const data: Fields = Object.create(null);
    let count = 0;
    for (;;) {
      field.lastIndex = pos;
      const m = field.exec(text);
      if (!m) return data;
      const key = m[1], value = m[2] ?? m[3].trimEnd();
      if (Object.hasOwn(data, key)) throw new Error('Duplicate ITF2 field.');
      if (++count > 128 || rows.length > 100000 || value.length > 65536) throw new Error('ITF2 field limit exceeded.');
      if (m[3] && !/^[+-]?\d+(?:[. ]\d+)*$/.test(value)) throw new Error('Invalid ITF2 number.');
      data[key] = value;
      rows.push([record || 'Header', key, value]);
      pos = field.lastIndex;
    }
  }

  const header = fields(0);
  if (header.version !== 'ITF2') throw new Error('Expected an ITF2 header.');
  const cards = [];
  while (text[pos] === '{') {
    if (cards.length >= 10000) throw new Error('Too many ITF2 accessions.');
    pos++;
    while (/\s/.test(text.charAt(pos))) pos++;
    const r = fields(cards.length + 1);
    if (text[pos] !== '}') throw new Error('Malformed ITF2 accession.');
    if (!/^[A-Z]{1,5}$/.test(r.insid ?? '') || !r.accid?.trim()) throw new Error('Invalid ITF2 accession identifier.');
    if (r.accspe !== undefined && !/^\d+$/.test(r.accspe)) throw new Error('Invalid ITF2 specimen count.');
    cards.push(card(r));
    pos++;
    while (/\s/.test(text.charAt(pos))) pos++;
  }
  if (!cards.length || text.slice(pos).trimEnd() !== 'endfile') throw new Error('Incomplete ITF2 transfer.');
  if (header.numrec !== undefined && (!/^\d+$/.test(header.numrec) || Number(header.numrec) !== cards.length))
    throw new Error('ITF2 record count does not match the transfer.');

  return {
    view: { kind: 'cards', cards },
    also: [{ name: 'Fields', view: { kind: 'table', sheets: [{ name: 'ITF2', rows, header: true }] } }],
    facts: { Accessions: cards.length, Sender: header.institute, Date: date(header.datefile), Contents: header.content },
  };
};
export default open;
