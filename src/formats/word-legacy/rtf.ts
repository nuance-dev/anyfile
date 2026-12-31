// Rich Text Format, as Word, WordPad, TextEdit, WordPerfect and everyone else writes it.
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { Fields } from './fields.ts';
import { flat, Flow, ICO, isPara, shade, type Block, type Box, type Cell, type Chp, type Doc, type Item, type Line, type Note, type Pap, type Para, type Pic, type Row, type Side, type Tab } from './model.ts';
import { Album } from './pictures.ts';
import { render } from './render.ts';
import { dec, ofCharset, ofCodepage } from './text.ts';

interface P extends Pap { intbl: boolean; itap: number; style: number; lead?: string; kind?: Tab['kind']; pat: number; fore: string; back: string }
interface State { c: Chp; p: P; f: number; uc: number; to: string; link?: string; under?: boolean; depth: number }
interface CellDef { x: number; box: Box; pat: number; fore: string; back: string; v?: Cell['v']; more?: boolean; start?: boolean; hmore?: boolean; pad?: number }
interface RowDef { left: number; gap: number; h: number; cells: CellDef[]; now: CellDef; align?: Row['align']; head?: boolean; pad?: number; box: Box; ih?: Line | null; iv?: Line | null }
interface Target { flow: Flow; items: Item[]; end?: Chp; until: number; done: (l: Block[]) => void; broke?: boolean }
interface Pict { kind: string; hex: Uint8Array; n: number; half: number; w: number; h: number; gw: number; gh: number; sx: number; sy: number; crop: [number, number, number, number]; bw: number; mm: number }
interface Shape { w: number; left: number; pic?: Pic; text?: Block[]; name: string; val: string; props: Map<string, string>; until: number; wrap: number }

