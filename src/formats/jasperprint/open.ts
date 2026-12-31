import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';
import { namespace } from './meta.ts';

function number(value: string | undefined, min: number, max: number, fallback?: number) {
  if (value === undefined && fallback !== undefined) return fallback;
  if (!value || value.length > 16 || !/^-?\d+(?:\.\d+)?$/.test(value) || +value < min || +value > max)
    throw new Error('Invalid JasperPrint dimension');
  return +value;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 << 20) throw new Error('JasperPrint document too large');
  const source = decodeText(bytes);
  if (/<!DOCTYPE|<!ENTITY/.test(source)) throw new Error('JasperPrint DTDs are unsupported');
  let tags = 0, attributes = 0;
  for (const c of source) {
    if ((c === '<' && ++tags > 100000) || (c === '=' && ++attributes > 250000))
      throw new Error('JasperPrint document too complex');
  }
  const roots = Xml.parse(source).nodes, root = roots[0];
  if (roots.length !== 1 || !root.is('jasperPrint') || !root.attr.name ||
      !source.trimEnd().endsWith(`</${root.tag}>`)) throw new Error('Expected a complete JasperPrint document');
  const prefix = root.tag.slice(0, -'jasperPrint'.length);
  if (prefix ? root.attr['xmlns:' + prefix.slice(0, -1)] !== namespace :
      root.attr.xmlns !== undefined && root.attr.xmlns !== namespace) throw new Error('Wrong JasperPrint namespace');

  const w = number(root.attr.pageWidth, 1, 8192, 595), h = number(root.attr.pageHeight, 1, 8192, 842);
  const pages = root.of('page');
  if (!pages.length || pages.length > 256 || w * h > 16000000 || w * h * pages.length > 160000000)
    throw new Error('Missing or oversized JasperPrint pages');

  const styles = new Map(root.of('style').map(s => [s.attr.name, s]));
  // A large style subtree can be referenced by every shape. Scan its children once.
  const pens = new Map([...styles.values()].map(s => [s, s.one('pen')]));
  const fonts = new Map(root.of('reportFont').map(f => [f.attr.name, f.attr]));
  const defaultFont = root.of('reportFont').find(f => f.attr.isDefault === 'true')?.attr;
  const base = root.of('style').find(s => s.attr.isDefault === 'true');
  const notes = new Set<string>();
  let elements = 0, shown = 0;
  const color = (s: string | undefined, fallback: string) => {
    if (s === undefined) return fallback;
    if (/^#[0-9a-f]{6}$/i.test(s)) return s;
    throw new Error('Invalid JasperPrint color');
  };

  function draw(parent: Xml, depth: number): string {
    if (depth > 16) throw new Error('Too many nested JasperPrint frames');
    const parts: string[] = [];
    for (const item of parent.nodes) {
      if (item.is('reportElement') || item.is('box')) continue;
      if (++elements > 12000) throw new Error('Too many JasperPrint elements');
      if (item.is('image') || item.is('genericElement')) { notes.add('Images and custom elements omitted'); continue; }
      const r = item.one('reportElement')?.attr;
      if (!r) { notes.add('Unpositioned elements omitted'); continue; }
      const x = number(r.x, -16384, 16384), y = number(r.y, -16384, 16384);
      const width = number(r.width, 0, 16384), height = number(r.height, 0, 16384);
      if (!item.is('line') && (!width || !height)) { notes.add('Empty bounds omitted'); continue; }
      const place = `position:absolute;left:${x}px;top:${y}px;width:${width}px;height:${height}px`;
      const chain: Xml[] = [];
      let style = r.style ? styles.get(r.style) : base;
      if (r.style && !style) notes.add('Missing styles');
      while (style) {
        if (chain.length >= 12 || chain.includes(style)) throw new Error('Invalid JasperPrint style chain');
        chain.push(style);
        if (!style.attr.style) break;
        style = styles.get(style.attr.style);
        if (!style) notes.add('Missing styles');
      }
      const attr = (key: string) => chain.find(s => s.attr[key] !== undefined)?.attr[key];
      const fg = color(r.forecolor ?? attr('forecolor'), '#000000');
      const opaque = (r.mode ?? attr('mode') ?? (item.is('rectangle') || item.is('ellipse') ? 'Opaque' : 'Transparent')) === 'Opaque';
      const bg = opaque ? color(r.backcolor ?? attr('backcolor'), '#FFFFFF') : 'transparent';
      if (item.one('box') || item.one('paragraph')) notes.add('Box and paragraph formatting omitted');
      if (item.is('frame')) {
        parts.push(`<div style="${place};background:${bg};overflow:hidden">${draw(item, depth + 1)}</div>`);
      } else if (item.is('text')) {
        const content = item.one('textContent');
        if (!content || content.nodes.length) { notes.add('Missing or non-text content omitted'); continue; }
        const text = content.text;
        if (text.length > 100000) throw new Error('JasperPrint text too long');
        if (!text.trim()) continue;
        const font = item.one('font')?.attr, a = item.attr;
        const named = font?.reportFont ? fonts.get(font.reportFont) : defaultFont;
        if (font?.reportFont && !named) notes.add('Missing report fonts');
        const size = number(font?.size ?? named?.size ?? attr('fontSize'), 0.1, 1024, 10);
        const flag = (k: string) => (font?.[k] ?? named?.[k] ?? attr(k)) === 'true';
        const decoration = [flag('isUnderline') && 'underline', flag('isStrikeThrough') && 'line-through'].filter(Boolean).join(' ') || 'none';
        const align = a.textAlignment ?? attr('hTextAlign') ?? attr('hAlign');
        const vertical = a.verticalAlignment ?? attr('vTextAlign') ?? attr('vAlign');
        const horizontal = align === 'Center' ? 'center' : align === 'Right' ? 'right' : align === 'Justified' ? 'justify' : 'left';
        const justify = vertical === 'Middle' ? 'center' : vertical === 'Bottom' ? 'flex-end' : 'flex-start';
        if ((a.rotation ?? attr('rotation') ?? 'None') !== 'None') notes.add('Text rotation omitted');
        if (a.isStyledText === 'true' || (a.markup ?? attr('markup') ?? 'none') !== 'none') notes.add('Markup shown as plain text');
        const css = `background:${bg};color:${fg};text-decoration:${decoration};font:${flag('isItalic') ? 'italic' : 'normal'} ${flag('isBold') ? 700 : 400} ${size}px/1.15 sans-serif;text-align:${horizontal}`;
        parts.push(`<div style="${place};${css};display:flex;flex-direction:column;justify-content:${justify};overflow:hidden"><div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(text)}</div></div>`);
        shown++;
      } else if (item.is('rectangle') || item.is('ellipse') || item.is('line')) {
        const graphic = item.one('graphicElement');
        const pen = graphic?.one('pen') ?? chain.map(s => pens.get(s)).find(Boolean);
        const line = number(pen?.attr.lineWidth, 0, 256, graphic?.attr.pen === 'None' ? 0 : 1);
        const stroke = color(pen?.attr.lineColor, fg);
        const dash = pen?.attr.lineStyle === 'Dashed' ? ' stroke-dasharray="5 3"' : pen?.attr.lineStyle === 'Dotted' ? ' stroke-dasharray="1 2"' : '';
        if (pen?.attr.lineStyle === 'Double') notes.add('Double strokes shown as single');
        const up = item.attr.direction === 'BottomUp';
        const dx = width <= 1 ? 0 : width, dy = height <= 1 ? 0 : height;
        const shape = item.is('line') ? `line x1="0" y1="${up ? dy : 0}" x2="${dx}" y2="${up ? 0 : dy}"`
          : item.is('ellipse') ? `ellipse cx="${width / 2}" cy="${height / 2}" rx="${width / 2}" ry="${height / 2}"`
          : `rect width="${width}" height="${height}" rx="${number(item.attr.radius, 0, 16384, 0)}"`;
        parts.push(`<svg style="${place};min-width:1px;min-height:1px;overflow:visible" width="${width || 1}" height="${height || 1}"><${shape} fill="${bg}" stroke="${stroke}" stroke-width="${line}"${dash}/></svg>`);
        shown++;
      } else notes.add('Unknown elements omitted');
    }
    return parts.join('');
  }

  const rendered = pages.map(page => ({ w, h, html: draw(page, 0) }));
  if (!shown) throw new Error('No displayable JasperPrint content');
  return { view: { kind: 'pages', pages: rendered }, facts: {
    Pages: pages.length, Preview: 'Substitute fonts and approximate line breaks', Limitations: [...notes].join('. ') || undefined,
  } };
};
export default open;
