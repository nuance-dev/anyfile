// Excalidraw scenes and libraries, drawn with the same pen (Rough.js) and the same seeds, so every line wobbles where its author saw it wobble.
import rough from 'roughjs';
import type { Drawable, Options } from 'roughjs/bin/core.js';
import { getStroke } from 'perfect-freehand';
import { decodeText, esc, size as bytesOf } from '../../core/bytes.ts';
import type { Input, Opened, Page } from '../../core/types.ts';
import { Ink, N, color, cubic, num, type Pt } from './ink.ts';
import { face, type Face } from './fonts.ts';

interface El { type: string; id: string; x: number; y: number; width: number; height: number; angle?: number; strokeColor?: string; backgroundColor?: string; fillStyle?: string; strokeWidth?: number; strokeStyle?: string; roughness?: number; opacity?: number; seed?: number; roundness?: { type: number; value?: number } | null; strokeSharpness?: string; isDeleted?: boolean; points?: Pt[]; pressures?: number[]; simulatePressure?: boolean; startArrowhead?: string | null; endArrowhead?: string | null; elbowed?: boolean; text?: string; fontSize?: number; fontFamily?: number; textAlign?: string; verticalAlign?: string; lineHeight?: number; containerId?: string | null; fileId?: string; scale?: Pt; crop?: { x: number; y: number; width: number; height: number; naturalWidth: number; naturalHeight: number } | null; frameId?: string | null; name?: string | null; link?: string }
interface Scene { type?: string; elements?: El[]; appState?: { viewBackgroundColor?: string }; files?: Record<string, { dataURL?: string }>; library?: El[][]; libraryItems?: { name?: string; elements: El[] }[] }
const FONT: Record<number, [string, string]> = { 1: ['virgil', 'cursive'], 2: ['', "Helvetica,Arial,'Liberation Sans',sans-serif"], 3: ['cascadia', 'monospace'], 5: ['excalifont', 'cursive'], 6: ['nunito', 'sans-serif'], 7: ['', "'Lilita One',Impact,sans-serif"], 8: ['', "'Comic Shanns','Comic Mono',monospace"], 9: ['', "'Liberation Sans',Arial,sans-serif"] };
const gen = rough.generator(), clear = (c?: string) => !c || c === 'transparent';

function options(e: El, closed = false): Options {
  const w = N(e.strokeWidth, 1), solid = (e.strokeStyle ?? 'solid') === 'solid', small = Math.max(e.width, e.height), rgh = N(e.roughness, 1), o: Options = { seed: N(e.seed, 1), strokeLineDash: e.strokeStyle === 'dashed' ? [8, 8 + w] : e.strokeStyle === 'dotted' ? [1.5, 6 + w] : undefined, disableMultiStroke: !solid, strokeWidth: solid ? w : w + .5, fillWeight: w / 2, hachureGap: w * 4, roughness: small >= 20 && e.type !== 'line' && e.type !== 'arrow' || small >= 50 ? rgh : Math.min(rgh / (small < 10 ? 3 : 2), 2.5), stroke: color(e.strokeColor, '#1e1e1e'), preserveVertices: rgh < 2 };
  if (closed && !clear(e.backgroundColor)) { o.fill = color(e.backgroundColor, 'none'); o.fillStyle = e.fillStyle ?? 'hachure'; } return o;
}
const paths = (d: Drawable) => gen.toPaths(d).map(p => `<path d="${p.d.replace(/-?\d+\.\d+/g, v => num(+v))}" fill="${esc(p.fill ?? 'none')}"${p.stroke && p.stroke !== 'none' ? ` stroke="${esc(p.stroke)}" stroke-width="${num(p.strokeWidth)}"${d.options.strokeLineDash && p.fill !== p.stroke && !p.fill?.startsWith('#') ? ` stroke-dasharray="${d.options.strokeLineDash.join(' ')}"` : ''}` : ''}${d.sets.some(s => s.type === 'fillPath') ? ' fill-rule="evenodd"' : ''}/>`).join('');
const radius = (v: number, e: El) => { const t = e.roundness?.type ?? (e.strokeSharpness === 'round' ? 1 : 0); if (!t) return 0; if (t === 3) { const f = e.roundness?.value ?? 32; return v <= f * 4 ? v * .25 : f; } return v * .25; };

