// Gregorian chant written in GABC (https://gregorio-project.github.io/gabc/), drawn as square notes on four lines.
import { esc } from '../../core/bytes.ts';
import type { Opened, Page } from '../../core/types.ts';

const G = 9, WIDE = 860, LEFT = 20, RIGHT = WIDE - 20, INK = '#111', RED = '#a8262a', TEXT = 19;
interface Note { at: number; shape: 'punctum' | 'diamond' | 'virga' | 'quilisma' | 'oriscus' | 'stropha' | 'small'; dots: number; over: boolean; ictus: boolean; gap: number }
type Glyph = { kind: 'notes'; notes: Note[] } | { kind: 'sign'; sign: '♭' | '♮' | '♯'; at: number } | { kind: 'bar'; bar: string } | { kind: 'clef'; clef: string };
interface Syllable { text: string; red: boolean; italic: boolean; word: boolean; glyphs: Glyph[] }

const pitch = (c: string) => c.toLowerCase().charCodeAt(0) - 97;
/** The height of a pitch above the top line, going down. The four lines are d, f, h and j. */
const level = (at: number) => (9 - at) * G / 2;
const width = (s: string, size = TEXT) => { let n = 0; for (const c of s) n += /[iljtfrI.,:;'’!|()\-]/.test(c) ? .31 : /[mwMWŒœæÆ—]/.test(c) ? .78 : c === ' ' ? .25 : /[A-ZÀ-Þ℣℟]/.test(c) ? .68 : /\p{M}/u.test(c) ? 0 : .47; return n * size; };

function neumes(body: string, left: Set<string>): Glyph[] {
  const out: Glyph[] = []; let notes: Note[] = [], gap = 0, i = 0; const end = () => { if (notes.length) out.push({ kind: 'notes', notes }); notes = []; gap = 0; };
  const first = body.split('|')[0]; if (body.includes('|')) left.add('old neumes over the staff');
  const s = first.replace(/\[[^\]]*\]/g, () => { left.add('layout marks'); return ''; });
  while (i < s.length) {
    const c = s[i], rest = s.slice(i), clef = /^([cf])(b?)([1-4])/.exec(rest), sign = /^([a-m])([xy#])\??/i.exec(rest);
    if (clef && !notes.length) { out.push({ kind: 'clef', clef: clef[0] }); i += clef[0].length; continue; }
    if (sign) { end(); out.push({ kind: 'sign', sign: sign[2] === 'x' ? '♭' : sign[2] === 'y' ? '♮' : '♯', at: pitch(sign[1]) }); i += sign[0].length; continue; }
    if (/^[a-m]\+/.test(rest)) { i += 2; continue; }
    if (/[a-mA-M]/.test(c)) { notes.push({ at: pitch(c), shape: c < 'a' ? 'diamond' : 'punctum', dots: 0, over: false, ictus: false, gap }); gap = 0; i++; if (/[012]/.test(s[i] ?? '') && c < 'a') i++; continue; }
    const last = notes[notes.length - 1], bar = /^(::|[,;:`])[0-9_']*/.exec(rest);
    if (bar) { end(); out.push({ kind: 'bar', bar: bar[1] }); i += bar[0].length; continue; }
    if (c === '/') { gap += G * .55; if (s[i + 1] === '0') i++; } else if (c === ' ') gap += G * .9; else if (c === '!' || c === '@' || c === '-') { /* keeps notes together, as they are */ }
    else if (last) {
      if (c === '.') last.dots++; else if (c === '_') { last.over = true; while (/[0-5]/.test(s[i + 1] ?? '')) i++; } else if (c === "'") { last.ictus = true; if (/[01]/.test(s[i + 1] ?? '')) i++; }
      else if (c === 'v' || c === 'V') last.shape = 'virga'; else if (c === 'w' || c === 'W') last.shape = 'quilisma'; else if (c === 'o' || c === 'O') last.shape = 'oriscus'; else if (c === 's') { if (last.shape === 'stropha') { const again: Note = { ...last, gap: 0, dots: 0 }; notes.push(again); } last.shape = 'stropha'; }
      else if (/[~<>]/.test(c)) { if (last.shape === 'punctum') last.shape = 'small'; }
      else if (/[rR=]/.test(c)) left.add('hollow notes');
      if (c === 'v' && s[i + 1] === 'v') notes.push({ ...last, dots: 0, gap: 0 });
    }
    i++;
  }
  end(); return out;
}

const SPECIAL: Record<string, string> = { 'V/': '℣', 'R/': '℟', 'A/': 'Ⱥ', 'Vbar': '℣', 'Rbar': '℟', '*': '*', '+': '†', "'æ": 'ǽ', "'ae": 'ǽ', "'œ": 'œ́', "'oe": 'œ́', ae: 'æ', oe: 'œ', AE: 'Æ', OE: 'Œ' };
function words(raw: string) {
  const red = /<c>|<sp>[VRA](?:\/|bar)/.test(raw);
  const t = raw.replace(/<sp>([^<]*)<\/sp>/g, (_, s: string) => SPECIAL[s] ?? s).replace(/<v>[^<]*<\/v>/g, v => v.replace(/<\/?v>|\\[a-zA-Z]+|[{}$]/g, '')).replace(/<alt>[^<]*<\/alt>/g, '').replace(/<[^<>]{0,40}>/g, '').replace(/[{}]/g, '').replace(/\\(.)/g, '$1').replace(/\s+/g, ' ');
  return { text: t, red, italic: /<i>/.test(raw) };
}

/** Square notes of one neume. Two rising notes stand one above the other, the rest follow side by side, joined by thin strokes. */
function square(n: Note[], x0: number, y0: number, draw: boolean): { svg: string; w: number; low: number; first: number } {
  let svg = '', x = x0, low = 0; const w = G * 1.05, h = G * .78;
  const pod = n.length === 2 && n[1].at > n[0].at && n.every(k => k.shape !== 'diamond') && !n[1].gap;
  n.forEach((k, i) => {
    const prev = n[i - 1]; if (i) x += pod ? 0 : k.gap ? w + k.gap : k.shape === 'diamond' || prev.shape === 'diamond' ? w * .98 : w * (prev.shape === k.shape && k.shape === 'stropha' ? 1.12 : .97);
    const y = y0 + level(k.at), joined = i > 0 && !k.gap && !pod && k.shape !== 'diamond' && prev.shape !== 'diamond' && Math.abs(k.at - prev.at) > 0; low = Math.max(low, level(k.at));
    if (!draw) return; const f = (v: number) => v.toFixed(1);
    if (joined) svg += `<path d="M${f(x)} ${f(y0 + level(prev.at))}V${f(y)}" stroke="${INK}" stroke-width="1.1"/>`;
    if (pod && i) svg += `<path d="M${f(x + w - .5)} ${f(y0 + level(prev.at))}V${f(y)}" stroke="${INK}" stroke-width="1.1"/>`;
    const falls = i === 0 && n.length > 1 && n[1].at < k.at && !n[1].gap && k.shape !== 'diamond' && n[1].shape !== 'diamond';
    if (k.shape === 'virga' || falls) { const sx = falls && k.shape !== 'virga' ? x + .5 : x + w - .5; svg += `<path d="M${f(sx)} ${f(y)}v${f(G * 1.9)}" stroke="${INK}" stroke-width="1.1"/>`; }
    if (k.shape === 'diamond') svg += `<path d="M${f(x + w / 2)} ${f(y - h * .72)}l${f(w * .5)} ${f(h * .72)}l${f(-w * .5)} ${f(h * .72)}l${f(-w * .5)} ${f(-h * .72)}Z" fill="${INK}"/>`;
    else if (k.shape === 'quilisma') { const s = w / 3; svg += `<path d="M${f(x)} ${f(y - h * .2)}l${f(s / 2)} ${f(-h * .45)}l${f(s / 2)} ${f(h * .45)}l${f(s / 2)} ${f(-h * .45)}l${f(s / 2)} ${f(h * .45)}l${f(s / 2)} ${f(-h * .45)}l${f(s / 2)} ${f(h * .45)}v${f(h * .55)}l${f(-s / 2)} ${f(-h * .3)}l${f(-s / 2)} ${f(h * .3)}l${f(-s / 2)} ${f(-h * .3)}l${f(-s / 2)} ${f(h * .3)}l${f(-s / 2)} ${f(-h * .3)}l${f(-s / 2)} ${f(h * .3)}Z" fill="${INK}"/>`; }
    else if (k.shape === 'oriscus') svg += `<path d="M${f(x)} ${f(y - h * .15)}q${f(w * .25)} ${f(-h * .6)} ${f(w * .5)} ${f(-h * .15)}t${f(w * .5)} ${f(-h * .15)}v${f(h * .6)}q${f(-w * .25)} ${f(h * .6)} ${f(-w * .5)} ${f(h * .15)}t${f(-w * .5)} ${f(h * .15)}Z" fill="${INK}"/>`;
    else if (k.shape === 'stropha') svg += `<path d="M${f(x)} ${f(y - h * .1)}l${f(w * .45)} ${f(-h * .5)}l${f(w * .5)} ${f(h * .55)}l${f(-w * .15)} ${f(h * .6)}l${f(-w * .32)} ${f(-h * .35)}Z" fill="${INK}"/>`;
    else { const z = k.shape === 'small' ? .68 : 1; svg += `<path d="M${f(x)} ${f(y - h * z / 2)}q${f(w * z / 2)} ${f(h * .16)} ${f(w * z)} 0v${f(h * z)}q${f(-w * z / 2)} ${f(-h * .16)} ${f(-w * z)} 0Z" fill="${INK}"/>`; }
    for (let d = 0; d < Math.min(k.dots, 2); d++) svg += `<circle cx="${f(x + w + G * .45)}" cy="${f(y + (k.at % 2 ? -G * .28 : 0) + (k.dots > 1 && d ? G : 0))}" r="1.6" fill="${INK}"/>`;
    if (k.over) svg += `<path d="M${f(x - .5)} ${f(y - G * .8)}h${f(w + 1)}" stroke="${INK}" stroke-width="1.2"/>`;
    if (k.ictus) svg += `<path d="M${f(x + w / 2)} ${f(y + G * .62)}v${f(G * .5)}" stroke="${INK}" stroke-width="1.1"/>`;
  });
  const dots = n[n.length - 1]?.dots || (pod && n[0].dots) ? G * .8 : 0;
  return { svg, w: x - x0 + w + dots, low, first: w / 2 };
}
function clefs(clef: string, x: number, y0: number) {
  const y = y0 + level(3 + 2 * (Number(clef.slice(-1)) - 1)), f = (v: number) => v.toFixed(1), c = (x: number) => `<path d="M${f(x + 6)} ${f(y - G * .95)}q-6 0 -6 ${f(G * .55)}v${f(G * .8)}q0 ${f(G * .55)} 6 ${f(G * .55)}v${f(-G * .55)}q-2.5 0 -2.5 -2.5v${f(-G * .3)}q0 -2.5 2.5 -2.5Z" fill="${INK}"/>`;
  return (clef[0] === 'f' ? `<path d="M${f(x)} ${f(y - 3.5)}h7v7h-5.8v${f(G * 1.3)}h-1.2Z" fill="${INK}"/>` + c(x + 9) : c(x)) + (clef.includes('b') ? `<text x="${f(x + (clef[0] === 'f' ? 17 : 8))}" y="${f(y + 1)}" font-size="17" fill="${INK}">♭</text>` : '');
}

export function chant(source: string): Opened {
  const split = /^%%[ \t]*\r?$/m.exec(source); if (!split) throw new Error('Missing GABC header.');
  const head = new Map<string, string>(); for (const m of source.slice(0, split.index).matchAll(/^([\w-]+)\s*:\s*([^;]*);/gm)) if (!head.has(m[1])) head.set(m[1], m[2].trim());
  const body = source.slice(split.index + split[0].length).replace(/^%.*$/gm, '').trim(), left = new Set<string>();
  const items: Syllable[] = []; let notes = 0, pos = 0;
  while (pos < body.length) {
    const open = body.indexOf('(', pos), close = open < 0 ? -1 : body.indexOf(')', open); if (close < 0) break; if (items.length >= 6000) throw new Error('This chant is too long.');
    const raw = body.slice(pos, open), t = words(raw), glyphs = neumes(body.slice(open + 1, close), left); notes += glyphs.reduce((n, g) => n + (g.kind === 'notes' ? g.notes.length : 0), 0); if (notes > 30000) throw new Error('This chant is too long.');
    items.push({ text: t.text.trim(), red: t.red, italic: t.italic, word: /^\s/.test(t.text) || !items.length || !t.text.trim(), glyphs }); pos = close + 1;
  }
  if (!notes) throw new Error('This chant contains no notes.');

  // The first letter stands large before the first line, as in printed books.
  const start = items.find(s => s.text); let initial = '';
  if (start && !start.red && /^\p{L}/u.test(start.text) && head.get('initial-style') !== '0') { initial = [...start.text][0]; start.text = [...start.text].slice(1).join(''); }
  const title = head.get('name') || 'Chant', pages: Page[] = [], f = (v: number) => v.toFixed(1); let svg = '', top = 92, pageNo = 0;
  const under = [head.get('office-part'), head.get('mode') && `Mode ${head.get('mode')}`].filter(Boolean).join(' · ');
  svg = `<text x="${WIDE / 2}" y="40" text-anchor="middle" font-size="26" fill="${INK}">${esc(title.slice(0, 90))}</text>` + (under ? `<text x="${WIDE / 2}" y="64" text-anchor="middle" font-size="15" fill="#666">${esc(under.slice(0, 120))}</text>` : '');
  const flush = () => { const h = top + 24; pages.push({ w: WIDE, h, name: pageNo ? `${pageNo + 1}` : title, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDE} ${f(h)}" font-family="'Times New Roman',Times,serif"><rect width="100%" height="100%" fill="#fff"/>${svg}</svg>` }); pageNo++; svg = ''; top = 30; };

  let clef = 'c4', line: { s: Syllable; x: number; at: number }[] = [], x = 0, from = LEFT, big = initial;
  const sizes = (s: Syllable) => { let w = 0; for (const g of s.glyphs) w += (w ? G * .7 : 0) + (g.kind === 'notes' ? square(g.notes, 0, 0, false).w : g.kind === 'sign' ? 7 : g.kind === 'bar' ? (g.bar === '::' ? 6 : 2) : 16); return w; };
  const begin = () => { from = LEFT + (big ? width(big, 66) + 10 : 0); x = from + (clef[0] === 'f' ? 30 : 18) + (clef.includes('b') ? 9 : 0); };
  const next = (k: number) => { for (let i = k; i < items.length; i++) for (const g of items[i].glyphs) if (g.kind === 'notes') return g.notes[0].at; };
  function emit(k: number, last: boolean) {
    if (!line.length) return; let low = 3 * G, high = 0; for (const { s } of line) for (const g of s.glyphs) if (g.kind === 'notes') for (const n of g.notes) { low = Math.max(low, level(n.at)); high = Math.min(high, level(n.at)); }
    const tall = -high + low + 62; if (top + tall > 1180 && svg) flush(); const y = top - high + 8, text = y + low + 30, stop = last ? Math.min(RIGHT, line[line.length - 1].x + sizes(line[line.length - 1].s) + 6) : RIGHT;
    for (let i = 0; i < 4; i++) svg += `<path d="M${f(from)} ${f(y + i * G)}H${f(stop)}" stroke="${RED}" stroke-width=".9" opacity=".75"/>`;
    if (big) { svg += `<text x="${LEFT}" y="${f(text)}" font-size="66" fill="${INK}">${esc(big)}</text>`; }
    svg += clefs(now, from + 3, y);
    line.forEach(({ s, x, at }, i) => {
      let gx = x; for (const g of s.glyphs) {
        if (gx > x) gx += G * .7;
        if (g.kind === 'notes') { const r = square(g.notes, gx, y, true); svg += r.svg; for (const [j, n] of g.notes.entries()) if (n.at < 2 || n.at > 10) for (let a = n.at > 10 ? 11 : 1; n.at > 10 ? a <= n.at : a >= n.at; a += n.at > 10 ? 2 : -2) svg += `<path d="M${f(gx + Math.min(j * G, r.w - G) - 3)} ${f(y + level(a))}h${f(G + 6)}" stroke="${RED}" stroke-width=".9" opacity=".75"/>`; gx += r.w; }
        else if (g.kind === 'sign') { svg += `<text x="${f(gx - 1)}" y="${f(y + level(g.at) + 5)}" font-size="17" fill="${INK}">${g.sign}</text>`; gx += 7; }
        else if (g.kind === 'clef') { svg += clefs(g.clef, gx, y); gx += 16; }
        else { const bars: Record<string, [number, number]> = { '`': [-.5, .25], ',': [-.5, .5], ';': [.5, 2.5], ':': [0, 3], '::': [0, 3] }, [a, b] = bars[g.bar]; svg += `<path d="M${f(gx)} ${f(y + a * G)}V${f(y + b * G)}${g.bar === '::' ? `M${f(gx + 4)} ${f(y)}V${f(y + 3 * G)}` : ''}" stroke="${INK}" stroke-width="1.1"/>`; gx += g.bar === '::' ? 6 : 2; }
      }
      if (s.text) svg += `<text x="${f(at)}" y="${f(text)}" font-size="${TEXT}"${s.italic ? ' font-style="italic"' : ''} fill="${s.red ? RED : INK}" xml:space="preserve">${esc(s.text)}</text>`;
      // A syllable of the same word further on: a hyphen halfway.
      const after = line[i + 1], end = at + width(s.text); if (s.text && after && !after.s.word && after.s.text) { if (after.at - end > 5) svg += `<text x="${f((end + after.at) / 2 - 3)}" y="${f(text)}" font-size="${TEXT}" fill="${INK}">-</text>`; }
      else if (s.text && !after && items[k] && !items[k].word && items[k].text) svg += `<text x="${f(end + 1)}" y="${f(text)}" font-size="${TEXT}" fill="${INK}">-</text>`;
    });
    // At the end of a line, a small sign says where the next one begins.
    const to = last ? undefined : next(k); if (to !== undefined) svg += `<path d="M${RIGHT - 6} ${f(y + level(to) - 3)}h3v${f(G * .8)}h-3ZM${RIGHT - 3} ${f(y + level(to))}v${f(-G * 1.4)}" fill="${INK}" stroke="${INK}" stroke-width=".8"/>`;
    top += tall + 6; line = []; big = '';
  }
  let now = clef, ending = 0, first = true;
  items.forEach((s, k) => {
    const c = s.glyphs[0]; if (c?.kind === 'clef' && s.glyphs.length === 1 && !s.text && (first || !line.length)) { clef = now = c.clef; if (first) begin(); first = false; return; }
    if (first) { begin(); first = false; }
    const w = sizes(s), tw = width(s.text), bar = s.glyphs.length > 0 && s.glyphs.every(g => g.kind === 'bar');
    let gx = x + (s.word ? G * 1.3 : G * .8); const lead = s.glyphs[0]?.kind === 'notes' && tw ? Math.min(tw / 2, 11) - G / 2 : 0; let at = gx - lead; const need = ending + (s.word ? 8 : .5); if (s.text && at < need) { gx += need - at; at = need; }
    if (line.length && (Math.max(gx + w, at + tw) > RIGHT - 14) && !(bar && gx + w < RIGHT - 2)) { emit(k, false); now = clef; begin(); gx = x + G * .8; at = Math.max(from, gx - lead); ending = 0; }
    line.push({ s, x: gx, at }); x = gx + w; if (s.text) ending = at + tw;
    for (const g of s.glyphs) if (g.kind === 'clef') clef = g.clef;
  });
  emit(items.length, true); flush();
  return { view: { kind: 'pages', pages }, facts: { Title: title, 'Office part': head.get('office-part'), Mode: head.get('mode'), Book: head.get('book'), Notes: notes, Omitted: left.size ? [...left].join(', ') : undefined },
    also: [{ name: 'Source', view: { kind: 'text', text: source, wrap: true } }] };
}
