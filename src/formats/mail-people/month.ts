// One month on one sheet, the way a wall calendar shows it.
import { esc } from '../../core/bytes.ts';
import type { Bitmap } from '../../core/types.ts';
import { bytesOf, clock, DAYS, MONTHS } from './text.ts';

export interface Shown { title: string; start: number; end: number; all: boolean; tag: string; colour: string; off: boolean }
export const PAGE: [number, number] = [1120, 800];
const DAY = 864e5, FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,'Helvetica Neue',Arial,sans-serif", HUES = ['#0a7aff', '#e0483e', '#2fa84f', '#a550d8', '#e58a00', '#00a0b0', '#d63f8c', '#7a6a58', '#5b5bd6', '#7d9a1f'];
/** Rough widths, enough to know where a name has to stop. */
const wide = (c: string) => { const n = c.codePointAt(0)!; return n > 0x1100 ? 1 : 'iljI.,:;|!\'()[]'.includes(c) ? .28 : ' frt-"/'.includes(c) ? .35 : 'mwMW@%'.includes(c) ? .86 : c >= 'A' && c <= 'Z' ? .67 : .55; };
const fit = (s: string, w: number, size: number) => { let n = 0, o = ''; for (const c of s) { n += wide(c) * size; if (n > w) return `${o.trimEnd()}\u2026`; o += c; } return o; };
const hue = (e: Shown, tags: string[]) => /^#[\da-f]{6}/i.test(e.colour) ? e.colour.slice(0, 7) : /^[a-z]{3,20}$/i.test(e.colour) ? e.colour : HUES[Math.max(0, tags.indexOf(e.tag)) % HUES.length];
const first = () => { try { const l = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale) as Intl.Locale & { getWeekInfo?(): { firstDay: number }; weekInfo?: { firstDay: number } }; return (l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1; } catch { return 1; } };