function heads(e: El, pts: Pt[], curve: Pt[]): string {
  let out = ''; const w = N(e.strokeWidth, 1), stroke = color(e.strokeColor, '#1e1e1e'), size = (k: string) => k === 'arrow' ? 25 : /diamond/.test(k) ? 12 : /crowfoot|cardinality/.test(k) ? 20 : 15;
  for (const end of [true, false]) {
    const k = end ? e.endArrowhead : e.startArrowhead; if (!k) continue; const p = end ? pts[pts.length - 1] : pts[0]; let from: Pt;
    if (curve.length > 3) { const s = end ? curve.slice(-4) : curve.slice(0, 4).reverse(); from = cubic(s, .3 * 1 + .4); } else from = end ? pts[pts.length - 2] : pts[1];
    const q = end ? pts[pts.length - 2] : pts[1], seg = Math.hypot(p[0] - q[0], p[1] - q[1]), total = pts.slice(1).reduce((a, b, i) => a + Math.hypot(b[0] - pts[i][0], b[1] - pts[i][1]), 0), d = Math.hypot(p[0] - from[0], p[1] - from[1]) || 1, ux = (p[0] - from[0]) / d, uy = (p[1] - from[1]) / d, len = Math.min(size(k), (pts.length > 2 && k === 'arrow' ? Math.max(seg, total / 3) : seg) * (/diamond/.test(k) ? .25 : .5)), o: Options = { ...options(e), strokeLineDash: e.strokeStyle === 'dotted' ? [1.5, 5 + w] : undefined, roughness: Math.min(1, N(e.roughness, 1)) };
    const at = (deg: number, l = len, a: Pt = p): Pt => { const r = deg * Math.PI / 180, x = -ux * l, y = -uy * l; return [a[0] + x * Math.cos(r) - y * Math.sin(r), a[1] + x * Math.sin(r) + y * Math.cos(r)]; }, line = (a: Pt, b: Pt) => paths(gen.line(a[0], a[1], b[0], b[1], o)), fill = (hollow: boolean) => ({ ...o, fill: hollow ? '#ffffff' : stroke, fillStyle: 'solid' });
    if (k === 'dot' || k.startsWith('circle')) { const r = len + w - 2, c: Pt = [p[0], p[1]]; out += paths(gen.circle(c[0], c[1], Math.max(3, r), { ...fill(/outline/.test(k)), roughness: Math.min(.5, N(e.roughness, 1)) })); }
    else if (k === 'bar') out += line(at(90), at(-90)); else if (k.startsWith('triangle')) out += paths(gen.polygon([p, at(25), at(-25), p], fill(/outline/.test(k)))); else if (k.startsWith('diamond')) { const m = at(0, len * 2); out += paths(gen.polygon([p, at(30, len * 1.1), m, at(-30, len * 1.1), p], fill(/outline/.test(k)))); }
    else if (/crowfoot|cardinality/.test(k)) { const root = at(0), side = at(90, len * .5), other = at(-90, len * .5); if (/many/.test(k)) out += line(root, side) + line(root, other); if (/one/.test(k)) { const c = at(0, /many/.test(k) ? len * 1.25 : len * .7); out += line(at(90, len * .5, c), at(-90, len * .5, c)); } if (/zero|optional/.test(k)) { const c = at(0, len * 1.5); out += paths(gen.circle(c[0], c[1], len * .5, fill(true))); } }
    else out += line(at(20), p) + line(at(-20), p);
  }
  return out;
}
const outlinePath = (p: number[][]) => { if (p.length < 3) return ''; let d = `M${num(p[0][0])} ${num(p[0][1])}Q`; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; d += `${num(a[0])} ${num(a[1])} ${num((a[0] + b[0]) / 2)} ${num((a[1] + b[1]) / 2)} `; } return `${d}Z`; };

