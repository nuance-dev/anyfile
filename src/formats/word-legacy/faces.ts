// Typefaces by name: what to ask the reader's machine for, and how wide the words will be.
import { signs } from '../publishing/symbols.ts';

const SERIF = '"Times New Roman", Times, "Liberation Serif", serif', SANS = 'Arial, Helvetica, "Liberation Sans", sans-serif', MONO = '"Courier New", Courier, "Liberation Mono", monospace';
const mono = /courier|mono|consol|terminal|fixed|typewriter|prestige|letter ?gothic|line ?printer|pica\b|elite|lucida (console|sans typewriter)|\boem\b|monaco/i;
const sans = /arial|helv|swiss|univers|verdana|tahoma|calibri|trebuchet|geneva|chicago|gothic|sans|futura|optima|frutiger|gill|avant|impact|haettenschweiler|system|segoe|lucida|franklin|comic|humanist|kabel|antique olive|albertus|modern|eurostile|zurich|myriad|candara|corbel|charcoal|espy|\bmssans/i;
const script = /script|chancery|corsiva|coronet|brush|handwriting|mistral|zapfino|kristen|bradley/i;
const cache = new Map<string, string>();
export const kindOf = (f: string): 'mono' | 'sans' | 'serif' => mono.test(f) ? 'mono' : sans.test(f) ? 'sans' : 'serif';
const SAME: [RegExp, string][] = [[/^(tms ?rmn|times|cg times|dutch|times new roman|roman|tmsrmn|timesnewroman(ps)?(mt)?)$/i, SERIF], [/^(helv|helvetica|arial|swiss|univers|cg times|geneva|ms sans serif|system)$/i, SANS], [/^(courier|courier new|terminal|pica|elite|line ?printer|modern [a-e])$/i, MONO]];
export function css(font: string): string {
  let r = cache.get(font); if (r) return r; const f = font.replace(/["\\<>;{}\u0000-\u001f]/g, '').replace(/ (CE|Cyr|Greek|Tur|Baltic|\(Hebrew\)|\(Arabic\)|\(Vietnamese\))$/, '').trim();
  const k = kindOf(f); r = SAME.find(([re]) => re.test(f))?.[1] ?? (f && !isSigns(f) ? `"${f}", ` : '') + (script.test(f) ? 'cursive' : k === 'mono' ? MONO : k === 'sans' ? SANS : SERIF); if (cache.size > 999) cache.clear(); cache.set(font, r); return r;
}

/** Wingdings, code by code: its own sign where the common typefaces have it, else the nearest one they do have. */
const WING = new Map<number, string>(); for (const [at, row] of [
  [0x21, '✏ ✂ ✁ 👓 🔔 📖 🕯 ☎ ✆ ✉ ✉ 📪 📫 📬 📭 📁 📂 📄 📃 📑 🗄 ⌛ ⌨ 🖱 🖲 🖥 🖴 💾 💾 ✇ ✍'],
  [0x40, '✍ ✌ 👌 👍 👎 ☜ ☞ ☝ ☟ ✋ ☺ 😐 ☹ 💣 ☠ ⚐ ⚑ ✈ ☼ 💧 ❄ ✝ ✞ ✟ ✠ ✡ ☪ ☯ ॐ ☸ ♈ ♉'],
  [0x60, '♊ ♋ ♌ ♍ ♎ ♏ ♐ ♑ ♒ ♓ & & ● ❍ ■ □ ❐ ❑ ❒ ⬧ ⧫ ◆ ❖ ⬥ ⌧ ⍓ ⌘ ❀ ✿ ❝ ❞'],
  [0x80, '⓪ ① ② ③ ④ ⑤ ⑥ ⑦ ⑧ ⑨ ⑩ ⓿ ❶ ❷ ❸ ❹ ❺ ❻ ❼ ❽ ❾ ❿ ❧ ☙ ☙ ❧ ❧ ☙ ☙ ❧ · •'],
  [0xa0, '▪ ○ ○ ○ ◉ ◎ ○ ▪ ◻ ✦ ✦ ★ ✶ ✴ ✹ ✵ ⌖ ⌖ ⟡ ⌑ ⌑ ✪ ✰ 🕐 🕑 🕒 🕓 🕔 🕕 🕖 🕗 🕘'],
  [0xc0, '🕙 🕚 🕛 ↲ ↳ ↰ ↱ ↵ ↴ ↶ ↷ ❦ ❧ ❦ ❧ ❦ ❧ ❦ ❧ ❦ ❧ ⌫ ⌦ ⮘ ➢ ⮙ ⮛ ⮈ ➲ ⮉ ⮋ ←'],
  [0xe0, '→ ↑ ↓ ↖ ↗ ↙ ↘ ← ➔ ↑ ↓ ↖ ↗ ↙ ↘ ⇦ ⇨ ⇧ ⇩ ⬄ ⇳ ⇖ ⇗ ⇙ ⇘ ▭ ▫ ✗ ✓ ☒ ☑ ⊞'],
] as const) row.split(' ').forEach((c, i) => WING.set(at + i, c));
/** Signs that double as emoji stay ink on paper, as the typeface drew them. */
const ink = (c: string) => c > '\u2000' && /\p{Emoji}/u.test(c) ? c + '\ufe0e' : c;
export const wingding = (n: number) => { const c = WING.get(n); return c && ink(c); };
const CP = '€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ';   // letters already read as Windows text go back to their numbers
export const isSigns = (f: string) => /^(symbol|wingdings|webdings|(itc )?zapf ?dingbats|monotype sorts|marlett|ms outlook|marvosym)/i.test(f);
/** Picture fonts keep their signs under ordinary letters. What has no counterpart in Unicode becomes a small square, never a wrong letter. */
export function unsign(font: string, s: string): string {
  if (!isSigns(font)) return s; const raw = [...s].map(c => { const n = c.codePointAt(0)!; return n >= 0xf000 && n <= 0xf0ff ? String.fromCharCode(n - 0xf000) : c; }).join('');
  if (/^wingdings(?! ?[23])/i.test(font)) return [...raw].map(c => { const k = c > 'ÿ' ? CP.indexOf(c) : -1; return c <= ' ' ? c : wingding(k < 0 ? c.codePointAt(0)! : 0x80 + k) ?? '▫'; }).join('');
  if (/^symbol/i.test(font)) return signs('Symbol', raw) ?? raw; if (/dingbats|sorts/i.test(font)) return signs('ZapfDingbats', raw) ?? raw;
  return [...raw].map(c => c <= ' ' ? c : '▫').join('');
}

// Widths of the printable ASCII letters in thousandths, from Helvetica's and Times' published metrics. Only used to find the next tab stop.
const H = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const T = [250, 333, 408, 500, 500, 833, 778, 180, 333, 333, 500, 564, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 278, 278, 564, 564, 564, 444, 921, 722, 667, 667, 722, 611, 556, 722, 722, 333, 389, 722, 611, 889, 722, 722, 556, 722, 667, 556, 611, 722, 722, 944, 722, 722, 611, 333, 278, 333, 469, 500, 333, 444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541];
export function wide(s: string, font: string, size: number, bold = false): number { const k = kindOf(font), w = k === 'sans' ? H : T; let n = 0; if (k === 'mono') return [...s].length * size * .6; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); n += w[c - 32] ?? (c > 0x2e80 ? 1000 : c === 0xa0 ? w[0] : 530); } return n * size / 1000 * (bold ? 1.055 : 1) * (/verdana/i.test(font) ? 1.14 : /narrow/i.test(font) ? .82 : 1); }
