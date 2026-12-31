import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

const channels = new Map([
  ['GradationCurve', ['RGB', '#fafafa']], ['GradationCurveY', ['Luma', '#ffd179']],
  ['GradationCurveRed', ['Red', '#ff7c79']], ['GradationCurveGreen', ['Green', '#71d9a1']],
  ['GradationCurveBlue', ['Blue', '#80baff']],
]);

// Lines connect the recorded input,output pairs. Capture One controls interpolation.
function graph(value: string, [name, colour]: string[]) {
  const pairs = value.split(';', 257);
  if (pairs.length < 2 || pairs.length > 256) return;
  const positions: string[] = [], dots: string[] = [], coordinates: string[] = [];
  let last = -1;
  for (const pair of pairs) {
    const fields = pair.split(',', 3).map(s => s.trim());
    if (fields.length !== 2 || !fields.every(s => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s))) return;
    const [x, y] = fields.map(Number);
    if (!(x >= 0 && x <= 1 && x > last && y >= 0 && y <= 1)) return;
    last = x;
    const cx = x * 200, cy = (1 - y) * 200;
    positions.push(`${cx},${cy}`);
    dots.push(`<circle cx="${cx}" cy="${cy}" r="3.5"/>`);
    coordinates.push(`<div><dt>${fields[0]}</dt><dd>${fields[1]}</dd></div>`);
  }
  return `<figure><figcaption>${name}</figcaption>
    <svg viewBox="-9 -9 218 218" role="img" aria-label="${name} curve control points">
      <path d="M0 0H200V200H0Z M50 0V200 M100 0V200 M150 0V200 M0 50H200 M0 100H200 M0 150H200" fill="none" stroke="#434955"/>
      <path d="M0 200L200 0" stroke="#9197a1" stroke-dasharray="4 5"/>
      <polyline points="${positions.join(' ')}" stroke="${colour}" stroke-width="2" fill="none"/>
      <g fill="${colour}">${dots.join('')}</g>
    </svg>
    <details><summary>Input → output</summary><dl>${coordinates.join('')}</dl></details></figure>`;
}

const groups = [
  ['Exposure', /^(Exposure|Brightness|Contrast|Saturation|HighlightRecovery|ShadowRecovery)$/],
  ['Colour', /^(Color|WhiteBalance|ICCProfile|FilmCurve)/],
  ['Detail', /^(Clarity|Usm|Nr|Noise|FilmGrain)/],
  ['Other adjustments', /[\s\S]/],
] as const;

const css = `
.doc { max-width: 760px; font: 15px/1.5 var(--sans); overflow-wrap: anywhere }
.curves { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr)); gap: 16px }
figure { margin: 0; max-width: 300px; width: 100%; justify-self: center }
figcaption { margin: 0 0 6px; font-weight: 600 }
svg { width: 100%; background: #20242c; border-radius: 8px }
details { margin: 6px 0 0; font-size: .85em }
summary { color: var(--soft) }
h2 { font-size: 1.1em; margin: 1.6em 0 .4em }
dl { font-variant-numeric: tabular-nums; margin: 0 }
dl div { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; padding: .42em 0; border-bottom: 1px solid var(--line) }
dt { font-weight: 400 }
dd { text-align: right; margin: 0; font-weight: 600 }
`;

const open: Open = (_, { bytes, name }) => {
  if (bytes.length > 512 * 1024) throw new Error('Capture One style too large');
  const text = decodeText(bytes).trim();
  if (!text.endsWith('</SL>') || /<!DOCTYPE/i.test(text)) throw new Error('Invalid style');
  const roots = Xml.parse(text).nodes, sl = roots[0];
  if (roots.length !== 1 || sl.tag !== 'SL' || !/^\d{1,6}$/.test(sl.attr.Engine)) throw new Error('Missing Capture One engine');
  const entries = sl.nodes;
  if (entries.length > 512) throw new Error('Too many adjustments');

  const curves = new Map<string, string>(), rows = groups.map(() => [] as string[]);
  let title = name, omitted = 0, count = 0;
  for (const entry of entries) {
    const { K, V } = entry.attr;
    if (entry.tag !== 'E' || !K?.trim() || K.length > 96 || V === undefined || V.length > 16384 || entry.kids.length) {
      omitted++;
      continue;
    }
    if (K === 'Name') { title = V || name; continue; }
    if (K === 'UUID' || K === 'StyleSource') continue;
    const channel = channels.get(K);
    if (channel) {
      const plot = graph(V, channel);
      if (!plot || curves.has(K)) { omitted++; continue; }
      curves.set(K, plot);
    } else {
      const i = groups.findIndex(([, pattern]) => pattern.test(K));
      const label = K.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^Usm /, 'Sharpening ');
      rows[i].push(`<div><dt>${esc(label)}</dt><dd>${esc(V)}</dd></div>`);
    }
    count++;
  }
  if (!count) throw new Error('No readable Capture One adjustments');
  let html = `<h1>${esc(title)}</h1>`;
  if (curves.size) html += `<section class="curves">${[...channels.keys()].map(k => curves.get(k)).join('')}</section>`;
  rows.forEach((items, i) => {
    if (items.length) html += `<h2>${groups[i][0]}</h2><dl>${items.join('')}</dl>`;
  });
  return {
    view: { kind: 'doc', html, css },
    facts: { Engine: sl.attr.Engine, Adjustments: count, 'Entries omitted': omitted || undefined },
  };
};
export default open;
