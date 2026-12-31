import type { Bytes } from '../../core/types.ts';
// The upper half of the DOS code pages a browser does not know.
const HIGH: Record<number, string> = {
  437: 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0',
  850: 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0',
  852: 'ÇüéâäůćçłëŐőîŹÄĆÉĹĺôöĽľŚśÖÜŤťŁ×čáíóúĄąŽžĘę¬źČş«»░▒▓│┤ÁÂĚŞ╣║╗╝Żż┐└┴┬├─┼Ăă╚╔╩╦╠═╬¤đĐĎËďŇÍÎě┘┌█▄ŢŮ▀ÓßÔŃńňŠšŔÚŕŰýÝţ´\u00ad˝˛ˇ˘§÷¸°¨˙űŘř■\u00a0',
};
const NAME: Record<number, string> = { 866: 'ibm866', 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 10000: 'macintosh', 65001: 'utf-8' };
export type Decode = (b: Bytes) => string;
export function codepage(cp: number): Decode {
  const high = HIGH[cp]; if (high) return b => { let s = ''; for (let i = 0; i < b.length; i++) s += b[i] < 128 ? String.fromCharCode(b[i]) : high[b[i] - 128]; return s; };
  const d = new TextDecoder(NAME[cp] ?? (cp >= 1250 && cp <= 1258 ? `windows-${cp}` : 'windows-1252')); return b => d.decode(b);
}
const letter = (c: number) => c >= 65 && c <= 90 || c >= 97 && c <= 122 || c >= 0xc0;
/** Bytes that stand where Windows has curly quotes, dashes and dots, and where a DOS letter would make no word. */
function marks(b: Bytes) { let n = 0; for (let i = 1; i + 1 < b.length; i++) { const c = b[i], p = b[i - 1], q = b[i + 1]; if (c === 0x85 && letter(p) && q >= 65 && q <= 90 && p >= 97 || c === 0x92 && letter(p) && (q | 32) === 115 && !letter(b[i + 2] ?? 32) || c === 0x93 && p <= 32 && letter(q) || c === 0x94 && p > 32 && q <= 32 && !letter(p) || (c === 0x96 || c === 0x97) && p === 32 && q === 32) n++; } return n; }
/** For files that do not say: UTF-8 when it holds, DOS when the bytes sit where only DOS puts letters, else Windows. */
export function likely(sample: Bytes): Decode {
  let low = 0, high = 0; for (const c of sample) if (c >= 0x80 && c <= 0xa5) low++; else if (c >= 0xc0) high++; high += marks(sample) * 2; if (!low && !high) return codepage(1252);
  try { new TextDecoder('utf-8', { fatal: true }).decode(sample, { stream: true }); return codepage(65001); } catch { return codepage(low > high ? 437 : 1252); }
}
