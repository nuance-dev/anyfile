import { esc } from '../../core/bytes.ts';
import type { Opened, Page } from '../../core/types.ts';
import { PIECES } from './pieces.ts';
import { clip, date, games, H, source, svg, W, type Record_ } from './stage.ts';

// 0 is a8, 63 is h1. Upper case is white.
export interface Pos { b: string[]; white: boolean; castle: string; ep: number; n: number }
export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const side = (p: string) => p ? p < 'a' : null, sq = (s: string) => s.charCodeAt(0) - 97 + (56 - s.charCodeAt(1)) * 8;
export function fen(s: string): Pos {
  const f = s.trim().split(/\s+/), b: string[] = []; const rows = f[0].replace(/\[.*$/, '').split('/'); if (rows.length < 8) throw new Error('Not a chess position');
  for (const r of rows.slice(0, 8)) { const at = b.length; for (const c of r) { if (/[1-8]/.test(c)) for (let i = 0; i < +c; i++) b.push(''); else if (/[prnbqk]/i.test(c)) b.push(c); else if (c !== '~') throw new Error('Not a chess position'); } if (b.length !== at + 8) throw new Error('Not a chess position'); }
  return { b, white: f[1] !== 'b', castle: f[2] ?? '-', ep: /^[a-h][36]$/.test(f[3] ?? '') ? sq(f[3]) : -1, n: +f[5] || 1 };
}
const KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]], DG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], ST = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function hits(b: string[], from: number, to: number): boolean {   // does the piece on from attack to?
  const p = b[from].toLowerCase(), dx = (to & 7) - (from & 7), dy = (to >> 3) - (from >> 3), ax = Math.abs(dx), ay = Math.abs(dy); if (from === to) return false;
  if (p === 'n') return ax * ay === 2; if (p === 'k') return ax <= 1 && ay <= 1; if (p === 'p') return ax === 1 && dy === (side(b[from]) ? -1 : 1);
  if (!((p !== 'b' && (!dx || !dy)) || (p !== 'r' && ax === ay))) return false; const s = Math.sign(dx) + Math.sign(dy) * 8; for (let i = from + s; i !== to; i += s) if (b[i]) return false; return true;
}
const attacked = (b: string[], t: number, by: boolean) => { for (let i = 0; i < 64; i++) if (b[i] && side(b[i]) === by && hits(b, i, t)) return true; return false; };
const safe = (b: string[], white: boolean) => { const k = b.indexOf(white ? 'K' : 'k'); return k < 0 || !attacked(b, k, !white); };
export interface Move { from: number; to: number; pos: Pos }
export function move(p: Pos, san: string, free = false): Move | null {
  const w = p.white, b = p.b.slice(), s = san.replace(/[+#!?]+$/g, '').replace(/0/g, 'O'), next = (from: number, to: number, castle: string, ep = -1): Move => ({ from, to, pos: { b, white: !w, castle: castle || '-', ep, n: p.n + (w ? 0 : 1) } }), mine = w ? /[A-HKQ]/g : /[a-hkq]/g;
  if (s === '--' || s === 'Z0' || s === 'ZO') return next(-1, -1, p.castle);
  if (/^O-O/.test(s)) {
    const long = s.startsWith('O-O-O'), row = w ? 56 : 0, k = b.indexOf(w ? 'K' : 'k'); if (k < 0 || k >> 3 !== row >> 3) return null; const R = w ? 'R' : 'r', rooks: number[] = []; for (let c = 0; c < 8; c++) if (b[row + c] === R && (long ? row + c < k : row + c > k)) rooks.push(row + c); if (!rooks.length) return null;
    const r = long ? rooks[0] : rooks[rooks.length - 1]; b[k] = b[r] = ''; b[row + (long ? 2 : 6)] = w ? 'K' : 'k'; b[row + (long ? 3 : 5)] = R; return next(k, row + (long ? 2 : 6), p.castle.replace(mine, ''));
  }
  const drop = /^([PNBRQ]?)@([a-h][1-8])$/.exec(s); if (drop) { const t = sq(drop[2]); b[t] = w ? drop[1] || 'P' : (drop[1] || 'P').toLowerCase(); return next(-1, t, p.castle); }
  const m = /^([KQRBNP]?)([a-h]?)([1-8]?)[x:-]?([a-h][1-8])(?:=?\/?\(?([QRBNKqrbnk])\)?)?(?:e\.?p\.?)?$/.exec(/^[a-h][1-8][a-h][1-8][qrbn]$/.test(s) ? s.slice(0, 4) + '=' + s[4].toUpperCase() : s); if (!m) return null;
  const long = m[2] && m[3], kind = /^[KQRBNP]$/.test(m[1]) ? m[1] : '', to = sq(m[4]), cap = !!b[to]; if (cap && side(b[to]) === w) return null;
  const file = m[2] ? m[2].toLowerCase().charCodeAt(0) - 97 : -1, rank = m[3] ? 8 - +m[3] : -1, ok: number[] = [];
  for (let i = 0; i < 64; i++) {
    const q = b[i]; if (!q || side(q) !== w || (file >= 0 && (i & 7) !== file) || (rank >= 0 && i >> 3 !== rank)) continue; const t = q.toUpperCase(); if (kind ? t !== kind : !long && t !== 'P') continue;
    if (t === 'P') { const d = w ? -8 : 8, st = i + d === to || (i + 2 * d === to && !b[i + d] && i >> 3 === (w ? 6 : 1)); if (!(st && !cap) && !(hits(b, i, to) && (cap || to === p.ep))) continue; } else if (!hits(b, i, to)) continue;
    const c = b.slice(); if (t === 'P' && to === p.ep && !cap && (i & 7) !== (to & 7)) c[to + (w ? 8 : -8)] = ''; c[to] = q; c[i] = ''; if (free || safe(c, w)) ok.push(i);
  }
  if (!ok.length && long && /k/i.test(b[file + rank * 8] ?? '') && Math.abs(file - (to & 7)) === 2) return move(p, (to & 7) > file ? 'O-O' : 'O-O-O', free); if (ok.length !== 1) return null;
  const f = ok[0], q = b[f], pawn = q.toUpperCase() === 'P'; if (pawn && to === p.ep && !cap) b[to + (w ? 8 : -8)] = ''; b[to] = pawn && (to < 8 || to > 55) ? (w ? (m[5] ?? 'Q').toUpperCase() : (m[5] ?? 'q').toLowerCase()) : q; b[f] = '';
  return next(f, to, q.toUpperCase() === 'K' ? p.castle.replace(mine, '') : p.castle, pawn && Math.abs(to - f) === 16 ? (to + f) / 2 : -1);
}

const TINT: Record<string, string> = { G: '#5c9b3c', R: '#c8402f', Y: '#e0a21a', B: '#3b7fc4', O: '#e07a1a', C: '#2fa6a6' };
export function board(b: string[], o: { last?: number[]; check?: number; marks?: string; flip?: boolean; bare?: boolean } = {}): string {
  const at = (i: number) => { const x = i & 7, y = i >> 3; return o.flip ? [7 - x, 7 - y] : [x, y]; }, used = [...new Set(b.filter(Boolean))]; let s = `<defs>${used.map(p => `<g id="c${p}">${PIECES[p]}</g>`).join('')}<clipPath id="cr"><rect width="360" height="360" rx="5"/></clipPath><radialGradient id="ck"><stop offset="0" stop-color="#e5241c"/><stop offset=".55" stop-color="#d0281f" stop-opacity=".65"/><stop offset="1" stop-color="#d0281f" stop-opacity="0"/></radialGradient></defs><g clip-path="url(#cr)"><rect width="360" height="360" fill="#eedfc6"/><path fill="#b48a63" d="`;
  for (let i = 0; i < 64; i++) if (((i & 7) + (i >> 3)) & 1) s += `M${(i & 7) * 45} ${(i >> 3) * 45}h45v45h-45z`; s += '"/>';
  for (const l of o.last ?? []) if (l >= 0) { const [x, y] = at(l); s += `<rect x="${x * 45}" y="${y * 45}" width="45" height="45" fill="#f5d327" fill-opacity=".48"/>`; }
  for (const m of o.marks?.matchAll(/\[%csl ([^\]]*)\]/g) ?? []) for (const c of m[1].split(',')) { const k = /^\s*([A-Z])([a-h][1-8])/.exec(c); if (k) { const [x, y] = at(sq(k[2])); s += `<circle cx="${x * 45 + 22.5}" cy="${y * 45 + 22.5}" r="20.6" fill="none" stroke="${TINT[k[1]] ?? TINT.G}" stroke-width="2.8" stroke-opacity=".85"/>`; } }
  if (o.check !== undefined && o.check >= 0) { const [x, y] = at(o.check); s += `<circle cx="${x * 45 + 22.5}" cy="${y * 45 + 22.5}" r="24" fill="url(#ck)"/>`; }
  for (let i = 0; i < 8; i++) s += `<g font-family="Helvetica,Arial,sans-serif" font-size="8.4" font-weight="700"><text x="2.6" y="${i * 45 + 9.6}" fill="${i & 1 ? '#eedfc6' : '#a67c55'}">${o.flip ? i + 1 : 8 - i}</text><text x="${i * 45 + 42.4}" y="357.2" text-anchor="end" fill="${i & 1 ? '#a67c55' : '#eedfc6'}">${'abcdefgh'[o.flip ? 7 - i : i]}</text></g>`;
  b.forEach((p, i) => { if (p) { const [x, y] = at(i); s += `<use href="#c${p}" x="${x * 45}" y="${y * 45}"/>`; } });
  for (const m of o.marks?.matchAll(/\[%cal ([^\]]*)\]/g) ?? []) for (const c of m[1].split(',')) { const k = /^\s*([A-Z])([a-h][1-8])([a-h][1-8])/.exec(c); if (!k) continue; const [x, y] = at(sq(k[2])), [u, v] = at(sq(k[3])), d = Math.hypot(u - x, v - y) || 1, ex = (u - x) / d, ey = (v - y) / d, X = u * 45 + 22.5, Y = v * 45 + 22.5, t = TINT[k[1]] ?? TINT.G; s += `<path d="M${x * 45 + 22.5 + ex * 6} ${y * 45 + 22.5 + ey * 6}L${X - ex * 17} ${Y - ey * 17}" stroke="${t}" stroke-width="7" stroke-linecap="round" opacity=".78"/><path d="M${X} ${Y}L${X - ex * 18 - ey * 10} ${Y - ey * 18 + ex * 10}L${X - ex * 18 + ey * 10} ${Y - ey * 18 - ex * 10}z" fill="${t}" opacity=".85"/>`; }
  return s + '</g>';
}
export const draw = (p: Pos, o: Parameters<typeof board>[1] = {}) => { const k = p.b.indexOf(p.white ? 'K' : 'k'); return svg(360, 360, board(p.b, { ...o, check: k >= 0 && attacked(p.b, k, !p.white) ? k : -1 })); };

