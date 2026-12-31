import type { Input, Opened } from '../../core/types.ts';
import { dated, aside, cap, esc, finish, front, h, link, noteList, noteRef, plain, pre, slugs, texMark, textOf } from './util.ts';
import { contents } from './md.ts';

const URLS = /\b(?:https?|ftp|mailto):[^\s<>"'`]*[^\s<>"'`.,;:!?)\]}*]/g, PUNCT = /^([!-/:-@[-`{-~])\1*$/, BULLET = /^([*+•‣⁃-])(?:\s+|$)/, ENUM = /^(\(?)(#|\d+|[a-zA-Z]|[ivxlcdmIVXLCDM]+)([.)])(?:\s+|$)/;
const ind = (l: string) => /^ */.exec(l)![0].length, blank = (l: string | undefined) => l === undefined || !l.trim();
const trimmed = (b: string[]) => { let a = 0, z = b.length; while (a < z && blank(b[a])) a++; while (z > a && blank(b[z - 1])) z--; b = b.slice(a, z); const m = Math.min(...b.filter(l => !blank(l)).map(ind)); return b.map(l => l.slice(Number.isFinite(m) ? m : 0)); };
const norm = (s: string) => s.replace(/\\(.)/g, '$1').replace(/\s+/g, ' ').trim().toLowerCase();
const width = (s: string) => { let n = 0; for (const c of s) n += /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60]/.test(c) ? 2 : /\p{Mn}/u.test(c) ? 0 : 1; return n; };
const SIDES: Record<string, string> = { note: 'Note', tip: 'Tip', hint: 'Hint', important: 'Important', warning: 'Warning', caution: 'Caution', attention: 'Attention', danger: 'Danger', error: 'Error', seealso: 'See also', todo: 'To do' };
const TEXT_ROLES: Record<string, string> = { emphasis: 'em', strong: 'strong', literal: 'code', code: 'code', subscript: 'sub', sub: 'sub', superscript: 'sup', sup: 'sup', 'title-reference': 'cite', title: 'cite', t: 'cite', kbd: 'kbd', abbr: 'abbr', dfn: 'dfn', file: 'code', samp: 'code', command: 'strong', program: 'strong', guilabel: 'strong', menuselection: 'strong', term: 'em' };

class Rst {
  targets = new Map<string, string>(); subs = new Map<string, string>(); anon: string[] = []; anonAt = 0; heads: { d: number; t: string; id: string }[] = []; levels: string[] = []; id = slugs();
  notes = new Map<string, { n: number; body: string[] }>(); auto: string[] = []; autoAt = 0; stars: string[] = []; starAt = 0; top = ''; left = 0; depth = 0; roles = new Map<string, string>();

