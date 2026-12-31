// KiCad's files from before version 6 (schematics, symbols) and 3 (boards, footprints), written over as today's lists.
import type { Input, Opened } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';
import { rad } from './ink.ts';
import { kicadBoard } from './kicad-pcb.ts';
import { schBook, symbols } from './kicad-sch.ts';
import type { S } from './sexp.ts';

/** Words of a line, quotes kept together. */
const cut = (l: string): string[] => { const out: string[] = []; for (const m of l.matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2]); return out; };
const mil = (v: string | undefined) => { const n = parseFloat(v ?? ''); return Number.isFinite(n) ? n * .0254 : 0; }, T = (v: number) => String(+v.toFixed(5));
const M = (v: string | undefined) => T(mil(v));
const fx = (size: string | undefined, o: { hide?: boolean; hj?: string; vj?: string; bold?: boolean; italic?: boolean } = {}): S => ['effects', ['font', ['size', M(size || '50'), M(size || '50')], ...(o.bold ? ['bold'] : []), ...(o.italic ? ['italic'] : [])], ['justify', ...(o.hj === 'L' ? ['left'] : o.hj === 'R' ? ['right'] : []), ...(o.vj === 'T' ? ['top'] : o.vj === 'B' ? ['bottom'] : [])], ...(o.hide ? ['hide'] : [])];
const DIR: Record<string, string> = { R: '0', U: '90', L: '180', D: '270' };

/* Symbols */
function defs(t: string): S[] {
  const out: S[] = []; let cur: S | null = null, subs = new Map<string, S>(), name = '', also: string[] = [];
  const sub = (u: string, c: string) => { const k = `${name}_${+u || 0}_${+c || 0}`; let s = subs.get(k); if (!s) subs.set(k, s = ['symbol', k]); return s; }, stroke = (w: string): S => ['stroke', ['width', M(w)]], fill = (c?: string): S => ['fill', ['type', c === 'F' ? 'outline' : c === 'f' ? 'background' : 'none']];
  for (const line of t.split(/\r?\n/)) {
    const w = cut(line), k = w[0]; if (!k || k[0] === '#') continue;
    if (k === 'DEF') { name = (w[1] ?? '').replace(/^~/, ''); subs = new Map(); also = []; cur = ['symbol', name, ['pin_names', ['offset', M(w[4])], ...(w[6] === 'N' ? ['hide'] : [])], ['pin_numbers', ...(w[5] === 'N' ? ['hide'] : [])], ...(w[9] === 'P' ? [['power']] : [])]; continue; } if (!cur) continue;
    if (k === 'ENDDEF') { cur.push(...subs.values()); out.push(cur); for (const a of also) out.push(['symbol', a, ...cur.slice(2).map(x => Array.isArray(x) && x[0] === 'property' && x[1] === 'Value' ? ['property', 'Value', a, ...x.slice(3)] : x)]); cur = null; continue; }
    if (k === 'ALIAS') { also = w.slice(1); continue; }
    if (/^F\d+$/.test(k)) { if (+k.slice(1) < 2) cur.push(['property', k === 'F0' ? 'Reference' : 'Value', (w[1] ?? '').replace(/^~/, ''), ['at', M(w[2]), M(w[3]), w[5] === 'V' ? '90' : '0'], fx(w[4], { hide: w[6] === 'I' || /^~/.test(w[1] ?? ''), hj: w[7], vj: w[8]?.[0], italic: w[8]?.[1] === 'I', bold: w[8]?.[2] === 'B' })]); continue; }
    if (k === 'S') sub(w[5], w[6]).push(['rectangle', ['start', M(w[1]), M(w[2])], ['end', M(w[3]), M(w[4])], stroke(w[7]), fill(w[8])]);
    else if (k === 'C') sub(w[4], w[5]).push(['circle', ['center', M(w[1]), M(w[2])], ['radius', M(w[3])], stroke(w[6]), fill(w[7])]);
    else if (k === 'P' || k === 'B') { const n = Math.min(+w[1] || 0, 5000), p: S = ['pts']; for (let i = 0; i < n; i++) p.push(['xy', M(w[5 + 2 * i]), M(w[6 + 2 * i])]); sub(w[2], w[3]).push([k === 'P' ? 'polyline' : 'bezier', p, stroke(w[4]), fill(w[5 + 2 * n])]); }
    else if (k === 'A') { const x = mil(w[1]), y = mil(w[2]), r = mil(w[3]); let a = (+w[4] || 0) / 10, e = (+w[5] || 0) / 10, d = (((e - a) % 360) + 360) % 360; if (d > 180) { a = e; d = 360 - d; } const at = (g: number) => [T(x + r * Math.cos(rad(g))), T(y + r * Math.sin(rad(g)))]; e = a + d; sub(w[6], w[7]).push(['arc', ['start', ...at(a)], ['mid', ...at(a + d / 2)], ['end', ...at(e)], stroke(w[8]), fill(w[9])]); }
    else if (k === 'T') { const s = (w[8] ?? '').replace(/~/g, ' '); if (w[5] !== '1') sub(w[6], w[7]).push(['text', s, ['at', M(w[2]), M(w[3]), String((+w[1] || 0) / 10)], fx(w[4], { italic: /italic/i.test(w[9] ?? ''), bold: w[10] === '1', hj: w[11], vj: w[12] })]); }
    else if (k === 'X') { const form = w[12] ?? '', hid = form.startsWith('N'), g = form.replace(/^N/, ''), shape = g.includes('I') && g.includes('C') ? 'inverted_clock' : g.includes('I') ? 'inverted' : g.includes('L') && g.includes('C') ? 'clock_low' : g.includes('F') ? 'edge_clock_high' : g.includes('C') ? 'clock' : g.includes('L') ? 'input_low' : g.includes('V') ? 'output_low' : g.includes('X') ? 'non_logic' : 'line'; sub(w[9], w[10]).push(['pin', w[11] === 'N' ? 'no_connect' : 'passive', shape, ['at', M(w[3]), M(w[4]), DIR[w[6]] ?? '0'], ['length', M(w[5])], ...(hid ? ['hide'] : []), ['name', w[1] ?? '~', fx(w[8])], ['number', w[2] ?? '', fx(w[7])]]); }
  }
  return out;
}
export function oldLib({ bytes }: Input): Opened { const l = defs(decodeText(bytes)); if (!l.length) throw new Error('This library has no symbols.'); return symbols(l); }

