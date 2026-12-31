// Turns a stretch of text into [offset, role] pairs. Runs in text-worker.ts; kept apart so it can be measured on its own.
import { createHighlighterCore, type HighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { bundledLanguages, bundledLanguagesInfo } from 'shiki/langs';
import { roleOf, theme } from './text-theme.ts';

const LONG = 2000;
/** Where to cut a line that has no end: after something that rarely sits inside a string. Used for tokens and for chunks, so it must be a pure function of the text. */
export function cut(t: string, from: number, max = LONG) {
  const s = t.slice(from + (max >> 1), from + max); if (s.length < max - (max >> 1)) return Math.min(t.length, from + max);
  for (const m of [',"', '{"', ';', '}', '>', ' ']) { const i = s.lastIndexOf(m); if (i >= 0) return from + (max >> 1) + i + 1; }
  return from + max;
}
type Stack = Parameters<ReturnType<HighlighterCore['getLanguage']>['tokenizeLine2']>[1];
let core: Promise<HighlighterCore> | undefined; const names = new Map<string, string>(); for (const l of bundledLanguagesInfo) { names.set(l.id, l.id); for (const a of l.aliases ?? []) if (!names.has(a)) names.set(a, l.id); }
/** The Shiki id for a name or file extension, if there is one. */
export const known = (s: string | undefined) => s ? names.get(s.toLowerCase()) : undefined;

export async function grammar(lang: string) {
  const h = await (core ??= createHighlighterCore({ themes: [theme], langs: [], engine: createJavaScriptRegexEngine({ forgiving: true }), warnings: false }));
  await h.loadLanguage(bundledLanguages[lang as keyof typeof bundledLanguages]); const g = h.getLanguage(lang), roles = h.setTheme('muestro').colorMap.map(roleOf);
  return (text: string, stack: Stack): { tokens: Uint32Array; stack: Stack } => {
    let out = new Uint32Array(4096), n = 0, last = -1, at = 0;
    while (at < text.length) {
      let nl = text.indexOf('\n', at); if (nl < 0) nl = text.length; const end = nl - at > LONG ? cut(text, at) : nl, r = g.tokenizeLine2(text.slice(at, end).replace(/\r$/, ''), stack, 400); stack = r.ruleStack;
      const put = (p: number, role: number) => { if (role === last) return; last = role; if (n + 2 > out.length) { const b = new Uint32Array(out.length * 2); b.set(out); out = b; } out[n++] = p; out[n++] = role; };
      const place = lang === 'asm' ? /^\s*[\da-f]{4,16}(?=\s{2})/i.exec(text.slice(at, Math.min(end, at + 40)))?.[0].length ?? 0 : 0; if (place) put(at, 1);   // the column of addresses in a listing is quiet, whatever its digits look like
      for (let i = 0; i < r.tokens.length; i += 2) { if (place && (r.tokens[i + 2] ?? Infinity) <= place) continue; put(at + Math.max(place, r.tokens[i]), roles[r.tokens[i + 1] >>> 15 & 511]); }
      at = end === nl ? nl + 1 : end;
    }
    return { tokens: out.slice(0, n), stack };
  };
}
export default () => ({});
