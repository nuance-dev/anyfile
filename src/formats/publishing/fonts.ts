// Names of typefaces to what a browser has, and how wide the words will be. Real measuring where a canvas exists, the classic Arial and Times widths where it does not.
export interface Face { css: string; weight: number; italic: boolean; k: number; key: string; own: boolean; serif: boolean; mono: boolean }

const W = [
  '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584',
  '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584',
  '250 333 408 500 500 833 778 180 333 333 500 564 250 333 250 278 500 500 500 500 500 500 500 500 500 500 278 278 564 564 564 444 921 722 667 667 722 611 556 722 722 333 389 722 611 889 722 722 556 722 667 556 611 722 722 944 722 722 611 333 278 333 469 500 333 444 500 444 500 444 333 500 500 278 278 500 278 778 500 500 500 500 333 389 278 500 500 722 500 500 444 480 200 480 541',
  '250 333 555 500 500 1000 833 278 333 333 500 570 250 333 250 278 500 500 500 500 500 500 500 500 500 500 333 333 570 570 570 500 930 722 667 722 722 667 611 778 778 389 500 778 667 944 722 778 611 778 722 556 667 722 722 1000 722 722 667 333 278 333 581 500 333 500 556 444 556 444 333 500 556 278 333 556 278 833 556 500 556 556 444 389 333 556 500 722 500 500 444 394 220 394 520',
].map(s => s.split(' ').map(Number));
const ODD: Record<string, number> = { '\u2013': 540, '\u2014': 1000, '\u2018': 240, '\u2019': 240, '\u201c': 350, '\u201d': 350, '\u2022': 350, '\u2026': 1000, '\u00a9': 740, '\u00ae': 740, '\u20ac': 540, '\u00df': 580, '\u00e6': 850, '\u00c6': 950, '\u00f8': 560, '\u2003': 1000, '\u2002': 500, '\u2009': 200, '\u200a': 100, '\u200b': 0, '\u00ad': 0, '\ufeff': 0, '\u00a0': 265 };
const guess = (t: string, f: Face) => {
  if (f.mono) return [...t].length * 600; const w = W[(f.serif ? 2 : 0) + (f.weight >= 600 ? 1 : 0)]; let n = 0;
  for (const ch of t) { let c = ch.codePointAt(0)!; if (c >= 32 && c < 127) { n += w[c - 32]; continue; } const o = ODD[ch]; if (o !== undefined) { n += o; continue; } if (c >= 0x2e80 && c < 0xfb00 && !(c >= 0xd800 && c < 0xf900)) { n += 1000; continue; } if (c >= 0x300 && c < 0x370) continue; c = ch.normalize('NFD').charCodeAt(0); n += c >= 32 && c < 127 ? w[c - 32] : 580; }
  return n;
};

let pen: OffscreenCanvasRenderingContext2D | null | undefined;
const ctx = () => { if (pen === undefined) { try { pen = typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(8, 8).getContext('2d'); } catch { pen = null; } } return pen; };
const has = new Map<string, boolean>();
function installed(name: string) {
  let h = has.get(name); if (h !== undefined) return h; const c = ctx();
  if (c) { const m = (f: string) => { c.font = `72px "${name}",${f}`; return c.measureText('mmiWQ@gfl1').width; }; h = m('monospace') === m('serif'); } else h = /^(arial|helvetica|times( new roman)?|courier( new)?)$/i.test(name);
  has.set(name, h); return h;
}

