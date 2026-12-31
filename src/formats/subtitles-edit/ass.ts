import { esc } from '../../core/bytes.ts';
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { run, script, time, type Cue, type Look } from './cues.ts';
import { words } from './text.ts';

interface Style { font: string; size: number; c: string; a: number; edge: string; back: string; b: boolean; i: boolean; u: boolean; s: boolean; sx: number; sy: number; rot: number; box: boolean; line: number; shadow: number; an: number; l: number; r: number; v: number }
interface Event { s: number; e: number; layer: number; style: Style; who: string; text: string; l: number; r: number; v: number }
const BASE: Style = { font: 'Arial', size: 20, c: '#ffffff', a: 1, edge: '#000000', back: '#000000', b: false, i: false, u: false, s: false, sx: 1, sy: 1, rot: 0, box: false, line: 2, shadow: 0, an: 2, l: 10, r: 10, v: 10 };
/** Colours are stored blue first, as &HAABBGGRR or as one whole number. */
const bgr = (t: string | undefined): [string, number] | null => { const m = /&?H?([\da-f]+)&?/i.exec(t ?? ''); if (!m) return null; const v = /[&H]/i.test(t!) ? parseInt(m[1].slice(-8), 16) : +t! >>> 0; if (!Number.isFinite(v)) return null; const h = (n: number) => n.toString(16).padStart(2, '0'); return [`#${h(v & 255)}${h(v >> 8 & 255)}${h(v >> 16 & 255)}`, 1 - (v >>> 24) / 255]; };
const legacy = (n: number) => { const c = n & 3; return c ? c + (n & 4 ? 6 : n & 8 ? 3 : 0) : 2; };

