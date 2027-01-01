import type { Open } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';
import { header } from './meta.ts';

// Quark, A Guide to XPress Tags (2025), pp. 1–4, 12–13 and 19–28.
// A tagged story flows into a text box supplied by the destination layout.
const encodings: Record<number, string> = {
  0: 'macintosh', 1: 'windows-1252', 2: 'iso-8859-1', 3: 'shift_jis',
  6: 'big5', 7: 'gbk', 9: 'utf-8', 19: 'euc-kr',
};
const special = new Map(Object.entries({
  '@': '@', '<': '<', '\\': '\\', s: ' ', m: '\u2003', e: '\u2002', '#': '\u2004',
  '$': '\u2005', '^': '\u2006', '[': '\u2009', '{': '\u200a', z: '\u200b', '8': '\u2007',
  p: '\u2008', j: '\u2060', o: '\u3000', _: '—', a: '–', '-': '-', h: '\u00ad', n: '\n',
  '#9': '\t', '#208': '–', '#209': '—', '#210': '“', '#211': '”', '#212': '‘', '#213': '’',
}));
const alignments: Record<string, string> = { '*L': 'left', '*R': 'right', '*C': 'center', '*J': 'justify' };
type Style = { flags: string; size?: number; color?: string; font?: string; track?: number; align?: string };
function span(s: Style, text: string) {
  const css = [], has = (flag: string) => s.flags.includes(flag);
  if (s.size) css.push(`font-size:${s.size}pt`);
  if (s.color) css.push('color:' + s.color);
  if (s.font) css.push(`font-family:'${s.font}'`);
  if (s.track) css.push(`letter-spacing:${s.track / 200}em`);
  if (has('B')) css.push('font-weight:bold');
  if (has('I')) css.push('font-style:italic');
  if (has('K')) css.push('text-transform:uppercase');
  if (has('H')) css.push('font-variant:small-caps');
  if (has('U') || has('/')) css.push('text-decoration:' + (has('U') ? 'underline ' : '') + (has('/') ? 'line-through' : ''));
  const html = has('+') ? `<sup>${text}</sup>` : has('-') ? `<sub>${text}</sub>` : text;
  return css.length ? `<span style="${css.join(';')}">${html}</span>` : html;
}

