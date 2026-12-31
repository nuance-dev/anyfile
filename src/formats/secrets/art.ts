import type { Bitmap, Bytes, View } from '../../core/types.ts';

export type Card = Extract<View, { kind: 'cards' }>['cards'][number]; export type Line = [string, string];
export const buf = (b: Bytes) => b as Uint8Array<ArrayBuffer>;
export const digest = async (b: Bytes, how: 'SHA-1' | 'SHA-256' = 'SHA-256') => new Uint8Array(await crypto.subtle.digest(how, buf(b)));
export const b64 = (s: string): Uint8Array => { const t = s.replace(/[^\w+/-]/g, '').replace(/-/g, '+').replace(/_/g, '/'), r = atob(t.slice(0, t.length - (t.length % 4 === 1 ? 1 : 0))), o = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; };
export const to64 = (b: Bytes) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
export const HIDDEN = 'Kept hidden';
/** Said wherever a file names its signer: reading a name is not the same as proving it. */
export const UNPROVEN: Line = ['Worth knowing', 'This is what the file says. The signature itself was not checked'];

/* Dates, in words. */
const MON = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
export const day = (d?: Date) => !d || isNaN(+d) ? '' : `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
export const moment = (d?: Date) => !d || isNaN(+d) ? '' : `${day(d)}, ${d.toISOString().slice(11, 16)} UTC`;
export const secs = (n: number) => new Date(n * 1000);
export const span = (ms: number) => { const d = Math.abs(ms) / 864e5, f = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`; return d < 1 / 24 ? f(Math.max(1, Math.round(d * 1440)), 'minute') : d < 2 ? f(Math.round(d * 24), 'hour') : d < 60 ? f(Math.round(d), 'day') : d < 730 ? f(Math.round(d / 30.44), 'month') : f(Math.round(d / 365.25), 'year'); };
/** Said the way a person would ask it: is it still good? */
export const state = (from?: Date, to?: Date) => { const now = Date.now(); return from && +from > now ? `Starts in ${span(+from - now)}` : !to || isNaN(+to) ? '' : +to < now ? `Expired ${span(now - +to)} ago` : `Good for ${span(+to - now).replace(' ', ' more ')}`; };
export const over = (to?: Date) => !!to && +to < Date.now();
export const plural = (n: number, w: string, many = `${w}s`) => `${n.toLocaleString('en')} ${n === 1 ? w : many}`;
export const some = (l: string[], n = 12) => l.length > n ? `${l.slice(0, n).join(', ')} and ${l.length - n} more` : l.join(', ');
export const lines = (...l: (Line | false | null | undefined | '')[]): Line[] => l.filter((x): x is Line => !!x && !!x[1]);

