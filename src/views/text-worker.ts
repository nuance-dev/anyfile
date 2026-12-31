// Colours text away from the window, so typing size, scrolling and finding never wait for it.
import { grammar, known } from './text-tokens.ts';
type Paint = Awaited<ReturnType<typeof grammar>>; type Stack = Parameters<Paint>[1];
let paint: Paint | null = null, stacks: Stack[] = [null], session = 0;
const guess = (head: string) => { const m = /^#!.*?\b(?:env\s+(?:-S\s+)?)?([a-z]+)[\d.]*(?:\s|$)/m.exec(head.slice(0, 200)); if (head.startsWith('#!') && m) return known(({ node: 'javascript', deno: 'typescript', bun: 'typescript', sh: 'bash', dash: 'bash', ksh: 'bash' } as Record<string, string>)[m[1]] ?? m[1]); if (/^\s*<\?xml/.test(head)) return 'xml'; if (/^\s*<!doctype html/i.test(head)) return 'html'; if (/^\s*[[{]\s*["{[]/.test(head)) return 'json'; if (/^(diff --git|--- .+\n\+\+\+ )/.test(head)) return 'diff'; };
if (typeof window === 'undefined') self.onmessage = async ({ data: m }) => {
  if (m.open) {
    session = m.open; paint = null; stacks = [null]; let lang: string | undefined;
    try { lang = m.lang ? known(m.lang) : known(m.ext) ?? guess(m.head); if (lang) { const p = await grammar(lang); if (session === m.open) paint = p; } } catch (e) { lang = undefined; console.info('[text]', String(e)); }
    return postMessage({ s: m.open, opened: true, lang });
  }
  if (m.s !== session || !paint) return;
  const exact = m.k < stacks.length; let st: Stack = exact ? stacks[m.k] : null;
  try { if (!exact && m.before) st = paint(m.before, null).stack; const r = paint(m.text, st); if (exact) stacks[m.k + 1] = r.stack; postMessage({ s: m.s, k: m.k, tokens: r.tokens, exact }, { transfer: [r.tokens.buffer] }); }
  catch { if (exact) stacks[m.k + 1] = st; postMessage({ s: m.s, k: m.k, tokens: new Uint32Array([0, 0]), exact }); }
};
export default () => ({});