const open: Open = (_, { bytes }) => {
  // Older stories start with a style name and no version. Old Macs and Windows agree on plain letters.
  const bare = /^@[\w .$-]{1,64}[:=]/.test(new TextDecoder().decode(bytes.subarray(0, 80)));
  const h = header(bytes) ?? (bare ? { length: 0, version: undefined, code: 9, wide: undefined } : undefined);
  if (!h || bytes.length > 4 * 1024 * 1024) throw Error('Invalid or oversized XPress Tags story');
  const encoding = h.wide ?? encodings[h.code];
  if (!encoding) throw Error('Unsupported XPress Tags encoding');
  const read = () => { try { return new TextDecoder(encoding, { fatal: true }).decode(bytes); } catch (e) { if (h.version) throw e; return new TextDecoder('windows-1252').decode(bytes); } };
  const source = read().slice(h.length)
    .replace(/^\r?\n|^\r/, '').replaceAll('<\\#13>', '\n');
  if (source.includes('\0')) throw Error('Invalid story text');

  const colors = new Map(Object.entries({ K: '#000', W: '#fff', C: '#0ff', M: '#f0f', Y: '#ff0' }));
  const paragraphs = new Map<string, Style>(), characters = new Map<string, Style>();
  const plain: Style = { flags: '' };
  let para = plain, character = plain, current = { ...plain }, omitted = false;
  function lookup(styles: Map<string, Style>, name: string) {
    const s = styles.get(name === '$' ? 'Normal' : name);
    if (!s && name && name !== '$' && name !== 'Normal') omitted = true;
    return s ?? plain;
  }

  // Commands may be packed together. Consume each argument with its command,
  // so letters inside font names, feature lists etc. never toggle type styles.
  function apply(tag: string, s: Style) {
    const tokens = /\*[LRCJ]|[PBIU/KH+\-]|[zt]-?\d+(?:\.\d+)?|[fc]"[^"]*"|c[CMYKW]|\$\$?|a\$\$?|\*A[TOCMBL]|\*[hsm]"[^"]*"|\*(?:kn|kt|ks|ra|rb|d)\d+|(?:\*bn|\*p|o)\((?:[^()]|\([^()]*\))*\)|[spYhkbnLG]-?\d+(?:\.\d+)?/y;
    for (let i = 0; i < tag.length;) {
      tokens.lastIndex = i;
      const t = tokens.exec(tag)?.[0];
      if (!t) { omitted = true; break; }
      i += t.length;
      const n = Number(t.slice(1));
      if (alignments[t]) s.align = alignments[t];
      else if (t === 'P') s.flags = '';
      else if (t === '$' || t === '$$') s.flags = (t === '$' ? para : character).flags;
      else if (t === 'a$' || t === 'a$$') {
        const base = t === 'a$' ? para : character;
        s.flags = base.flags; s.color = base.color; s.size = base.size; s.font = base.font; s.track = base.track;
      } else if (t.length === 1) s.flags = s.flags.includes(t) ? s.flags.replace(t, '') : s.flags + t;
      else if (t[0] === 'z' && n > 0 && n <= 512) s.size = n;
      else if (t[0] === 't' && Math.abs(n) <= 400) s.track = n;
      else if (t[0] === 'f' && /^f"[\p{L}\p{N} ._-]{1,96}"$/u.test(t)) s.font = t.slice(2, -1);
      else if (t[0] === 'c') {
        s.color = colors.get(t.length === 2 ? t[1] : t.slice(2, -1));
        if (!s.color) omitted = true;
      } else omitted = true;
    }
  }

  function define(name: string, value: string) {
    if (value.length > 8192) throw Error('Oversized XPress Tags definition');
    const rgb = /^\[C\]<"RGB",[PS],([\d.,]+)>$/.exec(value);
    if (rgb) {
      const v = rgb[1].split(',');
      if (v.length === 4) v.shift(); // optional halftone screen
      if (v.length === 3 && v.every(x => x && +x >= 0 && +x <= 1)) {
        colors.set(name, `rgb(${v.map(x => Math.round(+x * 255)).join(',')})`);
      } else omitted = true;
      return;
    }
    const m = /^(?:\[S([pt])"([^"]*)","([^"]*)"(?:,"([^"]*)")?(?:,"([^"]*)")?\])?\s*<([^>]*)>$/.exec(value);
    if (!m) { omitted = true; return; }
    const isPara = m[1] === 'p', styles = isPara ? paragraphs : characters;
    const s = { ...lookup(styles, (isPara ? m[2] : m[5]) ?? '') };
    if (isPara && m[4]) Object.assign(s, lookup(characters, m[4]));
    apply(m[6], s);
    styles.set(name, s);
  }

  let html = '', count = 0, runs = 0, content = false;
  for (const [raw] of source.matchAll(/[^\r\n]*(?:\r\n?|\n|$)/g)) {
    if (!raw) break;
    if (++count > 20000) throw Error('Too many story lines');
    let line = raw.replace(/[\r\n]+$/, '');
    const prefix = /^@([^":=@]{0,128})([:=])/.exec(line);
    if (prefix) {
      line = line.slice(prefix[0].length);
      if (prefix[2] === '=') { define(prefix[1], line); continue; }
      para = lookup(paragraphs, prefix[1]); character = para; current = { ...para };
    }
    let body = '';
    for (const [chunk] of line.matchAll(/[^<]+|<[^>]*>?/g)) {
      if (++runs > 60000) throw Error('Too many story runs');
      if (chunk[0] !== '<') {
        body += span(current, esc(chunk));
        if (chunk.trim()) content = true;
        continue;
      }
      if (!chunk.endsWith('>') || chunk.length > 8192) throw Error('Invalid XPress tag');
      const tag = chunk.slice(1, -1);
      if (tag.startsWith('\\')) {
        const ch = special.get(tag.slice(1));
        if (ch === undefined) omitted = true;
        else { body += span(current, esc(ch)); if (ch.trim()) content = true; }
      } else if (/^x?@/.test(tag)) {
        const name = tag.slice(tag.indexOf('@') + 1);
        character = name === '$p' ? para : lookup(characters, name);
        current = { ...character, align: current.align };
      } else apply(tag, current);
    }
    html += `<p style="white-space:pre-wrap;text-align:${current.align ?? 'start'}">${body || '<br>'}</p>`;
  }
  if (!content) throw Error('No readable XPress Tags text');
  return { view: { kind: 'doc', html }, facts: { Version: h.version, Encoding: encoding,
    Omitted: omitted ? 'Some formatting or special characters' : undefined } };
};
export default open;