const newP = (): P => ({ ...flat(), intbl: false, itap: 0, style: 0, pat: 0, fore: '', back: '' }), newCell = (): CellDef => ({ x: 0, box: {}, pat: 0, fore: '', back: '' }), newRow = (): RowDef => ({ left: 0, gap: 0, h: 0, cells: [], now: newCell(), box: {} });
const CHARS: Record<string, string> = { tab: '\t', line: '\n', lbr: '\n', emdash: '\u2014', endash: '\u2013', emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005', bullet: '\u2022', lquote: '\u2018', rquote: '\u2019', ldblquote: '\u201c', rdblquote: '\u201d', ltrmark: '\u200e', rtlmark: '\u200f', zwj: '\u200d', zwnj: '\u200c', zwbo: '\u200b', zwnbo: '\u2060', softline: '', chpgn: '1', '~': '\u00a0', _: '\u2011', '-': '\u00ad' };
const UL: Record<string, string> = { ul: 'single', uld: 'dot', uldash: 'dash', uldashd: 'dash', uldashdd: 'dash', uldb: 'double', ulth: 'thick', ulw: 'words', ulwave: 'wave', ulhwave: 'wave', ululdbwave: 'wave', ulthd: 'dot', ulthdash: 'dash', ulldash: 'dash' };
const SKIP = new Set('info generator themedata colorschememapping datastore latentstyles listtable listoverridetable revtbl rsidtbl filetbl xmlnstbl mmathPr wgrffmtfilter operator author title subject keywords comment doccomm company private password passwordhash pnseclvl ftnsep ftnsepc ftncn aftnsep aftnsepc aftncn atnid atnauthor atntime atnicn atndate atnref atrfstart atrfend tc tcn xe bkmkend objdata objclass objname objalias objsect result0 nonshppict shprslt template htmltag mhtmltag fldtype datafield ffname ffdeftext ffformat ffhelptext ffstattext ffentrymcr ffexitmcr ffl userprops oldcprops oldpprops oldtprops oldsprops protusertbl background pgptbl picprop blipuid blipupi falt panose fontemb fontfile hlinkbase nextfile writereservhash xform pnaiu pntxta pntxtb pn docvar listname listpicture tblsbdr do sp0 moMathPr mmath mr defchp defpap pgdscnm pgdsctbl expandedcolortbl cs_ passes'.split(' '));

export async function rtf(b: Bytes, sibling?: Input['sibling']): Promise<Opened> {
  const album = new Album(), fonts = new Map<number, { name: string; cs: number; cp?: number }>(), colours: string[] = [], levels = new Map<number, number>(), notes: Note[] = []; let cpage = 1252, deff = 0, paperW = 12240, mL = 1800, mR = 1800, every = 720, title = false, secs = 0, lost = 0;
  const heads: Record<string, Block[]> = {}; let st: State = { c: { font: '', size: 12 }, p: newP(), f: 0, uc: 1, to: 'body', depth: 0 }; const stack: State[] = [];
  let body: Block[] = []; const outs: Target[] = [{ flow: new Flow(), items: [], until: -1, done: l => { body = l; } }], out = () => outs[outs.length - 1];
  const rows: RowDef[] = [newRow(), newRow()]; let nest = 0, row = rows[0], edge: ((l: Line | null) => void) | null = null, line: Line = { w: .5, style: 'single' }, pict: Pict | null = null; const shapes: Shape[] = [], fields: { until: number; f: Fields; link?: string; kind: string; box?: number }[] = [];
  let bytes: number[] = [], word = '', skipN = 0, high = 0, fontNow = -1, rgb = [-1, 0, 0], starred = false, kStyle = 0;
  const labels: { until: number; o: ReturnType<typeof out>; n: number; t: string }[] = [];
  const has = (s: string) => st.to === s, inText = () => st.to === 'body';
  const encOf = () => { const f = fonts.get(st.f); return f?.cs === 2 ? 'latin' : f?.cp ? ofCodepage(f.cp) : f && f.cs > 1 ? ofCharset(f.cs) : ofCodepage(cpage); };
  const put = (t: string) => {
    if (!t) return; if (st.to === 'fldinst') { fields.at(-1)?.f.code(t); return; } if (has('font')) { const f = fonts.get(fontNow); if (f) f.name += t; return; } if (has('style')) { word += t; return; } if (has('sn')) { const s = shapes.at(-1); if (s) s.name += t; return; } if (has('sv')) { const s = shapes.at(-1); if (s && s.val.length < 200) s.val += t; return; } if (has('mark')) { word += t; return; } if (has('next')) { word += t; return; }
    if (!inText()) return; const o = out(), l = o.items[o.items.length - 1], link = fields.at(-1)?.link, page = fields.at(-1)?.f.kind === 'PAGE'; if (l && 't' in l && l.c === st.c && l.link === link && !!l.page === page) l.t += t; else o.items.push({ t, c: st.c, ...(link ? { link } : {}), ...(page ? { page } : {}) });
  };
  const flush = () => { if (!bytes.length) return; const a = Uint8Array.from(bytes); bytes = []; const e = encOf(); put(e === 'latin' ? String.fromCharCode(...a) : dec(e).decode(a)); };
  const C = (o: Partial<Chp>) => { flush(); st.c = { ...st.c, ...o }; }, P = (o: Partial<P>) => { st.p = { ...st.p, ...o }; };
  const mk = (): Pap => { const { intbl: _i, itap: _t, style, lead: _l, kind: _k, pat, fore, back, ...p } = st.p; void _i; void _t; void _l; void _k; if (pat || back) p.bg = shade(fore, back, pat) ?? p.bg; if (p.level === undefined && levels.has(style)) p.level = levels.get(style); return p; };
  const par = (end: 'par' | 'cell' | 'none', depth = st.p.itap || (st.p.intbl ? 1 : 0)) => { flush(); const o = out(); if (end === 'cell') depth = Math.max(1, depth); const p = mk(); if (o.broke && !depth) { p.newPage = true; o.broke = false; } if (end === 'par' || o.items.length || end === 'cell') { const b: Para = { p, items: o.items, end: st.c }; o.flow.add(b, depth); } o.items = []; if (end === 'cell') o.flow.cell(depth); };
  const bg = (d: { pat: number; fore: string; back: string }) => d.pat || d.back ? shade(d.fore, d.back, d.pat) : undefined;
  const endRow = (depth: number) => {
    flush(); const o = out(), d = depth > 1 ? rows[1] : rows[0]; o.items = []; o.flow.row(depth, cells => {
      if (!cells.length) return null; let x = d.left; const l: Cell[] = [], n = Math.min(cells.length, d.cells.length || cells.length);
      cells.forEach((blocks, i) => { const c = d.cells[i]; if (!c) { if (i < n || !d.cells.length) l.push({ w: 0, blocks }); return; } const w = (c.x - x) / 20; x = c.x; if (c.hmore && l.length) { l[l.length - 1].w += w; return; } const pick = (k: Side, all: Line | null | undefined, inner: Line | null | undefined, atEdge: boolean) => c.box[k] !== undefined ? c.box[k] : atEdge ? all : inner; l.push({ w, blocks, bg: bg(c), v: c.v, down: c.more ? 'more' : c.start ? 'start' : undefined, pad: c.pad, box: { t: pick('t', d.box.t ?? d.ih, d.ih, true), b: pick('b', d.box.b ?? d.ih, d.ih, true), l: pick('l', d.box.l, d.iv, i === 0), r: pick('r', d.box.r, d.iv, i === n - 1) } }); });
      return { left: d.left / 20, h: Math.abs(d.h) / 20, cells: l, align: d.align, head: d.head, pad: d.pad ?? Math.max(1.5, d.gap / 20) };
    });
  };
  const open = (done: Target['done']) => { flush(); outs.push({ flow: new Flow(), items: [], until: stack.length, done }); st.to = 'body'; st.p = newP(); };
  const finish = (t: Target) => { flush(); if (t.items.length) { const p = mk(); t.flow.add({ p, items: t.items, end: st.c }, st.p.itap || (st.p.intbl ? 1 : 0)); t.items = []; } t.done(t.flow.done()); };
  const picEnd = async (q: Pict): Promise<Pic | null> => {
    const d = q.hex.subarray(0, q.n); if (d.length < 8) return null; let g: { key: string; w?: number; h?: number } | null; const w0 = q.gw ? q.gw / 20 : q.kind === 'wmf' || q.kind === 'pict' ? q.w / 2540 * 72 : q.w * .75, h0 = q.gh ? q.gh / 20 : q.kind === 'wmf' || q.kind === 'pict' ? q.h / 2540 * 72 : q.h * .75;
    if (q.kind === 'ddb') { try { const { deviceBits } = await import('./ole1.ts'); g = await album.put(deviceBits(d, q.w, q.h, q.bw || (q.w + 15 >> 4) * 2, 1), 'dib'); } catch { album.lost++; g = null; } } else g = await album.put(d, q.kind, { w: w0, h: h0 }); if (!g) return null;
    const sx = (q.sx || 100) / 100, sy = (q.sy || 100) / 100, [t, r, bt, l] = q.crop, W = w0 || g.w || 0, H = h0 || g.h || 0, crop: Pic['crop'] = W && H && (t || r || bt || l) ? [t / 20 / H, r / 20 / W, bt / 20 / H, l / 20 / W] : undefined; return { key: g.key, w: W ? Math.max(1, (W - (l + r) / 20) * sx) : undefined, h: H ? Math.max(1, (H - (t + bt) / 20) * sy) : undefined, crop };
  };

  const control = (k: string, n: number | null) => {
    const on = n !== 0, v = n ?? 0, star = starred; starred = false;
    if (has('skip')) return; if (k === 'chpgn') { flush(); if (inText()) out().items.push({ t: '', c: st.c, page: true }); return; } if (CHARS[k] !== undefined) { flush(); put(CHARS[k]); return; }
    if (has('fonttbl') || has('font')) { if (k === 'f') { flush(); fontNow = v; st.to = 'font'; if (!fonts.has(v)) fonts.set(v, { name: '', cs: 0 }); st.f = v; } else if (k === 'fcharset') { const f = fonts.get(fontNow); if (f) f.cs = v; } else if (k === 'cpg') { const f = fonts.get(fontNow); if (f) f.cp = v; } else if (SKIP.has(k) || star) st.to = 'skip'; else if (k === 'u') uni(v); return; }
    if (has('colortbl')) { if (k === 'red') rgb[0] = v; else if (k === 'green') rgb[1] = v; else if (k === 'blue') rgb[2] = v; return; }
    if (has('styles') || has('style')) { if (star && k !== 'cs' && k !== 'ts' && k !== 'ds') { st.to = 'skip'; return; } if (k === 's') { kStyle = v; st.to = 'style'; word = ''; } else if (k === 'cs' || k === 'ts' || k === 'ds') { st.to = 'skip'; } else if (k === 'outlinelevel' && v < 9) levels.set(kStyle, v + 1); else if (has('styles')) st.to = 'style'; return; }
    if (has('pict') && pict) { const q = pict; switch (k) { case 'pngblip': q.kind = 'png'; break; case 'jpegblip': q.kind = 'jpeg'; break; case 'emfblip': q.kind = 'emf'; break; case 'wmetafile': q.kind = 'wmf'; q.mm = v; break; case 'macpict': q.kind = 'pict'; break; case 'dibitmap': q.kind = 'dib'; break; case 'wbitmap': q.kind = 'ddb'; break; case 'picw': q.w = v < 0 ? v + 65536 : v; break; case 'pich': q.h = v < 0 ? v + 65536 : v; break; case 'picwgoal': q.gw = v; break; case 'pichgoal': q.gh = v; break; case 'picscalex': q.sx = v; break; case 'picscaley': q.sy = v; break; case 'piccropt': q.crop[0] = v; break; case 'piccropr': q.crop[1] = v; break; case 'piccropb': q.crop[2] = v; break; case 'piccropl': q.crop[3] = v; break; case 'wbmwidthbytes': q.bw = v; break; default: if (star || SKIP.has(k)) st.to = 'skip'; } return; }

    switch (k) {   // groups that go somewhere else
      case 'fonttbl': flush(); st.to = 'fonttbl'; return; case 'colortbl': flush(); st.to = 'colortbl'; rgb = [-1, 0, 0]; return; case 'stylesheet': flush(); st.to = 'styles'; return;
      case 'pict': flush(); st.to = 'pict'; pict = { kind: '', hex: new Uint8Array(4096), n: 0, half: -1, w: 0, h: 0, gw: 0, gh: 0, sx: 100, sy: 100, crop: [0, 0, 0, 0], bw: 0, mm: 0 }; return;
      case 'field': flush(); if (fields.length < 100) { fields.push({ until: stack.length, f: new Fields(), kind: '' }); fields.at(-1)!.f.begin(); } return; case 'fldinst': st.to = 'fldinst'; return;
      case 'fldrslt': { flush(); const f = fields.at(-1); if (f) { const g = f.f.split(); f.link = f.f.link ?? fields.at(-2)?.link; f.kind = f.f.kind; if (g) { st.to = 'body'; put(f.box ? '\u2611' : g); } if (f.f.hidden) { st.to = 'skip'; return; } } st.to = 'body'; return; }
      case 'ffres': case 'ffdefres': { const f = fields.at(-1); if (f && v === 1) f.box = 1; return; } case 'formfield': st.to = 'form'; return;
      case 'header': case 'headerr': case 'headerl': case 'headerf': case 'footer': case 'footerr': case 'footerl': case 'footerf': { const at = `${secs}${k}`; open(l => { heads[at] ??= l; }); return; }
      case 'footnote': { flush(); let label = ''; const o = out(), l = o.items[o.items.length - 1]; if (l && 't' in l && l.t.endsWith('\u0001')) { l.t = l.t.slice(0, -1); if (!l.t) o.items.pop(); } else if (l && 't' in l && l.c.script === 1 && l.t.trim().length < 5) { label = l.t.trim(); o.items.pop(); } const i = notes.push({ kind: 'foot', label, blocks: [] }) - 1; if (outs.length < 6) o.items.push({ note: i }); open(b => { notes[i].blocks = b; }); st.c = { ...st.c, script: undefined }; return; }
      case 'ftnalt': { const n = notes[notes.length - 1]; if (n) n.kind = 'end'; return; } case 'annotation': { flush(); const i = notes.push({ kind: 'comment', label: '', blocks: [] }) - 1; out().items.push({ note: i }); open(b => { notes[i].blocks = b; }); return; }
      case 'chftn': case 'chatn': flush(); if (outs.length === 1 || notes.length && out().until < 0) put('\u0001'); return;
      case 'shp': shapes.push({ w: 0, left: 0, name: '', val: '', props: new Map(), until: stack.length, wrap: 0 }); return; case 'shpinst': case 'shppict': case 'ud': case 'nesttableprops': if (k === 'nesttableprops') { nest = stack.length; row = rows[1]; } return;
      case 'sn': st.to = 'sn'; { const s = shapes.at(-1); if (s) s.name = ''; } return; case 'sv': st.to = 'sv'; { const s = shapes.at(-1); if (s) s.val = ''; } return;
      case 'shptxt': { const s = shapes.at(-1); if (s) open(l => { s.text = l; }); return; } case 'shpleft': { const s = shapes.at(-1); if (s) s.left = v; return; } case 'shpright': { const s = shapes.at(-1); if (s) s.w = v - s.left; return; } case 'shpwr': { const s = shapes.at(-1); if (s) s.wrap = v; return; }
      case 'bkmkstart': flush(); st.to = 'mark'; word = ''; return; case 'NeXTGraphic': flush(); st.to = 'next'; word = ''; return; case 'upr': st.to = 'upr'; return; case 'nonesttables': st.to = 'skip'; return; case 'listtext': case 'pntext': { flush(); const o = out(), l = o.items.at(-1); labels.push({ until: stack.length, o, n: o.items.length, t: l && 't' in l ? l.t : '' }); return; } case 'object': return; case 'result': return;
    }
    if (SKIP.has(k)) { flush(); st.to = 'skip'; return; } if (star) { flush(); st.to = 'skip'; return; }
    if (k in UL) { C({ u: on ? UL[k] : undefined }); return; }
    switch (k) {
      case 'mac': cpage = 10000; break; case 'pc': cpage = 437; break; case 'pca': cpage = 850; break; case 'ansicpg': if (v) cpage = v; break; case 'deff': deff = v; break; case 'uc': st.uc = Math.max(0, Math.min(v, 20)); break; case 'u': uni(v); break;
      case 'paperw': paperW = v; break; case 'margl': mL = v; break; case 'margr': mR = v; break; case 'deftab': if (v > 0) every = v; break; case 'pgwsxn': if (!secs) paperW = v; break; case 'marglsxn': if (!secs) mL = v; break; case 'margrsxn': if (!secs) mR = v; break; case 'titlepg': if (!secs) title = true; break;
      case 'par': case '\n': case '\r': par('par'); break; case 'sect': par('par'); secs++; if (out().until < 0 && brk !== 'none') out().broke = true; brk = ''; break; case 'sbknone': case 'sbkcol': brk = 'none'; break; case 'sbkpage': case 'sbkodd': case 'sbkeven': case 'sectd': brk = ''; break; case 'page': if (inText()) { flush(); if (out().items.length) par('par'); out().broke = true; } break; case 'column': break;
      case 'cell': par('cell', 1); break; case 'nestcell': par('cell', Math.max(2, st.p.itap)); break; case 'row': endRow(1); break; case 'nestrow': endRow(Math.max(2, st.p.itap)); break;
      case 'plain': flush(); st.f = deff; st.c = { font: fonts.get(deff)?.name ?? '', size: 12, ins: st.c.ins, del: st.c.del }; break; case 'f': flush(); st.f = v; st.c = { ...st.c, font: fonts.get(v)?.name ?? st.c.font }; break; case 'fs': if (v > 0) C({ size: v / 2 }); break;
      case 'b': C({ b: on || undefined }); break; case 'i': C({ i: on || undefined }); break; case 'ulnone': C({ u: undefined }); break; case 'strike': C({ strike: on || undefined }); break; case 'striked': C({ twice: on || undefined }); break; case 'caps': C({ caps: on || undefined }); break; case 'scaps': C({ small: on || undefined }); break; case 'v': C({ hide: on || undefined }); break; case 'outl': C({ outline: on || undefined }); break; case 'shad': C({ shadow: on || undefined }); break;
      case 'super': C({ script: 1 }); break; case 'sub': C({ script: 2 }); break; case 'nosupersub': C({ script: undefined }); break; case 'up': C({ rise: (n ?? 6) / 2 || undefined }); break; case 'dn': C({ rise: -(n ?? 6) / 2 || undefined }); break; case 'expndtw': C({ gap: v / 20 || undefined }); break; case 'expnd': if (!st.c.gap) C({ gap: v / 4 || undefined }); break;
      case 'cf': C({ color: colours[v] || undefined }); break; case 'cb': case 'chcbpat': C({ bg: colours[v] || undefined }); break; case 'highlight': C({ bg: v ? colours[v] || ICO[v] || undefined : undefined }); break; case 'revised': C({ ins: on || undefined }); break; case 'deleted': C({ del: on || undefined }); break;
      case 'pard': st.p = newP(); break; case 's': P({ style: v }); break; case 'ql': P({ align: 'left' }); break; case 'qr': P({ align: 'right' }); break; case 'qc': P({ align: 'center' }); break; case 'qj': case 'qd': P({ align: 'justify' }); break; case 'li': case 'lin': P({ left: v / 20 }); break; case 'ri': case 'rin': P({ right: v / 20 }); break; case 'fi': P({ first: v / 20 }); break; case 'sb': P({ before: Math.max(0, v) / 20 }); break; case 'sa': P({ after: Math.max(0, v) / 20 }); break;
      case 'sbauto': if (v) P({ before: 14 }); break; case 'saauto': if (v) P({ after: 14 }); break; case 'sl': P({ line: v ? { pt: Math.abs(v) / 20, exact: v < 0 } : undefined }); break; case 'slmult': if (v === 1 && typeof st.p.line === 'object') P({ line: st.p.line.pt / 12 }); break; case 'contextualspace': P({ snug: String(st.p.style) }); break;
      case 'tldot': case 'tlmdot': P({ lead: '.' }); break; case 'tlhyph': P({ lead: '-' }); break; case 'tlul': case 'tlth': case 'tleq': P({ lead: '_' }); break; case 'tqr': P({ kind: 'r' }); break; case 'tqc': P({ kind: 'c' }); break; case 'tqdec': P({ kind: 'd' }); break; case 'tx': if (st.p.tabs.length < 200) P({ tabs: [...st.p.tabs, { at: v / 20, kind: st.p.kind ?? 'l', lead: st.p.lead }], kind: undefined, lead: undefined }); break; case 'tb': P({ kind: undefined, lead: undefined }); break;
      case 'pagebb': P({ newPage: on }); break; case 'outlinelevel': P({ level: v < 9 ? v + 1 : undefined }); break; case 'rtlpar': P({ rtl: true }); break; case 'ltrpar': P({ rtl: undefined }); break; case 'intbl': P({ intbl: true }); break; case 'itap': P({ itap: Math.min(v, 12), intbl: v > 0 }); break; case 'shading': P({ pat: v / 10000 }); break; case 'cbpat': P({ back: colours[v] || '' }); break; case 'cfpat': P({ fore: colours[v] || '' }); break;
      case 'dropcapli': P({ drop: v || undefined }); break; case 'absw': P({ frame: { w: v / 20, side: st.p.frame?.side ?? 'left' } }); break; case 'posxr': case 'posxo': P({ frame: { w: st.p.frame?.w, side: 'right' } }); break; case 'posxc': P({ frame: { w: st.p.frame?.w, side: 'none' } }); break; case 'posx': if (v > 5000) P({ frame: { w: st.p.frame?.w, side: 'right' } }); break;
      case 'brdrt': case 'brdrb': case 'brdrl': case 'brdrr': { const q = k[4] as Side; edge = l => P({ box: { ...st.p.box, [q]: l } }); break; } case 'box': edge = l => P({ box: { t: l, l, b: l, r: l } }); break; case 'brdrbtw': case 'brdrbar': edge = null; break; case 'chbrdr': edge = null; break;
      case 'clbrdrt': case 'clbrdrb': case 'clbrdrl': case 'clbrdrr': { const q = k[6] as Side, c = row.now; edge = l => { c.box[q] = l; }; break; } case 'trbrdrt': case 'trbrdrb': case 'trbrdrl': case 'trbrdrr': { const q = k[6] as Side, d = row; edge = l => { d.box[q] = l; }; break; } case 'trbrdrh': { const d = row; edge = l => { d.ih = l; }; break; } case 'trbrdrv': { const d = row; edge = l => { d.iv = l; }; break; }
      case 'brdrs': case 'brdrth': case 'brdrdb': case 'brdrdot': case 'brdrdash': case 'brdrhair': case 'brdrsh': case 'brdrdashsm': case 'brdrdashd': case 'brdrdashdd': case 'brdrtriple': case 'brdrwavy': case 'brdremboss': case 'brdrengrave': case 'brdrinset': case 'brdroutset': case 'brdrtnthsg': case 'brdrthtnsg': case 'brdrtnthmg': case 'brdrthtnmg': case 'brdrtnthlg': case 'brdrthtnlg': line = { w: .75, style: /db|tr|tnth|thtn/.test(k) ? 'double' : /dot/.test(k) ? 'dot' : /dash/.test(k) ? 'dash' : /emboss|outset/.test(k) ? 'outset' : /engrave|inset/.test(k) ? 'inset' : 'single' }; edge?.(line); break; case 'brdrnone': case 'brdrnil': case 'brdrtbl': line = { w: 0, style: 'none' }; edge?.(null); break;
      case 'brdrw': if (line.style !== 'none') line.w = Math.max(.25, Math.min(v, 160) / 20) * (line.style === 'double' ? 3 : 1); break; case 'brdrcf': line.color = colours[v] || undefined; break; case 'brsp': line.pad = v / 20; break;
      case 'trowd': { const q = newRow(); if (nest || st.p.itap > 1) rows[1] = q; else rows[0] = q; row = q; break; } case 'trleft': row.left = v; break; case 'trgaph': row.gap = v; break; case 'trrh': row.h = v; break; case 'trqc': row.align = 'center'; break; case 'trqr': row.align = 'right'; break; case 'trhdr': row.head = true; break; case 'trpaddl': if (v) row.pad = v / 20; break;
      case 'cellx': if (row.cells.length < 200) { row.now.x = v; row.cells.push(row.now); row.now = newCell(); } break; case 'clvmgf': row.now.start = true; break; case 'clvmrg': row.now.more = true; break; case 'clmrg': row.now.hmore = true; break; case 'clvertalc': row.now.v = 'middle'; break; case 'clvertalb': row.now.v = 'bottom'; break; case 'clcbpat': row.now.back = colours[v] || ''; break; case 'clcfpat': row.now.fore = colours[v] || ''; break; case 'clshdng': row.now.pat = v / 10000; break;
      
    }
  };
  let brk = '';
  const uni = (v: number) => { flush(); if (v < 0) v += 65536; skipN = st.uc; if (v >= 0xd800 && v < 0xdc00) { high = v; return; } if (v >= 0xdc00 && v < 0xe000) { if (high) put(String.fromCharCode(high, v)); high = 0; return; } high = 0; if (v < 0x110000 && v) put(v > 0xffff ? String.fromCodePoint(v) : String.fromCharCode(v)); };
  const byte = (c: number) => {
    if (skipN) { skipN--; return; } if (has('skip') || has('form') || has('upr')) return;
    if (has('pict') && pict) { const q = pict, h = c >= 48 && c < 58 ? c - 48 : c >= 97 && c < 103 ? c - 87 : c >= 65 && c < 71 ? c - 55 : -1; if (h < 0) return; if (q.half < 0) q.half = h; else { grow(q, 1); q.hex[q.n++] = q.half << 4 | h; q.half = -1; } return; }
    if (has('colortbl')) { if (c === 59) { colours.push(rgb[0] < 0 ? '' : '#' + rgb.map(x => Math.max(0, Math.min(255, x)).toString(16).padStart(2, '0')).join('')); rgb = [-1, 0, 0]; } return; }
    if (has('font') && c === 59) { flush(); st.to = 'fonttbl'; return; } if (has('style') && c === 59) { flush(); const m = /^(?:heading|überschrift|titre|título|titolo|kop|rubrik) ?(\d)/i.exec(word.trim()); if (m) levels.set(kStyle, +m[1]); else if (/^title$/i.test(word.trim())) levels.set(kStyle, 1); st.to = 'styles'; word = ''; return; } if (has('styles') || has('fonttbl')) return;
    bytes.push(c); if (bytes.length > 8000 && c < 128) flush();
  };
  const grow = (q: Pict, n: number) => { if (q.n + n > q.hex.length) { const t = new Uint8Array(Math.min(b.length + 64, Math.max(q.hex.length * 2, q.n + n))); t.set(q.hex.subarray(0, q.n)); q.hex = t; } };

  let i = 0; const N = b.length; while (i < N && b[i] !== 0x7b) i++;
  for (; i < N; i++) {
    const c = b[i];
    if (c === 0x7b) { flush(); skipN = 0; if (stack.length > 400) { lost++; break; } stack.push(st); st = { ...st, depth: st.depth + 1 }; if (st.to === 'upr') st.to = 'skip'; starred = false; continue; }
    if (c === 0x7d) {
      flush(); skipN = 0; const was = st, d = stack.length;
      // A list label that holds no sign takes no room either.
      if (labels.at(-1)?.until === d) { const { o, n, t } = labels.pop()!, l = o.items[n - 1]; if (o.items.slice(n).every(x => 't' in x && !x.t.trim()) && !(l && 't' in l && l.t.slice(t.length).trim())) { o.items.length = Math.min(n, o.items.length); if (l && 't' in l) l.t = t; } }
      if (was.to === 'pict' && pict && stack[d - 1]?.to !== 'pict') { const q = pict; pict = null; const g = await picEnd(q); if (g) { const s = shapes.at(-1); if (s && stack[d - 1]?.to === 'sv') s.pic = g; else if (stack[d - 1]?.to === 'body') out().items.push({ pic: g, link: fields.at(-1)?.link }); } }
      if (was.to === 'mark' && stack[d - 1]?.to !== 'mark' && word.trim()) out().items.push({ mark: word.trim() });
      if (was.to === 'next' && stack[d - 1]?.to !== 'next') { const f = word.trim(); if (f && sibling && !/[\\/]/.test(f)) { const x = await sibling(f).catch(() => null); if (x) { const g = await album.put(x); if (g) out().items.push({ pic: g }); } else album.lost++; } }
      if (was.to === 'sv' && stack[d - 1]?.to !== 'sv') { const s = shapes.at(-1); if (s) s.props.set(s.name.trim(), s.val.trim()); }
      while (outs.length > 1 && out().until === d) finish(outs.pop()!);
      const p = stack.pop(); if (!p) break; const prev = p; st = prev; if (d <= nest) { nest = 0; row = rows[0]; }
      if (fields.length && fields[fields.length - 1].until === d) { const f = fields.pop()!; if (!f.kind) { const g = f.f.split(); if (g) put(f.box ? '\u2611' : g); } }
      if (shapes.length && shapes[shapes.length - 1].until === d) { const s = shapes.pop()!, w = s.w / 20, float = s.wrap === 1 || w > 330 || s.wrap === 3 ? 'block' as const : s.left > 3600 || s.props.get('posh') === '3' ? 'right' as const : 'left' as const; if (s.pic) out().items.push({ pic: { ...s.pic, w: w > 1 ? w : s.pic.w, h: w > 1 && s.pic.w && s.pic.h ? s.pic.h * w / s.pic.w : s.pic.h, float } }); if (s.text?.some(x => !isPara(x) || x.items.length)) { const hue = (k: string) => { const v = s.props.get(k); if (v === undefined) return; const n = +v; return '#' + [n & 255, n >> 8 & 255, n >> 16 & 255].map(q => q.toString(16).padStart(2, '0')).join(''); }; out().items.push({ side: s.text, w: w > 10 ? w : undefined, float, bg: s.props.get('fFilled') === '0' ? undefined : hue('fillColor'), line: s.props.get('fLine') === '0' ? undefined : { w: +(s.props.get('lineWidth') ?? 9525) / 12700, style: 'single', color: hue('lineColor') ?? '#000000' } }); } }
      if (!stack.length) break; continue;
    }
    if (c === 0x5c) {
      const e = b[++i]; if (e === undefined) break;
      if (e >= 97 && e <= 122 || e >= 65 && e <= 90) {
        let k = ''; while (i < N && k.length < 40 && (b[i] >= 97 && b[i] <= 122 || b[i] >= 65 && b[i] <= 90)) k += String.fromCharCode(b[i++]); let neg = false, n: number | null = null; if (b[i] === 45) { neg = true; i++; } while (i < N && b[i] >= 48 && b[i] <= 57) { n = Math.min(1e10, (n ?? 0) * 10 + b[i++] - 48); } if (neg && n !== null) n = -n; if (b[i] !== 32) i--;
        if (k === 'bin') { const l = Math.max(0, Math.min(n ?? 0, N - i - 1)); const q = pict as Pict | null; if (q && has('pict')) { grow(q, l); q.hex.set(b.subarray(i + 1, i + 1 + l), q.n); q.n += l; } i += l; continue; }
        if (skipN) { skipN--; continue; } if (high && k !== 'u') high = 0; control(k, n); continue;
      }
      if (e === 39) { const h = parseInt(String.fromCharCode(b[i + 1] ?? 48, b[i + 2] ?? 48), 16); i += 2; if (!Number.isNaN(h)) byte(h); continue; }
      if (e === 42) { starred = true; continue; } if (e === 92 || e === 123 || e === 125) { byte(e); continue; } if (skipN) { skipN--; continue; } control(e === 13 ? '\r' : String.fromCharCode(e), null); continue;
    }
    if (c === 13 || c === 10 || c === 0) continue; if (c === 9) { control('tab', null); continue; } byte(c);
  }
  flush(); while (outs.length) finish(outs.pop()!);
  const base: Chp = { font: fonts.get(deff)?.name || 'Times New Roman', size: 12 }; let nf = 0, ne = 0; for (const n of notes) { n.label ||= n.kind === 'end' ? String(++ne) : n.kind === 'foot' ? String(++nf) : String(notes.filter(q => q.kind === 'comment').indexOf(n) + 1); const f = n.blocks[0]; if (f && isPara(f)) { while (f.items[0] && 't' in f.items[0] && /^[\s\u0001]*$/.test(f.items[0].t)) f.items.shift(); const t = f.items[0]; if (t && 't' in t) { t.t = t.t.replace(/^[\u0001\s]+/, ''); if (t.t.trim() === n.label && f.items.length > 1) f.items.shift(); } } }
  const pick = (k: string) => title ? heads[`0${k}f`] : heads[`0${k}`] ?? heads[`0${k}r`] ?? heads[`0${k}l`], width = (paperW - mL - mR) / 20;
  const fix = (l: Block[]) => { for (const x of l) if (isPara(x)) { for (const t of x.items) if ('t' in t) { if (!t.c.font) t.c = { ...t.c, font: base.font }; } else if ('side' in t) fix(t.side); if (x.end && !x.end.font) x.end = { ...x.end, font: base.font }; } else if ('rows' in x) for (const r of x.rows) for (const c of r.cells) fix(c.blocks); };
  const head = pick('header'), foot = pick('footer'); for (const l of [body, head, foot, ...notes.map(n => n.blocks)]) if (l) fix(l);
  const last = body[body.length - 1]; if (last && isPara(last) && !last.items.length) body.pop();
  const doc: Doc = { blocks: body, notes, head, foot, width: width > 100 ? width : 432, tab: every / 20, base, lost: album.gaps }; return render(doc, album.images);
}
