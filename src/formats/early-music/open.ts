import type { Open } from '../../core/types.ts';
import { engrave, type Job } from '../scores/engine.ts';

// Verovio accepts one incipit as @field lines or as a JSON object.
function pae(source: string): Job {
  const fields = new Map<string, string>();
  const add = (key: string, value: unknown) => {
    if (!['clef', 'keysig', 'timesig', 'data'].includes(key) || fields.has(key) || typeof value !== 'string')
      throw new Error('Expected a single Plaine & Easie incipit.');
    if (/[^ -~]/.test(value)) throw new Error('Invalid Plaine & Easie field.');
    fields.set(key, value.trim());
  };
  if (source.startsWith('{')) {
    for (const [key, value] of Object.entries(JSON.parse(source))) add(key, value);
  } else {
    for (const line of source.split('\n')) {
      if (!line.trim()) continue;
      const m = /^@(\w+):(.*)$/.exec(line.trim());
      if (!m) throw new Error('Invalid Plaine & Easie field.');
      add(m[1], m[2]);
    }
  }

  const data = fields.get('data') ?? '', clef = fields.get('clef') ?? '';
  if (!/^[GCF][+-][1-5]$/.test(clef) || !/[A-G]/.test(data))
    throw new Error('The incipit needs a clef and notes.');
  const meter = fields.get('timesig'), key = fields.get('keysig');
  if ((meter && !/^(?:c[./]?|[1-9]\d?(?:\/(?:1|2|4|8|16|32|64))?)$/.test(meter)) ||
      (key && !/^[bxnA-G\[\]]{1,24}$/.test(key)))
    throw new Error('Unsupported key or time signature.');
  // Bound work before validation, which itself expands abbreviated figures and measures.
  if (data.length > 2048 || /[!i@:$%]|\d{4}|[',]{5}|\.{4}|=\d{3}/.test(data))
    throw new Error('Long incipits, abbreviations, repeats and signature changes are not supported.');
  return { from: 'pae', data: JSON.stringify(Object.fromEntries(fields)) };
}

function gabc(source: string): Job {
  // Only the music goes to Verovio. It would sing the header as extra syllables.
  const split = /^%%[ \t]*\r?\n/m.exec(source);
  if (!split) throw new Error('Missing GABC header.');
  const header = source.slice(0, split.index), data = source.slice(split.index + split[0].length).trim();
  const title = /^name:(.*);[ \t]*\r?$/m.exec(header)?.[1].trim();
  const clef = /^\([cf]b?[1-4]\)/.exec(data);
  if (!title || !clef || /^staff-lines:(?![ \t]*4;)/m.test(header))
    throw new Error('Expected a named chant with a four-line staff and an initial clef.');

  // Plain syllables, neumes and divisions. Reject unsupported directives and broken groups
  // before the engraver can interpret them as lyric text or silently drop pitches.
  const group = /([^()<>[\]{}%\\&]{0,256})\(([^()]{1,128})\)/uy;
  let pos = clef[0].length, notes = 0, groups = 0, dotted = false;
  while (pos < data.length) {
    group.lastIndex = pos;
    const m = group.exec(data);
    if (!m || ++groups > 2048) throw new Error('Invalid or unsupported GABC syllable.');
    pos = group.lastIndex;
    if (/^(?:[,;:]|::|[cf]b?[1-4])$/.test(m[2]) && !m[1].trim()) continue;
    if (!/^(?:[a-m]\.?)+$/.test(m[2])) throw new Error('Unsupported GABC neume.');
    dotted ||= m[2].includes('.');
    notes += m[2].replaceAll('.', '').length;
    if (notes > 4096) throw new Error('This chant is too long.');
  }
  if (!notes) throw new Error('This chant contains no notes.');
  return { from: 'gabc', data, facts: { Title: title, Notes: notes, Omitted: dotted ? 'Chant lengthening dots' : undefined } };
}

const open: Open = async (id, { bytes }) => {
  if (bytes.length > 65536) throw new Error('This score is too large.');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
  if (source.includes('\0')) throw new Error('Invalid score text.');
  const job = id === 'pae' ? pae(source) : gabc(source);
  return engrave({ ...job, plain: true, also: [{ name: 'Source', view: { kind: 'text', text: source, wrap: true } }] });
};
export default open;
