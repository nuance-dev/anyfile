import type { Bytes, Open, Opened } from '../../core/types.ts';

// SBIG CCDUTIL and CCDOPS manuals, Appendix A. The original ST-4 puts its
// parameters after the last scanline. Later cameras use a 2 KiB header.
function st4(b: Bytes): Opened {
  const w = 192, h = 165, end = w * h;
  if (b.length !== end + w || b[end] !== 118) throw new Error('Invalid ST-4 file');
  const exposure = String.fromCharCode(...b.subarray(end + 79, end + 89)).trim();
  if (!/^\d+$/.test(exposure)) throw new Error('Invalid ST-4 exposure');
  const rgba = new Uint8Array(end * 4);
  for (let i = 0; i < end; i++) {
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = b[i];
    rgba[i * 4 + 3] = 255;
  }
  return { view: { kind: 'image', w, h, rgba, aspect: 13.75 / 16 }, facts: { Camera: 'SBIG ST-4', Exposure: `${+exposure / 100} s` } };
}

const open: Open = (id, { bytes: b }) => {
  if (id === 'sbig-st4') return st4(b);
  const header = 2048;
  if (b.length < header) throw new Error('Short SBIG header');
  const lines = String.fromCharCode(...b.subarray(0, header)).split(/[\r\n]+/);
  const camera = /^(ST-[78]) (Compressed )?Image$/.exec(lines[0]);
  const end = lines.indexOf('End');
  if (!camera || end < 1) throw new Error('Invalid SBIG header');
  const fields = new Map<string, string>();
  for (const line of lines.slice(1, end)) {
    const p = line.indexOf('=');
    if (p > 0) fields.set(line.slice(0, p).trim(), line.slice(p + 1).trim());
  }
  function number(key: string) {
    const value = fields.get(key);
    if (!value || !/^\d{1,10}$/.test(value)) throw new Error('Invalid SBIG ' + key);
    return Number(value);
  }
  if (number('File_version') !== 3 || number('Data_version') !== 1) throw new Error('Unsupported SBIG version');
  const w = number('Width'), h = number('Height'), compressed = !!camera[2];
  const black = number('Background'), range = number('Range');
  if (black > 65535 || !range || range > 65536) throw new Error('Invalid SBIG display range');
  if (!w || !h || w > 32767 || h > 32767 || w * h > 16_777_216 ||
      h * (compressed ? w + 3 : 2 * w) > b.length - header) throw new Error('Invalid SBIG image size');

  const data = new DataView(b.buffer, b.byteOffset, b.length), rgba = new Uint8ClampedArray(w * h * 4);
  let p = header, out = 0;
  for (let y = 0; y < h; y++) {
    let size = 2 * w;
    if (compressed) {
      if (p + 2 > b.length) throw new Error('Missing SBIG row');
      size = data.getUint16(p, true);
      p += 2;
    }
    // Even in compressed files, rows that did not shrink are stored literally.
    const stop = p + size, delta = size < 2 * w;
    if (size < w + 1 || size > 2 * w || stop > b.length) throw new Error('Invalid SBIG row length');
    let value = 0;
    for (let x = 0; x < w; x++) {
      if (p >= stop) throw new Error('Short SBIG row');
      if (delta && x && b[p] !== 0x80) {
        value += data.getInt8(p++);
        if (value < 0 || value > 65535) throw new Error('Invalid SBIG difference');
      } else {
        if (delta && x) p++; // 0x80 escapes an absolute sample
        if (p + 2 > stop) throw new Error('Short SBIG pixel');
        value = data.getUint16(p, true);
        p += 2;
      }
      rgba[out] = rgba[out + 1] = rgba[out + 2] = (value - black) * 255 / range;
      rgba[out + 3] = 255;
      out += 4;
    }
    if (p !== stop) throw new Error('Extra SBIG row data');
  }
  return { view: { kind: 'image', w, h, rgba }, facts: {
    Camera: 'SBIG ' + camera[1], Exposure: `${number('Exposure') / 100} s`,
    Storage: compressed ? 'Compressed' : 'Uncompressed', Background: black, Range: range,
  } };
};
export default open;
