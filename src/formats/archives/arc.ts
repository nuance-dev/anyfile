// What every archive becomes here: a list of names, and a way to get one out.
import type { Entry } from '../../core/types.ts';
export interface Arc {
  files: Entry[]; read(path: string): Promise<Uint8Array> | Uint8Array;
  /** Words the maker left for people. */ note?: string;
  /** Even the names are hidden. */ sealed?: boolean;
  /** The end is missing. */ cut?: boolean;
  facts?: Record<string, string | number | undefined>;
}
export const LOCKED = 'Locked with a password';
export class Locked extends Error { constructor() { super(LOCKED); } }
/** Drop leading separators for display. */
export const tidy = (p: string) => p.replace(/^(?:\.?\/)+/, '').replace(/\/\.\//g, '/');
export const MAX_PATH = 4096;
/** Never rebase absolute names onto real members. Only a relative symlink
 * can climb, and then only as far as the archive root. An empty path is root. */
export function memberPath(name: string, from?: string): string | null {
  if (name.length > MAX_PATH || /^[\\/]/.test(name) || name.includes('\0')) return null;
  if (/(?:^|[\\/])[a-z]:/i.test(name)) return null;
  const parts = from ? from.split('/').slice(0, -1) : [];
  for (const part of name.split('/')) {
    if (!part || part === '.') continue;
    // Keep literal tar backslashes without accepting a Windows parent path.
    if (part.includes('\\') && (part.startsWith('\\') || part.split('\\').includes('..'))) return null;
    if (part === '..') {
      if (!from || !parts.length) return null;
      parts.pop();
    } else parts.push(part);
  }
  if (!parts.length) return '';
  return parts.join('/') + (/\/(?:\.)?$/.test(name) ? '/' : '');
}
/** Two files may carry one name; the later is what unpacking would leave. */
export class Shelf<T extends Entry> { readonly map = new Map<string, T>(); add(e: T) { if (this.map.size < 5e5 && e.path && e.path !== '.') this.map.set(e.path, e); } get list(): T[] { return [...this.map.values()]; } get(p: string): T { const e = this.map.get(p) ?? this.map.get(p + '/'); if (!e) throw new Error('not in here'); return e; } }
/** For the window: only what the view knows about. */
export const plain = (l: Entry[]): Entry[] => l.map(e => ({ path: e.path, size: e.size, dir: e.dir || undefined, date: e.date || undefined, encrypted: e.encrypted || undefined }));
/** Text in whatever a DOS or Windows machine of its time would have used. */
const DOS = '\u00c7\u00fc\u00e9\u00e2\u00e4\u00e0\u00e5\u00e7\u00ea\u00eb\u00e8\u00ef\u00ee\u00ec\u00c4\u00c5\u00c9\u00e6\u00c6\u00f4\u00f6\u00f2\u00fb\u00f9\u00ff\u00d6\u00dc\u00a2\u00a3\u00a5\u20a7\u0192\u00e1\u00ed\u00f3\u00fa\u00f1\u00d1\u00aa\u00ba\u00bf\u2310\u00ac\u00bd\u00bc\u00a1\u00ab\u00bb\u2591\u2592\u2593\u2502\u2524\u2561\u2562\u2556\u2555\u2563\u2551\u2557\u255d\u255c\u255b\u2510\u2514\u2534\u252c\u251c\u2500\u253c\u255e\u255f\u255a\u2554\u2569\u2566\u2560\u2550\u256c\u2567\u2568\u2564\u2565\u2559\u2558\u2552\u2553\u256b\u256a\u2518\u250c\u2588\u2584\u258c\u2590\u2580\u03b1\u00df\u0393\u03c0\u03a3\u03c3\u00b5\u03c4\u03a6\u0398\u03a9\u03b4\u221e\u03c6\u03b5\u2229\u2261\u00b1\u2265\u2264\u2320\u2321\u00f7\u2248\u00b0\u2219\u00b7\u221a\u207f\u00b2\u25a0\u00a0';
const strict = new TextDecoder('utf-8', { fatal: true });
export function names(raw: Uint8Array[]): string[] {
  let jp: TextDecoder | null = null; const plainText = raw.every(b => b.every(c => c < 128)); if (plainText) return raw.map(b => String.fromCharCode(...b.subarray(0, MAX_PATH)));
  // Kana in the bytes settle that it is Japanese; nothing else is guessed.
  if (raw.some(b => { try { strict.decode(b); return false; } catch { for (let i = 0; i + 1 < b.length; i++) if (b[i] === 0x82 && b[i + 1] >= 0x9f && b[i + 1] <= 0xf1 && b[i + 2] !== 0x20 && (b[i + 2] ?? 0x82) >= 0x81 || b[i] === 0x83 && b[i + 1] >= 0x40 && b[i + 1] <= 0x96 && (b[i + 2] ?? 0x83) >= 0x81) return true; return false; } })) { try { const d = new TextDecoder('shift_jis', { fatal: true }); for (const b of raw) try { strict.decode(b); } catch { d.decode(b); } jp = d; } catch { /* not Japanese after all */ } }
  return raw.map(b => { try { return strict.decode(b); } catch { return jp ? jp.decode(b) : Array.from(b, c => c < 128 ? String.fromCharCode(c) : DOS[c - 128]).join(''); } });
}
