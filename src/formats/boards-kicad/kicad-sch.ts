// KiCad schematics and symbol libraries, version 6 to now.
import type { Input, Opened } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';
import { arc3, bezier, turn, type Pt } from './ink.ts';
import { frame, PAPER } from './frame.ts';
import { all, flag, isL, num, one, parse, pt, str, type S } from './sexp.ts';
import { Sheet, shelf } from './sheet.ts';

export const HUE = { paper: '#f5f4ef', wire: '#009600', bus: '#000084', body: '#840000', fill: '#ffffc2', pinName: '#006464', pinNo: '#a90000', field: '#006464', other: '#840084', label: '#0f0f0f', global: '#840000', hier: '#725600', note: '#0000c2', none: '#000084' };
/** A 2 by 2 turn from symbol space (y up) to the sheet (y down). */
export type Turn = [number, number, number, number];
export const turned = (deg: number, mirror: string): Turn => { let a = 1, b = 0, c = 0, d = -1; if (mirror.includes('x')) d = 1; if (mirror.includes('y')) a = -1; const go = (x: number, y: number) => turn(x, y, deg), p = go(a, c), q = go(b, d); return [p[0], q[0], p[1], q[1]]; };
export const apply = (m: Turn, x: number, y: number, p: Pt): Pt => [m[0] * p[0] + m[1] * p[1] + x, m[2] * p[0] + m[3] * p[1] + y];
const colour = (l: S | undefined, or: string) => { const c = one(l, 'color'); if (!c || !(num(c, 4) > 0)) return or; const h = (i: number) => Math.min(255, Math.max(0, Math.round(num(c, i)))).toString(16).padStart(2, '0'); return '#' + h(1) + h(2) + h(3); };
const DASH: Record<string, string> = { dash: '1.6 .9', dot: '.15 .7', dash_dot: '1.6 .7 .15 .7', dash_dot_dot: '1.6 .7 .15 .7 .15 .7' };
const pen = (l: S, or: number, hue: string) => { const s = one(l, 'stroke'), w = num(one(s, 'width')) || num(one(l, 'width')); return { stroke: colour(s, hue), w: w > 0 ? w : or, dash: DASH[str(one(s, 'type'))] }; };
const body = (l: S, hue: string, back: string) => { const f = one(l, 'fill'), t = str(one(f, 'type')); return t === 'outline' ? hue : t === 'background' ? back : t === 'color' ? colour(f, 'none') : 'none'; };
const xy = (l: S | undefined) => all(l, 'xy').map(pt);
const ring = (x: number, y: number, r: number): Pt[] => Array.from({ length: 48 }, (_, i) => [x + r * Math.cos(i * Math.PI / 24), y + r * Math.sin(i * Math.PI / 24)] as Pt);
function draw(sh: Sheet, l: S, move: (p: Pt) => Pt, hue: string, back: string, only?: 'back' | 'front'): boolean {
  let p: Pt[], shut = false; switch (l[0]) { case 'polyline': p = xy(one(l, 'pts')); break; case 'rectangle': { const a = pt(one(l, 'start')), b = pt(one(l, 'end')); p = [a, [b[0], a[1]], b, [a[0], b[1]]]; shut = true; break; } case 'circle': { const c = pt(one(l, 'center')); p = ring(c[0], c[1], num(one(l, 'radius'))); shut = true; break; } case 'arc': p = arc3(pt(one(l, 'start')), pt(one(l, 'mid')), pt(one(l, 'end'))); break; case 'bezier': p = bezier(xy(one(l, 'pts'))); break; default: return false; }
  const f = body(l, hue, back); if (only === 'back' && f !== back || only === 'front' && f === back && back !== 'none') return true; const s = one(l, 'stroke'), thin = s && num(one(s, 'width')) < 0; sh.path(p.map(move), { ...(thin ? {} : pen(l, .1524, hue)), fill: f, shut }); return true;
}
export interface Fx { h: number; bold: boolean; italic: boolean; hj: number; vj: number; colour?: string; hide: boolean }
const effects = (l: S): Fx => { const e = one(l, 'effects'), ft = one(e, 'font'), j = one(e, 'justify') ?? []; return { h: num(one(ft, 'size'), 1, 1.27), bold: !!ft && flag(ft, 'bold'), italic: !!ft && flag(ft, 'italic'), hj: j.includes('left') ? -1 : j.includes('right') ? 1 : 0, vj: j.includes('top') ? -1 : j.includes('bottom') ? 1 : 0, colour: colour(ft, '') || undefined, hide: flag(l, 'hide') || flag(e, 'hide') }; };
/** Old files mark a bar with ~ on either side. */
export const bars = (s: string) => s.includes('~{') || s === '~' ? s : s.replace(/~([^~]*)(~|$)/g, (_, a: string) => a ? `~{${a}}` : '~');
/** Words that belong to a symbol turn with it, but are always read from the left or from below. */
export function field(sh: Sheet, s: string, p: Pt, deg: number, m: Turn, fx: { h: number; bold?: boolean; italic?: boolean; hj: number; vj: number }, colour: string, up = -1) {
  const r = deg * Math.PI / 180, ax = Math.cos(r), ay = Math.sin(r) * (up < 0 ? 1 : -1), D = [m[0] * ax + m[1] * ay, m[2] * ax + m[3] * ay], N = [m[0] * -ay + m[1] * ax, m[2] * -ay + m[3] * ax], flat = Math.abs(D[0]) > Math.abs(D[1]); let hj = fx.hj, vj = fx.vj;
  if (flat ? D[0] < 0 : D[1] > 0) hj = -hj; if (flat ? N[1] > 0 : N[0] > 0) vj = -vj; sh.say(s, p[0], p[1], { ...fx, hj, vj, deg: flat ? 0 : 90, colour });
}
export function pin(sh: Sheet, at: Pt, deg: number, len: number, form: string, kind: string, name: string, no: string, o: { offset: number; hideName: boolean; hideNo: boolean; nh: number; mh: number }, move: (p: Pt) => Pt) {
  const r = deg * Math.PI / 180, dx = Math.cos(r), dy = Math.sin(r), e: Pt = [at[0] + dx * len, at[1] + dy * len], A = move(at), E = move(e), W = .1524, L = Math.hypot(E[0] - A[0], E[1] - A[1]) || 1, ux = len ? (E[0] - A[0]) / L : move([at[0] + dx, at[1] + dy])[0] - A[0], uy = len ? (E[1] - A[1]) / L : move([at[0] + dx, at[1] + dy])[1] - A[1], st = { stroke: HUE.body, w: W }, R = .635, inv = /inverted/.test(form);
  if (len) sh.path([A, inv ? [E[0] - ux * 2 * R, E[1] - uy * 2 * R] : E], st); if (inv) sh.circle(E[0] - ux * R, E[1] - uy * R, R, st); if (/clock|edge/.test(form)) sh.path([[E[0] - uy * R, E[1] + ux * R], [E[0] + ux * 2 * R, E[1] + uy * 2 * R], [E[0] + uy * R, E[1] - ux * R]], st); if (/_low|edge/.test(form)) { const s = ux > 0 || uy < 0 ? -1 : 1, q: Pt = [E[0] - ux * 2 * R + (uy ? s * 2 * R : 0), E[1] - uy * 2 * R + (ux ? -Math.abs(ux) * 2 * R : 0)]; sh.path(/output/.test(form) ? [q, E] : [E, q, [E[0] - ux * 2 * R, E[1] - uy * 2 * R]], st); }
  if (/non_logic/.test(form)) sh.path([[E[0] - .6, E[1] - .6], [E[0] + .6, E[1] + .6]], st); if (kind === 'no_connect') { sh.path([[A[0] - .5, A[1] - .5], [A[0] + .5, A[1] + .5]], st); sh.path([[A[0] - .5, A[1] + .5], [A[0] + .5, A[1] - .5]], st); }
  const flat = Math.abs(ux) > .5, t = flat ? 0 : 90, fore = flat ? ux > 0 : uy < 0, side = (d: number): Pt => flat ? [0, -d] : [-d, 0], mid: Pt = [(A[0] + E[0]) / 2, (A[1] + E[1]) / 2];
  if (name && name !== '~' && !o.hideName) { if (o.offset > 0) sh.say(bars(name), E[0] + ux * o.offset, E[1] + uy * o.offset, { h: o.nh, colour: HUE.pinName, deg: t, hj: fore ? -1 : 1 }); else { const d = side(.4); sh.say(bars(name), mid[0] + d[0], mid[1] + d[1], { h: o.nh, colour: HUE.pinName, deg: t, vj: 1 }); } }
  if (no && !o.hideNo && len) { const d = o.offset > 0 || o.hideName || !name || name === '~' ? side(.4) : side(-.4 - 0); sh.say(no, mid[0] + d[0], mid[1] + d[1], { h: o.mh, colour: HUE.pinNo, deg: t, vj: o.offset > 0 || o.hideName || !name || name === '~' ? 1 : -1 }); }
}
type Lib = Map<string, S>;
function symbol(sh: Sheet, lib: Lib, def: S, unit: number, style: number, m: Turn, x: number, y: number) {
  const base = lib.get(str(one(def, 'extends'))) ?? def, pn = one(base, 'pin_names'), off = num(one(pn, 'offset'), 1, .508), o = { offset: off, hideName: flag(pn, 'hide'), hideNo: flag(one(base, 'pin_numbers'), 'hide') }, move = (p: Pt) => apply(m, x, y, p), subs = [base, ...all(base, 'symbol').filter(s => { const k = /_(\d+)_(\d+)$/.exec(str(s, 1)); return !k || (+k[1] === 0 || +k[1] === unit) && (+k[2] === 0 || +k[2] === style); })];
  for (const pass of ['back', 'front'] as const) for (const s of subs) for (const k of s) if (isL(k)) draw(sh, k, move, HUE.body, HUE.fill, pass);
  for (const s of subs) for (const k of s) if (isL(k)) { if (k[0] === 'text') { const a = one(k, 'at'), fx = effects(k); if (!fx.hide) field(sh, bars(str(k, 1)), move(pt(a)), num(a, 3) / (Math.abs(num(a, 3)) > 360 ? 10 : 1), m, fx, fx.colour ?? HUE.body); } else if (k[0] === 'pin' && !flag(k, 'hide')) { const a = one(k, 'at'), n = one(k, 'name'), q = one(k, 'number'); pin(sh, pt(a), num(a, 3), num(one(k, 'length')), str(k, 2), str(k, 1), str(n), str(q), { ...o, nh: effects(n ?? []).h, mh: effects(q ?? []).h }, move); } }
}
/** The arrow shaped frame round a label, drawn from its wire end. */
export function flagShape(sh: Sheet, at: Pt, deg: number, shape: string, len: number, h: number, hue: string) { const b = h * .95, a = h * .95, p: Pt[] = shape === 'input' ? [[0, 0], [a, -b], [a + len, -b], [a + len, b], [a, b]] : shape === 'output' ? [[0, -b], [len, -b], [len + a, 0], [len, b], [0, b]] : /bidi|tri/.test(shape) ? [[0, 0], [a, -b], [a + len, -b], [2 * a + len, 0], [a + len, b], [a, b]] : [[0, -b], [len, -b], [len, b], [0, b]]; sh.path(p.map(q => { const t = turn(q[0], q[1], deg); return [t[0] + at[0], t[1] + at[1]]; }), { stroke: hue, w: .1524, shut: true }); }
const PNG = (d: string) => { try { return Uint8Array.from(atob(d.replace(/\s/g, '')), c => c.charCodeAt(0)); } catch { return new Uint8Array(); } };

