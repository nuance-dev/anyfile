// BCF: remarks about a building, each with the view it was made from.
import type { Bitmap, Input, Opened, View } from '../../core/types.ts';
import { Reader, Xml, Zip } from '../../core/bytes.ts';

const day = (s: string) => { const d = new Date(s); return Number.isNaN(+d) ? s : d.toISOString().slice(0, 10); };
export async function issues(input: Input): Promise<Opened> {
  const z = new Zip(input.bytes), cards: (Extract<View, { kind: 'cards' }>['cards'][number] & { at: number })[] = [], marks = z.list().filter(e => /(^|\/)markup\.bcf$/i.test(e.path)); let talk = 0;
  for (const e of marks.slice(0, 2000)) {
    const dir = e.path.replace(/[^/]*$/, ''); let x: Xml; try { x = Xml.parse(await z.text(e.path)); } catch { continue; } const t = x.find('Topic'); if (!t) continue; const get = (n: string) => t.one(n)?.text.trim() ?? '', lines: [string, string][] = [], add = (k: string, v: string | undefined) => { if (v) lines.push([k, v]); };
    add('Status', t.attr.TopicStatus ?? get('TopicStatus')); add('Type', t.attr.TopicType ?? get('TopicType')); add('Priority', get('Priority')); add('Assigned to', get('AssignedTo')); add('Due', get('DueDate') && day(get('DueDate'))); add('Stage', get('Stage')); add('Labels', [...t.of('Labels'), ...t.of('Label')].flatMap(l => l.one('Label') ? l.of('Label') : [l]).map(l => l.text.trim()).filter(Boolean).join(', ')); add('By', get('CreationAuthor')); add('Made', get('CreationDate') && day(get('CreationDate'))); add('About', get('Description'));
    // Comments sat beside the topic until version 3, and inside it since.
    const said = x.all('Comment').filter(c => c.nodes.length).map(c => ({ who: c.one('Author')?.text.trim() ?? '', when: c.one('Date')?.text.trim() ?? '', what: c.one('Comment')?.text.trim() ?? '' })).filter(c => c.what).sort((a, b) => a.when.localeCompare(b.when)); talk += said.length; for (const c of said) lines.push([[c.who.replace(/@.*/, ''), c.when && day(c.when)].filter(Boolean).join(', ') || 'Comment', c.what]);
    const shots = [...x.all('Snapshot').map(s => s.text.trim()), 'snapshot.png', 'snapshot.jpg'], path = shots.map(s => dir + s).find(p => z.has(p)) ?? z.list().find(f => f.path.startsWith(dir) && /\.(png|jpe?g)$/i.test(f.path))?.path; let image: Bitmap | undefined;
    if (path) try { const b = await z.read(path); image = { ...measured(b), blob: { type: b[0] === 0x89 ? 'image/png' : 'image/jpeg', data: b } }; } catch { /* a remark without its picture */ }
    cards.push({ title: get('Title') || 'Untitled', lines, image, at: +new Date(get('CreationDate')) || 0 });
  }
  if (!cards.length) throw new Error('There are no issues in this file.'); cards.sort((a, b) => a.at - b.at); const p = z.list().find(e => /(^|\/)project\.bcfp$/i.test(e.path)), project = p ? Xml.parse(await z.text(p.path)).find('Name')?.text.trim() : '';
  const open = cards.filter(c => !/closed|resolved|done/i.test(c.lines.find(l => l[0] === 'Status')?.[1] ?? '')).length; return { view: { kind: 'cards', cards: cards.map(({ at: _, ...c }) => c) }, facts: { Project: project || undefined, Issues: cards.length, Open: open < cards.length ? open : undefined, Comments: talk || undefined } };
}
/** Width and height of a PNG or JPEG. */
export function measured(b: Uint8Array): { w: number; h: number } {
  try { const r = new Reader(b, false); if (b[0] === 0x89) { r.seek(16); return { w: r.u32(), h: r.u32() }; } r.seek(2); while (r.left > 9) { if (r.u8() !== 0xff) continue; const m = r.u8(); if (m === 0xff || m === 0) continue; const n = r.u16(); if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { r.skip(1); const h = r.u16(); return { w: r.u16(), h }; } r.skip(n - 2); } } catch { /* unknown */ } return { w: 0, h: 0 };
}