// Usual width of a face next to Arial or Times. Only used when the face itself is not on this machine.
const SERIF = /times|minion|garamond|georgia|palat|book ?antiqua|baskerville|caslon|bodoni|didot|century|schoolbook|cambria|constantia|cochin|hoefler|sabon|bembo|goudy|perpetua|charter|utopia|warnock|serif(?!.*sans)|slab|rockwell|clarendon|lubalin|museo ?slab|merriweather|playfair|lora|crimson|libre ?b|tiempos|freight ?text|chaparral|roman|antiqua|mincho|song|ming|batang|new york|bookman|souvenir|cheltenham|cooper|trajan|plantin|galliard|scotch|egyptienne|newsreader|spectral|cormorant|tinos|nimbus ?rom|caladea/i;
const MONO = /courier|mono(?!type)|consol|menlo|typewriter|fixed|code|letter ?gothic|ocr/i;
const WIDTH: [RegExp, number][] = [[/myriad/i, .93], [/verdana/i, 1.17], [/tahoma/i, 1.0], [/calibri|carlito/i, .91], [/gotham|montserrat/i, 1.12], [/gill ?sans/i, .91], [/open ?sans|noto ?sans/i, 1.05], [/lato/i, .97], [/source ?sans/i, .92], [/oswald|din ?cond/i, .76], [/bebas|league ?gothic|knockout/i, .68], [/impact|haettensch/i, .88], [/trebuchet/i, .97], [/optima|frutiger ?light/i, .97], [/avant ?garde|century ?gothic|poppins/i, 1.09], [/segoe/i, .99], [/futura/i, .96], [/franklin/i, .93], [/fira ?sans/i, 1.0], [/lucida ?(sans|grande)/i, 1.1], [/comic/i, 1.07], [/garamond|cormorant|bembo/i, .93], [/georgia|merriweather/i, 1.13], [/palat|book ?antiqua/i, 1.09], [/century|bookman/i, 1.12], [/cambria|caladea/i, 1.07], [/slab|rockwell|clarendon|lubalin/i, 1.15], [/minion/i, .99], [/caslon/i, 1.0], [/baskerville/i, 1.05]];

const WEIGHT: [RegExp, number][] = [[/thin|hairline/i, 100], [/(extra|ultra) ?light/i, 200], [/(semi|demi) ?(bold)?|semibold/i, 600], [/(extra|ultra) ?bold|heavy/i, 800], [/black|ultra(?! ?light)|\bfat/i, 900], [/bold|\bbd\b/i, 700], [/medium|\bmd\b/i, 500], [/light|\blt\b/i, 300]];
const made = new Map<string, Face>();
/** style: words such as "Bold Condensed Italic". */
export function face(name: string, style = '', bold = false, italic = false): Face {
  const id = `${name}|${style}|${bold}|${italic}`; let f = made.get(id); if (f) return f;
  let fam = name.replace(/["\\<>&;{}]/g, '').replace(/^[@*]/, '').trim(); const all = `${style} ${fam}`, weight = bold ? 700 : WEIGHT.find(w => w[0].test(style || fam))?.[1] ?? 400;
  italic ||= /ital|obli|kursiv|slant/i.test(all); const mono = MONO.test(fam), serif = !mono && SERIF.test(fam) && !/sans/i.test(fam);
  if (!installed(fam)) { const short = fam.replace(/[- ]?(MT|PS|Std|Pro|LT|ITC|BT|Regular|Roman|Bold|Italic|Light|Medium|Black|Semibold|Demi|Oblique|Book|Cond(ensed)?)\b/gi, '').replace(/MT$|PSMT$/, '').trim(); if (short.length > 2 && short !== fam && installed(short)) fam = short; }
  const own = installed(fam); let k = 1;
  if (!own) { if (!mono) k = WIDTH.find(w => w[0].test(fam))?.[1] ?? 1; if (/ultra ?comp|extra ?(cond|comp)/i.test(all)) k *= .66; else if (/compress|x?cond|\bcn\b|narrow/i.test(all)) k *= .8; else if (/semi ?cond/i.test(all)) k *= .9; else if (/extend|wide|expanded/i.test(all)) k *= 1.18; }
  const css = `${fam ? `'${fam.replace(/'/g, '')}',` : ''}${mono ? "'Courier New',Courier,monospace" : serif ? "'Times New Roman',Times,serif" : 'Arial,Helvetica,sans-serif'}`;
  f = { css, weight, italic, k, key: `${css}|${weight}|${italic}`, own, serif, mono }; made.set(id, f); return f;
}

const seen = new Map<string, number>();
/** Width at size 1, before the face's own k. */
export function wide(t: string, f: Face): number {
  if (!t) return 0; const key = `${f.key}|${t}`; let w = seen.get(key); if (w !== undefined) return w; const c = ctx();
  if (c) { c.font = `${f.italic ? 'italic ' : ''}${f.weight} 100px ${f.css}`; w = c.measureText(t).width / 100; } else w = guess(t, f) / 1000;
  if (seen.size > 60000) seen.clear(); seen.set(key, w); return w;
}
