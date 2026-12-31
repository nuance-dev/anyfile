import type { Open } from '../../core/types.ts';
import { screenplayPages, type ScreenplayBit } from '../markup/play.ts';

function fail(): never { throw new Error('Invalid or oversized ScreenJSON screenplay'); }
function list(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) fail();
  return value;
}
function object(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
  return value as Record<string, unknown>;
}
function field(value: unknown, max = 120) {
  if (typeof value !== 'string' || value.length > max || !value.trim()) fail();
  return value.trim().replace(/\r\n?/g, '\n');
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) fail();
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const root = object(JSON.parse(source)), doc = object(root.document), cover = object(doc.cover);
  const lang = field(root.lang, 64), scenes = list(doc.scenes, 2000);
  if (!scenes.length || !/^\d+\.\d+\.\d+$/.test(field(root.version))) fail();
  if (root.encrypt) throw new Error('Encrypted ScreenJSON scripts are not supported');

  const local = (value: unknown, max = 10000) => {
    const map = object(value);
    return field(map[lang] ?? map[lang.split('-')[0]] ?? Object.values(map)[0], max);
  };
  const title = local(cover.title, 255).replace(/\n/g, ' '), authors = new Map<string, string>(), cast = new Map<string, string>();
  for (const item of list(root.authors, 500)) {
    const a = object(item);
    authors.set(field(a.id), field(a.given, 50) + ' ' + field(a.family, 50));
  }
  for (const item of list(root.characters ?? [], 5000)) {
    const c = object(item);
    cast.set(field(c.id), field(c.name, 80));
  }
  const by = list(cover.authors, 500).map(id => authors.get(field(id))).filter(Boolean).join(', ').replace(/\n/g, ' ');
  if (by.length > 600) fail();
  const front = [title, ...(by ? ['', 'written by', '', by] : [])].map(t => ({ a: 'c' as const, r: [{ t, s: 0 }] }));
  const bits: ScreenplayBit[] = [];
  let remaining = 30000, chars = 0, breaks = 0, skipped = 0, unresolved = 0, dialogue = 0;
  function add(k: ScreenplayBit['k'], t: string) {
    // Bound expansion from repeated references, plus explicit line breaks before pagination.
    chars += t.length;
    breaks += t.split('\n').length - 1;
    if (chars > 1000000 || breaks > 10000) fail();
    const bit: ScreenplayBit = { k, r: [{ t, s: 0 }] };
    bits.push(bit);
    return bit;
  }

  for (const item of scenes) {
    const scene = object(item), h = object(scene.heading), body = list(scene.body, remaining);
    remaining -= body.length;
    const mods = list(h.mods ?? [], 32).map(m => field(m, 40));
    const slug = [field(h.context, 7) + '. ' + field(h.setting, 200), field(h.time, 40), ...mods];
    const heading = add('scene', slug.join(' - ').toUpperCase());
    if (typeof h.no === 'number' && Number.isSafeInteger(h.no) && h.no > 0) heading.no = String(h.no);

    let cue: ScreenplayBit | undefined, speaker: string | undefined, spoken = false;
    for (const entry of body) {
      const e = object(entry);
      if (e.omit || e.encrypt) { skipped++; cue = undefined; continue; }
      // A dialogue can reference a character directly or follow a separate cue and directions.
      if (e.type === 'character' || e.type === 'dialogue') {
        const id = e.character === undefined ? undefined : field(e.character);
        const marker = e.type === 'dialogue' && e.origin ? '(' + field(e.origin, 10) + ')' : '';
        if (e.type === 'character' || !cue || (id && id !== speaker) || (spoken && marker && !cue.r[0].t.endsWith(marker))) {
          speaker = id;
          spoken = false;
          const name = e.type === 'character' && e.display ? field(e.display) : id && cast.get(id);
          if (!name) unresolved++;
          cue = add('character', name ? name.toUpperCase().replace(/\n/g, ' ') : '[UNKNOWN SPEAKER]');
        }
        if (e.type === 'character') continue;
        if (marker && !cue.r[0].t.endsWith(marker)) cue.r[0].t += ' ' + marker.replace(/\n/g, ' ');
        if (e.dual === true) cue.dual = true;
        add('dialogue', local(e.text));
        spoken = true;
        dialogue++;
      } else if (e.type === 'parenthetical') {
        const t = local(e.text);
        add('paren', t.startsWith('(') && t.endsWith(')') ? t : '(' + t + ')');
      } else {
        cue = undefined;
        if (e.type === 'shot' || e.type === 'transition') add(e.type, local(e.text).toUpperCase());
        else if (e.type === 'action' || e.type === 'general') add('action', local(e.text));
        else skipped++;
      }
    }
  }
  const pages = screenplayPages({ bits, front });
  return {
    view: { kind: 'pages', pages },
    facts: { Title: title, Author: by || undefined, Scenes: scenes.length, 'Dialogue blocks': dialogue,
      'Elements skipped': skipped || undefined, 'Unresolved cues': unresolved || undefined,
      Layout: doc.layout ? 'Standard screenplay layout in place of custom styles' : undefined },
    also: [{ name: 'Source', view: { kind: 'text', text: source, lang: 'json', wrap: true } }],
  };
};
export default open;