  /** Names can be used before they are defined, so they are collected first. */
  scan(lines: string[]) {
    let n = 0; const used = new Set<number>(); for (const l of lines) { const m = /^\s*\.\. \[(\d+)\] /.exec(l); if (m) used.add(+m[1]); } const next = () => { do n++; while (used.has(n)); return n; };
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i], s = l.trim(); let m = /^(?:\.\. __:|__)\s+(.*)$/.exec(s); const more = () => { let t = ''; while (!blank(lines[i + 1]) && ind(lines[i + 1]) > ind(l)) t += lines[++i].trim(); return t; };
      if (m) { this.anon.push(m[1] + more()); continue; }
      m = /^\.\. _(?:`([^`]+)`|((?:\\:|[^:`]|:(?=\S))+)):(?:\s+(.*))?$/.exec(s); if (m) { const k = norm(m[1] ?? m[2]), to = ((m[3] ?? '') + more()).trim(); this.targets.set(k, to ? /_$/.test(to) && !/[:/]/.test(to) ? `=${norm(to.replace(/_$/, '').replace(/^`|`$/g, ''))}` : to.replace(/\\(.)/g, '$1') : '#' + slugs()(k)); continue; }
      m = /^\.\. \[(\d+|#[\w.:-]*|\*|[A-Za-z][\w.:-]*)\](?:\s+(.*))?$/.exec(s); if (m) { const b = [m[2] ?? '']; while (i + 1 < lines.length && (blank(lines[i + 1]) || ind(lines[i + 1]) > ind(l))) b.push(lines[++i]); const k = m[1]; if (k === '*') { const x = `*${this.stars.length}`; this.stars.push(x); this.notes.set(x, { n: next(), body: b }); } else if (k[0] === '#') { const x = k === '#' ? `#${this.auto.length}#` : k.slice(1).toLowerCase(); if (k === '#') this.auto.push(x); this.notes.set(x, { n: next(), body: b }); } else if (/^\d+$/.test(k)) this.notes.set(k, { n: +k, body: b }); else this.notes.set(k.toLowerCase(), { n: 0, body: b }); continue; }
      m = /^\.\. role::\s*([\w-]+)(?:\(([\w-]+)\))?/.exec(s); if (m) this.roles.set(m[1], m[2] ?? '');
    }
  }
  find(k: string): string | undefined { for (let i = 0; i < 9; i++) { const t = this.targets.get(k); if (t === undefined) return; if (t[0] !== '=') return t; k = t.slice(1); } }

  inline(t: string): string {
    const kept: string[] = [], keep = (s: string) => `\u0001${kept.push(s) - 1}\u0002`; const B = String.raw`(^|[\s'"([{<\-/:\u2010-\u2015\u2018-\u201f\u00a1\u00ab\u0002])`, E = String.raw`(?=$|[\s'")\]}>\-/:.,;!?\\\u2010-\u2015\u2019\u201d\u00bb\u0001])`;
    t = t.replace(/\\([\s\S])/g, (_, c) => /\s/.test(c) ? '\u0003' : keep(esc(c)));
    const back = (s: string) => s.replace(/\u0001(\d+)\u0002/g, (_, i) => plain(kept[+i])).replace(/\u0003/g, '\\ ');
    t = t.replace(new RegExp(`${B.replace('(^|', '(^|\u0003|')}\`\`(?=\\S)([\\s\\S]*?\\S)\`\`${E.replace('$|', '$|\u0003|')}`, 'g'), (_, a, s) => a + keep(`<code>${esc(back(s).replace(/\s+/g, ' '))}</code>`));
    const role = (r: string, s: string): string => { s = back(s); r = r.split(':').pop()!; const own = this.roles.get(r); if (own) r = own; if (r === 'math') return texMark(s); if (r === 'raw-html' || r === 'raw') return ''; const m = /^([\s\S]*?)\s*<([^<>]+)>$/.exec(s); if (/^(pep|rfc)$/i.test(r)) { const no = (m?.[2] ?? s).trim(); return link(r.toLowerCase() === 'pep' ? `https://peps.python.org/pep-${no.replace(/#.*/, '').padStart(4, '0')}/` : `https://www.rfc-editor.org/rfc/rfc${no}`, m?.[1] ? esc(m[1]) : `${r.toUpperCase()} ${esc(s)}`); };
      if (/^(ref|numref|any|doc|download|term|option|envvar|keyword|token)$/.test(r)) { const to = this.find(norm(m?.[2] ?? s)); const label = esc(m?.[1] || this.heads.find(x => '#' + x.id === to)?.t || s.replace(/^\/?(?:.*\/)?/, x => r === 'doc' ? '' : x)); return to ? link(to, label) : `<em>${label}</em>`; }
      const tag = TEXT_ROLES[r]; if (tag) return `<${tag}>${esc(r === 'abbr' && m ? m[1] : s)}</${tag}>`; if (/^(class|func|meth|mod|attr|obj|exc|data|const|type|c|member|macro|var|struct|js|py|cpp)$/.test(r)) return `<code>${esc(m?.[1] ?? s.replace(/^~.*\.(?=\w)/, '').replace(/^!/, ''))}${/^(func|meth)$/.test(r) && !/\)$/.test(s) ? '()' : ''}</code>`; return `<span>${esc(m?.[1] ?? s)}</span>`; };
    t = t.replace(new RegExp(`${B.replace('(^|', '(^|\u0003|')}:([\\w.+:-]+):\`((?:[^\`])+)\`${E.replace('$|', '$|\u0003|')}`, 'g'), (_, a, r, s) => a + keep(role(r, s)));
    t = t.replace(new RegExp(`${B.replace('(^|', '(^|\u0003|')}_\`([^\`]+)\``, 'g'), (_, a, s) => a + keep(`<span id="${esc(slugs()(s))}">${esc(back(s))}</span>`));
    t = t.replace(new RegExp(`${B.replace('(^|', '(^|\u0003|')}\`([^\`]+)\`(__?|:([\\w.+:-]+):)?${E.replace('$|', '$|\u0003|')}`, 'g'), (_, a, s, u, r) => {
      if (r) return a + keep(role(r, s)); if (!u) return a + keep(`<cite>${esc(back(s))}</cite>`); s = back(s).replace(/\s+/g, ' '); const m = /^([\s\S]*?)\s*<([^<>]+)>$/.exec(s);
      if (m) { let to = m[2].replace(/\s/g, ''); if (/[^\\]_$/.test(to)) to = this.find(norm(to.slice(0, -1))) ?? to; if (m[1] && u === '_') this.targets.set(norm(m[1]), to); return a + keep(link(to, esc(m[1] || to))); } const to = u === '__' ? this.anon[this.anonAt++] : this.find(norm(s)); return a + keep(to ? link(/^[\w.+-]+@[\w.-]+$/.test(to) ? `mailto:${to}` : to, esc(s)) : esc(s));
    });
    t = t.replace(/\|(?!\s)([^|\n]+?)\|(__?)?/g, (m, s) => { const v = this.subs.get(norm(s)); return v === undefined ? m : keep(v); });
    t = t.replace(/(^|[\s(\u0002\u0003])\[(\d+|#[\w.:-]*|\*|[A-Za-z][\w.:-]*)\]_(?!\w)/g, (m, a, k) => { const x = k === '*' ? this.stars[this.starAt++] : k === '#' ? this.auto[this.autoAt++] : k.replace(/^#/, '').toLowerCase(), f = this.notes.get(x ?? ''); return f ? a + keep(f.n ? noteRef(f.n) : `<a href="#cite-${esc(x)}">[${esc(k)}]</a>`) : m; });
    t = t.replace(URLS, u => keep(link(u, esc(u)))).replace(/(^|[\s(<])([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g, (_, a, m) => a + keep(link(`mailto:${m}`, esc(m))));
    t = t.replace(/(^|[\s'"([{<\-/:\u0002])([A-Za-z0-9](?:[\w]|[-.+](?=\w))*?)(__?)(?=$|[\s'")\]}>\-/:.,;!?\u0003])/g, (m, a, s, u) => { const to = u === '__' ? this.anon[this.anonAt++] : this.find(norm(s)); return to ? a + keep(link(to, esc(s))) : m; });
    t = esc(t).replace(/&#39;/g, "'").replace(/&quot;/g, '"');
    t = t.replace(/(^|[\s'"([{\-/:\u0002\u0003\u2018-\u201f]|&lt;)\*\*(?=\S)([\s\S]*?[^\s\\])\*\*(?=$|[\s'")\]}\-/:.,;!?&\u0001\u0003\u2010-\u201f])/g, '$1<strong>$2</strong>').replace(/(^|[\s'"([{\-/:>\u0002\u0003\u2018-\u201f]|&lt;)\*(?=[^\s*])([^*]*?[^\s\\*]|[^\s*])\*(?=$|[\s'")\]}\-/:.,;!?&<\u0001\u0003\u2010-\u201f])/g, '$1<em>$2</em>');
    for (let i = 0; i < 4 && t.includes('\u0001'); i++) t = t.replace(/\u0001(\d+)\u0002/g, (_, i) => kept[+i]); return t.replace(/\u0003/g, '');
  }

  body(b: string[]): string { if (this.depth > 40) return pre(b.join('\n')); this.depth++; try { return this.blocks(trimmed(b)); } finally { this.depth--; } }
  /** A cell or list item with one paragraph needs no paragraph around it. */
  tight(b: string[]) { const s = this.body(b); return /^<p>(?:(?!<\/?p\b)[\s\S])*<\/p>\s*(?:<[uo]l\b[\s\S]*)?$/.test(s) ? s.replace(/^<p>((?:(?!<\/p>)[\s\S])*)<\/p>/, '$1') : s; }

  blocks(L: string[]): string {
    let out = '', i = 0; const n = L.length; const take = (min: number) => { const b: string[] = []; while (i < n && (blank(L[i]) || ind(L[i]) >= min)) b.push(L[i++]); let k = b.length; while (k && blank(b[k - 1])) { k--; i--; } return b.slice(0, k); };
    while (i < n) {
      const l = L[i]; if (blank(l)) { i++; continue; } let m: RegExpExecArray | null;
      if (ind(l) > 0) { const b = trimmed(take(1)); const a = /^(?:--|---|\u2014)\s*(\S.*)$/.exec(b[b.length - 1]); out += a && b.length > 1 ? `<blockquote>${this.body(b.slice(0, -1))}<p style="text-align:right">\u2014 ${this.inline(a[1])}</p></blockquote>\n` : `<blockquote>${this.body(b)}</blockquote>\n`; continue; }
      if (this.depth === 0) {
        const over = PUNCT.test(l) && !blank(L[i + 1]) && L[i + 2] && L[i + 2].trimEnd() === l.trimEnd() && l.trim().length >= 2, under = !over && L[i + 1] && PUNCT.test(L[i + 1].trimEnd()) && ind(L[i + 1]) === 0 && L[i + 1].trim().length >= Math.min(4, width(l.trim()));
        if (over || under) { const t = (over ? L[i + 1] : l).trim(), key = (over ? 'o' : 'u') + (over ? l : L[i + 1])[0]; let d = this.levels.indexOf(key); if (d < 0) d = this.levels.push(key) - 1; const x = this.inline(t), id = this.id(x); this.heads.push({ d: d + 1, t: plain(x), id }); if (!this.targets.has(norm(t))) this.targets.set(norm(t), '#' + id); out += h(d + 1, x, id); i += over ? 3 : 2; if (this.heads.length < 3 && !out.replace(/<h[12][^]*?<\/h[12]>\s*/g, '')) out += this.docinfo(L, i, v => { i = v; }); continue; }
      }
      if (PUNCT.test(l.trimEnd()) && l.trim().length >= 4 && !/^[=+]/.test(l) && blank(L[i - 1]) && blank(L[i + 1])) { out += '<hr>\n'; i++; continue; }
      if (/^\.\.(\s|$)/.test(l)) { const first = l.slice(2).trim(); i++; const from = i; let b = take(1); if (!first && blank(L[from]) && b.length) { i = from; b = []; } out += this.explicit(first, b); continue; }
      if (/^__\s/.test(l)) { i++; continue; }
      if (/^\+[-=+]+\+\s*$/.test(l)) { const b: string[] = []; while (i < n && /^[+|]/.test(L[i])) b.push(L[i++]); out += this.grid(b); continue; }
      if (/^={2,}(\s+=+)+\s*$/.test(l) || (/^={2,}\s*$/.test(l) && !blank(L[i + 1]))) { const b: string[] = [l]; let r = 1, j = i + 1; for (; j < n; j++) { b.push(L[j]); if (/^={2,}[=\s]*$/.test(L[j]) && ++r >= 2 && (blank(L[j + 1]) || r >= 3)) { j++; break; } } if (r >= 2) { i = j; out += this.simple(b); continue; } }
      if ((m = BULLET.exec(l))) { const items: string[] = []; while (i < n) { const k = BULLET.exec(L[i] ?? ''); if (!k || k[1] !== m[1]) break; const w = k[0].length; L[i] = ' '.repeat(w) + L[i].slice(w); items.push(this.tight(take(Math.min(w, 2)))); while (i < n && blank(L[i])) i++; } out += `<ul>${items.map(x => `<li>${x}</li>`).join('\n')}</ul>\n`; continue; }
      if ((m = ENUM.exec(l)) && (blank(L[i + 1]) || ind(L[i + 1]) >= 2 || ENUM.test(L[i + 1]))) {
        const items: string[] = [], a = m[2], type = a === '#' || /^\d/.test(a) ? '1' : /^[ivx]+$/.test(a) && a !== 'v' && a !== 'x' ? 'i' : /^[IVX]+$/.test(a) && a.length + +(a === 'I') > 1 ? 'I' : /[a-z]/.test(a) ? 'a' : 'A', start = /^\d+$/.test(a) ? +a : type === 'a' ? a.charCodeAt(0) - 96 : type === 'A' ? a.charCodeAt(0) - 64 : 1;
        while (i < n) { const k = ENUM.exec(L[i] ?? ''); if (!k || k[1] !== m[1] || k[3] !== m[3]) break; const w = k[0].length; L[i] = ' '.repeat(w) + L[i].slice(w); items.push(this.tight(take(2))); while (i < n && blank(L[i])) i++; }
        out += `<ol type="${type}"${start > 1 ? ` start="${start}"` : ''}>${items.map(x => `<li>${x}</li>`).join('\n')}</ol>\n`; continue;
      }
      if (/^:(?![:\s])(?:\\.|[^:\\]|:(?!\s|$))+:(\s|$)/.test(l) && !/^:[\w:-]+:`/.test(l)) { out += this.fields(L, i, v => { i = v; }); continue; }
      if (/^(-[\w?]|--[\w-]+|\/\w)([ =]?(<[^>]+>|[\w-]+))?(, +(-\w|--[\w-]+|\/\w)([ =]?(<[^>]+>|[\w-]+))?)*(\s{2,}\S|\s*$)/.test(l)) { const rows: string[] = []; while (i < n && /^[-/]/.test(L[i])) { const k = /^(.*?)(?:\s{2,}(.*))?$/.exec(L[i])!; i++; const b = take(1); rows.push(`<dt><code>${esc(k[1])}</code></dt><dd>${this.tight([k[2] ?? '', ...trimmed(b)])}</dd>`); while (i < n && blank(L[i])) i++; } out += `<dl>${rows.join('\n')}</dl>\n`; continue; }
      if (/^\|(\s|$)/.test(l)) { const rows: { d: number; t: string }[] = []; while (i < n && /^(\||\s+\S)/.test(L[i])) { if (L[i][0] === '|') { const t = L[i].slice(1); rows.push({ d: ind(t), t: t.trim() }); } else rows[rows.length - 1].t += ' ' + L[i].trim(); i++; } const base = Math.min(...rows.filter(r => r.t).map(r => r.d)); out += `<p>${rows.map(r => `<span style="padding-left:${Math.max(0, r.d - base) * .5}em">${r.t ? this.inline(r.t) : '&nbsp;'}</span>`).join('<br>')}</p>\n`; continue; }
      if (/^>>> /.test(l)) { const b: string[] = []; while (i < n && !blank(L[i])) b.push(L[i++]); out += pre(b.join('\n'), 'python'); continue; }
      if (!blank(L[i + 1]) && ind(L[i + 1]) > 0 && !/::\s*$/.test(l)) { const rows: string[] = []; while (i < n && !blank(L[i]) && ind(L[i]) === 0 && !blank(L[i + 1]) && ind(L[i + 1]) > 0 && !/^\.\.(\s|$)/.test(L[i])) { const [t, ...c] = L[i++].split(/\s+:\s+/); rows.push(`<dt>${this.inline(t)}${c.length ? ` <small>${c.map(x => this.inline(x)).join(', ')}</small>` : ''}</dt><dd>${this.tight(take(1))}</dd>`); while (i < n && blank(L[i]) && !blank(L[i + 1]) && ind(L[i + 1]) === 0 && !blank(L[i + 2]) && ind(L[i + 2] ?? '') > 0 && !BULLET.test(L[i + 1]) && !ENUM.test(L[i + 1])) i++; } if (rows.length) { out += `<dl>${rows.join('\n')}</dl>\n`; continue; } }
      const p: string[] = []; while (i < n && !blank(L[i]) && (!p.length || ind(L[i]) === 0)) { if (p.length && this.depth === 0 && L[i + 1] && PUNCT.test(L[i + 1].trimEnd()) && L[i + 1].trim().length >= width(L[i].trim()) && L[i + 1].length > 3) break; p.push(L[i++].trimEnd()); }
      let t = p.join('\n'), lit = false; if (/::$/.test(t)) { let j = i; while (j < n && blank(L[j])) j++; if (j < n) lit = true; t = t === '::' ? '' : /\s::$/.test(t) ? t.replace(/\s*::$/, '') : t.slice(0, -1); }
      if (t.trim()) out += `<p>${this.inline(t)}</p>\n`; if (lit) { while (i < n && blank(L[i])) i++; if (ind(L[i]) > 0) out += pre(trimmed(take(1)).join('\n')); else { const q = L[i][0], b: string[] = []; if (/[!-/:-@[-`{-~]/.test(q)) { while (i < n && L[i][0] === q) b.push(L[i++]); out += pre(b.join('\n')); } } }
    }
    return out;
  }

  fieldList(L: string[], i: number, set: (i: number) => void) { const rows: [string, string[]][] = []; while (i < L.length) { const m = /^:((?:\\.|[^:\\]|:(?!\s|$))+):(?:\s+(.*))?$/.exec(L[i]); if (!m) break; i++; const b = [m[2] ?? '']; const more: string[] = []; while (i < L.length && (blank(L[i]) || ind(L[i]) > 0)) more.push(L[i++]); rows.push([m[1], [...b, ...trimmed(more.length ? more : [''])]]); } set(i); return rows; }
  fields(L: string[], i: number, set: (i: number) => void) { return `<table>${this.fieldList(L, i, set).map(([k, b]) => `<tr><th align="left">${this.inline(k)}</th><td>${this.tight(b)}</td></tr>`).join('')}</table>\n`; }
  docinfo(L: string[], i: number, set: (i: number) => void) {
    let j = i; while (j < L.length && (blank(L[j]) || /^\.\. (?!\w+::|\[|_|\|)/.test(L[j]))) j++; if (!/^:[\w -]+:(\s|$)/.test(L[j] ?? '')) return ''; const f = this.fieldList(L, j, set), get = (k: string) => { const x = f.find(([n]) => n.toLowerCase() === k); return x && plain(this.inline(x[1].join(' ').trim())); }, dates = (s?: string) => s?.replace(/\$(?:Date|Revision|RCSfile|Id):?\s*([^$]*)\$/g, '$1').trim();
    const v = dates(get('version') ?? get('revision')), rest = f.filter(([k]) => /^(abstract|dedication)$/i.test(k)); const long = get('copyright'); return front(undefined, ...[get('author') ?? get('authors')?.replace(/;\s*/g, ', '), dates(get('date')), v && `Version ${v}`, get('status'), (get('copyright') ?? '').length < 90 ? get('copyright') : undefined].map(x => x && esc(x))) + (long && long.length >= 90 ? `<p style="color:#6b6c70"><small>${esc(long)}</small></p>` : '') + rest.map(([k, b]) => `<p><b>${esc(cap(k.toLowerCase()))}</b></p>${this.body(b)}`).join('');
  }

  explicit(first: string, b: string[]): string {
    if (/^\[[^\]]+\]/.test(first)) { const k = /^\[([^\]]+)\]/.exec(first)![1]; if (/^[A-Za-z]/.test(k)) return `<p id="cite-${esc(k.toLowerCase())}">[${esc(k)}] ${this.inline([first.slice(k.length + 2), ...b.map(x => x.trim())].join(' ').trim())}</p>\n`; return ''; }
    let m = /^_(?:`([^`]+)`|((?:\\:|[^:])+)):\s*$/.exec(first); if (m) { const to = this.targets.get(norm(m[1] ?? m[2])); return to?.[0] === '#' ? `<a id="${esc(to.slice(1))}"></a>` : ''; } if (/^_/.test(first)) return '';
    m = /^\|([^|]+)\|\s+([\w-]+)::\s*(.*)$/.exec(first); if (m) { const k = norm(m[1]); if (m[2] === 'replace') this.subs.set(k, this.inline([m[3], ...b.map(x => x.trim())].join(' ').trim())); else if (m[2] === 'image') this.subs.set(k, this.directive('image', m[3], b).replace(/^<p>|<\/p>\s*$/g, '')); else if (m[2] === 'unicode') this.subs.set(k, esc(m[3].replace(/\s*\.\. .*$/, '').split(/\s+/).map(c => { const x = /^(?:0x|x|\\x|U\+|u|\\u)([\da-f]+)$/i.exec(c); return x ? String.fromCodePoint(Math.min(parseInt(x[1], 16), 0x10ffff)) : /^\d+$/.test(c) ? String.fromCodePoint(Math.min(+c, 0x10ffff)) : c; }).join(''))); else if (m[2] === 'date') this.subs.set(k, ''); return ''; }
    m = /^((?:[\w.+]+[-:])*[\w.+]+)\s*::(?:\s+(.*))?$/.exec(first); return m ? this.directive(m[1].toLowerCase(), m[2] ?? '', b) : '';
  }

  directive(name: string, arg: string, b: string[]): string {
    b = trimmed(b.length ? b : ['']); if (/^:[\w-]+:( |$)/.test(arg)) { b.unshift(arg); arg = ''; } if (!b.length) b = ['']; const opt: Record<string, string> = {}; let i = 0; const extra: string[] = []; const full = /^(image|figure|code|code-block|sourcecode|raw|math|toctree|csv-table|list-table|table|contents)$/.test(name);
    while (i < b.length) { const m = /^:([\w-]+):(?:\s+(.*))?$/.exec(b[i]); if (m) { opt[m[1]] = m[2] ?? ''; i++; while (i < b.length && !blank(b[i]) && ind(b[i]) > 0 && full) opt[m[1]] += ' ' + b[i++].trim(); } else if (!i && full && arg && !blank(b[i]) && b.slice(i).some(x => /^:[\w-]+:/.test(x)) && /^(image|figure)$/.test(name)) extra.push(b[i++].trim()); else break; }
    let c = b.slice(i); while (c.length && blank(c[0])) c = c.slice(1); if (extra.length) arg += extra.join('');
    const img = () => { const w = opt.width ?? (opt.scale ? '' : ''), px = /^\d+(px)?$/.test(w) ? ` width="${parseInt(w)}"` : /^\d+%$/.test(w) ? ` style="width:${w}"` : ''; const s = `<img src="${esc(arg)}" alt="${esc(opt.alt ?? '')}"${px}>`; return opt.target ? link(/_$/.test(opt.target) ? this.find(norm(opt.target.slice(0, -1).replace(/^`|`$/g, ''))) ?? '#' : opt.target, s) : s; };
    const cells = (rows: string[][], head: number, cap?: string) => `<table>${cap ? `<caption>${this.inline(cap)}</caption>` : ''}${rows.map((r, k) => (k === 0 && head ? '<thead>' : k === head ? `${head ? '</thead>' : ''}<tbody>` : '') + `<tr>${r.map(x => k < head ? `<th>${x}</th>` : `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table>\n`;
    if (SIDES[name]) return aside(name, SIDES[name], this.body([arg, ...c.length ? c : b.slice(i)])); if (name === 'admonition') return aside(/tip|note|warning/.exec(opt.class ?? '')?.[0] ?? 'note', this.inline(arg), this.body(c));
    switch (name) {
      case 'image': return `<p${opt.align === 'center' ? ' style="text-align:center"' : ''}>${img()}</p>\n`;
      case 'figure': { const t = this.body(c); return `<figure>${img()}${t.trim() ? `<figcaption>${t.replace(/^<p>([\s\S]*?)<\/p>/, '$1')}</figcaption>` : ''}</figure>\n`; }
      case 'code': case 'code-block': case 'sourcecode': case 'prompt': return (opt.caption ? `<p><b>${this.inline(opt.caption)}</b></p>` : '') + pre(trimmed(c).join('\n'), arg.split(' ')[0]); case 'parsed-literal': return `<pre>${this.inline(c.join('\n'))}</pre>\n`; case 'highlight': case 'index': case 'meta': case 'include': case 'default-role': case 'role': case 'title': case 'currentmodule': case 'module': case 'tabularcolumns': case 'sectnum': case 'section-numbering': case 'target-notes': case 'only-latex': case 'header': case 'footer': return '';
      case 'math': return [arg, ...c].join('\n').trim().split(/\n\s*\n/).filter(Boolean).map(x => texMark(/\\\\|&/.test(x) && !/\\begin/.test(x) ? `\\begin{aligned}${x}\\end{aligned}` : x, true)).join('\n'); case 'raw': return arg.trim() === 'html' ? c.join('\n') + '\n' : '';
      case 'contents': return `${arg ? `<p><b>${this.inline(arg)}</b></p>` : opt.local !== undefined ? '' : '<p><b>Contents</b></p>'}<x-toc></x-toc>`; case 'toctree': { const l = c.map(x => x.trim()).filter(x => x && !x.startsWith(':')); return `${opt.caption ? `<p><b>${esc(opt.caption)}</b></p>` : ''}<ul>${l.map(x => { const m = /^(.*?)\s*<([^>]+)>$/.exec(x); return `<li>${/^https?:/.test(m?.[2] ?? '') ? link(m![2], esc(m![1])) : esc(m?.[1] ?? x)}</li>`; }).join('')}</ul>\n`; }
      case 'topic': return `<div style="margin:1.5em 0;padding:0 0 0 1.2em;border-left:3px solid #c9cacf"><p><b>${this.inline(arg)}</b></p>${this.body(c)}</div>\n`; case 'sidebar': return `<div style="float:right;width:15em;margin:.3em 0 1em 1.6em;padding:.9em 1.1em;background-color:#f3f3f4;border-radius:10px;font-size:.88em"><p><b>${this.inline(arg)}</b></p>${opt.subtitle ? `<p><i>${this.inline(opt.subtitle)}</i></p>` : ''}${this.body(c)}</div>\n`;
      case 'epigraph': case 'highlights': case 'pull-quote': return `<blockquote>${this.body([arg, ...c])}</blockquote>\n`; case 'compound': case 'container': case 'only': case 'class': case 'cssclass': case 'rst-class': case 'hlist': case 'centered': return name === 'centered' ? `<p style="text-align:center"><b>${this.inline(arg)}</b></p>` : this.body(c); case 'rubric': return `<p><b>${this.inline(arg)}</b></p>\n`;
      case 'versionadded': case 'versionchanged': case 'deprecated': case 'versionremoved': return `<p><i>${{ versionadded: 'New in version', versionchanged: 'Changed in version', deprecated: 'Deprecated since version', versionremoved: 'Removed in version' }[name]} ${esc(arg)}${c.some(x => x.trim()) ? `: ${this.tight(c).trim()}` : '.'}</i></p>\n`;
      case 'table': return this.body(c).replace(/<table>/, `<table>${arg ? `<caption>${this.inline(arg)}</caption>` : ''}`); case 'glossary': return this.body(c);
      case 'csv-table': { const rows: string[][] = []; const read = (l: string) => { const r: string[] = []; const d = opt.delim === 'tab' ? '\t' : opt.delim || ','; let cur = '', q = false; for (let k = 0; k < l.length; k++) { const ch = l[k]; if (q) { if (ch === '"') { if (l[k + 1] === '"') { cur += '"'; k++; } else q = false; } else cur += ch; } else if (ch === '"' && !cur.trim()) { q = true; cur = ''; } else if (ch === d) { r.push(cur.trim()); cur = ''; } else if (ch === '\n') { r.push(cur.trim()); rows.push(r.splice(0)); cur = ''; } else cur += ch; } if (cur.trim() || r.length) { r.push(cur.trim()); rows.push(r); } }; let head = +(opt['header-rows'] ?? 0) || 0; if (opt.header) { read(opt.header); head++; } read(c.join('\n')); return cells(rows.filter(r => r.some(Boolean)).map(r => r.map(x => this.tight(x.split('\n')))), head, arg); }
      case 'list-table': { const rows: string[][] = []; let row: string[][] | null = null; for (const l of c) { const a = /^(\s*[*-])\s+([*-])(?:\s(.*))?$/.exec(l), d = !a && /^(\s+)([*-])(?:\s(.*))?$/.exec(l); if (a) { if (row) rows.push(row.map(x => this.tight(x))); row = [[a[3] ?? '']]; } else if (row && d && d[1].length <= 3) row.push([d[3] ?? '']); else row?.at(-1)?.push(l.replace(/^ {1,4}/, '')); } if (row) rows.push(row.map(x => this.tight(x))); return cells(rows, +(opt['header-rows'] ?? 0) || 0, arg); }
    }
    if (/(^|:)(function|class|method|attribute|data|exception|module|type|macro|struct|enum|member|var|staticmethod|classmethod|property|describe|object|option|envvar|cmdoption|program|confval|decorator|automodule|autoclass|autofunction|automethod|autoexception|autodata)$/.test(name)) return `<dl><dt>${[arg, ...extra].filter(Boolean).map(x => `<code>${esc(x)}</code>`).join('<br>')}</dt>${c.some(x => x.trim()) ? `<dd>${this.body(c)}</dd>` : ''}</dl>\n`;
    this.left++; return c.some(x => x.trim()) ? this.body(c) : '';
  }

  grid(b: string[]): string {
    const W = Math.max(...b.map(x => x.length)); if (b.length * W > 4e6) return pre(b.join('\n')); const g = b.map(x => x.padEnd(W)), H = g.length, sep = g.findIndex(l => /^\+=[=+]*\+\s*$/.test(l)), cellsAt: { r: number; c: number; r2: number; c2: number }[] = [], done = new Set<string>();
    const h = (r: number, a: number, z: number) => { for (let c = a; c <= z; c++) if (!'+-='.includes(g[r][c])) return false; return true; }, v = (c: number, a: number, z: number) => { for (let r = a; r <= z; r++) if (!'+|'.includes(g[r][c])) return false; return true; };
    const queue: [number, number][] = [[0, 0]]; let guard = 0; while (queue.length && guard++ < 50000) { queue.sort((x, y) => x[0] - y[0] || x[1] - y[1]); const [r, c] = queue.shift()!; const k = `${r},${c}`; if (done.has(k) || r >= H - 1 || c >= W - 1 || g[r]?.[c] !== '+') continue; done.add(k); let hit = false; for (let c2 = c + 1; c2 < W && !hit && '+-='.includes(g[r][c2]); c2++) if (g[r][c2] === '+') for (let r2 = r + 1; r2 < H && '+|'.includes(g[r2][c2]); r2++) if (g[r2][c2] === '+' && g[r2][c] === '+' && h(r2, c, c2) && v(c, r, r2)) { cellsAt.push({ r, c, r2, c2 }); queue.push([r, c2], [r2, c]); hit = true; break; } }
    const rows = [...new Set(cellsAt.map(x => x.r))].sort((a, z) => a - z), cols = [...new Set(cellsAt.map(x => x.c))].sort((a, z) => a - z); if (!rows.length) return pre(b.join('\n')); const rAt = (x: number) => { const k = rows.indexOf(x); return k < 0 ? rows.length : k; }, cAt = (x: number) => { const k = cols.indexOf(x); return k < 0 ? cols.length : k; };
    return `<table border="1">${rows.map(r => `<tr>${cellsAt.filter(x => x.r === r).sort((a, z) => a.c - z.c).map(x => { const t = this.tight(g.slice(x.r + 1, x.r2).map(l => l.slice(x.c + 1, x.c2).replace(/^ /, '').trimEnd())), rs = rAt(x.r2) - rAt(x.r), cs = cAt(x.c2) - cAt(x.c), k = sep > 0 && x.r < sep ? 'th' : 'td'; return `<${k}${rs > 1 ? ` rowspan="${rs}"` : ''}${cs > 1 ? ` colspan="${cs}"` : ''}>${t}</${k}>`; }).join('')}</tr>`).join('')}</table>\n`;
  }
  simple(b: string[]): string {
    const col = [...b[0].matchAll(/=+/g)].map(m => [m.index, m.index + m[0].length]); let head = -1; const rows: { cells: string[][]; span: number[] }[] = []; let spans: number[][] | null = null;
    for (let k = 1; k < b.length; k++) {
      const l = b[k]; if (/^=[=\s]*$/.test(l)) { if (k < b.length - 1 && head < 0) head = rows.length; continue; } if (/^-[-\s]*$/.test(l)) { continue; } if (blank(l)) { if (rows.length) rows.at(-1)!.cells.forEach(c => c.push('')); continue; }
      const under = b[k + 1] && /^-[-\s]*$/.test(b[k + 1]) ? [...b[k + 1].matchAll(/-+/g)].map(m => [m.index, m.index + m[0].length]) : null; spans = under; const use = spans ?? col, first = l.slice(use[0][0], use[1]?.[0] ?? undefined).trim();
      const parts = use.map(([a], q) => l.slice(a, q + 1 < use.length ? use[q + 1][0] : undefined).trimEnd()); if (!first && rows.length && !spans) { parts.forEach((p, q) => rows.at(-1)!.cells[q]?.push(p)); continue; }
      rows.push({ cells: parts.map(p => [p === '\\' ? '' : p]), span: use.map(([a, z]) => Math.max(1, col.filter(([x]) => x >= a && x < z).length)) });
    }
    const row = (r: typeof rows[0], t: string) => `<tr>${r.cells.map((c, q) => `<${t}${r.span[q] > 1 ? ` colspan="${r.span[q]}"` : ''}>${this.tight(c)}</${t}>`).join('')}</tr>`; head = Math.max(0, head);
    return `<table>${head ? `<thead>${rows.slice(0, head).map(r => row(r, 'th')).join('')}</thead>` : ''}<tbody>${rows.slice(head).map(r => row(r, 'td')).join('')}</tbody></table>\n`;
  }
}

/** Python's proposals begin like a letter: "PEP: 8", "Title: ...". Taken off the lines and set as a heading. */
function proposal(lines: string[]): string {
  if (!/^PEP:\s*\d+$/.test(lines[0] ?? '')) return ''; const f = new Map<string, string>(); let i = 0, k = ''; for (; i < lines.length && !blank(lines[i]); i++) { const m = /^([A-Z][\w-]*):\s*(.*)$/.exec(lines[i]); if (m) f.set(k = m[1], m[2]); else if (k) f.set(k, `${f.get(k)} ${lines[i].trim()}`); } if (!f.get('Title')) return '';
  lines.splice(0, i); return front(esc(f.get('Title')!), `PEP ${f.get('PEP')}`, esc((f.get('Author') ?? '').replace(/\s*<[^>]*>/g, '')), f.get('Status') && esc(f.get('Status')!), f.get('Created') && esc(dated(f.get('Created')!.replace(/-/g, ' '))));
}

export default async function rst(_id: string, input: Input): Promise<Opened> {
  const source = textOf(input), lines = source.replace(/\t/g, '        ').replace(/[\f\v]/g, ' ').split('\n').map(l => l.trimEnd()), r = new Rst(), pep = proposal(lines); r.scan(lines);
  // Section names are links too, and may be used before they appear.
  const pass = new Rst(); for (let i = 1; i < lines.length; i++) if (lines[i].length > 2 && PUNCT.test(lines[i]) && !blank(lines[i - 1]) && ind(lines[i - 1]) <= 1 && lines[i].length >= Math.min(4, width(lines[i - 1].trim())) && !PUNCT.test(lines[i - 1])) { const t = lines[i - 1].trim(); if (!r.targets.has(norm(t))) r.targets.set(norm(t), '#' + pass.id(r.inline(t))); } r.anonAt = r.autoAt = r.starAt = 0;
  for (let i = 0; i < lines.length; i++) { const m = /^\s*\.\. \|/.exec(lines[i]); if (m) { const b: string[] = []; const f = lines[i].trim().slice(3); while (i + 1 < lines.length && !blank(lines[i + 1]) && ind(lines[i + 1]) > 0) b.push(lines[++i]); r.explicit(f, b); } }
  let html = pep + r.blocks(lines); html = html.replace(/<x-toc><\/x-toc>/g, () => contents(r.heads.filter((x, i) => i > 0 || r.heads.filter(y => y.d === 1).length > 1))); const tail = [...r.notes.values()].filter(f => f.n).sort((a, b) => a.n - b.n).map(f => ({ n: f.n, html: r.body([f.body[0], ...trimmed(f.body.slice(1).length ? f.body.slice(1) : [''])]) }));
  html = html.replace(/<(pre|code)\b[\s\S]*?<\/\1>|(?<=[ >]) ?---(?= )/g, (m, t) => t ? m : m.replace('---', '\u2014'));
  return finish(html + noteList(tail), input, { source, lang: 'rst', facts: { 'Parts not shown': r.left || undefined } });
}
