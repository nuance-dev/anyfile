import { ascii, decodeText, Xml } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { colour, frames, rich, run, script, short, time, type Cue, type Look, type Track } from './cues.ts';

/** Subtitles come from every country and rarely say how they were written. UTF first, then by the shape of the bytes. */
export function words(b: Bytes, korean = false): string {
  const t = decodeText(b).replace(/^\ufeff/, ''); if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return t; const s = b.subarray(0, 40000); try { new TextDecoder('utf-8', { fatal: true }).decode(b); return t; } catch { /* an older encoding */ }
  let high = 0, upper = 0, even = 0, runs = 0, n = 0, low = 0; for (let i = 0; i <= s.length; i++) { const c = s[i] ?? 0; if (c > 127) { high++; n++; if (c >= 0xc0 || c === 0xa8 || c === 0xb8) upper++; } else { if (n) { runs++; if (n % 2 === 0) even++; } n = 0; if ((c | 32) > 96 && (c | 32) < 123) low++; } }
  if (!high || t.includes('\0')) return t; const as = (e: string) => { try { return new TextDecoder(e, { fatal: true }).decode(b); } catch { return null; } };
  const kana = as('shift_jis'); if (kana && (kana.match(/[\u3041-\u30fe]/g)?.length ?? 0) > high / 8) return kana; if (korean || even === runs) { const k = as('euc-kr'); if (k && (k.match(/[\uac00-\ud7a3]/g)?.length ?? 0) > high / 3) return k; }
  const raw = ascii(b, 0, 200000), eastern = /\xec/.test(raw) && /\xf8/.test(raw) || /[a-z][\xb9\xb3\xbf][a-z]/i.test(raw) || /[a-z]\xf5/i.test(raw) && /[\xe1\xe9]/.test(raw) && !/[\xe3\xe4]/.test(raw);
  if (upper / high > .93 && high > low * .6 && high / runs > 2.2) return new TextDecoder('windows-1251').decode(b); if (even > runs * .97 && high / runs > 3) { const g = as('gb18030'); if (g && (g.match(/[\u4e00-\u9fff]/g)?.length ?? 0) > high / 3) return g; } return eastern ? new TextDecoder('windows-1250').decode(b) : t;
}
const need = (c: Cue[]) => { if (!c.length) throw new Error('There are no subtitles in this file.'); return c; };
const lines = (t: string) => t.split(/\r\n|\n|\r/);
const until = (c: Cue[], most = 6) => c.forEach((x, i) => { if (x.e === undefined && c[i + 1]) x.e = Math.min(c[i + 1].s, x.s + most); });

/* Blocks with an arrow between two times: SubRip and WebVTT */
const ARROW = /^\s*((?:\d+:)?\d+:\d+[.,:]\d+|(?:\d+:)?\d+:\d+)\s*--?>\s*((?:\d+:)?\d+:\d+[.,:]\d+|(?:\d+:)?\d+:\d+)(.*)$/, loose = (t: string) => time(t.replace(/:(\d{3})$/, '.$1'));
function srt(t: string): Cue[] {
  const L = lines(t), at: number[] = []; for (let i = 0; i < L.length; i++) if (L[i].includes('->') && ARROW.test(L[i])) at.push(i);
  return need(at.map((i, k) => { const m = ARROW.exec(L[i])!; let e = at[k + 1] ?? L.length; if (at[k + 1] && /^\s*\d+\s*$/.test(L[e - 1])) e--; return { s: loose(m[1]), e: loose(m[2]), html: rich(L.slice(i + 1, e).join('\n').trim()) }; }));
}
const VTTC: Record<string, string> = { white: '#ffffff', lime: '#00ff00', cyan: '#00ffff', red: '#ff0000', yellow: '#ffff00', magenta: '#ff00ff', blue: '#0000ff', black: '#000000' };
function vtt(t: string): Opened | Promise<Opened> {
  const sheet = [...t.matchAll(/::cue\(\s*([^)]*)\)\s*\{([^}]*)\}/g)].map(m => ({ on: m[1].trim(), c: colour(/(?:^|[;\s])color\s*:\s*([^;]+)/i.exec(m[2])?.[1]), i: /font-style\s*:\s*italic/i.test(m[2]), b: /font-weight\s*:\s*(bold|[6-9]00)/i.test(m[2]) })), cues: Cue[] = [];
  for (const block of t.replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const L = block.split('\n'), i = L.findIndex((l, k) => k < 3 && l.includes('-->') && ARROW.test(l)); if (i < 0 || /^NOTE(\s|$)/.test(L[0])) continue; const m = ARROW.exec(L[i])!; let who = '';
    const html = rich(L.slice(i + 1).join('\n').trim(), (tag, attr, _c, l) => { const [base, ...cls] = tag.split('.'); for (const c of cls) { if (VTTC[c]) l.c = VTTC[c]; if (/^bg_/.test(c) && VTTC[c.slice(3)]) l.bg = VTTC[c.slice(3)]; } if (base === 'v') who ||= attr.trim(); for (const r of sheet) if (r.on === base || cls.some(c => r.on === `.${c}` || r.on === `${base}.${c}`) || (base === 'v' && r.on.includes(`voice="${attr.trim()}"`))) { if (r.c) l.c = r.c; if (r.i) l.i = true; if (r.b) l.b = true; } });
    cues.push({ s: loose(m[1]), e: loose(m[2]), html, who });
  }
  return script([{ cues: need(cues) }]);
}

