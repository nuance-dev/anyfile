// Lists in brackets, the shape of KiCad, Specctra and LibrePCB files.
import type { Pt } from './ink.ts';
export type S = (string | S)[];
export function parse(t: string, quote = '"'): S {
  const root: S = [], stack: S[] = [root]; let i = 0; const n = t.length;
  while (i < n) {
    const c = t.charCodeAt(i);
    if (c <= 32) { i++; continue; }
    if (c === 40) { const l: S = []; stack[stack.length - 1].push(l); stack.push(l); if (stack.length > 400) throw new Error('This file is nested too deeply.'); i++; continue; }
    if (c === 41) { if (stack.length > 1) stack.pop(); i++; continue; }
    // Specctra names its own quote: (string_quote ")
    if (t[i] === quote && !(typeof stack[stack.length - 1][0] === 'string' && stack[stack.length - 1][0] === 'string_quote')) { let j = i + 1, s = ''; while (j < n && t[j] !== quote) { if (t[j] === '\\' && quote === '"') { const e = t[j + 1]; s += t.slice(i + 1, j) + (e === 'n' ? '\n' : e === 't' ? '\t' : e === 'r' ? '' : e ?? ''); j += 2; i = j - 1; } else j++; } stack[stack.length - 1].push(s + t.slice(i + 1, j)); i = j + 1; continue; }
    let j = i + 1; while (j < n) { const d = t.charCodeAt(j); if (d <= 32 || d === 40 || d === 41) break; j++; } stack[stack.length - 1].push(t.slice(i, j)); i = j;
  }
  return root;
}
export const isL = (x: string | S | undefined): x is S => Array.isArray(x);
export const one = (l: S | undefined, name: string): S | undefined => { if (l) for (const k of l) if (typeof k !== 'string' && k[0] === name) return k; };
export const all = (l: S | undefined, name: string): S[] => (l ?? []).filter((k): k is S => typeof k !== 'string' && k[0] === name);
export const num = (l: S | undefined, i = 1, or = 0) => { const v = l && typeof l[i] === 'string' ? parseFloat(l[i] as string) : NaN; return Number.isFinite(v) ? v : or; };
export const str = (l: S | undefined, i = 1) => l && typeof l[i] === 'string' ? l[i] as string : '';
export const pt = (l: S | undefined): Pt => [num(l, 1), num(l, 2)];
/** A flag in any of its spellings: hide, (hide), (hide yes). */
export const flag = (l: S | undefined, name: string) => { if (!l) return false; if (l.includes(name)) return true; const k = one(l, name); return !!k && k[1] !== 'no' && k[1] !== 'false'; };
