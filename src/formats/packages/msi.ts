// Windows Installer: a small database, with the files in cabinets beside it.
import type { Bytes, Cell } from '../../core/types.ts';
import { Reader } from '../../core/bytes.ts';
import { ole } from '../vector-legacy/ole.ts';
import { cab } from './cab.ts';
import { Vol } from './vol.ts';

const ABC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz._';
const plainName = (s: string) => { let o = ''; for (const ch of s) { const c = ch.charCodeAt(0); if (c >= 0x3800 && c < 0x4800) o += ABC[c - 0x3800 & 63] + ABC[c - 0x3800 >> 6]; else if (c >= 0x4800 && c < 0x4840) o += ABC[c - 0x4800]; else if (c === 0x4840) o += '!'; else o += ch; } return o; };
export interface Db { tables: Map<string, { cols: string[]; rows: Cell[][] }>; streams: Map<string, () => Uint8Array> }
const PAGES: Record<number, string> = { 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 65001: 'utf-8', 0: 'windows-1252' };

export function database(b: Bytes): Db {
  const streams = new Map([...ole(b)].map(([k, v]) => [plainName(k), v])), pool = streams.get('!_StringPool')?.(), data = streams.get('!_StringData')?.(), tables: Db['tables'] = new Map(); if (!pool || !data) throw new Error('This installer has no contents.');
  const p = new Reader(pool), page = p.u16(), wide = p.u16() & 0x8000 ? 3 : 2, strs = ['']; let dec: TextDecoder; try { dec = new TextDecoder(PAGES[page] ?? `windows-${page}`); } catch { dec = new TextDecoder('windows-1252'); } let at = 0; while (p.left >= 4) { let n = p.u16(); const refs = p.u16(); if (!n && refs && p.left >= 4) n = p.u32(); strs.push(dec.decode(data.subarray(at, at + n))); at += n; }
  const grid = (d: Bytes, types: number[]): Cell[][] => { const w = types.map(t => (t & ~0x1000) === 0x900 ? 2 : t & 0x800 ? wide : (t & 255) === 4 ? 4 : 2), row = w.reduce((a, x) => a + x, 0), n = Math.floor(d.length / row), out: Cell[][] = Array.from({ length: n }, () => []); let o = 0; types.forEach((t, c) => { for (let i = 0; i < n; i++, o += w[c]) { let v = 0; for (let k = 0; k < w[c]; k++) v += d[o + k] * 256 ** k; out[i].push((t & ~0x1000) === 0x900 ? (v ? '(data)' : null) : t & 0x800 ? strs[v] ?? '' : v ? v - (w[c] === 4 ? 0x80000000 : 0x8000) : null); } }); return out; };
  const cols = new Map<string, { n: number; name: string; type: number }[]>(); for (const [t, n, name, type] of grid(streams.get('!_Columns')?.() ?? new Uint8Array(), [0x800, 2, 0x800, 2])) { const k = String(t); (cols.get(k) ?? cols.set(k, []).get(k)!).push({ n: Number(n), name: String(name), type: Number(type) & 0xffff }); }
  for (const [t, c] of cols) { c.sort((x, y) => x.n - y.n); const d = streams.get(`!${t}`)?.(); tables.set(t, { cols: c.map(x => x.name), rows: d ? grid(d, c.map(x => x.type)) : [] }); } return { tables, streams };
}
export const rows = (db: Db, t: string): Record<string, Cell>[] => { const x = db.tables.get(t); return x ? x.rows.map(r => Object.fromEntries(x.cols.map((c, i) => [c, r[i]]))) : []; };

const ROOTS: Record<string, string> = { ProgramFilesFolder: 'Program Files (x86)', ProgramFiles64Folder: 'Program Files', ProgramFiles6432Folder: 'Program Files', CommonFilesFolder: 'Program Files (x86)/Common Files', CommonFiles64Folder: 'Program Files/Common Files', SystemFolder: 'Windows/SysWOW64', System64Folder: 'Windows/System32', WindowsFolder: 'Windows', FontsFolder: 'Windows/Fonts', AppDataFolder: 'AppData/Roaming', LocalAppDataFolder: 'AppData/Local', CommonAppDataFolder: 'ProgramData', DesktopFolder: 'Desktop', ProgramMenuFolder: 'Start Menu/Programs', StartMenuFolder: 'Start Menu', StartupFolder: 'Start Menu/Programs/Startup', TARGETDIR: '', SourceDir: '', PersonalFolder: 'Documents', TempFolder: 'Temp' };
const longName = (s: string) => { const t = s.split(':')[0]; return t.slice(t.indexOf('|') + 1); };
export function installed(db: Db, sibling: (n: string) => Promise<Bytes | null>): Vol {
  const vol = new Vol(), dirs = new Map(rows(db, 'Directory').map(d => [String(d.Directory), d])), comp = new Map(rows(db, 'Component').map(c => [String(c.Component), String(c.Directory_)])), media = rows(db, 'Media').sort((a, b) => Number(a.LastSequence) - Number(b.LastSequence)), open = new Map<string, ReturnType<typeof cab>>();
  const dir = (k: string, deep = 0): string => { if (k in ROOTS) return ROOTS[k]; const d = dirs.get(k); if (!d || deep > 40) return ''; const up = String(d.Directory_Parent ?? ''), n = longName(String(d.DefaultDir ?? '')), base = up && up !== k ? dir(up, deep + 1) : ''; return n === '.' || n === 'SourceDir' ? base : base ? `${base}/${n}` : n; };
  const box = (name: string) => { let c = open.get(name); if (!c) { c = (async () => { const s = name[0] === '#' ? db.streams.get(name.slice(1))?.() : await sibling(name); if (!s) throw new Error(`The files are in ${name}, which is not here.`); return cab(s); })(); open.set(name, c); } return c; };
  for (const f of rows(db, 'File')) { const d = dir(comp.get(String(f.Component_)) ?? ''), n = longName(String(f.FileName)), m = media.find(x => Number(x.LastSequence) >= Number(f.Sequence)); vol.add({ path: d ? `${d}/${n}` : n, size: Number(f.FileSize ?? 0), get: async () => { if (!m?.Cabinet) { const x = await sibling(n); if (!x) throw new Error('This file is not in the installer itself.'); return x; } return (await box(String(m.Cabinet))).vol.read(String(f.File)); } }); }
  return vol;
}