export async function ass(b: Bytes, id: string): Promise<Opened> {
  const t = words(b), info: Record<string, string> = {}, styles = new Map<string, Style>(), events: Event[] = []; let part = '', cols: string[] = [], fonts = 0, comments = 0;
  for (const raw of t.split(/\r\n|\n|\r/)) {
    const h = /^\s*\[([^\]]+)\]\s*$/.exec(raw); if (h) { part = h[1].toLowerCase(); cols = []; continue; } const m = /^\s*([\w ]+?)\s*:\s?(.*)$/.exec(raw); if (!m) continue; const k = m[1].toLowerCase(), v = m[2];
    if (part === 'script info') info[k] = v.trim(); else if (part === 'fonts') { if (k === 'fontname') fonts++; } else if (k === 'format') cols = v.split(',').map(c => c.trim().toLowerCase());
    else if (k === 'style' && part.includes('styles')) { const p = v.split(','), g = (n: string) => p[cols.indexOf(n)]?.trim(), num = (n: string, d: number) => { const x = parseFloat(g(n) ?? ''); return Number.isFinite(x) ? x : d; }, c = bgr(g('primarycolour')), an = num('alignment', 2); styles.set((g('name') ?? '').replace(/^\*/, ''), { font: g('fontname')?.replace(/^@/, '') || 'Arial', size: num('fontsize', 20), c: c?.[0] ?? '#ffffff', a: part.includes('+') ? c?.[1] ?? 1 : 1, edge: bgr(g('outlinecolour') ?? g('tertiarycolour'))?.[0] ?? '#000000', back: bgr(g('backcolour'))?.[0] ?? '#000000', b: num('bold', 0) !== 0, i: num('italic', 0) !== 0, u: num('underline', 0) !== 0, s: num('strikeout', 0) !== 0, sx: num('scalex', 100) / 100, sy: num('scaley', 100) / 100, rot: num('angle', 0), box: num('borderstyle', 1) === 3, line: num('outline', 2), shadow: num('shadow', 0), an: part.includes('+') ? Math.min(9, Math.max(1, an)) : legacy(an), l: num('marginl', 10), r: num('marginr', 10), v: num('marginv', 10) }); }
    else if (k === 'comment') comments++; else if (k === 'dialogue' && part === 'events') { if (!cols.length) cols = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text']; const p = v.split(','), n = cols.length - 1, g = (c: string) => p[cols.indexOf(c)]?.trim() ?? '', s = time(g('start')), e = time(g('end')); if (!Number.isFinite(s)) continue; events.push({ s, e, layer: parseInt(g('layer')) || 0, style: styles.get(g('style').replace(/^\*/, '')) ?? styles.get('Default') ?? BASE, who: g('name') || g('actor'), text: p.slice(n).join(','), l: +g('marginl') || 0, r: +g('marginr') || 0, v: +g('marginv') || 0 }); }
  }
  if (!events.length) throw new Error('There are no subtitles in this file.'); events.sort((a, b) => a.s - b.s); const cues: Cue[] = [];
  for (const e of events) {
    const html = read(e); if (!html.replace(/<[^>]*>/g, '').trim()) continue;
    // Collapse repeated effects for the same speaker without losing simultaneous replies.
    let same: Cue | undefined;
    for (let i = cues.length - 1; i >= 0 && i > cues.length - 12; i--) {
      const c = cues[i];
      if (c.who === e.who && c.html === html && (c.e ?? c.s) >= e.s - .06) { same = c; break; }
    }
    if (same) same.e = Math.max(same.e ?? 0, e.e);
    else cues.push({ s: e.s, e: e.e, html, who: e.who });
  }
  const W = +info.playresx || (+info.playresy ? Math.round(+info.playresy * 4 / 3) : 384), H = +info.playresy || (+info.playresx ? Math.round(+info.playresx * 3 / 4) : 288), moments: number[] = []; let last = '';
  if (W >= 64 && H >= 64 && W < 1e4 && H < 1e4) for (const s of new Set(events.map(e => e.s))) { if (moments.length >= 120) break; const at = s + Math.min(.4, Math.max(.02, (events.find(e => e.s === s)!.e - s) / 2)), key = events.filter(e => e.s <= at && e.e > at).map(e => e.text.replace(/\{[^}]*\}/g, '')).join('|'); if (!key || key === last) continue; last = key; moments.push(at); }
  const pages: Page[] = moments.map(at => screen(events.filter(e => e.s <= at && e.e > at).slice(0, 200), W, H, styles)), good = (v?: string) => v && !/^(\?|<untitled>|Default Aegisub file|New subtitles)$/i.test(v) ? v : undefined;
  const o = await script(cues.length ? [{ cues }] : [{ cues: [{ s: events[0].s, e: events[0].e, html: '<i>Only drawings</i>' }] }], { facts: { Title: good(info.title), Author: good(info['original script']), Translation: good(info['original translation']), Screen: info.playresx ? `${W} × ${H}` : undefined, 'Fonts inside': fonts || undefined, 'Hidden lines': comments || undefined } });
  o.also = [...(pages.length ? [{ name: 'On screen', view: { kind: 'pages' as const, pages } }] : []), { name: 'Source', view: { kind: 'text', text: t.length > 2e6 && fonts ? t.replace(/^\[Fonts\][^]*?(?=^\[|(?![^]))/m, '') : t, lang: id === 'ass' ? 'ini' : 'ini' } }]; return o;
}

