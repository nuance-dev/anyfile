// Keep the author's words as plain text. Do not read the finished SVG back.
import type { Page } from '../../core/types.ts';
import type { Graph } from './graph.ts';
import type { Run } from './ink.ts';

const clip = (s: string, n: number) => s.length > n ? s.slice(0, n) + '…' : s;
export function description(src: string): Page['description'] {
  const title = /^[ \t]*accTitle[ \t]*:(.*)$/mi.exec(src)?.[1];
  const line = /^[ \t]*accDescr[ \t]*:(.*)$/mi.exec(src)?.[1];
  const start = /^[ \t]*accDescr[ \t]*\{/mi.exec(src);
  const from = start ? start.index + start[0].length : 0, end = start ? src.indexOf('}', from) : -1;
  const text = (line ?? (end >= 0 ? src.slice(from, end) : '')).trim();
  if (title?.trim() || text) return { title: clip(title?.trim() ?? '', 200), text: clip(text, 2000) };
}

/** Accessible reading order for flowcharts, including boxes without connections. */
export function flowWords(g: Graph) {
  const words = (label?: string | Run[]) => {
    if (typeof label === 'string') return clip(label, 120);
    let s = '';
    for (const run of label?.slice(0, 121) ?? []) { s += run.t.slice(0, 121); if (s.length > 120) break; }
    return clip(s, 120).trim();
  };
  const name = (id: string) => words((g.nodes.get(id) ?? g.groups.get(id))?.label) || clip(id, 120);
  const items: string[] = [];
  for (const n of g.nodes.values()) {
    if (items.length === 64) { items.push('More nodes omitted.'); break; }
    items.push(n.group ? `${name(n.id)} in ${name(n.group)}` : name(n.id));
  }
  let links = 0;
  for (const e of g.edges) {
    if (!e.points || e.hidden) continue;
    if (++links > 64) { items.push('More connections omitted.'); break; }
    const a = name(e.from), b = name(e.to), label = words(e.label);
    const forward = e.head === 'arrow', back = e.tail === 'arrow';
    const link = forward && back ? `${a} and ${b} point to each other` : forward ? `${a} points to ${b}` : back ? `${b} points to ${a}` : `${a} connects to ${b}`;
    items.push(label ? `${link}, ${label}` : link);
  }
  return items;
}
