// A drawn field as it hangs on the wall of a weather office: what it shows, when, and a scale of colours with numbers.
import { esc } from '../../core/bytes.ts';
import type { Page } from '../../core/types.ts';
import { png } from '../image-legacy/png.ts';
import { num, ramp, type Picture } from './paint.ts';

export const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
export const href = async (p: Picture) => `data:image/png;base64,${b64(await png({ w: p.w, h: p.h, rgba: new Uint8Array(p.rgba.buffer, p.rgba.byteOffset, p.rgba.length) }))}`;
export interface Scale { ramp: Parameters<typeof ramp>[0]; lo: number; hi: number; unit?: string; ticks?: number[]; curve?: (t: number) => number }
/** Round numbers inside a range, about n of them. */
export function round(lo: number, hi: number, n = 6): number[] { const d = (hi - lo) / n; if (!(d > 0)) return [lo]; const p = 10 ** Math.floor(Math.log10(d)), s = p * ([1, 2, 5, 10].find(k => k * p >= d) ?? 10), out: number[] = []; for (let v = Math.ceil(lo / s - 1e-9) * s; v <= hi + s * 1e-6; v += s) out.push(Math.abs(v) < s / 1e6 ? 0 : +v.toPrecision(10)); return out; }

export async function sheet(p: Picture, o: { title: string; sub?: string; scale?: Scale; dark?: boolean; over?: string; name?: string; wide?: number }): Promise<Page> {
  const W = 1200, pad = 40, top = 96, foot = o.scale ? 84 : pad, room = W - pad * 2, k = Math.min(room / p.w, (o.wide ? 1200 : 900) / p.h), w = p.w * k, h = p.h * k, H = Math.round(top + h + foot), x = (W - w) / 2, ink = o.dark ? '#f2f2f4' : '#17181c', soft = o.dark ? '#9a9ca6' : '#70737d', left = Math.min(x, W - pad - Math.min(room, 640)); let s = '';
  if (o.scale) { const { lo, hi, unit, ticks, curve } = o.scale, t = ramp(o.scale.ramp), bw = Math.min(w, 520), bx = left, by = top + h + 26, stops = Array.from({ length: 33 }, (_, i) => { let u = i / 32; if (curve) u = curve(u); const c = Math.round(u * 1023) * 3; return `<stop offset="${i / 32}" stop-color="rgb(${t[c]},${t[c + 1]},${t[c + 2]})"/>`; }).join('');
    s = `<defs><linearGradient id="g">${stops}</linearGradient></defs><rect x="${bx}" y="${by}" width="${bw}" height="10" rx="5" fill="url(#g)"/>${(ticks ?? round(lo, hi)).map(v => `<text x="${(bx + (v - lo) / (hi - lo) * bw).toFixed(1)}" y="${by + 28}" font-size="13" fill="${soft}" text-anchor="${v - lo < (hi - lo) * .03 ? 'start' : hi - v < (hi - lo) * .03 ? 'end' : 'middle'}">${num(v, 4).replace('-', '\u2212')}</text>`).join('')}${unit ? `<text x="${bx + bw + 16}" y="${by + 10}" font-size="13" fill="${soft}">${esc(unit)}</text>` : ''}`; }
  const cut = (t: string, n: number) => t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
  return { w: W, h: H, name: o.name ?? o.title, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="var(--sans, system-ui), system-ui, sans-serif">${o.dark ? `<rect width="${W}" height="${H}" fill="#0f1013"/>` : ''}<text x="${left}" y="46" font-size="25" font-weight="600" letter-spacing="-.3" fill="${ink}">${esc(cut(o.title, 74))}</text>${o.sub ? `<text x="${left}" y="72" font-size="15" fill="${soft}">${esc(cut(o.sub, 130))}</text>` : ''}<image x="${x}" y="${top}" width="${w}" height="${h}" href="${await href(p)}"/><g transform="translate(${x} ${top}) scale(${k})">${o.over ?? ''}</g>${s}</svg>` };
}
export const when = (t: number) => { const d = new Date(t); return Number.isFinite(t) ? `${d.getUTCDate()} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getUTCMonth()]} ${d.getUTCFullYear()}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC` : ''; };