/* Schematic */
const SPIN = ['0', '90', '180', '270'], TWIST = ['180', '90', '0', '270'], FORM: Record<string, string> = { Input: 'input', Output: 'output', BiDi: 'bidirectional', '3State': 'tri_state', UnSpc: 'passive', I: 'input', O: 'output', B: 'bidirectional', T: 'tri_state', U: 'passive' };
/** Which turn and mirror make this matrix. */
const pose = (a: number, b: number, c: number, d: number): [string, string] => { for (const m of ['', 'x', 'y']) for (const g of [0, 90, 180, 270]) { const p = m === 'y' ? -1 : 1, q = m === 'x' ? 1 : -1, C = Math.round(Math.cos(rad(g))), I = Math.round(Math.sin(rad(g))); if (p * C === a && q * I === b && -p * I === c && q * C === d) return [String(g), m]; } return ['0', '']; };
function sheetOf(t: string, lib: Map<string, S>): S {
  const root: S = ['kicad_sch'], used: S = ['lib_symbols'], have = new Set<string>(), tb: S = ['title_block'], L = t.split(/\r?\n/); let i = 0;
  const pts = (l: string): S => { const w = cut(l); return ['pts', ['xy', M(w[0]), M(w[1])], ['xy', M(w[2]), M(w[3])]]; };
  for (; i < L.length; i++) {
    const w = cut(L[i]), k = w[0]; if (!k) continue;
    if (k === '$Descr') { const kind = w[1] ?? 'A4', own = kind === 'User'; root.push(own ? ['paper', 'User', M(w[2]), M(w[3])] : ['paper', kind, ...(w.includes('portrait') ? ['portrait'] : [])]); for (i++; i < L.length && !L[i].startsWith('$EndDescr'); i++) { const v = cut(L[i]); if (v[0] === 'Title') tb.push(['title', v[1] ?? '']); if (v[0] === 'Date') tb.push(['date', v[1] ?? '']); if (v[0] === 'Rev') tb.push(['rev', v[1] ?? '']); if (v[0] === 'Comp') tb.push(['company', v[1] ?? '']); const m = /^Comment(\d)$/.exec(v[0] ?? ''); if (m) tb.push(['comment', m[1], v[1] ?? '']); } }
    else if (k === '$Comp') {
      const s: S = ['symbol'], props: S[] = []; let id = '', at = ['0', '0'], unit = '1', conv = '1', turn: [string, string] = ['0', ''];
      for (i++; i < L.length && !L[i].startsWith('$EndComp'); i++) {
        const v = cut(L[i]); if (v[0] === 'L') id = v[1] ?? ''; else if (v[0] === 'U') { unit = v[1]; conv = v[2] ?? '1'; } else if (v[0] === 'P') at = [M(v[1]), M(v[2])];
        else if (v[0] === 'F') { const n = +v[1]; props.push(['property', n === 0 ? 'Reference' : n === 1 ? 'Value' : n === 2 ? 'Footprint' : v[10] ?? 'Field', v[2] ?? '', ['at', M(v[4]), M(v[5]), v[3] === 'V' ? '90' : '0'], fx(v[6], { hide: /1\s*$/.test((v[7] ?? '').slice(-1)) || /^#/.test(v[2] ?? ''), hj: v[8], vj: v[9]?.[0], italic: v[9]?.[1] === 'I', bold: v[9]?.[2] === 'B' })]); }
        else if (/^\t?\s*-?[01]\s+-?[01]\s+-?[01]\s+-?[01]\s*$/.test(L[i])) turn = pose(+v[0], +v[1], +v[2], +v[3]);
      }
      const short = id.split(':').pop()!, d = lib.get(id.replace(':', '_')) ?? lib.get(id) ?? lib.get(short); if (d && !have.has(id)) { have.add(id); used.push(['symbol', id, ...d.slice(2)]); }
      if (!d) { const r = 2.54; root.push(['rectangle', ['start', T(+at[0] - r), T(+at[1] - r)], ['end', T(+at[0] + r), T(+at[1] + r)], ['stroke', ['width', '.1'], ['type', 'dash']]]); }
      s.push(['lib_id', id], ['at', at[0], at[1], turn[0]], ...(turn[1] ? [['mirror', turn[1]]] : []), ['unit', unit || '1'], ['convert', conv || '1'], ...props); root.push(s);
    } else if (k === '$Sheet') {
      const s: S = ['sheet']; let x = 0, y = 0, W = 0, h = 0; for (i++; i < L.length && !L[i].startsWith('$EndSheet'); i++) { const v = cut(L[i]); if (v[0] === 'S') { x = mil(v[1]); y = mil(v[2]); W = mil(v[3]); h = mil(v[4]); s.push(['at', T(x), T(y)], ['size', T(W), T(h)]); } else if (v[0] === 'F0') s.push(['property', 'Sheet name', v[1] ?? '', ['at', T(x), T(y - .5), '0'], fx(v[2], { hj: 'L', vj: 'B' })]); else if (v[0] === 'F1') s.push(['property', 'Sheet file', v[1] ?? '', ['at', T(x), T(y + h + .5), '0'], fx(v[2], { hj: 'L', vj: 'T' })]); else if (/^F\d+$/.test(v[0] ?? '')) s.push(['pin', v[1] ?? '', FORM[v[2]] ?? 'passive', ['at', M(v[4]), M(v[5]), v[3] === 'L' ? '180' : v[3] === 'T' ? '90' : v[3] === 'B' ? '270' : '0'], fx(v[6])]); } root.push(s);
    } else if (k === '$Bitmap') { let at: S = ['at', '0', '0'], sc = '1', hex = ''; for (i++; i < L.length && !L[i].startsWith('$EndBitmap'); i++) { const v = cut(L[i]); if (v[0] === 'Pos') at = ['at', M(v[1]), M(v[2])]; else if (v[0] === 'Scale') sc = (v[1] ?? '1').replace(',', '.'); else if (/^[\dA-F]{2}$/i.test(v[0] ?? '')) hex += v.filter(q => /^[\dA-F]{2}$/i.test(q)).join(''); } let b = ''; for (let j = 0; j + 1 < hex.length; j += 2) b += String.fromCharCode(parseInt(hex.slice(j, j + 2), 16)); if (b) root.push(['image', at, ['scale', sc], ['data', btoa(b)]]); }
    else if (k === 'Wire' || k === 'Entry') { const p = pts(L[++i] ?? ''); if (w[1] === 'Notes') root.push(['polyline', p, ['stroke', ['width', '0'], ['type', 'dash']]]); else root.push([w[1] === 'Bus' ? 'bus' : 'wire', p]); }
    else if (k === 'Connection') root.push(['junction', ['at', M(w[2]), M(w[3])]]); else if (k === 'NoConn') root.push(['no_connect', ['at', M(w[2]), M(w[3])]]);
    else if (k === 'Text') { const kind = w[1], far = kind === 'GLabel' || kind === 'HLabel', deg = (far ? TWIST : SPIN)[+w[4] || 0] ?? '0', s = (L[++i] ?? '').replace(/\\n/g, '\n'), e = fx(w[5], { hj: 'L', vj: 'B', italic: w.includes('Italic'), bold: +(w[far ? 8 : 7] ?? 0) > 0 }), at: S = ['at', M(w[2]), M(w[3]), deg]; root.push(far ? [kind === 'GLabel' ? 'global_label' : 'hierarchical_label', s, ['shape', FORM[w[6]] ?? 'passive'], at, e] : [kind === 'Label' ? 'label' : 'text', s, at, e]); }
  }
  root.push(tb, used); return root;
}
export async function oldSch(inp: Input): Promise<Opened> {
  const t = decodeText(inp.bytes); if (!/^EESchema Schematic/.test(t)) throw new Error('This is not a KiCad schematic.');
  const lib = new Map<string, S>(), base = inp.name.replace(/\.sch$/i, ''), tries = [`${base}-cache.lib`, ...[...t.slice(0, 20000).matchAll(/^LIBS:(.+)$/gm)].map(m => m[1].trim() + '.lib').reverse()]; for (const f of new Set(tries.slice(0, 80))) { const b = await inp.sibling(f).catch(() => null); if (b) for (const d of defs(decodeText(b))) if (!lib.has(d[1] as string)) lib.set(d[1] as string, d); if (b && f.endsWith('-cache.lib')) break; }
  const o = await schBook(inp, sheetOf(t, lib), s => /^EESchema Schematic/.test(s) ? sheetOf(s, lib) : undefined); if (!lib.size && /\$Comp/.test(t)) o.facts = { ...o.facts, Symbols: `drawn in ${base}-cache.lib` }; return o;
}

/* Board */
const LAY: Record<number, string> = { 0: 'B.Cu', 15: 'F.Cu', 16: 'B.Adhes', 17: 'F.Adhes', 18: 'B.Paste', 19: 'F.Paste', 20: 'B.SilkS', 21: 'F.SilkS', 22: 'B.Mask', 23: 'F.Mask', 24: 'Dwgs.User', 25: 'Cmts.User', 26: 'Eco1.User', 27: 'Eco2.User', 28: 'Edge.Cuts' };
const lay = (v: string | undefined) => LAY[+(v ?? 0)] ?? `In${15 - +(v ?? 0)}.Cu`;
function oldBoard(t: string): S {
  const L = t.split(/\r?\n/), root: S = ['kicad_pcb', ['version', '3']]; let i = 0, mm = /^Units\s+mm/m.test(t.slice(0, 4000)), via = '0', margin = '0'; const cu = new Set(['F.Cu', 'B.Cu']);
  const n = (v: string | undefined) => { const x = parseFloat(v ?? ''); return Number.isFinite(x) ? mm ? x : x * .00254 : 0; }, U = (v: string | undefined) => T(n(v)), deg = (v: string | undefined) => T((parseFloat(v ?? '') || 0) / 10);
  const until = (end: string, f: (w: string[]) => void) => { for (i++; i < L.length && !L[i].startsWith(end); i++) { const w = cut(L[i]); if (w.length) f(w); } };
  const words = (h: string, w: string, pen: string, hide: boolean, j: string[]): S => ['effects', ['font', ['size', U(h), U(w)], ['thickness', U(pen)]], ['justify', ...j], ...(hide ? ['hide'] : [])];
  const stroke = (pre: string, w: string[], ly: string, end: S[] = []): S | null => { const a = ['start', U(w[1]), U(w[2])], b = ['end', U(w[3]), U(w[4])]; return [pre, a, b, ...end, ['layer', ly]]; };
  for (; i < L.length; i++) {
    const l = L[i]; if (/^Units\s+mm/.test(l)) mm = true;
    if (l.startsWith('$SETUP')) until('$EndSETUP', w => { if (w[0] === 'ViaDrill') via = U(w[1]); if (w[0] === 'Pad2MaskClearance') margin = U(w[1]); });
    else if (l.startsWith('$SHEETDESCR')) { const tb: S = ['title_block']; until('$EndSHEETDESCR', w => { if (w[0] === 'Title') tb.push(['title', w[1] ?? '']); }); root.push(tb); }
    else if (l.startsWith('$MODULE')) {
      const m: S = ['module', l.slice(8).trim()]; let turned = 0;
      until('$EndMODULE', w => {
        const k = w[0]; if (k === 'Po') { turned = parseFloat(w[3]) || 0; m.push(['at', U(w[1]), U(w[2]), deg(w[3])]); } else if (k === 'Cd') m.push(['descr', w.slice(1).join(' ')]);
        else if (/^T\d+$/.test(k) && w.length > 9) m.push(['fp_text', k === 'T0' ? 'reference' : k === 'T1' ? 'value' : 'user', (w[11] ?? '').replace(/^~$/, ''), ['at', U(w[1]), U(w[2]), deg(w[5])], ['layer', lay(w[9])], words(w[3], w[4], w[6], w[8] === 'I', w[7] === 'M' ? ['mirror'] : [])]);
        else if (k === 'DS') m.push(['fp_line', ['start', U(w[1]), U(w[2])], ['end', U(w[3]), U(w[4])], ['width', U(w[5])], ['layer', lay(w[6])]]);
        else if (k === 'DC') m.push(['fp_circle', ['center', U(w[1]), U(w[2])], ['end', U(w[3]), U(w[4])], ['width', U(w[5])], ['layer', lay(w[6])]]);
        else if (k === 'DA') m.push(['fp_arc', ['start', U(w[1]), U(w[2])], ['end', U(w[3]), U(w[4])], ['angle', deg(w[5])], ['width', U(w[6])], ['layer', lay(w[7])]]);
        else if (k === 'DP') { const c = Math.min(20000, +w[5] || 0), p: S = ['pts']; for (let j = 0; j < c && L[i + 1]?.startsWith('Dl'); j++) { const q = cut(L[++i]); p.push(['xy', U(q[1]), U(q[2])]); } m.push(['fp_poly', p, ['width', U(w[6])], ['layer', lay(w[7])]]); }
        else if (k === '$PAD') {
          let sh: string[] = [], dr: string[] = [], at: string[] = [], po: string[] = []; until('$EndPAD', q => { if (q[0] === 'Sh') sh = q; else if (q[0] === 'Dr') dr = q; else if (q[0] === 'At') at = q; else if (q[0] === 'Po') po = q; });
          const bits = parseInt(at[3] ?? '0', 16) || 0, ls: string[] = []; for (let b = 0; b < 29; b++) if (bits >>> b & 1) { if (b < 16 && b !== 0 && b !== 15) continue; ls.push(lay(String(b))); } if ((bits & 0xffff) === 0xffff) ls.push('*.Cu');
          const slot = dr[4] === 'O', form = sh[2] === 'C' ? 'circle' : sh[2] === 'O' ? 'oval' : sh[2] === 'T' ? 'trapezoid' : 'rect';
          m.push(['pad', sh[1] ?? '', at[1] === 'SMD' ? 'smd' : at[1] === 'CONN' ? 'connect' : at[1] === 'HOLE' ? 'np_thru_hole' : 'thru_hole', form, ['at', U(po[1]), U(po[2]), deg(sh[7])], ['size', U(sh[3]), U(sh[4])], ...(form === 'trapezoid' ? [['rect_delta', U(sh[6]), U(sh[5])]] : []), ...(n(dr[1]) > 0 ? [slot ? ['drill', 'oval', U(dr[5]), U(dr[6]), ['offset', U(dr[2]), U(dr[3])]] : ['drill', U(dr[1]), ['offset', U(dr[2]), U(dr[3])]]] : n(dr[2]) || n(dr[3]) ? [['drill', '0', ['offset', U(dr[2]), U(dr[3])]]] : []), ['layers', ...ls]]);
        }
      }); void turned; root.push(m);
    } else if (l.startsWith('$TEXTPCB')) { let te = '', po: string[] = [], de: string[] = []; until('$EndTEXTPCB', w => { if (w[0] === 'Te') te = w[1] ?? ''; else if (w[0] === 'nl') te += '\n' + (w[1] ?? ''); else if (w[0] === 'Po') po = w; else if (w[0] === 'De') de = w; }); root.push(['gr_text', te, ['at', U(po[1]), U(po[2]), deg(po[6])], ['layer', lay(de[1])], words(po[4], po[3], po[5], false, [...(de[2] === '0' ? ['mirror'] : []), ...(de[5] === 'L' ? ['left'] : de[5] === 'R' ? ['right'] : [])])]); }
    else if (l.startsWith('$DRAWSEGMENT')) { let po: string[] = [], de: string[] = []; until('$EndDRAWSEGMENT', w => { if (w[0] === 'Po') po = w; else if (w[0] === 'De') de = w; }); const s = stroke(po[1] === '1' ? 'gr_circle' : po[1] === '2' ? 'gr_arc' : 'gr_line', ['', ...po.slice(2)], lay(de[1]), [['width', U(po[6])]]); if (s) { if (po[1] === '1') (s[1] as S)[0] = 'center'; if (po[1] === '2') s.push(['angle', deg(de[3])]); root.push(s); } }
    else if (l.startsWith('$TRACK')) { let po: string[] = []; until('$EndTRACK', w => { if (w[0] === 'Po') po = w; else if (w[0] === 'De' && po.length) { if (w[2] === '1') root.push(['via', ['at', U(po[2]), U(po[3])], ['size', U(po[6])], ['drill', n(po[7]) > 0 ? U(po[7]) : via], ['layers', 'F.Cu', 'B.Cu']]); else { const y = lay(w[1]); cu.add(y); root.push(['segment', ['start', U(po[2]), U(po[3])], ['end', U(po[4]), U(po[5])], ['width', U(po[6])], ['layer', y]]); } } }); }
    else if (l.startsWith('$ZONE')) { let po: string[] = []; until('$EndZONE', w => { if (w[0] === 'Po') po = w; else if (w[0] === 'De' && po.length) root.push(['segment', ['start', U(po[2]), U(po[3])], ['end', U(po[4]), U(po[5])], ['width', U(po[6])], ['layer', lay(w[1])]]); }); }
    else if (l.startsWith('$CZONE_OUTLINE')) { let ly = 'B.Cu', thick = '0', on = false, p: S = ['pts']; const z: S[] = []; until('$endCZONE_OUTLINE', w => { if (w[0] === 'ZLayer') ly = lay(w[1]); else if (w[0] === 'ZMinThickness') thick = U(w[1]); else if (w[0] === '$POLYSCORNERS') on = true; else if (w[0] === '$endPOLYSCORNERS' || w[0] === '$FILLSEGMENTS') on = false; else if (on) { p.push(['xy', U(w[0]), U(w[1])]); if (w[2] === '1') { z.push(['filled_polygon', p]); p = ['pts']; } } }); if (ly.endsWith('.Cu')) cu.add(ly); root.push(['zone', ['layer', ly], ['min_thickness', thick], ...z]); }
  }
  root.push(['setup', ['pad_to_mask_clearance', margin]], ['layers', ...[...cu].map((c, j) => [String(c === 'F.Cu' ? 0 : c === 'B.Cu' ? 31 : j), c, 'signal'])]); return root;
}
export function oldPcb({ bytes }: Input): Opened { const t = decodeText(bytes); if (!/^PCBNEW-BOARD/.test(t)) throw new Error('This is not a KiCad board.'); return kicadBoard(oldBoard(t)); }
