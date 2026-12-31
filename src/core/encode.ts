// Text back to bytes, in the encoding it came in. Only for text that is the whole file, letter for letter: anything else would lose something when it is saved.
import { decodeText } from './bytes.ts';
import type { Bytes } from './types.ts';

const same = (a: Bytes, b: Bytes) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
const glue = (lead: Bytes, b: Bytes) => { if (!lead.length) return b; const o = new Uint8Array(lead.length + b.length); o.set(lead); o.set(b, lead.length); return o; };
const wide = (t: string, le: boolean) => { const b = new Uint8Array(t.length * 2), v = new DataView(b.buffer); for (let i = 0; i < t.length; i++) v.setUint16(i * 2, t.charCodeAt(i), le); return b; };
function old(name: string) {
  const from = new Map<string, number>(); [...new TextDecoder(name).decode(Uint8Array.from({ length: 256 }, (_, i) => i))].forEach((c, i) => from.set(c, i));
  return (t: string) => { const o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) { const b = from.get(t[i]); if (b === undefined) throw new Error(`“${String.fromCodePoint(t.codePointAt(i)!)}” does not exist in the old encoding of this file.`); o[i] = b; } return o; };
}
/** The file as it is, when this text is that file but for its line ends and the space around it. */
export function whole(text: string, bytes: Bytes): string { if (text.length > bytes.length || bytes.length > 2e7) return text; const own = decodeText(bytes); if (own === text) return text; const flat = (s: string) => s.replace(/\r\n?/g, '\n').trim(); return flat(own) === flat(text) ? own : text; }
/** Null when the text is not the file itself. */
export function encoder(text: string, bytes: Bytes): ((t: string) => Bytes) | null {
  if (text.length > bytes.length) return null; const plain = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text, b = bytes, bom = (t: string) => t.charCodeAt(0) === 0xfeff ? t.slice(1) : t;
  const ways: [number, (t: string) => Bytes][] = b[0] === 0xff && b[1] === 0xfe ? [[2, t => wide(t, true)]] : b[0] === 0xfe && b[1] === 0xff ? [[2, t => wide(t, false)]] : [[b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 3 : 0, t => new TextEncoder().encode(t)]];
  if (!ways[0][0] && bytes.length < 5e7) { if (b.subarray(0, 64).includes(0)) ways.push([0, t => wide(t, true)], [0, t => wide(t, false)]); else for (const n of ['windows-1252', 'windows-1251', 'koi8-r', 'ibm866', 'windows-1253']) ways.push([0, old(n)]); }
  for (const [n, f] of ways) { const lead = b.slice(0, n), go = (t: string) => glue(lead, f(bom(t))); try { if (same(go(plain), b)) return go; } catch { /* not this one */ } } return null;
}