function shape(e: El): string {
  const w = e.width, h = e.height;
  switch (e.type) {
    case 'rectangle': case 'iframe': case 'embeddable': { const r = radius(Math.min(w, h), e), o = options(e, true); if (e.type !== 'rectangle' && clear(e.backgroundColor)) { o.fill = '#d3d3d3'; o.fillStyle = 'solid'; } return paths(r ? gen.path(`M ${r} 0 L ${w - r} 0 Q ${w} 0, ${w} ${r} L ${w} ${h - r} Q ${w} ${h}, ${w - r} ${h} L ${r} ${h} Q 0 ${h}, 0 ${h - r} L 0 ${r} Q 0 0, ${r} 0`, { ...o, preserveVertices: true }) : gen.rectangle(0, 0, w, h, o)); }
    case 'diamond': { const tx = Math.floor(w / 2) + 1, ty = 0, rx = w, ry = Math.floor(h / 2) + 1, bx = tx, by = h, lx = 0, ly = ry, o = options(e, true); if (!e.roundness && e.strokeSharpness !== 'round') return paths(gen.polygon([[tx, ty], [rx, ry], [bx, by], [lx, ly]], o)); const v = radius(Math.abs(tx - lx), e), z = radius(Math.abs(ry - ty), e); return paths(gen.path(`M ${tx + v} ${ty + z} L ${rx - v} ${ry - z} C ${rx} ${ry}, ${rx} ${ry}, ${rx - v} ${ry + z} L ${bx + v} ${by - z} C ${bx} ${by}, ${bx} ${by}, ${bx - v} ${by - z} L ${lx + v} ${ly + z} C ${lx} ${ly}, ${lx} ${ly}, ${lx + v} ${ly - z} L ${tx - v} ${ty + z} C ${tx} ${ty}, ${tx} ${ty}, ${tx + v} ${ty + z}`, { ...o, preserveVertices: true })); }
    case 'ellipse': return paths(gen.ellipse(w / 2, h / 2, w, h, { ...options(e, true), curveFitting: 1 }));
    case 'line': case 'arrow': {
      const pts = (e.points?.length ? e.points : [[0, 0], [w, h]] as Pt[]).filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])); if (pts.length < 2) return ''; const a = pts[0], z = pts[pts.length - 1], loop = pts.length >= 3 && Math.hypot(a[0] - z[0], a[1] - z[1]) <= 8, o = options(e, loop); let d: Drawable, curve: Pt[] = [];
      if (e.elbowed) d = gen.path(pts.map((p, i) => { const b = pts[i - 1], c = pts[i + 1]; if (!b) return `M ${p[0]} ${p[1]}`; if (!c) return `L ${p[0]} ${p[1]}`; const q = Math.min(16, Math.hypot(p[0] - b[0], p[1] - b[1]) / 2, Math.hypot(p[0] - c[0], p[1] - c[1]) / 2), u = (t: Pt) => { const l = Math.hypot(t[0] - p[0], t[1] - p[1]) || 1; return `${p[0] + (t[0] - p[0]) / l * q} ${p[1] + (t[1] - p[1]) / l * q}`; }; return `L ${u(b)} Q ${p[0]} ${p[1]}, ${u(c)}`; }).join(' '), { ...o, preserveVertices: true });
      else if (e.roundness || e.strokeSharpness === 'round') { d = gen.curve(pts, o); const s = d.sets.find(s => s.type === 'path')?.ops; if (s) { let last: Pt | null = null; for (const op of s) { if (op.op === 'move') { if (curve.length) break; last = op.data as Pt; curve = [last]; } else if (op.op === 'bcurveTo' && last) curve.push([op.data[0], op.data[1]], [op.data[2], op.data[3]], [op.data[4], op.data[5]]); } } } else d = o.fill ? gen.polygon(pts, o) : gen.linearPath(pts, o);
      return paths(d) + (e.type === 'arrow' ? heads(e, pts, curve) : '');
    }
    case 'freedraw': {
      const pts = e.points ?? [], s = N(e.strokeWidth, 1), c = color(e.strokeColor, '#1e1e1e'); let out = ''; if (!pts.length) return ''; const a = pts[0], z = pts[pts.length - 1]; if (!clear(e.backgroundColor) && pts.length > 3 && Math.hypot(a[0] - z[0], a[1] - z[1]) <= 8) out = paths(gen.curve(pts, { ...options(e, true), stroke: 'none' }));
      const body = getStroke(e.simulatePressure === false && e.pressures?.length ? pts.map((p, i) => [p[0], p[1], e.pressures![i] ?? .5]) : pts.length === 1 ? [pts[0], [pts[0][0] + .0001, pts[0][1] + .0001]] : pts, { simulatePressure: e.simulatePressure !== false, size: s * 4.25, thinning: .6, smoothing: .5, streamline: .5, easing: t => Math.sin(t * Math.PI / 2), last: true }); return `${out}<path d="${outlinePath(body)}" fill="${esc(c)}"/>`;
    }
  }
  return '';
}