interface Piece { t: string; k: Style; p: number }
const plain = (t: string) => t.replace(/\\N/g, '\n').replace(/\\n/g, ' ').replace(/\\h/g, '\u00a0');
/** Splits a line into runs that share one look, and finds where the line stands. */
function pieces(e: Event, styles?: Map<string, Style>) {
  let k = { ...e.style }, p = 0, pos: [number, number] | null = null, an = k.an, spin = k.rot, org: [number, number] | null = null; const out: Piece[] = [];
  for (const part of e.text.split(/(\{[^}]*\})/)) {
    if (part[0] !== '{' || !part.endsWith('}')) { if (part) out.push({ t: p ? part : plain(part), k: { ...k }, p }); continue; }
    for (const m of part.replace(/\\t\s*\((?:[^()]|\([^()]*\))*\)/g, '').matchAll(/\\(\d?[a-z]+)\s*(\([^)]*\)|[^\\}]*)/gi)) {
      let tag = m[1], v = m[2].trim(); if (/^(fn|r)./.test(tag)) { v = tag.slice(tag[0] === 'r' ? 1 : 2) + m[2]; tag = tag[0] === 'r' ? 'r' : 'fn'; } const n = parseFloat(v), xy = () => v.replace(/[()]/g, '').split(',').map(Number);
      if (tag === 'b') k.b = n !== 0; else if (tag === 'i') k.i = n !== 0; else if (tag === 'u') k.u = n !== 0; else if (tag === 's') k.s = n !== 0; else if (tag === 'fs') k.size = n > 0 ? n : e.style.size; else if (tag === 'fscx') k.sx = n / 100 || 1; else if (tag === 'fscy') k.sy = n / 100 || 1; else if (tag === 'fn') k.font = v.replace(/^@/, '') || e.style.font;
      else if (tag === 'c' || tag === '1c') k.c = bgr(v)?.[0] ?? e.style.c; else if (tag === '3c') k.edge = bgr(v)?.[0] ?? e.style.edge; else if (tag === '4c') k.back = bgr(v)?.[0] ?? e.style.back; else if (tag === 'alpha' || tag === '1a') { const a = /([\da-f]{1,2})&?$/i.exec(v); k.a = a ? 1 - parseInt(a[1], 16) / 255 : 1; } else if (tag === 'bord') k.line = n >= 0 ? n : e.style.line; else if (tag === 'shad') k.shadow = n >= 0 ? n : e.style.shadow;
      else if (tag === 'an') an = n >= 1 && n <= 9 ? n : an; else if (tag === 'a') an = legacy(n || 2); else if (tag === 'pos' || tag === 'move') { const a = xy(); if (a.length > 1 && a.slice(0, 2).every(Number.isFinite)) pos = tag === 'move' && a.length > 3 ? [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2] : [a[0], a[1]]; } else if (tag === 'org') { const a = xy(); if (a.length === 2 && a.every(Number.isFinite)) org = [a[0], a[1]]; } else if (tag === 'frz' || tag === 'fr') spin = n || 0; else if (tag === 'p') p = Math.max(0, Math.min(10, n || 0)); else if (tag === 'r') k = { ...(styles?.get(v) ?? e.style) };
    }
  }
  return { out, pos, an, spin, org };
}
const read = (e: Event) => { const { out } = pieces(e); return out.filter(x => !x.p).map(x => run(x.t, { b: x.k.b && !e.style.b, i: x.k.i, u: x.k.u, s: x.k.s, c: x.k.c === '#ffffff' ? undefined : legible(x.k.c) } as Look)).join('').replace(/^(?:\s|<br>)+|(?:\s|<br>)+$/g, ''); };
/** Words set in black on a bright sign would vanish on our black. */
const legible = (c: string) => { const v = parseInt(c.slice(1), 16), l = (v >> 16) * .3 + (v >> 8 & 255) * .59 + (v & 255) * .11; return l > 78 ? c : undefined; };

