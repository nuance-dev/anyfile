// Changing a table that is written as text. Only the changed cells are written anew; every other letter of the file stays where it was.
import { encoder } from '../../core/encode.ts';
import type { Bytes, Change, Editor } from '../../core/types.ts';
import { rows, type Dialect } from './delimited.ts';

/** first: which row of the file the first row of the view is; -1 when that one stood in a comment. */
export function editor(t: string, bytes: Bytes, look: Dialect, from: number, first: number, lock = 0): Editor {
  const { d, esc, q = '"' } = look; let code: ReturnType<typeof encoder> | undefined, spans: number[][] | null = null, was: string[][] = []; const now = new Map<number, Map<number, string>>(), done: Step[][] = [], gone: Step[][] = []; type Step = { r: number; c: number; a: string; b: string };
  const load = () => { if (!spans) { spans = []; was = rows(t, look, from, undefined, undefined, false, spans).rows; } return spans; };
  const get = (r: number, c: number) => { load(); return now.get(r)?.get(c) ?? was[r]?.[c] ?? ''; }, put = (r: number, c: number, v: string) => { let m = now.get(r); if (!m) now.set(r, m = new Map()); if (v === (was[r]?.[c] ?? '')) m.delete(c); else m.set(c, v); };
  const play = (l: Step[], back: boolean): Change[] => l.map(({ r, c, a, b }) => { const v = back ? a : b; put(r, c, v); return { s: 0, r: r - first, c, v }; });
  const cell = (v: string, quoted: boolean, start: boolean) => quoted || v.includes(d) || v.includes(q) || /[\r\n]|^\s|\s$/.test(v) || start && v[0] === '#' ? q + (esc ? v.replace(/(["'\\])/g, m => m === q || m === '\\' ? '\\' + m : m) : v.replaceAll(q, q + q)) + q : v;
  return {
    raw: (_, r, c) => get(r + first, c),
    set(l) { if (l.some(x => x.r < lock)) throw new Error('This line is part of a comment.'); if (code === undefined) code = encoder(t, bytes); if (!code) throw new Error('This file is in an encoding that can only be read here.'); const step = l.map(x => ({ r: x.r + first, c: x.c, a: get(x.r + first, x.c), b: x.t })).filter(x => x.a !== x.b); if (!step.length) return []; done.push(step); gone.length = 0; return play(step, false); },
    undo() { const l = done.pop(); if (!l) return null; gone.push(l); return play(l, true); }, redo() { const l = gone.pop(); if (!l) return null; done.push(l); return play(l, false); },
    save() {
      code ??= encoder(t, bytes); if (!code) throw new Error('This file is in an encoding that can only be read here.'); const at = load(), eol = /\r\n|\n|\r/.exec(t)?.[0] ?? '\n', out: string[] = []; let p = 0, more = '', last = -1;
      for (const [r, m] of [...now].sort((a, b) => a[0] - b[0])) {
        if (!m.size) continue; const s = at[r]; if (!s) { last = Math.max(last, r); continue; } const n = s.length / 2, cs = [...m].sort((a, b) => a[0] - b[0]); let tail = '', have = n;
        for (const [c, v] of cs) { if (c < n) { const a = s[c * 2], z = s[c * 2 + 1]; out.push(t.slice(p, a), cell(v, t.slice(a, z).trimStart()[0] === q, !c)); p = z; } else if (v !== '') { tail += d.repeat(c - have + 1) + cell(v, false, false); have = c + 1; } }
        if (tail) { const z = s[s.length - 1]; if (z > p) { out.push(t.slice(p, z)); p = z; } out.push(tail); }
      }
      if (last >= at.length) { const w = was.length ? was[was.length - 1].length : 1; for (let r = at.length; r <= last; r++) { const m = now.get(r), n = Math.max(w, m ? Math.max(-1, ...m.keys()) + 1 : 0); more += eol + Array.from({ length: n }, (_, c) => cell(m?.get(c) ?? '', false, !c)).join(d); } }
      let end = t.slice(p); if (more) { const shut = /(\r\n|\n|\r)$/.exec(end)?.[0] ?? ''; end = end.slice(0, end.length - shut.length) + (t.trim() ? more : more.slice(eol.length)) + shut; } out.push(end); return code(out.join(''));
    },
  };
}
