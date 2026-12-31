// Fritzing sketches and parts. Its drawings are SVG files inside the package.
import type { Bytes, Input, Opened, View } from '../../core/types.ts';
import { decodeText, Xml, type Zip } from '../../core/bytes.ts';
import { unzip } from './io.ts';
import { f, type Pt } from './ink.ts';

type Boards = (View & { kind: 'boards' })['boards'];
interface Art { w: number; h: number; url: string }
const INCH: Record<string, number> = { in: 1, mm: 1 / 25.4, cm: 1 / 2.54, pt: 1 / 72, pc: 1 / 6, px: 1 / 90, '': 1 / 90 };
/** A drawing with its size in inches, wrapped as a picture so that nothing in it can reach out. */
function art(b: Bytes | string): Art | null {
  let t = typeof b === 'string' ? b : decodeText(b); const i = t.indexOf('<svg'); if (i < 0) return null; const root = Xml.parse(t.slice(i, t.indexOf('>', i) + 1)).nodes[0]; if (!root) return null; const box = (root.attr.viewBox ?? '').split(/[\s,]+/).map(Number), len = (v: string | undefined) => { const m = /^\s*([\d.]+)\s*([a-z]*)/i.exec(v ?? ''); return m && INCH[m[2].toLowerCase()] ? +m[1] * INCH[m[2].toLowerCase()] : 0; }, w = len(root.attr.width) || (box[2] || 0) / 72, h = len(root.attr.height) || (box[3] || 0) / 72; if (!(w > 0 && h > 0 && w < 1000 && h < 1000)) return null;
  if (!root.attr.xmlns) t = t.slice(0, i + 4) + ' xmlns="http://www.w3.org/2000/svg"' + t.slice(i + 4); if (/xlink:/.test(t) && !root.attr['xmlns:xlink']) t = t.replace('<svg', '<svg xmlns:xlink="http://www.w3.org/1999/xlink"'); const d = new TextEncoder().encode(t.slice(t.indexOf('<svg'))); let s = ''; for (let k = 0; k < d.length; k += 32768) s += String.fromCharCode(...d.subarray(k, k + 32768)); return { w, h, url: 'data:image/svg+xml;base64,' + btoa(s) };
}
const list = (z: Zip) => [...z.entries.keys()];
const VIEWS = [['breadboard', 'Breadboard', '#ffffff'], ['schematic', 'Schematic', '#ffffff'], ['pcb', 'Circuit board', '#1d5b40']] as const;
const said = (x: Xml | undefined, t: string) => x?.one(t)?.text.replace(/<[^>]*>/g, ' ').replace(/&\w+;/g, ' ').replace(/\s+/g, ' ').trim() || undefined;
const files = async (z: Zip, re: RegExp) => { const out: { name: string; data: Uint8Array }[] = []; for (const n of list(z)) if (re.test(n) && out.length < 600) out.push({ name: n, data: await z.read(n) }); return out; };

