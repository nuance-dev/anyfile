// An SF Symbol template holds one glyph up to 27 times, tiny, on a big sheet of notes. The glyphs are what people want to see.
import { Xml, esc } from '../../core/bytes.ts';
import { n, wrap, type Drawing } from './draw.ts';

const WEIGHTS = ['Ultralight', 'Thin', 'Light', 'Regular', 'Medium', 'Semibold', 'Bold', 'Heavy', 'Black'], SCALES = ['S', 'M', 'L'], INK = '#1d1d1f';
const COLOR: Record<string, string> = { black: INK, white: '#ffffff', red: '#ff3b30', orange: '#ff9500', yellow: '#ffcc00', green: '#34c759', mint: '#00c7be', teal: '#30b0c7', cyan: '#32ade6', blue: '#007aff', indigo: '#5856d6', purple: '#af52de', pink: '#ff2d55', brown: '#a2845e', gray: '#8e8e93', gray2: '#aeaeb2', gray3: '#c7c7cc', gray4: '#d1d1d6', gray5: '#e5e5ea', gray6: '#f2f2f7', tint: '#007aff' };
export function symbol(text: string): Drawing | null {
  const root = Xml.parse(text), groups = new Map(root.all('g').map(g => [g.attr.id ?? '', g])), lines = new Map(root.all('line').map(l => [l.attr.id ?? '', l])), rows = SCALES.filter(s => WEIGHTS.some(w => groups.has(`${w}-${s}`))), cols = WEIGHTS.filter(w => SCALES.some(s => groups.has(`${w}-${s}`))); if (!cols.length) return null;
  const css = new Map([...text.matchAll(/\.((?:multicolor|monochrome)-\d+(?::[\w-]+)?)\s*\{([^}]*)\}/g)].map(m => [m[1], m[2]])), full = /class="[^"]*multicolor-/.test(text) && new Set(text.match(/multicolor-\d+:(?!tintColor)[\w-]+/g)).size > 0, num = (l: string, k: string) => parseFloat(lines.get(l)?.attr[k] ?? '');
  let made = 0, defs = '', body = ''; const CELL = 160, W = CELL * cols.length, H = CELL * rows.length;
  rows.forEach((s, j) => cols.forEach((w, i) => {
    const g = groups.get(`${w}-${s}`); if (!g) return; const base = num(`Baseline-${s}`, 'y1'), cap = num(`Capline-${s}`, 'y1'), L = num(`left-margin-${w}-${s}`, 'x1') || num('left-margin', 'x1'), R = num(`right-margin-${w}-${s}`, 'x1') || num('right-margin', 'x1'); if (!(base > cap)) return;
    const place = /matrix\(([^)]*)\)/.exec(g.attr.transform ?? '')?.[1].trim().split(/[\s,]+/).map(Number) ?? [1, 0, 0, 1, 0, 0], from = R > L ? (L + R) / 2 : place[4] + 50, side = Math.max((num('Baseline-S', 'y1') - num('Capline-S', 'y1') || base - cap) * 2, R > L ? (R - L) * 1.25 : 0); let art = '';
    for (const p of g.all('path')) {
      const d = p.attr.d; if (!d) continue; const list = (p.attr.class ?? '').split(/\s+/), key = list.find(c => c.startsWith(full ? 'multicolor-' : 'monochrome-')) ?? '', rule = css.get(key) ?? '', name = key.split(':')[1] ?? '', clear = /clear-behind\s*:\s*true/.test(rule), ghost = /(?:^|;)\s*opacity\s*:\s*0(?:\.0*)?\s*(?:;|$)/.test(rule);
      if (clear && ghost) { const id = `k${made++}`; defs += `<mask id="${id}" maskUnits="userSpaceOnUse" x="-500" y="-500" width="1000" height="1000"><path fill="#fff" d="M-500-500H500V500H-500Z"/><path d="${esc(d)}"/></mask>`; art = `<g mask="url(#${id})">${art}</g>`; }
      if (!ghost) { const o = /(?:^|;)\s*opacity\s*:\s*([\d.]+)/.exec(rule)?.[1]; art += `<path fill="${/fill\s*:\s*(#[\da-f]{3,8})/i.exec(rule)?.[1] ?? (full ? COLOR[name.replace(/^system|Color$/g, '').toLowerCase()] : undefined) ?? INK}"${o ? ` fill-opacity="${n(+o)}"` : ''} d="${esc(d)}"/>`; }
    }
    body += `<svg x="${i * CELL}" y="${j * CELL}" width="${CELL}" height="${CELL}" viewBox="${[from - side / 2, (base + cap) / 2 - side / 2, side, side].map(n).join(' ')}"><g transform="matrix(${place.map(n).join(' ')})">${art}</g></svg>`;
  }));
  return body ? { svg: wrap(`<defs>${defs}</defs>${body}`, 0, 0, W, H), w: W, h: H, dark: false, facts: { Name: /Generated from ([^<]+)</.exec(text)?.[1], Weights: cols.length, Sizes: rows.length } } : null;
}
