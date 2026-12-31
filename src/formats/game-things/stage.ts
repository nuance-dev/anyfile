import { esc } from '../../core/bytes.ts';
import type { Opened, Page, View } from '../../core/types.ts';

// One leaf per position: the board on the left, the record on the right. The first leaf is the whole game, then each step of the keyboard is a move.
export const W = 1200, H = 800;
const CSS = `<style>.gt{position:absolute;inset:0;background:#fbfaf8;color:#1d1c1a;font:15px/1.5 var(--sans)}.gt-b{position:absolute;left:40px;top:34px;width:704px;height:704px}.gt-b>svg{position:absolute;inset:0;width:100%;height:100%;display:block}
.gt-s{position:absolute;left:792px;top:40px;width:368px;height:720px;display:flex;flex-direction:column;overflow:hidden}.gt-t{font-size:23px;line-height:1.22;font-weight:650;letter-spacing:-.015em;overflow-wrap:anywhere}.gt-t i{display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:10px;vertical-align:.06em;box-shadow:0 0 0 1px rgb(0 0 0/.35)}.gt-t small{font-size:14px;font-weight:450;color:#8a8883;letter-spacing:0;margin-left:8px}
.gt-m{margin-top:10px;color:#77756f;font-size:14px;line-height:1.45}.gt-r{margin-top:12px;font-weight:600}.gt-l{margin-top:20px;display:flex;gap:18px;font-variant-numeric:tabular-nums;white-space:nowrap}.gt-l>div{flex:1 1 0;min-width:0}.gt-l p{margin:0;height:23px;line-height:23px;display:flex}.gt-l p>span{flex:0 0 30px;color:#aaa8a2;font-size:12.5px}.gt-l p>b{flex:1 1 0;min-width:0;font-weight:450;overflow:hidden;text-overflow:ellipsis;padding:0 5px;margin-right:2px;border-radius:5px}.gt-l p>b.on{background:#1d1c1a;color:#fff;font-weight:600}.gt-l.tight{gap:10px;font-size:13px}.gt-l.tight p{height:18.5px;line-height:18.5px}.gt-l.tight p>span{flex-basis:24px;font-size:11px}
.gt-c{margin-top:18px;padding-top:14px;border-top:1px solid rgb(0 0 0/.09);font:15.5px/1.5 var(--serif,Georgia,serif);overflow:hidden;color:#34322e;overflow-wrap:break-word}</style>`;

export interface Side { players: { name: string; note?: string; color?: string }[]; meta?: string[]; result?: string }
export interface Record_ extends Side {
  moves: string[]; per: 1 | 2; first?: number; skip?: boolean;            // skip: the second side moves first
  shot(i: number, whole: boolean): string;                                 // the board after i moves, as SVG
  comment?(i: number): string | undefined;
}
export const clip = (s: string, n: number) => s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
const head = (s: Side) => `<div class="gt-t">${s.players.map(p => `<div>${p.color ? `<i style="background:${p.color}"></i>` : ''}${esc(clip(p.name, 60))}${p.note ? `<small>${esc(clip(p.note, 24))}</small>` : ''}</div>`).join('')}</div>${s.meta?.length ? `<div class="gt-m">${s.meta.filter(Boolean).slice(0, 5).map(m => esc(clip(m, 90))).join('<br>')}</div>` : ''}${s.result ? `<div class="gt-r">${esc(clip(s.result, 80))}</div>` : ''}`;
const tall = (s: Side) => s.players.reduce((a, p) => a + 28 * Math.ceil((p.name.length + (p.note?.length ?? 0) * .7 + 3) / 29), 0) + (s.meta?.length ? 10 + s.meta.filter(Boolean).slice(0, 5).reduce((a, m) => a + 20.3 * Math.ceil(Math.min(90, m.length) / 50), 0) : 0) + (s.result ? 36 : 0);

/** Board plus anything beside it. */
export const leaf = (board: string, side: string, name?: string): Page => ({ w: W, h: H, name, html: `${CSS}<div class="gt"><div class="gt-b">${board}</div><div class="gt-s">${side}</div></div>` });
export const sideOf = (s: Side, more = '') => head(s) + more;

