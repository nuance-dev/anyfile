// InDesign's open side: IDML packages, IDMS snippets and ICML stories. Same XML, different wrapping.
import { decodeText, Xml, Zip, esc } from '../../core/bytes.ts';
import type { Input, Opened, Page } from '../../core/types.ts';
import { at, band, boxOf, cmyk, hex, ID, image, inv, lab, mat, mul, n2, page, picture, tint, type Box, type Mat, type Pic } from './draw.ts';
import { face } from './fonts.ts';
import { FRAME, COLUMN, PAGE, INDENT, RIGHT, fit, type Cell, type Edge, type Frame, type Look, type Obj, type Para, type Piece, type Set as Laid } from './type.ts';

type Flat = Record<string, string | Xml>;
const NUM = '\ue010', NEXT = '\ue011';
const ITEMS = new Set(['Rectangle', 'Oval', 'Polygon', 'GraphicLine', 'TextFrame', 'Group', 'MultiStateObject', 'Button', 'EPSText', 'CheckBox', 'ComboBox', 'ListBox', 'RadioButton', 'TextBox', 'SignatureField']);
const PICS = new Set(['Image', 'EPS', 'PDF', 'WMF', 'PICT', 'ImportedPage', 'Graphic', 'SVG']);
const nums = (s?: string) => (s ?? '').trim().split(/\s+/).map(Number), num = (v: unknown, d = 0) => { const n = typeof v === 'string' && v ? Number(v) : NaN; return Number.isFinite(n) ? n : d; };
const str = (v: unknown) => typeof v === 'string' ? v : undefined;
export const parse = (s: string) => Xml.parse(s.replace(/<\?ACE (\w+)\?>/g, (_, c: string) => c === '18' ? NUM : c === '7' ? INDENT : c === '8' ? RIGHT : ''));

interface Hit { pts: [number, number][]; id: string }
interface Slot { node: Xml; m: Mat; page?: number; name: string; next: string; hits: Hit[] }

export class Book {
  look = new Map<string, Xml>(); colors = new Map<string, Xml>(); layers = new Map<string, { i: number; on: boolean }>(); stories = new Map<string, Xml>(); masters = new Map<string, Xml>(); spreads: Xml[] = []; slots = new Map<string, Slot>(); first = new Map<string, string>(); info: Record<string, string> = {};
  missing = new Set<string>(); small = new Set<string>(); notes = 0; private flats = new Map<string, Flat>(); private pics = new Map<Xml, Pic | null>(); private done = new Map<string, Map<string, string>>(); private uid = 0; private hidden = new Set<string>(); private count = new Map<string, number>();
  near: (n: string) => Promise<Uint8Array | null>;
  constructor(near: (n: string) => Promise<Uint8Array | null>) { this.near = near; }

  take(x: Xml) {
    for (const n of x.nodes) {
      const t = n.tag, id = n.attr.Self;
      if (t === 'Spread') this.spreads.push(n); else if (t === 'MasterSpread') this.masters.set(id, n);
      else if (t === 'Story' && n.attr.Self) this.stories.set(id, n);
      else if (/^(Color|Gradient|Tint|MixedInk|Swatch|StrokeStyle|DashedStrokeStyle|DottedStrokeStyle|StripedStrokeStyle|PastedSmoothShade)$/.test(t)) this.colors.set(id, n);
      else if (/Style$/.test(t) && id) this.look.set(id, n);
      else if (t === 'Layer') this.layers.set(id, { i: this.layers.size, on: n.attr.Visible !== 'false' });
      else if (/^(Document|RootParagraphStyleGroup|RootCharacterStyleGroup|RootObjectStyleGroup|RootTableStyleGroup|RootCellStyleGroup|\w+StyleGroup|ColorGroup|idPkg:\w+|SnippetRoot|WordRTFImportPreference)$/.test(t)) this.take(n);
    }
  }

  /* Styles */
  private static flat(n: Xml, out: Flat = {}): Flat { for (const k in n.attr) out[k] = n.attr[k]; for (const p of n.of('Properties')) for (const q of p.nodes) out[q.tag] = q.nodes.length || Object.keys(q.attr).some(k => k !== 'type') ? q : q.text; return out; }
  style(kind: string, id?: string, deep = 0): Flat {
    if (!id || id === 'n' || deep > 20) return {}; const key = this.look.has(id) ? id : this.look.has(`${kind}/${id}`) ? `${kind}/${id}` : id, was = this.flats.get(key); if (was) return was; const n = this.look.get(key); if (!n) return {};
    const own = Book.flat(n), base = str(own.BasedOn), up = base && base !== id ? this.style(kind, base, deep + 1) : {}; for (const k of ['Self', 'Name', 'BasedOn', 'KeyboardShortcut', 'NextStyle', 'Imported', 'StyleUniqueId']) delete own[k];
    if (kind === 'ObjectStyle') { if (own.EnableFill === 'false') { delete own.FillColor; delete own.FillTint; } if (own.EnableStroke === 'false') { delete own.StrokeColor; delete own.StrokeWeight; } for (const c of n.nodes) if (c.tag !== 'Properties') for (const k in c.attr) own[`${c.tag}.${k}`] = c.attr[k]; for (const c of n.all('InsetSpacing')) own['TextFramePreference.InsetSpacing'] = c; const t = n.one('TransparencySetting'); if (t) for (const c of t.nodes) for (const k in c.attr) own[`T.${c.tag}.${k}`] = c.attr[k]; }
    const f = { ...up, ...own }; this.flats.set(key, f); return f;
  }

