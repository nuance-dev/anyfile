// Verovio does the engraving. It is loaded as a file of its own, replaceable, under the LGPL.
import type { Bytes, Opened, Page, View } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';
import { readMidi } from './midi.ts';

interface Kit { validatePAE(s: string): object; setOptions(o: object): void; loadData(s: string): boolean; getPageCount(): number; renderToSVG(n: number): string; renderToMIDI(): string; getLog(): string; getMEI(o: object): string; destroy(): void }
let ready: Promise<() => Kit> | null = null;
const kit = () => ready ??= (async () => { const k = await import(/* @vite-ignore */ new URL('../../../node_modules/verovio/dist/verovio.mjs', import.meta.url).href), m = await import(/* @vite-ignore */ new URL('../../../node_modules/verovio/dist/verovio-module.mjs', import.meta.url).href) as { default(): Promise<never> }, mod = await m.default(); return () => new (k.VerovioToolkit as unknown as new (m: never) => Kit)(mod); })();
const unbase = (s: string): Bytes => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export type Facts = Record<string, string | number | undefined>;
export interface Head { title?: string; subtitle?: string; composer?: string; lyricist?: string }
export interface Job { head?: Head; data: string; from: 'xml' | 'mei' | 'abc' | 'pae' | 'gabc' | 'volpiano'; staves?: number; also?: { name: string; view: View }[]; facts?: Facts; plain?: boolean }
const W = 794, H = 1123;

/** Rows of small type the heading needs, down to and with the row of names. */
export const headLines = (h: Head) => (h.title ? 3 : 0) + (h.subtitle ? 2 : 0) + 1;
/** Title in the middle, words on the left, music on the right. */
function heading(svg: string, h: Head): string {
  return svg.replace(/(<g [^>]*class="pgHead"[^>]*>)([^]*?)<\/g>/, (_, g: string, was: string) => {
    const xs = [...was.matchAll(/ x="(\d+)" y="(\d+)"/g)].map(m => [+m[1], +m[2]]), base = Math.max(...xs.map(x => x[1])), right = Math.max(...xs.map(x => x[0])), mid = right / 2, k = right / 18200;
    const t = (s: string, x: number, y: number, size: number, a: string, more = '') => `<text x="${Math.round(x)}" y="${Math.round(y)}" font-size="${Math.round(Math.min(size, right / Math.max(1, s.length * .48)))}px" text-anchor="${a}"${more}>${esc(s)}</text>`, lines = (s = '') => s.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 3);
    let o = g, y = 520 * k; if (h.title) { o += t(lines(h.title).join(' '), mid, y, 740 * k, 'middle'); y += 640 * k; } if (h.subtitle) o += t(lines(h.subtitle).join(' '), mid, y, 460 * k, 'middle', ' font-style="italic"');
    for (const [s, x, a] of [[h.lyricist, 0, 'start'], [h.composer, right, 'end']] as const) lines(s).reverse().forEach((l, i) => { o += t(l, x, base - i * 420 * k, 380 * k, a); }); return `${o}</g>`;
  });
}

const plain = (s = '') => s.replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d{2,6});/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff))).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
/** Finds the names in an MEI score and keeps room for our own heading above the first line. */
export function headed(mei: string): { mei: string; head?: Head } {
  const at = /<scoreDef(?:\s(?:[^>]*[^>/])?)?>/.exec(mei), stmt = mei.slice(0, at?.index ?? 0), end = at ? mei.indexOf('</scoreDef>', at.index) : -1; if (!at || end < 0) return { mei };
  const def = mei.slice(at.index + at[0].length, end), old = /<pgHead\b[^]*?<\/pgHead>/.exec(def)?.[0] ?? '', mid = [...old.matchAll(/<rend\b[^>]*halign="center"[^>]*>([^]*?)<\/rend>/g)].map(m => plain(m[1])).filter(Boolean);
  const from = stmt.indexOf('<titleStmt'), names = from < 0 ? '' : stmt.slice(from, stmt.indexOf('</titleStmt>', from) >>> 0), titles = [...names.matchAll(/<title\b[^>]*[^>/]?>([^<]*)<\/title>/g)].map(m => plain(m[1])).filter(Boolean);
  const who = (r: string) => plain(new RegExp(`<(persName|name)\\b[^>]*role="${r}"[^>]*>([^]{0,400}?)</\\1>`).exec(names)?.[2] ?? new RegExp(`<${r}\\b[^>]*>([^]{0,400}?)</${r}>`).exec(names)?.[1]) || undefined;
  const all = mid.length ? mid : titles, head: Head = { title: all[0]?.slice(0, 120), subtitle: all[1]?.slice(0, 160), composer: who('composer')?.slice(0, 120), lyricist: who('lyricist')?.slice(0, 120) }; if (!head.title) return { mei };
  const rows = '<rend halign="center" valign="top">x</rend>'.repeat(headLines(head) - 1);
  return { head, mei: `${mei.slice(0, at.index + at[0].length)}<pgHead func="first">${rows}<rend halign="left" valign="bottom">x</rend><rend halign="right" valign="bottom">x</rend></pgHead>${def.replace(old, '')}${mei.slice(end)}` };
}

/** Music on A4 pages, drawn when they are looked at, and the same notes to listen to. */
export async function engrave(j: Job): Promise<Opened> {
  const k = (await kit())(), many = j.staves ?? 0, z = many > 14 ? Math.min(3.2, many / 13) : 1, o = { inputFrom: j.from === 'xml' ? 'musicxml' : j.from, pageWidth: Math.round(2100 * z), pageHeight: Math.round(2970 * z), pageMarginLeft: 140, pageMarginRight: 140, pageMarginTop: 130, pageMarginBottom: 110, scale: 100, footer: 'none', header: j.plain ? 'none' : 'auto', breaks: 'auto', adjustPageHeight: false, justifyVertically: false, svgViewBox: true, svgHtml5: false, spacingSystem: 8, spacingStaff: 10, font: 'Leipzig', mdivAll: true, xmlIdChecksum: true };
  k.setOptions(o); let ok = false;
  try {
    if (j.from === 'abc' && k.loadData(j.data)) { j = { ...j, from: 'mei', data: k.getMEI({}) }; k.setOptions({ inputFrom: 'mei' }); }
    if (j.from === 'mei') { const h = headed(j.data); j = { ...j, data: h.mei, head: h.head, facts: { Title: h.head?.title, Composer: h.head?.composer, ...j.facts } }; }
    // Loading alone silently repairs invalid incipits, sometimes changing pitches.
    ok = (j.from !== 'pae' || !Object.keys(k.validatePAE(j.data)).length) && k.loadData(j.data);
  } catch { ok = false; }
  const n = ok ? k.getPageCount() : 0; if (!n) { k.destroy(); throw new Error('The music in this file could not be read.'); }
  const page = (i: number): Page => ({ w: W, h: H, svg: !i && j.head ? heading(k.renderToSVG(1), j.head) : k.renderToSVG(i + 1) });
  const also = [...j.also ?? []]; try { const m = readMidi(unbase(k.renderToMIDI())); if (m.notes.tracks.length) also.unshift({ name: 'Play', view: m.notes }); } catch { /* silent music */ }
  return { view: n > 1 ? { kind: 'pages', count: n, size: [W, H] } : { kind: 'pages', pages: [page(0)] }, page, also, facts: { Pages: n > 1 ? n : undefined, ...j.facts } };
}
