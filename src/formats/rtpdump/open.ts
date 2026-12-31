import type { Cell, Open } from '../../core/types.ts';

// rtptools dump format, network byte order. Never expose endpoint, payload or SDES text.
const control: Record<number, string> = {
  200: 'Sender report', 201: 'Receiver report', 202: 'Source description', 203: 'Goodbye',
  204: 'Application', 205: 'Transport feedback', 206: 'Payload feedback', 207: 'Extended report',
};
const ssrc = (n: number) => '0x' + n.toString(16).padStart(8, '0');

const open: Open = (_, { bytes }) => {
  if (bytes.length > 128 * 1024 * 1024) throw Error('RTP recording exceeds 128 MiB');
  const lf = bytes.subarray(0, 512).indexOf(10);
  const line = lf < 0 ? '' : new TextDecoder().decode(bytes.subarray(0, lf));
  const match = /^#!rtpplay1\.0 [^\s/]+\/(\d{1,5})\r?$/.exec(line);
  if (!match || +match[1] > 65535 || lf + 17 >= bytes.length) throw Error('Invalid RTPDump header');

  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const packets: Cell[][] = [['Offset (ms)', 'Packet', 'SSRC', 'Sequence', 'Timestamp', 'PT', 'Marker', 'Payload (B)', 'Saved (B)', 'Total (B)']];
  const reports: Cell[][] = [['Offset (ms)', 'Reporter', 'Source', 'Loss (%)', 'Lost (total)', 'Highest sequence', 'Jitter (ticks)']];
  let partial = 0, records = 0;
  function checkLimit() {
    if (packets.length + reports.length > 100_001) throw Error('Too many RTPDump rows');
  }

  // 16-byte binary file header follows the address line. Each record starts with
  // its stored size (including 8 bytes of framing), RTP size or zero, and offset.
  for (let pos = lf + 17; pos < bytes.length; records++) {
    if (pos + 8 > bytes.length) throw Error('Incomplete RTPDump record');
    const end = pos + data.getUint16(pos), total = data.getUint16(pos + 2), ms = data.getUint32(pos + 4);
    pos += 8;
    const saved = end - pos;
    if (saved < 4 || end > bytes.length) throw Error('Invalid RTPDump record length');

    if (total) {
      checkLimit();
      if (saved < 12 || saved > total || bytes[pos] >>> 6 !== 2) throw Error('Invalid RTP packet');
      let header = 12 + 4 * (bytes[pos] & 15); // CSRC list
      if (bytes[pos] & 0x10) {
        if (header + 4 > saved) throw Error('Missing RTP extension header');
        header += 4 + 4 * data.getUint16(pos + header + 2);
      }
      if (header > saved) throw Error('Incomplete RTP header');
      // Header-only captures can omit padding, including the last byte that counts it.
      const padded = !!(bytes[pos] & 0x20);
      const pad = !padded ? 0 : saved === total ? bytes[end - 1] : null;
      if (padded && pad !== null && (!pad || pad > total - header)) throw Error('Invalid RTP padding');
      if (saved < total) partial++;
      packets.push([ms, 'RTP', ssrc(data.getUint32(pos + 8)), data.getUint16(pos + 2), data.getUint32(pos + 4),
        bytes[pos + 1] & 127, !!(bytes[pos + 1] & 128), pad === null ? null : total - header - pad, saved, total]);
      pos = end;
      continue;
    }

    // RFC 3550 §6. One dump record can contain several RTCP packets.
    while (pos < end) {
      checkLimit();
      if (pos + 4 > end || bytes[pos] >>> 6 !== 2) throw Error('Invalid RTCP header');
      const type = bytes[pos + 1], size = (data.getUint16(pos + 2) + 1) * 4;
      if (pos + size > end) throw Error('Incomplete RTCP packet');
      const padded = bytes[pos] & 0x20, pad = padded ? bytes[pos + size - 1] : 0;
      if (padded && (pos + size !== end || !pad || pad % 4 || pad > size - 4)) throw Error('Invalid RTCP padding');
      const label = control[type] ?? 'RTCP ' + type;
      if (type === 200 || type === 201) {
        const first = pos + (type === 200 ? 28 : 8), count = bytes[pos] & 31;
        if (first + count * 24 > pos + size - pad) throw Error('Incomplete RTCP report');
        const reporter = ssrc(data.getUint32(pos + 4));
        packets.push([ms, label, reporter, null, type === 200 ? data.getUint32(pos + 16) : null, null, null, null, size, size]);
        for (let i = 0; i < count; i++) {
          checkLimit();
          const at = first + 24 * i;
          const lost = data.getUint32(at + 4) << 8 >> 8; // signed 24-bit cumulative loss
          reports.push([ms, reporter, ssrc(data.getUint32(at)), bytes[at + 4] * 100 / 256, lost,
            data.getUint32(at + 8), data.getUint32(at + 12)]);
        }
      } else {
        packets.push([ms, label, null, null, null, null, null, null, size, size]);
      }
      pos += size;
    }
  }
  const sheets = [{ name: 'Packets', rows: packets, header: true }];
  if (reports.length > 1) sheets.push({ name: 'Reception reports', rows: reports, header: true });
  return {
    view: { kind: 'table', sheets },
    facts: { Records: records, Packets: packets.length - 1, 'Partial RTP packets': partial || undefined,
      'Payload size': 'Original bytes excluding headers and padding, blank when unknown',
      'Not shown': 'Addresses, media, extension and control data other than report fields' },
  };
};

export default open;
