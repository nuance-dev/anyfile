// Wacom ink: WILL 2 (protobuf in a package or RIFF) and the Universal Ink Model.
import { Reader, Xml, Zip, inflate } from '../../core/bytes.ts';
import type { Bytes, Input, Opened, Page } from '../../core/types.ts';
import { bounds, hex, nums, pall, pb, pn, psub, pstr, sheet, spline, strokes, svg, type Pb, type Stroke } from './ink.ts';

const sum = (a: number[], k = 1) => { let s = 0; return a.map(v => (s += v) * k); };
const rgba = (v: number): [string, number] => { v = v < 0 ? v + 2 ** 32 : v; return [hex(Math.floor(v / 2 ** 24) & 255, v >> 16 & 255, v >> 8 & 255), (v & 255) / 255]; };

/** A run of length-prefixed paths. Points and widths are differences, points two by two. */
function paths(b: Bytes): Stroke[] {
  const out: Stroke[] = []; let i = 0; while (i < b.length) { let n = 0, k = 1, c; do { c = b[i++]; n += (c & 127) * k; k *= 128; } while (c & 128 && i < b.length); if (!n || i + n > b.length) break; const m = pb(b.subarray(i, i + n)); i += n;
    const k2 = 10 ** -pn(m, 3, 2), d = nums(m, 4, 'z'), p: number[] = [], w = sum(nums(m, 5, 'z'), k2); let x = 0, y = 0; for (let j = 0; j + 1 < d.length; j += 2) { x += d[j]; y += d[j + 1]; p.push(x * k2, y * k2); }
    if (p.length < 4) continue; const [color, alpha] = rgba(nums(m, 6, 'z')[0] ?? 255), s = spline(p, w.length > 1 ? w : w[0] ?? 1); out.push({ ...s, color, alpha }); }
  return out;
}
export async function will({ bytes }: Input): Promise<Opened> {
  if (bytes[0] === 0x52) { const r = new Reader(bytes, true, 12), all: Stroke[] = []; while (r.left > 8) { const id = r.str(4), n = r.u32(), b = r.bytes(Math.min(n, r.left)); r.align(2); if (/^(INK |INKD|DATA)/.test(id)) all.push(...paths(b)); } return { view: { kind: 'pages', pages: [sheet(all, { paper: '#fff' })] }, facts: { Strokes: all.length } }; }
  const z = new Zip(bytes), pages: Page[] = []; let n = 0; const files = z.list().map(e => e.path), secs = files.filter(p => /sections\/.*\.svg$/.test(p)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })), inks = files.filter(p => /\.protobuf$/.test(p) && !/style/.test(p.split('/').pop()!)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  for (const [i, s] of (secs.length ? secs : [null]).entries()) {
    const x = s ? Xml.parse(await z.text(s)).one('svg') : undefined, rels = s && z.has(s.replace(/([^/]+)$/, '_rels/$1.rels')) ? Xml.parse(await z.text(s.replace(/([^/]+)$/, '_rels/$1.rels'))).all('Relationship').map(r => r.attr.Target.split('/').pop()!) : null;
    const mine = rels?.length ? inks.filter(p => rels.includes(p.split('/').pop()!)) : secs.length > 1 ? inks.slice(i, i + 1) : inks; const l: Stroke[] = []; for (const p of mine) l.push(...paths(await z.read(p))); n += l.length; if (!l.length) continue;
    const vb = (x?.find('view')?.attr.viewBox ?? x?.attr.viewBox ?? `0 0 ${parseFloat(x?.attr.width ?? '')} ${parseFloat(x?.attr.height ?? '')}`).split(/[\s,]+/).map(Number), tf: string[] = []; for (let g = x?.one('g'); g; g = g.one('g')) if (/^matrix\([-\d.eE\s,]+\)$/.test(g.attr.transform ?? '')) tf.push(g.attr.transform);
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) pages.push(svg(vb[2], vb[3], tf.map(t => `<g transform="${t}">`).join('') + strokes(l) + '</g>'.repeat(tf.length), { paper: '#fff', box: vb as [number, number, number, number] })); else pages.push(sheet(l, { paper: '#fff' }));
  }
  if (!pages.length) throw new Error('no ink'); return { view: { kind: 'pages', pages }, facts: { Strokes: n } };
}

