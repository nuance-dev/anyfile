// Dashboards: pages with tiles on them. The words, pictures, colours and places are the file's own. A chart whose numbers are not in the file is a pale sign of its kind, never invented bars with values.
import type { Page } from '../../core/types.ts';

export interface Run { text: string; size?: number; bold?: boolean; italic?: boolean; color?: string }
export interface Tile {
  x: number; y: number; w: number; h: number; z?: number; kind?: string; title?: string; titleColor?: string; fields?: string;
  lines?: { runs: Run[]; align?: string }[]; middle?: boolean; image?: string; fit?: 'fill' | 'meet' | 'slice'; fill?: string | null; fade?: number; line?: string; round?: number; shape?: string;
}
export interface Sheet { name: string; w: number; h: number; back?: string; image?: string; tiles: Tile[] }

export const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
const FONT = "Segoe UI, Inter, -apple-system, system-ui, sans-serif", n = (v: number) => +v.toFixed(2), wide = (s: string, size: number, bold?: boolean) => { let w = 0; for (const c of s) w += c > '\u2e80' ? 1 : /[ilj.,'|!:;()]/.test(c) ? .27 : c === ' ' ? .27 : /[mwMW@%]/.test(c) ? .86 : c >= 'A' && c <= 'Z' ? .65 : .53; return w * size * (bold ? 1.05 : 1); };
export const color = (c?: string | null, or = '') => c && /^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(c) ? c : or;
const dark = (c: string) => { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(c); return !!m && parseInt(m[1], 16) * .3 + parseInt(m[2], 16) * .59 + parseInt(m[3], 16) * .11 < 120; };
const short = (s: string, size: number, room: number, bold?: boolean) => { if (wide(s, size, bold) <= room) return s; let t = s; while (t.length > 1 && wide(t + '…', size, bold) > room) t = t.slice(0, -1); return t.trimEnd() + '…'; };

/** Lays runs of text out in lines, by an estimate of their width. */
function words(t: Tile, ink: string, pad: number): string {
  let y = t.y + pad, out = ''; const room = t.w - pad * 2, rows: { runs: Run[]; w: number; h: number; align: string }[] = [];
  for (const l of t.lines!) {
    let row: Run[] = [], w = 0, h = 0; const push = () => { rows.push({ runs: row, w, h: h || (l.runs[0]?.size ?? 14), align: l.align ?? 'left' }); row = []; w = 0; h = 0; };
    for (const r of l.runs) { const size = r.size ?? 14; for (const part of r.text.split(/(\n)|(?<=\s)/)) { if (part === undefined || part === '') continue; if (part === '\n') { push(); continue; } const k = wide(part, size, r.bold); if (w && w + wide(part.trimEnd(), size, r.bold) > room + 2) push(); const last = row.at(-1); if (last && last.size === size && last.bold === r.bold && last.color === r.color && last.italic === r.italic) last.text += part; else row.push({ ...r, size, text: part }); w += k; h = Math.max(h, size); } }
    push();
  }
  const tall = rows.reduce((a, r) => a + r.h * 1.35, 0); if (t.middle && tall < t.h) y = t.y + (t.h - tall) / 2;
  for (const r of rows) { y += r.h * 1.35; if (y > t.y + t.h + r.h) break; const a = /cent/i.test(r.align) ? 'middle' : /right|end/i.test(r.align) ? 'end' : 'start', x = a === 'middle' ? t.x + t.w / 2 : a === 'end' ? t.x + t.w - pad : t.x + pad; out += `<text x="${n(x)}" y="${n(y - r.h * .35)}" text-anchor="${a}" xml:space="preserve">${r.runs.map(q => `<tspan font-size="${n(q.size!)}"${q.bold ? ' font-weight="600"' : ''}${q.italic ? ' font-style="italic"' : ''} fill="${color(q.color, ink)}">${esc(q.text)}</tspan>`).join('')}</text>`; }
  return out;
}
/** The kind of a chart, as a small sign. */
function sign(kind: string, x: number, y: number, w: number, h: number, c: string): string {
  const s = Math.min(w, h * 1.5, 190), H = s / 1.6, X = x + (w - s) / 2, Y = y + (h - H) / 2, R = (a: number, b: number, p: number, q: number, o = 1) => `<rect x="${n(X + a * s)}" y="${n(Y + b * H)}" width="${n(p * s)}" height="${n(q * H)}" rx="${n(s * .012)}" opacity="${o}"/>`, k = kind.toLowerCase(), g = (b: string, stroke = false) => `<g ${stroke ? `fill="none" stroke="${c}" stroke-width="${n(Math.max(1.5, s * .018))}" stroke-linecap="round" stroke-linejoin="round"` : `fill="${c}"`} opacity=".2">${b}</g>`, P = (l: number[][]) => l.map(([a, b], i) => `${i ? 'L' : 'M'}${n(X + a * s)} ${n(Y + b * H)}`).join('');
  if (s < 24) return '';
  if (/pie|donut/.test(k)) { const r = H * .46, cx = X + s / 2, cy = Y + H / 2, hole = /donut/.test(k) ? r * .55 : 0, at = (a: number, q: number) => `${n(cx + Math.sin(a) * q)} ${n(cy - Math.cos(a) * q)}`, slice = (a: number, b: number, o: number) => `<path d="M${at(a, hole)}L${at(a, r)}A${n(r)} ${n(r)} 0 ${b - a > Math.PI ? 1 : 0} 1 ${at(b, r)}L${at(b, hole)}${hole ? `A${n(hole)} ${n(hole)} 0 ${b - a > Math.PI ? 1 : 0} 0 ${at(a, hole)}` : ''}Z" opacity="${o}"/>`; return g(slice(.03, 2.3, 1) + slice(2.36, 4.4, .7) + slice(4.46, 6.25, .45)); }
  if (/gauge|kpi/.test(k)) { const r = H * .7, cx = X + s / 2, cy = Y + H * .85; return g(`<path d="M${n(cx - r)} ${n(cy)}A${n(r)} ${n(r)} 0 0 1 ${n(cx + r)} ${n(cy)}"/><path d="M${n(cx)} ${n(cy)}L${n(cx + r * .5)} ${n(cy - r * .6)}"/>`, true); }
  if (/table|matrix|pivot|text|square|heat/.test(k)) return g([0, 1, 2, 3, 4].map(i => R(0, i * .21, .3, .13, i ? .6 : 1) + R(.36, i * .21, .28, .13, i ? .45 : 1) + R(.7, i * .21, .3, .13, i ? .45 : 1)).join(''));
  if (/map/.test(k) && !/tree|heat/.test(k)) return g(`<path d="${P([[.08, .25], [.36, .1], [.64, .25], [.92, .1], [.92, .78], [.64, .93], [.36, .78], [.08, .93]])}Z"/><path d="${P([[.36, .1], [.36, .78]])}"/><path d="${P([[.64, .25], [.64, .93]])}"/>`, true);
  if (/scatter|bubble|circle|point|shape/.test(k)) return g([[.12, .75, .03], [.25, .5, .045], [.33, .68, .025], [.45, .4, .06], [.58, .55, .03], [.66, .25, .05], [.82, .32, .035], [.9, .12, .03]].map(([a, b, r]) => `<circle cx="${n(X + a * s)}" cy="${n(Y + b * H)}" r="${n(r * s)}"/>`).join(''));
  if (/treemap/.test(k)) return g(R(0, 0, .5, 1) + R(.52, 0, .48, .55, .7) + R(.52, .59, .26, .41, .5) + R(.8, .59, .2, .41, .35));
  if (/tree|sankey|influenc|network/.test(k)) return g(`<path d="${P([[.1, .5], [.35, .5], [.55, .15], [.85, .15]])}"/><path d="${P([[.35, .5], [.85, .5]])}"/><path d="${P([[.35, .5], [.55, .85], [.85, .85]])}"/>`, true);
  if (/funnel/.test(k)) return g([1, .78, .55, .36, .2].map((v, i) => R((1 - v) / 2, i * .205, v, .17, 1 - i * .13)).join(''));
  if (/area/.test(k)) return g(`<path d="${P([[0, .7], [.2, .45], [.4, .55], [.6, .25], [.8, .35], [1, .1], [1, 1], [0, 1]])}Z"/>`);
  if (/line|ribbon/.test(k) && !/column|bar/.test(k)) return g(`<path d="${P([[0, .75], [.2, .45], [.4, .6], [.6, .25], [.8, .38], [1, .08]])}"/>`, true);
  if (/bar/.test(k) || /gantt/.test(k)) return g([.95, .74, .6, .42, .25].map((v, i) => R(0, i * .21, v, .14)).join(''));
  return g([.4, .62, .5, .85, .7, 1].map((v, i) => R(i * .175, 1 - v, .125, v)).join(''));
}
export function page(s: Sheet): Page {
  const back = color(s.back, '#ffffff'); let o = `<rect width="${n(s.w)}" height="${n(s.h)}" fill="${back}"/>`; if (s.image) o += `<image href="${s.image}" width="${n(s.w)}" height="${n(s.h)}" preserveAspectRatio="xMidYMid slice"/>`;
  s.tiles.map((t, i) => [t, i] as const).sort(([a, i], [b, j]) => (a.z ?? 0) - (b.z ?? 0) || i - j).forEach(([t], i) => {
    if (!(t.w > 0 && t.h > 0) || o.length > 3e7) return; const fill = t.fill === null ? 'none' : color(t.fill, t.kind && !s.image ? '#ffffff' : 'none'), on = fill !== 'none' && !((t.fade ?? 0) > .6) ? fill : back, night = dark(on), ink = night ? '#ffffff' : '#252423', soft = night ? '#d0d0d0' : '#77746f', c = night ? '#ffffff' : '#605e5c', box = `x="${n(t.x)}" y="${n(t.y)}" width="${n(t.w)}" height="${n(t.h)}"`;
    const look = `fill="${fill}"${t.fade ? ` fill-opacity="${n(1 - t.fade)}"` : ''}${t.line ? ` stroke="${color(t.line, 'none')}"` : ''}`; if (fill !== 'none' || t.line) o += t.shape === 'oval' ? `<ellipse cx="${n(t.x + t.w / 2)}" cy="${n(t.y + t.h / 2)}" rx="${n(t.w / 2)}" ry="${n(t.h / 2)}" ${look}/>` : `<rect ${box} rx="${n(t.round ?? 0)}" ${look}/>`;
    if (t.image) { o += `<image ${box} href="${t.image}" preserveAspectRatio="${t.fit === 'fill' ? 'none' : `xMidYMid ${t.fit ?? 'meet'}`}"/>`; if (!t.kind) return; }
    let y = t.y, h = t.h; const pad = Math.min(10, t.w * .06, t.h * .12); o += `<clipPath id="c${i}"><rect ${box}/></clipPath><g clip-path="url(#c${i})">`;
    if (t.title && !t.lines && h > 14) { const z = Math.min(14, h * .5); o += `<text x="${n(t.x + pad)}" y="${n(y + pad + z * .85)}" font-size="${n(z)}" font-weight="600" fill="${color(t.titleColor, ink)}">${esc(short(t.title, z, t.w - pad * 2, true))}</text>`; y += pad + z * 1.3; h -= pad + z * 1.3; }
    if (t.lines) o += words(t, ink, Math.min(pad, 6)); else if (t.kind === 'slicer') { const f = short(t.fields ?? '', 13, t.w - pad * 2 - 16), m = y + Math.min(h / 2, 24); o += `<text x="${n(t.x + pad)}" y="${n(m + 4.5)}" font-size="13" fill="${ink}">${esc(f)}</text><path d="M${n(t.x + t.w - pad - 9)} ${n(m - 2.5)}l4.5 5 4.5-5" fill="none" stroke="${soft}" stroke-width="1.5"/>`; }
    else if (t.kind === 'card') { const z = Math.max(9, Math.min(26, h * .3, t.w * .13)); o += `<text x="${n(t.x + t.w / 2)}" y="${n(y + h / 2 + z * .35)}" font-size="${n(z)}" text-anchor="middle" fill="${soft}">${esc(t.fields === t.title ? '123' : short(t.fields ?? '', z, t.w - pad * 2))}</text>`; }
    else if (t.kind && !t.image) { const f = t.fields && h > 60, foot = f ? 22 : 0; o += sign(t.kind, t.x + pad * 2, y + pad, t.w - pad * 4, h - pad * 2 - foot, c); if (f) o += `<text x="${n(t.x + t.w / 2)}" y="${n(t.y + t.h - pad - 3)}" font-size="12" text-anchor="middle" fill="${soft}">${esc(short(t.fields!, 12, t.w - pad * 2))}</text>`; }
    o += '</g>';
  });
  return { w: s.w, h: s.h, name: s.name, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(s.w)} ${n(s.h)}" font-family="${FONT}">${o}</svg>` };
}
export function boards(l: Sheet[]) { let x = 0, y = 0, tall = 0; const all = l.map(page), per = all.length > 4 ? Math.ceil(Math.sqrt(all.length * .8)) : all.length, gap = Math.max(...all.map(p => p.w)) * .06; return { kind: 'boards' as const, boards: all.map((p, i) => { if (i && i % per === 0) { x = 0; y += tall + gap * 1.5; tall = 0; } const b = { ...p, x, y }; x += p.w + gap; tall = Math.max(tall, p.h); return b; }) }; }
const TYPES: [RegExp, string][] = [[/\.png$/i, 'image/png'], [/\.jpe?g$/i, 'image/jpeg'], [/\.gif$/i, 'image/gif'], [/\.svg$/i, 'image/svg+xml'], [/\.webp$/i, 'image/webp'], [/\.bmp$/i, 'image/bmp']];
export function picture(name: string, b: Uint8Array): string | undefined { const type = b[0] === 0x89 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : TYPES.find(([r]) => r.test(name))?.[1]; if (!type || b.length > 2e7) return; let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return `data:${type};base64,${btoa(s)}`; }
