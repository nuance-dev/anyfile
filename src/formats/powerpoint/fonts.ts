import type { Bytes } from '../../core/types.ts';
import { EXTRA, WIDTHS } from './widths.data.ts';

/** A typeface as asked for, and what to do about it on this machine. */
export interface Face { name: string; css: string; bold: boolean; italic: boolean; own: boolean; asc: number; desc: number; wide(t: string): number }   // wide: in ems

const AT = new Map<number, number>(); { let i = 0; for (let c = 32; c < 127; c++) AT.set(c, i++); for (let c = 160; c < 256; c++) AT.set(c, i++); for (const c of EXTRA) AT.set(c.charCodeAt(0), i++); }
const tables = WIDTHS.map(s => { const o = new Float64Array(s.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(s.slice(i * 2, i * 2 + 2), 36) / 1000; return o; });
const SERIF = /times|garamond|georgia|palat|book ?antiqua|baskerville|caslon|bodoni|didot|century(?! ?gothic)|schoolbook|cambria|constantia|cochin|goudy|perpetua|serif(?!.*sans)|slab|rockwell|merriweather|playfair|lora|crimson|roman|mincho|song|simsun|ming|batang|bookman|sitka|\bzilla|spectral|cormorant|caladea|tinos|pt ?serif|high ?tower|calisto|elephant/i, SANS = /sans|gothic|grotesk/i;
const MONO = /courier|\bmono(?!type)|consol|menlo|typewriter|fixed|code|terminal|inconsolata|cascadia/i;
// How wide a face runs next to the table it is measured with. Only used when the face is not on this machine.
const K: [RegExp, number][] = [[/^aptos ?narrow/i, .86], [/^aptos ?display/i, .94], [/^aptos ?mono/i, 1.05], [/^aptos/i, .985], [/^segoe ?ui/i, .985], [/^(open|noto) ?sans/i, 1.045], [/^lato/i, .96], [/^roboto ?cond/i, .86], [/^roboto|^heebo/i, .985], [/^montserrat|^gotham|^proxima/i, 1.13], [/^poppins/i, 1.11], [/^verdana/i, 1.165], [/^tahoma/i, .985], [/^century ?gothic|^futura|^avant/i, 1.07], [/^trebuchet/i, .96], [/^gill ?sans/i, .9], [/^franklin/i, .93], [/^(corbel|candara)/i, .91], [/^source ?sans/i, .91], [/^georgia/i, 1.11], [/garamond/i, .92], [/^palatino|^book ?antiqua/i, 1.08], [/^constantia/i, 1.06], [/^century ?school|^bookman/i, 1.12], [/^rockwell/i, 1.1], [/^impact|^haettensch/i, .86], [/^arial ?narrow/i, .82], [/^arial ?black|^archivo ?black/i, 1.2], [/^oswald|^league/i, .8], [/^bebas/i, .7], [/^raleway/i, 1.03], [/^nunito/i, .98], [/^comic/i, 1.08], [/^inter/i, 1.05], [/^playfair/i, 1.1], [/^merriweather/i, 1.2], [/^tw ?cen/i, .87], [/^bahnschrift|^din/i, .93], [/^ubuntu/i, 1], [/^quicksand|^comfortaa/i, 1.04], [/cond|narrow|compress/i, .82]];

let pen: OffscreenCanvasRenderingContext2D | null | undefined;
const canvas = () => { if (pen === undefined) { try { pen = typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(8, 8).getContext('2d'); } catch { pen = null; } } return pen; };
const here = new Map<string, boolean>();
function installed(name: string) { let h = here.get(name); if (h !== undefined) return h; const c = canvas(); h = false; if (c) { const m = (f: string) => { c.font = `72px "${name}",${f}`; return c.measureText('mmiWQ@gfl1').width; }; h = m('monospace') === m('serif'); } here.set(name, h); return h; }

const clean = (s: string) => s.replace(/["'\\<>&;{}]/g, '').replace(/^@/, '').trim();
const wideCh = (c: number) => (c >= 0x1100 && c < 0x1200) || (c >= 0x2e80 && c < 0xd7ff) || (c >= 0xf900 && c < 0xfb00) || (c >= 0xfe30 && c < 0xfe70) || (c >= 0xff00 && c < 0xff61) || c >= 0x1f000;
export const isWide = wideCh;

/** Fonts that travel inside the file. */
export class Fonts {
  private faces = new Map<string, Face>(); private mine = new Map<string, { widths(c: number): number; asc: number; desc: number; uri: string }>();
  add(name: string, bold: boolean, italic: boolean, ttf: Uint8Array, uri: string) { this.mine.set(`${clean(name).toLowerCase()}|${+bold}${+italic}`, { ...metrics(ttf), uri }); }
  /** The rule that brings a face into the page. */
  rule(f: Face) { const m = this.mine.get(`${f.name.toLowerCase()}|${+f.bold}${+f.italic}`); return m ? `@font-face{font-family:"${f.name}";font-weight:${f.bold ? 700 : 400};font-style:${f.italic ? 'italic' : 'normal'};src:url(${m.uri})}` : ''; }
  face(name: string, bold: boolean, italic: boolean, ea = ''): Face {
    name = clean(name) || 'Arial'; ea = clean(ea); const id = `${name}|${+bold}${+italic}|${ea}`; let f = this.faces.get(id); if (f) return f;
    const mono = MONO.test(name), serif = !mono && SERIF.test(name) && !SANS.test(name), low = name.toLowerCase(), mine = this.mine.get(`${low}|${+bold}${+italic}`), st = (bold ? 1 : 0) + (italic ? 2 : 0);
    const kin = /^(calibri|carlito)/i.test(name) ? 2 : /^(cambria|caladea)/i.test(name) ? 3 : serif ? 1 : 0, exact = /^(arial|helvetica|liberation sans|arimo|times( new roman)?|liberation serif|tinos|calibri( light)?|carlito|cambria( math)?|caladea)$/i.test(name), t = tables[kin * 4 + st], k = exact ? 1 : K.find(q => q[0].test(name))?.[1] ?? 1;
    const own = !!mine || installed(name), eas = ea && ea !== name ? `"${ea}",` : '', near = kin === 2 ? '"Carlito",' : kin === 3 ? '"Caladea",' : '', css = `"${name}",${near}${eas}${mono ? 'Consolas,Menlo,monospace' : serif ? '"Times New Roman",Times,serif' : '"Helvetica Neue",Arial,sans-serif'}`;
    const c = !mine && own ? canvas() : null, font = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}100px ${css}`, seen = new Map<string, number>(); let asc = .9, desc = .3;
    if (mine) { asc = mine.asc; desc = mine.desc; } else if (c) { c.font = font; const m = c.measureText('x'); if (m.fontBoundingBoxAscent) { asc = m.fontBoundingBoxAscent / 100; desc = m.fontBoundingBoxDescent / 100; } } else if (kin === 2) { asc = .952; desc = .269; } else { asc = .905; desc = .212; }
    // PowerPoint never sets lines closer than 1.2 of the size, whatever the face says.
    const h = Math.max(1.2, Math.min(1.9, asc + desc)); asc = Math.min(asc, 1.4); asc += (h - asc - desc) / 2; desc = h - asc;
    const one = (ch: string) => { const p = ch.codePointAt(0)!; if (p === 0x200b || p === 0xfeff || (p >= 0x300 && p < 0x370) || (p >= 0xfe00 && p < 0xfe10)) return 0; if (mine) { const w = mine.widths(p); if (w >= 0) return w; } if (wideCh(p)) return 1; if (mono) return .6 * (K.find(q => q[0].test(name))?.[1] ?? 1) * (/consol/i.test(name) ? .9165 : 1); let i = AT.get(p); if (i === undefined) i = AT.get(ch.normalize('NFD').charCodeAt(0)); return (i === undefined ? p >= 0x2190 && p < 0x2c00 ? .8 : .55 : t[i]) * k; };
    f = { name, css, bold, italic, own, asc, desc, wide(s) { let w = seen.get(s); if (w !== undefined) return w; if (c) { c.font = font; w = c.measureText(s).width / 100; } else { w = 0; for (const ch of s) w += one(ch); } if (seen.size < 20000) seen.set(s, w); return w; } };
    this.faces.set(id, f); return f;
  }
}

/** Widths and heights straight from a TrueType or OpenType file. */
function metrics(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), at = new Map<string, number>(), n = v.getUint16(4); for (let i = 0; i < n; i++) at.set(String.fromCharCode(...b.subarray(12 + i * 16, 16 + i * 16)), v.getUint32(20 + i * 16));
  const need = (t: string) => { const o = at.get(t); if (o === undefined || o >= b.length) throw new Error(`font has no ${t}`); return o; }, em = v.getUint16(need('head') + 18) || 1000, hh = need('hhea'), hm = need('hmtx'), nh = v.getUint16(hh + 34), cm = need('cmap'); let sub = 0, best = -1;
  for (let i = 0, k = v.getUint16(cm + 2); i < k; i++) { const p = v.getUint16(cm + 4 + i * 8), e = v.getUint16(cm + 6 + i * 8), o = cm + v.getUint32(cm + 8 + i * 8), f = v.getUint16(o), s = f === 12 && (p === 3 || p === 0) ? 3 : f === 4 ? (p === 3 && e === 1 ? 2 : 1) : -1; if (s > best) { best = s; sub = o; } }
  const glyph = (c: number): number => {
    if (best === 3) { const k = Math.min(v.getUint32(sub + 12), 1e5); for (let i = 0; i < k; i++) { const o = sub + 16 + i * 12, a = v.getUint32(o); if (c >= a && c <= v.getUint32(o + 4)) return v.getUint32(o + 8) + c - a; } return 0; }
    if (best < 0) return 0; const k = v.getUint16(sub + 6) / 2; for (let i = 0; i < k; i++) { const e = v.getUint16(sub + 14 + i * 2); if (c > e) continue; const s = v.getUint16(sub + 16 + k * 2 + i * 2); if (c < s) return 0; const d = v.getUint16(sub + 16 + k * 4 + i * 2), ro = sub + 16 + k * 6 + i * 2, r = v.getUint16(ro); if (!r) return c + d & 65535; const g = v.getUint16(ro + r + (c - s) * 2); return g ? g + d & 65535 : 0; } return 0;
  };
  const got = new Map<number, number>(), widths = (c: number) => { let w = got.get(c); if (w === undefined) { try { const g = glyph(c); w = g ? v.getUint16(hm + Math.min(g, nh - 1) * 4) / em : -1; } catch { w = -1; } got.set(c, w); } return w; };
  return { widths, asc: v.getInt16(hh + 4) / em, desc: -v.getInt16(hh + 6) / em };
}

/** PowerPoint and Google Slides carry fonts as Embedded OpenType. Only the plain and the lightly scrambled kind can be read; the squeezed kind gives null. */
export function eot(b: Bytes): Uint8Array | null {
  if (b.length < 100) return null; const v = new DataView(b.buffer, b.byteOffset, b.byteLength), total = v.getUint32(0, true), n = v.getUint32(4, true), flags = v.getUint32(12, true); if (v.getUint16(34, true) !== 0x504c || total > b.length + 4 || !n || n > b.length || flags & 4) return null;
  const out = b.slice(b.length - n); if (flags & 0x10000000) for (let i = 0; i < out.length; i++) out[i] ^= 0x50; const m = (out[0] << 24 | out[1] << 16 | out[2] << 8 | out[3]) >>> 0; return m === 0x00010000 || m === 0x4f54544f || m === 0x74727565 ? out : null;
}

// Letters that stand for signs in the picture fonts, as the nearest sign every machine can draw.
const row = (from: number, s: string): [number, string][] => [...s].map((c, i) => [from + i, c]);
const WING = new Map<number, string>([...row(0x21, '✏✂✁👓🔔📖🕯☎✆✉📩📪📫📬📭📁📂📄📃📑🗄⌛⌨🖱🖲💻💾💾💾✇✍✍✌👌👍👎☜☞☝☟✋☺😐☹💣☠⚐⚑✈☼💧❄✝✞✠✠✡☪☯ॐ☸♈♉♊♋♌♍♎♏♐♑♒♓&&●❍■□❐❑❒⬧⧫◆❖⬥⌧⌂⌘❀✿❝❞'), ...row(0x80, '⓪①②③④⑤⑥⑦⑧⑨⑩⓿❶❷❸❹❺❻❼❽❾❿'), ...row(0x9e, '·•▪○◯◉◉◎○▪◻✦✦★✶✴✹✵⌖⌖✧✧✪✪✰'), ...row(0xb7, '🕐🕑🕒🕓🕔🕕🕖🕗🕘🕙🕚🕛'), [0xd8, '➢'], ...row(0xdf, '←→↑↓↖↗↙↘←➔↑↓↖↗↙↘⇦⇨⇧⇩⇔⇕⇖⇗⇙⇘▭▫✗✓☒☑⊞')]);
const WEB = new Map<number, string>([[0x61, '✓'], [0x72, '✕'], [0x3d, '●'], [0x67, '■'], [0x6e, '●'], [0x34, '▶'], [0x33, '◀'], [0x59, '♥'], [0x98, '★']]), WING2 = new Map<number, string>([[0x50, '✓'], [0x4f, '✗'], [0x51, '☒'], [0x52, '☑'], [0x54, '☒'], [0x97, '●'], [0x98, '●'], [0x96, '•'], [0xa1, '■'], [0xa0, '▪'], [0xae, '◆'], [0xea, '★']]), WING3 = new Map<number, string>([[0x7d, '➤'], [0x84, '◀'], [0x75, '▲'], [0x80, '◀'], [0x81, '▶'], [0xc6, '↺']]);
const SYM = ' !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼', SYM2 = [...'€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪ 〉∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭'];
/** Text in a sign font, as signs; null when the font is an ordinary one. */
export function signs(font: string, s: string): string | null {
  const f = font.trim().toLowerCase(), k = f === 'symbol' ? 1 : f === 'wingdings' ? 2 : f === 'webdings' ? 3 : f === 'wingdings 2' ? 4 : f === 'wingdings 3' ? 5 : 0; if (!k) return null;
  return [...s].map(ch => { let c = ch.codePointAt(0)!; if (c >= 0xf000 && c <= 0xf0ff) c -= 0xf000; if (c <= 32 || c > 255) return ch; if (k === 1) return c < 127 ? SYM[c - 32] : c >= 0xa0 ? SYM2[c - 0xa0] ?? ch : ch; const g = [WING, WEB, WING2, WING3][k - 2].get(c) ?? '▪'; return /[✂☎✉✌☝☺☹☠✈❄✝✡☪☯☸★♥☑✏✍]/u.test(g) ? `${g}\ufe0e` : g; }).join('');
}
