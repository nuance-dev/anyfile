// Adobe Captivate projects from version 6 on: a ZIP with a small picture of every slide, the words in the text engine's own notation, and the pictures and sounds as they were brought in.
// Worked out from real projects; where things stand on a slide and when they move is in a list of objects that has no public description.
import { esc, Zip } from '../../core/bytes.ts';
import type { Blobby, Bytes, Opened, View } from '../../core/types.ts';
import { topPng } from './kit.ts';

const u32 = (b: Bytes, o: number) => (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0;
interface Raw { w: number; h: number; rgba: Uint8Array; end: number }
/** Width, height, length, then blue, green, red, alpha. */
function raw(b: Bytes, p: number): Raw | null {
  const w = u32(b, p), h = u32(b, p + 4), n = u32(b, p + 8); if (!w || !h || w > 16384 || h > 16384 || n !== w * h * 4 || p + 12 + n > b.length) return null;
  const rgba = new Uint8Array(n); for (let i = 0, q = p + 12; i < n; i += 4, q += 4) { rgba[i] = b[q + 2]; rgba[i + 1] = b[q + 1]; rgba[i + 2] = b[q]; rgba[i + 3] = b[q + 3]; } return { w, h, rgba, end: p + 12 + n };
}
/** What every new project holds for its quizzes, whether it has any or not. */
const STOCK = /^([1-5]|Question( Title)?|(Partially Correct|Correct|Incorrect|The time to answer this question has expired)[ .-]+Click anywhere or press .y. to continue\.?|You must answer the question before continuing\.|Review (Area|Quiz)|Question X of Y|Submit( All)?|Back|Clear|Skip|Continue|Column [12]|(Somewhat )?(Disagree|Agree)|Neutral|Retake Quiz|Post Result|Quiz Results|(You Scored|Maximum Score|Correct Questions|Total Questions|Accuracy|Attempts):|(max-)?score|(correct|total)-(questions|attempts)|percent|>>|<<|Try again|Double click to add .*|Type the caption text here\.?)$/i;
/** Words end with a return there; names of fonts and styles do not. */
function words(b: Bytes): string[] {
  const out: string[] = [], seen = new Set<string>();
  for (let i = 0; i + 4 < b.length; i++) {
    if (b[i] !== 0x28 || b[i + 1] !== 0xfe || b[i + 2] !== 0xff) continue; const d: number[] = []; i += 3;
    while (i < b.length && b[i] !== 0x29) { if (b[i] === 0x5c) i++; d.push(b[i++]); }
    let s = ''; for (let k = 0; k + 1 < d.length; k += 2) s += String.fromCharCode(d[k] << 8 | d[k + 1]); if (!/\r$/.test(s)) continue;
    s = s.replace(/[\r\x03]/g, '\n').replace(/[\0-\x08\x0b-\x1f]/g, '').trim(); if (s && !seen.has(s) && !STOCK.test(s)) { seen.add(s); out.push(s); }
  }
  return out;
}
export async function captivate(b: Bytes): Promise<Opened> {
  const z = new Zip(b), images: Record<string, Blobby> = {}, get = async (n: string) => z.has(n) ? z.read(n).catch(() => null) : null, png = async (r: { w: number; h: number; rgba: Uint8Array }) => ({ type: 'image/png', data: await topPng(r) });
  const html: string[] = [], put = (k: string, d: Blobby, w: number, h?: number) => { images[k] = d; return `<img src="img:${k}" alt="" width="${w}"${h ? ` height="${h}"` : ''}>`; };
  const t = await get('thumbnails.cpth'); let slides = 0;
  if (t) { const n = Math.min(u32(t, 0), 2000), row: string[] = []; let p = 8; while (slides < n && p < t.length) { let r: Raw | null = null; for (let k = 0; k < 9 && !r; k++) r = raw(t, p + k); if (!r) break; row.push(`<figure>${put(`slide${++slides}`, await png(r), r.w * 1.5)}<figcaption>${slides}</figcaption></figure>`); p = r.end + 4; } if (row.length) html.push(`<div class="cp">${row.join('')}</div>`); }
  const sounds: { name: string; view: View }[] = [], pics: string[] = [], sizes = new Set<string>(), late: Bytes[] = []; let budget = 80e6;
  for (const path of z.entries.keys()) {
    if (!/^(un)?compressed_data\//.test(path) || budget <= 0) continue; const d = await get(path); if (!d || d.length < 16) continue; const k = `pic${pics.length}`;
    if (d[0] === 0x89 && d[1] === 0x50) { const w = d[18] << 8 | d[19], h = d[22] << 8 | d[23]; sizes.add(`${w}x${h}`); if (w > 8 && h > 8) pics.push(put(k, { type: 'image/png', data: d }, Math.min(w, 640))); budget -= d.length; }
    else if (d[0] === 0xff && d[1] === 0xd8) { pics.push(put(k, { type: 'image/jpeg', data: d }, 640)); budget -= d.length; }
    else if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/.test(String.fromCharCode(...d.subarray(0, 300)))) { pics.push(put(k, { type: 'image/svg+xml', data: d }, 120)); budget -= d.length; }
    else if (d[0] === 0x52 && d[1] === 0x49 && d[8] === 0x57 || d[0] === 0x49 && d[1] === 0x44 && d[2] === 0x33) { if (sounds.length < 12) sounds.push({ name: `Sound ${sounds.length + 1}`, view: { kind: 'audio', blob: { type: d[0] === 0x52 ? 'audio/wav' : 'audio/mpeg', data: d } } }); budget -= d.length; }
    else if (d[0] === 0x50 && d[1] === 0x4b) late.push(d);
  }
  /* Most pictures lie there twice, once as they came and once unpacked */
  for (const d of late) { const y = new Zip(d), n = y.list()[0]?.path; if (!n || (y.entries.get(n)?.size ?? 0) > 120e6) continue; const x = await y.read(n).catch(() => null), r = x && !sizes.has(`${u32(x, 0)}x${u32(x, 4)}`) ? raw(x, 0) : null; if (r) { sizes.add(`${r.w}x${r.h}`); pics.push(put(`pic${pics.length}`, await png(r), Math.min(r.w, 640))); } }
  if (pics.length) html.push(`<h2>Pictures</h2><div class="cp">${pics.join('')}</div>`);
  const s = await get('text.cptd'), said = s ? words(s) : []; if (said.length) html.push(`<h2>Words</h2>${said.map(w => `<p>${esc(w).replace(/\n/g, '<br>')}</p>`).join('')}`);
  if (!html.length) throw new Error('This Captivate project is empty.');
  const i = await get('info.cpi'), made = i ? /^\D*(\d+(\.\d+)+)/.exec(String.fromCharCode(...i.filter((c, k) => k < 60 && c > 31 && c < 127)).replace(/\.\.+/g, '.'))?.[1] : undefined;
  return { view: { kind: 'doc', html: html.join('\n'), images, css: '.cp{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start;margin:0 0 2em}.cp figure{margin:0}.cp figcaption{font-size:12px;opacity:.5;margin-top:4px}.cp img{max-width:100%;height:auto;border-radius:4px}.cp figure img{box-shadow:0 0 0 1px rgba(128,128,128,.25)}' }, also: sounds.length ? sounds : undefined, facts: { Slides: slides ? `${slides}, as the small pictures in the file` : undefined, Pictures: pics.length || undefined, Sounds: sounds.length || undefined, Made: made ? `Captivate ${made}` : undefined, 'Not shown': 'how things move on the slides' } };
}
