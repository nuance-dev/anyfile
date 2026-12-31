// Xournal and Xournal++: gzip or zip around plain XML, in points.
import { Zip, Xml, decodeText, inflate } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { book, dims, mime, n2, picture, rules, stroke, svg, text, unbase64, type Leaf } from './ink.ts';
import { onPdf } from './pdf.ts';

const NAMED: Record<string, string> = { black: '#000000', blue: '#3333cc', red: '#ff0000', green: '#008000', gray: '#808080', lightblue: '#00c0ff', lightgreen: '#00ff00', magenta: '#ff00ff', orange: '#ff8000', yellow: '#ffff00', white: '#ffffff' };
const PAPER: Record<string, string> = { ...NAMED, blue: '#a0e8ff', pink: '#ffc0d4', green: '#80ffc0', orange: '#ffc080', yellow: '#ffff80' };
const ink = (c = 'black', t = NAMED): [string, number] => { const m = /^#([\da-f]{6})([\da-f]{2})?/i.exec(c); return m ? ['#' + m[1], m[2] ? parseInt(m[2], 16) / 255 : 1] : [t[c] ?? '#000000', 1]; };
const DASH: Record<string, number[]> = { dash: [6, 3], dashdot: [6, 3, .5, 3], dot: [.5, 3] };

export async function xournal(file: Input): Promise<Opened> {
  const { bytes, sibling } = file;
  let xml: string, zip: Zip | null = null;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) { zip = new Zip(bytes); xml = await zip.text('content.xml'); } else xml = decodeText(bytes[0] === 0x1f && bytes[1] === 0x8b ? await inflate(bytes, 'gzip') : bytes);
  const near = async (el: Xml, name: string): Promise<Bytes | null> => { if (!name) return null; const f = name.replace(/\\/g, '/'); if (zip) for (const p of [f, `attachments/${f}`, `attachments/${f.split('/').pop()}`]) if (zip.has(p)) return zip.read(p); return sibling(f.split('/').pop()!); };
  const root = Xml.parse(xml).one('xournal'); if (!root) throw new Error('not a Xournal file'); const pages = root.of('page'); let pdf = 0, lost = 0; const first = pages.map(p => p.one('background')).find(b => b?.attr.type === 'pdf' && b.attr.filename), pdfFile = first ? await near(first, first.attr.domain === 'attach' && !zip ? `${file.name}.${first.attr.filename}` : first.attr.filename) : null;
  for (const p of pages) if (p.one('background')?.attr.type === 'pdf') pdf++;
  const shared = new Map<string, Bytes>();
  const leaves: Leaf[] = pages.map(p => { const w = Math.min(+p.attr.width || 612, 20000), h = Math.min(+p.attr.height || 792, 20000); return { w, h, draw: async () => {
    const bg = p.one('background'), a = bg?.attr ?? {}, [paper] = a.type === 'solid' ? ink(a.color ?? 'white', PAPER) : ['#ffffff']; let s = '';
    if (a.type === 'pixmap') { const key = `${a.domain}:${a.filename}`, src = a.domain === 'clone' ? shared.get(a.filename) ?? null : await near(bg!, zip || a.domain !== 'attach' ? a.filename : a.filename.startsWith(file.name) ? a.filename : `${file.name}.${a.filename}`); if (src) { shared.set(String(pages.indexOf(p)), src); shared.set(key, src); s += picture(src, 0, 0, w, h); } }
    const st = a.style ?? 'plain';
    if (a.type === 'solid') s += /^(lined|ruled)/.test(st) ? rules(w, h, { top: 80, gap: 24, color: '#40a0ff', lw: .5 }) + (st === 'lined' ? `<path d="M72 0V${h}" stroke="#ff0080" stroke-width=".5"/>` : '') : st === 'graph' ? rules(w, h, { gap: 14.17, color: '#bdbdbd', lw: .5, cols: true }) : st === 'dotted' ? rules(w, h, { gap: 14.17, color: '#bdbdbd', dots: 1.5 })
      : st === 'staves' ? Array.from({ length: Math.max(0, Math.floor((h - 100) / 90)) }, (_, i) => `<path d="${[0, 1, 2, 3, 4].map(k => `M30 ${70 + i * 90 + k * 8}H${w - 30}`).join('')}" stroke="#777" stroke-width=".5"/>`).join('') : /^iso/.test(st) ? iso(w, h, st === 'isodotted') : '';
    for (const layer of p.of('layer')) for (const e of layer.nodes) s += draw(e);
    const bare = () => svg(w, h, s, { paper }); return a.type === 'pdf' && pdfFile ? onPdf(pdfFile, (parseInt(a.pageno) || 1) - 1, (pw, ph) => `<g transform="scale(${pw / w} ${ph / h})">${s}</g>`, bare) : bare();
  } }; });
  const iso = (w: number, h: number, dots: boolean) => { const g = 14.17, dx = g * Math.sqrt(3) / 2; let d = ''; if (dots) { for (let i = 1; i * dx < w; i++) for (let y = i & 1 ? g / 2 : g; y < h; y += g) d += `M${n2(i * dx)} ${n2(y)}h.01`; return `<path d="${d}" stroke="#bdbdbd" stroke-width="1.5" stroke-linecap="round"/>`; } for (let x = dx; x < w; x += dx) d += `M${n2(x)} 0V${n2(h)}`; const t = w / Math.sqrt(3); for (let y = -t; y < h + t; y += g) d += `M0 ${n2(y)}L${n2(w)} ${n2(y + t)}M0 ${n2(y)}L${n2(w)} ${n2(y - t)}`; return `<path d="${d}" stroke="#bdbdbd" stroke-width=".5"/>`; };
  const draw = (e: Xml): string => {
    // Newer files place everything with a matrix from its own corner.
    const mx = e.attr.matrix; if (mx) { const b = held.get(e) ?? (e.is('image') || e.is('teximage') ? unbase64(e.text) : null), [w, h] = b ? dims(b) : [0, 0]; delete e.attr.matrix; const a = { ...e.attr }; Object.assign(e.attr, { x: '0', y: '0', left: '0', top: '0', right: String(w || 60), bottom: String(h || 14) }); const s = draw(e); e.attr = { ...a, matrix: mx }; return `<g transform="matrix(${mx.trim().split(/\s+/).map(Number).filter(Number.isFinite).join(' ')})">${s}</g>`; }
    if (e.is('stroke')) {
      const pts = Float64Array.from(e.text.trim().split(/\s+/), Number), ws = (e.attr.width ?? '1.41').trim().split(/[\s,]+/).map(Number), hi = e.attr.tool === 'highlighter'; let [color, alpha] = ink(e.attr.color); if (e.attr.tool === 'eraser') color = '#ffffff'; if (hi && alpha === 1) alpha = .5; if (hi && alpha < .02) alpha = .5;
      const f = +(e.attr.fill ?? 0) / 255, d = DASH[e.attr.style ?? ''] ?? (/^cust: /.test(e.attr.style ?? '') ? e.attr.style.slice(6).split(/\s+/).map(Number) : null), b = ws[0] || 1.41;
      // After the first number come the widths of the single segments.
      return stroke({ p: pts, w: ws.length > 2 ? ws.slice(1).concat(ws[ws.length - 1]) : b, color, alpha, fill: f > 0 ? color : undefined, fillAlpha: f, flat: hi && e.attr.capStyle !== 'round' || e.attr.capStyle === 'butt', dash: d?.join(' ') });
    }
    if (e.is('text') || e.is('link')) { const z = +e.attr.size || 12, [c] = ink(e.attr.color), font = e.attr.font ?? 'Sans', bold = /\b(bold|semi-?bold|heavy|black)\b/i.test(font), it = /\b(italic|oblique)\b/i.test(font), fam = font.replace(/\b(bold|semi-?bold|heavy|italic|oblique|regular|book|medium|light)\b/gi, '').trim(); return text(e.text.replace(/\n$/, ''), +e.attr.x, +e.attr.y + z * .95, z, { color: c, lead: 1.17, font: `${fam}, ${/mono|courier|consol/i.test(fam) ? 'monospace' : /serif|roman|times|georgia/i.test(fam) && !/sans/i.test(fam) ? 'serif' : 'Helvetica, Arial, sans-serif'}`, more: `${bold ? ' font-weight="700"' : ''}${it ? ' font-style="italic"' : ''}` }); }
    if (e.is('image') || e.is('teximage')) { const l = +e.attr.left, t = +e.attr.top, w = +e.attr.right - l, h = +e.attr.bottom - t, b = held.get(e) ?? unbase64(e.text); if (mime(b).startsWith('image/')) return picture(b, l, t, w, h); lost++; const tex = e.attr.text ?? ''; const lines = tex.split('\n'), z = Math.min(h * .7 / lines.length, w / Math.max(4, ...lines.map(x => x.length)) * 1.8, 14); return tex ? text(tex, l, t + z, z, { font: 'monospace', color: '#444' }) : ''; }
    return '';
  };
  // New files keep pictures as attachments beside the XML.
  const held = new Map<Xml, Bytes>(); for (const p of pages) for (const layer of p.of('layer')) for (const e of layer.nodes) { const at = e.one('attachment')?.attr.path ?? e.attr.path ?? e.attr.filename; if ((e.is('image') || e.is('teximage')) && at) { const b = await near(e, at); if (b) held.set(e, b); } }
  return book(leaves, { Note: pdf && !pdfFile ? `${pdf === pages.length ? 'The' : 'Some'} pages sit on a PDF kept in another file` : undefined });
}
