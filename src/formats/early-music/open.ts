import type { Open } from '../../core/types.ts';
import { engrave, type Job } from '../scores/engine.ts';
import { chant } from './chant.ts';

// Verovio accepts one incipit as @field lines or as a JSON object.
function pae(source: string): Job {
  const fields = new Map<string, string>(); let more = false;
  const add = (key: string, value: unknown) => {
    if (['start', 'end', 'key'].includes(key)) return;   // the name of the piece, and a label in words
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
      if (m[1] === 'start' && fields.has('data')) { more = true; break; }   // the first of several
      add(m[1], m[2]);
    }
  }

  const data = fields.get('data') ?? '', clef = fields.get('clef') ?? '';
  if (!/^[GCF][+-][1-5]$/.test(clef) || !/[A-G]/.test(data))
    throw new Error('The incipit needs a clef and notes.');
  if (/^(?:none|n)$/i.test(fields.get('keysig') ?? '')) fields.delete('keysig');
  const meter = fields.get('timesig'), key = fields.get('keysig');
  if ((meter && !/^(?:c[./]?|[1-9]\d?(?:\/(?:1|2|4|8|16|32|64))?)$/.test(meter)) ||
      (key && !/^[bxnA-G\[\]]{1,24}$/.test(key)))
    throw new Error('Unsupported key or time signature.');
  // Bound work before validation, which itself expands abbreviated figures and measures.
  if (data.length > 2048 || /[!i@:$%]|\d{4}|[',]{5}|\.{4}|=\d{3}/.test(data))
    throw new Error('Long incipits, abbreviations, repeats and signature changes are not supported.');
  return { from: 'pae', data: JSON.stringify(Object.fromEntries(fields)), facts: { Shown: more ? 'The first of several incipits' : undefined } };
}

const open: Open = async (id, { bytes }) => {
  if (bytes.length > (id === 'gabc' ? 1 << 20 : 65536)) throw new Error('This score is too large.');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
  if (source.includes('\0')) throw new Error('Invalid score text.');
  if (id === 'gabc') return chant(source);
  return engrave({ ...pae(source), plain: true, also: [{ name: 'Source', view: { kind: 'text', text: source, wrap: true } }] });
};
export default open;
