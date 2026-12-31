import type { Opened } from '../../core/types.ts';
import { linesOf, many, table } from './base.ts';
import { clip, f1, say, SOFT, svg } from './draw.ts';
import { plain } from './seqs.ts';

interface Motif { name: string; note?: string; letters: string; p: number[][]; bg: number[] }
const NT: Record<string, string> = { A: '#2ba84a', C: '#2f78ea', G: '#f0a202', T: '#dc4450', U: '#dc4450' }, AA: Record<string, string> = {}; for (const [s, c] of [['GSTYC', '#2ba84a'], ['NQ', '#8a4fd0'], ['KRH', '#2f78ea'], ['DE', '#dc4450'], ['AVLIPWFM', '#33353d']] as const) for (const x of s) AA[x] = c;
/** Letters as tall as what they tell: two bits for a base that never changes. */
function logo(m: Motif): { svg: string; w: number; h: number } {
  const n = m.letters.length, max = n <= 4 ? 2 : Math.log2(20), cw = n <= 4 ? 34 : 24, per = Math.max(1, Math.min(m.p.length, n <= 4 ? 40 : 50)), rows = Math.ceil(m.p.length / per), colH = 150, rh = colH + 46, L = 52, W = Math.max(420, L + per * cw + 30), T = m.note ? 78 : 58, H = T + rows * rh + 6, body = [say(L, 30, clip(m.name, W - L - 30, 17), { size: 17, weight: 600 })]; if (m.note) body.push(say(L, 50, clip(m.note, W - L - 30, 12.5), { size: 12.5, fill: SOFT }));
  const info = m.p.map(c => { let h = 0; for (const p of c) if (p > 0) h -= p * Math.log2(p); return Math.max(0, Math.log2(n) - h); }), top = n <= 4 ? max : Math.max(1, Math.ceil(Math.max(...info)));
  for (let r = 0; r < rows; r++) {
    const y0 = T + r * rh + colH; for (let v = 0; v <= top; v++) body.push(`<path d="M${L - 4} ${f1(y0 - v / top * colH)}h-5" stroke="#b9bbc3"/>`, say(L - 13, y0 - v / top * colH + 4, String(v), { size: 11, fill: SOFT, anchor: 'end' })); body.push(`<path d="M${L - 4} ${T + r * rh}V${y0}" stroke="#b9bbc3"/>`); if (!r) body.push(say(16, y0 - colH / 2, 'bits', { size: 11, fill: SOFT, anchor: 'middle', turn: -90 }));
    for (let i = r * per; i < Math.min(m.p.length, (r + 1) * per); i++) { const x = L + (i - r * per) * cw; let y = y0; const o = m.p[i].map((p, k) => [p, m.letters[k]] as const).filter(([p]) => p > .001).sort((a, b) => a[0] - b[0]); for (const [p, c] of o) { const h = p * info[i] / top * colH; if (h < .6) continue; body.push(`<text transform="translate(${f1(x + cw / 2)} ${f1(y)}) scale(1 ${f1(h / 71.6)})" font-size="100" font-weight="700" font-family="Arial,Helvetica,'Liberation Sans',sans-serif" text-anchor="middle" fill="${(n <= 4 ? NT : AA)[c] ?? '#8b8d96'}" textLength="${cw - 1.5}" lengthAdjust="spacingAndGlyphs">${c}</text>`); y -= h; } if (n <= 4 && per <= 40 || (i + 1) % 5 === 0 || !i) body.push(say(x + cw / 2, y0 + 16, String(i + 1), { size: 10.5, fill: SOFT, anchor: 'middle' })); }
  } return { svg: svg(W, H, body.join('')), w: W, h: H };
}
function show(list: Motif[], facts: Record<string, string | undefined>, text: string): Opened {
  list = list.filter(m => m.p.length); if (!list.length) throw new Error('no motifs'); const cap = list.slice(0, 200), cols = cap.length > 12 ? 3 : cap.length > 4 ? 2 : 1, ys = new Array(cols).fill(0), d = cap.map(logo), w = Math.max(...d.map(x => x.w)), boards = d.map((b, i) => { const c = i % cols, y = ys[c]; ys[c] += b.h + 40; return { x: c * (w + 40), y, w: b.w, h: b.h, svg: b.svg }; }); if (list.length > 200) facts.Shown = `200 of ${many(list.length)}`;
  const one = list[0], also = [...(list.length === 1 ? [{ name: 'Numbers', view: table('Letters', ['Place', ...one.letters], one.p.map((c, i) => [i + 1, ...c.map(v => +v.toFixed(4))])) }] : []), { name: 'Source', view: plain(text) }]; return { view: { kind: 'boards', boards }, facts, also };
}
export function showMeme(text: string): Opened {
  const letters = /^ALPHABET=\s*(\S+)/m.exec(text)?.[1] ?? (/^ALPHABET\b.*"?DNA/m.test(text) ? 'ACGT' : /^ALPHABET\b.*"?RNA/m.test(text) ? 'ACGU' : /^ALPHABET\b.*(?:PROTEIN)/im.test(text) ? 'ACDEFGHIKLMNPQRSTVWY' : 'ACGT'), list: Motif[] = []; let cur: Motif | null = null, need = 0, name = ''; let note = '';
  for (const l of linesOf(text)) { let m; if ((m = /^\s*MOTIF\s+(.+?)\s*$/.exec(l))) { const a = m[1].replace(/\s+(?:MEME-\d+\s+)?(?:width|w)\s*=.*$/i, '').trim().split(/\s+/); name = a.length > 1 && !/^MEME-?\d*$/i.test(a[1]) ? a.slice(1).join(' ') : a[0]; note = a.length > 1 && name !== a[0] ? a[0] : ''; } else if ((m = /letter-probability matrix:(.*)/.exec(l))) { need = +(/\bw=\s*(\d+)/.exec(m[1])?.[1] ?? 1e4); const s = /nsites=\s*([\d.]+)/.exec(m[1])?.[1], e = /E=\s*(\S+)/.exec(m[1])?.[1]; cur = { name, note: [note, s && `${many(Math.round(+s))} sites`, e && +e && `E ${e}`].filter(Boolean).join('   '), letters, p: [], bg: [] }; list.push(cur); } else if (cur && need) { const v = l.trim().split(/\s+/).map(Number); if (v.length === letters.length && v.every(x => x >= 0 && x <= 1.01)) { cur.p.push(v); if (cur.p.length >= need) cur = null; } else if (l.trim() && cur.p.length) cur = null; } }
  return show(list, { Motifs: many(list.length), Kind: letters.length > 4 ? 'Protein' : letters.includes('U') ? 'RNA' : 'DNA' }, text);
}
export function showHmm(text: string): Opened {
  const list: Motif[] = [], facts: Record<string, string | undefined> = {}; let two = false;
  for (const part of text.split(/^\/\/\s*$/m)) {
    if (!/^HMM\s/m.test(part)) continue; const g = (k: string) => new RegExp(`^${k}\\s+(.*?)\\s*$`, 'm').exec(part)?.[1], at = part.search(/^HMM\s/m), lines = [...linesOf(part.slice(at))], letters = lines[0].trim().split(/\s+/).slice(1).join(''); two = /^HMMER2/m.test(part); if (![4, 20].includes(letters.length)) continue; const p: number[][] = [], nul = two ? (g('NULE') ?? '').split(/\s+/).map(v => 2 ** (+v / 1000) / letters.length) : [];
    for (const l of lines.slice(2)) { const m = /^\s+(\d+)\s+(.*)$/.exec(l); if (!m) continue; const v = m[2].trim().split(/\s+/).slice(0, letters.length).map(x => x === '*' ? Infinity : +x); if (+m[1] !== p.length + 1 || v.length < letters.length) continue; const q = v.map((x, i) => two ? (nul[i] || 1 / letters.length) * 2 ** (x / 1000) : Math.exp(-x)), s = q.reduce((a, b) => a + b, 0); p.push(q.map(x => x / s)); if (p.length >= 20000) break; }
    const name = g('NAME') ?? 'Profile', d = g('DESC'); list.push({ name: d && d !== name ? `${name}  ${d}` : name, note: [g('ACC'), `${many(p.length)} places`, +g('NSEQ')! > 0 && `from ${many(+g('NSEQ')!)} sequences`].filter(Boolean).join('   '), letters, p, bg: [] }); if (list.length > 300) break;
  } facts.Profiles = many(list.length); if (list[0]) facts.Kind = list[0].letters.length > 4 ? 'Protein' : list[0].letters.includes('U') ? 'RNA' : 'DNA'; return show(list, facts, text);
}
