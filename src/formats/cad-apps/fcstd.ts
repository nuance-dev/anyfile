// FreeCAD documents: every object that is switched on, from its saved exact shape, in its own colour and place.
import type { Input, Mesh, Opened } from '../../core/types.ts';
import { ascii, Zip } from '../../core/bytes.ts';
import { ink, joined, solid } from '../cad-solid/occt.ts';
import { preview, type RGB } from './see.ts';
import { member } from './unpack.ts';

type M = number[];
const ONE: M = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], mul = (a: M, b: M): M => { const o: M = []; for (let c = 0; c < 16; c += 4) for (let r = 0; r < 4; r++) o[c + r] = a[r] * b[c] + a[4 + r] * b[c + 1] + a[8 + r] * b[c + 2] + a[12 + r] * b[c + 3]; return o; };
const undo = (m: M): M => { const t = [0, 1, 2].map(i => -(m[i * 4] * m[12] + m[i * 4 + 1] * m[13] + m[i * 4 + 2] * m[14])); return [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, t[0], t[1], t[2], 1]; };
/** The text of one property, from its own tag to the next one. */
const prop = (o: string, name: string) => { const i = o.indexOf(`<Property name="${name}"`); return i < 0 ? '' : o.slice(i, o.indexOf('</Property>', i) + 1 || i + 400); };
const attr = (s: string, a: string) => new RegExp(` ${a}="([^"]*)"`).exec(s)?.[1];
function place(o: string): M {
  const s = prop(o, 'Placement'), v = ['Px', 'Py', 'Pz', 'Q0', 'Q1', 'Q2', 'Q3'].map(k => +(attr(s, k) ?? NaN)); if (!v.every(Number.isFinite)) return ONE; const [px, py, pz, x, y, z, w] = v;
  return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, px, py, pz, 1];
}
const cut = (xml: string, tag: string) => { const out = new Map<string, string>(); for (const p of xml.split(`<${tag} name="`).slice(1)) { const n = p.slice(0, p.indexOf('"')); if (n) out.set(n, p); } return out; };
const rgb = (v: number): RGB => [(v >>> 24) / 255, (v >>> 16 & 255) / 255, (v >>> 8 & 255) / 255];