export async function fritzingPart({ bytes }: Input): Promise<Opened> {
  const z = unzip(bytes), parts = await files(z, /\.fzp$/i); if (!parts.length) throw new Error('This package has no Fritzing part in it.'); const x = Xml.parse(decodeText(parts[0].data)).find('module'), boards: Boards = []; let at = 0;
  for (const [key, name, back] of VIEWS) {
    const n = list(z).find(q => new RegExp(`^(?:.*/)?svg\\.${key}\\.`, 'i').test(q)), a = n && art(await z.read(n)); if (!a) continue;
    const S = 200, m = Math.max(a.w, a.h) * .06 + .03, w = a.w + 2 * m, h = a.h + 2 * m; boards.push({ name, x: at, y: 0, w: w * S, h: h * S, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(w)} ${f(h)}" width="${f(w * S)}" height="${f(h * S)}"><rect width="${f(w)}" height="${f(h)}" rx="${f(Math.min(w, h) * .04)}" fill="${back}"/><image x="${f(m)}" y="${f(m)}" width="${f(a.w)}" height="${f(a.h)}" href="${a.url}"/></svg>` }); at += w * S + 60;
  }
  if (!boards.length) throw new Error('This part has no drawings in it.'); return { view: { kind: 'boards', background: '#eceded', boards }, facts: { Title: said(x, 'title'), About: said(x, 'description')?.slice(0, 200), Pins: x?.one('connectors')?.of('connector').length || undefined } };
}
const n = (x: Xml | undefined, k: string) => parseFloat(x?.attr[k] ?? '') || 0;
export async function fritzing({ bytes }: Input): Promise<Opened> {
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b ? unzip(bytes) : null, main = zip && list(zip).find(q => /\.fz$/i.test(q)); if (zip && !main) throw new Error('This package has no Fritzing sketch in it.');
  const doc = Xml.parse(decodeText(zip ? await zip.read(main!) : bytes)).find('module'), items = doc?.one('instances')?.of('instance'); if (!items?.length) throw new Error('This sketch is empty.');
  const pics = new Map<string, Map<string, Art>>(); if (zip) for (const p of await files(zip, /\.fzp$/i)) {
    const x = Xml.parse(decodeText(p.data)).find('module'), id = x?.attr.moduleId; if (!id) continue; const m = new Map<string, Art>(); for (const [key] of VIEWS) { const want = x!.one('views')?.one(key + 'View')?.one('layers')?.attr.image?.split('/').pop(), nm = want && list(zip).find(q => q.endsWith(`svg.${key}.${want}`)), a = nm && art(await zip.read(nm)); if (a) m.set(key, a); } pics.set(id, m);
  }
  const missing = new Map<string, number>(); let wires = 0, parts = 0; const boards: { name: string; svg: string; w: number; h: number }[] = [];
  for (const [key, name, back] of VIEWS) {
    const out: { z: number; s: string }[] = []; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, solid = 0; const see = (p: Pt) => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); };
    for (const it of items) {
      const v = it.one('views')?.one(key + 'View'), g = v?.one('geometry'); if (!v || !g) continue; const id = it.attr.moduleIdRef ?? '', x = n(g, 'x'), y = n(g, 'y'), t = g.one('transform'), m = t ? [n(t, 'm11'), n(t, 'm12'), n(t, 'm21'), n(t, 'm22'), n(t, 'm31'), n(t, 'm32')] : [1, 0, 0, 1, 0, 0], go = (a: number, b: number): Pt => [m[0] * a + m[2] * b + m[4] + x, m[1] * a + m[3] * b + m[5] + y];
      if (/^Wire/.test(id)) {
        const e = v.one('wireExtras'); if (!e) continue; const a: Pt = [x + n(g, 'x1'), y + n(g, 'y1')], b: Pt = [x + n(g, 'x2'), y + n(g, 'y2')], bz = e.one('bezier'), c0 = bz?.one('cp0'), c1 = bz?.one('cp1'), w = (n(e, 'mils') || 22) * .09, col = /^#[\da-f]{3,8}$/i.test(e.attr.color ?? '') ? e.attr.color : '#418dd9', d = `M${f(a[0])} ${f(a[1])}` + (c0 && c1 ? `C${f(x + n(c0, 'x'))} ${f(y + n(c0, 'y'))} ${f(x + n(c1, 'x'))} ${f(y + n(c1, 'y'))} ${f(b[0])} ${f(b[1])}` : `L${f(b[0])} ${f(b[1])}`);
        see(a); see(b); if (key === 'breadboard') wires++; out.push({ z: n(g, 'z'), s: (key === 'breadboard' ? `<path d="${d}" stroke="#00000059" stroke-width="${f(w + 1)}"/>` : '') + `<path d="${d}" stroke="${col}" stroke-width="${f(w)}"/>` }); continue;
      }
      const own = it.of('property').find(p => p.attr.name === 'shape')?.attr.value, a = pics.get(id)?.get(key) ?? (own?.includes('<svg') && key !== 'schematic' ? art(own) : null); if (!a) { if (key === 'breadboard' && !/LogoImage|Ruler|PCBModule/i.test(id)) { const k = it.one('title')?.text.trim() || id; missing.set(k, (missing.get(k) ?? 0) + 1); } continue; }
      solid++; if (key === 'breadboard') parts++; const w = a.w * 90, h = a.h * 90; for (const [p, q] of [[0, 0], [w, 0], [w, h], [0, h]]) see(go(p, q)); out.push({ z: n(g, 'z'), s: `<image width="${f(w)}" height="${f(h)}" href="${a.url}" transform="matrix(${m.slice(0, 4).map(f).join(' ')} ${f(m[4] + x)} ${f(m[5] + y)})"/>` });
    }
    if (!solid || !(x1 > x0) || !(y1 > y0)) continue; const pad = 18, w = x1 - x0 + 2 * pad, h = y1 - y0 + 2 * pad; if (!(w < 1e6 && h < 1e6)) continue; out.sort((p, q) => p.z - q.z); boards.push({ name, w: w * 2, h: h * 2, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(x0 - pad)} ${f(y0 - pad)} ${f(w)} ${f(h)}" width="${f(w * 2)}" height="${f(h * 2)}"><rect x="${f(x0 - pad)}" y="${f(y0 - pad)}" width="${f(w)}" height="${f(h)}" fill="${back}"/><g fill="none" stroke-linecap="round">${out.map(o => o.s).join('')}</g></svg>` });
  }
  const gone = [...missing.keys()]; if (!boards.length) throw new Error('Every part of this sketch is drawn in Fritzing itself, not in this file.');
  const also = boards.slice(1).map(b => ({ name: b.name, view: { kind: 'boards' as const, background: '#ffffff', boards: [{ ...b, name: undefined, x: 0, y: 0 }] } }));
  return { view: { kind: 'boards', background: '#ffffff', boards: [{ ...boards[0], name: undefined, x: 0, y: 0 }] }, also, facts: { Parts: parts || undefined, Wires: wires || undefined, 'Not in the file': gone.length ? gone.slice(0, 6).join(', ') + (gone.length > 6 ? ` and ${gone.length - 6} more` : '') : undefined } };
}
