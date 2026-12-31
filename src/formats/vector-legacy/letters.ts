// Old fonts kept pictures and Greek where letters are. These tables say what was meant.
const enc = new Map<number, string>([[0, 'windows-1252'], [1, 'windows-1252'], [77, 'macintosh'], [128, 'shift_jis'], [129, 'euc-kr'], [130, 'euc-kr'], [134, 'gbk'], [136, 'big5'], [161, 'windows-1253'], [162, 'windows-1254'], [163, 'windows-1258'], [177, 'windows-1255'], [178, 'windows-1256'], [186, 'windows-1257'], [204, 'windows-1251'], [222, 'windows-874'], [238, 'windows-1250']]);
const SYM = ' !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼', SYM2 = '€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪ 〉∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭';
const WING: Record<number, string> = { 0x6c: '●', 0x6e: '■', 0x6f: '□', 0x71: '❑', 0x72: '❒', 0x73: '⬧', 0x74: '⧫', 0x75: '◆', 0x76: '❖', 0x77: '⬥', 0x9f: '•', 0xa7: '▪', 0xa8: '◻', 0xd8: '➢', 0xe0: '→', 0xdf: '←', 0xe1: '↑', 0xe2: '↓', 0xe8: '➔', 0xf0: '⇨', 0xfb: '✗', 0xfc: '✓', 0xfd: '☒', 0xfe: '☑', 0x4a: '☺', 0x4c: '☹', 0x46: '☞', 0x45: '☜', 0x47: '☝', 0x48: '☟', 0x22: '✂', 0x28: '☎', 0x2a: '✉', 0x36: '⌛', 0x3a: '🖥', 0xab: '★', 0xb2: '✧', 0x54: '❄', 0x52: '☼', 0x20: ' ' };
export const isSymbol = (font = '') => /^symbol/i.test(font.trim()) ? 1 : /^(wingdings|zapf ?dingbats|webdings)/i.test(font.trim()) ? 2 : 0;
export function letters(s: string, font = ''): string {
  const k = isSymbol(font); if (!k) return /[\uf020-\uf0ff]/.test(s) ? s.replace(/[\uf020-\uf07e]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xf000)) : s;
  return [...s].map(ch => { let c = ch.charCodeAt(0); if (c >= 0xf000 && c <= 0xf0ff) c -= 0xf000; if (c > 255) return ch; if (k === 1) return c >= 32 && c < 127 ? SYM[c - 32] : c >= 0xa0 ? [...SYM2][c - 0xa0] ?? ch : ch; return WING[c] ?? '•'; }).join('');
}
export function decode(b: Uint8Array, charset = 0): string { return new TextDecoder(enc.get(charset) ?? (charset === 2 ? 'latin1' : 'windows-1252')).decode(b); }
