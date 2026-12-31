import { unpack } from './glyphs.ts';
/** Letters as pen strokes. Capitals stand from 1 to 22. */
export type Stroke = { adv: number; lines: [number, number][][] };
let all: Promise<Record<string, [number, string][]>> | null = null; const made = new Map<string, Stroke[]>();
export async function strokes(name: 'futural' | 'futuram' | 'timesr' | 'timesrb' | 'gothiceng' | 'scriptc'): Promise<(c: number) => Stroke | undefined> {
  const d = await (all ??= import('./data-strokes.ts').then(async m => JSON.parse(new TextDecoder().decode(await unpack(m.default))) as Record<string, [number, string][]>)); let f = made.get(name);
  if (!f) made.set(name, f = d[name].map(([adv, s]) => ({ adv, lines: s.split('M').filter(Boolean).map(p => p.replace(/L/g, ' ').trim().split(/\s+/).map(q => q.split(',').map(Number) as [number, number])) }))); const g: Stroke[] = f!; return c => c === 32 ? { adv: 16, lines: [] } : g[c - 33];
}
