import type { Bytes, Open } from '../../core/types.ts';

// WAVFrm? response. SCPI allows both long and abbreviated command names.
const short = new Map([
  ['BYT_N', 'BYT_NR'], ['BIT_N', 'BIT_NR'], ['ENC', 'ENCDG'], ['BN_F', 'BN_FMT'], ['BYT_O', 'BYT_OR'],
  ['NR_P', 'NR_PT'], ['WFI', 'WFID'], ['PT_F', 'PT_FMT'], ['PT_O', 'PT_OFF'], ['PT_OR', 'PT_ORDER'], ['XIN', 'XINCR'],
  ['XZE', 'XZERO'], ['XUN', 'XUNIT'], ['YMU', 'YMULT'], ['YZE', 'YZERO'], ['YOF', 'YOFF'], ['YUN', 'YUNIT'],
]);

function preamble(bytes: Bytes) {
  // A single-byte decoder keeps offsets exact, even when a unit contains a micro sign.
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 16384));
  const prefix = /^:WFM(?:P(?:RE)?|O(?:UTPRE)?):/i.exec(head);
  if (!prefix) throw new Error('Missing Tektronix waveform preamble');
  const fields = new Map<string, string>();
  const field = /\s*(?:CH\d+:|:DATA:)?(\w+)[ \t]+(?:"([^"]*)"|([^;"\s]+))\s*;/iy;
  field.lastIndex = prefix[0].length;
  while (true) {
    const at = field.lastIndex, m = field.exec(head);
    if (!m) {
      const block = /^\s*:CURVE?\s*#([1-9])/i.exec(head.slice(at));
      if (!block) throw new Error('Missing ISF binary curve');
      const start = at + block[0].length, offset = start + Number(block[1]);
      const size = head.slice(start, offset);
      if (size.length !== Number(block[1]) || !/^\d+$/.test(size)) throw new Error('Bad ISF byte count');
      return { fields, offset, length: Number(size) };
    }
    const key = m[1].toUpperCase(), name = short.get(key) ?? key;
    if (fields.has(name)) throw new Error('Repeated ISF field');
    fields.set(name, m[2] ?? m[3]);
  }
}

const open: Open = (_, { bytes }) => {
  const { fields, offset, length } = preamble(bytes);
  const code = (key: string) => fields.get(key)?.toUpperCase();
  const number = (key: string) => {
    const s = fields.get(key) ?? '';
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s) || Math.abs(+s) > 1e100) throw new Error('Invalid ISF ' + key);
    return +s;
  };
  const width = number('BYT_NR'), n = number('NR_PT'), order = code('BYT_OR'), format = code('BN_FMT');
  if (!/^BIN(?:ARY)?$/.test(code('ENCDG') ?? '') || code('PT_FMT') !== 'Y' || (format !== 'RI' && format !== 'RP') ||
      (order !== 'LSB' && order !== 'MSB') || (width !== 1 && width !== 2) || number('BIT_NR') !== width * 8)
    throw new Error('Expected an 8- or 16-bit integer ISF waveform');
  if (fields.has('PT_ORDER') && !/^LIN(?:EAR)?$/.test(code('PT_ORDER')!)) throw new Error('Nonlinear ISF point order');
  if (!Number.isInteger(n) || n < 2 || n > 5_000_000 || length !== n * width || offset + length > bytes.length)
    throw new Error('Invalid or oversized ISF record');
  if ((fields.has('START') && number('START') !== 1) || (fields.has('STOP') && number('STOP') !== n))
    throw new Error('Partial ISF transfer');
  const tail = bytes.subarray(offset + length);
  if (tail.length > 2 || tail.some(b => b !== 10 && b !== 13)) throw new Error('Unexpected data after ISF curve');

  const dx = number('XINCR'), x0 = number('XZERO'), trigger = number('PT_OFF');
  const dy = number('YMULT'), y0 = number('YZERO'), baseline = number('YOFF');
  // Keep adjacent codes distinguishable even when the origin is far from zero.
  if (dx < 1e-100 || Math.abs(dy) < 1e-100 || Math.abs(x0 / dx - trigger) > 1e12 ||
      Math.abs(y0 / dy - baseline) > 1e12 || Math.abs(trigger) > 1e12 || Math.abs(baseline) > 1e12)
    throw new Error('Invalid ISF calibration');
  const data = new DataView(bytes.buffer, bytes.byteOffset + offset, length);
  const signed = format === 'RI', little = order === 'LSB';
  const x = new Float64Array(n), y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const raw = width === 1 ? (signed ? data.getInt8(i) : data.getUint8(i))
      : (signed ? data.getInt16(i * 2, little) : data.getUint16(i * 2, little));
    x[i] = x0 + (i - trigger) * dx;
    y[i] = y0 + (raw - baseline) * dy;
    if (!Number.isFinite(x[i]) || !Number.isFinite(y[i]) || (i && x[i] <= x[i - 1])) throw new Error('Invalid ISF coordinates');
  }
  const xu = fields.get('XUNIT'), yu = fields.get('YUNIT'), name = fields.get('WFID');
  const horizontal = xu === 's' ? 'Time (s)' : xu === 'Hz' ? 'Frequency (Hz)' : xu;
  const vertical = yu === 'V' ? 'Voltage (V)' : yu ? 'Amplitude (' + yu + ')' : 'Amplitude';
  return {
    view: { kind: 'chart', x: horizontal, y: vertical, series: [{ name, x, y }] },
    facts: { Waveform: name, Samples: n, 'Sample interval': xu ? dx + ' ' + xu : dx },
  };
};
export default open;