/* Pictures. Each is drawn from the thing it stands for, so two keys never look alike. */
const svg = (body: string, w = 152, h = 152): Bitmap => ({ w, h, blob: { type: 'image/svg+xml', data: new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`) } });
const hue = (b: Bytes) => ((b[0] << 8 | b[1]) % 360), n1 = (v: number) => v.toFixed(1);
/** A seal like the ones on printed certificates: fine lines turning around a centre, set by the fingerprint. */
export function seal(f: Bytes, dead = false): Bitmap {
  if (f.length < 12) return svg(''); const h = hue(f), a = 5 + f[2] % 9, b = 3 + f[3] % 5, k = .18 + f[4] / 255 * .2, m = 9 + f[5] % 12, ink = dead ? '#8e8e93' : `hsl(${h} 62% 42%)`, ink2 = dead ? '#aeaeb2' : `hsl(${(h + 40 + f[6] % 60) % 360} 66% 50%)`;
  const ring = (R: number, amp: number, petals: number, turn: number) => { let p = ''; for (let i = 0; i <= 360; i += 2) { const t = i * Math.PI / 180, r = R * (1 + amp * Math.cos(petals * t + turn)); p += `${i ? 'L' : 'M'}${n1(76 + r * Math.cos(t))} ${n1(76 + r * Math.sin(t))}`; } return `${p}Z`; };
  let s = `<rect width="152" height="152" fill="${dead ? '#f2f2f4' : `hsl(${h} 60% 96%)`}"/><g fill="none" stroke-width=".8">`; for (let i = 0; i < 12; i++) s += `<path stroke="${ink}" opacity=".75" d="${ring(50, k * .5, a, i * Math.PI / 6)}"/>`; for (let i = 0; i < 8; i++) s += `<path stroke="${ink2}" opacity=".8" d="${ring(27, k * 1.2, b, i * Math.PI / 4)}"/>`; for (let i = 0; i < 4; i++) s += `<path stroke="${ink}" opacity=".6" d="${ring(65, .045, m * 2, i * Math.PI / 2)}"/>`;
  return svg(`${s}</g><circle cx="76" cy="76" r="7" fill="${ink}"/>`);
}
/** The picture OpenSSH itself draws for a key. */
export function walkArt(f: Bytes): Bitmap {
  const W = 17, H = 9, g = new Uint8Array(W * H); let x = 8, y = 4; for (const c of f) for (let i = 0; i < 4; i++) { const v = c >> i * 2 & 3; x = Math.max(0, Math.min(W - 1, x + (v & 1 ? 1 : -1))); y = Math.max(0, Math.min(H - 1, y + (v & 2 ? 1 : -1))); g[y * W + x]++; }
  const h = hue(f), c = 8, X = 8, Y = 40; let s = `<rect width="152" height="152" fill="hsl(${h} 45% 12%)"/>`; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const n = g[j * W + i], end = i === x && j === y, start = i === 8 && j === 4; if (!n && !start) { s += `<circle cx="${X + i * c + 4}" cy="${Y + j * c + 4}" r=".7" fill="hsl(${h} 30% 34%)"/>`; continue; } s += `<rect x="${X + i * c + .5}" y="${Y + j * c + .5}" width="7" height="7" rx="${start || end ? 3.5 : 1.6}" fill="${end ? '#fff' : start ? `hsl(${(h + 180) % 360} 85% 65%)` : `hsl(${(h + n * 9) % 360} 75% ${Math.min(80, 34 + n * 9)}%)`}"/>`; }
  return svg(s);
}
const plate = (top: string, low: string, body: string) => svg(`<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${low}"/></linearGradient></defs><rect width="152" height="152" fill="url(#g)"/>${body}`);
export const lock = (): Bitmap => plate('#5b6070', '#363a47', '<path d="M54 72V55a22 22 0 0 1 44 0v17" fill="none" stroke="#fff" stroke-width="9"/><rect x="42" y="69" width="68" height="50" rx="11" fill="#fff"/><path d="M76 86v14" stroke="#363a47" stroke-width="8" stroke-linecap="round"/>');
export const key = (): Bitmap => plate('#f2b33d', '#d98412', '<g fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"><circle cx="54" cy="76" r="19"/><path d="M73 76h44v15M100 76v11"/></g>');
export const shield = (dead = false): Bitmap => plate(dead ? '#a9a9b0' : '#3fbf7a', dead ? '#7c7c84' : '#1c8f55', `<path d="M76 34c12 9 24 12 36 12 0 34-10 57-36 72-26-15-36-38-36-72 12 0 24-3 36-12z" fill="#fff"/>${dead ? '' : '<path d="m61 75 11 12 20-23" fill="none" stroke="#1c8f55" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>'}`);
export const net = (): Bitmap => plate('#4d8dff', '#1f5fe0', '<g fill="none" stroke="#fff" stroke-width="7"><circle cx="76" cy="76" r="38"/><ellipse cx="76" cy="76" rx="17" ry="38"/><path d="M38 76h76"/></g>');
export const wifi = (): Bitmap => plate('#4d8dff', '#1f5fe0', '<g fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round"><path d="M38 68a54 54 0 0 1 76 0M52 84a34 34 0 0 1 48 0"/></g><circle cx="76" cy="104" r="8" fill="#fff"/>');
export const letter = (s: string): Bitmap => { let n = 0; for (const c of s) n = (n * 31 + c.charCodeAt(0)) >>> 0; const h = n % 360, t = ([...s.trim()].find(c => /[\p{L}\p{N}]/u.test(c)) ?? '·').toUpperCase(); return plate(`hsl(${h} 62% 58%)`, `hsl(${h} 62% 44%)`, `<text x="76" y="102" font-family="system-ui,-apple-system,Segoe UI,Helvetica,Arial,sans-serif" font-size="74" font-weight="600" text-anchor="middle" fill="#fff">${t.replace(/[&<>]/g, '')}</text>`); };
export const locked = (title: string, ...l: Parameters<typeof lines>): Card => ({ title, lines: lines(...l), image: lock() });
export const deck = (cards: Card[]): View => { if (!cards.length) throw new Error('Nothing to show in this file'); return { kind: 'cards', cards }; };