export function list(moves: string[], per: 1 | 2, on: number, room: number, tight: boolean, first = 1, skip = false): string {
  const cells: (string | null)[] = skip && per === 2 ? [null, ...moves] : moves, at = skip && per === 2 ? on + 1 : on, rh = tight ? 18.5 : 23, long = per === 1 ? moves.reduce((a, m) => Math.max(a, m.length), 0) : 0, cols = long > 19 ? 1 : long > 10 ? 2 : tight ? (per === 2 ? 3 : 4) : per === 2 ? 2 : 3, rows = Math.max(1, Math.floor(room / rh)), n = Math.ceil(cells.length / per), cap = rows * cols, from = at < 0 ? 0 : Math.floor(Math.floor(at / per) / cap) * cap;
  let h = ''; for (let c = 0; c < cols; c++) { h += '<div>'; for (let r = 0; r < rows; r++) { const k = from + c * rows + r; if (k >= n) break; if (at < 0 && k === cap - 1 && n > cap) { h += '<p><span>…</span></p>'; break; } h += `<p><span>${k + first}</span>`; for (let p = 0; p < per; p++) { const j = k * per + p, m = cells[j]; h += `<b${j === at ? ' class="on"' : ''}>${m === null ? '…' : esc(m ?? '')}</b>`; } h += '</p>'; } h += '</div>'; }
  return `<div class="gt-l${tight ? ' tight' : ''}">${h}</div>`;
}

/** whole: just the finished position with its record. Otherwise the position after i moves. */
export function sheet(g: Record_, i: number, whole: boolean, name?: string): Page {
  const n = g.moves.length, c = g.comment?.(whole ? 0 : i)?.trim(), text = c ? clip(c.replace(/\s+/g, ' '), whole ? 330 : 620) : '', ch = text ? 48 + 23.5 * Math.ceil(text.length / 44) : 0, room = 690 - tall(g) - ch, l = n && g.per ? list(g.moves, g.per, whole ? -1 : i - 1, room, whole && n / g.per > Math.floor(room / 23) * (g.per === 2 ? 2 : 3), g.first, g.skip) : '';
  return leaf(g.shot(i, whole), sideOf(g, (text && whole ? `<div class="gt-c">${esc(text)}</div>` : '') + l + (text && !whole ? `<div class="gt-c">${esc(text)}</div>` : '')), name);
}

/** One game: a leaf per move. Several: a leaf per game, read when asked for. */
export function games(count: number, get: (i: number) => Record_, facts: Opened['facts'], also?: Opened['also']): Opened {
  if (!count) throw new Error('No game in this file');
  if (count === 1) { const g = get(0), n = g.moves.length; if (!n) return { view: { kind: 'pages', pages: [sheet(g, 0, true)] }, facts, also }; return { view: { kind: 'pages', count: n + 2, size: [W, H] }, page: i => i === 0 ? sheet(g, n, true) : sheet(g, i - 1, false), facts: { Moves: g.per === 2 ? Math.ceil((n + (g.skip ? 1 : 0)) / 2) : n, ...facts }, also }; }
  return { view: { kind: 'pages', count, size: [W, H] }, page: i => { const g = get(i); return sheet(g, g.moves.length, true, g.players.map(p => p.name).join(' and ')); }, facts: { Games: count, ...facts }, also };
}
export const source = (text: string, name = 'Text'): { name: string; view: View }[] | undefined => text.length < 4e6 ? [{ name, view: { kind: 'text', text } }] : undefined;
export const svg = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${+w.toFixed(2)} ${+h.toFixed(2)}">${body}</svg>`;
export const date = (s = '') => { const m = /^(\d{4})[.\-/](\d\d?|\?\?)[.\-/](\d\d?|\?\?)/.exec(s); if (!m) return /^\?/.test(s) ? '' : s; const mo = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m[2] - 1]; return !mo ? m[1] : m[3].includes('?') || !+m[3] ? `${mo} ${m[1]}` : `${+m[3]} ${mo} ${m[1]}`; };