export async function uim({ bytes }: Input): Promise<Opened> {
  const r = new Reader(bytes, true, 12); let v = '', all: Stroke[] = [], matrix = '', doc: string | undefined; const chunks: { id: string; b: Bytes; how: number }[] = []; let how: number[] = [];
  while (r.left >= 8) { const id = r.str(4), n = r.u32(), b = r.bytes(Math.min(n, r.left)); if (r.pos & 1) r.skip(1); if (id === 'HEAD') { v = `${b[0]}.${b[1]}`; for (let i = 4; i + 8 <= b.length; i += 8) how.push(b[i + 4]); } else chunks.push({ id, b, how: 0 }); }
  chunks.forEach((c, i) => c.how = how[i] ?? 0);
  const body = async (c: { b: Bytes; how: number }) => c.how === 1 ? inflate(c.b, c.b[0] === 0x1f ? 'gzip' : c.b[0] === 0x78 ? 'deflate' : 'deflate-raw') : c.b;
  const push = (x: number[], y: number[], w: number[], base: number, color: string, alpha: number, brush: string, start: number, end: number) => { if (x.length < 2) return; const p: number[] = []; for (let i = 0; i < Math.min(x.length, y.length); i++) p.push(x[i], y[i]); const raster = /raster|pencil|crayon|chalk/i.test(brush); void start; void end; const s = spline(p, w.length > 1 ? w : w[0] ?? base, 3); all.push({ ...s, color, alpha: raster ? Math.min(alpha || 1, .75) : alpha, under: alpha < .6 && !raster }); };
  if (v === '3.0') { const o = pb(await body(chunks.find(c => c.id === 'DATA') ?? chunks[0])), ink = psub(o, 2); const mt = psub(o, 7); if (mt) matrix = mat(mt); for (const pr of pall(o, 8)) { const q = pb(pr); if (/title/i.test(pstr(q, 1))) doc = pstr(q, 2); }
    for (const b of ink ? pall(ink, 1) : []) { const s = pb(b), st = psub(s, 22), pp = st && psub(st, 1), c = (f: number, d: number) => { const a = nums(s, f, 'f'); if (a.length) return a[0]; const q = pp && psub(pp, f - 5); return q ? pn(q, 1, 0) : d; }; push(nums(s, 4, 'f'), nums(s, 5, 'f'), nums(s, 11, 'f'), (() => { const q = pp && psub(pp, 1); return q ? pn(q, 1, 1) : 1; })(), hex(c(7, 0) * 255, c(8, 0) * 255, c(9, 0) * 255), c(10, 1), st ? pstr(st, 2) : '', pn(s, 2), pn(s, 3, 1)); } }
  else for (const c of chunks.filter(c => c.id === 'INKD')) { const d = pb(await body(c)), props = pall(d, 6).map(pb), uris = pall(d, 4).map(b => new TextDecoder().decode(b)); const mt = psub(d, 3); if (mt) matrix = mat(mt);
    for (const b of pall(d, 1)) { const s = pb(b), raw = psub(s, 5), z = psub(s, 6), pr = (pn(s, 7) ? props[pn(s, 7) - 1] : psub(s, 8)) as Pb | undefined, pre = (x => x % 2 ? -(x + 1) / 2 : x / 2)(pn(s, 2)); const g = (f: number, shift: number) => raw ? nums(raw, f, 'f') : z ? sum(nums(z, f, 'z'), 10 ** -(pre >> shift & 15)) : []; let [color, alpha] = pr ? rgba((x => x % 2 ? -(x + 1) / 2 : x / 2)(pn(pr, 1))) : ['#000000', 1];
      const src = raw ?? z; if (src) { const ch = [4, 5, 6, 7].map(f => nums(src, f, 'v')[0]); if (ch[0] !== undefined) color = hex(ch[0], ch[1] ?? 0, ch[2] ?? 0); if (ch[3] !== undefined) alpha = ch[3] / 255; }
      push(g(1, 0), g(2, 0), g(8, 4), pr ? pn(pr, 2, 1) : 1, color, alpha, pn(s, 9) ? uris[pn(s, 9) - 1] ?? '' : pstr(s, 10), pn(s, 3), pn(s, 4, 1)); } }
  if (!all.length || !bounds(all)) throw new Error('no ink'); void matrix; return { view: { kind: 'pages', pages: [sheet(all, { paper: '#fff' })] }, facts: { Strokes: all.length, Title: doc } };
}
const mat = (m: Pb) => [1, 5, 2, 6, 4, 8].map(f => pn(m, f, 0)).join(' ');
