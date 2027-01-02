import { ascii, inflate } from '../../core/bytes.ts';
import type { Bytes, Json, Open, Opened, Page } from '../../core/types.ts';
import { illustrator } from './ai.ts';
import { Fonts } from './font.ts';
import { Gfx, S } from './gfx.ts';
import { type Box, type Layer, nf, nm } from './page.ts';
import { File } from './streams.ts';
import { Arr, Dict, Halt, isNum, lit, Name, Op, PSError, Str, val, VM, type Obj } from './vm.ts';

interface About { title?: string; maker?: string; box?: Box; media?: [number, number]; pages: number; down: boolean; eps: boolean; ai: boolean; mp: boolean; side: boolean }
const nice = (s: string | undefined) => { if (!s) return undefined; s = s.trim(); if (/^\(atend\)$/i.test(s)) return undefined; const m = /^\((.*)\)/.exec(s); if (m) s = m[1].replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8))).replace(/\\(.)/g, '$1'); return s.replace(/^\S*[\\/](?=[^\\/\s]+$)/, '').slice(0, 120) || undefined; };
function about(b: Bytes): About {
  const head = ascii(b, 0, Math.min(b.length, 65536)), tail = b.length > 65536 ? ascii(b, Math.max(65536, b.length - 32768)) : '', all = head + '\n' + tail;
  const get = (k: string) => { let v: string | undefined; for (const m of all.matchAll(new RegExp(`(?:^|[\\r\\n])%%${k}:?[ \\t]*([^\\r\\n]*)`, 'g'))) if (!/atend/i.test(m[1])) { v = m[1]; break; } return v; };
  const four = (s?: string): Box | undefined => { const v = s?.trim().split(/[\s,]+/).map(Number); return v && v.length >= 4 && v.slice(0, 4).every(Number.isFinite) && v[2] > v[0] && v[3] > v[1] ? v.slice(0, 4) as Box : undefined; };
  const rough = four(get('BoundingBox')), fine = four(get('HiResBoundingBox')) ?? four(get('ExactBoundingBox')); const box = rough && fine && fine.every((v, i) => Math.abs(v - rough[i]) < 2.5) ? fine : rough ?? fine;
  // Pages of pictures placed inside do not count.
  let pages = 0, deep = 0; for (let i = b.indexOf(37); i >= 0 && i < b.length - 7; i = b.indexOf(37, i + 1)) { if (b[i + 1] !== 37 || (i && b[i - 1] !== 10 && b[i - 1] !== 13)) continue; const c = b[i + 2]; if (c === 80) { if (!deep && ascii(b, i, 7) === '%%Page:') pages++; } else if (c === 66) { if (ascii(b, i, 15) === '%%BeginDocument') deep++; } else if (c === 69 && ascii(b, i, 13) === '%%EndDocument') deep = Math.max(0, deep - 1); i++; }
  let media: [number, number] | undefined; const dm = /^\s*(?:\([^)]*\)|\S+)\s+([\d.]+)\s+([\d.]+)/.exec(get('DocumentMedia') ?? ''); if (dm && +dm[1] > 20 && +dm[2] > 20) media = [+dm[1], +dm[2]]; if (!media) { const s = (get('DocumentPaperSizes') ?? '').trim().toLowerCase(), k: Record<string, [number, number]> = { a4: [595, 842], letter: [612, 792], legal: [612, 1008], a3: [842, 1191], a5: [420, 595], ledger: [1224, 792], tabloid: [792, 1224], b5: [516, 729] }; media = k[s]; }
  const first = /%!PS[^\r\n]*/.exec(head)?.[0] ?? ''; return { title: nice(get('Title')), maker: nice(get('Creator')), box, media, pages, down: /descend/i.test(get('PageOrder') ?? ''), eps: /^%!PS\S*\s+EPSF/.test(first), ai: /[\r\n]%AI\d/.test(head) || /%%Creator:? *\(?Adobe Illustrator/.test(head), mp: /%%Creator: *MetaPost/.test(head), side: /landscape|seascape/i.test(get('Orientation') ?? '') };
}