/** The tags and moves of one game; side lines are passed over. */
export function parse(t: string) {
  const tags: Record<string, string> = {}, moves: string[] = [], notes: string[] = []; let at = 0; const tag = /\s*\[\s*(\w+)\s+"((?:[^"\\\n]|\\.)*)"?[^\]\n]*\]/y; for (let m; (tag.lastIndex = at, m = tag.exec(t));) { tags[m[1]] ??= m[2].replace(/\\(.)/g, '$1'); at = tag.lastIndex; }
  let deep = 0, end = ''; const n = t.length; const note = (s: string) => { if (!deep && s.trim()) notes[moves.length] = ((notes[moves.length] ?? '') + ' ' + s.trim()).trim(); };
  while (at < n) {
    const c = t[at]; if (c <= ' ') { at++; continue; }
    if (c === '{') { const e = t.indexOf('}', at); note(t.slice(at + 1, e < 0 ? n : e)); at = e < 0 ? n : e + 1; continue; } if (c === ';' || (c === '%' && t[at - 1] === '\n')) { const e = t.indexOf('\n', at); if (c === ';') note(t.slice(at + 1, e < 0 ? n : e)); at = e < 0 ? n : e; continue; }
    if (c === '(') { deep++; at++; continue; } if (c === ')') { deep = Math.max(0, deep - 1); at++; continue; }
    let e = at; while (e < n && t[e] > ' ' && !'{}();'.includes(t[e])) e++; if (e === at) { at++; continue; } let w = t.slice(at, e); at = e; if (deep) continue;
    if (/^(1-0|0-1|1\/2-1\/2|\*|2-0|0-2|1-1|0-0)$/.test(w)) { end = w; break; } w = w.replace(/^\d+\.+/, ''); if (!w || /^\d+$|^\.+$/.test(w)) continue;
    if (w[0] === '$') { const g = ['', '!', '?', '!!', '??', '!?', '?!'][+w.slice(1)]; if (g && moves.length) moves[moves.length - 1] += g; continue; } if (/^[!?]+$/.test(w)) { if (moves.length) moves[moves.length - 1] += w; continue; } moves.push(w);
  }
  return { tags, moves, notes, end };
}
/** Where each game starts: the first tag after something that is not a tag. */
export function cut(t: string): [number, number][] {
  const at: number[] = []; let inTags = false, p = 0, open = false; while (p < t.length) { let e = t.indexOf('\n', p); if (e < 0) e = t.length; let i = p; while (i < e && t.charCodeAt(i) <= 32) i++; if (i < e) { const tag = !open && t[i] === '[' && /[A-Za-z]/.test(t[i + 1] ?? '') && t[i + 1] !== '%'; if (tag && !inTags) at.push(p); if (!tag) { const a = t.lastIndexOf('{', e - 1), z = t.lastIndexOf('}', e - 1); if (a >= p || z >= p) open = a > z; if (!at.length) at.push(p); } inTags = tag; } p = e + 1; }
  return at.map((a, i) => [a, at[i + 1] ?? t.length]);
}
const END: Record<string, string> = { '1-0': 'White won', '0-1': 'Black won', '1/2-1/2': 'Draw' };
const human = (s: string) => /^[^,]+, ?[^,]+$/.test(s) ? s.replace(/^([^,]+), ?(.+)$/, '$2 $1') : s;
export function record(t: string): Record_ {
  const { tags: g, moves, notes, end } = parse(t); const v = g.Variant ?? ''; if (/xiangqi|shogi|janggi|makruk|chinese/i.test(v + (g.Game ?? ''))) throw new Error('Another kind of chess');
  const line: Move[] = []; let p = fen(g.FEN || START), bad = false; for (const m of moves) { const r = move(p, m, /anti|giveaway|suicide|losers/i.test(v)); if (!r) { bad = true; break; } line.push(r); p = r.pos; } if (!line.length && moves.length) throw new Error('These are not chess moves');
  const first = fen(g.FEN || START), who = (c: string) => { const n = g[c]; return n && n !== '?' ? human(n) : c; }, elo = (c: string) => { const e = g[c + 'Elo']; return +e ? e : undefined; }, ev = [g.Event, g.Round && !/^[?-]$/.test(g.Round) && 'round ' + g.Round].filter(x => x && x !== '?').join(', '), cut = clip, res = end && end !== '*' ? end : g.Result ?? '';
  return {
    players: [{ name: who('White'), note: elo('White'), color: '#fff' }, { name: who('Black'), note: elo('Black'), color: '#22211f' }], meta: [cut(ev, 90), [g.Site && !/^(\?|https?:)/.test(g.Site) ? g.Site : '', date(g.Date ?? g.UTCDate)].filter(Boolean).join(', '), g.Opening && g.Opening !== '?' ? g.Opening : g.ECO && g.ECO !== '?' ? `Opening ${g.ECO}` : ''].filter(Boolean), result: bad ? `The record breaks off after move ${Math.ceil(line.length / 2)}` : END[res],
    moves: moves.slice(0, line.length), per: 2, first: first.n, skip: !first.white, shot: i => draw(i ? line[i - 1].pos : first, { last: i ? [line[i - 1].from, line[i - 1].to] : [], marks: notes[i] }), comment: i => notes[i]?.replace(/\[%[^\]]*\]/g, '').replace(/\$\d+/g, ''),
  };
}
export function pgn(text: string): Opened {
  const at = cut(text), get = (i: number) => record(text.slice(...at[i])); let ok = -1; for (let i = 0; i < Math.min(at.length, 5) && ok < 0; i++) try { get(i); ok = i; } catch (e) { if (i === Math.min(at.length, 5) - 1) throw e; }
  return games(at.length, i => { try { return get(i); } catch { const { tags: g } = parse(text.slice(...at[i])); return { players: [{ name: g.White ?? 'White' }, { name: g.Black ?? 'Black' }], result: 'This game cannot be followed', moves: [], per: 2, shot: () => svg(360, 360, board(Array(64).fill(''))) }; } }, {}, source(text));
}

