import { esc } from '../../core/bytes.ts';
import type { Blobby, Bytes, Opened, View } from '../../core/types.ts';
import { png } from './png.ts';

/** One line of speech. html is already safe and balanced; img points into the pictures that go with the file. */
export interface Cue { s: number; e?: number; html: string; who?: string; img?: { key: string; w: number } }
export interface Picture { w: number; h: number; rgba: Uint8Array }

const p2 = (n: number) => String(n).padStart(2, '0');
/** 3661.5 is 1:01:01. Hours only when the file has them. */
export const short = (t: number, hours = t >= 3600) => { const s = Math.max(0, Math.floor(t + 1e-6)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return hours ? `${h}:${p2(m)}:${p2(s % 60)}` : `${Math.floor(s / 60)}:${p2(s % 60)}`; };
const exact = (t: number) => { const ms = Math.max(0, Math.round(t * 1000)); return `${p2(Math.floor(ms / 3600000))}:${p2(Math.floor(ms / 60000) % 60)}:${p2(Math.floor(ms / 1000) % 60)}.${String(ms % 1000).padStart(3, '0')}`; };

/** "01:02:03,4", "2:03.40", "75.5". NaN when it is no time. */
export function time(t: string | undefined): number {
  const m = /^\s*(?:(\d+)\s*:\s*)?(?:(\d+)\s*:\s*)?(\d+)(?:[.,](\d{1,9}))?\s*$/.exec(t ?? ''); if (!m) return NaN;
  const [a, b] = m[2] === undefined ? [0, +(m[1] ?? 0)] : [+m[1], +m[2]]; return a * 3600 + b * 60 + +m[3] + (m[4] ? +`0.${m[4]}` : 0);
}
/** "01:02:03:12" in frames. */
export function frames(t: string | undefined, fps: number, drop = false): number {
  const m = /^\s*(-?\d+)[:.;](\d+)[:.;](\d+)[:;.,](\d+)/.exec(t ?? ''); if (!m) return NaN; const min = +m[1] * 60 + +m[2], base = Math.round(fps); let f = (min * 60 + +m[3]) * base + +m[4]; if (drop) f -= Math.round(base / 15) * (min - Math.floor(min / 10)); return f / fps;
}

/** A colour as people write it in subtitles, or nothing. */
export function colour(c: string | undefined | null): string | undefined {
  c = (c ?? '').trim(); let m = /^#?([\da-f]{6})(?:[\da-f]{2})?$/i.exec(c); if (m) return `#${m[1].toLowerCase()}`; m = /^#([\da-f])([\da-f])([\da-f])$/i.exec(c); if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toLowerCase();
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(c); if (m) return '#' + [1, 2, 3].map(i => Math.min(255, +m![i]).toString(16).padStart(2, '0')).join(''); return NAMED[c.toLowerCase()];
}
const NAMED: Record<string, string> = { white: '#ffffff', yellow: '#ffff00', red: '#ff0000', lime: '#00ff00', green: '#008000', blue: '#0000ff', cyan: '#00ffff', aqua: '#00ffff', magenta: '#ff00ff', fuchsia: '#ff00ff', black: '#000000', gray: '#808080', grey: '#808080', silver: '#c0c0c0', orange: '#ffa500', pink: '#ffc0cb', gold: '#ffd700', maroon: '#800000', navy: '#000080', olive: '#808000', purple: '#800080', teal: '#008080', violet: '#ee82ee', salmon: '#fa8072', khaki: '#f0e68c', skyblue: '#87ceeb', lightblue: '#add8e6', lightgreen: '#90ee90', lightyellow: '#ffffe0', brown: '#a52a2a' };

/** Builds one line out of runs of text. Tags are only written around text, so they always balance. */
export interface Look { b?: boolean; i?: boolean; u?: boolean; s?: boolean; c?: string; bg?: string; ruby?: boolean }
export const run = (t: string, l: Look) => {
  if (!t) return ''; let h = esc(t).replace(/\r?\n/g, '<br>'); const st = `${l.c && l.c !== '#ffffff' ? `color:${l.c};` : ''}${l.bg ? `background-color:${l.bg};` : ''}`;
  if (l.ruby) h = `<small>${h}</small>`; if (l.s) h = `<s>${h}</s>`; if (l.u) h = `<u>${h}</u>`; if (l.i) h = `<i>${h}</i>`; if (l.b) h = `<b>${h}</b>`; return st ? `<span style="${st}">${h}</span>` : h;
};
/** The little HTML that players accept: b i u s, font color, br. Anything else that looks like a tag is dropped, a lone < stays. */
export function rich(t: string, extra?: (tag: string, attr: string, close: boolean, look: Look) => void): string {
  let out = '', at = 0; const stack: { t: string; l: Look }[] = []; let now: Look = {}; const re = /<(\/?)([a-z][\w.:-]*)([^<>]*)>|<\d[\d:.]*>|\{\\[^{}]*\}/gi; const ent = (s: string) => s.replace(/&(amp|lt|gt|nbsp|quot|lrm|rlm|#\d{1,7}|#x[\da-f]{1,6});/gi, (m, e: string) => { const k = e.toLowerCase(); return ({ amp: '&', lt: '<', gt: '>', nbsp: '\u00a0', quot: '"', lrm: '\u200e', rlm: '\u200f' } as Record<string, string>)[k] ?? String.fromCodePoint(Math.min(0x10ffff, k[1] === 'x' ? parseInt(k.slice(2), 16) : +k.slice(1))); });
  for (let m; (m = re.exec(t));) {
    out += run(ent(t.slice(at, m.index)), now); at = m.index + m[0].length; const tag = m[2]?.toLowerCase(); if (!tag) { const o = m[0]; if (/\\i1/.test(o)) now = { ...now, i: true }; else if (/\\i0/.test(o)) now = { ...now, i: false }; if (/\\b1/.test(o)) now = { ...now, b: true }; else if (/\\b0/.test(o)) now = { ...now, b: false }; continue; }
    if (tag === 'br') { out += '<br>'; continue; }
    if (m[1]) { const k = stack.findLastIndex(x => x.t === tag.split('.')[0]); if (k >= 0) { now = stack[k].l; stack.length = k; } continue; }
    const base = tag.split('.')[0], l: Look = { ...now }; if (base === 'b' || base === 'strong') l.b = true; else if (base === 'i' || base === 'em') l.i = true; else if (base === 'u') l.u = true; else if (base === 's' || base === 'strike') l.s = true; else if (base === 'rt') l.ruby = true; else if (base === 'font') l.c = colour(/color\s*=\s*["']?([^"'\s>]+(?:\([^)]*\))?)/i.exec(m[3])?.[1]) ?? l.c;
    // WebVTT voice annotations contain character references just like cue text.
    extra?.(tag, base === 'v' ? ent(m[3]).replace(/[ \t\n\f\r]+/g, ' ') : m[3], false, l);
    if (!/\/\s*$/.test(m[3]) && stack.length < 64) { stack.push({ t: base, l: now }); now = l; }
  }
  return out + run(ent(t.slice(at)), now);
}

const CSS = `
.doc { max-width: 44em; }
.cue { display: grid; grid-template-columns: 4.2em minmax(0, 1fr); column-gap: 1.3em; margin: 0 0 .62em; align-items: baseline; }
.cue > span:first-child { color: var(--faint); font-size: .8em; text-align: right; font-variant-numeric: tabular-nums; user-select: none; -webkit-user-select: none; }
.cue > div { line-height: 1.45; } .gap { margin-top: 1.9em; } .who { display: block; font-size: .8em; font-weight: 600; color: var(--soft); margin-bottom: .1em; }
.tv > div { justify-self: start; background: #17171a; color: #fff; padding: .3em .75em .36em; border-radius: .5em; } .tv .who { color: #a9a9b0; } .tv:has(img) { align-items: start; } .tv:has(img) > span { padding-top: .75em; } .tv img { display: block; margin: .3em 0; height: auto; max-width: 100%; }
.sung { opacity: .5; } .song .cue { font-size: 1.18em; font-weight: 600; letter-spacing: -.01em; margin-bottom: .5em; } .song h1 { margin: 0 0 .1em; } .song .by { color: var(--soft); margin: 0 0 2em; }
small { font-size: .7em; opacity: .75; } h2 { font-size: 1.15em; margin: 2.2em 0 1em; }
@media (prefers-color-scheme: dark) { .tv > div { background: #000; } }`;

export interface Track { name?: string; cues: Cue[] }
export interface Extra { title?: string; by?: string; song?: boolean; facts?: Opened['facts']; pictures?: Map<string, Picture>; also?: { name: string; view: View }[]; tv?: boolean; clock?: boolean }

const block = (cues: Cue[], tv: boolean, song: boolean) => {
  let out = '', end = cues[0]?.s ?? 0, who = ''; const hours = cues.some(c => c.s >= 3600);
  for (const c of cues) {
    const w = c.who && c.who !== who ? `<span class="who">${esc(c.who)}</span>` : ''; who = c.who ?? ''; const gap = c.s - end > (song ? 6 : 4); if (!song || c.html || c.img) end = Math.max(end, c.e ?? c.s); if (song && !c.html) continue;
    out += `<div class="cue${tv ? ' tv' : ''}${gap && out ? ' gap' : ''}"><span title="${exact(c.s)}${c.e ? ` to ${exact(c.e)}` : ''}">${short(c.s, hours)}</span><div dir="auto">${w}${c.img ? `<img src="img:${c.img.key}" alt="" style="width:${c.img.w}px">` : c.html || '\u00a0'}</div></div>`;
  }
  return out;
};

/** The whole file as something to read: when on the left, what on the right. Coloured lines stand on black, as on the screen they were made for. */
export async function script(tracks: Track[], x: Extra = {}): Promise<Opened> {
  tracks = tracks.map(t => ({ ...t, cues: t.cues.filter(c => Number.isFinite(c.s) && c.s >= -1 && c.s < 1e6 && (x.song || c.img || c.html.replace(/<[^>]*>/g, '').trim())) })).filter(t => t.cues.length); if (!tracks.length) throw new Error('There are no subtitles in this file.');
  for (const t of tracks) { for (const c of t.cues) if (!Number.isFinite(c.e ?? 0)) c.e = undefined; t.cues.sort((a, b) => a.s - b.s); if (t.cues.length > 40000) t.cues.length = 40000; }
  const all = tracks.flatMap(t => t.cues), tv = !!x.pictures || (x.tv ?? all.some(c => /style="[^"]*color:/.test(c.html))), images: Record<string, Blobby> = {};
  if (x.pictures) for (const [k, p] of x.pictures) images[k] = { type: 'image/png', data: await png(p.w, p.h, p.rgba) as Bytes };
  const head = x.title && x.song ? `<h1>${esc(x.title)}</h1><p class="by">${esc(x.by ?? '')}</p>` : '', html = `<div class="${x.song ? 'song' : 'script'}">${head}${tracks.map(t => (tracks.length > 1 && t.name ? `<h2>${esc(t.name)}</h2>` : '') + block(t.cues, tv, !!x.song)).join('')}</div>`;
  const last = all.reduce((a, c) => Math.max(a, c.e ?? c.s), 0), n = all.filter(c => c.html || c.img).length;
  return { view: { kind: 'doc', html, css: CSS, ...(x.pictures ? { images } : {}) }, facts: { Lines: n, Length: short(last), ...(tracks.length > 1 ? { Languages: tracks.map(t => t.name).filter(Boolean).join(', ') } : {}), ...x.facts }, also: x.also };
}
