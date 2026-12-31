// A playlist is only a list. When its pieces lie next to it they are joined and played; otherwise the list itself is shown.
import { concat, decodeText } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Opened } from '../../core/types.ts';

const attrs = (s: string) => { const o: Record<string, string> = {}; for (const m of s.matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)) o[m[1]] = m[2].replace(/^"|"$/g, ''); return o; };
export async function playlist(input: Input, play: (name: string, b: Bytes) => Promise<Opened>, depth = 0): Promise<Opened> {
  const text = decodeText(input.bytes); if (!text.startsWith('#EXTM3U')) throw new Error('not a playlist'); const lines = text.split(/\r?\n/), near = async (u: string) => /^[a-z]+:/i.test(u) ? null : await input.sibling(decodeURIComponent(u.split(/[?#]/)[0])).catch(() => null);
  const kinds: { uri: string; a: Record<string, string> }[] = [], parts: { uri: string; s: number; from?: number; n?: number; title: string }[] = []; let map = '', next: Record<string, string> | null = null, len = 0, title = '', range = '', locked = false, last = 0;
  for (const l of lines) {
    if (l.startsWith('#EXT-X-STREAM-INF:')) next = attrs(l.slice(18)); else if (l.startsWith('#EXTINF:')) { const [d, ...t] = l.slice(8).split(','); len = parseFloat(d) || 0; title = t.join(',').trim(); } else if (l.startsWith('#EXT-X-BYTERANGE:')) range = l.slice(17); else if (l.startsWith('#EXT-X-MAP:')) map = attrs(l.slice(11)).URI ?? ''; else if (l.startsWith('#EXT-X-KEY:')) locked ||= attrs(l.slice(11)).METHOD !== 'NONE';
    else if (l.trim() && l[0] !== '#') { if (next) { kinds.push({ uri: l.trim(), a: next }); next = null; } else { const [n, at] = range.split('@'); if (range) { last = at ? +at : last; parts.push({ uri: l.trim(), s: len, title, from: last, n: +n }); last += +n; } else parts.push({ uri: l.trim(), s: len, title }); range = ''; len = 0; title = ''; } }
  }
  if (kinds.length) {
    if (!depth) for (const k of [...kinds].sort((a, b) => +b.a.BANDWIDTH - +a.a.BANDWIDTH)) { const b = await near(k.uri); if (b) return playlist({ ...input, bytes: b }, play, 1); }
    const rows: Cell[][] = [['Size', 'Megabits per second', 'Codecs', 'Address'], ...kinds.map(k => [k.a.RESOLUTION?.replace('x', ' × ') ?? '', k.a.BANDWIDTH ? Math.round(+k.a.BANDWIDTH / 1e4) / 100 : '', k.a.CODECS ?? '', k.uri] as Cell[])]; return { view: { kind: 'table', sheets: [{ name: 'Versions', rows, header: true }] }, facts: { Versions: kinds.length, Film: 'kept elsewhere' } };
  }
  if (!parts.length) throw new Error('an empty playlist'); const total = parts.reduce((a, p) => a + p.s, 0);
  if (!locked) { const got: Bytes[] = [], files = new Map<string, Bytes | null>(); let size = 0; const file = async (u: string) => { if (!files.has(u)) files.set(u, await near(u)); return files.get(u)!; }; if (map) { const m = await file(map); if (m) got.push(m); } for (const p of parts) { const f = await file(p.uri); if (!f) break; const b = p.n ? f.subarray(p.from, p.from! + p.n) : f; if ((size += b.length) > 8e8) break; got.push(b); } if (got.length > (map ? 1 : 0)) { const o = await play(input.name, concat(got)); const have = got.length - (map ? 1 : 0); return { ...o, facts: { ...o.facts, Pieces: have < parts.length ? `${have} of ${parts.length}` : parts.length } }; } }
  let t = 0; const rows: Cell[][] = [['Starts', 'Seconds', 'Piece'], ...parts.slice(0, 20000).map(p => { const s = t; t += p.s; return [`${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`, p.s, p.title ? `${p.uri}  ${p.title}` : p.uri] as Cell[]; })];
  return { view: { kind: 'table', sheets: [{ name: 'Pieces', rows, header: true }] }, facts: { Pieces: parts.length, Length: `${Math.floor(total / 60)}:${String(Math.round(total % 60)).padStart(2, '0')}`, Film: locked ? 'locked' : 'kept elsewhere' } };
}
