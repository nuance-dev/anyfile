import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Cell, Open, Page } from '../../core/types.ts';
import { piano } from '../studio/sound.ts';

interface Zone {
  source: string; root: number | null;
  lo: number; hi: number; soft: number; hard: number;
}

const midi = (value: string) => /^\d{1,3}$/.test(value) && +value <= 127 ? +value : NaN;
const shorten = (s: string, n: number) => s.length > n ? s.slice(0, n - 1) + '…' : s;

function map(name: string, zones: Zone[], first: number, last: number): Page {
  const key = 960 / (last - first + 1);
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 540" font-family="system-ui,sans-serif" fill="#24354a">',
    '<rect width="1080" height="540" fill="white"/>',
    `<text x="76" y="51" font-size="23" font-weight="600">${esc(shorten(name, 36))}</text>`,
    '<text x="1036" y="51" font-size="15" text-anchor="end">MIDI key × velocity</text>',
    '<g transform="translate(76 88)">',
    '<rect width="960" height="320" fill="#f4f6f9"/>',
  ];
  for (let i = first; i <= last; i += 12) svg.push(`<path d="M${(i - first) * key} 0v320" stroke="#c3cfdb"/>`);
  for (const v of [0, 32, 64, 96, 127]) {
    const y = (127.5 - v) * 2.5;
    svg.push(`<path d="M0 ${y}h960" stroke="#d5dde7"/><text x="-12" y="${y + 5}" text-anchor="end" font-size="14">${v}</text>`);
  }
  for (const z of zones) {
    // Both ends of each range belong to the zone. MIDI velocity increases upwards.
    const x = (z.lo - first) * key, y = (127 - z.hard) * 2.5;
    const w = (z.hi - z.lo + 1) * key, h = (z.hard - z.soft + 1) * 2.5;
    const color = ['#087e78', '#4369bb', '#8151b0', '#bc5d16'][Math.floor(z.soft / 32)];
    svg.push(`<rect x="${x + .5}" y="${y + .5}" width="${w - 1}" height="${h - 1}" rx="${Math.min(5, h / 4)}" fill="${color}" fill-opacity=".22" stroke="${color}"/>`);
    if (z.root !== null && z.root >= z.lo && z.root <= z.hi) {
      svg.push(`<path d="M${(z.root - first + .5) * key} ${y + h}v-${Math.min(14, h)}" stroke="${color}" stroke-width="5"/>`);
    }
    if (w < 56 || h < 40) continue;
    const label = z.source.split(/[\\/]/).pop()!;
    const range = `${z.lo}–${z.hi}  ·  vel ${z.soft}–${z.hard}${z.root === null ? '' : '  ·  root ' + z.root}`;
    svg.push(`<text x="${x + 10}" y="${y + 22}" font-size="15" font-weight="600">${esc(shorten(label, Math.floor((w - 18) / 15)))}</text>`);
    if (w >= 240 && h >= 64) svg.push(`<text x="${x + 10}" y="${y + 43}" font-size="13">${range}</text>`);
  }
  svg.push(piano(first, last, key, 326, 84), '</g></svg>');
  return { name, w: 1080, h: 540, svg: svg.join('') };
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('Preset too large.');
  const text = decodeText(bytes);
  let tags = 0;
  for (const c of text) if (c === '<' && ++tags > 60000) throw new Error('Too many preset elements.');
  if (!text.includes('</DecentSampler>')) throw new Error('Incomplete Decent Sampler preset.');
  const roots = Xml.parse(text).nodes;
  const groups = roots.length === 1 && roots[0].tag === 'DecentSampler' && roots[0].one('groups');
  if (!groups) throw new Error('Missing Decent Sampler groups.');

  const rows: Cell[][] = [['Group', 'Source', 'Root', 'Low key', 'High key', 'Low velocity', 'High velocity', 'Trigger', 'Sequence position']];
  const layers: { name: string; zones: Zone[] }[] = [];
  let skipped = 0, first = 127, last = 0, omitted = 0;
  for (const [i, group] of groups.of('group').entries()) {
    const name = shorten(group.attr.name || `Group ${i + 1}`, 128);
    const maps: Zone[][] = [];
    for (const child of group.nodes) {
      if (child.tag !== 'sample' && child.tag !== 'oscillator') continue;
      const a = child.attr, sample = child.tag === 'sample';
      const get = (key: string) => a[key] ?? group.attr[key] ?? groups.attr[key];
      const source = sample ? a.path : (a.waveform ?? 'sine') + ' oscillator';
      const root = sample ? midi(a.rootNote) : null;
      const lo = midi(get('loNote') ?? '0'), hi = midi(get('hiNote') ?? '127');
      const soft = midi(get('loVel') ?? '0'), hard = midi(get('hiVel') ?? '127');
      if (!source || source.length > 2048 || !source.trim() || Number.isNaN(root) || !(lo <= hi && soft <= hard)) { skipped++; continue; }
      if (rows.length > 10000) throw new Error('Too many zones.');
      const z = { source, root, lo, hi, soft, hard };
      rows.push([name, source, root, lo, hi, soft, hard, shorten(get('trigger') ?? 'attack', 32),
        sample ? shorten(get('seqPosition') ?? '1', 16) : null]);
      first = Math.min(first, lo);
      last = Math.max(last, hi);
      // Keep overlapping zones (including round robins) legible without changing their coordinates.
      const free = maps.find(m => m.length < 128 && m.every(b => b.hi < lo || b.lo > hi || b.hard < soft || b.soft > hard));
      if (free) free.push(z);
      else if (layers.length < 128) {
        const zones = [z];
        maps.push(zones);
        layers.push({ name: maps.length === 1 ? name : `${name} · ${maps.length}`, zones });
      } else omitted++;
    }
  }
  if (!layers.length) throw new Error('No readable zones.');
  first -= first % 12;
  last = Math.min(127, last + 11 - last % 12);
  return {
    view: { kind: 'pages', pages: layers.map(layer => map(layer.name, layer.zones, first, last)) },
    also: [{ name: 'Table', view: { kind: 'table', sheets: [{ name: 'Zones', header: true, rows }] } }],
    facts: { Zones: rows.length - 1, 'Invalid zones skipped': skipped || undefined, 'Table only': omitted || undefined,
      Preview: 'Static key and velocity maps before transposition. No playback, effects or scripted changes.' },
  };
};
export default open;
