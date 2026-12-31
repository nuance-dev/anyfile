import { esc } from '../../core/bytes.ts';
import type { Open, Page } from '../../core/types.ts';
import { signature } from './meta.ts';

const hz = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000];
const nameSize = 257, recordSize = nameSize + hz.length + 1;
const w = 960, h = 486;
const decoder = new TextDecoder('windows-1252');

interface Preset { name: string; steps: number[] }

// Classic Winamp bands. The file stores slider positions, not a filter response.
function panel({ name, steps }: Preset, index: number, count: number): Page {
  const title = name.length > 22 ? name.slice(0, 21) + '…' : name;
  const sliders = steps.map((step, i) => {
    const x = i === 0 ? 104 : 224 + (i - 1) * 74;
    const y = 144 + (64 - step) * 4;
    const colour = i === 0 ? '#684ab0' : '#00766c';
    const label = i === 0 ? 'Preamp' : hz[i - 1] >= 1000 ? hz[i - 1] / 1000 + 'k' : hz[i - 1];
    return `<g transform="translate(${x} 0)" text-anchor="middle">
      <text y="111" font-size="18">${label}</text>
      <path d="M0 144V396" stroke="#dce3e7" stroke-width="8" stroke-linecap="round"/>
      <path d="M0 270V${y}" stroke="${colour}" stroke-width="8"/>
      <rect x="-18" y="${y - 8}" width="36" height="16" rx="5" fill="${colour}"/>
      <path d="M-11 ${y}h22" stroke="white" stroke-width="2"/>
      <text y="447" fill="${colour}" font-size="23" font-weight="bold">${step}</text>
    </g>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-family="system-ui,sans-serif" fill="#192d3a">
    <rect width="${w}" height="${h}" fill="white"/>
    <text x="32" y="50" font-size="28" font-weight="bold">${esc(title)}</text>
    <text x="926" y="48" text-anchor="end" fill="#506670" font-size="17">Classic EQ · Hz${count > 1 ? '  /  ' + (index + 1) + ' of ' + count : ''}</text>
    <path d="M32 75H928M163 92V456M64 144H928M64 396H928" stroke="#dce3e7"/>
    <path d="M64 270H928" stroke="#85959e" stroke-dasharray="4 4"/>
    <g fill="#506670" font-size="15" text-anchor="end">
      <text x="49" y="149">64</text><text x="49" y="401">1</text><text x="49" y="445">Step</text>
    </g>${sliders}
  </svg>`;
  return { w, h, name, svg };
}

const open: Open = (_, { bytes }) => {
  const count = (bytes.length - signature.length) / recordSize;
  if (!Number.isInteger(count) || count < 1 || count > 4096 ||
      decoder.decode(bytes.subarray(0, signature.length)) !== signature) throw new Error('Invalid or oversized Winamp EQ library.');

  const presets: Preset[] = [];
  for (let i = 0, p = signature.length; i < count; i++, p += recordSize) {
    const field = bytes.subarray(p, p + nameSize), end = field.indexOf(0);
    if (end < 0) throw new Error('Unterminated Winamp preset name.');
    const name = decoder.decode(field.subarray(0, end)).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').trim() || `Preset ${i + 1}`;
    const levels = bytes.subarray(p + nameSize, p + recordSize);
    if (levels.some(n => n > 63)) throw new Error('Invalid Winamp slider position.');
    // Ten bands, then the preamp. Show the preamp first and use Webamp's ascending scale.
    const steps = Array.from(levels, n => 64 - n);
    steps.unshift(steps.pop()!);
    presets.push({ name, steps });
  }

  const rows = [['Preset', 'Preamp', ...hz.map(f => f + ' Hz')], ...presets.map(p => [p.name, ...p.steps])];
  return {
    view: { kind: 'pages', count, size: [w, h] },
    page(i) {
      if (!Number.isInteger(i) || i < 0 || i >= count) throw new RangeError('No such preset.');
      return panel(presets[i], i, count);
    },
    also: [{ name: 'Slider positions', view: { kind: 'table', sheets: [{ name: 'Steps', header: true, rows }] } }],
    facts: { Presets: count, Scale: '1 (lowest) to 64 (highest)', Bands: 'Classic Winamp frequencies', 'Name encoding': 'Windows-1252 assumed' },
  };
};
export default open;
