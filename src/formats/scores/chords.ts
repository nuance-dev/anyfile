// Songs written as words with chords, and tablature typed by hand.
import { esc, Xml } from '../../core/bytes.ts';
import type { Opened } from '../../core/types.ts';

const CSS = `.song{max-width:46em;margin:0 auto;font-size:17px;line-height:1.5}.song h1{margin:0 0 .1em;font-size:1.9em;line-height:1.2}.song .by{margin:0 0 .3em;opacity:.7}.song .key{margin:0 0 1.6em;opacity:.6;font-size:.85em}
.song section{margin:0 0 1.4em;break-inside:avoid}.song .name{font-size:.78em;font-weight:600;letter-spacing:.02em;opacity:.55;margin:0 0 .35em}.song .chorus{border-left:2px solid currentColor;border-left-color:rgb(128 128 128/.45);padding-left:1em}.song .line{min-height:1.5em}.song .line.has{padding-top:.1em}
.song .bit{display:inline-block;vertical-align:bottom;white-space:pre}.song .bit b{display:block;font-size:.82em;line-height:1.35;height:1.35em;color:#c2410c;font-weight:650;padding-right:.45em}.song .note{font-style:italic;opacity:.7}.song pre,.tab{font:13px/1.32 ui-monospace,Menlo,Consolas,monospace;white-space:pre;overflow-x:auto;margin:0;background:none;padding:0}.tab b{color:#c2410c;font-weight:650}.tab i{font-style:normal;opacity:.55}
@media (prefers-color-scheme:dark){.song .bit b,.tab b{color:#fb923c}}`;
interface Section { name?: string; kind?: string; lines: string[] }
interface Sheet { title?: string; sub?: string; by?: string; key?: string; capo?: string; tempo?: string; time?: string; parts: Section[] }

const bits = (l: string) => { const m = [...l.matchAll(/([^[]*)(?:\[([^\]]*)\])?/g)].filter(x => x[0]); let chord = '', o = '', any = false, open = false; for (const x of m) { if (x[1] || chord || open) o += `<span class="bit"><b>${esc(chord) || ' '}</b>${esc(x[1]) || ' '}</span>`; open = x[2] !== undefined; chord = x[2]?.replace(/^\*/, '') ?? ''; if (chord) any = true; } if (chord) o += `<span class="bit"><b>${esc(chord)}</b> </span>`; return any ? `<div class="line has">${o}</div>` : `<div class="line">${esc(l) || ' '}</div>`; };
function page(s: Sheet, source: string): Opened {
  if (!s.parts.some(p => p.lines.length)) throw new Error('There is no song in this file.'); const meta = [s.key && `Key of ${s.key}`, s.capo && `Capo ${s.capo}`, s.time, s.tempo && `${s.tempo} beats a minute`].filter(Boolean).join(' · ');
  const body = s.parts.filter(p => p.lines.some(l => l.trim()) || p.name).map(p => { while (p.lines.length && !p.lines[p.lines.length - 1].trim()) p.lines.pop(); return `<section class="${p.kind === 'chorus' ? 'chorus' : ''}">${p.name ? `<div class="name">${esc(p.name)}</div>` : ''}${p.kind === 'tab' || p.kind === 'grid' ? `<pre>${esc(p.lines.join('\n'))}</pre>` : p.lines.map(l => l.startsWith('\u0001') ? `<div class="note">${esc(l.slice(1))}</div>` : bits(l)).join('')}</section>`; }).join('');
  const chords = new Set<string>(); for (const p of s.parts) if (p.kind !== 'tab' && p.kind !== 'grid') for (const l of p.lines) for (const m of l.matchAll(/\[([A-G][^\]\s]*)\]/g)) chords.add(m[1]);
  return { view: { kind: 'doc', html: `<div class="song">${s.title ? `<h1>${esc(s.title)}</h1>` : ''}${s.by || s.sub ? `<p class="by">${esc([s.sub, s.by].filter(Boolean).join(' · '))}</p>` : ''}<p class="key">${esc(meta)}</p>${body}</div>`, css: CSS }, also: [{ name: 'Source', view: { kind: 'text', text: source } }], facts: { Title: s.title, Artist: s.by, Key: s.key, Chords: [...chords].slice(0, 16).join(' ') || undefined } };
}