  /* Colour */
  color(id?: string, share = -1, text?: string): string | null {
    if (!id || id === 'n' || id === 'Swatch/None' || id === 'None') return null; if (/^(Text Color|Swatch\/\$ID\/Text Color|Text_Color)$/.test(id) || id.endsWith('/Text Color')) return text ?? '#000000'; if (/Registration$/.test(id) || id === 'Color/Black' && !this.colors.has(id)) return '#000000'; if (/\/Paper$/.test(id)) { const p = this.colors.get(id); if (!p) return '#ffffff'; }
    const n = this.colors.get(id) ?? this.colors.get(`Color/${id}`); if (!n) return '#000000'; const a = n.attr;
    if (n.tag === 'Tint') return tint(this.color(a.BaseColor, -1, text) ?? '#ffffff', num(a.TintValue, 100) / 100);
    if (n.tag === 'Gradient') { const s = n.all('GradientStop')[0]; return s ? this.color(s.attr.StopColor, -1, text) : null; }
    let sp = a.Space, v = nums(a.ColorValue); if (a.AlternateSpace && a.AlternateSpace !== 'NoAlternateColor' && sp !== 'RGB' && sp !== 'CMYK' && sp !== 'LAB') { sp = a.AlternateSpace; v = nums(a.AlternateColorValue); }
    const c = sp === 'CMYK' ? hex(...cmyk(v[0] / 100, v[1] / 100, v[2] / 100, v[3] / 100)) : sp === 'LAB' ? hex(...lab(v[0], v[1], v[2])) : hex(v[0], v[1], v[2]); return share >= 0 && share < 100 ? tint(c, share / 100) : c;
  }
  private paint(id: string | undefined, share: number, f: (k: string) => string | Xml | undefined, kind: 'Fill' | 'Stroke', b: Box, defs: string[]): string | null {
    const g = id && this.colors.get(id); if (!g || g.tag !== 'Gradient') return this.color(id, share);
    const stops = g.all('GradientStop').map(s => ({ c: this.color(s.attr.StopColor, num(s.attr.StopTint, -1)) ?? '#ffffff', o: num(s.attr.Location) / 100, m: num(s.attr.Midpoint, 50) / 100 })).sort((a, b) => a.o - b.o), all: string[] = [];
    stops.forEach((s, i) => { const p = stops[i - 1]; if (p && Math.abs(s.m - .5) > .02) all.push(`<stop offset="${n2(p.o + (s.o - p.o) * s.m)}" stop-color="${half(p.c, s.c)}"/>`); all.push(`<stop offset="${Math.round(s.o * 1e4) / 1e4}" stop-color="${s.c}"/>`); });
    let len = num(f(`Gradient${kind}Length`)), [x, y] = nums(str(f(`Gradient${kind}Start`)) ?? '0 0'); const ang = num(f(`Gradient${kind}Angle`)) * Math.PI / 180, rad = g.attr.Type === 'Radial', w = b.x1 - b.x0, h = b.y1 - b.y0;
    if (!len) { if (rad) { x = b.x0 + w / 2; y = b.y0 + h / 2; len = Math.hypot(w, h) / 2; } else { len = Math.abs(w * Math.cos(ang)) + Math.abs(h * Math.sin(ang)); x = b.x0 + w / 2 - Math.cos(ang) * len / 2; y = b.y0 + h / 2 + Math.sin(ang) * len / 2; } }
    const i = `g${++this.uid}`; defs.push(rad ? `<radialGradient id="${i}" gradientUnits="userSpaceOnUse" cx="${n2(x)}" cy="${n2(y)}" r="${n2(len)}">${all.join('')}</radialGradient>` : `<linearGradient id="${i}" gradientUnits="userSpaceOnUse" x1="${n2(x)}" y1="${n2(y)}" x2="${n2(x + Math.cos(ang) * len)}" y2="${n2(y - Math.sin(ang) * len)}">${all.join('')}</linearGradient>`); return `url(#${i})`;
  }

  /* Shapes */
  static paths(n: Xml) {
    const g = n.one('Properties')?.one('PathGeometry'); return (g?.all('GeometryPathType') ?? []).map(p => ({ open: p.attr.PathOpen === 'true', pts: p.all('PathPointType').map(q => [...nums(q.attr.Anchor), ...nums(q.attr.LeftDirection ?? q.attr.Anchor), ...nums(q.attr.RightDirection ?? q.attr.Anchor)]).filter(q => q.length === 6 && q.every(Number.isFinite)) })).filter(p => p.pts.length);
  }
  static rect(p: number[][]) { return p.length === 4 && p.every((q, i) => { const r = p[(i + 1) % 4]; return (Math.abs(q[0] - r[0]) < .01 || Math.abs(q[1] - r[1]) < .01) && Math.hypot(q[2] - q[0], q[3] - q[1], q[4] - q[0], q[5] - q[1]) < .01; }); }
  static poly(ps: { open: boolean; pts: number[][] }[]): [number, number][] {
    const o: [number, number][] = []; for (const { pts, open } of ps) pts.forEach((p, i) => { o.push([p[0], p[1]]); const q = pts[(i + 1) % pts.length]; if (i === pts.length - 1 && open) return; if (Math.hypot(p[4] - p[0], p[5] - p[1], q[2] - q[0], q[3] - q[1]) > .01) for (let k = 1; k < 8; k++) { const t = k / 8, u = 1 - t; o.push([u ** 3 * p[0] + 3 * u * u * t * p[4] + 3 * u * t * t * q[2] + t ** 3 * q[0], u ** 3 * p[1] + 3 * u * u * t * p[5] + 3 * u * t * t * q[3] + t ** 3 * q[1]]); } }); return o;
  }
  private d(n: Xml, f: (k: string) => string | Xml | undefined, ps: { open: boolean; pts: number[][] }[]): string {
    if (ps.length === 1 && !ps[0].open && Book.rect(ps[0].pts)) {
      const b = boxOf(ps[0].pts.map(p => [p[0], p[1]])), w = b.x1 - b.x0, h = b.y1 - b.y0, C = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(c => { const o = str(f(`${c}CornerOption`)) ?? str(f('CornerOption')) ?? 'None'; return { o, r: o === 'None' ? 0 : Math.min(num(f(`${c}CornerRadius`) ?? f('CornerRadius')), w / 2, h / 2) }; });
      if (C.some(c => c.r > 0)) {
        const P = [[b.x0, b.y0, 0, 1, 1, 0], [b.x1, b.y0, -1, 0, 0, 1], [b.x1, b.y1, 0, -1, -1, 0], [b.x0, b.y1, 1, 0, 0, -1]]; let s = '';
        P.forEach(([x, y, ax, ay, bx, by], i) => { const { o, r } = C[i], a = `${n2(x + ax * r)} ${n2(y + ay * r)}`, e = `${n2(x + bx * r)} ${n2(y + by * r)}`; s += `${i ? 'L' : 'M'}${a}`; if (r) s += o === 'RoundedCorner' ? `A${n2(r)} ${n2(r)} 0 0 1 ${e}` : o === 'InverseRoundedCorner' ? `A${n2(r)} ${n2(r)} 0 0 0 ${e}` : o === 'BeveledCorner' ? `L${e}` : `L${n2(x + (ax + bx) * r)} ${n2(y + (ay + by) * r)}L${e}`; }); return s + 'Z';
      }
    }
    void n; return ps.map(({ pts, open }) => { let s = `M${n2(pts[0][0])} ${n2(pts[0][1])}`; for (let i = 1; i <= pts.length; i++) { if (i === pts.length && open) break; const p = pts[i - 1], q = pts[i % pts.length], line = Math.abs(p[4] - p[0]) + Math.abs(p[5] - p[1]) + Math.abs(q[2] - q[0]) + Math.abs(q[3] - q[1]) < .01; if (line) { if (i < pts.length) s += `L${n2(q[0])} ${n2(q[1])}`; } else s += `C${n2(p[4])} ${n2(p[5])} ${n2(q[2])} ${n2(q[3])} ${n2(q[0])} ${n2(q[1])}`; } return s + (open ? '' : 'Z'); }).join('');
  }
  static mp(p: Xml): Mat { const v = nums(p.attr.MasterPageTransform); return v.length === 6 && v.every(Number.isFinite) ? v as Mat : ID; }
  static m(n: Xml): Mat { const v = nums(n.attr.ItemTransform); return v.length === 6 && v.every(Number.isFinite) ? v as Mat : ID; }
  private get(n: Xml) { const own = Book.flat(n), st = this.style('ObjectStyle', n.attr.AppliedObjectStyle); return (k: string): string | Xml | undefined => { const i = k.indexOf('.'); if (i < 0) return own[k] ?? st[k]; const [a, b, c] = k.split('.'), e = a === 'T' ? n.one('TransparencySetting')?.one(b)?.attr[c] : n.one(a)?.attr[b] ?? (n.one(a)?.one('Properties')?.one(b)); return e ?? st[k]; }; }