function sheet(b: S, vars: Record<string, string>, wks?: S): { sh: Sheet; size: { w: number; h: number }; subs: { file: string; name: string }[] } {
  const sh = new Sheet(), paper = one(b, 'paper') ?? one(b, 'page'), kind = str(paper) || 'A4', dim = PAPER[kind] ?? [num(paper, 2, 297), num(paper, 3, 210)], tall = !!paper?.includes('portrait'), size = tall ? { w: dim[1], h: dim[0] } : { w: dim[0], h: dim[1] }, tb = one(b, 'title_block'), subs: { file: string; name: string }[] = [], lib: Lib = new Map(all(one(b, 'lib_symbols'), 'symbol').map(s => [str(s, 1), s]));
  const v: Record<string, string> = { ...vars, PAPER: kind, TITLE: str(one(tb, 'title')), REVISION: str(one(tb, 'rev')), ISSUE_DATE: str(one(tb, 'date')), COMPANY: str(one(tb, 'company')) }; for (const c of all(tb, 'comment')) v[`COMMENT${str(c, 1)}`] = str(c, 2); const fillIn = (s: string) => bars(s.replace(/\$\{([^}]*)\}/g, (m, k: string) => v[k.toUpperCase()] ?? m)); frame(sh, size.w, size.h, v, wks);
  const same = (p: Pt) => p; let near = Infinity; void near;
  for (const k of b) if (isL(k)) draw(sh, k, same, HUE.note, 'none');
  for (const k of b) if (isL(k) && k[0] === 'image') { const d = PNG((one(k, 'data') ?? []).slice(1).filter(x => typeof x === 'string').join('')); if (d.length < 30) continue; const dv = new DataView(d.buffer), jpg = d[0] === 0xff; if (jpg) continue; const s = num(one(k, 'scale'), 1, 1) * 25.4 / 300, w = dv.getUint32(16) * s, h = dv.getUint32(20) * s, [x, y] = pt(one(k, 'at')); if (w < 5000 && h < 5000) sh.picture(x - w / 2, y - h / 2, w, h, 'image/png', d); }
  for (const k of b) if (isL(k) && k[0] === 'symbol') {
    const a = one(k, 'at'), [x, y] = pt(a), m = turned(num(a, 3), str(one(k, 'mirror'))), def = lib.get(str(one(k, 'lib_name'))) ?? lib.get(str(one(k, 'lib_id'))); if (def) symbol(sh, lib, def, num(one(k, 'unit'), 1, 1), num(one(k, 'convert') ?? one(k, 'body_style'), 1, 1), m, x, y);
    for (const p of all(k, 'property')) { const fx = effects(p); if (fx.hide) continue; const n = str(p, 1), q = one(p, 'at'); let t = str(p, 2); if (!t || t === '~') continue; const units = new Set(all(def, 'symbol').map(s => /_(\d+)_\d+$/.exec(str(s, 1))?.[1]).filter(u => u && u !== '0')); if (n === 'Reference' && units.size > 1) t += String.fromCharCode(64 + num(one(k, 'unit'), 1, 1)); if (flag(p, 'show_name')) t = `${n}: ${t}`; field(sh, fillIn(t), pt(q), num(q, 3), m, fx, fx.colour ?? (n === 'Reference' || n === 'Value' ? HUE.field : HUE.other)); }
    if (flag(k, 'dnp') && def) { sh.path([[x - 2.5, y - 2.5], [x + 2.5, y + 2.5]], { stroke: '#dc090d', w: .4 }); sh.path([[x - 2.5, y + 2.5], [x + 2.5, y - 2.5]], { stroke: '#dc090d', w: .4 }); }
  }
  for (const k of b) if (isL(k)) {
    const a = one(k, 'at'), [x, y] = pt(a), deg = num(a, 3);
    switch (k[0]) {
      case 'wire': sh.path(xy(one(k, 'pts')), pen(k, .1524, HUE.wire)); break; case 'bus': sh.path(xy(one(k, 'pts')), pen(k, .3048, HUE.bus)); break; case 'bus_entry': { const s = one(k, 'size'); sh.path([[x, y], [x + num(s, 1), y + num(s, 2)]], pen(k, .1524, HUE.wire)); break; }
      case 'junction': sh.circle(x, y, (num(one(k, 'diameter')) || .9144) / 2, { fill: colour(k, HUE.wire) }); break; case 'no_connect': sh.path([[x - .635, y - .635], [x + .635, y + .635]], { stroke: HUE.none, w: .1524 }); sh.path([[x - .635, y + .635], [x + .635, y - .635]], { stroke: HUE.none, w: .1524 }); break;
      case 'text': { const fx = effects(k); if (!fx.hide) sh.say(fillIn(str(k, 1)), x, y, { ...fx, deg, colour: fx.colour ?? HUE.note }); break; }
      case 'text_box': { const s = one(k, 'size'), w = num(s, 1), h = num(s, 2), fx = effects(k), m = one(k, 'margins'), g = num(m, 1, fx.h * .75); sh.path([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], { ...pen(k, .1524, HUE.note), fill: body(k, HUE.note, HUE.fill), shut: true }); sh.say(wrap(fillIn(str(k, 1)), (w - 2 * g) / (fx.h * .82)), fx.hj < 0 ? x + g : fx.hj > 0 ? x + w - g : x + w / 2, fx.vj < 0 ? y + g : fx.vj > 0 ? y + h - g : y + h / 2, { ...fx, colour: fx.colour ?? HUE.note }); break; }
      case 'label': { const fx = effects(k), d = turn(0, -.35 * fx.h, deg % 180 ? 90 : 0); sh.say(fillIn(str(k, 1)), x + d[0], y + d[1], { ...fx, deg, hj: -1, vj: 1, colour: fx.colour ?? HUE.label }); break; }
      case 'global_label': { const fx = effects(k), t = fillIn(str(k, 1)), sp = str(one(k, 'shape')), len = Math.max(1, t.replace(/~\{|\}/g, '').length) * fx.h * .92 + fx.h * .5, lead = /input|bidi|tri/.test(sp) ? fx.h * 1.05 : fx.h * .35, d = turn(lead, 0, deg); flagShape(sh, [x, y], deg, sp, len, fx.h, HUE.global); sh.say(t, x + d[0], y + d[1], { ...fx, deg, hj: -1, vj: 0, colour: fx.colour ?? HUE.global }); break; }
      case 'hierarchical_label': { const fx = effects(k), d = turn(fx.h * 1.3, 0, deg); hier(sh, [x, y], deg, str(one(k, 'shape')), fx.h, HUE.hier); sh.say(fillIn(str(k, 1)), x + d[0], y + d[1], { ...fx, deg, hj: -1, vj: 0, colour: fx.colour ?? HUE.hier }); break; }
      case 'sheet': {
        const s = one(k, 'size'), w = num(s, 1), h = num(s, 2), fl = one(k, 'fill'); let file = '', name = ''; sh.path([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], { ...pen(k, .1524, HUE.body), fill: colour(fl, 'none'), shut: true });
        for (const p of all(k, 'property')) { const n = str(p, 1), q = one(p, 'at'), fx = effects(p), t = str(p, 2); if (/^Sheet ?file/i.test(n)) file = t; if (/^Sheet ?name/i.test(n)) name = t; if (!fx.hide) sh.say(/^Sheet ?file/i.test(n) ? `File: ${t}` : t, num(q, 1), num(q, 2), { ...fx, deg: num(q, 3), colour: /name/i.test(n) ? HUE.field : HUE.hier }); }
        for (const p of all(k, 'pin')) { const q = one(p, 'at'), fx = effects(p), dg = num(q, 3), [px, py] = pt(q), d = turn(-fx.h * 1.3, 0, dg), io = str(p, 2); hier(sh, [px, py], dg + 180, io === 'input' ? 'output' : io === 'output' ? 'input' : io, fx.h, HUE.hier); sh.say(bars(str(p, 1)), px + d[0], py + d[1], { ...fx, deg: dg, hj: 1, vj: 0, colour: HUE.hier }); } if (file) subs.push({ file, name }); break;
      }
      case 'netclass_flag': case 'directive_label': { const l = num(one(k, 'length'), 1, 2.54), e = turn(0, -l, deg); sh.path([[x, y], [x + e[0], y + e[1]]], { stroke: HUE.note, w: .1524 }); sh.circle(x + e[0], y + e[1], .4, { stroke: HUE.note }); break; }
    }
  }
  return { sh, size, subs };
}
export const wrap = (s: string, n: number) => s.split('\n').map(l => { let o = '', w = 0; for (const t of l.split(' ')) { if (w && w + t.length > n) { o += '\n'; w = 0; } else if (w) { o += ' '; w++; } o += t; w += t.length; } return o; }).join('\n');
export function hier(sh: Sheet, at: Pt, deg: number, shape: string, h: number, hue: string) { const a = h * .5, L = h, p: Pt[] = shape === 'input' ? [[L, -a], [a, -a], [0, 0], [a, a], [L, a]] : shape === 'output' ? [[0, -a], [a, -a], [L, 0], [a, a], [0, a]] : /bidi|tri/.test(shape) ? [[0, 0], [a, -a], [L, 0], [a, a]] : [[0, -a], [L, -a], [L, a], [0, a]]; sh.path(p.map(q => { const t = turn(q[0], q[1], deg); return [t[0] + at[0], t[1] + at[1]]; }), { stroke: hue, w: .1524, shut: true }); }

