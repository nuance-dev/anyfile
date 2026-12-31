// Whole icon sets in one file: Iconify, IcoMoon, IconJar. Shown as sheets of icons with their names.
import { Zip, ascii, decodeText, esc, inflate } from '../../core/bytes.ts';
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { dataUrl, n } from './draw.ts';
import { svg } from './svg.ts';

export interface Icon { name: string; group?: string; draw(id: string): Promise<{ body: string; box: number[] } | null> | { body: string; box: number[] } | null }
const COLS = 10, ROWS = 7, CELL = 120, TOP = 84, SIDE = 48, SIZE = 44;
/** Ids inside one icon must not meet the ids of its neighbours. */
export const apart = (s: string, id: string) => s.replace(/(\sid\s*=\s*["'])|(url\(\s*["']?#)|(href\s*=\s*["']#)/g, m => `${m}${id}-`);
const clip = (s: string) => s.length > 17 ? `${s.slice(0, 16)}…` : s;

export function sheets(title: string, icons: Icon[], facts: Opened['facts']): Opened {
  if (!icons.length) throw new Error('no icons'); const groups = [...new Set(icons.map(i => i.group ?? ''))], parts: { title: string; icons: Icon[]; from: number; all: number }[] = [];
  for (const g of groups) { const l = icons.filter(i => (i.group ?? '') === g); for (let i = 0; i < l.length; i += COLS * ROWS) parts.push({ title: g && g !== title ? groups.length > 1 || !title ? `${title} ${g}`.trim() : title : title, icons: l.slice(i, i + COLS * ROWS), from: i, all: l.length }); }
  const W = SIDE * 2 + CELL * COLS, full = (p: typeof parts[0]) => TOP + 20 + Math.ceil((p.all > COLS * ROWS ? COLS * ROWS : p.icons.length) / COLS) * (CELL - 8) + 20;
  const page = async (i: number): Promise<Page> => {
    const p = parts[i], H = full(p); if (!p) throw new Error('no such sheet'); let s = `<text x="${SIDE + 8}" y="52" font-size="22" font-weight="600" fill="#1d1d1f">${esc(p.title)}</text><text x="${W - SIDE - 8}" y="52" font-size="13" fill="#8e8e93" text-anchor="end">${p.all > p.icons.length ? `${p.from + 1} to ${p.from + p.icons.length} of ${p.all}` : `${p.all} icons`}</text>`;
    for (let j = 0; j < p.icons.length; j++) {
      const x = SIDE + j % COLS * CELL, y = TOP + Math.floor(j / COLS) * (CELL - 8), d = await Promise.resolve(p.icons[j].draw(`i${j}`)).catch(() => null); if (d) s += `<svg x="${x + (CELL - SIZE) / 2}" y="${y + 14}" width="${SIZE}" height="${SIZE}" viewBox="${d.box.map(n).join(' ')}" color="#1d1d1f">${d.body}</svg>`;
      s += `<text x="${x + CELL / 2}" y="${y + 84}" font-size="10.5" fill="#6e6e73" text-anchor="middle">${esc(clip(p.icons[j].name))}</text>`;
    }
    return { w: W, h: H, svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="-apple-system, system-ui, 'Segoe UI', Roboto, sans-serif">${s}</svg>`, name: p.title };
  };
  return { view: { kind: 'pages', count: parts.length, size: [W, full(parts[0])] }, page, facts: { Icons: icons.length, ...facts } };
}
/** One icon file as something that can stand among others. */
function inner(b: Bytes, id: string) { const d = svg(b), m = /<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/i.exec(d.svg)!, vb = /\sviewBox\s*=\s*["']([^"']+)/i.exec(m[0])?.[1].trim().split(/[\s,]+/).map(Number) ?? [0, 0, d.w, d.h], keep = [...m[0].matchAll(/\s(fill|stroke|stroke-width|stroke-linecap|stroke-linejoin|fill-rule|style|color)\s*=\s*("[^"]*"|'[^']*')/g)].map(x => x[0]).join(''), last = d.svg.lastIndexOf('</svg>'); return { body: apart(`<g${keep}>${last > 0 ? d.svg.slice(m[0].length, last) : ''}</g>`, id), box: vb }; }

type J = Record<string, any>;
export function iconify(text: string): Opened {
  const j = JSON.parse(text) as J, of = j.icons as Record<string, J>, info = j.info ?? {}; if (!of || typeof of !== 'object') throw new Error('no icons');
  const safe = (s: string, id: string) => apart(s.replace(/<script\b[\s\S]*?(<\/script\s*>|\/>)/gi, '').replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, ''), id), icons: Icon[] = Object.entries(of).filter(([, v]) => typeof v?.body === 'string' && !v.hidden).map(([name, v]) => ({ name, draw: id => ({ body: safe(v.body, id), box: [v.left ?? j.left ?? 0, v.top ?? j.top ?? 0, v.width ?? j.width ?? 16, v.height ?? j.height ?? 16] }) }));
  return sheets(String(info.name ?? String(j.prefix ?? '').replace(/(^|-)(\w)/g, (_, a: string, c: string) => (a ? ' ' : '') + c.toUpperCase())), icons, { License: info.license?.title, Author: info.author?.name });
}
export function icomoon(text: string): Opened {
  const j = JSON.parse(text) as J; const list = (Array.isArray(j.icons) ? j.icons : Array.isArray(j.iconSets) ? j.iconSets.flatMap((s: J) => (s.icons ?? []).map((i: J) => ({ icon: i, properties: s.selection?.find((q: J) => q.id === i.id) ?? {} }))) : []) as J[], H = j.height ?? 1024;
  const icons: Icon[] = list.filter(i => Array.isArray((i.icon ?? i).paths)).map(i => { const c = i.icon ?? i, name = String(i.properties?.name ?? c.tags?.[0] ?? '').split(',')[0]; return { name, draw: () => { const w = c.width ?? 1024; return { body: (c.paths as string[]).map((d, k) => { const a = c.attrs?.[k] ?? {}; return `<path d="${esc(d)}" fill="${esc(a.fill ?? 'currentColor')}"${a.opacity !== undefined ? ` opacity="${+a.opacity}"` : ''}${a.stroke ? ` stroke="${esc(a.stroke)}" stroke-width="${+(a.strokeWidth ?? 1)}" stroke-linecap="${esc(a.strokeLinecap ?? 'butt')}" stroke-linejoin="${esc(a.strokeLinejoin ?? 'miter')}"` : ''}/>`; }).join(''), box: [0, 0, Math.max(1, w), H] }; } }; });
  return sheets(String(j.metadata?.name ?? j.preferences?.fontPref?.metadata?.fontFamily ?? 'IcoMoon'), icons, { License: j.metadata?.license });
}
export async function iconjar(b: Bytes): Promise<Opened> {
  const z = new Zip(b), meta = z.list().find(e => /(^|\/)META$/.test(e.path) && !e.path.includes('__MACOSX')); if (!meta) throw new Error('no index'); const root = meta.path.slice(0, -4), raw = await z.read(meta.path), j = JSON.parse(decodeText(raw[0] === 0x1f ? await inflate(raw, 'gzip', 1 << 28) : raw)) as J;
  const all = <T = J>(v: unknown) => Object.values(v ?? {}) as T[], sets = new Map(all(j.sets).map(s => [s.identifier, s])), group = all(j.groups)[0]?.name, lic = all(j.licences ?? j.licenses)[0]?.name;
  const icons: Icon[] = all(j.items).filter(i => i.file && z.has(`${root}icons/${i.file}`)).map(i => ({ name: String(i.name ?? i.file), group: sets.get(i.parent)?.name, draw: async (id: string) => { const d = await z.read(`${root}icons/${i.file}`); if (/\.svgz?$/i.test(i.file) || ascii(d, 0, 200).includes('<svg')) return inner(d, id); if (d[0] !== 0x89 && d[0] !== 0xff && d[0] !== 0x47) return null; return { body: `<image href="${dataUrl(d)}" width="64" height="64"/>`, box: [0, 0, 64, 64] }; } })).sort((a, b) => a.name.localeCompare(b.name));
  return sheets(String(group ?? (sets.size === 1 ? all(j.sets)[0].name : '')), icons, { Sets: sets.size > 1 ? sets.size : undefined, License: lic });
}