/** Words on an arrow follow the arrow, whatever position was written down for them. */
function middle(t: El, a: El) {
  const p = a.points; if (!p || p.length < 2) return; const i = p.length >> 1; let m: Pt = p[i]; if (!(p.length & 1)) { m = [(p[i - 1][0] + p[i][0]) / 2, (p[i - 1][1] + p[i][1]) / 2]; if (a.roundness && p.length > 2) { const u = p[i - 2] ?? p[i - 1], v = p[i + 1] ?? p[i]; m = cubic([p[i - 1], [p[i - 1][0] + (p[i][0] - u[0]) / 6, p[i - 1][1] + (p[i][1] - u[1]) / 6], [p[i][0] - (v[0] - p[i - 1][0]) / 6, p[i][1] - (v[1] - p[i - 1][1]) / 6], p[i]], .5); } }
  t.x = a.x + m[0] - t.width / 2; t.y = a.y + m[1] - t.height / 2;
}
async function scene(els: El[], files: Scene['files'], back: string, name?: string): Promise<Page & { x: number; y: number }> {
  if (els.some(e => e && [e.x, e.y, e.width, e.height].some(v => Math.abs(v ?? 0) > 2e6) || Array.isArray(e?.points) && e.points.some(p => Math.abs(p?.[0]) > 2e6 || Math.abs(p?.[1]) > 2e6))) throw new Error('its places are out of reach, the file may be damaged');
  els = els.filter(e => e && !e.isDeleted && [e.x, e.y, e.width, e.height].every(Number.isFinite)); if (els.length > 60000) throw new Error('too many shapes'); const k = new Ink(), by = new Map(els.map(e => [e.id, e])), faces = new Map<number, Face>(), used = new Set(els.filter(e => e.type === 'text').map(e => e.fontFamily ?? 1));
  for (const f of used) if (FONT[f]?.[0]) faces.set(f, await face(FONT[f][0])); if (faces.size) k.defs.push(`<style>${[...faces.values()].map(f => f.css).join('')}</style>`);
  const labels = new Map<string, El>(); for (const e of els) if (e.type === 'text' && e.containerId && by.get(e.containerId)?.type === 'arrow') { labels.set(e.containerId, e); middle(e, by.get(e.containerId)!); } let clips = 0; const frames = new Map<string, string>(); for (const f of els) if (/frame$/.test(f.type) && f.type !== 'iframe') { const id = `f${clips++}`; frames.set(f.id, id); k.defs.push(`<clipPath id="${id}"><rect x="${num(f.x)}" y="${num(f.y)}" width="${num(f.width)}" height="${num(f.height)}" rx="8"/></clipPath>`); }
  for (const e of [...els.filter(e => !/^(magic)?frame$/.test(e.type)), ...els.filter(e => /^(magic)?frame$/.test(e.type))]) {
    let box = { x: e.x, y: e.y, w: e.width, h: e.height }, s = ''; if (e.points?.length) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of e.points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } box = { x: e.x + x0, y: e.y + y0, w: x1 - x0, h: y1 - y0 }; }
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2, an = N(e.angle), g = Math.abs(Math.sin(an)), c = Math.abs(Math.cos(an)), hw = (box.w * c + box.h * g) / 2, hh = (box.w * g + box.h * c) / 2; k.grow(cx - hw, cy - hh, 2 * hw, 2 * hh);
    if (e.type === 'text') {
      const f = e.fontFamily ?? 1, size = N(e.fontSize, 20), lh = N(e.lineHeight, 1.25) * size, t = faces.get(f), up = t?.up ?? .905, down = t?.down ?? .212, base = (lh - (up + down) * size) / 2 + up * size, x = e.textAlign === 'center' ? e.width / 2 : e.textAlign === 'right' ? e.width : 0, lines = String(e.text ?? '').replace(/\r\n?/g, '\n').split('\n');
      s = `<g font-family="${esc(t ? `'${t.name}',${FONT[f][1]}` : (FONT[f] ?? FONT[2])[1])}" font-size="${num(size)}" fill="${esc(color(e.strokeColor, '#1e1e1e'))}"${x ? ` text-anchor="${e.textAlign === 'center' ? 'middle' : 'end'}"` : ''}>${lines.map((l, i) => l ? `<text x="${num(x)}" y="${num(base + i * lh)}" xml:space="preserve">${esc(l)}</text>` : '').join('')}</g>`;
    } else if (e.type === 'image') {
      const u = files?.[e.fileId ?? '']?.dataURL; if (u && /^data:image\//.test(u)) { const [sx, sy] = e.scale ?? [1, 1], q = e.crop; if (q && q.width > 0) { const z = e.width / q.width, v = e.height / q.height; s = `<svg width="${num(e.width)}" height="${num(e.height)}" overflow="hidden"><image x="${num(-q.x * z)}" y="${num(-q.y * v)}" width="${num(q.naturalWidth * z)}" height="${num(q.naturalHeight * v)}" preserveAspectRatio="none" href="${esc(u)}"/></svg>`; } else s = `<image width="${num(e.width)}" height="${num(e.height)}" preserveAspectRatio="none" href="${esc(u)}"/>`; if (sx < 0 || sy < 0) s = `<g transform="translate(${sx < 0 ? num(e.width) : 0} ${sy < 0 ? num(e.height) : 0}) scale(${sx < 0 ? -1 : 1} ${sy < 0 ? -1 : 1})">${s}</g>`; }
      else s = `<rect width="${num(e.width)}" height="${num(e.height)}" fill="#e9ecef"/>`;
    } else if (/^(magic)?frame$/.test(e.type)) { const label = e.name ?? (e.type === 'frame' ? 'Frame' : 'AI Frame'); s = `<rect width="${num(e.width)}" height="${num(e.height)}" rx="8" fill="none" stroke="#bbb" stroke-width="2"/><text y="-8" font-family="sans-serif" font-size="14" fill="#999">${esc(label)}</text>`; k.grow(e.x, e.y - 24); }
    else s = shape(e);
    if (!s) continue; const l = labels.get(e.id); if (l) { const id = `m${clips++}`; k.defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="${num(box.x - 200)}" y="${num(box.y - 200)}" width="${num(box.w + 400)}" height="${num(box.h + 400)}"><rect x="${num(box.x - 200)}" y="${num(box.y - 200)}" width="${num(box.w + 400)}" height="${num(box.h + 400)}" fill="#fff"/><rect x="${num(l.x - 5)}" y="${num(l.y - 5)}" width="${num(l.width + 10)}" height="${num(l.height + 10)}" fill="#000"/></mask>`); s = `<g transform="translate(${num(e.x)} ${num(e.y)})">${s}</g>`; s = `<g mask="url(#${id})">${s}</g>`; }
    const turn = an ? `rotate(${num(an * 180 / Math.PI)} ${num(cx)} ${num(cy)})` : '', o = N(e.opacity, 100), clip = e.frameId ? frames.get(e.frameId) : undefined; let q = l ? s : `<g transform="${turn}${turn ? ' ' : ''}translate(${num(e.x)} ${num(e.y)})"${o < 100 ? ` opacity="${num(o / 100)}"` : ''}${e.type === 'line' || e.type === 'arrow' ? ' stroke-linecap="round"' : ''}>${s}</g>`; if (l && turn) q = `<g transform="${turn}">${q}</g>`; k.add(clip ? `<g clip-path="url(#${clip})">${q}</g>` : q);
  }
  return k.page({ pad: 40, back, name });
}

export default async function excalidraw(id: string, input: Input): Promise<Opened> {
  let text = decodeText(input.bytes); const md = /```(?:compressed-)?json\s*([\s\S]*?)```/.exec(text); if (md && text.trimStart()[0] !== '{') text = md[1]; const j = JSON.parse(text) as Scene;
  if (id === 'excalidrawlib') {
    const items = (j.libraryItems ?? (j.library ?? []).map(elements => ({ elements, name: undefined }))).filter(i => i.elements?.length).slice(0, 600); if (!items.length) throw new Error('an empty library'); const pages = []; for (const i of items) { try { pages.push(await scene(i.elements, j.files, '#fff', i.name)); } catch { /* an item with nothing to see */ } } if (!pages.length) throw new Error('nothing to draw');
    // A shelf: rows about as wide as the whole is tall.
    const area = pages.reduce((a, p) => a + (p.w + 60) * (p.h + 60), 0), wide = Math.max(Math.sqrt(area) * 1.35, ...pages.map(p => p.w)); let x = 0, y = 0, row = 0; for (const p of pages) { if (x && x + p.w > wide) { x = 0; y += row + 60; row = 0; } p.x = x; p.y = y; x += p.w + 60; row = Math.max(row, p.h); } return { view: { kind: 'boards', boards: pages, background: '#fff' }, facts: { Shapes: items.length } };
  }
  const els = j.elements ?? []; if (!Array.isArray(els)) throw new Error('not a scene'); const back = color(j.appState?.viewBackgroundColor, '#fff'), solid = back === 'transparent' ? '#fff' : back, shown = els.filter(e => !e.isDeleted).length; if (!shown) throw new Error('an empty drawing');
  const pics = Object.values(j.files ?? {}).reduce((a, f) => a + (f.dataURL?.length ?? 0) * .75, 0); return { view: { kind: 'boards', boards: [await scene(els, j.files, solid)], background: solid }, facts: { Shapes: shown, Pictures: pics ? bytesOf(pics) : undefined } };
}
