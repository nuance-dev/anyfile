// GeneWeb GW archive format: https://github.com/geneweb/geneweb/wiki/gw
import type { Open } from '../../core/types.ts';
import { family, joined, type Kin, type Person, type Family } from '../planning-life/kin.ts';

const words = (s: string) => s.replaceAll('_', ' ');
const malformed = () => new Error('Invalid GeneWeb family record.');
const tooLarge = () => new Error('GeneWeb tree is too large to draw.');
const date = (s: string) => /^~?(?:\d{1,2}\/){0,2}\d{1,4}$/.test(s) && s !== '0' ? s.replace(/^~/, 'ABT ') : undefined;

const open: Open = (_, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw tooLarge();
  const utf8 = /^encoding: utf-8\r?\n/i.test(new TextDecoder().decode(bytes.subarray(0, 32)));
  const text = new TextDecoder(utf8 ? 'utf-8' : 'latin1', { fatal: true }).decode(bytes);
  if (text.includes('\0')) throw malformed();
  const lines = text.split(/\r?\n/, 50001);
  if (lines.length > 50000) throw tooLarge();

  const tree: Kin = { people: new Map(), families: new Map() };
  const omitted = new Set<string>();
  let count = 0;
  function person(last: string, given: string, fields: string[], sex?: string) {
    if (!last || !given || /^[#+]/.test(last) || /^[#+]/.test(given)) throw malformed();
    if (++count > 8000 || last.length + given.length > 200) throw tooLarge();
    // References may precede definitions. The occurrence number distinguishes namesakes.
    const first = given.replace(/\.0$/, '');
    const unknown = last === '?' || first === '?';
    const id = unknown ? String(count) : last + '\0' + first;
    const name = last === '?' && first === '?' ? 'Unknown' : words(first + ' ' + last);
    const p: Person = tree.people.get(id) ?? { id, name, as: [], of: [] };
    p.sex ??= sex;
    let birth = true;
    for (let i = 0; i < fields.length; i++) {
      const t = fields[i];
      if (/^#(occu|bp|dp|src|bs|ds|pp|ps|rp|rs|image|nick|alias|salias)$/.test(t)) {
        if (!fields[++i]) throw malformed();
        const value = words(fields[i]);
        if (t === '#occu') p.work = value;
        else if (t === '#bp') (p.born ??= {}).place = value;
        else if (t === '#dp') (p.died ??= {}).place = value;
        else omitted.add('additional personal fields');
      } else if (t === '#buri' || t === '#crem') {
        omitted.add('burial details');
        break;
      } else if (/^[~?<>\d]/.test(t)) {
        const d = date(t);
        if (d) {
          if (birth) (p.born ??= {}).date = d;
          else (p.died ??= {}).date = d;
        } else if (t !== '0' && t !== '?') omitted.add('complex dates');
        birth = false;
      } else omitted.add('additional personal fields');
    }
    tree.people.set(id, p);
    return id;
  }

  let current: Family | undefined, surname = '', children = false, skip = '';
  for (const raw of lines) {
    if (raw.length > 16384) throw tooLarge();
    const line = raw.trim();
    if (skip) { if (line === skip) skip = ''; continue; }
    if (!line || line.startsWith('#') || line === 'encoding: utf-8' || line === 'gwplus') continue;
    const a = line.split(/[ \t]+/), tag = a[0];
    if (children) {
      if (line === 'end') { children = false; current = undefined; continue; }
      if (tag !== '-' || !current) throw malformed();
      const sex = a[1] === 'h' ? 'M' : a[1] === 'f' ? 'F' : undefined;
      const i = sex ? 2 : 1, given = a[i];
      // A child's optional surname follows the given name. Otherwise inherit the first parent's.
      const own = a[i + 1] && !/^[#~!?<>\d({\[]/.test(a[i + 1]);
      current.kids.push(person(own ? a[i + 1] : surname, given, a.slice(i + (own ? 2 : 1)), sex));
    } else if (tag === 'fam') {
      const plus = a.findIndex(t => /^\+(?:$|[~?<>\d])/.test(t));
      if (plus < 3) throw malformed();
      surname = a[1];
      let next = plus + 1, married = true;
      while (next < a.length && /^[#-]/.test(a[next])) {
        const t = a[next++];
        if (t === '#mp' || t === '#ms') next++;
        else if (t === '#nm' || t === '#noment' || t === '#eng') married = false;
        else if (t === '-') { if (/^[~?<>\d]/.test(a[next])) next++; }
        else if (t !== '#sep' && !/^-\d/.test(t)) throw malformed();
        omitted.add('union details');
      }
      const who = [person(surname, a[2], a.slice(3, plus), 'M'), person(a[next], a[next + 1], a.slice(next + 2), 'F')];
      const id = String(tree.families.size + 1);
      current = { id, who, kids: [] };
      const when = a[plus].slice(1), wedding = date(when);
      if (married && wedding) current.wed = { date: wedding };
      else if (when && when !== '0') omitted.add('union details');
      tree.families.set(id, current);
    } else if (line === 'beg' && current) {
      children = true;
    } else if (/^(notes|notes-db|page-ext|wizard-note|rel|pevt|fevt)$/.test(tag)) {
      // Free text in notes must never become a new family. Event blocks override inline dates.
      skip = tag === 'rel' ? 'end' : 'end ' + tag;
      if (tag === 'fevt' && current) current.wed = undefined;
      if (tag !== 'fevt') current = undefined;
      omitted.add(tag);
    } else if (/^(src|comm|wit:?|cbp|csrc)$/.test(tag)) omitted.add('family annotations');
    else throw malformed();
  }
  if (children || skip || !tree.families.size) throw malformed();
  return family(joined(tree), { 'Not shown': [...omitted].join(', ') || undefined });
};

export default open;