export async function freecad(input: Input): Promise<Opened> {
  let z: Zip; try { z = new Zip(input.bytes); } catch { throw new Error('This FreeCAD file is damaged.'); } if (!z.entries.has('Document.xml')) throw new Error('This is not a FreeCAD file.');
  const text = async (p: string) => { try { return new TextDecoder().decode(await member(z, p)); } catch { return ''; } }, xml = await text('Document.xml'), look = cut(await text('GuiDocument.xml'), 'ViewProvider'), type = new Map([...xml.matchAll(/<Object type="([^"]{1,80})" name="([^"]{1,200})"/g)].map(m => [m[2], m[1]])), at = xml.indexOf('<ObjectData'), objs = cut(at < 0 ? '' : xml.slice(at), 'Object');
  if (!objs.size) throw new Error('This FreeCAD document is empty.');
  const group = new Map<string, string[]>(), owned = new Set<string>(), used = new Set<string>(); for (const [n, o] of objs) { const g = [...prop(o, 'Group').matchAll(/<Link value="([^"]+)"/g)].map(m => m[1]); if (g.length) { group.set(n, g); g.forEach(x => owned.add(x)); } for (const m of o.matchAll(/<Link (?:value|obj)="([^"]+)"/g)) used.add(m[1]); }
  const on = (n: string) => { const v = look.get(n); return v ? !/value="false"/.test(prop(v, 'Visibility')) : !used.has(n) || owned.has(n); };
  const shapes = new Map<string, Promise<{ meshes: Mesh[]; faces: number } | null>>(), drawn: Mesh[] = []; let lost = 0, parts = 0, faces = 0;
  const paint = async (n: string): Promise<{ color?: RGB; opacity?: number }> => {
    const v = look.get(n); if (!v) return {}; const t = +(attr(prop(v, 'Transparency'), 'value') ?? 0), old = attr(prop(v, 'ShapeColor'), 'value'), file = attr(prop(v, 'ShapeAppearance'), 'file'); let color = old ? rgb(+old) : undefined;
    if (!color && file && z.entries.has(file)) try { const b = await member(z, file, 1e7), d = new DataView(b.buffer, b.byteOffset, b.length), c = d.getUint32(0, true); if (c && b.length >= 28) { const step = (b.length - 4) / c, tally = new Map<number, number>(); if (Number.isInteger(step) && step >= 24) for (let i = 0; i < c; i++) { const x = d.getUint32(8 + i * step, true); tally.set(x, (tally.get(x) ?? 0) + 1); } else tally.set(d.getUint32(8, true), 1); color = rgb([...tally].sort((a, q) => q[1] - a[1])[0][0]); } } catch { /* the usual grey */ }
    return { color, opacity: t > 0 && t <= 100 ? Math.max(.08, 1 - t / 100) : undefined };
  };
  const shape = (n: string) => { let p = shapes.get(n); if (!p) shapes.set(n, p = (async () => { const f = attr(prop(objs.get(n)!, 'Shape'), 'file'); if (!f || !z.entries.get(f)?.size) return null; const s = await solid('Brep', await member(z, f)); if (!s.faces) return null; const c = await paint(n), l = joined(s.parts.map(p => p.lines)); return { faces: s.faces, meshes: [...s.parts.map(p => ({ ...p.mesh, ...(c.color && { color: c.color, colors: undefined }), opacity: c.opacity })), ...(l.length ? [ink(l)] : [])] }; })().catch(e => { if (!(e instanceof Error && /^There is no/.test(e.message))) lost++; return null; })); return p; };
  const draw = async (n: string, m: M, bare: boolean, deep: number): Promise<void> => {
    const o = objs.get(n), t = type.get(n) ?? ''; if (!o || deep > 24 || drawn.length > 4e4) return; const own = place(o);
    if (t === 'App::Link' || t === 'App::LinkElement') { const p = prop(o, 'LinkedObject'), to = p.slice(p.search(/<X?Link /)), name = attr(to, 'name') ?? attr(to, 'value'); if (attr(to, 'file') || !name || !objs.has(name) || +(attr(prop(o, 'ElementCount'), 'value') ?? 0) > 0) { lost++; return; } return draw(name, mul(m, own), !/value="true"/.test(prop(o, 'LinkTransform')), deep + 1); }
    const holds = /^(App::Part|Assembly::|App::DocumentObjectGroup)/.test(t); if (holds) { const w = bare || t.startsWith('App::DocumentObjectGroup') ? m : mul(m, own); for (const c of group.get(n) ?? []) if (on(c)) await draw(c, w, false, deep + 1); return; }
    if (/^(Sketcher|App|TechDraw|Spreadsheet)::/.test(t) && !/^App::\w+Python$/.test(t)) return; if (/^(Mesh|Points|Fem)::/.test(t)) { lost++; return; }
    const s = await shape(n); if (s) { const w = bare ? mul(m, undo(own)) : m, label = attr(prop(o, 'Label'), 'value'); parts++; faces += s.faces; for (const x of s.meshes) drawn.push({ ...x, matrix: x.matrix ? mul(w, x.matrix) : w, name: label }); }
    if (t !== 'PartDesign::Body') for (const c of group.get(n) ?? []) if (on(c)) await draw(c, m, false, deep + 1);
  };
  for (const n of objs.keys()) if (!owned.has(n) && on(n)) await draw(n, ONE, false, 0);
  const version = /ProgramVersion="(\d+\.\d+)/.exec(xml)?.[1], facts = { 'Saved with': version && `FreeCAD ${version}` };
  if (drawn.length) return { view: { kind: 'mesh', meshes: drawn, up: 'z' }, facts: { Parts: parts, Faces: faces, 'Parts not drawn': lost || undefined, ...facts } };
  if (z.entries.has('thumbnails/Thumbnail.png')) { const p = await member(z, 'thumbnails/Thumbnail.png').catch(() => null); if (p && ascii(p, 1, 3) === 'PNG') return preview(p, facts); }
  throw new Error('This FreeCAD document has no solid shape to show.');
}