const PAPER: [number, number][] = [[612, 792], [595, 842], [612, 1008], [792, 612], [842, 595], [842, 1191], [792, 1224], [1191, 842], [1224, 792]];
const xml = (s: string) => s.replace(/[&<>\0-\x08\x0b\x0c\x0e-\x1f]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] ?? '');
/** One finished page as SVG. */
function draw(l: Layer, box: Box, turnable: boolean, side = false): Page {
  let [x, y, r, t] = box.map(v => v * S); const w = r - x, h = t - y, body = l.body(), W = w / S, H = h / S; y = -t; const n = l.turn.reduce((a, b) => a + b, 0), k = !turnable ? 0 : n > 30 ? l.turn.findIndex(v => v > n * .75) : side ? 1 : 0;
  const words = l.runs.length && l.runs.length < 20000 ? `<g fill="transparent" font-family="sans-serif">${l.runs.map(q => { const z = Math.hypot(q.m[0], q.m[1]) || 1, a = q.m[0] / z, b = q.m[1] / z; return `<text transform="matrix(${nm(a)} ${nm(-b)} ${nm(b)} ${nm(a)} ${nf(q.m[4])} ${nf(-q.m[5])})" font-size="${nf(Math.min(Math.max(q.em, 1), 5000))}"${q.w > 1 ? ` textLength="${nf(q.w)}" lengthAdjust="spacingAndGlyphs"` : ''}>${xml(q.t)}</text>`; }).join('')}</g>` : '';
  const all = body + words, defs = l.defsText(), turn = k === 1 ? `matrix(0 1 -1 0 ${nf(h + y)} ${nf(-x)})` : k === 3 ? `matrix(0 -1 1 0 ${nf(-y)} ${nf(w + x)})` : k === 2 ? `matrix(-1 0 0 -1 ${nf(w + x)} ${nf(h + y)})` : '', flat = k === 1 || k === 3;
  return { w: flat ? H : W, h: flat ? W : H, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${k > 0 ? `0 0 ${nf(flat ? h : w)} ${nf(flat ? w : h)}` : `${nf(x)} ${nf(y)} ${nf(w)} ${nf(h)}`}">${defs ? `<defs>${defs}</defs>` : ''}${turn ? `<g transform="${turn}">${all}</g>` : all}</svg>` };
}

class Job {
  readonly vm = new VM(); readonly G: Gfx; readonly F: Fonts; pages: Page[] = []; over = false; early = false; private slips = 0; private readonly a: About; private readonly whole: boolean;
  constructor(b: Bytes, a: About, whole = false) {
    this.a = a; this.whole = whole; const eps = a.eps, box = whole ? undefined : a.box, media: [number, number] = eps && box ? [Math.max(612, box[2]), Math.max(792, box[3])] : a.media ?? [612, 792], paper: Box = eps && box ? box : [0, 0, media[0], media[1]];
    const w = paper[2] - paper[0], h = paper[3] - paper[1], limit: Box = eps ? (box ? [paper[0] - w, paper[1] - h, paper[2] + w, paper[3] + h] : [-5000, -5000, 9000, 9000]) : a.media ? paper : [-10, -10, 1240, 1240];
    this.G = new Gfx(this.vm, media, paper, limit); this.G.sized = !eps; if (a.media && !eps) this.G.declared = true; this.F = new Fonts(this.G); if (a.ai) this.vm.missing = illustrator(this.G, this.F); else if (a.mp) this.vm.missing = metapost(this.vm);
    this.G.onPage = l => { if (l.empty && (eps || !this.a.pages)) return; this.pages.push(this.page(l)); }; this.vm.save(); this.vm.runFile(new File(b));
  }
  private page(l: Layer): Page {
    const { a, G } = this; if (a.eps) {
      const c = l.box.map(v => v / S) as Box, m = Math.max(2, (c[2] - c[0]) * .02), b = this.whole ? undefined : a.box, w = c[2] - c[0], h = c[3] - c[1]; let good = !!b;
      // A box that misses most of a drawing of its own size is a mistake, not a crop.
      if (b && !l.empty && w < (b[2] - b[0]) * 1.4 && h < (b[3] - b[1]) * 1.4) { const x = Math.min(b[2], c[2]) - Math.max(b[0], c[0]), y = Math.min(b[3], c[3]) - Math.max(b[1], c[1]); if (x < w * .6 || y < h * .6) good = false; }
      const box: Box = good ? b! : l.empty ? [0, 0, 612, 792] : [c[0] - m, c[1] - m, c[2] + m, c[3] + m]; const p = draw(l, box, a.side && box[3] - box[1] > box[2] - box[0], true), z = Math.max(p.w, p.h);
      return z < 150 ? { ...p, w: p.w * 300 / z, h: p.h * 300 / z } : p; // an icon made to sit in a line of text would be a speck
    }
    if (G.declared || l.empty) return draw(l, [0, 0, ...G.media], true); const c = l.box.map(v => v / S), b = a.box; let s = PAPER.find(p => c[2] <= p[0] + 4 && c[3] <= p[1] + 4) ?? [Math.max(612, c[2]), Math.max(792, c[3])]; if (b && Math.abs(b[0]) < 2 && Math.abs(b[1]) < 2 && b[2] > 60 && b[3] > 60 && b[2] >= c[2] - 4 && b[3] >= c[3] - 4 && PAPER.some(p => Math.abs(p[0] - b[2]) < 4 && Math.abs(p[1] - b[3]) < 4)) s = [b[2], b[3]]; return draw(l, [0, 0, s[0], s[1]], true);
  }
  /** Works until enough pages are done or the time is up. True when the file has ended. */
  go(until: number, ms: number): boolean {
    const vm = this.vm, end = performance.now() + ms; while (!this.over && this.pages.length < until && performance.now() < end) {
      vm.deadline = end + 200; vm.pause = false;
      try { vm.run(); if (!vm.pause) this.finish(); }
      catch (e) {
        if (e instanceof Halt) { if (e.message !== 'quit') { if (this.a.pages > 1 && ms < 2000) { continue; } this.early = true; } this.finish(); }
        else if (e instanceof PSError || e instanceof RangeError) { const f = vm.es[0]; if (f?.t === 1 && e instanceof PSError && e.ps === 'undefined' && this.slips++ < 30) { vm.es.length = 1; continue; } this.early = true; this.finish(); } else throw e;
      }
    }
    return this.over;
  }
  private finish() { this.over = true; const G = this.G; if (G.depth) return; if (!G.page.empty) G.finishPage(); }
}

/** MetaPost writes words as (text) fontname size fshow, and leaves the rest to TeX. */
const metapost = (vm: VM) => (n: string): Obj | undefined => n === 'fshow' ? new Op(n, () => { const size = vm.pop(), font = vm.pop(); vm.push(font); vm.push(size); for (const x of ['selectfont', 'show']) vm.exec(vm.lookup(x)); }) : /^[A-Za-z][\w-]*$/.test(n) ? lit(n) : undefined;

const plain = (o: Obj, d = 0): Json => o instanceof Name ? o.s : o instanceof Str ? (o.b[0] === 254 && o.b[1] === 255 ? new TextDecoder('utf-16be').decode(o.b) : new TextDecoder().decode(o.b)) : o instanceof Arr ? (d > 20 ? null : o.list().map(x => plain(x, d + 1))) : o instanceof Dict ? (d > 20 ? null : Object.fromEntries([...o.m].map(([k, v]) => [String(k), plain(v, d + 1)]))) : isNum(o) ? val(o) : typeof o === 'boolean' ? o : null;
function options(b: Bytes): Opened {
  const vm = new VM(), got: Json[] = []; vm.deadline = performance.now() + 3000; vm.missing = n => { if (/^set/.test(n)) { const o = vm.pop(); got.push(plain(o)); return null; } return undefined; }; vm.runFile(new File(b)); try { vm.run(); } catch (e) { if (!got.length) throw e; } if (!got.length || typeof got[0] !== 'object') throw new Error('no settings');
  const root = got.length > 1 ? { ...got[0] as object, Page: got[1] } as Json : got[0], r = root as { [k: string]: Json }, ds = r.Description; const say = ds && typeof ds === 'object' && !Array.isArray(ds) ? String(ds.ENU ?? Object.values(ds)[0] ?? '') : ''; return { view: { kind: 'tree', root }, facts: { 'PDF version': r.CompatibilityLevel ? String(r.CompatibilityLevel) : undefined, About: say.slice(0, 200) || undefined } };
}

const open: Open = async (id, { bytes, name }) => {
  if (id === 'joboptions') return options(bytes); if (id === 'ps-gz') bytes = await inflate(bytes, 'gzip', 4e8);
  if (bytes[0] === 0xc5 && bytes[1] === 0xd0) { const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), at = v.getUint32(4, true), n = v.getUint32(8, true); if (at >= bytes.length) throw new Error('cut short'); bytes = bytes.subarray(at, Math.min(bytes.length, at + n)); }
  const top = ascii(bytes, 0, Math.min(bytes.length, 65536)); let lead = top.search(/%!|^%%\w+:?[^\r\n]*[\r\n]/); if (lead < 0 && /^\s*%/.test(top) && /\bdef\b/.test(top) && /\b(moveto|showpage|erasepage|initgraphics)\b/.test(top)) lead = 0; /* a driver that leaves out the first line */ if (lead < 0 || ascii(bytes, 0, 5) === '%PDF-') throw new Error('not PostScript'); bytes = bytes.subarray(lead); if (/FontType1|PS-AdobeFont/.test(ascii(bytes, 0, 60))) throw new Error('a font');
  const a = about(bytes); if (id === 'eps' || id === 'epsi' || id === 'ai-ps' || id === 'mps' || (id === 'ps-gz' && /\.eps/i.test(name))) a.eps = true;
  let job = new Job(bytes, a); const n = a.pages, many = !a.eps && !a.down && n > 1; job.go(a.eps ? 1 : 3000, many ? 1500 : 12000); if (!job.over && !many && !a.eps) job.early = true;
  if (a.eps && a.box && !job.pages.length) { const w = new Job(bytes, a, true); w.go(1, 10000); if (w.pages.length) job = w; }
  if (!job.pages.length && !(many && !job.over)) throw new Error(job.vm.trouble[0] ? `nothing drawn: ${job.vm.trouble[0]}` : 'nothing drawn');
  const facts = () => ({ Title: a.title, 'Made with': a.maker, Pages: job.over || a.eps || !many ? (job.pages.length > 1 ? job.pages.length : undefined) : n, 'Fonts replaced': [...job.F.missing].slice(0, 6).join(', ') || undefined, Note: job.early ? 'Part of this file could not be read' : undefined });
  if (job.over || a.eps || !many) { const pages = a.down ? job.pages.reverse() : job.pages; return { view: { kind: 'pages', pages }, facts: facts() }; }
  const p = job.pages[0]; return { view: { kind: 'pages', count: n, size: p ? [p.w, p.h] : [612, 792] }, facts: facts(), page: i => { if (i >= job.pages.length) job.go(i + 1, 25000); const q = job.pages[i]; if (!q) throw new Error('no such page'); return q; } };
};
export default open;

