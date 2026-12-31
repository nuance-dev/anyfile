// Columns lined up with spaces, as printed by old programs, Excel's .prn and database consoles.
import type { Opened } from '../../core/types.ts';
import { cut, headed } from './delimited.ts';
import { count, lines, notes, table, type Source } from './text.ts';

const untab = (l: string) => { if (!l.includes('\t')) return l; let o = ''; for (const c of l) o += c === '\t' ? ' '.repeat(8 - o.length % 8) : c; return o; };
type Span = [number, number];
/** Places where every line has something, split by the places where none has. */
function spans(ls: string[]): Span[] {
  const n = Math.min(4000, ls.reduce((a, l) => Math.max(a, l.length), 0)), ink = new Uint32Array(n + 1); for (const l of ls) for (let i = 0; i < l.length && i < n; i++) if (l.charCodeAt(i) !== 32) ink[i]++;
  const out: Span[] = []; let a = -1; for (let i = 0; i <= n; i++) { if (ink[i]) { if (a < 0) a = i; } else if (a >= 0) { out.push([a, i]); a = -1; } }
  if (ls.length < 8) for (let i = out.length - 1; i > 0; i--) if (out[i][0] - out[i - 1][1] < 2 && !ls.every(l => l.length <= out[i][0] || /[\d-]/.test(l[out[i][0]]))) { out[i - 1][1] = out[i][1]; out.splice(i, 1); }
  return out;
}
const slice = (l: string, s: Span[]) => s.map(([a, b]) => l.slice(a, b).trim());
/** Names stand above their column, but not always inside its width. */
const names = (l: string, s: Span[]) => { const out = s.map(() => ''); for (const m of l.matchAll(/\S+/g)) { const a = m.index, b = a + m[0].length; let best = 0, far = Infinity; s.forEach(([x, y], i) => { const d = Math.max(0, x - b + 1, a - y + 1); if (d < far) { far = d; best = i; } }); out[best] += (out[best] ? ' ' : '') + m[0]; } return out; };

export function fixed(src: Source, hope = false): Opened {
  const all: string[] = [], said: string[] = []; for (const l of lines(src.text)) { all.push(untab(l).trimEnd()); if (all.length > 5e5) break; } const full = all.filter(Boolean); if (full.length < 2) throw new Error('No columns were found');
  // A line of dashes under the names says exactly where the columns are.
  const at = full.slice(0, 40).findIndex(l => /^\s*[-=]{2,}(\s+[-=]+)+\s*$/.test(l));
  if (at > 0) {
    const s: Span[] = [...full[at].matchAll(/[-=]+/g)].map(m => [m.index, m.index + m[0].length]); for (let i = 0; i < s.length; i++) s[i][1] = s[i + 1]?.[0] ?? 1e5; if (at > 1) said.push(...full.slice(0, at - 1)); const body = full.slice(at + 1); const tail: string[] = []; while (body.length && /^\(?\d+ rows?\b.*$/i.test(body[body.length - 1].trim())) tail.unshift(body.pop()!);
    return table([{ name: 'Table', header: true, rows: [slice(full[at - 1], s), ...body.map(l => slice(l, s))] }, ...notes([...said, ...tail])], { Rows: count(body.length), Columns: s.length }, src);
  }
  const quoted = full.slice(0, 50).filter(l => /^"[^"]*",|,"[^"]*"/.test(l)).length; if (quoted > Math.min(50, full.length) / 2) return cut(src, [','], undefined);
  for (let skip = 0; skip < Math.min(8, full.length - 2); skip++) {
    const ls = full.slice(skip), s = spans(ls.slice(1)); if (s.length < 2) continue; const inks = s.reduce((a, [x, y]) => a + y - x, 0), wide = s[s.length - 1][1]; if (inks > wide * .985 && s.length < 3) continue;
    const h = names(ls[0], s), body = ls.slice(1).map(l => slice(l, s)), head = headed([h, ...body.slice(0, 200)]); let r = body; if (!head) { const s2 = spans(ls); if (s2.length < 2) continue; r = ls.map(l => slice(l, s2)); }
    if (skip) said.push(...full.slice(0, skip)); return table([{ name: 'Table', header: head, rows: head ? [h, ...r] : r }, ...notes(said)], { Rows: count(r.length), Columns: r[0].length }, src);
  }
  return cut(src, hope ? [' '] : [','], undefined, { strict: true });
}
