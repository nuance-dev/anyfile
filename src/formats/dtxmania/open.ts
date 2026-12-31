import { esc } from '../../core/bytes.ts';
import type { Open, Page } from '../../core/types.ts';
import { drumHeader } from './meta.ts';

// DTXManiaNX / XG channels. Keep open and closed hats and the two kicks distinct.
const kit = [
  ['1A', 'Left crash', '#8660bf'], ['16', 'Right crash', '#8660bf'], ['19', 'Ride', '#966327'],
  ['18', 'Open hi-hat', '#007c78'], ['11', 'Closed hi-hat', '#007c78'], ['12', 'Snare', '#c34045'],
  ['14', 'High tom', '#3464aa'], ['15', 'Low tom', '#3464aa'], ['17', 'Floor tom', '#3464aa'],
  ['1B', 'Hi-hat pedal', '#007c78'], ['1C', 'Left kick', '#26334a'], ['13', 'Kick', '#26334a'],
];
type Hit = { bar: number; lane: number; slot: number; slots: number; key: string };
const barNumber = (bar: number) => String(bar).padStart(3, '0');

export default ((_id, { bytes }) => {
  if (bytes.length > 2 * 1024 * 1024 || bytes.includes(0)) throw new Error('Invalid DTX size or encoding');
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { text = new TextDecoder('shift_jis', { fatal: true }).decode(bytes); }
  if (!drumHeader.test(text)) throw new Error('No DTX drum header');
  const lines = text.split(/\r\n?|\n/, 32769);
  if (lines.length > 32768) throw new Error('Too many DTX lines');
  const hits: Hit[] = [], used = new Set<number>();
  let title = '', bpm = '', level = '', timing = false, other = false;
  for (const raw of lines) {
    if (raw.length > 8192) throw new Error('DTX line too long');
    const line = raw.split(';', 1)[0].trim();
    if (/^#(?:RANDOM|IF|ELSE|ENDIF|SWITCH)\b/i.test(line)) throw new Error('Conditional DTX chart');
    if (/^#BASEBPM\b/i.test(line)) timing = true;
    const header = /^#(TITLE|BPM|D(?:RUM)?LEVEL)[ \t:]+(.+)$/i.exec(line);
    if (header) {
      const name = header[1].toUpperCase(), value = header[2];
      if (name === 'TITLE') title = value.replace(/[\u0000-\u001f]/g, '').slice(0, 200);
      else if (/^\d{1,4}(?:\.\d{1,3})?$/.test(value)) {
        if (name === 'BPM') bpm = value;
        else level = value;
      }
      continue;
    }
    if (!/^#\d/.test(line)) continue;
    const row = /^#(\d{3})([\da-f]{2})(?:[ \t]*:|[ \t]+)(.*)$/i.exec(line);
    if (!row) throw new Error('Malformed DTX channel');
    const channel = row[2].toUpperCase(), lane = kit.findIndex(([id]) => id === channel);
    if (lane < 0) {
      if (['02', '03', '08'].includes(channel)) timing = true;
      else other = true;
      continue;
    }
    const data = row[3].replace(/[ \t]/g, '');
    if (!/^[a-z0-9]+$/i.test(data) || data.length % 2) throw new Error('Invalid DTX drum slots');
    for (let i = 0; i < data.length; i += 2) {
      const key = data.slice(i, i + 2).toUpperCase();
      if (key === '00') continue;
      if (hits.length >= 40000) throw new Error('Too many DTX hits');
      used.add(lane);
      hits.push({ bar: +row[1], lane, slot: i / 2, slots: data.length / 2, key });
    }
  }
  if (!hits.length) throw new Error('No DTX drum hits');
  hits.sort((a, b) => a.bar - b.bar || a.slot * b.slots - b.slot * a.slots || a.lane - b.lane);
  const lanes = [...used].sort((a, b) => a - b);
  const bars = new Map<number, Hit[]>();
  for (const hit of hits) {
    if (!bars.has(hit.bar)) bars.set(hit.bar, []);
    bars.get(hit.bar)!.push(hit);
  }
  const first = hits[0].bar, span = hits[hits.length - 1].bar - first + 1;
  const step = 58 + lanes.length * 27, perPage = Math.min(span, Math.floor(840 / step));
  const w = 960, h = 104 + step * perPage;
  const count = Math.ceil(span / perPage);
  function page(index: number): Page {
    if (!Number.isInteger(index) || index < 0 || index >= count) throw new Error('No such DTX page');
    const start = first + index * perPage;
    const label = Array.from(title || 'Drum chart');
    const heading = label.length > 26 ? label.slice(0, 25).join('') + '…' : label.join('');
    const info = [bpm && (timing ? 'Header ' : '') + bpm + ' BPM', level && 'Level ' + level].filter(Boolean);
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="sans-serif" fill="#26334a">
      <rect width="960" height="${h}" fill="#fff"/>
      <text x="32" y="46" font-size="25" font-weight="bold">${esc(heading)}</text>
      <text x="928" y="45" text-anchor="end" font-size="16">${info.join('   ·   ')}</text>
      <path d="M32 67H928" stroke="#c3cdd7"/>`;
    for (let bar = start; bar < Math.min(start + perPage, first + span); bar++) {
      const height = lanes.length * 27;
      svg += `<g transform="translate(0 ${111 + (bar - start) * step})">
        <text x="32" y="-12" fill="#536375" font-size="14" font-weight="bold">Bar ${barNumber(bar)}</text>`;
      for (let i = 0; i < lanes.length; i++) {
        const [, name, color] = kit[lanes[i]];
        const y = i * 27 + 14;
        svg += `<text x="32" y="${y + 5}" font-size="15" fill="${color}">${name}</text>
          <path d="M154 ${y}H922" stroke="#dfe5ea"/>`;
      }
      // Each row subdivides its own measure. Never quantize triplets to the guide lines.
      for (let i = 0; i <= 16; i++) {
        const x = 154 + 48 * i;
        svg += `<path d="M${x} 0v${height}" stroke="${i % 4 ? '#e9edf0' : '#aebbc8'}"/>`;
        if (!timing && i % 4 === 0 && i < 16) svg += `<text x="${x}" y="-12" text-anchor="middle" font-size="14" fill="#536375">${1 + i / 4}</text>`;
      }
      for (const hit of bars.get(bar) ?? []) {
        const x = 154 + 768 * hit.slot / hit.slots, y = lanes.indexOf(hit.lane) * 27 + 14;
        const [channel, name, color] = kit[hit.lane];
        svg += `<g transform="translate(${x} ${y})"><title>${name} · ${hit.slot}/${hit.slots} · ${hit.key}</title>`;
        svg += ['11', '18', '19', '16', '1A'].includes(channel)
          ? `<path d="M-5 -5L5 5M5 -5L-5 5" stroke="${color}" stroke-width="3" stroke-linecap="round"/>`
          : `<circle r="7" fill="${color}"/>`;
        svg += '</g>';
      }
      svg += '</g>';
    }
    return { w, h, svg: svg + '</svg>' };
  }

  return {
    view: { kind: 'pages', count, size: [w, h] }, page,
    facts: { Title: title || undefined, Hits: hits.length, 'Drum lanes': lanes.length,
      'Bars shown': barNumber(first) + '–' + barNumber(first + span - 1),
      Timing: timing ? 'Equal-width bars. Length and tempo adjustments are not applied.' : undefined,
      Omitted: other ? 'Channels outside the playable drum lanes' : undefined },
    also: [{ name: 'Hits', view: { kind: 'table', sheets: [{ name: 'Hits', header: true, rows: [
      ['Bar', 'Position in bar', 'Instrument', 'Channel', 'WAV key'],
      ...hits.map(hit => [barNumber(hit.bar), hit.slot + '/' + hit.slots, kit[hit.lane][1], kit[hit.lane][0], hit.key]),
    ] }] } }],
  };
}) satisfies Open;
