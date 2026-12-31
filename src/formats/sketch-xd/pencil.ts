// Pencil: pages of SVG with the settings of every shape beside it. Only the drawing is kept, cleaned.
import { esc, inflate, Xml, Zip, decodeText } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { base64, picture, type Board } from './draw.ts';

const DRAWN = new Set('g path text tspan textPath rect circle ellipse line polyline polygon image use defs linearGradient radialGradient stop clipPath mask pattern marker symbol svg filter feGaussianBlur feOffset feBlend feFlood feComposite feColorMatrix feMerge feMergeNode feDropShadow feComponentTransfer feFuncA feFuncR feFuncG feFuncB foreignObject title'.split(' '));
const WORDS = new Set('div span p br b i u em strong small sub sup ul ol li table thead tbody tr td th h1 h2 h3 h4 font hr pre code a'.split(' '));
const safe = (v: string) => !/javascript:|expression\(|@import/i.test(v) && !/url\(\s*["']?(?!["']?#|["']?data:image)/i.test(v);

/** The files inside: one plain document, a packed tape of them, or a zip. */
async function unpack(b: Bytes): Promise<(p: string) => Promise<Bytes | null>> {
  if (b[0] === 0x50 && b[1] === 0x4b) { const z = new Zip(b); return async p => z.has(p) ? z.read(p) : null; }
  if (b[0] !== 0x1f || b[1] !== 0x8b) return async p => p === 'content.xml' ? b : null;
  const t = await inflate(b, 'gzip', 3e8), files = new Map<string, Bytes>(), str = (p: number, n: number) => decodeText(t.subarray(p, p + n)).replace(/\0[\s\S]*$/, ''); let long = '';
  if (t[0] === 0x3c) return async p => p === 'content.xml' ? t : null;
  for (let p = 0; p + 512 <= t.length && t[p];) { const n = parseInt(str(p + 124, 12).trim(), 8) || 0, kind = String.fromCharCode(t[p + 156]), pre = str(p + 257, 5) === 'ustar' ? str(p + 345, 155) : '', body = t.subarray(p + 512, p + 512 + n); let name = long || (pre ? `${pre}/` : '') + str(p, 100); long = ''; if (kind === 'L') long = decodeText(body).replace(/\0[\s\S]*$/, ''); else if (kind === 'x') long = /\d+ path=([^\n]*)\n/.exec(decodeText(body))?.[1] ?? ''; else { name = name.replace(/^(\.?\/)+/, ''); files.set(name, body); } p += 512 + Math.ceil(n / 512) * 512; }
  return async p => files.get(p) ?? null;
}

export async function pencil(bytes: Bytes): Promise<{ boards: Board[]; missed: number }> {
  const get = await unpack(bytes), main = await get('content.xml'); if (!main) throw new Error('no document'); const doc = Xml.parse(decodeText(main)).find('Document'); if (!doc) throw new Error('no document');
  const pages: Xml[] = [], pictures = new Map<string, string>(); let missed = 0;
  for (const p of doc.one('Pages')?.of('Page') ?? []) { const h = p.attr.href; if (!h) { pages.push(p); continue; } const b = await get(h.replace(/^(\.?\/)+/, '')), x = b && Xml.parse(decodeText(b)).find('Page'); if (x) pages.push(x); else missed++; }
  const props = (p: Xml) => { const o: Record<string, string> = {}; for (const q of p.one('Properties')?.of('Property') ?? []) o[q.attr.name] = q.text; return o; };
  const link = async (v: string): Promise<string | null> => { if (/^#|^data:image\//.test(v)) return v; const k = /refs\/([^?"]+)/.exec(v)?.[1] ?? /^ref:\/\/(.+)/.exec(v)?.[1]; if (!k) return null; let d = pictures.get(k); if (!d) { const b = await get(`refs/${decodeURIComponent(k)}`), p = b && picture(b); if (!b || !p) { missed++; return null; } pictures.set(k, d = `data:${p.type};base64,${base64(b)}`); } return d; };
  const write = async (x: Xml, html: boolean, d = 0): Promise<string> => {
    const tag = x.tag.slice(x.tag.indexOf(':') + 1); if (tag === 'metadata' || d > 200) return ''; if (!(html ? WORDS : DRAWN).has(tag)) { if (!/^(script|style|listitem|tabs?|tabpanels?)$/.test(tag)) missed++; return ''; }
    let a = ''; for (const [k, v] of Object.entries(x.attr)) { if (k.startsWith('p:') || k.startsWith('xmlns') || /^on/i.test(k) || !/^[\w:.-]+$/.test(k) || !safe(v)) continue; if (k === 'href' || k === 'xlink:href') { if (html) continue; const h = await link(v); if (h) a += ` href="${esc(h)}"`; } else if (k !== 'src' && !k.includes(':') || k === 'xml:space') a += ` ${k}="${esc(k === 'd' ? v.replace(/[A-Za-z][^A-DF-Za-z]*NaN(?:[\s,]|NaN|[-\d.])*/g, '') : v)}"`; }
    let inner = ''; for (const k of x.kids) inner += typeof k === 'string' ? (html || /^(text|tspan|textPath|title)$/.test(tag) ? esc(k) : '') : await write(k, html || tag === 'foreignObject', d + 1);
    return `<${tag}${html && d === 0 || tag !== 'foreignObject' && html && !a.includes('xmlns') ? ' xmlns="http://www.w3.org/1999/xhtml"' : ''}${a}>${inner}</${tag}>`;
  };
  const named = pages.map(p => ({ p, o: props(p) })), boards: Board[] = []; let x = 0;
  for (const { p, o } of named) {
    const w = Math.min(2e4, Math.max(1, parseFloat(o.width) || 800)), h = Math.min(2e4, Math.max(1, parseFloat(o.height) || 600)), under = o.backgroundPageId || o.background, below = under ? named.find(q => q.o.id === under)?.p : undefined, parts: string[] = []; let paper = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(o.backgroundColor ?? '');
    for (const q of [below, p]) for (const k of q?.one('Content')?.nodes ?? []) parts.push(await write(k, false)); if (o.transparentBackground === 'true') paper = null;
    boards.push({ x, y: 0, w, h, name: o.name ?? '', svg: () => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${paper ? `<rect width="${w}" height="${h}" fill="#${paper[1]}"${paper[2] ? ` fill-opacity="${(parseInt(paper[2], 16) / 255).toFixed(3)}"` : ''}/>` : `<rect width="${w}" height="${h}" fill="#fff"/>`}${parts.join('')}</svg>` }); x += w + 80;
  }
  return { boards, missed };
}