/** Several diagrams a leaf, as in a problem book. */
export function diagrams(n: number, one: (i: number) => { svg: string; title?: string; note?: string }, facts: Opened['facts'], also?: Opened['also'], cols = 4, rows = 2): Opened {
  const per = cols * rows, cw = (W - 80 - (cols - 1) * 32) / cols, page = (k: number): Page => { let h = '<style>.gd{position:absolute;inset:0;background:#fbfaf8;color:#1d1c1a}.gd figure{position:absolute;margin:0}.gd svg{width:100%;display:block}.gd figcaption{font:600 14px/1.35 var(--sans);margin-top:9px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.gd figcaption span{display:block;font-weight:450;color:#77756f;font-size:13px;overflow:hidden;text-overflow:ellipsis}</style><div class="gd">'; const rh = (H - 56) / rows, s = Math.min(cw, rh - 62); for (let j = 0; j < per && k * per + j < n; j++) { const d = one(k * per + j); h += `<figure style="left:${40 + (j % cols) * (cw + 32) + (cw - s) / 2}px;top:${36 + Math.floor(j / cols) * rh}px;width:${s}px">${d.svg.replace(/id="c/g, `id="d${j}c`).replace(/#c([a-zA-Z]+)/g, `#d${j}c$1`)}<figcaption>${esc(d.title ?? '')}<span>${esc(d.note ?? '')}</span></figcaption></figure>`; } return { w: W, h: H, html: h + '</div>' }; };
  return { view: { kind: 'pages', count: Math.ceil(n / per), size: [W, H] }, page, facts, also };
}
export function epd(text: string): Opened {
  const l = text.split(/\r?\n/).map(s => s.trim()).filter(s => /^[prnbqkPRNBQK1-8]+(\/[prnbqkPRNBQK1-8~]+){7}/.test(s)); if (!l.length) throw new Error('Not a chess position');
  const op = (s: string, k: string) => new RegExp(`\\b${k}\\s+("[^"]*"|[^;]*);?`).exec(s)?.[1].replace(/"/g, ''), one = (s: string) => { const p = fen(s), bm = op(s, 'bm'), am = op(s, 'am'), dm = op(s, 'dm'); return { p, title: op(s, 'id') ?? '', note: `${p.white ? 'White' : 'Black'} to move${bm ? `, best ${bm}` : am ? `, avoid ${am}` : ''}${dm ? `, mate in ${dm}` : ''}` }; };
  if (l.length === 1) { const { p, title, note } = one(l[0]); return games(1, () => ({ players: [{ name: note.split(',')[0], color: p.white ? '#fff' : '#22211f' }], meta: [title, note.includes(',') ? note.slice(note.indexOf(',') + 2) : '', p.n > 1 ? `Move ${p.n}` : ''], moves: [], per: 2, shot: () => draw(p, { last: p.ep >= 0 ? [p.ep] : [] }) }), { 'To move': p.white ? 'White' : 'Black' }, source(text)); }
  for (const s of l.slice(0, 8)) fen(s);
  return diagrams(l.length, i => { try { const d = one(l[i]); return { svg: draw(d.p), title: d.title || `${i + 1}`, note: d.note }; } catch { return { svg: svg(360, 360, board(Array(64).fill(''))), title: `${i + 1}`, note: 'Not a position' }; } }, { Positions: l.length }, source(text));
}
