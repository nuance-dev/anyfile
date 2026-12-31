import type { Open } from '../../core/types.ts';

const BOX = new Set(['mbox', 'mmdf', 'babyl', 'mbx', 'dbx', 'emlx']), DATES = new Set(['ics', 'vcs', 'jcal', 'xcal', 'hol']), PEOPLE = new Set(['vcf', 'jcard', 'xcard', 'hcard', 'windows-contact', 'ldif', 'dsml', 'mork-contacts', 'abcdp', 'apple-contacts', 'ios-contacts', 'abbu']);
const read: Open = async (id, input) => {
  const b = input.bytes; if (id === 'eml') { const m = await import('./mime.ts'); return m.show(m.parse(b)); }
  const title = input.name.split('/').pop()!.replace(/\.(mbox|mbx|mmdf|dbx|babyl|pst|ost|eml|txt)$/i, '');
  if (BOX.has(id)) return (await import('./boxes.ts'))[id as 'mbox'](id === 'mbox' ? input.far ?? b : b, title);
  if (id === 'pst' || id === 'ost') return (await import('./pst.ts')).pst(input.far ?? b, title);
  if (id === 'msg' || id === 'oft' || id === 'tnef') { const { card, letter } = await import('./mapi.ts'), it = id === 'tnef' ? (await import('./tnef.ts')).tnef(b) : (await import('./msg.ts')).msg(b), c = card(it); if (c) { const files = letter(it).files; return { view: { kind: 'cards', cards: [c] }, facts: files.length ? { Attachments: files.length } : {} }; } return (await import('./mime.ts')).show(letter(it)); }
  if (DATES.has(id)) return (await import('./ical.ts')).calendar(id, b);
  if (PEOPLE.has(id)) return (await import('./people.ts')).people(id, input);
  return (await import('./chats.ts')).chat(id, input);
};
const open: Open = async (id, input) => { try { return await read(id, input); } catch (e) { if (e instanceof TypeError || e instanceof RangeError || e instanceof SyntaxError || !/^[A-Z].*\.$/s.test((e as Error)?.message ?? '')) throw new Error('This file is damaged or is not what its name says.'); throw e; } };
export default open;
