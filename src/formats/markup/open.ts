import { gunzipSync } from 'fflate';
import type { Input, Open, Opened } from '../../core/types.ts';
type Reader = (id: string, input: Input) => Promise<Opened> | Opened;
const md = () => import('./md.ts');
const manual = () => import('./manual.ts'), wiki = () => import('./wiki.ts'), xml = () => import('./xml.ts'), roff = () => import('./roff.ts'), play = () => import('./play.ts');
const READ: Record<string, () => Promise<{ default: Reader }>> = {
  md, mdx: md, markdeep: md, rst: () => import('./rst.ts'), asciidoc: () => import('./adoc.ts'), djot: () => import('./adoc.ts'), org: () => import('./org.ts'),
  creole: wiki, dokuwiki: wiki, jira: wiki, moin: wiki, twiki: wiki, t2t: wiki, bbcode: wiki, mediawiki: wiki, 'mediawiki-export': wiki, gemtext: wiki, gophermap: wiki, textile: wiki,
  man: roff, mdoc: roff, ms: roff,
  pod: manual, rdoc: manual, texinfo: manual, info: manual, vimhelp: manual, amigaguide: manual,
  docbook: xml, dita: xml, ditamap: xml, opml: xml, jats: xml, tei: xml,
  fountain: play, fdx: play, celtx: play, highland: play, fadein: play, osf: play, trelby: play,
  chm: () => import('./help.ts'), winhelp: () => import('./help.ts'),
};
const read: Open = async (id, input) => {
  const r = READ[id]; if (!r) throw new Error('unknown'); if (id === 'man' && input.bytes[0] === 0x1f && input.bytes[1] === 0x8b) { input = { ...input, name: input.name.replace(/\.gz$/i, ''), bytes: gunzipSync(input.bytes) }; if (/^\.Dd\s/m.test(new TextDecoder().decode(input.bytes))) id = 'mdoc'; }
  return (await r()).default(id, input);
};
// Our own messages start with a capital; anything else comes from deep inside a reader.
const open: Open = async (id, input) => { try { return await read(id, input); } catch (e) { const m = e instanceof Error && e.constructor === Error ? e.message : ''; throw new Error(/^[A-Z]/.test(m) ? m : 'This file is damaged'); } };
export default open;
