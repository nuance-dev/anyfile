// The shape of an archive: a flat list of paths becomes folders with totals. No DOM, quick at 200 000 entries.
import type { Entry } from '../core/types.ts';

export interface Node { name: string; path: string; up: Node | null; dir: boolean; e?: Entry; kids: Node[]; size: number; known: boolean; count: number; date: number; sorted?: string }
export type Order = 'name' | 'size' | 'date';
const JUNK = /^(__MACOSX|\.DS_Store)$/, OLD = Date.UTC(1980, 0, 2), DEEP = 1500;
const node = (name: string, path: string, up: Node | null, dir: boolean): Node => ({ name, path, up, dir, kids: [], size: 0, known: false, count: 0, date: 0 });

export function grow(entries: Entry[]): { root: Node; all: Node[] } {
  const root = node('', '', null, true), by = new Map<string, Node>([['', root]]), all: Node[] = [];
  const at = (path: string, dir: boolean): Node => {
    let n = by.get(path); if (n) { if (dir) n.dir = true; return n; }
    // Down from the deepest folder that is already there, without recursion: a hostile path can have thousands of parts.
    const make: number[] = []; let end = path.length, up = root; if (end < DEEP && all.length < 1e6) for (;;) { const i = path.lastIndexOf('/', end - 1); if (i <= 0) break; const p = by.get(path.slice(0, i)); if (p) { p.dir = true; up = p; break; } if (make.push(i) > 100) { make.length = 0; break; } end = i; }
    for (let k = make.length; k--;) { const p = path.slice(0, make[k]); const d = node(p.slice(up.path ? up.path.length + 1 : 0), p, up, true); by.set(p, d); up.kids.push(d); all.push(d); up = d; }
    n = node(path.slice(up.path ? up.path.length + 1 : 0), path, up, dir); by.set(path, n); up.kids.push(n); all.push(n); return n;
  };
  for (const e of entries) {
    let p = e.path, dir = !!e.dir; if (p.endsWith('/')) { dir = true; p = p.slice(0, -1); }
    if (p[0] === '/' || p[0] === '.' || p.includes('//') || p.includes('/.')) p = p.split('/').filter(s => s && s !== '.').join('/');
    if (!p) continue; const n = at(p, dir); n.e = e; if (e.date && e.date > OLD && Number.isFinite(e.date)) n.date = e.date;   // a file stored twice: the later one is what unpacking would leave
  }
  for (const n of all) if (!n.dir) { const s = n.e?.size, known = s !== undefined && s >= 0; n.size = known ? s : 0; n.known = known; if (junk(n)) continue; for (let u = n.up; u; u = u.up) { u.count++; if (known) { u.size += s; u.known = true; } if (n.date > u.date) u.date = n.date; } }
  return { root, all };
}
/** Things a Mac leaves behind. Still found by search. */
const junk = (n: Node) => { for (let u: Node | null = n; u; u = u.up) if (JUNK.test(u.name)) return true; return false; };
export const kids = (n: Node) => { const k = n.kids.filter(x => !JUNK.test(x.name)); return k.length ? k : n.kids; };
/** A folder that holds only one folder says nothing by itself, so it leads straight to the next. */
export function follow(n: Node): Node { for (;;) { if (!n.dir) return n; const k = kids(n); if (k.length !== 1 || !k[0].dir) return n; n = k[0]; } }

export const fold = (s: string) => { s = s.toLowerCase(); return /[^\x00-\x7f]/.test(s) ? s.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : s; };
const key = (n: Node) => n.sorted ??= fold(n.name).replace(/\d+/g, d => d.length < 12 ? d.padStart(12, '0') : d);
const byName = (a: Node, b: Node) => { const x = key(a), y = key(b); return x < y ? -1 : x > y ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0; };
export function list(n: Node, o: Order): Node[] {
  return kids(n).sort(o === 'size' ? (a, b) => b.size - a.size || byName(a, b) : o === 'date' ? (a, b) => b.date - a.date || byName(a, b) : (a, b) => +b.dir - +a.dir || byName(a, b));
}

/** Every word has to be somewhere in the path and the last one in the name itself. Names that begin with it come first. */
export function search(all: Node[], low: string[], q: string): Node[] {
  const w = fold(q).split(/\s+/).filter(Boolean); if (!w.length) return []; const last = w[w.length - 1], deep = last.includes('/'), out: Node[][] = [[], [], []];
  if (!low.length) for (const n of all) low.push(fold(n.path));
  scan: for (let i = 0; i < all.length; i++) {
    const p = low[i]; for (const x of w) if (!p.includes(x)) continue scan;
    const c = p.lastIndexOf('/') + 1, h = deep ? p.indexOf(last) : p.indexOf(last, c); if (h < 0) continue;
    out[deep || h === c ? 0 : /[a-z0-9]/.test(p[h - 1]) ? 2 : 1].push(all[i]);
  }
  for (const o of out) if (o.length < 5000) o.sort((a, b) => a.name.length - b.name.length || byName(a, b));
  return out.flat();
}