export function chordpro(text: string): Opened {
  const s: Sheet = { parts: [] }; let cur: Section = { lines: [] }, seen = 0; const next = (p: Section) => { if (cur.lines.length || cur.name) s.parts.push(cur); cur = p; };
  for (const raw of text.replace(/^\ufeff/, '').split(/\r?\n/)) {
    if (raw[0] === '#') continue; const d = /^\s*\{\s*([\w-]+)\s*(?:[:\s]\s*(.*?))?\s*\}\s*$/.exec(raw);
    if (!d) { if (/\[[A-G][^\]]*\]/.test(raw)) seen++; if (!raw.trim() && !cur.kind) { if (cur.lines.length) next({ lines: [] }); } else cur.lines.push(raw); continue; }
    seen++; let [, k, v = ''] = d; k = k.toLowerCase(); let pair; if (k === 'meta' && (pair = /^(\w+)\s+(.*)$/.exec(v))) { k = pair[1].toLowerCase(); v = pair[2]; } const label = /label="([^"]*)"/.exec(v)?.[1] ?? (/=/.test(v) ? '' : v); let m;
    if (k === 'title' || k === 't') s.title = v; else if (k === 'subtitle' || k === 'st' || k === 'su') s.sub = v; else if (k === 'artist' || k === 'composer') s.by = s.by ? `${s.by}, ${v}` : v; else if (k === 'key') s.key = v; else if (k === 'capo') s.capo = v; else if (k === 'tempo') s.tempo = v; else if (k === 'time') s.time = v;
    else if (/^(c|comment|ci|cb|comment_italic|comment_box|highlight)$/.test(k)) cur.lines.push(`\u0001${v}`); else if (/^(soc|start_of_chorus)$/.test(k)) next({ kind: 'chorus', name: label || 'Chorus', lines: [] }); else if (k === 'chorus') { next({ lines: [] }); const c = s.parts.find(p => p.kind === 'chorus'); next({ kind: 'chorus', name: v || 'Chorus', lines: c ? [...c.lines] : [] }); next({ lines: [] }); }
    else if (/^(sot|start_of_tab)$/.test(k)) next({ kind: 'tab', name: label || undefined, lines: [] }); else if (/^(sog|start_of_grid)$/.test(k)) next({ kind: 'grid', name: label || undefined, lines: [] }); else if (/^(sov|sob)$/.test(k) || (m = /^start_of_(\w+)$/.exec(k))) next({ kind: 'part', name: label || (k === 'sob' || m?.[1] === 'bridge' ? 'Bridge' : k === 'sov' || m?.[1] === 'verse' ? 'Verse' : (m?.[1] ?? '').replace(/^./, c => c.toUpperCase())), lines: [] }); else if (/^(eoc|eot|eog|eov|eob|end_of_\w+)$/.test(k)) next({ lines: [] });
  }
  next({ lines: [] }); if (!seen) throw new Error('This is not a chord sheet.'); return page(s, text);
}

export function opensong(text: string): Opened {
  const x = Xml.parse(text).one('song'); if (!x?.one('lyrics')) throw new Error('This is not a song.'); const t = (k: string) => x.one(k)?.text.trim() || undefined, s: Sheet = { title: t('title'), by: t('author'), key: t('key'), capo: t('capo'), tempo: t('tempo'), time: t('time_sig'), parts: [] }; let cur: Section = { lines: [] }, over = '';
  const NAME: Record<string, string> = { V: 'Verse', C: 'Chorus', B: 'Bridge', P: 'Pre-chorus', T: 'Tag' };
  for (const l of (x.one('lyrics')!.text).replace(/^\s*\n/, '').split(/\r?\n/)) { const h = /^\s*\[(\w)(\w*)\]\s*$/.exec(l); if (h || /^\s*\[.*\]\s*$/.test(l)) { if (cur.lines.length) s.parts.push(cur); cur = { name: h ? `${NAME[h[1].toUpperCase()] ?? h[1]}${/^\d+$/.test(h[2]) ? ` ${h[2]}` : ''}${NAME[h[1].toUpperCase()] ? '' : h[2]}` : l.trim().slice(1, -1), kind: h?.[1].toUpperCase() === 'C' ? 'chorus' : 'part', lines: [] }; continue; } if (l[0] === '.') { over = l.slice(1); continue; } if (l[0] === ';' || l.startsWith('---')) continue; let w = l.replace(/^[ \d]/, ''); if (over) { for (const m of [...over.matchAll(/\S+/g)].reverse()) { w = w.padEnd(m.index); w = `${w.slice(0, m.index)}[${m[0]}]${w.slice(m.index)}`; } over = ''; } cur.lines.push(w.replace(/_/g, '').replace(/\|/g, '')); }
  if (cur.lines.length) s.parts.push(cur); return page(s, text);
}

const TABLINE = /^\s*(?:[A-Ga-g][#b]?|\d)?\s*[|:‖]+[-\dxXhpbrstv~/\\()<>[\]^*=|:.\s]*-[-\dxXhpbrstv~/\\()<>[\]^*=|:.\s\w]*$/, CHORD = /^\(?[A-G][#b]?(?:maj|min|m|M|dim|aug|sus|add|\+|°|ø|-)*\d*(?:(?:sus|add|maj|b|#|no)\d*)*(?:\/[A-G][#b]?)?\)?\*?$/;
/** Tablature as people type it, with the chords found and lit. */
export function typed(text: string): Opened {
  const lines = text.replace(/^\ufeff/, '').replace(/\t/g, '        ').split(/\r?\n/), tabs = lines.filter(l => TABLINE.test(l) && l.length > 8).length, chordish = (l: string) => { const w = l.trim().split(/\s+/); return !!w[0] && w.every(x => CHORD.test(x) || /^[|/x\-–().\d]+$/.test(x)) && w.some(x => CHORD.test(x)); };
  if (tabs < 4) throw new Error('This is not a tab.'); const html = lines.map(l => chordish(l) ? esc(l).replace(/\S+/g, w => CHORD.test(w) ? `<b>${w}</b>` : w) : TABLINE.test(l) ? esc(l).replace(/[-|]+/g, d => `<i>${d}</i>`) : esc(l)).join('\n');
  return { view: { kind: 'doc', html: `<pre class="tab">${html}</pre>`, css: CSS }, facts: { Lines: lines.length } };
}
