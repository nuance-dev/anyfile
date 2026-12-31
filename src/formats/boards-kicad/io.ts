import { Zip } from '../../core/bytes.ts';
export { decodeText, Zip } from '../../core/bytes.ts';
export const unzip = (b: Uint8Array) => { try { return new Zip(b); } catch { throw new Error('This package is cut short or damaged.'); } };
export const looksLike = {
  gerber: (t: string) => { const h = t.slice(0, 6000); return /%(?:FS[LTDAI]*X\d\dY\d\d|MO(?:MM|IN)\*|ADD\d+|AM[\w$]+\*)/.test(h.replace(/[\r\n]/g, '')) || /^(?:G04|%)/.test(h.trim()) && /D0?[123]\*/.test(h); },
  drill: (t: string) => { const h = t.slice(0, 6000); return !/%(?:FS|MO|AD)/.test(h) && (/^\s*(?:;[^\n]*\r?\n\s*)*M48\s/.test(h) || /^\s*%?\s*(?:;[^\n]*\r?\n\s*)*T0*1(?:C[\d.]+)?\s[^]*?^X[+-]?[\d.]+Y/m.test(h)); },
};
