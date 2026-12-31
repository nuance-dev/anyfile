import type { Open, Opened } from '../../core/types.ts';

const maxRows = 65536, maxLines = 131072;
const hex = (n: number, width: number) => n.toString(16).toUpperCase().padStart(width, '0');

function decode(s: string) {
  if (!s.length || s.length > 2 * (65535 + 6) || s.length % 2 || /[^\da-f]/i.test(s))
    throw new Error('Invalid PSoC hex record.');
  const data = new Uint8Array(s.length / 2);
  for (let i = 0; i < data.length; i++) data[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16);
  return data;
}

// A CYACD row number only has meaning within its array. Use offsets inside that
// row, whereas CYACD2 supplies an absolute byte address for each record.
function show(out: string[], label: string, data: Uint8Array, address?: number) {
  if (out.length) out.push('');
  out.push(`${label}  ·  ${data.length} ${data.length === 1 ? 'byte' : 'bytes'}`);
  for (let i = 0; i < data.length; i += 16) {
    const at = address === undefined ? '+' + hex(i, 4) : hex(address + i, 8);
    let bytes = '', text = '';
    for (let j = 0; j < 16 && i + j < data.length; j++) {
      const b = data[i + j];
      bytes += (j === 8 ? '  ' : ' ') + hex(b, 2);
      text += b >= 32 && b < 127 ? String.fromCharCode(b) : '·';
    }
    out.push(`${at}  ${bytes.padEnd(49)}   ${text}`);
  }
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('This PSoC file is too large.');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const rows = source.split(/\r?\n/, maxRows + 3);
  if (rows.at(-1) === '') rows.pop();
  if (rows.length > maxRows + 1) throw new Error('Too many PSoC records.');
  const v2 = id === 'cyacd2', header = decode(rows.shift() ?? '');
  if (header.length !== (v2 ? 12 : 6) || (v2 && header[0] !== 1) || header[v2 ? 6 : 5] > 1)
    throw new Error('Unrecognised PSoC header.');
  const h = new DataView(header.buffer);
  const facts: NonNullable<Opened['facts']> = {
    'Silicon ID': '0x' + hex(h.getUint32(v2 ? 1 : 0, v2), 8),
    Revision: '0x' + hex(header[v2 ? 5 : 4], 2),
    'Packet check': header[v2 ? 6 : 5] ? 'CRC' : 'Checksum',
  };
  if (v2) {
    facts['Application ID'] = header[7];
    facts['Product ID'] = '0x' + hex(h.getUint32(8, true), 8);
  }

  const out: string[] = [];
  let records = 0, total = 0, shown = 0;
  for (const line of rows) {
    if (v2 && /^@APPINFO:(?:0x)?[\da-f]{1,8},(?:0x)?[\da-f]{1,8}$/i.test(line)) {
      facts['Verification start, length'] = line.slice(9);
      continue;
    }
    if (v2 && line.startsWith('@EIV:')) {
      decode(line.slice(5));
      facts.Encryption = 'Initial vector present. Bytes shown as stored.';
      continue;
    }
    if (!line.startsWith(':')) throw new Error('Unexpected PSoC record.');
    const row = decode(line.slice(1)), fields = new DataView(row.buffer);
    let label: string, data: Uint8Array, address: number | undefined;
    if (v2) {
      if (row.length <= 4) throw new Error('Missing CYACD2 data.');
      address = fields.getUint32(0, true);
      data = row.subarray(4);
      if (address + data.length > 0x100000000) throw new Error('CYACD2 address out of range.');
      label = `0x${hex(address, 8)} – 0x${hex(address + data.length - 1, 8)}`;
    } else {
      if (row.length <= 6 || fields.getUint16(3) !== row.length - 6) throw new Error('Invalid CYACD row length.');
      // The packet check selected by the header does not change the row checksum.
      if (row.reduce((sum, b) => sum + b, 0) & 255) throw new Error('Invalid CYACD row checksum.');
      label = `Array ${row[0]}  ·  Row ${fields.getUint16(1)}`;
      data = row.subarray(5, -1);
    }
    total += data.length;
    records++;
    if (shown === records - 1 && out.length + 2 + Math.ceil(data.length / 16) <= maxLines) {
      show(out, label, data, address);
      shown++;
    }
  }
  if (!records) throw new Error('No PSoC data records.');
  facts.Records = records;
  facts.Bytes = total;
  if (!v2) facts['Row checksums'] = 'All valid';
  if (shown < records) {
    facts.Shown = `First ${shown} of ${records} records`;
    out.push('', '… ' + facts.Shown);
  }
  return {
    view: { kind: 'text', text: out.join('\n'), lang: 'text', wrap: false },
    facts, also: [{ name: 'Source', view: { kind: 'text', text: source, wrap: false } }],
  };
};
export default open;
