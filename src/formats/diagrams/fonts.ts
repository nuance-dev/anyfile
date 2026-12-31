// The handwriting some programs are known by. Each font is loaded only when a drawing uses it.
import type { Line, Run } from './ink.ts';
import { width } from './ink.ts';
interface Data { w: number[]; data: string; up: number; down: number }
const FILES: Record<string, () => Promise<Data>> = { excalifont: () => import('./fonts/excalifont.ts'), virgil: () => import('./fonts/virgil.ts'), cascadia: () => import('./fonts/cascadia.ts'), nunito: () => import('./fonts/nunito.ts'), shantell: () => import('./fonts/shantell.ts'), 'shantell-bold': () => import('./fonts/shantell-bold.ts'), 'plex-sans': () => import('./fonts/plex-sans.ts'), 'plex-serif': () => import('./fonts/plex-serif.ts'), 'plex-mono': () => import('./fonts/plex-mono.ts') };
export class Face {
  readonly name: string; readonly d: Data; readonly bold?: Data;
  constructor(name: string, d: Data, bold?: Data) { this.name = name; this.d = d; this.bold = bold; }
  get up() { return this.d.up; } get down() { return this.d.down; }
  get css() { return `@font-face{font-family:'${this.name}';src:url(data:font/woff2;base64,${this.d.data}) format('woff2');font-weight:${this.bold ? 400 : '100 900'}}${this.bold ? `@font-face{font-family:'${this.name}';src:url(data:font/woff2;base64,${this.bold.data}) format('woff2');font-weight:600 900}` : ''}`; }
  width(s: string, size: number, b?: boolean) { let n = 0; const w = (b && this.bold ? this.bold : this.d).w; for (const c of s) { const k = c.codePointAt(0)!; n += w[k - 32] ? w[k - 32] * size / 1000 : width(c, size); } return n; }
  /** Breaks runs into lines no wider than max. */
  wrap(runs: Run[], size: number, max: number, lh: number): Line[] {
    const out: Line[] = []; let line: Line = { runs: [], w: 0, h: size * lh }, tail = 0; const end = () => { line.w -= tail; out.push(line); line = { runs: [], w: 0, h: size * lh }; tail = 0; };
    for (const r of runs) r.t.split('\n').forEach((p, i) => { if (i) end(); for (let word of p.match(/\S+\s*|\s+/g) ?? []) { let w = this.width(word.trimEnd(), size, r.b); if (line.w && line.w + w > max + .5) end(); while (w > max + .5 && word.length > 1) { let n = 1; while (n < word.length && this.width(word.slice(0, n + 1), size, r.b) <= max) n++; line.runs.push({ ...r, t: word.slice(0, n) }); line.w = this.width(word.slice(0, n), size, r.b); end(); word = word.slice(n); w = this.width(word.trimEnd(), size, r.b); } const full = this.width(word, size, r.b), q = line.runs[line.runs.length - 1]; tail = full - w; if (q && q.b === r.b && q.i === r.i && q.u === r.u && q.s === r.s && q.color === r.color) q.t += word; else line.runs.push({ ...r, t: word }); line.w += full; } });
    end(); return out;
  }
}
const got = new Map<string, Promise<Face>>();
export const face = (n: string): Promise<Face> => { let f = got.get(n); if (!f) got.set(n, f = (async () => new Face(n, await (FILES[n] ?? FILES['plex-sans'])(), FILES[`${n}-bold`] ? await FILES[`${n}-bold`]() : undefined))()); return f; };
