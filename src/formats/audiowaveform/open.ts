// https://github.com/bbc/audiowaveform/blob/master/doc/DataFormat.md
import type { Bytes, Cell, Open, Page } from '../../core/types.ts';

function binary(b: Bytes) {
  const d = new DataView(b.buffer, b.byteOffset, b.length);
  if (b.length < 20) throw new Error('Short waveform header');
  const version = d.getInt32(0, true), flags = d.getUint32(4, true), start = version === 2 ? 24 : 20;
  if (flags > 1 || b.length < start) throw new Error('Invalid waveform header');
  const width = flags ? 1 : 2;
  return {
    version, bits: width * 8, channels: version === 2 ? d.getInt32(20, true) : 1,
    rate: d.getInt32(8, true), step: d.getInt32(12, true), length: d.getUint32(16, true),
    count: (b.length - start) / width,
    at: (i: number) => width === 1 ? d.getInt8(start + i) : d.getInt16(start + 2 * i, true),
  };
}

function json(b: Bytes) {
  if (b.length > 8388608) throw new Error('Waveform JSON exceeds 8 MiB');
  const s = new TextDecoder('utf-8', { fatal: true }).decode(b);
  // Only one object with one flat numeric array. Reject nested structures before parsing.
  if (s.indexOf('{') !== s.lastIndexOf('{') || s.indexOf('[') !== s.lastIndexOf('[')) throw new Error('Invalid waveform JSON');
  // Files from before 2019 carry no version and always one channel.
  const { version = 1, bits = 8, channels, sample_rate, samples_per_pixel, length, data } = JSON.parse(s);
  if (!Array.isArray(data)) throw new Error('Missing waveform data');
  return {
    version, bits, channels: version === 1 && channels === undefined ? 1 : channels,
    rate: sample_rate, step: samples_per_pixel, length, count: data.length, at: (i: number): number => data[i],
  } as ReturnType<typeof binary>;
}

const integer = (n: number, max: number) => Number.isInteger(n) && n > 0 && n <= max;

const open: Open = (id, { bytes }) => {
  const { version, bits, channels, rate, step, length, count, at } = id === 'audiowaveform-json' ? json(bytes) : binary(bytes);
  if (!integer(version, 2) || (bits !== 8 && bits !== 16) || !integer(channels, version === 1 ? 1 : 32)
    || !integer(rate, 1000000) || !integer(step, 0x7fffffff) || !integer(length, 8388608 / channels)
    || count !== 2 * channels * length || !Number.isSafeInteger(step * length)) throw new Error('Invalid waveform dimensions');

  // A column covers whole input pairs. Keep both extrema, even for a one-pair transient.
  const columns = Math.min(1024, length), boundary = (x: number) => Math.floor(x * length / columns);
  const scale = 2 ** (bits - 1), seconds = (i: number) => i * step / rate;
  const rows: Cell[][] = [['First pair (0-based)', 'Pairs', 'Start (s)']];
  for (let c = 1; c <= channels; c++) rows[0].push('Ch ' + c + ' min', 'Ch ' + c + ' max');
  for (let x = 0; x < columns; x++) {
    const start = boundary(x), end = boundary(x + 1), row = [start, end - start, seconds(start)];
    for (let c = 0; c < channels; c++) {
      let min = scale, max = -scale;
      for (let i = start; i < end; i++) {
        const p = 2 * (i * channels + c), lo = at(p), hi = at(p + 1);
        if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < -scale || hi >= scale || lo > hi)
          throw new Error('Invalid waveform peak pair');
        min = Math.min(min, lo);
        max = Math.max(max, hi);
      }
      row.push(min, max);
    }
    rows.push(row);
  }

  const pages: Page[] = [], w = 1120, left = 48, width = 1024;
  const pos = (x: number) => Number((left + width * boundary(x) / length).toFixed(2));
  for (let first = 0; first < channels; first += 4) {
    const n = Math.min(4, channels - first), h = 122 + 196 * n;
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="sans-serif" fill="#e8eff8">
      <rect width="100%" height="100%" fill="#121a27"/>
      <text x="48" y="43" font-size="23" font-weight="bold">Waveform peaks</text>
      <text x="1072" y="42" text-anchor="end" font-size="16">${rate} Hz · ${bits} bit · ${step} samples per pair</text>`;
    for (let j = 0; j < n; j++) {
      const channel = first + j, col = 3 + channel * 2, y = 170 + 196 * j;
      let path = '', min = scale, max = -scale;
      for (let x = 0; x < columns; x++) {
        const lo = rows[x + 1][col] as number, hi = rows[x + 1][col + 1] as number;
        min = Math.min(min, lo);
        max = Math.max(max, hi);
        const top = y - Math.round(68 * hi / scale), bottom = y - Math.round(68 * lo / scale);
        path += `M${pos(x)} ${top}H${pos(x + 1)}v${Math.max(1, bottom - top)}H${pos(x)}Z`;
      }
      svg += `<text x="48" y="${y - 86}" font-size="16">Channel ${channel + 1}</text>
        <text x="1072" y="${y - 86}" font-size="15" fill="#b6c6db" text-anchor="end">min ${min} · max ${max}</text>
        <rect x="48" y="${y - 72}" width="1024" height="144" fill="#1c293b"/>
        <path d="M48 ${y}h1024" stroke="#627288"/>`;
      for (let k = 1; k < 8; k++) svg += `<path d="M${left + k * 128} ${y - 72}v144" stroke="#344358"/>`;
      svg += `<path d="${path}" fill="${channel % 2 ? '#8aafff' : '#53daca'}"/>`;
    }
    for (let k = 0; k <= 4; k++) {
      const time = Number((seconds(length) * k / 4).toPrecision(6));
      svg += `<text x="${left + k * 256}" y="${h - 27}" text-anchor="${k === 0 ? 'start' : k === 4 ? 'end' : 'middle'}" font-size="15" fill="#b6c6db">${time} s</text>`;
    }
    pages.push({ w, h, svg: svg + '</svg>' });
  }
  return {
    view: { kind: 'pages', pages },
    also: [{ name: 'Peak values', view: { kind: 'table', sheets: [{ name: 'Peaks', header: true, rows }] } }],
    facts: {
      Version: version, Channels: channels, 'Sample rate': rate + ' Hz', 'Peak bits': bits,
      'Samples per pair': step, 'Pairs per channel': length, 'Time axis': 'Nominal span. The last pair may cover fewer samples.',
      Grouping: columns < length ? 'Both views show extrema across ' + columns + ' time intervals.' : undefined,
    },
  };
};
export default open;