/* {start}{stop}text and [start][stop]text */
function microdvd(t: string): Cue[] {
  let fps = 23.976, all: Look = {}; const out: Cue[] = []; const code = (s: string, l: Look) => { for (const m of s.matchAll(/\{([a-z]):([^}]*)\}/gi)) { const k = m[1].toLowerCase(), v = m[2].toLowerCase(); if (k === 'y') { if (v.includes('i')) l.i = true; if (v.includes('b')) l.b = true; if (v.includes('u')) l.u = true; if (v.includes('s')) l.s = true; } else if (k === 'c') { const c = /^\$([\da-f]{2})([\da-f]{2})([\da-f]{2})$/.exec(v); if (c) l.c = `#${c[3]}${c[2]}${c[1]}`; } } return l; };
  for (const l of lines(t)) {
    const m = /^\s*\{(\d+)\}\{(\d*)\}(.*)$/.exec(l); if (!m) { const d = /^\{DEFAULT\}\{\}(.*)$/i.exec(l); if (d) all = code(d[1], {}); continue; } if (+m[1] <= 1 && /^\s*\d+([.,]\d+)?\s*$/.test(m[3])) { fps = +m[3].replace(',', '.') || fps; continue; }
    let whole: Look = { ...all }; const html = m[3].split('|').map(p => { const look = { ...whole }; for (const c of p.matchAll(/\{[a-z]:[^}]*\}/gi)) { if (/^\{[A-Z]/.test(c[0])) { whole = code(c[0], { ...whole }); Object.assign(look, whole); } else code(c[0], look); } let x = p.replace(/\{[a-z]:[^}]*\}/gi, ''); if (x[0] === '/') { look.i = true; x = x.slice(1); } return run(x, look); }).join('<br>'); out.push({ s: +m[1] / fps, e: m[2] ? +m[2] / fps : undefined, html });
  }
  until(out); return need(out);
}
function mpl2(t: string): Cue[] {
  const out: Cue[] = []; for (const l of lines(t)) { const m = /^\s*\[(\d+)\]\s*\[(\d*)\](.*)$/.exec(l); if (m) out.push({ s: +m[1] / 10, e: m[2] ? +m[2] / 10 : undefined, html: m[3].split('|').map(p => { const k: Look = {}; let x = p.trimStart(); for (; '/\\_'.includes(x[0] ?? ' '); x = x.slice(1)) if (x[0] === '/') k.i = true; else if (x[0] === '\\') k.b = true; else k.u = true; return run(x, k); }).join('<br>') }); } until(out); return need(out);
}
/** One time and one text a line; an empty text ends the one before. */
function byLine(t: string, re: RegExp, brk = /\|/g): Cue[] {
  const raw: { s: number; t: string }[] = []; for (const l of lines(t)) { const m = re.exec(l); if (m) raw.push({ s: time(m[1]), t: m[2].replace(brk, '\n').trim() }); } raw.sort((a, b) => a.s - b.s);
  const out = raw.map((r, i) => ({ s: r.s, e: raw[i + 1] ? Math.min(raw[i + 1].s, r.s + 6) : undefined, html: rich(r.t) })).filter(c => c.html); return need(out);
}
function subviewer(t: string): Cue[] {
  const out: Cue[] = [], L = lines(t), br = (s: string) => s.replace(/^\[(?:COLF|SIZE|FONT|STYLE)\].*$/gim, '').replace(/\[br\]/gi, '\n').replace(/\|/g, '\n').replace(/\[\/?[a-z]+\](?:[^,\n]*,)?/gi, '');
  for (let i = 0; i < L.length; i++) { const m = /^\s*(\d+:\d+:\d+[.,]\d+)\s*,\s*(\d+:\d+:\d+[.,]\d+)\s*$/.exec(L[i]); if (!m) continue; const b: string[] = []; while (++i < L.length && L[i].trim() && !/^\s*\d+:\d+:\d+[.,]\d+\s*,/.test(L[i])) b.push(L[i]); if (i < L.length && L[i].trim()) i--; out.push({ s: time(m[1]), e: time(m[2]), html: rich(br(b.join('\n')).trim()) }); } return need(out);
}
function subviewer1(t: string): Cue[] {
  const L = lines(t), raw: { s: number; t: string }[] = []; for (let i = 0; i < L.length; i++) { const m = /^\s*\[(\d+:\d+:\d+)\]\s*$/.exec(L[i]); if (m) { const x = L[i + 1] ?? ''; raw.push({ s: time(m[1]), t: /^\s*\[/.test(x) ? '' : x.replace(/\|/g, '\n').trim() }); } } return need(raw.map((r, i) => ({ s: r.s, e: raw[i + 1]?.s, html: rich(r.t) })).filter(c => c.html));
}
function mpsub(t: string): Opened | Promise<Opened> {
  const fps = +(/^FORMAT\s*=\s*([\d.]+)/m.exec(t)?.[1] ?? 0) || 1, title = /^TITLE\s*=\s*(.+)$/m.exec(t)?.[1].trim(), out: Cue[] = []; let at = 0;
  for (const b of t.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) { const L = b.split('\n').filter(l => l.trim() && !/^\s*#|^[A-Z]+=/.test(l)), m = /^\s*(-?[\d.]+)\s+(-?[\d.]+)\s*$/.exec(L[0] ?? ''); if (!m) continue; const s = at + +m[1] / fps, e = s + +m[2] / fps; at = e; out.push({ s, e, html: rich(L.slice(1).join('\n')) }); } return script([{ cues: need(out) }], { facts: { Title: title } });
}
function jaco(t: string): Cue[] {
  let res = 30, shift = 0; const out: Cue[] = []; const at = (s: string) => s[0] === '@' ? +s.slice(1) / res + shift : (() => { const m = /^(\d+):(\d+):(\d+)(?:\.(\d+))?$/.exec(s); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] + (m[4] ? +m[4] / res : 0) + shift : NaN; })();
  for (const l of lines(t.replace(/\\\r?\n[ \t]*/g, ''))) {
    const d = /^#\s*(T|S)(?:[A-Z]*)\s+(-?)([\d:.]+)/i.exec(l); if (d) { if (d[1].toUpperCase() === 'T') res = +d[3] || res; else shift = (d[2] ? -1 : 1) * (d[3].includes(':') ? at(d[3].padStart(0)) : +d[3]) || 0; continue; }
    const m = /^\s*(\d+:\d+:\d+(?:\.\d+)?|@\d+)\s+(\d+:\d+:\d+(?:\.\d+)?|@\d+)\s+(.*)$/.exec(l); if (!m) continue; const dir = /^(?:[VJDEFIPUC\[][^\s]{0,40}|[a-z]{1,2}\d*)\s+(.*)$/i.exec(m[3]), body = (dir && /^(v|j|d|e|f|h|i|p|u|c|r|a|\[)/i.test(m[3]) ? dir[1] : m[3]).replace(/\{[^}]*\}/g, ''); let look: Look = {}, h = '';
    for (const p of body.split(/(\\[nBINUDTbinu~{\\])/)) { if (p === '\\n') h += '<br>'; else if (/^\\[Bb]$/.test(p)) look = { ...look, b: true }; else if (/^\\[Ii]$/.test(p)) look = { ...look, i: true }; else if (/^\\[Uu]$/.test(p)) look = { ...look, u: true }; else if (p === '\\N') look = {}; else if (p[0] === '\\' && p.length === 2) h += run(p[1] === 'D' || p[1] === 'T' ? '' : p[1] === '~' ? ' ' : p[1], look); else h += run(p, look); } out.push({ s: at(m[1]), e: at(m[2]), html: h.replace(/^(?:\s*<br>)+|(?:<br>\s*)+$/g, '') });
  } return need(out);
}
function spruce(t: string): Cue[] {
  const L: Look = {}, out: Cue[] = [], top = t.match(/^\s*\d\d:\d\d:\d\d[:;.,](\d\d)/gm)?.reduce((a, x) => Math.max(a, +x.slice(-2)), 0) ?? 0, fps = top >= 25 ? 29.97 : 25;
  for (const l of lines(t)) { const v = /^\s*\$(\w+)\s*=\s*(\w+)/.exec(l); if (v) { const on = /true/i.test(v[2]), k = v[1].toLowerCase(); if (k === 'bold') L.b = on; if (k === 'italic') L.i = on; if (k === 'underlined') L.u = on; continue; }
    const m = /^\s*(\d+:\d+:\d+[:;.,]\d+)\s*,\s*(\d+:\d+:\d+[:;.,]\d+)\s*,(.*)$/.exec(l); if (!m) continue; const k = { ...L }; const html = m[3].trim().split(/(\^[BIU]|\s*\|\s*)/).map(p => { if (p === '^B') k.b = !k.b; else if (p === '^I') k.i = !k.i; else if (p === '^U') k.u = !k.u; else return p.trim() === '|' ? '<br>' : run(p, k); return ''; }).join(''); out.push({ s: frames(m[1], fps), e: frames(m[2], fps), html }); } return need(out);
}
function realtext(t: string): Opened | Promise<Opened> {
  const out: Cue[] = [], end = time(/<window[^>]*duration\s*=\s*["']?([\d:.]+)/i.exec(t)?.[1]), re = /<time\s([^<>]*)>/gi, tick = (s?: string) => time(s?.replace(/^0+(?=\d+:)/, '') ?? ''); const at = [...t.matchAll(re)], first = t.search(/<window/i), head = t.indexOf('>', first) + 1;
  const add = (s: number, e: number, x: string) => { const h = rich(x.replace(/\s+/g, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/?window[^>]*>/gi, '').trim()); if (h && Number.isFinite(s)) out.push({ s, e: Number.isFinite(e) ? e : undefined, html: h }); }; add(0, NaN, t.slice(head, at[0]?.index ?? t.length));
  at.forEach((m, i) => add(tick(/begin\s*=\s*["']?([\d:.]+)/i.exec(m[1])?.[1]), tick(/end\s*=\s*["']?([\d:.]+)/i.exec(m[1])?.[1]), t.slice(m.index! + m[0].length, at[i + 1]?.index ?? t.length))); out.sort((a, b) => a.s - b.s); if (out.length && Number.isFinite(end)) out[out.length - 1].e ??= end; until(out, 1e4);
  return script([{ cues: need(out) }], { facts: { Title: /<title>([^<]*)/i.exec(t)?.[1] } });
}
function aqt(t: string): Cue[] { const out: Cue[] = [], p = t.split(/^-->>\s*(\d+)\s*$/m), fps = 25; for (let i = 1; i < p.length; i += 2) { const h = rich((p[i + 1] ?? '').trim()), s = +p[i] / fps; if (out.length && out[out.length - 1].e === undefined) out[out.length - 1].e = s; if (h) out.push({ s, html: h }); } return need(out); }
function pjs(t: string): Cue[] { const out: Cue[] = []; for (const l of lines(t)) { const m = /^\s*(\d+)\s*,\s*(\d+)\s*,\s*"(.*)"\s*$/.exec(l); if (m) out.push({ s: +m[1] / 10, e: +m[2] / 10, html: rich(m[3].replace(/\|/g, '\n')) }); } return need(out); }
function sbv(t: string): Cue[] { const out: Cue[] = []; for (const b of t.replace(/\r\n?/g, '\n').split(/\n{2,}/)) { const [a, ...r] = b.trim().split('\n'), m = /^(\d+:\d+:\d+\.\d+)\s*,\s*(\d+:\d+:\d+\.\d+)$/.exec(a.trim()); if (m) out.push({ s: time(m[1]), e: time(m[2]), html: rich(r.join('\n').replace(/\[br\]/g, '\n')) }); } return need(out); }
function qttext(t: string): Cue[] { const scale = +(/\{timeScale:\s*(\d+)\}/i.exec(t)?.[1] ?? 1000) || 1000, raw: { s: number; t: string }[] = []; const p = t.split(/\[(\d+:\d+:\d+(?:\.\d+)?)\]/); for (let i = 1; i < p.length; i += 2) { const [a, f] = p[i].split('.'); raw.push({ s: time(a) + (f ? +f / scale : 0), t: (p[i + 1] ?? '').trim() }); } return need(raw.map((r, i) => ({ s: r.s, e: raw[i + 1]?.s, html: rich(r.t.replace(/\{[^}]*\}/g, '')) })).filter(c => c.html)); }

/* Lyrics */
function lrc(t: string): Promise<Opened> {
  const tag = (k: string) => new RegExp(`^\\s*\\[${k}:\\s*(.*?)\\s*\\]`, 'im').exec(t)?.[1] || undefined, shift = -(+(tag('offset') ?? 0) || 0) / 1000, out: Cue[] = [];
  for (const l of lines(t)) { const m = /^\s*((?:\[\d+:\d+(?:[.:]\d+)?\]\s*)+)(.*)$/.exec(l); if (!m) continue; const x = m[2].replace(/<\d+:\d+(?:[.:]\d+)?>|\[\d+:\d+(?:[.:]\d+)?\]/g, '').replace(/^\s*([FMD]):\s*/, '').replace(/ {2,}/g, ' ').trim(); for (const a of m[1].matchAll(/\[(\d+):(\d+)(?:[.:](\d+))?\]/g)) out.push({ s: Math.max(0, +a[1] * 60 + +a[2] + (a[3] ? +`0.${a[3]}` : 0) + shift), html: run(x, {}) }); }
  const c = need(out).sort((a, b) => a.s - b.s), long = time(tag('length')); c.forEach((x, i) => { if (!c[i + 1]?.html) x.e = c[i + 1]?.s; }); if (!c.some(x => x.html)) throw new Error('There are no words in this file.'); return script([{ cues: c }], { song: true, title: tag('ti'), by: [tag('ar'), tag('al')].filter(Boolean).join(', '), facts: { Length: Number.isFinite(long) ? short(long) : undefined, 'Made by': tag('by') } });
}

/* SAMI: one stream of moments, a class for each language */
function sami(t: string): Promise<Opened> {
  const names = new Map([...t.matchAll(/\.([\w-]+)\s*\{[^}]*?Name\s*:\s*["']?([^;"'}]+)/gi)].map(m => [m[1].toLowerCase(), m[2].trim()])), by = new Map<string, Cue[]>(), sync = [...t.matchAll(/<sync\s+[^>]*?start\s*=\s*["']?(-?\d+)[^>]*>/gi)];
  sync.forEach((m, i) => { const s = +m[1] / 1000, body = t.slice(m.index! + m[0].length, sync[i + 1]?.index ?? t.length).replace(/<!--[^]*?-->|<\/(?:body|sami|sync)>/gi, ''), ps = body.split(/<p(?=[\s>])([^>]*)>/i); for (let k = 1; k < ps.length || (ps.length === 1 && k === 1); k += 2) {
    const a = ps.length === 1 ? '' : ps[k], cls = /class\s*=\s*["']?([\w-]+)/i.exec(a)?.[1].toLowerCase() ?? '', source = /id\s*=\s*["']?source/i.test(a), h = rich((ps.length === 1 ? ps[0] : ps[k + 1] ?? '').replace(/\s*\n\s*/g, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/?p[^>]*>/gi, '').trim()), list = by.get(cls) ?? by.set(cls, []).get(cls)!, prev = list[list.length - 1];
    if (source && h) { list.push({ s, html: '', who: h.replace(/<[^>]*>/g, '') }); continue; } if (prev && prev.e === undefined && !(prev.who && !prev.html)) prev.e = s; if (!h.replace(/&nbsp;|\u00a0|<br>|\s/g, '')) continue; if (prev?.who && !prev.html) { prev.html = h; prev.s = s; } else list.push({ s, html: h.replace(/^(?:<br>)+/, ''), who: prev && prev.e === s ? prev.who : undefined }); } });
  return script([...by].map(([k, cues]) => ({ name: names.get(k) ?? k, cues: cues.filter(c => c.html) })), { facts: { Title: /<title>([^<]*)/i.exec(t)?.[1].trim() } });
}

/* XML families */
function ttml(t: string, kind: string): Promise<Opened> {
  const root = Xml.parse(t), tt = root.find('tt'); if (!tt) throw new Error('There are no subtitles in this file.'); const at = (x: Xml, k: string) => { if (k in x.attr) return x.attr[k]; for (const a in x.attr) if (a.endsWith(':' + k)) return x.attr[a]; };
  const base = +(at(tt, 'frameRate') ?? 30) || 30, mul = (at(tt, 'frameRateMultiplier') ?? '1 1').split(/[ :]/).map(Number), fps = base * (mul[0] || 1) / (mul[1] || 1), tick = +(at(tt, 'tickRate') ?? 0) || (at(tt, 'frameRate') ? fps * (+(at(tt, 'subFrameRate') ?? 1) || 1) : 1), drop = at(tt, 'dropMode') === 'dropNTSC';
  const when = (s: string | undefined) => { if (!s) return NaN; const m = /^\s*([\d.]+)\s*(h|m|s|ms|f|t)\s*$/.exec(s); if (m) return +m[1] * ({ h: 3600, m: 60, s: 1, ms: .001, f: 1 / fps, t: 1 / tick } as Record<string, number>)[m[2]]; return /^\s*\d+:\d+:\d+[:;]\d+/.test(s) ? at(tt, 'timeBase') === 'smpte' || mul[0] === 1 ? frames(s, fps, drop) : frames(s, base) : time(s); };
  const styles = new Map<string, Xml>(); for (const s of tt.all('style')) { const id = at(s, 'id'); if (id) styles.set(id, s); } const regions = new Map<string, Xml>(); for (const r of tt.all('region')) { const id = at(r, 'id'); if (id) regions.set(id, r); } const agents = new Map(tt.all('agent').map(a => [at(a, 'id') ?? '', a.find('name')?.text.trim() ?? '']));
  const own = (x: Xml, l: Look, deep = 0): Look => { const o = { ...l }; if (deep < 8) for (const id of (at(x, 'style') ?? '').split(/\s+/)) { const s = styles.get(id); if (s && s !== x) Object.assign(o, own(s, o, deep + 1)); } const c = colour(at(x, 'color')), w = at(x, 'fontWeight'), i = at(x, 'fontStyle'), u = at(x, 'textDecoration'); if (c) o.c = c; if (w) o.b = /bold/.test(w); if (i) o.i = /italic|oblique/.test(i); if (u) o.u = /(^|\s)underline/.test(u); if (at(x, 'ruby') === 'text') o.ruby = true; return o; };
  const text = (x: Xml, l: Look, pre: boolean): string => x.kids.map(k => typeof k === 'string' ? run(pre ? k : k.replace(/\s+/g, ' '), l) : k.is('br') ? '<br>' : k.is('metadata') || at(k, 'role') === 'x-translation' || at(k, 'role') === 'x-roman' ? '' : text(k, own(k, l), at(k, 'space') === 'preserve' || pre)).join('');
  const body = tt.one('body'), tracks: Track[] = [], word = /"?Word"?/i.test(at(tt, 'timing') ?? ''); let images = 0; if (!body) throw new Error('There are no subtitles in this file.');
  const divs = body.of('div'), walk = (x: Xml, s0: number, l: Look, out: Cue[], d: number, who?: string) => { for (const k of x.nodes) { const s = when(at(k, 'begin')), look = own(k, l); if (k.is('div') || (k.is('p') && k.of('p').length)) { if (at(k, 'backgroundImage')) images++; if (d < 20) walk(k, s0 + (kind !== 'itunes' && Number.isFinite(s) ? s : 0), look, out, d + 1, agents.get(at(k, 'agent') ?? '') ?? who); continue; } if (!k.is('p')) continue;
    const e = when(at(k, 'end')), dur = when(at(k, 'dur')), a = agents.get(at(k, 'agent') ?? '') ?? who, reg = regions.get(at(k, 'region') ?? ''); const lk = reg ? own(k, own(reg, l)) : look, tidy = (h: string) => h.replace(/^(?:\s|<br>)+|(?:\s|<br>)+$/g, '').replace(/\s*<br>\s*/g, '<br>'), spans = k.of('span').filter(z => at(z, 'begin') !== undefined);
    if (!Number.isFinite(s) && spans.length) { for (const z of spans) { const zs = when(at(z, 'begin')), ze = when(at(z, 'end')); out.push({ s: s0 + zs, e: Number.isFinite(ze) ? s0 + ze : undefined, html: tidy(text(z, own(z, lk), false)), who: a }); } continue; }
    const pre = (at(k, 'space') ?? at(body, 'space') ?? at(tt, 'space')) === 'preserve' && !spans.length, h = tidy(text(k, lk, pre)); if (h) out.push({ s: s0 + (Number.isFinite(s) ? s : 0), e: Number.isFinite(e) ? s0 + e : Number.isFinite(dur) ? s0 + (s || 0) + dur : undefined, html: h, who: a }); } };
  const song = word || /music\.apple\.com|itunes:timing/.test(t.slice(0, 4000)), langs = new Set(divs.map(d => at(d, 'lang')).filter(Boolean)), l0 = own(body, {}); if (song) kind = 'itunes';
  if (langs.size > 1) for (const lang of langs) { const out: Cue[] = []; const holder = new Xml('body'); holder.kids = divs.filter(d => at(d, 'lang') === lang); walk(holder, 0, l0, out, 0); tracks.push({ name: lang, cues: out }); } else { const out: Cue[] = []; walk(body, 0, l0, out, 0); tracks.push({ cues: out }); }
  if (images && !tracks.some(x => x.cues.length)) throw new Error('The subtitles of this file are pictures kept in other files.'); const names = [...new Set(tracks.flatMap(x => x.cues.map(c => c.who)))]; if (names.length < 2) for (const x of tracks) for (const c of x.cues) c.who = undefined;
  return script(tracks, { song, title: song ? tt.find('title')?.text.trim() || undefined : undefined, facts: { Title: tt.find('title')?.text.trim() || undefined, Language: langs.size > 1 ? undefined : at(tt, 'lang') || [...langs][0] } });
}
function usf(t: string): Promise<Opened> {
  const r = Xml.parse(t), styles = new Map(r.all('style').map(s => { const f = s.one('fontstyle')?.attr ?? {}; return [s.attr.name, { c: colour(f.color), i: f.italic === 'yes', b: /bold/.test(f.weight ?? '') } as Look]; })), base = styles.get('Default') ?? {};
  const text = (x: Xml, l: Look): string => x.kids.map(k => { if (typeof k === 'string') return run(k.replace(/\s+/g, ' '), l); if (k.is('br')) return '<br>'; const c = { ...l }; if (k.is('i')) c.i = true; if (k.is('b')) c.b = true; if (k.is('u')) c.u = true; if (k.is('font')) c.c = colour(k.attr.color) ?? c.c; return text(k, c); }).join('');
  const tracks = r.all('subtitles').map(s => ({ name: s.one('language')?.text.trim() || s.one('language')?.attr.code, cues: s.of('subtitle').map(c => { const d = time(c.attr.duration), a = time(c.attr.start); return { s: a, e: c.attr.stop ? time(c.attr.stop) : a + d, html: c.of('text').map(x => text(x, { ...base, ...styles.get(x.attr.style) })).join('<br>').trim() }; }) })); return script(tracks, { facts: { Title: r.find('title')?.text.trim(), Author: r.find('author')?.one('name')?.text.trim() } });
}
function ttxt(t: string): Cue[] { const r = Xml.parse(t); const raw = r.all('TextSample').map(x => ({ s: time(x.attr.sampleTime), t: (x.attr.text ?? x.text).replace(/^\s*'|'\s*$/g, '').replace(/'\s*\n?\s*'/g, '\n').trim() })); return need(raw.map((c, i) => ({ s: c.s, e: raw[i + 1]?.s, html: run(c.t, {}) })).filter(c => c.html)); }
function srv(t: string): Cue[] {
  const r = Xml.parse(t), pens = new Map(r.all('pen').map(p => [p.attr.id, { b: p.attr.b === '1', i: p.attr.i === '1', u: p.attr.u === '1', c: colour(p.attr.fc) } as Look])); const old = r.find('transcript');
  if (old) return need(old.of('text').map(x => ({ s: +x.attr.start, e: +x.attr.start + (+x.attr.dur || 0), html: rich(x.text) }))); const b = r.find('body') ?? r;
  return need(b.of('p').map(p => ({ s: +p.attr.t / 1000, e: (+p.attr.t + (+p.attr.d || 0)) / 1000, html: p.kids.map(k => typeof k === 'string' ? run(k, pens.get(p.attr.p) ?? {}) : run(k.text, pens.get(k.attr.p) ?? pens.get(p.attr.p) ?? {})).join('').replace(/^\s+|\s+$/g, '') })).filter(c => c.html));
}
type J = Record<string, any>;
function json(id: string, t: string): Promise<Opened> {
  const j: J = JSON.parse(t); if (id === 'youtube-json3') return script([{ cues: need((j.events as J[] ?? []).filter(e => e.segs).map(e => ({ s: e.tStartMs / 1000, e: (e.tStartMs + (e.dDurationMs || 0)) / 1000, html: run(e.segs.map((s: J) => s.utf8 ?? '').join('').trim(), {}) })).filter(c => c.html)) }]);
  const segs: J[] = j.segments ?? j.transcription ?? []; return script([{ cues: need(segs.map(s => ({ s: +(s.start ?? s.startTime ?? (s.offsets?.from ?? NaN) / 1000), e: +(s.end ?? s.endTime ?? (s.offsets?.to ?? NaN) / 1000), who: typeof s.speaker === 'string' ? s.speaker : undefined, html: run(String(s.text ?? s.body ?? '').trim(), {}) })).filter(c => c.html)) }], { facts: { Language: j.language ?? j.result?.language } });
}

const PLAIN: Record<string, (t: string) => Cue[]> = { srt, microdvd, mpl2, subviewer, subviewer1, jacosub: jaco, 'spruce-stl': spruce, aqtitle: aqt, pjs, sbv, qttext, ttxt, 'youtube-captions': srv, tmplayer: t => byLine(t, /^\s*(\d+:\d\d:\d\d)(?:,\d)?\s*[:=]\s*(.*)$/), vplayer: t => byLine(t, /^\s*(\d+:\d\d:\d\d\.\d+)[:=\s]\s*(.*)$/) };
export async function textual(id: string, b: Bytes): Promise<Opened> {
  const t = words(b, id === 'sami'); if (t.length > 6e7) throw new Error('This file is too long for subtitles.'); let o: Opened;
  if (PLAIN[id]) o = await script([{ cues: PLAIN[id](t) }]); else if (id === 'vtt') o = await vtt(t); else if (id === 'mpsub') o = await mpsub(t); else if (id === 'realtext') o = await realtext(t); else if (id === 'lrc' || id === 'elrc') o = await lrc(t); else if (id === 'sami') o = await sami(t); else if (id === 'usf') o = await usf(t); else if (id === 'youtube-json3' || id === 'whisper') o = await json(id, t); else o = await ttml(t, id);
  o.also = [{ name: 'Source', view: { kind: 'text', text: t, lang: /^(ttml|dfxp|itt|usf|ttxt|youtube-captions)$/.test(id) ? 'xml' : /json3|whisper/.test(id) ? 'json' : 'text' } }]; return o;
}