/** One moment the way a player sets it over the film. Widths are measured by eye, so long lines may break a word sooner or later. */
function screen(events: Event[], W: number, H: number, styles: Map<string, Style>): Page {
  let body = ''; const used = new Map<number, number>(), f = (n: number) => +n.toFixed(2);
  for (const e of [...events].sort((a, b) => a.layer - b.layer)) {
    const { out, pos, an, spin, org } = pieces(e, styles); if (!out.length) continue; const col = (an - 1) % 3, row = Math.floor((an - 1) / 3), ml = e.l || e.style.l, mr = e.r || e.style.r, mv = e.v || e.style.v, x = pos ? pos[0] : col === 0 ? ml : col === 2 ? W - mr : (ml + W - mr) / 2, turn = spin ? ` transform="rotate(${f(-spin)} ${f(org?.[0] ?? pos?.[0] ?? x)} ${f(org?.[1] ?? pos?.[1] ?? H / 2)})"` : '';
    const art = out.filter(p => p.p); if (art.length) { for (const a of art) { const s = 2 ** (1 - a.p), nums = a.t.match(/[mnlbspc]|-?[\d.]+/gi) ?? []; let d = '', cmd = '', n = 0, x1 = 0, y1 = 0; const per: Record<string, number> = { m: 2, n: 2, l: 2, b: 6 }; for (let i = 0; i < nums.length && i < 60000;) { if (/[a-z]/i.test(nums[i])) { cmd = nums[i++].toLowerCase(); n = 0; continue; } const c = per[cmd]; if (!c || i + c > nums.length) { i++; continue; } const q = nums.slice(i, i + c).map((v, j) => f(+v * s * (j % 2 ? a.k.sy : a.k.sx))); if (q.some(v => !Number.isFinite(v))) { i++; continue; } for (let j = 0; j < c; j += 2) { x1 = Math.max(x1, q[j]); y1 = Math.max(y1, q[j + 1]); } d += (cmd === 'b' ? 'C' : cmd === 'l' ? 'L' : (n ? '' : 'Z') + 'M') + q.join(' '); n++; i += c; } d = d.replace(/^Z/, ''); if (!d) continue; const ox = (pos?.[0] ?? x) - (col === 1 ? x1 / 2 : col === 2 ? x1 : 0), oy = (pos?.[1] ?? H - mv) - (row === 0 ? y1 : row === 1 ? y1 / 2 : 0); body += `<g${turn}><path transform="translate(${f(ox)} ${f(oy)})" d="${d}Z" fill="${a.k.c}" fill-opacity="${f(a.k.a)}"${a.k.line ? ` stroke="${a.k.edge}" stroke-width="${f(a.k.line * 2)}" paint-order="stroke" stroke-linejoin="round"` : ''}/></g>`; } continue; }
    const rows: Piece[][] = [[]]; let room = W - ml - mr, w = 0; if (pos) room = W; for (const p of out) p.t.split('\n').forEach((s, i) => { if (i) { rows.push([]); w = 0; } for (const word of s.split(/(?<=\s)/)) { const ww = [...word].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e80 ? .95 : /[ilI.,'!|: ]/.test(c) ? .26 : /[mwMW]/.test(c) ? .8 : .5), 0) * p.k.size * .84 * p.k.sx; if (w && w + ww > room) { rows.push([]); w = 0; } w += ww; const r = rows[rows.length - 1], z = r[r.length - 1]; if (z && z.k === p.k) z.t += word; else r.push({ ...p, t: word }); } });
    const hs = rows.map(r => Math.max(...r.map(p => p.k.size * p.k.sy), r.length ? 0 : e.style.size / 2)), all = hs.reduce((a, b) => a + b, 0), slot = row; let y = pos ? pos[1] - (row === 0 ? all : row === 1 ? all / 2 : 0) : row === 0 ? H - mv - all - (used.get(slot) ?? 0) : row === 2 ? mv + (used.get(slot) ?? 0) : (H - all) / 2; if (!pos) used.set(slot, (used.get(slot) ?? 0) + all); let g = '';
    rows.forEach((r, i) => { y += hs[i]; if (!r.length) return; const by = y - hs[i] * .21, spans = (kind: 'edge' | 'ink') => r.map(p => { const k = p.k; return `<tspan font-family="${esc(k.font)}, Arial, sans-serif" font-size="${f(k.size * .84 * k.sy)}"${k.b ? ' font-weight="700"' : ''}${k.i ? ' font-style="italic"' : ''}${k.u || k.s ? ` text-decoration="${k.u ? 'underline' : ''}${k.s ? ' line-through' : ''}"` : ''} fill="${kind === 'edge' ? k.edge : k.c}" fill-opacity="${f(k.a)}"${kind === 'edge' && k.line && k.a > .05 ? ` stroke="${k.edge}" stroke-width="${f(k.line * 2)}" stroke-opacity="${f(k.a)}" stroke-linejoin="round"` : ''}>${esc(p.t)}</tspan>`; }).join(''), sx = r[0].k.sx / r[0].k.sy, tx = `x="${f(x)}" y="${f(by)}" text-anchor="${['start', 'middle', 'end'][col]}" xml:space="preserve"${Math.abs(sx - 1) > .02 ? ` transform="translate(${f(x * (1 - sx))} 0) scale(${f(sx)} 1)"` : ''}`; g += `<text ${tx}>${spans('edge')}</text><text ${tx}>${spans('ink')}</text>`; }); body += `<g${turn}>${g}</g>`;
  }
  const w = 960, h = Math.round(960 * H / W); return { w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${w}" height="${h}"><rect width="${W}" height="${H}" fill="#34383f"/>${body}</svg>` };
}
