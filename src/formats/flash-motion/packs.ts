import type { Bytes, Opened } from '../../core/types.ts';
import { ascii, decodeText, Xml, Zip } from '../../core/bytes.ts';
import { show } from './swf.ts';
/** A library of Flash parts: a movie of symbols, and a list of the classes in it. */
export async function swc(b: Bytes): Promise<Opened> {
  const z = new Zip(b); if (!z.has('catalog.xml') || !z.has('library.swf')) throw new Error('This is not a Flash component'); const cat = Xml.parse(await z.text('catalog.xml')), names = cat.all('script').flatMap(s => s.of('def').map(d => (d.attr.id ?? '').replace(':', '.'))).filter(Boolean).sort(), files = { name: 'Files', view: { kind: 'files' as const, entries: z.list() } }, v = cat.one('swc')?.of('versions')[0]?.nodes[0], parts = cat.all('component').length;
  const list = { name: 'Classes', view: { kind: 'table' as const, sheets: [{ name: 'Classes', header: true, rows: [['Class', 'Package'], ...names.map(n => [n.slice(n.lastIndexOf('.') + 1), n.slice(0, Math.max(0, n.lastIndexOf('.')))])] }] } }, facts = { Classes: names.length, Components: parts || undefined, 'Made with': v ? `${v.tag.replace(/^flex$/, 'Flex')} ${v.attr.version ?? ''}`.trim() : undefined };
  const read = (p: string) => z.read(p); try { const o = await show(await z.read('library.swf'), true); if (o.view.kind === 'boards' && o.view.boards.length) return { view: o.view, facts, also: [...(names.length ? [list] : []), files], read }; } catch { /* only code inside */ }
  return names.length ? { view: list.view, facts, also: [files], read } : { view: files.view, facts, read };
}
/** Silverlight: the pages of the app sit as plain XAML inside its libraries. */
export async function xap(b: Bytes): Promise<Opened> {
  const z = new Zip(b), man = z.list().find(e => /^appmanifest\.xaml$/i.test(e.path)); if (!man) throw new Error('This is not a Silverlight app'); const x = Xml.parse(await z.text(man.path)).find('Deployment'), made = new Map<string, Bytes>(), entries: { path: string; size?: number; date?: number }[] = z.list(); let left = 64e6;
  for (const e of z.list()) if (/\.dll$/i.test(e.path) && e.size < 2e7 && (left -= e.size) > 0) { const d = await z.read(e.path).catch(() => null); if (!d) continue; for (const s of pages(d)) { const n = /x:Class="([\w.]{1,120})"/.exec(s)?.[1] ?? `Page ${made.size + 1}`, path = `Pages/${n}.xaml`; if (!made.has(path) && made.size < 500) { const data = new TextEncoder().encode(s); made.set(path, data); entries.push({ path, size: data.length }); } } }
  const props = z.list().find(e => /WMAppManifest\.xml$/i.test(e.path)), app = props ? Xml.parse(await z.text(props.path).catch(() => '')).find('App') : undefined;
  return { view: { kind: 'files', entries }, facts: { App: app?.attr.Title || undefined, Version: app?.attr.Version || undefined, Runs: x?.attr.EntryPointAssembly, 'Silverlight version': x?.attr.RuntimeVersion, Parts: x?.all('AssemblyPart').length || undefined, Pages: made.size || undefined }, read: p => made.get(p) ?? z.read(p) };
}
function pages(d: Bytes): string[] {
  const s = ascii(d), out: string[] = []; let i = 0; while (out.length < 200 && (i = s.indexOf('schemas.microsoft.com/winfx/2006/xaml', i)) >= 0) { const from = s.lastIndexOf('<', i), tag = /^<([\w:.]{1,60})\s/.exec(s.slice(from, from + 80))?.[1]; if (from < 0 || i - from > 6000 || !tag) { i += 30; continue; } const end = s.indexOf(`</${tag}>`, i); if (end < 0 || end - from > 5e6) { i += 30; continue; } out.push(decodeText(d.subarray(from, end + tag.length + 3))); i = end; } return out;
}
