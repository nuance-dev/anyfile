import { esc } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';
import { base, board, fit, FONT, hex } from '../colour/draw.ts';

const slots = ['Background', 'Foreground', ...Array.from({ length: 8 }, (_, i) => 'Color' + i)];
const labels = ['Ground', 'Text', 'Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White'];

const open: Open = (_id, { bytes, name }) => {
  if (bytes.length > 256 * 1024) throw new Error('This colour scheme is too large.');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const lines = source.split(/\r\n?|\n/, 4097);
  if (lines.length > 4096 || source.includes('\0')) throw new Error('This colour scheme is damaged.');
  const colours = new Map<string, string>();
  let group = '', title = '', wallpaper = false;
  for (const line of lines) {
    const s = line.trim();
    if (s.startsWith('[')) {
      group = /^\[(General|(?:Background|Foreground|Color[0-7])(?:Intense|Faint)?)\]$/.exec(s)?.[1] ?? '';
      continue;
    }
    const eq = s.indexOf('=');
    if (!group || eq < 0) continue;
    const key = s.slice(0, eq).trim(), value = s.slice(eq + 1).trim();
    if (group === 'General') {
      if (key === 'Description') title = value.slice(0, 160);
      if (key === 'Wallpaper') wallpaper = !!value;
    } else if (key === 'Color') {
      const rgb = /^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/.exec(value);
      if (!rgb || +rgb[1] > 255 || +rgb[2] > 255 || +rgb[3] > 255) throw new Error('This scheme has an invalid RGB colour.');
      colours.set(group, hex([+rgb[1], +rgb[2], +rgb[3]]));
    }
  }
  if (!colours.has('Background') || !colours.has('Foreground') || !slots.slice(2).some(k => colours.has(k)))
    throw new Error('This scheme needs a background, foreground and ANSI colours.');

  // Keep absent slots empty. Older schemes often have no faint bank at all.
  const banks = ['', 'Intense', 'Faint'].filter(bank => slots.some(k => colours.has(k + bank)));
  const w = 1112, h = 132 + banks.length * 140;
  let body = `<text x="30" y="47" ${FONT} font-size="25" font-weight="600" fill="#202027">${esc(fit(title || base(name).slice(0, 160), 62))}</text>`;
  labels.forEach((label, i) => {
    body += `<text x="${128 + i * 96}" y="91" ${FONT} font-size="15" fill="#53535a">${label}</text>`;
  });
  banks.forEach((bank, row) => {
    const y = 106 + row * 140;
    const bg = colours.get('Background' + bank), fg = colours.get('Foreground' + bank);
    body += `<text x="30" y="${y + 32}" ${FONT} font-size="16" font-weight="600" fill="#202027">${bank || 'Normal'}</text>`;
    if (bg && fg) body += `<rect x="30" y="${y + 76}" width="1052" height="46" rx="7" fill="${bg}"/>
      <text x="48" y="${y + 105}" font-family="monospace" font-size="17" fill="${fg}">Aa 0123</text>`;
    slots.forEach((slot, i) => {
      const c = colours.get(slot + bank);
      if (!c) return;
      const x = 128 + i * 96;
      body += `<rect x="${x}" y="${y}" width="86" height="44" rx="7" fill="${c}" stroke="#000" stroke-opacity=".1"/>
        <text x="${x}" y="${y + 62}" font-family="monospace" font-size="14" fill="#53535a">${c.toUpperCase()}</text>`;
      if (bg && fg && i >= 2) body += `<text x="${x}" y="${y + 105}" font-family="monospace" font-size="17" fill="${c}">${labels[i]}</text>`;
    });
  });
  return {
    view: board(w, h, body),
    facts: { Colours: colours.size, Preview: 'Stored RGB colours without transparency or randomisation',
      Wallpaper: wallpaper ? 'Omitted' : undefined, 'Missing slots': banks.length * slots.length - colours.size || undefined },
    also: [{ name: 'Source', view: { kind: 'text', text: source, lang: 'ini' } }],
  };
};
export default open;
