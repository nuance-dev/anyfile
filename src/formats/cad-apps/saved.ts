// Buildings and scenes that only their own program can rebuild: the picture it saved, and what the file says about itself.
import type { Input, Opened } from '../../core/types.ts';
import { ascii } from '../../core/bytes.ts';
import { cfb, isCfb } from './cfb.ts';
import { blank, dib, pictures, preview, sizeOf } from './see.ts';

const wide = new TextDecoder('utf-16le');
export async function revit(id: string, input: Input): Promise<Opened> {
  const b = input.bytes, no = () => new Error('This is not a Revit file.'); if (!isCfb(b)) throw no(); const c = cfb(b); if (!c.has('BasicFileInfo')) throw no();
  const info = c.read('BasicFileInfo'), t = wide.decode(info.subarray(0, info.length & ~1)) + '\n' + wide.decode(info.subarray(1, 1 + (info.length - 1 & ~1))), year = /Format:\s*(\d{4})/.exec(t)?.[1] ?? /Revit[^\r\n]{0,30}?(20\d\d)/.exec(t)?.[1] ?? /\b(20[12]\d)\b/.exec(t)?.[1];
  const atom = c.has('PartAtom') ? new TextDecoder().decode(c.read('PartAtom')) : '', kind = /<category>\s*<term>([^<]{2,60})<\/term>\s*<scheme>adsk:revit:grouping/.exec(atom)?.[1], types = /<A:family[^>]*>[\s\S]*?<variationCount>(\d+)</.exec(atom)?.[1];
  const facts = { 'Saved with': year && `Revit ${year}`, Category: kind, Types: types ? +types : undefined }, p = c.has('RevitPreview4.0') ? pictures(c.read('RevitPreview4.0'))[0] : undefined;
  if (!p) throw new Error(`This Revit ${id === 'rfa' ? 'family' : 'model'} has no saved preview, and only Revit can draw it.`);
  if (await blank(p)) return { view: { kind: 'cards', cards: [{ title: input.name.replace(/\.\w+$/, ''), lines: [...Object.entries(facts).filter(f => f[1] !== undefined).map(([k, x]): [string, string] => [k, String(x)]), ['Preview', 'Empty when it was saved. Only Revit can draw the rest.']] }] }, facts };
  return preview(p, facts);
}
export function vectorworks(input: Input): Opened {
  const b = input.bytes, v = /(?:VW\d+\.[\d.]+\s)?VW(\d+)\.\d+\.\d+/.exec(ascii(b, 0, 64))?.[1]; if (!v) throw new Error('This is not a Vectorworks file.'); const p = pictures(b).find(g => Math.min(...sizeOf(g)) > 256); if (!p) throw new Error('This Vectorworks file has no saved preview.');
  return preview(p, { 'Saved with': `Vectorworks ${+v >= 13 ? 1995 + +v : v}` });
}
export function ironcad(input: Input): Opened {
  if (!isCfb(input.bytes)) throw new Error('This is not an IronCAD scene.'); const c = cfb(input.bytes); if (!c.has('Preview') || !c.has('Brep Data')) throw new Error('This is not an IronCAD scene.'); const g = dib(c.read('Preview'), 14); if (!g) throw new Error('This IronCAD scene has no saved preview.'); return preview(g);
}
/** An ArchiCAD object is a small program: its picture is shown, its scripts can be read. Section names are stored back to front. */
export function gsm(input: Input): Opened {
  const b = input.bytes; if (!/^MYSG/.test(ascii(b, 40, 4))) throw new Error('This is not an ArchiCAD object.'); const v = new DataView(b.buffer, b.byteOffset, b.length), also: NonNullable<Opened['also']> = [], names: Record<string, string> = { CSD3: '3D script', CSD2: '2D script', CSLV: 'Rules', CSRP: 'Properties' };
  for (let p = 120; p + 16 <= b.length && /^[A-Z0-9]{4}$/.test(ascii(b, p, 4)); p += 16) { const name = names[ascii(b, p, 4)], at = v.getUint32(p + 4, true), n = v.getUint32(p + 8, true); if (!name || at + n > b.length) continue; let from = at; while (from < at + 40 && !(b[from] === 0xef && b[from + 1] === 0xbb)) from++; if (from === at + 40) continue; const t = new TextDecoder().decode(b.subarray(from, at + n)).replace(/\0[\s\S]*$/, '').trim(); if (t.length > 4) also.push({ name, view: { kind: 'text', text: t } }); }
  const p = pictures(b)[0]; if (p) return { ...preview(p), also: also.length ? also : undefined }; if (also.length) return { view: also[0].view, also: also.slice(1), facts: { Shown: 'Scripts only, there is no saved preview' } }; throw new Error('This ArchiCAD object has no saved preview.');
}
/** Creo keeps its shape in a form nobody else reads well. What it saved is a small picture. */
export function creo(input: Input): Opened { const p = pictures(input.bytes)[0]; if (!p) throw new Error('This Creo file holds no saved preview.'); return preview(p); }
