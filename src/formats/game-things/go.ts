import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { clip, date, games, source, svg, type Record_ } from './stage.ts';

type Props = Record<string, string[]>;
interface Step { color: 0 | 1 | 2; x: number; y: number; set?: [number, number, number][]; note?: string; marks?: Props; turn?: number }   // 1 black, 2 white; x < 0: a pass
interface Game { size: [number, number]; kind: number; steps: Step[]; black: string; white: string; br?: string; wr?: string; meta: string[]; result?: string }
const LET = 'ABCDEFGHJKLMNOPQRSTUVWXYZ', NUM = (n: number) => n < 25 ? LET[n] : 'A' + LET[n - 25];

/* SGF: a tree of nodes. The main line is the first branch all the way down. */
export function sgf(b: Bytes): Props[][] {
  let t = decodeText(b); const ca = /CA\s*\[\s*([\w.-]+)\s*\]/i.exec(new TextDecoder('latin1').decode(b.subarray(0, 3000)))?.[1]; let ok = true; try { new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { ok = false; } if (ca && !/utf-?8/i.test(ca) && !ok) try { t = new TextDecoder({ gb2312: 'gb18030', gb: 'gb18030' }[ca.toLowerCase()] ?? ca).decode(b); } catch { /* an encoding nobody knows */ } else if (!ca && !ok) t = guess(b);
  const out: Props[][] = []; let i = t.search(/\(\s*(;|[A-Z]{1,2}\s*\[)/); if (i < 0) throw new Error('No game in this file'); const n = t.length; let line: Props[] | null = null, depth = 0, dead = 0, node: Props | null = null;
  const closed: boolean[] = [];   // for each open bracket: has a branch below it been read already?
  for (; i < n; i++) {
    const c = t[i];
    if (c === '(') { if (!depth) { line = []; out.push(line); dead = 0; } else if (closed[depth]) dead++; else if (dead) dead++; depth++; closed[depth] = false; if (depth === 1 && line && /^\(\s*[A-Z]/.test(t.slice(i, i + 40))) line.push(node = {}); }
    else if (c === ')') { if (dead) dead--; depth--; if (depth < 0) { depth = 0; continue; } closed[depth] = true; node = null; }
    else if (c === ';') { node = {}; if (!dead && line && depth) line.push(node); }
    else if (/[A-Za-z]/.test(c)) {
      let e = i; while (e < n && /[A-Za-z]/.test(t[e])) e++; const key = t.slice(i, e).replace(/[a-z]/g, ''), v: string[] = []; i = e;
      for (;;) { while (i < n && t.charCodeAt(i) <= 32) i++; if (t[i] !== '[') break; let k = i + 1; while (k < n && t[k] !== ']') k += t[k] === '\\' ? 2 : 1; v.push(t.slice(i + 1, k).replace(/\\\r?\n/g, '').replace(/\\([\s\S])/g, '$1')); i = k + 1; } i--; if (node && v.length) node[key] = [...node[key] ?? [], ...v];
    }
  }
  return out.filter(l => l.length);
}
const guess = (b: Bytes) => { let best = decodeText(b), top = -1; for (const e of ['gb18030', 'shift_jis', 'euc-kr', 'big5']) try { const s = new TextDecoder(e, { fatal: true }).decode(b), k = (s.match(/[\u3040-\u30ff\uac00-\ud7a3]/g)?.length ?? 0) * 2 + (s.match(/[的国圍围棋段九黑白先中年月日戰战賽赛名人本因坊]/g)?.length ?? 0); if (k > top) { top = k; best = s; } } catch { /* not that one */ } return best; };

const xy = (v: string, h: number): [number, number] | null => { const m = /^([A-Za-z])(\d+)$/.exec(v); if (m) return [LET.indexOf(m[1].toUpperCase()), h - +m[2]]; if (!/^[a-zA-Z]{2}$/.test(v)) return null; const k = (c: string) => c < 'a' ? c.charCodeAt(0) - 65 + 26 : c.charCodeAt(0) - 97; return [k(v[0]), k(v[1])]; };
const many = (v: string[], w: number, h: number) => v.flatMap(s => { const [a, z] = s.split(':'), p = xy(a, h), q = z ? xy(z, h) : p; if (!p || !q) return []; const o: [number, number][] = []; for (let x = p[0]; x <= q[0] && x < w; x++) for (let y = p[1]; y <= q[1] && y < h; y++) o.push([x, y]); return o; });
function fromSgf(l: Props[]): Game {
  const r: Props = Object.assign({}, ...l.slice(0, 3).reverse()), g = (k: string) => r[k]?.[0]?.trim() ?? '', kind = +g('GM') || 1, sz = (g('SZ') || { 2: '8', 4: '15', 11: '11' }[kind] || '19').split(':'), w = Math.min(52, Math.max(2, +sz[0] || 19)), h = Math.min(52, Math.max(2, +(sz[1] ?? sz[0]) || 19)); if (![1, 2, 4, 11].includes(kind)) throw new Error('A game this reader does not know');
  const steps: Step[] = []; for (const n of l) {
    const set = [...many(n.AB ?? [], w, h).map(p => [...p, 1]), ...many(n.AW ?? [], w, h).map(p => [...p, 2]), ...many(n.AE ?? [], w, h).map(p => [...p, 0])] as [number, number, number][], note = [n.N?.[0], n.C?.[0]].filter(Boolean).join('\n'), marks = ['LB', 'TR', 'CR', 'SQ', 'MA', 'TB', 'TW'].some(k => n[k]) ? n : undefined, mv = (['B', 'W'] as const).filter(k => n[k]);
    if (!mv.length) { if (set.length || note || marks) steps.push({ color: 0, x: -1, y: -1, set, note, marks }); continue; }
    for (const k of mv) { const p = kind === 11 ? /^([a-z])(\d+)$/i.exec(n[k][0]) : null, q = p ? [p[1].toLowerCase().charCodeAt(0) - 97, +p[2] - 1] : xy(n[k][0], h); steps.push({ color: k === 'B' ? 1 : 2, x: q && q[0] < w && q[1] < h ? q[0] : -1, y: q ? q[1] : -1, set, note, marks }); }
  }
  const re = g('RE'), km = parseFloat(g('KM'));
  return { size: [w, h], kind, steps, black: g('PB') || 'Black', white: g('PW') || 'White', br: g('BR'), wr: g('WR'), meta: [[g('GN') !== g('EV') ? g('GN') : '', g('EV'), g('RO')].filter(Boolean).join(', '), [g('PC'), date(g('DT'))].filter(Boolean).join(', '), [+g('HA') ? `${g('HA')} stones handicap` : '', km ? `Komi ${km}` : ''].filter(Boolean).join(', ')], result: won(re) };
}
const won = (r: string) => { const m = /^([BW])\+\s*(.*)$/i.exec(r); if (!m) return /^(0|draw|jigo)$/i.test(r) ? 'Draw' : ''; const who = /b/i.test(m[1]) ? 'Black' : 'White', by = m[2].trim(); return /^r/i.test(by) ? `${who} won by resignation` : /^t/i.test(by) ? `${who} won on time` : +by ? `${who} won by ${+by} point${+by === 1 ? '' : 's'}` : `${who} won`; };

const key = (x: number, y: number) => x + y * 64;
/** Stones on the board after n steps, with the number each was played as. */
function play(g: Game, n: number) {
  const [w, h] = g.size, b = new Map<number, number>(), num = new Map<number, number>(); let count = 0; const near = (k: number) => { const x = k & 63, y = k >> 6, o: number[] = []; if (x) o.push(k - 1); if (x < w - 1) o.push(k + 1); if (y) o.push(k - 64); if (y < h - 1) o.push(k + 64); return o; };
  if (g.kind === 2) for (const [x, y, c] of [[3, 3, 2], [4, 4, 2], [3, 4, 1], [4, 3, 1]]) b.set(key(x, y), c);
  const group = (k: number) => { const c = b.get(k), seen = new Set([k]), q = [k]; let free = false; for (let p; (p = q.pop()) !== undefined;) for (const j of near(p)) { const d = b.get(j); if (!d) free = true; else if (d === c && !seen.has(j)) { seen.add(j); q.push(j); } } return free ? null : seen; };
  for (let i = 0; i < n && i < g.steps.length; i++) {
    const s = g.steps[i]; for (const [x, y, c] of s.set ?? []) { if (c) b.set(key(x, y), c); else b.delete(key(x, y)); num.delete(key(x, y)); } if (!s.color) continue; count++; if (s.x < 0) continue; const k = key(s.x, s.y); b.set(k, s.color); num.set(k, count);
    if (g.kind === 1) { for (const j of near(k)) if (b.has(j) && b.get(j) !== s.color) { const d = group(j); if (d) for (const q of d) { b.delete(q); num.delete(q); } } const own = group(k); if (own) for (const q of own) { b.delete(q); num.delete(q); } }
    if (g.kind === 2) for (let dx = -1; dx < 2; dx++) for (let dy = -1; dy < 2; dy++) { if (!dx && !dy) continue; const t: number[] = []; let x = s.x + dx, y = s.y + dy; while (x >= 0 && y >= 0 && x < w && y < h && b.get(key(x, y)) === 3 - s.color) { t.push(key(x, y)); x += dx; y += dy; } if (x >= 0 && y >= 0 && x < w && y < h && b.get(key(x, y)) === s.color) for (const q of t) b.set(q, s.color); }
  }
  return { b, num, count };
}
const DEFS = '<defs><radialGradient id="sb" cx=".36" cy=".3" r=".75"><stop offset="0" stop-color="#6b6c70"/><stop offset=".35" stop-color="#2f3033"/><stop offset="1" stop-color="#0c0c0d"/></radialGradient><radialGradient id="sw" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".6" stop-color="#f4f3ef"/><stop offset="1" stop-color="#cfccc4"/></radialGradient><linearGradient id="wood" x2=".25" y2="1"><stop offset="0" stop-color="#ecc583"/><stop offset="1" stop-color="#dfb06a"/></linearGradient></defs>';
const stone = (x: number, y: number, c: number, r = 19.2) => `<circle cx="${x + 1.2}" cy="${y + 2.2}" r="${r}" fill="#3a2508" fill-opacity=".28"/><circle cx="${x}" cy="${y}" r="${r}" fill="url(#${c === 1 ? 'sb' : 'sw'})"/>`;
const say = (x: number, y: number, t: string, c: number) => `<text x="${x}" y="${y}" dy=".35em" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-weight="600" font-size="${t.length > 2 ? 14.5 : t.length > 1 ? 18 : 21}" fill="${c === 1 ? '#fff' : '#17140f'}">${esc(t)}</text>`;
function draw(g: Game, n: number, whole: boolean): string {
  if (g.kind === 11) return hex(g, n); const [w, h] = g.size, { b, num, count } = play(g, n), last = g.steps[n - 1], U = 40, m = g.kind === 2 ? 46 : 52, reach = g.kind === 2 ? [w * U, h * U] : [(w - 1) * U, (h - 1) * U], W = reach[0] + 2 * m, H = reach[1] + 2 * m, S = Math.max(W, H), X = (x: number) => m + (x + (g.kind === 2 ? .5 : 0)) * U, Y = X;
  let s = `${DEFS}<g transform="translate(${(S - W) / 2} ${(S - H) / 2})"><rect width="${W}" height="${H}" rx="7" fill="${g.kind === 2 ? '#22643f' : 'url(#wood)'}"/>`; const ink = g.kind === 2 ? '#0f3a22' : '#6d4a1c';
  s += `<path fill="none" stroke="${ink}" stroke-width="1.15" d="`; const nx = g.kind === 2 ? w + 1 : w, ny = g.kind === 2 ? h + 1 : h; for (let x = 0; x < nx; x++) s += `M${m + x * U} ${m}V${m + reach[1]}`; for (let y = 0; y < ny; y++) s += `M${m} ${m + y * U}H${m + reach[0]}`; s += '"/>';
  if (g.kind !== 2 && w === h && w > 6 && w & 1) { const a = w > 11 ? 3 : 2, mid = (w - 1) / 2, on = g.kind === 4 && w === 15 ? [[3, 3], [11, 3], [3, 11], [11, 11], [7, 7]] : [a, mid, w - 1 - a].flatMap((x, i) => [a, mid, w - 1 - a].flatMap((y, j) => (w > 13 || (i !== 1) === (j !== 1)) ? [[x, y]] : [])); for (const [x, y] of on) s += `<circle cx="${X(x)}" cy="${Y(y)}" r="3.6" fill="${ink}"/>`; }
  s += `<g font-family="Helvetica,Arial,sans-serif" font-size="13" fill="${g.kind === 2 ? '#a9cdb6' : '#84602c'}" text-anchor="middle">`; for (let x = 0; x < w; x++) for (const y of [15, H - 15]) s += `<text x="${X(x)}" y="${y}" dy=".35em">${g.kind === 2 ? 'abcdefghijklmnop'[x] : NUM(x)}</text>`; for (let y = 0; y < h; y++) for (const x of [15, W - 15]) s += `<text x="${x}" y="${Y(y)}" dy=".35em">${g.kind === 2 ? y + 1 : h - y}</text>`; s += '</g>';
  const lab = new Map<number, string>(), marks = last?.marks; if (marks) for (const l of marks.LB ?? []) { const [p, t] = l.split(/:(.*)/s), q = xy(p, h); if (q && t) lab.set(key(...q), clip(t, 3)); }
  const nums = whole && !lab.size && count > 0 && count < 1000 && g.kind !== 2;
  for (const [k, c] of b) { const x = X(k & 63), y = Y(k >> 6), t = lab.get(k) ?? (nums ? num.get(k) : undefined); s += stone(x, y, c, g.kind === 2 ? 17 : 19.2); if (t !== undefined) s += say(x, y, String(t), c); }
  for (const [k, t] of lab) if (!b.has(k)) { const x = X(k & 63), y = Y(k >> 6); s += `<circle cx="${x}" cy="${y}" r="13" fill="#e5bb77"/>${say(x, y, t, 2)}`; }
  if (last && last.x >= 0 && last.color && !(nums && !marks) && !lab.has(key(last.x, last.y))) s += `<circle cx="${X(last.x)}" cy="${Y(last.y)}" r="8.4" fill="none" stroke="${b.get(key(last.x, last.y)) === 1 ? '#fff' : '#17140f'}" stroke-width="2.4"/>`;
  if (marks) for (const [k, d] of [['TR', 'M0-11L10 7H-10z'], ['SQ', 'M-8-8H8V8H-8z'], ['MA', 'M-7-7L7 7M7-7L-7 7'], ['CR', 'M-9 0A9 9 0 1 1 9 0A9 9 0 1 1-9 0z']] as const) for (const [x, y] of many(marks[k] ?? [], w, h)) s += `<path transform="translate(${X(x)} ${Y(y)})" d="${d}" fill="none" stroke="${b.get(key(x, y)) === 1 ? '#fff' : '#17140f'}" stroke-width="2.4"/>`;
  if (marks) for (const [k, c] of [['TB', '#17140f'], ['TW', '#fff']] as const) for (const [x, y] of many(marks[k] ?? [], w, h)) s += `<rect x="${X(x) - 6}" y="${Y(y) - 6}" width="12" height="12" rx="1.5" fill="${c}"/>`;
  return svg(S, S, s + '</g>');
}
function hex(g: Game, n: number): string {
  const [w, h] = g.size, R = 20, dx = R * Math.sqrt(3), dy = R * 1.5, W = dx * (w + (h - 1) / 2) + 70, H = dy * (h - 1) + 2 * R + 70, S = Math.max(W, H), c = (x: number, y: number) => [35 + dx / 2 + x * dx + y * dx / 2, 35 + R + y * dy], b = new Map<number, number>(); let last = -1; for (const s of g.steps.slice(0, n)) { for (const [x, y, k] of s.set ?? []) b.set(key(x, y), k); if (s.color && s.x >= 0) b.set(last = key(s.x, s.y), s.color); }
  const pt = (x: number, y: number, i: number, r = R) => { const [a, q] = c(x, y), t = Math.PI / 6 + i * Math.PI / 3; return `${(a + r * Math.cos(t)).toFixed(1)} ${(q + r * Math.sin(t)).toFixed(1)}`; }; let s = DEFS + `<g transform="translate(${(S - W) / 2} ${(S - H) / 2})">`, top = 'M', bot = 'M', left = 'M', right = 'M';
  for (let x = 0; x < w; x++) { top += `${x ? 'L' : ''}${pt(x, 0, 3)}L${pt(x, 0, 4)}L${pt(x, 0, 5)}`; bot += `${x ? 'L' : ''}${pt(x, h - 1, 2)}L${pt(x, h - 1, 1)}L${pt(x, h - 1, 0)}`; } for (let y = 0; y < h; y++) { left += `${y ? 'L' : ''}${pt(0, y, 3)}L${pt(0, y, 2)}L${pt(0, y, 1)}`; right += `${y ? 'L' : ''}${pt(w - 1, y, 5)}L${pt(w - 1, y, 0)}`; }
  s += `<g fill="none" stroke-width="13" stroke-linejoin="round" stroke-linecap="round"><path d="${left}${right}" stroke="#d8d4ca"/><path d="${top}${bot}" stroke="#262628"/></g>`; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) s += `<path d="M${[0, 1, 2, 3, 4, 5].map(i => pt(x, y, i)).join('L')}z" fill="${(x + 2 * y) % 3 === 0 ? '#efc98a' : (x + 2 * y) % 3 === 1 ? '#e8bd79' : '#e2b36b'}" stroke="#a87b3b" stroke-width="1"/>`;
  for (const [k, v] of b) if (v) { const [x, y] = c(k & 63, k >> 6); s += stone(x, y, v, 14.5); if (k === last) s += `<circle cx="${x}" cy="${y}" r="5" fill="${v === 1 ? '#fff' : '#17140f'}"/>`; }
  s += '<g font-family="Helvetica,Arial,sans-serif" font-size="12" fill="#77756f" text-anchor="middle">'; for (let x = 0; x < w; x++) { const [a, q] = c(x, 0); s += `<text x="${a - 6}" y="${q - R - 14}">${String.fromCharCode(97 + x)}</text>`; } for (let y = 0; y < h; y++) { const [a, q] = c(0, y); s += `<text x="${a - 34}" y="${q + 4}">${y + 1}</text>`; } return svg(S, S, s + '</g></g>');
}
function record(g: Game): Record_ {
  const [, h] = g.size, name = (s: Step) => s.color ? s.x < 0 ? 'pass' : g.kind === 2 || g.kind === 11 ? 'abcdefghijklmnopqrstuvwxyz'[s.x] + (s.y + 1) : NUM(s.x) + (h - s.y) : '·'; let score = g.result; if (g.kind === 2 && !score) { let a = 0, z = 0; for (const c of play(g, 1e9).b.values()) c === 1 ? a++ : z++; score = `${a} to ${z}`; }
  // Notes and set-up stones before the first move belong to the opening position.
  const st = g.steps; let from = 0; while (from < st.length && !st[from].color) from++; const lead = from ? st.slice(0, from) : [], line = st.slice(from);
  return { players: [{ name: g.black, note: g.br, color: '#22211f' }, { name: g.white, note: g.wr, color: '#fff' }], meta: g.meta.filter(Boolean), result: score, moves: line.map(name), per: 1, shot: (i, whole) => draw(g, from + i, whole), comment: i => i ? line[i - 1].note : lead.map(s => s.note).filter(Boolean).join(' ') };
}
const show = (g: Game[], text?: string): Opened => { const f = g[0]; return games(g.length, i => record(g[i]), { Board: `${f.size[0]} × ${f.size[1]}` }, text === undefined ? undefined : source(text)); };

function gib(b: Bytes): Game {
  const raw = new TextDecoder('latin1').decode(b); let t: string; try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { t = new TextDecoder(/GIBOKIND=Korea/.test(raw) ? 'euc-kr' : /GIBOKIND=(China|Global)/.test(raw) ? 'gb18030' : 'euc-kr').decode(b); }
  const tag = (k: string) => new RegExp(`\\\\\\[${k}=(.*?)\\\\\\]`).exec(t)?.[1].trim() ?? '', who = (k: string): [string, string] => { const m = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(tag(k)); return m ? [m[1], m[2]] : [tag(k), '']; }, info = tag('GAMEINFOMAIN'), grlt = +(/GRLT:(\d+)/.exec(info)?.[1] ?? 255), z = +(/ZIPSU:(\d+)/.exec(info)?.[1] ?? 0) / 10, steps: Step[] = [];
  const ha = +(/^INI\s+\d+\s+\d+\s+(\d+)/m.exec(t)?.[1] ?? 0); if (ha > 1 && ha < 10) steps.push({ color: 0, x: -1, y: -1, set: handicap(ha, true) }); for (const m of t.matchAll(/^\s*STO\s+\d+\s+\d+\s+([12])\s+(\d+)\s+(\d+)/gm)) if (+m[2] < 19 && +m[3] < 19) steps.push({ color: +m[1] as 1 | 2, x: +m[2], y: +m[3] }); if (!steps.length) throw new Error('No game in this file');
  const [pb, br] = who('GAMEBLACKNAME'), [pw, wr] = who('GAMEWHITENAME'), d = /(\d{4})\D+(\d+)\D+(\d+)/.exec(tag('GAMEDATE'));
  return { size: [19, 19], kind: 1, steps, black: pb || 'Black', white: pw || 'White', br, wr, meta: [tag('GAMEPLACE'), d ? date(`${d[1]}-${d[2]}-${d[3]}`) : '', ha > 1 ? `${ha} stones handicap` : ''], result: ({ 0: `Black won by ${z}`, 1: `White won by ${z}`, 3: 'Black won by resignation', 4: 'White won by resignation', 7: 'Black won on time', 8: 'White won on time' } as Record<number, string>)[grlt] };
}
const handicap = (n: number, tygem = false): [number, number, number][] => { const p = [[15, 3], [3, 15], ...(tygem ? [[3, 3], [15, 15]] : [[15, 15], [3, 3]]), [3, 9], [15, 9], [9, 3], [9, 15]].slice(0, n < 6 ? Math.min(n, 4) : n & 1 ? n - 1 : n); if (n === 5 || n === 7 || n === 9) p.push([9, 9]); return p.map(([x, y]) => [x, y, 1]); };
function ngf(b: Bytes): Game {
  let l = guess(b).split(/\r?\n/); if (/^GI/.test(l[0])) { const h = l.filter(s => s.startsWith('GI')).map(s => s.slice(2)); l = [h[0], h[6], h[1], h[2], '', h[7], '', h[9], h[5], '', '', '', ...l.filter(s => s.startsWith('PM'))]; } const size = +l[1], ha = +l[5] || 0, who = (s = ''): [string, string] => { const m = /^(.*?)\s+(\S+)\s*$/.exec(s.trim()); return m ? [m[1], m[2].replace('*', '')] : [s.trim(), '']; }; if (!(size > 4 && size < 26)) throw new Error('No game in this file'); const steps: Step[] = [], [pw, wr] = who(l[2]), [pb, br] = who(l[3]); if (ha > 1 && ha < 10 && size === 19) steps.push({ color: 0, x: -1, y: -1, set: handicap(ha) });
  for (const s of l.slice(11)) { const m = /^PM..([BW])(.)(.)/.exec(s); if (m) { const x = m[2].charCodeAt(0) - 66, y = m[3].charCodeAt(0) - 66, on = x >= 0 && y >= 0 && x < size && y < size; steps.push({ color: m[1] === 'B' ? 1 : 2, x: on ? x : -1, y: on ? y : -1 }); } } if (!steps.length) throw new Error('No game in this file');
  const d = /(\d{4})-?(\d\d?)-?(\d\d?)/.exec(l[8] ?? ''), km = +l[7]; return { size: [size, size], kind: 1, steps, black: pb, white: pw, br, wr, meta: [l[0], d ? date(`${d[1]}-${d[2]}-${d[3]}`) : '', [ha > 1 ? `${ha} stones handicap` : '', km ? `Komi ${km + .5}` : ''].filter(Boolean).join(', ')], result: /[A-Za-z]/.test(l[10] ?? '') ? l[10].replace(/\s+/g, ' ').replace(/!$/, '').replace('by resign', 'by resignation').replace('wins', 'won') : '' };
}
function ugf(b: Bytes): Game {
  const head = new TextDecoder('latin1').decode(b.subarray(0, 400)), t = new TextDecoder({ SJIS: 'shift_jis', GB: 'gb18030', KSC: 'euc-kr', BIG5: 'big5' }[/Lang=(\w+)/.exec(head)?.[1] ?? ''] ?? 'utf-8').decode(b), h = (k: string) => new RegExp(`^${k}=(.*)$`, 'm').exec(t)?.[1].trim() ?? '', size = +h('Size') || 19, steps: Step[] = [], set: [number, number, number][] = [], by = new Map<number, Step>(), igs = !/CoordinateType=JPN/.test(t);
  for (const m of t.slice(t.search(/^\[Data\]/m)).matchAll(/^([A-Z?])([A-Z?]),([BW])\d*,(\d+),/gm)) { const x = m[1].charCodeAt(0) - 65, k = m[2].charCodeAt(0) - 65, y = igs ? size - 1 - k : k, c = m[3] === 'B' ? 1 : 2, on = x >= 0 && x < size && y >= 0 && y < size; if (+m[4] === 0) { if (on) set.push([x, y, c]); } else { const s: Step = { color: c, x: on ? x : -1, y: on ? y : -1 }; by.set(+m[4], s); steps.push(s); } } if (!steps.length && !set.length) throw new Error('No game in this file'); if (set.length) steps.unshift({ color: 0, x: -1, y: -1, set });
  for (const m of t.matchAll(/^\.Comment,(\d+)[^\n]*\n([\s\S]*?)(?=^\.|^\[|(?![\s\S]))/gm)) { const s = by.get(+m[1] - 1); if (s) s.note = m[2].trim(); } const [pb, br] = h('PlayerB').split(','), [pw, wr] = h('PlayerW').split(','), [who, by_] = h('Winner').split(','), [ha, km] = h('Hdcp').split(',');
  return { size: [size, size], kind: 1, steps, black: pb || 'Black', white: pw || 'White', br, wr, meta: [h('Title').replace(/,/g, ' ').trim(), date(h('Date').split(',')[0]), [+ha > 1 ? `${ha} stones handicap` : '', +km ? `Komi ${Math.abs(+km)}` : ''].filter(Boolean).join(', ')], result: won(`${who}+${by_ ?? ''}`) };
}
function psq(t: string): Game {
  const m = /^\s*Piskvorky\s+(\d+)\s*x\s*(\d+)/i.exec(t); if (!m) throw new Error('No game in this file'); const w = Math.min(52, +m[1]), h = Math.min(52, +m[2]), steps: Step[] = []; const l = t.split(/\r?\n/); let i = 1; for (; i < l.length; i++) { const p = /^(\d+),(\d+),(-?\d+)\s*$/.exec(l[i]); if (!p) break; if (+p[1] >= 1 && +p[1] <= w && +p[2] >= 1 && +p[2] <= h) steps.push({ color: steps.length & 1 ? 2 : 1, x: +p[1] - 1, y: +p[2] - 1 }); } if (!steps.length) throw new Error('No game in this file');
  const n = (s = '') => s.replace(/^.*[\\/]/, '').replace(/\.(exe|zip)$/i, '').replace(/^pbrain-/, '').trim(); return { size: [w, h], kind: 4, steps, black: n(l[i]) || 'Black', white: n(l[i + 1]) || 'White', meta: ['Five in a row'], result: '' };
}
/** Renju International Federation: one XML with players, rules, tournaments and games. */
function rif(t: string): Opened {
  const x = Xml.parse(t), by = (k: string) => new Map(x.all(k).filter(p => p.attr.id).map(p => [p.attr.id, p])), pl = by('player'), tn = by('tournament'), gs = x.all('game').filter(g => g.one('move')); if (!gs.length) throw new Error('No game in this file'); const nm = (id: string) => { const p = pl.get(id); return p ? [p.attr.name, p.attr.surname].filter(Boolean).join(' ') : ''; };
  return games(gs.length, i => { const g = gs[i], steps: Step[] = [...(g.one('move')!.text).matchAll(/([a-o])(1[0-5]|[1-9])(?!\d)/gi)].map((m, k) => ({ color: k & 1 ? 2 : 1, x: m[1].toLowerCase().charCodeAt(0) - 97, y: 15 - +m[2] })), r = g.attr.bresult; return record({ size: [15, 15], kind: 4, steps, black: nm(g.attr.black) || 'Black', white: nm(g.attr.white) || 'White', meta: [tn.get(g.attr.tournament)?.attr.name ?? '', g.attr.round ? `Round ${g.attr.round}` : '', tn.get(g.attr.tournament)?.attr.year ?? ''], result: r === '1' ? 'Black won' : r === '0' ? 'White won' : r === '0.5' ? 'Draw' : '' }); }, { Players: pl.size, Tournaments: tn.size });
}
/** The yearly game bases of the French Othello federation. Names live in two files beside them. */
async function wthor(b: Bytes, sibling: (n: string) => Promise<Bytes | null>): Promise<Opened> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = v.getUint32(4, true), year = v.getUint16(10, true); if ((b[12] !== 0 && b[12] !== 8) || !n || 16 + n * 68 > b.length || b.length > 16 + n * 68 + 4096 || !(year > 1970 && year < 2100)) throw new Error('No games in this file');
  const table = async (f: string, w: number) => { const s = await sibling(f) ?? await sibling(f.toLowerCase()); return (i: number) => s && 16 + (i + 1) * w <= s.length ? new TextDecoder('latin1').decode(s.subarray(16 + i * w, 16 + (i + 1) * w)).split('\0')[0].trim() : ''; }, who = await table('WTHOR.JOU', 20), where = await table('WTHOR.TRN', 26);
  return games(n, i => { const p = 16 + i * 68, steps: Step[] = []; const g: Game = { size: [8, 8], kind: 2, steps, black: who(v.getUint16(p + 2, true)) || 'Black', white: who(v.getUint16(p + 4, true)) || 'White', meta: [[where(v.getUint16(p, true)), String(year)].filter(Boolean).join(', ')] }; for (let k = 0; k < 60; k++) { const m = b[p + 8 + k]; if (!m) break; const x = m % 10 - 1, y = Math.floor(m / 10) - 1; if (x < 0 || x > 7 || y < 0 || y > 7) break; steps.push({ color: turn(g), x, y }); } g.result = `${b[p + 6]} to ${64 - b[p + 6]}`; return record(g); }, { Year: year });
}
/** Othello has no turn in its records: a side that cannot move is passed over. */
function turn(g: Game): 1 | 2 { const c = g.steps.length ? (3 - g.steps[g.steps.length - 1].color) as 1 | 2 : 1; return can(g, c) ? c : (3 - c) as 1 | 2; }
function can(g: Game, c: number) { const { b } = play(g, g.steps.length); for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) { if (b.has(key(x, y))) continue; for (let dx = -1; dx < 2; dx++) for (let dy = -1; dy < 2; dy++) { if (!dx && !dy) continue; let i = x + dx, j = y + dy, n = 0; while (i >= 0 && j >= 0 && i < 8 && j < 8 && b.get(key(i, j)) === 3 - c) { i += dx; j += dy; n++; } if (n && i >= 0 && j >= 0 && i < 8 && j < 8 && b.get(key(i, j)) === c) return true; } } return false; }
/** Generic Game Format, as the Othello servers write it. */
function ggf(t: string): Opened {
  const all = [...t.matchAll(/\(;GM\[Othello\][\s\S]*?;\)/g)].map(m => m[0]); if (!all.length) throw new Error('No game in this file');
  return games(all.length, i => { const s = all[i], g = (k: string) => new RegExp(`(?:^|\\])\\s*${k}\\[([^\\]]*)\\]`).exec(s)?.[1] ?? '', steps: Step[] = [], set: [number, number, number][] = [], bo = /^(\d+)\s+([\s\S]+?)\s+([*O])$/.exec(g('BO').trim()), n = +(bo?.[1] ?? 8), c = (bo?.[2] ?? '').replace(/\s/g, ''); if (n < 4 || n > 14) throw new Error('An unusual board'); for (let k = 0; k < n * n; k++) set.push([k % n, Math.floor(k / n), c[k] === '*' ? 1 : c[k] === 'O' ? 2 : 0]); steps.push({ color: 0, x: -1, y: -1, set });
    for (const m of s.matchAll(/\]\s*([BW])\[([A-Za-z]{2}|[A-Za-z]\d+)/g)) { const p = /^([a-z])(\d+)$/i.exec(m[2]), x = p ? p[1].toLowerCase().charCodeAt(0) - 97 : -1, y = p ? +p[2] - 1 : -1; steps.push({ color: m[1] === 'B' ? 1 : 2, x: x < n ? x : -1, y: y < n ? y : -1 }); } const r = parseFloat(g('RE')); return record({ size: [n, n], kind: 2, steps, black: g('PB') || 'Black', white: g('PW') || 'White', br: g('RB').replace(/\..*/, ''), wr: g('RW').replace(/\..*/, ''), meta: [g('PC'), date(g('DT').split(/[ _]/)[0])], result: Number.isFinite(r) ? r ? `${r > 0 ? 'Black' : 'White'} won by ${Math.abs(r)}` : 'Draw' : undefined }); }, {}, source(t));
}
export function go(id: string, b: Bytes, sibling: (n: string) => Promise<Bytes | null>): Opened | Promise<Opened> {
  if (id === 'sgf') { const l = sgf(b), g = l.map(x => { try { return fromSgf(x); } catch { return null; } }).filter((x): x is Game => !!x); if (!g.length) throw new Error('No game in this file'); return show(g, decodeText(b)); }
  if (id === 'gib') return show([gib(b)]); if (id === 'ngf') return show([ngf(b)]); if (id === 'ugf') return show([ugf(b)]); if (id === 'wthor') return wthor(b, sibling); const t = decodeText(b); return id === 'psq' ? show([psq(t)], t) : id === 'rif' ? rif(t) : ggf(t);
}
