import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';
import { board, fit, FONT } from '../colour/draw.ts';

const mm: Record<string, number> = { mm: 1, cm: 10, in: 25.4, inch: 25.4, pt: 25.4 / 72, pc: 25.4 / 6 };
function hatch(node: Xml) {
  const a = node.attr, name = a['draw:display-name'] || a['draw:name'], style = a['draw:style'], colour = a['draw:color'];
  if (!name || /[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/u.test(name)) return;
  if (!['single', 'double', 'triple'].includes(style) || !/^#[0-9a-f]{6}$/i.test(colour)) return;
  const distance = a['draw:distance'], rotation = a['draw:rotation'];
  const m = /^(\d+(?:\.\d+)?|\.\d+)(mm|cm|in|inch|pt|pc)$/.exec(distance);
  if (!m || !/^[+-]?\d{1,7}$/.test(rotation)) return;
  const gap = +m[1] * mm[m[2]];
  if (!(gap > 0 && Number.isFinite(gap))) return;
  return { name, style, colour, gap, degrees: +rotation / 10 };
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 512 * 1024) throw new Error('This hatch table is too large.');
  const source = decodeText(bytes);
  if (/<!DOCTYPE/i.test(source) || (source.match(/</g)?.length ?? 0) > 8192) throw new Error('Invalid hatch table.');
  const roots = Xml.parse(source).nodes, root = roots[0];
  const legacy = root?.tag === 'office:hatch-table' && root.attr['xmlns:office'] === 'http://openoffice.org/2000/office'
    && root.attr['xmlns:draw'] === 'http://openoffice.org/2000/drawing';
  const modern = root?.tag === 'ooo:hatch-table' && root.attr['xmlns:ooo'] === 'http://openoffice.org/2004/office'
    && root.attr['xmlns:draw'] === 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0';
  if (roots.length !== 1 || !(legacy || modern)) throw new Error('Not an OpenOffice hatch table.');
  const entries = root.of('draw:hatch'), list = [];
  for (const node of entries) {
    const item = hatch(node);
    if (item) list.push(item);
    if (list.length === 256) break;
  }
  if (!list.length) throw new Error('No readable hatch patterns.');

  const cols = Math.ceil(Math.sqrt(list.length)), rows = Math.ceil(list.length / cols);
  const clip = '<clipPath id="swatch"><rect x="-120" y="-64" width="240" height="128" rx="5"/></clipPath>';
  let body = '', scaled = 0;
  list.forEach(({ name, style, colour, gap, degrees }, i) => {
    // Keep repetitions legible and bounded even for spacings smaller than one pixel.
    const step = Math.max(3, Math.min(36, gap * 6));
    if (step !== gap * 6) scaled++;
    // The half-diagonal covers the rectangle at every rotation.
    const n = Math.floor(136 / step);
    let d = '';
    for (let j = -n; j <= n; j++) d += `M-136 ${+(j * step).toFixed(3)}h272`;
    // Draw measures tenths of a degree counterclockwise from horizontal. SVG's y axis points down.
    const turns = style === 'single' ? [0] : style === 'double' ? [0, 90] : [0, 90, 45];
    const light = [1, 3, 5].every(k => parseInt(colour.slice(k, k + 2), 16) > 190);
    body += `<g transform="translate(${152 + i % cols * 264} ${96 + Math.floor(i / cols) * 196})" ${FONT}>`
      + `<rect x="-120" y="-64" width="240" height="128" rx="5" fill="${light ? '#30343b' : '#fafafa'}" stroke="#d5d7db"/>`
      + `<g clip-path="url(#swatch)" stroke="${colour}" fill="none">`;
    for (const turn of turns) body += `<path transform="rotate(${turn - degrees})" d="${d}"/>`;
    body += `</g><text x="-120" y="86" fill="#22262c" font-size="15" font-weight="600">${esc(fit(name.slice(0, 128), 26))}</text>`
      + `<text x="-120" y="105" fill="#59616c" font-size="13">${style} · ${degrees}° · ${+gap.toPrecision(4)} mm</text></g>`;
  });
  return {
    view: board(cols * 264 + 40, rows * 196 + 36, body, clip),
    facts: { Patterns: list.length, 'Patterns omitted': entries.length - list.length || undefined, 'Spacings scaled to fit': scaled || undefined },
  };
};
export default open;