  /* What makes text step aside, in spread space */
  hits(items: Xml[], m: Mat, out: Hit[] = []) {
    for (const n of items) { if (!ITEMS.has(n.tag) || this.off(n)) continue; const M = mul(m, Book.m(n)), f = this.get(n), mode = str(f('TextWrapPreference.TextWrapMode')); if (mode && mode !== 'None') { const ps = Book.paths(n); if (ps.length) { let pts = Book.poly(ps); const b = boxOf(pts), o = f('TextWrapPreference.TextWrapOffset'), a = o instanceof Xml ? o.attr : {}; if (mode !== 'Contour' || Book.rect(ps[0].pts)) { const B = { x0: b.x0 - num(a.Left), y0: b.y0 - num(a.Top), x1: b.x1 + num(a.Right), y1: b.y1 + num(a.Bottom) }; if (mode === 'JumpObjectTextWrap' || mode === 'NextColumnTextWrap') { B.x0 -= 5000; B.x1 += 5000; } pts = [[B.x0, B.y0], [B.x1, B.y0], [B.x1, B.y1], [B.x0, B.y1]]; } out.push({ pts: pts.map(p => at(M, p[0], p[1])), id: n.attr.Self }); } } this.hits(n.nodes, M, out); }
    return out;
  }
  off(n: Xml) { const l = n.attr.ItemLayer; return n.attr.Visible === 'false' || !!l && this.layers.get(l)?.on === false || this.hidden.has(n.attr.Self); }

  /** Finds every text frame, so that a story can be set before the pages it runs through are drawn. */
  index() {
    this.spreads.forEach(s => { const pages = s.of('Page').map(p => ({ n: p.attr.Name ?? '', b: (() => { const g = nums(p.attr.GeometricBounds), m = Book.m(p); return g.length === 4 ? boxOf([at(m, g[1], g[0]), at(m, g[3], g[2])]) : { x0: 0, y0: 0, x1: 0, y1: 0 }; })() })), hits = this.hits(s.nodes, ID); this.seek(s.nodes, ID, pages, hits); });
    for (const [id, s] of this.slots) if (s.node.attr.PreviousTextFrame === 'n' || !s.node.attr.PreviousTextFrame || !this.slots.has(s.node.attr.PreviousTextFrame)) this.first.set(s.node.attr.ParentStory, this.first.get(s.node.attr.ParentStory) ?? id);
  }
  private pageNo = 0;
  private seek(items: Xml[], m: Mat, pages: { n: string; b: Box }[], hits: Hit[]) {
    for (const n of items) { if (!ITEMS.has(n.tag)) continue; const M = mul(m, Book.m(n)); if (n.tag === 'TextFrame') { const ps = Book.poly(Book.paths(n)), b = ps.length ? boxOf(ps.map(p => at(M, p[0], p[1]))) : null, cx = b ? (b.x0 + b.x1) / 2 : 0, p = pages.find(p => cx >= p.b.x0 && cx <= p.b.x1) ?? pages[0]; this.slots.set(n.attr.Self, { node: n, m: M, page: this.pageNo + pages.indexOf(p), name: p?.n ?? '', next: n.attr.NextTextFrame ?? 'n', hits }); } this.seek(n.nodes, M, pages, hits); }
    if (m === ID) this.pageNo += pages.length;
  }

