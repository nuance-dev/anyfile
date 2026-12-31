import type { Bytes } from '../../core/types.ts';
const CS: Record<number, string> = { 77: 'macintosh', 128: 'shift_jis', 129: 'euc-kr', 130: 'euc-kr', 134: 'gb18030', 136: 'big5', 161: 'windows-1253', 162: 'windows-1254', 163: 'windows-1258', 177: 'windows-1255', 178: 'windows-1256', 186: 'windows-1257', 204: 'windows-1251', 222: 'windows-874', 238: 'windows-1250' };
const CP: Record<number, string> = { 10000: 'macintosh', 10007: 'x-mac-cyrillic', 932: 'shift_jis', 936: 'gb18030', 949: 'euc-kr', 950: 'big5', 874: 'windows-874', 866: 'ibm866', 65001: 'utf-8', 20866: 'koi8-r', 1361: 'euc-kr' };
const made = new Map<string, TextDecoder>(); export const dec = (n: string) => { let d = made.get(n); if (!d) made.set(n, d = new TextDecoder(n)); return d; };
export const ofCharset = (c: number) => CS[c] ?? 'windows-1252';
export const ofCodepage = (c: number) => CP[c] ?? (c >= 1250 && c <= 1258 ? `windows-${c}` : 'windows-1252');
export const LANG: Record<number, string> = { 1: 'windows-1256', 2: 'windows-1251', 4: 'gb18030', 5: 'windows-1250', 8: 'windows-1253', 13: 'windows-1255', 14: 'windows-1250', 17: 'shift_jis', 18: 'euc-kr', 21: 'windows-1250', 24: 'windows-1250', 25: 'windows-1251', 30: 'windows-874', 31: 'windows-1254', 34: 'windows-1251', 36: 'windows-1250' };
const HI = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0', US = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0', LOW = '\0☺☻♥♦♣♠•◘○\n♂♀\r♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼';
/** The letters of DOS: code page 437, or 850 when the text plainly uses its accents. */
export const dos = (b: Bytes, wide = false) => { const t = wide ? HI : US; let s = ''; for (let i = 0; i < b.length; i++) { const c = b[i]; s += c >= 128 ? t[c - 128] : c < 32 && c !== 9 && c !== 10 && c !== 13 ? LOW[c] : String.fromCharCode(c); } return s; };
