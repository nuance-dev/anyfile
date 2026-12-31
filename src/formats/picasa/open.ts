import type { Open } from '../../core/types.ts';
import { decodeText, esc } from '../../core/bytes.ts';
import { photo } from './meta.ts';

const css = `
  section { border-top: 1px solid var(--rule); padding: 1.3em 0 1.6em; }
  h2 { font-size: 1.15em; margin: 0 0 .85em; overflow-wrap: anywhere; }
  ol { padding-left: 1.55em; margin: 0; font-variant-numeric: tabular-nums; }
  li { margin: .5em 0; padding-left: .3em; }
  .crop { display: flex; flex-wrap: wrap; align-items: center; gap: .6em 1.4em; margin-bottom: .8em; }
  .crop svg { width: 9em; }
  @media (prefers-color-scheme: dark) { .crop svg { color: white; } }
  .crop small { display: block; }
  .value { display: inline-flex; align-items: center; gap: .55em; margin-left: .65em; }
  .bar { background: var(--rule); width: 6em; height: 5px; border-radius: 3px; }
  .bar i { display: block; height: 100%; background: var(--accent); border-radius: inherit; }
  .chip { width: 1em; height: 1em; border: 1px solid var(--rule); border-radius: 50%; }
  details { font-size: .92em; } summary { cursor: pointer; }
`;

// Packed unsigned 16-bit fractions, most significant word first. Keep the axes
// independent: the sidecar doesn't specify the original photo's aspect ratio.
function crop(hex: string) {
  if (!/^[\da-f]{1,16}$/i.test(hex)) return;
  const packed = hex.padStart(16, '0').toLowerCase();
  const [x, y, right, bottom] = packed.match(/..../g)!.map(word => parseInt(word, 16) / 65536 * 100);
  const w = right - x, h = bottom - y;
  if (w <= 0 || h <= 0) return;
  const pct = (n: number) => (n < .01 ? '&lt;0.01' : +n.toFixed(2)) + '%';
  const html = `<div class="crop"><div>Crop · ${pct(w * h / 100)} retained
    <small>Left ${+x.toFixed(3)}% · Top ${+y.toFixed(3)}%</small>
    <small>Width ${pct(w)} · Height ${pct(h)}</small></div>
    <svg viewBox="0 0 100 100" aria-hidden="true">
    <rect width="100" height="100" fill="currentColor" opacity=".09"/>
    <path d="M25 0V100M50 0V100M75 0V100M0 25H100M0 50H100M0 75H100" stroke="currentColor" opacity=".15" stroke-width=".5"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="var(--accent)" fill-opacity=".18" stroke="var(--accent)" stroke-width="1"/>
    </svg></div>`;
  return { packed, html };
}

const switches = new Map(Object.entries({
  enhance: "I'm Feeling Lucky", autolight: 'Auto contrast', autocolor: 'Auto colour', redeye: 'Red-eye correction',
  bw: 'Black and white', sepia: 'Sepia', warm: 'Warm colours', grain2: 'Film grain',
}));

const decimal = (s: string) => /^-?\d{1,6}(?:\.\d{1,8})?$/.test(s);
function amount(s: string) {
  const n = Number(s);
  const bar = n >= 0 && n <= 1 ? `<span class="bar"><i style="width:${+(n * 100).toFixed(6)}%"></i></span>` : '';
  return `<span class="value">${bar}${n}</span>`;
}
function colour(s: string) {
  const rgb = s.slice(2);
  return `<span class="value"><i class="chip" style="background:#${rgb}"></i>#${rgb.toUpperCase()}</span>`;
}

function render(key: string, args: string[]) {
  const [a, b, c, d, e] = args;
  if (!args.length) return switches.get(key);
  if (args.length === 1 && decimal(a)) {
    if (key === 'sat') return 'Saturation' + amount(a);
    if (key === 'unsharp2') return 'Unsharp mask' + amount(a);
  }
  if (key === 'glow2' && args.length === 2 && args.every(decimal))
    return 'Glow' + amount(a) + ' · Radius ' + Number(b);
  if (key === 'ansel' && args.length === 1 && /^ff[\da-f]{6}$/i.test(a))
    return 'Filtered black and white' + colour(a);
  // The order is known but the individual slider assignments aren't documented.
  if (key === 'finetune2' && args.length === 5 && [a, b, c, e].every(decimal) && /^[\da-f]{8}$/i.test(d))
    return `<details><summary>Fine tuning</summary>Stored values · ${[+a, +b, +c, d, +e].join(' / ')}</details>`;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 2 * 1024 * 1024) throw new Error('Picasa sidecar too large');
  const text = decodeText(bytes);
  if (text.includes('\0')) throw new Error('Invalid Picasa text');
  let html = '', name = '', edits: string[] = [], saved: ReturnType<typeof crop>;
  let photos = 0, adjustments = 0, crops = 0, omitted = 0, records = 0;
  const packed = new Set<string>();
  function finish() {
    // A standalone crop has no position in the ordered filter list.
    const separate = saved && !packed.has(saved.packed) ? saved.html : '';
    if (separate) crops++;
    if (edits.length || separate) {
      photos++;
      adjustments += edits.length + (separate ? 1 : 0);
      const stack = edits.length ? `<ol><li>${edits.join('</li><li>')}</li></ol>` : '';
      html += `<section><h2>${esc(name)}</h2>${separate}${stack}</section>`;
    }
    edits = [];
    saved = undefined;
    packed.clear();
  }
  function count() {
    if (++records > 2048) throw new Error('Too many Picasa adjustments');
  }
  for (const row of text.matchAll(/[^\r\n]+/g)) {
    const line = row[0].trim();
    if (line.startsWith('[')) {
      finish();
      name = photo.exec(line)?.[1] ?? '';
      continue;
    }
    if (!name || !/^(?:filters|crop)=/i.test(line)) continue;
    if (line.length > 16384) throw new Error('Picasa edit line too long');
    if (/^crop=/i.test(line)) {
      count();
      const box = crop(/^crop=rect64\(([\da-f]+)\)$/i.exec(line)?.[1] ?? '');
      if (box && !saved) saved = box; else omitted++;
      continue;
    }
    for (const item of line.slice(8).split(';')) {
      if (!item.trim()) continue;
      count();
      const parts = /^([a-z0-9_]+)=1(?:,(.+))?$/i.exec(item.trim());
      if (!parts || item.length > 256) { omitted++; continue; }
      const key = parts[1].toLowerCase(), args = parts[2]?.split(',') ?? [];
      if (key === 'crop64') {
        const box = args.length === 1 && crop(args[0]);
        if (!box) { omitted++; continue; }
        packed.add(box.packed);
        edits.push(box.html);
        crops++;
      } else {
        const detail = render(key, args);
        if (detail) edits.push(detail); else omitted++;
      }
    }
  }
  finish();
  if (!photos) throw new Error('No readable Picasa edits');
  const title = `<h1>Picasa photo edits</h1><p>${photos} edited photo${photos === 1 ? '' : 's'} · ${adjustments} adjustment${adjustments === 1 ? '' : 's'}</p>`;
  return {
    view: { kind: 'doc', html: title + html, css },
    facts: { Photos: photos, Adjustments: adjustments, Crops: crops, 'Entries omitted': omitted || undefined,
      Preview: 'Saved settings only. Crop positions are percentages of each axis.' },
  };
};
export default open;