  /* Text */
  private lookOf(p: Flat, c: Flat): Look {
    const g = (k: string) => c[k] ?? p[k], size = num(g('PointSize'), 12), fam = str(g('AppliedFont')) || 'Minion Pro', L = g('Leading'), color = str(g('FillColor')), pos = str(g('Position')) ?? 'Normal', cap = str(g('Capitalization')), small = /^(Superscript|Subscript|OTSuperscript|OTSubscript)$/.test(pos), sc = str(g('StrokeColor')), sw = num(g('StrokeWeight'), 1);
    let rise = num(g('BaselineShift')), s = size; if (small) { rise += /Super/.test(pos) ? size * .333 : -size * .12; s = size * .583; }
    const st = str(g('FontStyle')) ?? '', tone = this.color(color, num(g('FillTint'), -1)), line = sc && !/None$/.test(sc) && sw > 0 ? this.color(sc, num(g('StrokeTint'), -1)) : null;
    return { face: face(fam, st), size: s * num(g('VerticalScale'), 100) / 100, lead: typeof L === 'string' && L !== 'Auto' && num(L) ? num(L) : small ? size * num(p.AutoLeading, 120) / 100 : 0, color: tone ?? 'none', track: num(g('Tracking')) || undefined, rise: rise || undefined, sx: num(g('HorizontalScale'), 100) / num(g('VerticalScale'), 100) || 1, under: g('Underline') === 'true', strike: g('StrikeThru') === 'true', caps: cap === 'AllCaps' || cap === 'CapToSmallCap' && false ? 'all' : cap === 'SmallCaps' || cap === 'CapToSmallCap' ? 'small' : undefined, stroke: line ?? undefined, strokeW: line ? sw : undefined };
  }
  private paraOf(p: Flat): Para {
    const J = str(p.Justification) ?? 'LeftAlign', al = J === 'CenterAlign' ? 'center' : J === 'RightAlign' ? 'right' : J === 'FullyJustified' ? 'full' : /Justified$/.test(J) ? 'justify' : 'left', lk = this.lookOf(p, {}), st = str(p.StartParagraph);
    const rule = (k: 'RuleAbove' | 'RuleBelow') => p[k] === 'true' ? { w: num(p[`${k}LineWeight`], 1), color: this.color(str(p[`${k}Color`]) ?? 'Text Color', num(p[`${k}Tint`], -1), lk.color) ?? 'none', off: k === 'RuleAbove' ? -num(p.RuleAboveOffset) - num(p.RuleAboveLineWeight, 1) / 2 : num(p.RuleBelowOffset) + num(p.RuleBelowLineWeight, 1) / 2, left: num(p[`${k}LeftIndent`]), right: num(p[`${k}RightIndent`]), text: p[`${k}Width`] === 'TextWidth' } : undefined;
    const tabs = p.TabList instanceof Xml ? p.TabList.of('ListItem').map(t => { const a = t.one('Alignment')?.text ?? 'LeftAlign'; return { at: num(t.one('Position')?.text), align: (a === 'CenterAlign' ? 'center' : a === 'RightAlign' ? 'right' : a === 'CharacterAlign' ? 'decimal' : 'left') as 'left', fill: t.one('Leader')?.text || undefined }; }).sort((a, b) => a.at - b.at) : undefined;
    return { pieces: [], align: al, last: J === 'CenterJustified' ? 'center' : J === 'RightJustified' ? 'right' : undefined, first: num(p.FirstLineIndent), left: num(p.LeftIndent), right: num(p.RightIndent), before: num(p.SpaceBefore), after: num(p.SpaceAfter), auto: num(p.AutoLeading, 120) / 100, tabs, above: rule('RuleAbove'), below: rule('RuleBelow'), drop: num(p.DropCapLines) > 1 && num(p.DropCapCharacters) > 0 ? { lines: num(p.DropCapLines), chars: num(p.DropCapCharacters) } : undefined, start: st === 'NextColumn' ? 'column' : st === 'NextFrame' ? 'frame' : /Page/.test(st ?? '') ? 'page' : undefined, shade: p.ParagraphShadingOn === 'true' ? this.color(str(p.ParagraphShadingColor), num(p.ParagraphShadingTint, -1)) ?? undefined : undefined };
  }
  async paras(root: Xml, name: string): Promise<Para[]> {
    const out: Para[] = []; let cur: Para | null = null, base: Flat = {}, kept: Flat = {}, fresh = true;
    const open = () => { if (!cur) { cur = this.paraOf(base); fresh = true; kept = base; } return cur; }, close = () => { if (cur) out.push(cur); cur = null; };
    const text = (t: string, s: Look) => { const p = open(); if (fresh) this.mark(p, kept, s); fresh = false; p.pieces.push({ t: t.replaceAll(NUM, name).replaceAll(NEXT, String(num(name) + 1)), s }); };
    const walk = async (n: Xml, c: Flat, link?: string): Promise<void> => {
      for (const k of n.nodes) {
        const t = k.tag;
        if (t === 'ParagraphStyleRange') { const over = Book.flat(k), was = base; base = { ...this.style('ParagraphStyle', k.attr.AppliedParagraphStyle), ...over }; if (cur && !(cur as Para).pieces.length) cur = null; await walk(k, {}, link); if (!out.length && !cur) base = was; }
        else if (t === 'CharacterStyleRange') { const over = Book.flat(k), st = this.style('CharacterStyle', k.attr.AppliedCharacterStyle), q = { ...st, ...over }; const b = str(over.ParagraphBreakType); await walk(k, q, link); if (b && b !== 'Anyone') { const p = open(); p.pieces.push({ t: b === 'NextColumn' ? COLUMN : b === 'NextFrame' ? FRAME : PAGE, s: this.lookOf(base, q) }); close(); } }
        else if (t === 'Content') { const s = this.lookOf(base, c); if (link) s.href = link; text(k.text, s); }
        else if (t === 'Br') { const p = open(); if (!p.pieces.length) p.pieces.push({ t: '', s: this.lookOf(base, c) }); close(); }
        else if (t === 'TextVariableInstance') text(k.attr.ResultText ?? '', this.lookOf(base, c));
        else if (t === 'Table') { const p = await this.table(k, name); if (cur && !(cur as Para).pieces.length) cur = null; else close(); out.push({ ...this.paraOf(base), pieces: [], table: p }); }
        else if (t === 'Footnote' || t === 'Endnote') { this.notes++; const s = this.lookOf(base, { ...c, Position: 'Superscript' }); text(String(this.count.get(name + t) ?? this.notes), s); }
        else if (t === 'Change') { if (k.attr.ChangeType !== 'DeletedText') await walk(k, c, link); }
        else if (ITEMS.has(t)) { if (this.off(k)) continue; const o = await this.inline(k, name); if (o) { const p = open(), s = this.lookOf(base, c); p.pieces.push({ box: o, s }); fresh = false; } }
        else if (t === 'HyperlinkTextSource') await walk(k, { ...this.style('CharacterStyle', k.attr.AppliedCharacterStyle), ...c }, link);
        else if (!/^(Properties|Note|HiddenText|Index|PageReference|InCopyExportOption|StoryPreference|XMLAttribute|XMLComment|XMLInstruction)$/.test(t)) await walk(k, c, link);
      }
    };
    await walk(root, {}); close(); while (out.length > 1 && !out.at(-1)!.table && out.at(-1)!.pieces.every(p => 't' in p && !p.t)) out.pop(); return out;
  }
  private nums = new Map<string, number>();
  private mark(p: Para, f: Flat, s: Look) {
    const kind = str(f.BulletsAndNumberingListType); if (!kind || kind === 'NoList') return; const st = this.style('CharacterStyle', str(kind === 'BulletList' ? f.BulletsCharacterStyle : f.NumberingCharacterStyle)), look = Object.keys(st).length ? this.lookOf(f, st) : { ...s, under: false, strike: false };
    if (kind === 'BulletList') { const b = f.BulletChar, v = b instanceof Xml && /Unicode/.test(b.attr.BulletCharacterType ?? '') ? num(b.attr.BulletCharacterValue, 8226) : 8226, bf = f.BulletsFont; if (typeof bf === 'string' && bf && !bf.startsWith('$ID')) look.face = face(bf, str(f.BulletsFontStyle) ?? ''); p.pieces.push({ t: String.fromCodePoint(v) + (str(f.BulletsTextAfter) ?? '^t').replace('^t', '\t').replace(/\^[>m]/g, '\u2003').replace(/\^\S/g, ' '), s: look }); return; }
    const key = `${str(f.AppliedNumberingList) ?? ''}|${f.NumberingLevel ?? 1}`, n = f.NumberingContinue === 'false' && !this.nums.has(key + p.left) ? num(f.NumberingStartAt, 1) : (this.nums.get(key) ?? num(f.NumberingStartAt, 1) - 1) + 1; this.nums.set(key, n); const nf = str(f.NumberingFormat) ?? '1', label = /^A/.test(nf) ? String.fromCharCode(65 + (n - 1) % 26) : /^a/.test(nf) ? String.fromCharCode(97 + (n - 1) % 26) : /^I/.test(nf) ? roman(n) : /^i/.test(nf) ? roman(n).toLowerCase() : /^0/.test(nf) ? String(n).padStart(2, '0') : String(n);
    p.pieces.push({ t: (str(f.NumberingExpression) ?? '^#.^t').replace(/\^#/g, label).replace(/\^\d/g, label).replace(/\^t/g, '\t').replace(/\^[>m]/g, '\u2003').replace(/\^\S/g, ' '), s: look });
  }
  private async inline(n: Xml, name: string): Promise<Obj | null> {
    const defs: string[] = [], svg = await this.item(n, name, defs, true), M = Book.m(n), pts = this.extent(n, ID); if (!pts.length) return null; const b = boxOf(pts.map(p => at([M[0], M[1], M[2], M[3], 0, 0], p[0], p[1]))), a = n.one('AnchoredObjectSetting')?.attr ?? {}, w = b.x1 - b.x0, h = b.y1 - b.y0;
    const inner = `<g transform="translate(${n2(-b.x0)} ${n2(-b.y0)})">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}<g transform="translate(${n2(-M[4])} ${n2(-M[5])})">${svg}</g></g>`;
    if (a.AnchoredPosition === 'Anchored') return { w, h, svg: inner, rise: num(a.AnchorYoffset) ? -num(a.AnchorYoffset) : 0, float: true }; return { w, h, svg: inner, rise: num(a.AnchorYoffset), own: a.AnchoredPosition === 'AboveLine' };
  }
  private extent(n: Xml, m: Mat): [number, number][] { if (n.tag === 'Group') return n.nodes.filter(k => ITEMS.has(k.tag)).flatMap(k => this.extent(k, mul(m, Book.m(k)))); return Book.poly(Book.paths(n)).map(p => at(m, p[0], p[1])); }
  private async table(t: Xml, name: string) {
    const cols = t.of('Column').map(c => num(c.attr.SingleColumnWidth, 40)), rows = t.of('Row').map(r => ({ h: Math.max(num(r.attr.SingleRowHeight), num(r.attr.MinimumHeight, 3)), exact: r.attr.AutoGrow === 'false', cells: [] as Cell[] })), T = { ...this.style('TableStyle', t.attr.AppliedTableStyle), ...Book.flat(t) }, head = num(t.attr.HeaderRowCount), foot = num(t.attr.FooterRowCount), nr = rows.length, nc = cols.length;
    for (const c of t.of('Cell')) {
      const [x, y] = (c.attr.Name ?? '').split(':').map(Number); if (!rows[y] || !(x < nc)) continue; const region = y < head ? 'Header' : y >= nr - foot ? 'Footer' : 'Body', rs = str(T[`${region}RegionCellStyle`]), f: Flat = { ...(rs ? this.style('CellStyle', rs) : {}), ...this.style('CellStyle', c.attr.AppliedCellStyle), ...Book.flat(c) }, sr = num(c.attr.RowSpan, 1), sc = num(c.attr.ColumnSpan, 1);
      let fill = this.color(str(f.FillColor), num(f.FillTint, -1)); if (!f.FillColor && region === 'Body' && T.StartRowFillColor) { const a = Math.max(1, num(T.StartRowFillCount, 1)), b = Math.max(0, num(T.EndRowFillCount, 1)), i = y - head - num(T.SkipFirstAlternatingFillRows); if (i >= 0 && a + b) fill = i % (a + b) < a ? this.color(str(T.StartRowFillColor), num(T.StartRowFillTint, -1)) : this.color(str(T.EndRowFillColor), num(T.EndRowFillTint, -1)); }
      const edge = (k: string, outer: boolean): Edge | null => { const w = num(f[`${k}EdgeStrokeWeight`] ?? (outer ? T[`${k}BorderStrokeWeight`] : undefined), 1), col = this.color(str(f[`${k}EdgeStrokeColor`] ?? (outer ? T[`${k}BorderStrokeColor`] : undefined)) ?? 'Color/Black', num(f[`${k}EdgeStrokeTint`], -1)); return w > 0 && col ? { w, color: col } : null; }, ins = (k: string) => num(f[`Text${k}Inset`] ?? f[`${k}Inset`], 4), v = str(f.VerticalJustification);
      rows[y].cells.push({ col: x, span: sc, rows: sr, paras: await this.paras(c, name), inset: [ins('Top'), ins('Left'), ins('Bottom'), ins('Right')], fill: fill ?? undefined, edges: [edge('Top', y === 0), edge('Left', x === 0), edge('Bottom', y + sr >= nr), edge('Right', x + sc >= nc)], valign: v === 'CenterAlign' ? 'center' : v === 'BottomAlign' ? 'bottom' : 'top' });
    }
    return { cols, rows, before: num(T.SpaceBefore), after: num(T.SpaceAfter) };
  }

  /** Frame as the text sees it, in the frame's own space. */
  private frame(n: Xml, s: Pick<Slot, 'm' | 'page' | 'hits'>): Frame {
    const f = this.get(n), ps = Book.paths(n), pts = Book.poly(ps), b = boxOf(pts), I = f('TextFramePreference.InsetSpacing'), iv = I instanceof Xml ? (I.nodes.length ? I.of('ListItem').map(q => num(q.text)) : [num(I.text)]) : nums(str(I) ?? '0'), [t, l, bo, r] = iv.length === 4 ? iv : [iv[0], iv[0], iv[0], iv[0]].map(v => v || 0), cnt = Math.max(1, Math.min(40, num(f('TextFramePreference.TextColumnCount'), 1))), gut = num(f('TextFramePreference.TextColumnGutter'), 12), x0 = b.x0 + l, w = b.x1 - b.x0 - l - r, cw = Math.max(1, (w - gut * (cnt - 1)) / cnt), vj = str(f('TextFramePreference.VerticalJustification')), fb = str(f('TextFramePreference.FirstBaselineOffset'));
    const back = inv(s.m), near = f('TextFramePreference.IgnoreWrap') === 'true' ? [] : s.hits.filter(h => h.id !== n.attr.Self).map(h => h.pts.map(p => at(back, p[0], p[1]))).filter(p => { const q = boxOf(p); return q.x1 > b.x0 && q.x0 < b.x1 && q.y1 > b.y0 && q.y0 < b.y1; }), odd = ps.length === 1 && !Book.rect(ps[0].pts);
    const blocked = near.length || odd ? (y0: number, y1: number) => { const o: [number, number][] = near.flatMap(p => { const z = band(p, y0, y1); return z ? [z] : []; }); if (odd) { const a = band(pts, y0, y0 + .01), z = band(pts, y1 - .01, y1); if (a && z) o.push([-1e5, Math.max(a[0], z[0]) + l], [Math.min(a[1], z[1]) - r, 1e5]); else o.push([-1e5, 1e5]); } return o; } : undefined;
    const auto = str(f('TextFramePreference.AutoSizingType')) ?? 'Off'; return { cols: Array.from({ length: cnt }, (_, i) => ({ x: x0 + i * (cw + gut), w: cw })), top: b.y0 + t, bottom: b.y1 - bo + (auto === 'Off' ? 0 : 2), page: s.page, hang: true, valign: vj === 'CenterAlign' ? 'center' : vj === 'BottomAlign' ? 'bottom' : vj === 'JustifyAlign' ? 'justify' : 'top', first: fb === 'CapHeight' || fb === 'EmboxHeight' ? 'cap' : fb === 'LeadingOffset' ? 'lead' : fb === 'FixedHeight' ? num(f('TextFramePreference.MinimumFirstBaselineOffset')) : 'ascent', blocked };
  }
  private async textOf(n: Xml, name: string, here?: { m: Mat; hits: Hit[] }): Promise<string> {
    const story = this.stories.get(n.attr.ParentStory); if (!story) return ''; const slot = this.slots.get(n.attr.Self);
    if (here || !slot) { const p = await this.paras(story, name); return fit(p, [this.frame(n, { m: here?.m ?? ID, hits: here?.hits ?? [], page: 0 })]).svg[0]; }
    let head = n.attr.Self; const been = new Set<string>(); while (!been.has(head)) { been.add(head); const p = this.slots.get(head)?.node.attr.PreviousTextFrame; if (!p || p === 'n' || !this.slots.has(p)) break; head = p; }
    let set = this.done.get(head); if (!set) { set = new Map(); this.done.set(head, set); const chain: Slot[] = [], ids: string[] = []; for (let id = head; id && id !== 'n' && !ids.includes(id);) { const s = this.slots.get(id); if (!s) break; chain.push(s); ids.push(id); id = s.next; } const r: Laid = fit(await this.paras(story, slot.name), chain.map(s => this.frame(s.node, s))); ids.forEach((id, i) => set!.set(id, r.svg[i])); }
    return set.get(n.attr.Self) ?? '';
  }
  private async along(n: Xml, tp: Xml, name: string, d: string, defs: string[]): Promise<string> {
    const story = this.stories.get(tp.attr.ParentStory); if (!story) return ''; const [p] = await this.paras(story, name); if (!p) return ''; const id = `p${++this.uid}`; defs.push(`<path id="${id}" d="${d}"/>`); void n;
    const mid = p.align === 'center', end = p.align === 'right', big = Math.max(...p.pieces.map(q => q.s.size)), dy = tp.attr.PathAlignment === 'CenterPathAlignment' ? big * .3 : tp.attr.PathAlignment === 'TopPathAlignment' ? big * .72 : tp.attr.PathAlignment === 'BottomPathAlignment' ? -big * .2 : 0;
    return `<text${mid ? ' text-anchor="middle"' : end ? ' text-anchor="end"' : ''}><textPath href="#${id}" startOffset="${mid ? '50%' : end ? '100%' : n2(num(tp.attr.StartBracket))}">${p.pieces.map(q => 't' in q ? `<tspan font-family="${esc(q.s.face.css)}" font-size="${n2(q.s.size)}" font-weight="${q.s.face.weight}"${q.s.face.italic ? ' font-style="italic"' : ''} fill="${q.s.color}"${q.s.track ? ` letter-spacing="${n2(q.s.track / 1000 * q.s.size)}"` : ''}${dy ? ` dy="${n2(dy)}"` : ''}>${esc(q.s.caps ? q.t.toUpperCase() : q.t)}</tspan>` : '').join('')}</textPath></text>`;
  }

  /* Pictures */
  private async pic(n: Xml): Promise<Pic | null> {
    if (this.pics.has(n)) return this.pics.get(n)!; let p: Pic | null = null; const c = (n.one('Properties')?.one('Contents') ?? n.one('Contents'))?.text.trim(), uri = n.one('Link')?.attr.LinkResourceURI ?? '', file = safe(uri.split(/[/\\:]/).pop() ?? '');
    try { if (c) p = await picture(bin(c)); if (!p && file) for (const q of [file, `Links/${file}`]) { const b = await this.near(q); if (b && (p = await picture(b))) break; } } catch { /* not a picture we can read */ }
    if (!p) for (const x of n.all('Contents')) { const t = x.text, i = t.indexOf('<xmpGImg:image>'); if (i < 0) continue; try { p = await picture(bin(t.slice(i + 15, t.indexOf('</xmpGImg:image>', i)).replace(/&#x?\w+;/g, ''))); if (p) { p.small = true; this.small.add(file || n.attr.Self); } } catch { /* the preview is damaged */ } break; }
    if (!p) this.missing.add(file || n.attr.Self); this.pics.set(n, p); return p;
  }
  private async placed(n: Xml): Promise<string> {
    const g = n.one('Properties')?.one('GraphicBounds')?.attr, m = Book.m(n); let p = await this.pic(n); const b = g ? { x0: num(g.Left), y0: num(g.Top), x1: num(g.Right), y1: num(g.Bottom) } : p ? { x0: 0, y0: 0, x1: p.w, y1: p.h } : null; if (!b) return '';
    if (p?.small && (Math.abs((b.x1 - b.x0) / (b.y1 - b.y0) / (p.w / p.h) - 1) > .06 || num(n.one('PDFAttribute')?.attr.PageNumber, 1) > 1)) { p = null; this.missing.add(n.attr.Self); }
    if (p) return `<g${mat(m)}>${image(p, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0)}</g>`; return `<rect${mat(m)} x="${n2(b.x0)}" y="${n2(b.y0)}" width="${n2(b.x1 - b.x0)}" height="${n2(b.y1 - b.y0)}" fill="#8e929b" fill-opacity=".22"/>`;
  }

  async item(n: Xml, name: string, defs: string[], solo = false, here?: { m: Mat; hits: Hit[] }): Promise<string> {
    if (this.off(n)) return ''; const M = Book.m(n), f = this.get(n), H = here && { m: mul(here.m, M), hits: here.hits }; let s = '';
    if (n.tag === 'Group' || n.tag === 'MultiStateObject' || n.tag === 'Button') { const box = n.tag === 'Group' ? n : n.of('State')[0] ?? n; for (const k of box.nodes) if (ITEMS.has(k.tag)) s += await this.item(k, name, defs, solo, H); if (n.tag === 'Group' || !s) return this.fx(n, f, `<g${mat(M)}>${s}</g>`, defs); }
    const ps = Book.paths(n); if (!ps.length) return s && `<g${mat(M)}>${s}</g>`; const pts = Book.poly(ps), b = boxOf(pts), d = this.d(n, f, ps), sw = num(f('StrokeWeight'), f('StrokeColor') ? 1 : 0), fc = str(f('FillColor')), sc = str(f('StrokeColor'));
    const fill = this.paint(fc, num(f('FillTint'), -1), f, 'Fill', b, defs), line = sw > 0 ? this.paint(sc, num(f('StrokeTint'), -1), f, 'Stroke', b, defs) : null, fo = num(f('T.FillTransparencySetting.Opacity'), 100);
    if (fill) s = `<path d="${d}" fill="${fill}"${fo < 100 ? ` fill-opacity="${fo / 100}"` : ''} fill-rule="evenodd"/>` + s;
    const pic = n.nodes.filter(k => PICS.has(k.tag)), nested = n.tag !== 'TextFrame' && n.tag !== 'Button' ? n.nodes.filter(k => ITEMS.has(k.tag)) : [];
    if (pic.length || nested.length) { let q = ''; for (const k of pic) q += await this.fx(k, this.get(k), await this.placed(k), defs); for (const k of nested) q += await this.item(k, name, defs, solo, H); if (q) { const id = `c${++this.uid}`; defs.push(`<clipPath id="${id}"><path d="${d}" clip-rule="evenodd"/></clipPath>`); s += `<g clip-path="url(#${id})">${q}</g>`; } }
    let edge = ''; if (line) {
      const al = str(f('StrokeAlignment')) ?? 'CenterAlignment', type = str(f('StrokeType')) ?? '', cap = str(f('EndCap')), join = str(f('EndJoin')), dg = str(f('StrokeDashAndGap')); let dash = '';
      const ds = this.colors.get(type)?.attr; if (/Dotted|Dots/i.test(type) || ds && /Dot/.test(this.colors.get(type)!.tag)) dash = `0 ${n2(sw * 2)}`; else if (/Dashed 3x2/.test(type)) dash = `${n2(sw * 3)} ${n2(sw * 2)}`; else if (/Dashed 4x4/.test(type)) dash = `${n2(sw * 4)} ${n2(sw * 4)}`; else if (/Dash/i.test(type)) dash = dg && nums(dg).some(v => v > 0) ? nums(dg).map(n2).join(' ') : `${n2(sw * 3)} ${n2(sw * 2)}`;
      const extra = `${dash ? ` stroke-dasharray="${dash}"` : ''}${dash.startsWith('0 ') || cap === 'RoundEndCap' ? ' stroke-linecap="round"' : cap === 'ProjectingEndCap' ? ' stroke-linecap="square"' : ''}${join === 'RoundEndJoin' ? ' stroke-linejoin="round"' : join === 'BevelEndJoin' ? ' stroke-linejoin="bevel"' : ''}`;
      const thick = /ThickThin|ThinThick|ThinThin|Triple/.test(type) && sw > 1.5; if (al !== 'CenterAlignment' && !ps[0].open) { const id = `c${++this.uid}`, big = 1e4; defs.push(al === 'InsideAlignment' ? `<clipPath id="${id}"><path d="${d}"/></clipPath>` : `<clipPath id="${id}"><path d="M${-big} ${-big}H${big}V${big}H${-big}Z${d}" clip-rule="evenodd"/></clipPath>`); edge = `<path d="${d}" fill="none" stroke="${line}" stroke-width="${n2(sw * 2)}"${extra} clip-path="url(#${id})"/>`; } else edge = `<path d="${d}" fill="none" stroke="${line}" stroke-width="${n2(sw)}"${extra}/>${thick ? `<path d="${d}" fill="none" stroke="#fff" stroke-width="${n2(sw * .34)}"/>` : ''}`;
      if (ps.length === 1 && ps[0].open) { const P = ps[0].pts, tip = (kind: string | undefined, q: number[], r: number[], ctl: number[]) => { if (!kind || kind === 'None' || !line) return ''; const cx = Math.hypot(ctl[0] - q[0], ctl[1] - q[1]) > .01 ? ctl : r, a = Math.atan2(q[1] - cx[1], q[0] - cx[0]), z = Math.max(sw, .4); if (/Circle|Square/.test(kind)) return `<circle cx="${n2(q[0])}" cy="${n2(q[1])}" r="${n2(z * 2.2)}" fill="${line}"/>`; if (/Bar/.test(kind)) return `<path d="M0 ${n2(-z * 3)}V${n2(z * 3)}" stroke="${line}" stroke-width="${n2(z)}" transform="translate(${n2(q[0])} ${n2(q[1])}) rotate(${n2(a * 180 / Math.PI)})"/>`; const L = z * (/Wide/.test(kind) ? 3 : 5); return `<path d="M0 0L${n2(-L)} ${n2(-L * .45)}L${n2(/Barbed|Curved/.test(kind) ? -L * .75 : -L)} 0L${n2(-L)} ${n2(L * .45)}Z" fill="${line}" transform="translate(${n2(q[0])} ${n2(q[1])}) rotate(${n2(a * 180 / Math.PI)})"/>`; }; if (P.length > 1) { const z = P.length - 1; edge += tip(str(f('LeftLineEnd')), P[0], P[1], P[0].slice(4)) + tip(str(f('RightLineEnd')), P[z], P[z - 1], P[z].slice(2)); } }
    }
    if (n.tag === 'TextFrame') { const so = num(f('T.ContentTransparencySetting.Opacity'), 100), t = await this.textOf(n, name, solo || here ? H ?? { m: ID, hits: [] } : undefined); s += edge + (so < 100 ? `<g opacity="${so / 100}">${t}</g>` : t); } else s += edge;
    for (const tp of n.of('TextPath')) s += await this.along(n, tp, name, d, defs);
    return this.fx(n, f, `<g${mat(M)}>${s}</g>`, defs);
  }
  private fx(n: Xml, f: (k: string) => string | Xml | undefined, s: string, defs: string[]): string {
    const o = num(f('T.BlendingSetting.Opacity'), 100), mode = str(f('T.BlendingSetting.BlendMode')); let a = ''; void n;
    if (f('T.DropShadowSetting.Mode') === 'Drop') { const id = `f${++this.uid}`; defs.push(`<filter id="${id}" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="${n2(num(f('T.DropShadowSetting.XOffset'), 5))}" dy="${n2(num(f('T.DropShadowSetting.YOffset'), 5))}" stdDeviation="${n2(num(f('T.DropShadowSetting.Size'), 5) / 2)}" flood-color="${this.color(str(f('T.DropShadowSetting.EffectColor')) ?? 'Color/Black') ?? '#000'}" flood-opacity="${num(f('T.DropShadowSetting.Opacity'), 75) / 100}"/></filter>`); a += ` filter="url(#${id})"`; }
    if (o < 100) a += ` opacity="${o / 100}"`; if (mode && mode !== 'Normal') { const b = mode.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase(); if (/^(multiply|screen|overlay|soft-light|hard-light|color-dodge|color-burn|darken|lighten|difference|exclusion|hue|saturation|color|luminosity)$/.test(b)) a += ` style="mix-blend-mode:${b}"`; } return a && s ? `<g${a}>${s}</g>` : s;
  }

  /* Pages */
  sorted(items: Xml[]) { return items.filter(k => ITEMS.has(k.tag)).map((k, i) => ({ k, i, l: this.layers.get(k.attr.ItemLayer)?.i ?? 0 })).sort((a, b) => a.l - b.l || a.i - b.i).map(a => a.k); }
  /** What becomes one sheet: a spread, or single pages when a strip is too long to look at. */
  units: { s: Xml; only?: number }[] = [];
  cut() { this.units = this.spreads.flatMap(s => { const n = s.of('Page').length; return n > 4 ? Array.from({ length: n }, (_, only) => ({ s, only })) : [{ s }]; }); }
  sheets(s: Xml, only?: number) { return s.of('Page').filter((_, i) => only === undefined || i === only).map(p => { const g = nums(p.attr.GeometricBounds), m = Book.m(p); return { p, m, g, b: g.length === 4 ? boxOf([at(m, g[1], g[0]), at(m, g[3], g[2]), at(m, g[1], g[2]), at(m, g[3], g[0])]) : null }; }).filter((p): p is { p: Xml; m: Mat; g: number[]; b: Box } => !!p.b && p.b.x1 > p.b.x0); }
  size(s: Xml, only?: number): Box { const ps = this.sheets(s, only); return ps.length ? boxOf(ps.flatMap(p => [[p.b.x0, p.b.y0], [p.b.x1, p.b.y1]] as [number, number][])) : { x0: 0, y0: 0, x1: 612, y1: 792 }; }
  async draw(i: number): Promise<Page> {
    const { s, only } = this.units[i], ps = this.sheets(s, only), box = this.size(s, only), defs: string[] = []; let out = '';
    const layers = [...new Set<number>([...this.layers.values()].map(l => l.i).concat(0))].sort((a, b) => a - b), masters = new Map<number, string>();
    if (s.attr.ShowMasterItems !== 'false') for (const { p, m, b } of ps) { const w = await this.master(p, m, defs, s, b, 0); for (const [l, x] of w) masters.set(l, (masters.get(l) ?? '') + x); }
    const own = this.sorted(s.nodes); for (const l of layers) { out += masters.get(l) ?? ''; for (const k of own) if ((this.layers.get(k.attr.ItemLayer)?.i ?? 0) === l && (only === undefined || this.near2(k, box))) out += await this.item(k, this.slots.get(k.attr.Self)?.name ?? ps[0]?.p.attr.Name ?? '', defs); }
    const W = box.x1 - box.x0, H = box.y1 - box.y0; let fold = ''; for (const q of ps.slice(1)) if (q.b.x0 > box.x0 + 1) fold += `<path d="M${n2(q.b.x0)} ${n2(box.y0)}V${n2(box.y1)}" stroke="#000" stroke-opacity=".14" stroke-width=".5"/>`;
    return { w: W, h: H, name: ps.map(p => p.p.attr.Name).filter(Boolean).join('-'), svg: page(W, H, (defs.length ? `<defs>${defs.join('')}</defs>` : '') + out + fold, `${n2(box.x0)} ${n2(box.y0)} ${n2(W)} ${n2(H)}`) };
  }
  private near2(k: Xml, b: Box) { const p = this.extent(k, Book.m(k)); if (!p.length) return true; const e = boxOf(p); return e.x1 >= b.x0 && e.x0 <= b.x1 && e.y1 >= b.y0 && e.y0 <= b.y1; }
  private async master(p: Xml, m: Mat, defs: string[], s: Xml, b: Box, deep: number): Promise<Map<number, string>> {
    const out = new Map<number, string>(), M = this.masters.get(p.attr.AppliedMaster ?? ''); if (!M || deep > 5) return out; const mp = this.sheets(M), all = s.of('Page'), i = all.indexOf(p), bind = num(s.attr.BindingLocation, 0), side = mp.length > 1 ? (deep ? i : i < bind ? 0 : 1) : 0, q = mp[Math.min(side, mp.length - 1)]; if (!q) return out;
    const over = new Set((p.attr.OverrideList ?? '').split(/\s+/)), T = mul(mul(m, Book.mp(p)), inv(q.m)), id = `c${++this.uid}`; defs.push(`<clipPath id="${id}"><rect x="${n2(b.x0)}" y="${n2(b.y0)}" width="${n2(b.x1 - b.x0)}" height="${n2(b.y1 - b.y0)}"/></clipPath>`);
    for (const [l, x] of await this.master(q.p, m, defs, M, b, deep + 1)) out.set(l, x); const hits = this.hits(M.nodes, T);
    for (const k of this.sorted(M.nodes)) { if (over.has(k.attr.Self)) continue; const pts = this.extent(k, Book.m(k)); if (pts.length) { const e = boxOf(pts); if (e.x1 < q.b.x0 || e.x0 > q.b.x1 || e.y1 < q.b.y0 - 1 || e.y0 > q.b.y1 + 1) continue; } const x = await this.item(k, p.attr.Name ?? '', defs, false, { m: T, hits }); if (!x) continue; const l = this.layers.get(k.attr.ItemLayer)?.i ?? 0; out.set(l, `${out.get(l) ?? ''}<g clip-path="url(#${id})"><g${mat(T)}>${x}</g></g>`); }
    return out;
  }
}

const bin = (s: string) => { const t = atob(s.replace(/\s+/g, '')), b = new Uint8Array(t.length); for (let i = 0; i < b.length; i++) b[i] = t.charCodeAt(i); return b; };
const half = (a: string, b: string) => { const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16); return hex(...[16, 8, 0].map(s => ((p >> s & 255) + (q >> s & 255)) / 2) as [number, number, number]); };
const safe = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
const roman = (n: number) => { let s = ''; for (const [v, r] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as [number, string][]) while (n >= v && s.length < 20) { s += r; n -= v; } return s; };
export async function openPackage(input: Input): Promise<Opened> {
  const z = new Zip(input.bytes), b = new Book(async n => input.sibling(n)); if (!z.has('designmap.xml')) throw new Error('no designmap'); const map = parse(await z.text('designmap.xml')), doc = map.one('Document'); if (!doc) throw new Error('no document');
  b.take(map); const want: string[] = []; for (const n of doc.nodes) if (n.tag.startsWith('idPkg:') && n.attr.src && !/BackingStory|Tags|Mapping/.test(n.attr.src)) want.push(n.attr.src);
  for (const s of want) if (z.has(s)) { try { b.take(parse(await z.text(s))); } catch { /* one damaged part should not hide the rest */ } } if (!b.spreads.length) throw new Error('no pages'); return finish(b, doc);
}
async function finish(b: Book, doc: Xml): Promise<Opened> {
  b.index(); b.cut(); const n = b.units.length, names = b.spreads.reduce((a, s) => a + s.of('Page').length, 0), facts: Record<string, string | number | undefined> = { Pages: names, Stories: b.stories.size || undefined }; void doc;
  const note = () => { if (b.missing.size) facts['Linked pictures not in the file'] = b.missing.size; if (b.small.size) facts['Linked pictures shown as small previews'] = b.small.size; if (b.notes) facts['Footnotes left out'] = b.notes; };
  if (n <= 60) { const pages: Page[] = []; for (let i = 0; i < n; i++) pages.push(await b.draw(i)); note(); return { view: { kind: 'pages', pages }, facts }; }
  await b.draw(0); note(); const u = b.units[Math.min(1, n - 1)], s = b.size(u.s, u.only); return { view: { kind: 'pages', count: n, size: [s.x1 - s.x0, s.y1 - s.y0] }, facts, page: i => b.draw(i) };
}

/** A snippet is a few items without a page: the paper is cut around them. */
export async function openSnippet(input: Input): Promise<Opened> {
  const b = new Book(async n => input.sibling(n)), root = parse(decodeText(input.bytes)); b.take(root); if (!b.spreads.length) return openStory(b);
  b.index(); const s = b.spreads[0], pts = s.nodes.filter(k => ITEMS.has(k.tag)).flatMap(k => ext(k, Book.m(k))); if (!pts.length) throw new Error('empty snippet'); const q = boxOf(pts), pad = Math.max(12, Math.max(q.x1 - q.x0, q.y1 - q.y0) * .05), defs: string[] = []; let out = ''; for (const k of b.sorted(s.nodes)) out += await b.item(k, '1', defs);
  const W = q.x1 - q.x0 + pad * 2, H = q.y1 - q.y0 + pad * 2; return { view: { kind: 'pages', pages: [{ w: W, h: H, svg: page(W, H, (defs.length ? `<defs>${defs.join('')}</defs>` : '') + out, `${n2(q.x0 - pad)} ${n2(q.y0 - pad)} ${n2(W)} ${n2(H)}`) }] }, facts: { 'Linked pictures not in the file': b.missing.size || undefined } };
}
const ext = (n: Xml, m: Mat): [number, number][] => n.tag === 'Group' ? n.nodes.filter(k => ITEMS.has(k.tag)).flatMap(k => ext(k, mul(m, Book.m(k)))) : Book.poly(Book.paths(n)).map(p => at(m, p[0], p[1]));

async function openStory(b: Book): Promise<Opened> {
  let html = ''; const stories = [...b.stories.values()]; if (!stories.length) throw new Error('no text'); let words = 0;
  for (const s of stories) html += (await b.paras(s, '')).map(p => prose(p, t => { words += t.split(/\s+/).filter(Boolean).length; })).join('');
  if (!html) throw new Error('no text'); return { view: { kind: 'doc', html }, facts: { Words: words, Stories: stories.length > 1 ? stories.length : undefined } };
}
export function prose(p: Para, seen?: (t: string) => void): string {
  if (p.table) return `<table>${p.table.rows.map(r => `<tr>${r.cells.map(c => `<td${c.span > 1 ? ` colspan="${c.span}"` : ''}${c.rows > 1 ? ` rowspan="${c.rows}"` : ''}>${c.paras.map(q => prose(q, seen)).join('')}</td>`).join('')}</tr>`).join('')}</table>`;
  const run = (q: Piece) => { if (!('t' in q)) return `<svg width="${n2(q.box.w)}" height="${n2(q.box.h)}" viewBox="0 0 ${n2(q.box.w)} ${n2(q.box.h)}">${q.box.svg}</svg>`; seen?.(q.t); const s = q.s; let t = esc(q.t.replace(/[\ue000-\ue0ff]/g, '')).replace(/[\u2028\n]/g, '<br>'); if (!t) return ''; if (s.under) t = `<u>${t}</u>`; if (s.strike) t = `<s>${t}</s>`; if ((s.rise ?? 0) > s.size * .4) t = `<sup>${t}</sup>`; if (s.href) t = `<a href="${esc(s.href)}">${t}</a>`; return `<span style="font-family:${esc(s.face.css)};font-size:${n2(s.size)}pt${s.face.weight !== 400 ? `;font-weight:${s.face.weight}` : ''}${s.face.italic ? ';font-style:italic' : ''}${s.color !== '#000000' ? `;color:${s.color}` : ''}${s.caps ? `;${s.caps === 'all' ? 'text-transform:uppercase' : 'font-variant:small-caps'}` : ''}">${t}</span>`; };
  const L = p.pieces[0]?.s, lh = L ? (L.lead > 0 ? L.lead / L.size : p.auto ?? 1.2) : 1.2; return `<p style="margin:${n2(p.before)}pt ${n2(p.right)}pt ${n2(p.after)}pt ${n2(p.left)}pt;text-indent:${n2(p.first)}pt;line-height:${n2(Math.max(1, lh))}${p.align !== 'left' ? `;text-align:${p.align === 'full' ? 'justify' : p.align}` : ''}">${p.pieces.map(run).join('') || '<br>'}</p>`;
}
