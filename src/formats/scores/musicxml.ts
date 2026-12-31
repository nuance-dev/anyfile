import { Xml, type Zip } from '../../core/bytes.ts';
import type { Opened } from '../../core/types.ts';
import { engrave, type Facts, type Head } from './engine.ts';
import { credits } from './score.ts';

export async function mxl(z: Zip): Promise<Opened> {
  let at = ''; if (z.has('META-INF/container.xml')) for (const r of Xml.parse(await z.text('META-INF/container.xml')).all('rootfile')) { const p = r.attr['full-path']; if (p && z.has(p) && /xml/i.test(r.attr['media-type'] ?? 'xml')) { at = p; break; } }
  at ||= z.list().find(e => !e.dir && !e.path.startsWith('META-INF') && /\.(musicxml|xml)$/i.test(e.path))?.path ?? ''; if (!at) throw new Error('There is no score in this file.'); return musicxml(await z.text(at));
}

const pick = (s: string, t: string) => { const m = new RegExp(`<${t}(?:\\s[^>]*)?>([^<]*)<`).exec(s); return m ? Xml.parse(m[1]).text.trim() : ''; };
export async function musicxml(s: string): Promise<Opened> {
  s = s.replace(/^\ufeff/, ''); if (!/<score-(partwise|timewise)[\s>]/.test(s)) throw new Error('This is not a score.'); s = s.replace(/(<(?:duration|divisions)>)\s*\d{8,}\s*(?=<)/g, (_, t: string) => `${t}1`);
  let staves = 0; const parts = s.match(/<part\s/g)?.length ?? 1; staves = parts; for (const m of s.matchAll(/<staves>(\d+)</g)) if (staves < 80) staves += Math.min(4, +m[1]) - 1;
  // Read the header only. Creator attributes may use either XML quote style.
  const prefix = s.slice(0, 256 * 1024), end = prefix.indexOf('<part-list');
  const header = Xml.parse(end < 0 ? prefix : prefix.slice(0, end));
  const creators = header.nodes[0]?.one('identification')?.of('creator') ?? [];
  const creator = (...roles: string[]) => creators.find(c => roles.includes(c.attr.type))?.kids.filter(k => typeof k === 'string').join('').trim() || undefined;
  const a = pick(s, 'work-title'), b = pick(s, 'movement-title'), composer = creator('composer');
  const facts: Facts = { Title: a || b || undefined, Composer: composer, Parts: parts > 1 ? parts : undefined };
  // The page places its own heading; what a program wrote for its own page size would collide.
  let head: Head | undefined;
  if (a || b) { head = { title: a || b, subtitle: a && b && a !== b ? b : undefined, composer, lyricist: creator('lyricist', 'poet') }; s = s.replace(/<credit[\s>][^]*?<\/credit>\s*/g, '').replace(/<defaults[\s>][^]*?<\/defaults>\s*/, ''); s = s.replace(/<part-list[\s>]/, m => credits(head!) + m); }
  return engrave({ data: s.replace(/<\?xml[^>]*\?>/, '<?xml version="1.0" encoding="UTF-8"?>'), from: 'xml', head, staves, facts });
}
