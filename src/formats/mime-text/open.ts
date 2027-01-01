import type { Open } from '../../core/types.ts';
import { decodeText, esc } from '../../core/bytes.ts';
import { header } from './meta.ts';

// RFC 1341 §7.1.3 and RFC 1896. Only styles we know are emitted, never the source markup.
const common = {
  bold: 'font-weight:bold', italic: 'font-style:italic', underline: 'text-decoration:underline',
  fixed: 'font-family:monospace', bigger: 'font-size:min(1.2em,48px)', smaller: 'font-size:max(.83em,10px)',
  center: 'display:block;text-align:center', flushleft: 'display:block;text-align:left',
  flushright: 'display:block;text-align:right', excerpt: 'display:block;margin:1em 0;padding-left:1em;border-left:3px solid var(--rule)',
};
const rich = new Map(Object.entries({
  ...common, paragraph: 'display:block;margin:1em 0', signature: 'font-size:90%',
  indent: 'display:block;margin-left:4ch', indentright: 'display:block;margin-right:4ch',
  subscript: 'vertical-align:sub;font-size:smaller', superscript: 'vertical-align:super;font-size:smaller',
  samepage: 'break-inside:avoid', 'no-op': '', 'us-ascii': '',
}));
const enriched = new Map(Object.entries({
  ...common, nofill: 'display:block;white-space:pre;overflow-x:auto', flushboth: 'display:block;text-align:justify',
  indent: 'display:block;margin-left:4ch', indentright: 'display:block;margin-right:4ch', // Emacs
}));

function parameterStyle(name: string, param: string) {
  if (name === 'x-color' || name === 'x-bg-color') { // Emacs
    const kind = name === 'x-color' ? 'color:' : 'background:';
    return /^(?:[a-z]{3,20}|#(?:[a-f0-9]{3}|[a-f0-9]{6}))$/.test(param) ? kind + param : undefined;
  }
  if (name === 'color') {
    if (/^(red|blue|green|yellow|cyan|magenta|black|white)$/.test(param)) return 'color:' + param;
    if (/^[a-f0-9]{4}(,[a-f0-9]{4}){2}$/.test(param))
      return 'color:rgb(' + param.split(',').map(v => Math.round(parseInt(v, 16) / 257)).join(',') + ')';
  }
  if (name === 'paraindent' && /^(left|right)(,(left|right))*$/.test(param)) {
    const sides = param.split(','), left = sides.filter(s => s === 'left').length;
    return 'display:block;margin-left:' + left * 4 + 'ch;margin-right:' + (sides.length - left) * 4 + 'ch';
  }
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('MIME text too large');
  const isEnriched = id === 'mime-enriched', styles = isEnriched ? enriched : rich;
  let text = decodeText(bytes).replace(header, '').replace(/\r\n?/g, '\n');
  // Richtext ignores the soft wrap immediately after an explicit line or paragraph break.
  if (!isEnriched) text = text.replace(/(<nl>|<\/paragraph>)\n/gi, '$1');
  if (text.includes('\0')) throw new Error('Not MIME text');
  const out: string[] = [], stack: { name: string; styled: boolean }[] = [];
  let hidden = 0, nofill = 0, commands = 0, omitted = false, stray = 0;
  const hide = isEnriched ? 'param' : 'comment';
  const tokens = isEnriched ? /[^<]+|<<|<(\/?)([a-z0-9-]{1,60})>|</gi : /[^<]+|<(\/?)([a-z0-9-]{1,40})>|</gi;
  for (const match of text.matchAll(tokens)) {
    const [token, closing, command] = match;
    if (token.startsWith('<') && ++commands > 50000) throw new Error('Too many MIME text commands');
    if (!command) {
      if (hidden) continue;
      if (token === '<<') { out.push('&lt;'); continue; }
      if (token === '<') throw new Error('Invalid MIME text command');
      // Transport wraps become spaces. Enriched uses N line endings for N-1 hard breaks.
      const s = nofill ? token : isEnriched ? token.replace(/\n+/g, run => run.length === 1 ? ' ' : run.slice(1))
        : token.replace(/\n/g, ' ');
      out.push(esc(s));
      continue;
    }
    const name = command.toLowerCase();
    if (closing) {
      // Editors leave stray or crossed ends behind. Close what stands open, ignore an end without a start.
      if (!stack.some(f => f.name === name)) { stray++; continue; }
      for (let frame; (frame = stack.pop());) {
        if (frame.name === hide) hidden--;
        if (isEnriched && frame.name === 'nofill') nofill--;
        if (frame.styled) out.push('</span>');
        if (frame.name === name) break;
        stray++;
      }
      continue;
    }
    if (!isEnriched && (name === 'lt' || name === 'nl' || name === 'np')) {
      if (!hidden) out.push(name === 'lt' ? '&lt;' : name === 'nl' ? '<br>' : '<hr style="break-after:page">');
      continue;
    }
    if (stack.length >= 48) throw new Error('MIME text nested too deeply');
    if (name === hide) hidden++;
    if (isEnriched && name === 'nofill') nofill++;
    let style = styles.get(name);
    if (!hidden) {
      if (isEnriched && /^(?:x-color|x-bg-color|color|paraindent)$/.test(name)) {
        const at = match.index + token.length;
        const param = /^<param>([^<]*)<\/param>/i.exec(text.slice(at, at + 128));
        if (param) style = parameterStyle(name, param[1].trim().toLowerCase());
      }
      if (style === undefined) omitted = true;
      if (style) out.push('<span style="' + style + '">');
    }
    stack.push({ name, styled: !hidden && !!style });
  }
  if (!commands || stray > commands / 2) throw new Error('Unbalanced MIME text');
  for (const frame of stack) if (frame.styled) out.push('</span>');
  return {
    view: { kind: 'doc', html: '<div style="white-space:pre-wrap">' + out.join('') + '</div>' },
    facts: omitted || stray ? { Omitted: omitted ? 'Unsupported formatting commands' : undefined, 'Commands out of order': stray || undefined } : undefined,
  };
};
export default open;
