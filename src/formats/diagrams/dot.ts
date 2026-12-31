// Graphviz draws its own language, so this is the real thing.
import { decodeText } from '../../core/bytes.ts';
import type { Input, Opened, Page } from '../../core/types.ts';
import { graphviz } from './graph.ts';
import { esc } from '../../core/bytes.ts';
export default async function dot(_id: string, input: Input): Promise<Opened> {
  let text = decodeText(input.bytes); const kind = /\b(digraph|graph)\b/i.exec(text)?.[1].toLowerCase(); if (!kind) throw new Error('no graph in this file'); if (text.length > 4e6) throw new Error('too large to lay out'); const gv = await graphviz(), arrows = (text.match(/--|->/g) ?? []).length, own = /\blayout\s*=\s*"?(\w+)/.exec(text)?.[1];
  const engine = own && /^(dot|neato|fdp|sfdp|twopi|circo|osage|patchwork)$/.test(own) ? own : arrows > 3000 ? 'sfdp' : 'dot'; let svg: string; try { svg = gv.layout(text, 'svg', engine); } catch (e) { throw new Error(`Graphviz: ${String((e as Error).message ?? e).split('\n')[0].slice(0, 160)}`); }
  const boards = [...svg.matchAll(/<svg[\s\S]*?<\/svg>/g)].map((m, i): Page & { x: number; y: number } => {
    const vb = /viewBox="([\d.\s-]+)"/.exec(m[0])?.[1].trim().split(/\s+/).map(Number) ?? [0, 0, 100, 100], k = 4 / 3, w = vb[2] * k + 32, h = vb[3] * k + 32; let body = m[0].replace(/^<svg[\s\S]*?>/, '').replace(/<\/svg>$/, '').replace(/<\/?a\b[^>]*>/g, '').replace(/<image\b[^>]*>/g, ''); const back = /<polygon fill="([^"]+)" stroke="none" points="-4,4/.exec(body)?.[1] ?? 'white';
    body = body.replace(/font-family="Times,serif"/g, `font-family="Times,'Times New Roman',serif"`); return { x: 0, y: 0, w, h, name: /<!-- Title: (.*?) Pages/.exec(m[0])?.[1] || `${i + 1}`, svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="${vb[0] - 12} ${vb[1] - 12} ${vb[2] + 24} ${vb[3] + 24}"><rect x="${vb[0] - 12}" y="${vb[1] - 12}" width="${vb[2] + 24}" height="${vb[3] + 24}" fill="${esc(back === 'transparent' ? 'white' : back)}"/>${body}</svg>` };
  }); if (!boards.length) throw new Error('nothing to draw'); text = text.trimEnd(); if (boards.length === 1) delete boards[0].name; const n = (svg.match(/class="node"/g) ?? []).length, e = (svg.match(/class="edge"/g) ?? []).length; return { view: { kind: 'boards', boards }, facts: { Nodes: n, Edges: e }, also: [{ name: 'Source', view: { kind: 'text', text, lang: 'dot' } }] };
}
