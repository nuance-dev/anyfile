// Holes in the ground as site engineers print them: one sheet a hole, the layers in their usual signs, what was found beside them.
import { esc } from '../../core/bytes.ts';
import type { Page } from '../../core/types.ts';
import { num } from './paint.ts';
import { round } from './sheet.ts';

export interface Layer { top: number; base: number; what: string; unit?: string }
export interface Hole { name: string; sub: string; layers: Layer[]; blows: { at: number; n: string }[]; water: number[] }

/** Soils and rocks by the word that names them, in the order that decides between two. The sign is a 24 by 24 tile. */
const dot = (x: number, y: number, r = 1.1) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#0006"/>`, line = (d: string) => `<path d="${d}" fill="none" stroke="#0007" stroke-width="1"/>`, ring = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="#0007" stroke-width="1"/>`;
const SOILS: [string, RegExp, string, string][] = [
  ['made', /MADE GROUND|\bFILL\b/, '#c9beb4', line('M0 24L24 0M-6 6L6 -6M18 30L30 18')], ['topsoil', /TOPSOIL/, '#a58d6f', line('M4 10v-5M8 10v-7M12 10v-5M16 22v-5M20 22v-7M2 22v-4')], ['peat', /\bPEAT\b/, '#8a6f56', line('M2 6q3 -5 6 0t6 0M12 18q3 -5 6 0t6 0')],
  ['chalk', /\bCHALK\b/, '#f3f1e6', line('M0 .5h24M0 12.5h24M6 0v12M18 12v12')], ['limestone', /LIMESTONE|DOLOMITE/, '#cfdbe6', line('M0 .5h24M0 12.5h24M6 0v12M18 12v12')], ['sandstone', /SANDSTONE/, '#e8c98a', line('M0 .5h24') + dot(6, 7) + dot(16, 11) + dot(9, 18) + dot(20, 20)], ['mudstone', /MUDSTONE|SHALE|CLAYSTONE|SILTSTONE/, '#a9a6b0', line('M0 .5h24M0 8.5h24M0 16.5h24')], ['rock', /GRANITE|BASALT|GNEISS|SCHIST|SLATE|DOLERITE|QUARTZITE|\bROCK\b|\bCOAL\b/, '#b9a7a4', line('M6 3v6M3 6h6M18 15v6M15 18h6')],
  ['gravel', /\bGRAVEL\b|COBBLES|BOULDERS/, '#ecd3a0', ring(6, 7, 3.4) + ring(17, 17, 4.2) + ring(18, 5, 2) + ring(6, 19, 2)], ['sand', /\bSANDS?\b/, '#f2dc97', dot(4, 5) + dot(14, 3) + dot(21, 9) + dot(9, 12) + dot(17, 16) + dot(4, 20) + dot(12, 22)], ['silt', /\bSILT\b/, '#cfd3b0', line('M4 4l5 5M9 4l-5 5M15 15l5 5M20 15l-5 5')], ['clay', /\bCLAY\b/, '#b3bfa6', line('M2 5.5h9M14 11.5h9M2 17.5h9')],
];
const soil = (l: Layer) => SOILS.find(s => s[1].test(l.what)) ?? SOILS.find(s => s[1].test(l.what.toUpperCase()));

