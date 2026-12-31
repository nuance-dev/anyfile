import { decodeText } from '../../core/bytes.ts';
import type { Bytes, Cell } from '../../core/types.ts';
import type { Grid } from './grid.ts';
const LATIN = 'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'.split(' ');
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '\u2014', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', bull: '•', euro: '€', trade: '™', minus: '−', le: '≤', ge: '≥', ne: '≠', ...Object.fromEntries(LATIN.map((n, i) => [n, String.fromCharCode(160 + i)])) };
const plain = (s: string) => s.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|\w{2,8});/gi, (m, e: string) => { if (e[0] !== '#') return NAMED[e] ?? m; const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }).replace(/\u00a0/g, ' ');
/** The tables of a page that Excel saved, one sheet each. Cells say what the page said. */
export function page(b: Bytes): Grid[] {
  const top = new TextDecoder('latin1').decode(b.subarray(0, 4096)).replace(/\0/g, ''), said = /charset\s*=\s*["']?([\w-]+)/i.exec(top)?.[1]; let html = ''; try { html = said && !/utf-?16|unicode/i.test(said) && b[1] ? new TextDecoder(said).decode(b) : decodeText(b); } catch { html = decodeText(b); }
  const names = [...html.matchAll(/<x:Name>([^<]{1,80})<\/x:Name>/gi)].map(m => plain(m[1])), out: Grid[] = []; html = html.replace(/<!--[\s\S]*?-->|<(style|script)\b[\s\S]*?<\/\1>/gi, '');
  for (const t of html.split(/<table\b/i).slice(1, 200)) {
    const rows: Cell[][] = [], held = new Set<string>(); let y = 0, n = 0;
    for (const tr of t.split(/<\/table/i)[0].split(/<tr\b/i).slice(1)) {
      const row: Cell[] = []; let x = 0; if (/^[^>]*display:\s*none/i.test(tr) || n > 4e6) continue;
      for (const td of tr.split(/<t[dh]\b/i).slice(1)) {
        const tag = /^(?:[^>"']|"[^"]*"|'[^']*')*/.exec(td)![0], span = (k: string) => Math.max(1, Math.min(500, +(new RegExp(`\\b${k}\\s*=\\s*["']?(\\d+)`, 'i').exec(tag)?.[1] ?? 1))), w = span('colspan'), h = span('rowspan'); while (held.has(`${y},${x}`)) x++;
        if (!/display:\s*none|mso-ignore:colspan/i.test(tag) || w === 1) { const s = plain(td.slice(tag.length + 1).split(/<\/t[dh]/i)[0].replace(/\s+/g, ' ').replace(/<br[^>]*>/gi, '\n').replace(/<[^>]*>/g, '')).trim(), v = Number(s); row[x] = s && String(v) === s && !/x:str/i.test(tag) ? v : s || null; }
        if (h > 1 && held.size < 1e5) for (let i = 1; i < h; i++) for (let j = 0; j < w; j++) held.add(`${y + i},${x + j}`); x += w; n++;
      } rows[y++] = row;
    } if (rows.some(r => r.length)) out.push({ name: names[out.length] ?? '', rows });
  } return out;
}