export async function kicadSch(inp: Input): Promise<Opened> {
  const root = parse(decodeText(inp.bytes)).find((x): x is S => isL(x) && x[0] === 'kicad_sch'); if (!root) throw new Error('This is not a KiCad schematic.'); return schBook(inp, root, t => parse(t).find((x): x is S => isL(x) && x[0] === 'kicad_sch'));
}
/** A sheet and the ones below it, read from the files beside. */
export async function schBook(inp: Input, root: S, read: (t: string) => S | undefined): Promise<Opened> {
  const seen = new Set([inp.name]), pages: { name: string; r: ReturnType<typeof sheet> }[] = [], missing: string[] = [], queue: { b: S; name: string; file: string }[] = [{ b: root, name: '', file: inp.name }];
  while (queue.length && pages.length < 60) { const q = queue.shift()!, r = sheet(q.b, { FILENAME: q.file, SHEETPATH: '/' + (q.name ? q.name + '/' : ''), '#': String(pages.length + 1), '##': '\u0001' }); pages.push({ name: q.name || inp.name.replace(/\.(kicad_)?sch$/, ''), r }); for (const s of r.subs) { if (seen.has(s.file)) continue; seen.add(s.file); const d = await inp.sibling(s.file).catch(() => null), l = d && read(decodeText(d)); if (l) queue.push({ b: l, name: s.name || s.file, file: s.file }); else missing.push(s.name || s.file); } }
  for (const p of pages) p.r.sh.out = p.r.sh.out.map(o => o.replace('\u0001', String(pages.length + missing.length)));
  const many = pages.length > 1, title = str(one(one(root, 'title_block'), 'title')); return { view: { kind: 'boards', background: HUE.paper, boards: pages.map(p => p.r.sh.board(undefined, HUE.paper, p.r.size, many ? p.name : undefined)) }, facts: { Title: title || undefined, Symbols: all(root, 'symbol').filter(s => !str(one(s, 'lib_id')).startsWith('power:')).length || undefined, Sheets: many ? pages.length : undefined, 'Other sheets': missing.length ? `${missing.length} in files beside this one` : undefined } };
}
export function symbols(list: S[]): Opened {
  const lib: Lib = new Map(list.map(s => [str(s, 1), s])), items: { name: string; sheet: Sheet }[] = [];
  for (const s of list.slice(0, 4000)) { const base = lib.get(str(one(s, 'extends'))) ?? s, name = str(s, 1).split(':').pop()!, units = [...new Set(all(base, 'symbol').map(u => +(/_(\d+)_\d+$/.exec(str(u, 1))?.[1] ?? 0)))].filter(u => u > 0).sort((a, b) => a - b); for (const u of units.length ? units.slice(0, 64) : [1]) { const sh = new Sheet(); symbol(sh, lib, s, u, 1, turned(0, ''), 0, 0); for (const p of all(s, 'property')) { const fx = effects(p); if (fx.hide || !/^(Reference|Value)$/.test(str(p, 1))) continue; const q = one(p, 'at'); field(sh, str(p, 2) + (p[1] === 'Reference' ? '?' : ''), apply(turned(0, ''), 0, 0, pt(q)), num(q, 3), turned(0, ''), fx, HUE.field); } items.push({ name: units.length > 1 ? `${name} ${String.fromCharCode(64 + u)}` : name, sheet: sh }); } }
  const boards = shelf(items, undefined, 2); if (!boards.length) throw new Error('This library is empty.'); return { view: { kind: 'boards', background: HUE.paper, boards }, facts: { Symbols: list.length } };
}
export function kicadSym({ bytes }: Input): Opened { const b = parse(decodeText(bytes)).find((x): x is S => isL(x) && x[0] === 'kicad_symbol_lib'); if (!b) throw new Error('This is not a KiCad symbol library.'); return symbols(all(b, 'symbol')); }
