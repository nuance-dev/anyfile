// How a package introduces itself: one card, and its files a tap away.
import type { Bitmap, Bytes, Opened, View } from '../../core/types.ts';
import { decodeText, size, Xml } from '../../core/bytes.ts';
import { bplist } from '../sketch-xd/plist.ts';
import { imageOf } from './icons.ts';
import { b64 } from './dmg.ts';
import type { Vol } from './vol.ts';

type Line = [string, string | number | undefined | null | false];
export const files = (v: Vol): View => ({ kind: 'files', entries: v.entries() });
export const text = (t: string, lang?: string, wrap = false): View => ({ kind: 'text', text: t, ...(lang ? { lang } : {}), wrap });
export interface Told { title: string; lines: Line[]; icon?: Bitmap; vol?: Vol; also?: { name: string; view: View }[]; facts?: Opened['facts'] }
export function tell(t: Told): Opened {
  /* A long description would push everything else off the card. */
  const short = (s: string) => { if (s.length < 700) return s; const c = s.slice(0, 640), e = Math.max(c.lastIndexOf('. '), c.lastIndexOf('.\n'), c.lastIndexOf('\n\n')); return e > 200 ? c.slice(0, e + 1).trim() : `${c.slice(0, c.lastIndexOf(' '))}…`; };
  const lines = t.lines.filter(l => l[1] !== undefined && l[1] !== null && l[1] !== false && String(l[1]).trim() !== '').map(([k, v]) => [k, k ? String(v).trim() : short(String(v).trim())] as [string, string]);
  return { view: { kind: 'cards', cards: [{ title: t.title.trim() || 'Untitled', lines, ...(t.icon ? { image: t.icon } : {}) }] }, facts: { ...(t.vol ? { Files: t.vol.count || undefined } : {}), ...t.facts }, also: [...(t.vol ? [{ name: 'Files', view: files(t.vol) }] : []), ...(t.also ?? [])].slice(0, 3), ...(t.vol ? { read: (p: string) => t.vol!.read(p) } : {}) };
}
export const bytes = (n: number | string | undefined) => { const v = Number(n); return v > 0 ? size(v) : undefined; };
export const day = (ms: number | undefined) => ms && ms > 0 && ms < 4e12 ? new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : undefined;
export const arch = (a: string | undefined) => { if (!a) return undefined; const k = a.toLowerCase().trim(); return /^(all|any|noarch|neutral|none)$/.test(k) ? 'Any computer' : /^(x86[_-]64|amd64|x64|linux-64|win-64|osx-64)(_v\d)?$/.test(k) ? '64-bit PC' : /^(i[3-6]86|x86|x86_gcc2|intel)$/.test(k) ? '32-bit PC' : /^(arm64|aarch64)(\W|_|$)/.test(k) ? '64-bit ARM' : /^arm/.test(k) ? '32-bit ARM' : /^riscv64/.test(k) ? '64-bit RISC-V' : a; };
/** A long list of names, kept readable. */
export const list = (a: string[], max = 12) => { const u = [...new Set(a.map(s => s.trim()).filter(Boolean))]; return u.length > max ? `${u.slice(0, max).join(', ')} and ${u.length - max} more` : u.join(', '); };
/** Paragraphs that were folded to fit a terminal. */
export const flow = (s: string) => s.replace(/\r/g, '').split(/\n\s*\n/).filter(p => (p.match(/\p{L}/gu)?.length ?? 0) * 2 > p.replace(/\s/g, '').length).map(p => /^\s*[*•-] /m.test(p) ? p : p.replace(/\s*\n\s*/g, ' ').replace(/ {2,}/g, ' ')).join('\n\n').trim();
export const site = (u: string | undefined) => u?.trim().replace(/^<|>$/g, '');

/** "key = value" lines, where a key may repeat. */
export const pairs = (t: string): Record<string, string[]> => { const o: Record<string, string[]> = {}; for (const l of t.split('\n')) { const m = /^\s*([\w.+-]+)\s*=\s*(.*?)\s*$/.exec(l); if (m && l[0] !== '#') (o[m[1]] ??= []).push(m[2].replace(/^"(.*)"$/, '$1')); } return o; };
export function ini(t: string): Record<string, Record<string, string>> { const o: Record<string, Record<string, string>> = {}; let g: Record<string, string> = o[''] = {}; for (const l of t.split(/\r?\n/)) { const s = /^\[(.+)\]\s*$/.exec(l); if (s) { g = o[s[1]] ??= {}; continue; } const i = l.indexOf('='); if (i > 0 && l[0] !== '#') g[l.slice(0, i).trim()] = l.slice(i + 1).trim(); } return o; }

export function plist(b: Bytes): any {
  if (b[0] === 0x62 && b[1] === 0x70) return bplist(b); const val = (x: Xml | undefined, d = 0): any => { if (!x || d > 60) return null; switch (x.tag) { case 'dict': { const o: Record<string, any> = {}, n = x.nodes; for (let i = 0; i + 1 < n.length; i += 2) o[n[i].text] = val(n[i + 1], d + 1); return o; } case 'array': return x.nodes.map(n => val(n, d + 1)); case 'integer': case 'real': return Number(x.text); case 'true': return true; case 'false': return false; case 'data': return b64(x.text); default: return x.text; } }; const p = Xml.parse(decodeText(b)).find('plist'); if (!p) throw new Error('not a property list'); return val(p.nodes[0]);
}

/** The program inside a Linux package, as the desktop would list it: its name and its icon. */
export async function desktop(v: Vol): Promise<{ name?: string; about?: string; icon?: Bitmap }> {
  const all = v.list.filter(f => !f.dir), desks = all.filter(f => /(^|share\/applications\/|meta\/gui\/)[^/]+\.desktop$/.test(f.path)); let pick: Record<string, string> | undefined, ic = '';
  for (const f of desks.slice(0, 30)) { const d = ini(await v.text(f.path))['Desktop Entry']; if (d && d.Type !== 'Link' && d.NoDisplay !== 'true') { pick = d; break; } } ic = pick?.Icon?.replace(/^.*\//, '').replace(/\.(png|svg|xpm)$/, '') ?? '';
  const score = (p: string) => { const s = /\/(\d+)x\d+(@2)?\//.exec(p), n = s ? +s[1] : /scalable/.test(p) ? 300 : 90; return n > 512 ? 100 : n; }, cand = all.filter(f => /\.(png|svg)$/i.test(f.path) && !/symbolic/.test(f.path) && (ic ? f.path.replace(/^.*\//, '').replace(/\.\w+$/, '') === ic : /(icons\/hicolor\/.*\/apps|pixmaps)\/[^/]+$/.test(f.path) && desks.length > 0)).sort((a, b) => score(b.path) - score(a.path));
  for (const f of [...['.DirIcon', 'meta/gui/icon.svg', 'meta/gui/icon.png'].map(p => v.find(p)), ...cand.slice(0, 3)]) { if (!f?.get || (f.size ?? 0) > 5e6) continue; try { const i = imageOf(await f.get(), f.path); if (i) return { name: pick?.Name, about: pick?.Comment, icon: i }; } catch { /* the next one */ } } return { name: pick?.Name, about: pick?.Comment };
}