export function sheetOf(h: Hole): Page {
  const W = 1000, H = 1414, left = 40, top = 128, X = left + 58, wide = 84, words = X + wide + 26, blows = 800, floor = H - 50, deep = Math.max(...h.layers.map(l => l.base), ...h.blows.map(b => b.at)), k = (floor - top) / deep, y = (d: number) => top + d * k, has = h.blows.length > 0, room = (has ? blows - 30 : W - left) - words; let o = '', signs = '', low = -Infinity;
  for (const [id, , fill, sign] of SOILS) if (h.layers.some(l => soil(l)?.[0] === id)) signs += `<pattern id="soil-${id}" width="24" height="24" patternUnits="userSpaceOnUse"><rect width="24" height="24" fill="${fill}"/>${sign}</pattern>`;
  const head = (x: number, t: string) => `<text x="${x}" y="${top - 14}" font-size="12.5" font-weight="600" fill="#70737d">${t}</text>`; o += head(X, 'Ground') + head(words, 'What was found') + (has ? head(blows, 'Blows to drive the sampler') : '');
  for (const d of round(0, deep, 12)) o += `<path d="M${X - 6} ${y(d).toFixed(1)}h6" stroke="#9a9ea8"/><text x="${X - 12}" y="${(y(d) + 4).toFixed(1)}" text-anchor="end" font-size="12.5" fill="#5c6068">${num(d, 4)}</text>`;
  for (const l of h.layers) {
    const a = y(l.top), b = y(l.base), s = soil(l), at = Math.max(a + 19, low + 24); o += `<rect x="${X}" y="${a.toFixed(1)}" width="${wide}" height="${Math.max(1, b - a).toFixed(1)}" fill="${s ? `url(#soil-${s[0]})` : '#e6e7ea'}" stroke="#3b3e46" stroke-width="1"/>`;
    const out: string[] = ['']; for (const w of l.what.split(/\s+/)) if ((out[out.length - 1] + ' ' + w).length * 7.4 > room && out[out.length - 1]) out.push(w); else out[out.length - 1] = `${out[out.length - 1]} ${w}`.trim(); const show = out.slice(0, Math.max(1, Math.min(8, Math.floor((b - at + 6) / 19)))); if (show.length < out.length) show[show.length - 1] = show[show.length - 1].replace(/[\s,;.]*$/, '…');
    if (at - 14 > floor) continue; o += `<path d="M${X + wide} ${a.toFixed(1)}h12L${words - 8} ${(at - 14).toFixed(1)}H${has ? blows - 24 : W - left}" fill="none" stroke="#d5d8dd"/>`; show.forEach((t, i) => { o += `<text x="${words}" y="${(at + 4 + i * 19).toFixed(1)}" font-size="14.5" fill="#17181c">${esc(t)}</text>`; }); low = at + (show.length - 1) * 19;
    const depth = `${num(l.top, 4)} to ${num(l.base, 4)} m${l.unit && !l.what.toUpperCase().startsWith(l.unit.toUpperCase()) ? `  ·  ${l.unit}` : ''}`; if (b - low > 26) { low += 19; o += `<text x="${words}" y="${(low + 4).toFixed(1)}" font-size="12.5" fill="#70737d">${esc(depth)}</text>`; }
  }
  const most = Math.max(50, ...h.blows.map(b => parseFloat(b.n) || 0)); for (const b of h.blows) { const n = parseFloat(b.n) || 0; o += `<rect x="${blows}" y="${(y(b.at) - 5).toFixed(1)}" width="${(n / most * 120).toFixed(1)}" height="10" rx="2" fill="#1864ab"/><text x="${(blows + n / most * 120 + 8).toFixed(1)}" y="${(y(b.at) + 4.5).toFixed(1)}" font-size="12.5" fill="#17181c">${esc(b.n)}</text>`; }
  for (const d of h.water) o += `<path d="M${X + wide - 20} ${(y(d) - 12).toFixed(1)}h16l-8 12zM${X + wide - 24} ${y(d).toFixed(1)}h24" fill="#1c7ed6" stroke="#1c7ed6" stroke-width="1.6"/>`;
  return { w: W, h: H, name: h.name, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="var(--sans, system-ui), system-ui, sans-serif"><defs>${signs}</defs><text x="${left}" y="50" font-size="24" font-weight="600" fill="#17181c">${esc(h.name.slice(0, 60))}</text><text x="${left}" y="74" font-size="14" fill="#70737d">${esc(h.sub.slice(0, 120))}</text>${o}</svg>` };
}