export function month(at: number, evs: Shown[], tags: string[]): string {
  const [W, H] = PAGE, d = new Date(at), m = d.getUTCMonth(), f = first() % 7, lead = (d.getUTCDay() - f + 7) % 7, len = new Date(Date.UTC(d.getUTCFullYear(), m + 1, 0)).getUTCDate(), rows = Math.ceil((lead + len) / 7), top = 124, L = 28, cw = (W - 2 * L) / 7, rh = (H - top - 24) / rows, LH = 19, max = Math.floor((rh - 32) / LH), o: string[] = [];
  const t = (x: number, y: number, s: string, a = '') => o.push(`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" ${a}>${esc(s)}</text>`);
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}" font-size="12.5" fill="#1c1c1f"><rect width="${W}" height="${H}" fill="#fff"/>`); o.push(`<text x="${L + 8}" y="70" font-size="38" letter-spacing="-.8"><tspan font-weight="700">${MONTHS[m]}</tspan> <tspan fill="#8b8c91">${d.getUTCFullYear()}</tspan></text>`);
  for (let i = 0; i < 7; i++) t(L + i * cw + cw - 10, top - 12, DAYS[(f + i) % 7].slice(0, 3), 'text-anchor="end" fill="#8b8c91" font-weight="500"');
  for (let r = 0; r < rows; r++) {
    const y = top + r * rh, a = at + (r * 7 - lead) * DAY, z = a + 7 * DAY, lanes: number[][] = [], more = new Array(7).fill(0); o.push(`<path d="M${L} ${y.toFixed(1)}H${W - L}" stroke="#e4e4e7"/>`);
    for (let i = 0; i < 7; i++) { const q = new Date(a + i * DAY), n = q.getUTCDate(), out = q.getUTCMonth() !== m, end = [0, 6].includes(q.getUTCDay()); if (end) o.push(`<rect x="${(L + i * cw).toFixed(1)}" y="${(y + .5).toFixed(1)}" width="${cw.toFixed(1)}" height="${(rh - .5).toFixed(1)}" fill="#fafafa"/>`); if (i) o.push(`<path d="M${(L + i * cw).toFixed(1)} ${y.toFixed(1)}v${rh.toFixed(1)}" stroke="#eeeef0"/>`); t(L + i * cw + cw - 10, y + 20, String(n), `text-anchor="end" font-size="14" fill="${out ? '#c4c5c9' : '#1c1c1f'}"`); }
    const here = evs.map(e => ({ e, s: e.start, x: Math.max(e.end, e.start + 1) })).filter(v => v.s < z && v.x > a).map(v => ({ ...v, from: Math.max(0, Math.floor((v.s - a) / DAY)), to: Math.min(6, Math.floor((v.x - 1 - a) / DAY)) })).map(v => ({ ...v, bar: v.e.all || v.e.end - v.e.start >= DAY }));
    here.sort((p, q) => Number(q.bar) - Number(p.bar) || p.from - q.from || (q.to - q.from) - (p.to - p.from) || p.s - q.s || (p.e.title < q.e.title ? -1 : 1));
    const need = new Array(7).fill(0); for (const v of here) for (let i = v.from; i <= (v.bar ? v.to : v.from); i++) need[i]++;
    for (const v of here) {
      const to = v.bar ? v.to : v.from; let k = 0; for (;; k++) { const l = lanes[k] ??= []; let free = true; for (let i = v.from; i <= to; i++) if (l[i]) free = false; if (free) break; } let room = max; for (let i = v.from; i <= to; i++) if (need[i] > max) room = max - 1; if (k >= room) { for (let i = v.from; i <= to; i++) more[i]++; continue; } for (let i = v.from; i <= to; i++) lanes[k][i] = 1;
      const x = L + v.from * cw, w = (to - v.from + 1) * cw, ly = y + 30 + k * LH, c = esc(hue(v.e, tags)), cutL = v.s < a, cutR = v.x > z, line = v.e.off ? ' text-decoration="line-through"' : '';
      if (v.bar) { const x0 = x + (cutL ? 0 : 5), w0 = w - (cutL ? 0 : 5) - (cutR ? 0 : 5); o.push(`<rect x="${x0.toFixed(1)}" y="${ly.toFixed(1)}" width="${w0.toFixed(1)}" height="${LH - 2}" rx="4.5" fill="${c}" fill-opacity=".15"/>`); t(x0 + 7, ly + 12.8, fit(v.e.title.replace(/\s+/g, ' '), w0 - 16, 12.5), `fill="${c}" font-weight="500" style="fill:color-mix(in srgb,${c} 78%,#000)"${line}`); }
      else { o.push(`<circle cx="${(x + 11).toFixed(1)}" cy="${(ly + 8.5).toFixed(1)}" r="3.2" fill="${c}"/>`); t(x + 19, ly + 12.8, fit(v.e.title.replace(/\s+/g, ' '), cw - 70, 12.5), line); t(x + cw - 10, ly + 12.8, clock(v.s), 'text-anchor="end" font-size="11" fill="#8b8c91"'); }
    }
    more.forEach((n, i) => { if (n) t(L + i * cw + 19, y + 30 + (max - 1) * LH + 12.8, `${n} more`, 'fill="#8b8c91" font-size="11.5"'); });
  }
  o.push('</svg>'); return o.join('');
}

/** The little torn-off sheet beside an event. */
export function tile(t: number): Bitmap { const d = new Date(t); return { w: 76, h: 76, blob: { type: 'image/svg+xml', data: bytesOf(`<svg xmlns="http://www.w3.org/2000/svg" width="152" height="152" viewBox="0 0 76 76" font-family="${FONT}" text-anchor="middle"><rect width="76" height="76" fill="#f4f4f5"/><rect width="76" height="22" fill="#e5483d"/><text x="38" y="15.6" font-size="12" font-weight="600" fill="#fff" letter-spacing=".6">${MONTHS[d.getUTCMonth()].slice(0, 3).toUpperCase()}</text><text x="38" y="61" font-size="36" font-weight="500" fill="#1c1c1f" letter-spacing="-1">${d.getUTCDate()}</text></svg>`) } }; }
