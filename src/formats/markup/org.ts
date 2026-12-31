import type { Input, Opened } from '../../core/types.ts';
import { aside, cap, esc, finish, front, h, link, noteList, noteRef, plain, pre, slugs, texMark, textOf } from './util.ts';
import { contents } from './md.ts';

const ENT: Record<string, string> = Object.fromEntries('alpha:α beta:β gamma:γ delta:δ epsilon:ε zeta:ζ eta:η theta:θ iota:ι kappa:κ lambda:λ mu:μ nu:ν xi:ξ pi:π rho:ρ sigma:σ tau:τ phi:φ chi:χ psi:ψ omega:ω Gamma:Γ Delta:Δ Theta:Θ Lambda:Λ Xi:Ξ Pi:Π Sigma:Σ Phi:Φ Psi:Ψ Omega:Ω rarr:→ to:→ larr:← rightarrow:→ leftarrow:← harr:↔ uarr:↑ darr:↓ rArr:⇒ lArr:⇐ hArr:⇔ times:× div:÷ pm:± plusmn:± le:≤ ge:≥ ne:≠ approx:≈ infin:∞ infty:∞ sum:∑ prod:∏ int:∫ part:∂ nabla:∇ radic:√ isin:∈ in:∈ notin:∉ cap:∩ cup:∪ sub:⊂ sup:⊃ forall:∀ exist:∃ empty:∅ and:∧ or:∨ not:¬ cdot:⋅ middot:· bull:• hellip:… dots:… ndash:– mdash:— nbsp:\u00a0 deg:° copy:© reg:® trade:™ para:¶ sect:§ dagger:† laquo:« raquo:» lsquo:‘ rsquo:’ ldquo:“ rdquo:” euro:€ pound:£ yen:¥ cent:¢ frac12:½ frac14:¼ sup2:² sup3:³ checkmark:✓ hearts:♥ star:⋆ slash:/ vert:| amp:& lt:< gt:> tilde:~ aacute:á eacute:é iacute:í oacute:ó uacute:ú ntilde:ñ auml:ä ouml:ö uuml:ü szlig:ß ccedil:ç agrave:à egrave:è aring:å oslash:ø aelig:æ'.split(' ').map(p => { const i = p.indexOf(':'); return [p.slice(0, i), p.slice(i + 1)]; }));
const PIC = /\.(png|jpe?g|gif|svg|webp|avif|bmp)$/i, ITEM = /^(\s*)([-+]|\s\*|(?:\d+|[a-zA-Z])[.)])(?:\s+|$)/, ind = (l: string) => /^[ \t]*/.exec(l)![0].replace(/\t/g, '        ').length;

class Org {
  id = slugs(); heads: { d: number; t: string; id: string }[] = []; meta: Record<string, string> = {}; notes = new Map<string, string>(); order: string[] = []; done = new Set(['DONE', 'CANCELLED', 'CANCELED']); todo = new Set(['TODO', 'NEXT', 'WAITING', 'HOLD', 'STARTED', 'INPROGRESS', 'WAIT', 'PROJ', 'IDEA']); macros = new Map<string, string>(); links = new Map<string, string>(); depth = 0; ids = new Map<string, string>();
  num(k: string) { let i = this.order.indexOf(k); if (i < 0) i = this.order.push(k) - 1; return i + 1; }
  inline(t: string, deep = 0): string {
    if (deep > 8) return esc(t); const kept: string[] = [], keep = (s: string) => `\u0001${kept.push(s) - 1}\u0002`, P = String.raw`(^|[\s\-({'"\u0002\u2014>])`, S = String.raw`(?=$|[\s\-.,:!?;'")}\[\\\u0001\u2014<])`;
    t = t.replace(/\{\{\{([\w-]+)(?:\(([^{}]*)\))?\}\}\}/g, (_, n, a) => { const m = this.macros.get(n.toLowerCase()), v = (a ?? '').split(/(?<!\\),/).map((x: string) => x.replace(/\\,/g, ',').trim()); return m === undefined ? this.meta[n.toLowerCase()] ?? v[0] ?? '' : m.replace(/\$(\d)/g, (_: string, i: string) => v[+i - 1] ?? ''); });
    t = t.replace(/@@(\w+):([\s\S]*?)@@/g, (_, b, x) => b === 'html' ? keep(x) : '');
    t = t.replace(new RegExp(`${P}([=~])(\\S|\\S[\\s\\S]*?\\S)\\2${S}`, 'g'), (_, a, _c, s) => a + keep(`<code>${esc(s.replace(/\u0001(\d+)\u0002/g, ''))}</code>`));
    t = t.replace(/\[\[((?:[^\]\\]|\\.|\](?!\[|\]))+)\](?:\[([\s\S]*?)\])?\]/g, (_, to: string, d?: string) => {
      to = to.replace(/\\([\[\]\\])/g, '$1').trim(); const ab = /^(\w[\w-]*)(?::(.*))?$/.exec(to), base = ab && this.links.get(ab[1]); if (base) to = base.includes('%s') ? base.replace('%s', ab![2] ?? '') : base + (ab![2] ?? ''); const f = to.replace(/^file:/, '').replace(/::.*$/, '');
      if (PIC.test(f) && !d) return keep(`<img src="${esc(f)}" alt="">`); const x = d ? PIC.test(d) && /^(file:|https?:|\.)/.test(d) ? `<img src="${esc(d.replace(/^file:/, ''))}" alt="">` : this.inline(d, deep + 1) : esc(to.replace(/^(file|\*|#|mailto|info|help):?/, m => m === 'mailto:' ? '' : /^(file|info|help)/.test(m) ? '' : ''));
      if (/^(https?|ftp|mailto|tel):/i.test(to)) return keep(link(to, x)); const k = this.ids.get(to.replace(/^\*/, '').replace(/^id:/, '#').toLowerCase()); return keep(k ? `<a href="#${esc(k)}">${x}</a>` : d ? `<a>${x}</a>` : x);
    });
    t = t.replace(/\[fn:([\w-]*)(?::([^\]]*(?:\[[^\]]*\][^\]]*)*))?\]/g, (_, k, d) => { if (!k) k = `anon ${this.order.length}`; if (d !== undefined) this.notes.set(k, d); return this.notes.has(k) ? keep(noteRef(this.num(k))) : ''; });
    t = t.replace(/\\\(([\s\S]+?)\\\)/g, (_, x) => keep(texMark(x))).replace(/\\\[([\s\S]+?)\\\]/g, (_, x) => keep(texMark(x, true))).replace(/\$\$([\s\S]+?)\$\$/g, (_, x) => keep(texMark(x, true))).replace(/(^|[\s('"\-])\$([^\s$.,;](?:[^$\n]*?[^\s$.,;])?)\$(?=$|[\s.,;:!?)'"\-])/g, (_, a, x) => a + keep(texMark(x)));
    t = t.replace(/<((?:https?|mailto):[^>\s]+)>/g, (_, u) => keep(link(u, esc(u.replace(/^mailto:/, ''))))).replace(/\bhttps?:\/\/[^\s<>"\]]*[^\s<>"'\].,;:!?)]/g, u => keep(link(u, esc(u))));
    t = t.replace(/([<\[])(\d{4}-\d\d-\d\d)(?: ([^\s\d>\]]+))?(?: (\d{1,2}:\d\d(?:-\d{1,2}:\d\d)?))?([^>\]\n]*)[>\]](?:--[<\[](\d{4}-\d\d-\d\d)[^>\]]*[>\]])?/g, (_, _b, d, w, h, _r, e) => keep(`<span style="color:#6b6c70;white-space:nowrap">${esc([d, w, h].filter(Boolean).join(' '))}${e ? ` – ${e}` : ''}</span>`));
    t = t.replace(/<<<?([^<>\n]+)>>>?/g, (_, x) => keep(`<a id="${esc(x)}"></a>`)).replace(/\[(\d+\/\d+|\d+%)\]/g, (_, x) => keep(`<small>${x}</small>`));
    t = t.replace(/\\([A-Za-z]+\d*)(?:\{\}|(?![A-Za-z]))/g, (m, e) => ENT[e] ?? m).replace(/\\\\[ \t]*(\n|$)/g, () => keep('<br>\n'));
    t = esc(t).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/(\S)([_^])\{([^{}]*)\}/g, (_, a, c, x) => `${a}<su${c === '_' ? 'b' : 'p'}>${x}</su${c === '_' ? 'b' : 'p'}>`).replace(/([\p{L}\d)])\^(-?[\dA-Za-z]+)(?![\w^])/gu, '$1<sup>$2</sup>');
    for (const [c, tag] of [['*', 'b'], ['/', 'i'], ['_', 'u'], ['+', 'del']]) { const q = '\\' + c; for (let i = 0; i < 2; i++) t = t.replace(new RegExp(`${P}${q}(?=[^\\s${q}])([^${c === '/' ? '\\n' : ''}]*?(?:\\n[^\\n${q}]*?)?[^\\s])${q}${S}`, 'g'), (m, a, x) => x.includes('\n\n') || (c === '/' && /^<\//.test(m)) ? m : `${a}<${tag}>${x}</${tag}>`); }
    t = t.replace(/(^|[^-])---(?=[^-]|$)/g, '$1\u2014').replace(/(^|[^-])--(?=[^-]|$)/g, '$1\u2013'); for (let i = 0; i < 4 && t.includes('\u0001'); i++) t = t.replace(/\u0001(\d+)\u0002/g, (_, i) => kept[+i]); return t;
  }

  blocks(L: string[]): string {
    if (++this.depth > 40) { this.depth--; return pre(L.join('\n')); } let out = '', i = 0, caption = ''; const n = L.length; const fig = (s: string) => { if (!caption) return s; const c = `<figcaption>${this.inline(caption)}</figcaption>`; caption = ''; return `<figure>${s}${c}</figure>\n`; };
    while (i < n) {
      const l = L[i]; let m: RegExpExecArray | null; if (!l.trim()) { i++; continue; }
      if ((m = /^(\*+)\s+(.*)$/.exec(l))) {
        let t = m[2]; const tags = /\s+:([\w@#%:]+):\s*$/.exec(t); if (tags) t = t.slice(0, tags.index); const w = /^([A-Z][A-Z_-]+)(?=\s|$)/.exec(t)?.[1] ?? '', st = this.todo.has(w) || this.done.has(w) ? w : ''; if (st) t = t.slice(st.length).trim(); if (/^COMMENT\b/.test(t)) { i++; while (i < n && !(/^(\*+)\s/.exec(L[i])?.[1].length! <= m[1].length)) i++; continue; }
        const pri = /^\[#(\w+)\]\s*/.exec(t); if (pri) t = t.slice(pri[0].length); const x = this.inline(t), id = this.id(x); this.heads.push({ d: m[1].length, t: plain(x), id }); let extra = ''; i++;
        while (i < n && /^\s*(SCHEDULED|DEADLINE|CLOSED):/.test(L[i])) extra += L[i++].replace(/(SCHEDULED|DEADLINE|CLOSED):\s*([<\[][^>\]]+[>\]])\s*/g, (_, k, d) => `${cap(k.toLowerCase())} ${this.inline(d)}  `).trim();
        out += h(m[1].length + (this.meta.title ? 1 : 0), `${st ? `<span style="color:${this.done.has(st) ? '#23824a' : '#c43a31'};font-size:.72em;letter-spacing:.04em">${st}</span> ` : ''}${pri ? `<span style="color:#a86a00;font-size:.72em">${pri[1]}</span> ` : ''}${x}${tags ? ` <small style="color:#6b6c70;font-weight:400">${esc(tags[1].split(':').join(' '))}</small>` : ''}`, id) + (extra ? `<p><small>${extra}</small></p>\n` : ''); continue;
      }
      if ((m = /^\s*#\+begin_(\w+)[ \t]*(.*)$/i.exec(l))) {
        const k = m[1].toLowerCase(), end = new RegExp(`^\\s*#\\+end_${k}\\b`, 'i'); let j = i + 1; while (j < n && !end.test(L[j])) j++; if (j < n || k === 'src') { const b = L.slice(i + 1, j), pad = Math.min(...b.filter(x => x.trim()).map(ind)), body = b.map(x => x.replace(/\t/g, '        ').slice(Number.isFinite(pad) ? pad : 0)); i = j + 1; const raw = body.join('\n').replace(/^,(?=[*,]|#\+)/gm, '');
          if (k === 'src') out += fig(pre(raw, { 'emacs-lisp': 'elisp', elisp: 'elisp', sh: 'bash', shell: 'bash', C: 'c', ditaa: '' }[m[2].split(/\s/)[0]] ?? m[2].split(/\s/)[0])); else if (k === 'example') out += fig(pre(raw)); else if (k === 'quote') out += `<blockquote>${this.blocks(body)}</blockquote>\n`; else if (k === 'verse') out += `<p>${body.map(x => `${'&nbsp;'.repeat(ind(x))}${this.inline(x.trim())}`).join('<br>')}</p>\n`; else if (k === 'center') out += `<div style="text-align:center">${this.blocks(body)}</div>\n`; else if (k === 'export') out += /^html/i.test(m[2]) ? raw + '\n' : ''; else if (k === 'html') out += raw; else if (k === 'comment') { /* not for readers */ } else if (/^(note|tip|warning|important|caution|info|danger)$/.test(k)) out += aside(k, cap(k), this.blocks(body)); else out += this.blocks(body); continue; }
      }
      if ((m = /^\s*#\+(\w+)(?:\[[^\]]*\])?:\s*(.*)$/.exec(l))) { const k = m[1].toLowerCase(); if (k === 'caption') caption += (caption ? ' ' : '') + m[2]; else if (k === 'toc') out += '<x-toc></x-toc>'; else if (k === 'html') out += m[2] + '\n'; i++; continue; }
      if (/^\s*#(\s|$|\+)/.test(l)) { i++; continue; }
      if ((m = /^\s*:([\w-]+):\s*$/.exec(l)) && m[1].toUpperCase() !== 'END') { let j = i + 1; while (j < n && !/^\s*:END:\s*$/i.test(L[j]) && !/^\*+ /.test(L[j])) j++; if (/^\s*:END:/i.test(L[j] ?? '')) { if (!/^(PROPERTIES|LOGBOOK|CLOCK|ID)$/i.test(m[1])) out += this.blocks(L.slice(i + 1, j)); i = j + 1; continue; } }
      if (/^\s*CLOCK:/.test(l)) { i++; continue; } if (/^\s*-{5,}\s*$/.test(l)) { out += '<hr>\n'; i++; continue; }
      if (/^\s*:(\s|$)/.test(l)) { const b: string[] = []; while (i < n && /^\s*:(\s|$)/.test(L[i])) b.push(L[i++].replace(/^\s*: ?/, '')); out += fig(pre(b.join('\n'))); continue; }
      if (/^\s*\|/.test(l)) {
        const rows: (string[] | null)[] = []; while (i < n && /^\s*\|/.test(L[i])) { const r = L[i++].trim(); rows.push(/^\|-/.test(r) ? null : r.replace(/^\||\|$/g, '').split(/(?<!\\)\|(?![^\[]*\]\])/).map(x => x.trim())); } while (rows.length && !rows[0]) rows.shift(); while (i < n && /^\s*#\+TBLFM:/i.test(L[i])) i++;
        const al: string[] = []; const real = rows.filter((r): r is string[] => { if (r?.every(c => !c || /^<[lrc]?\d*>$/.test(c)) && r.some(Boolean)) { r.forEach((c, k) => { const a = /^<([lrc])/.exec(c)?.[1]; if (a) al[k] = a; }); return false; } return !!r; }), cut = rows.indexOf(null), head = cut > 0 && cut < rows.length - 1 ? rows.slice(0, cut).filter(Boolean).length : 0, W = Math.max(0, ...real.map(r => r.length));
        for (let c = 0; c < W; c++) if (!al[c]) { const v = real.slice(head).map(r => r[c]).filter(Boolean); if (v.length && v.filter(x => /^[<>]?[-+]?[\d.,]+(e[-+]?\d+)?%?$/i.test(x)).length >= v.length / 2) al[c] = 'r'; } const tr = (r: string[], t: string) => `<tr>${Array.from({ length: W }, (_, c) => `<${t}${al[c] === 'r' ? ' align="right"' : al[c] === 'c' ? ' align="center"' : ''}>${this.inline(r[c] ?? '')}</${t}>`).join('')}</tr>`;
        out += `<table>${caption ? `<caption>${this.inline(caption)}</caption>` : ''}${head ? `<thead>${real.slice(0, head).map(r => tr(r, 'th')).join('')}</thead>` : ''}<tbody>${real.slice(head).map(r => tr(r, 'td')).join('')}</tbody></table>\n`; caption = ''; continue;
      }
      if ((m = /^\[fn:([\w-]+)\]\s*(.*)$/.exec(l))) { i++; let e = 0; while (i < n && !/^(\[fn:|\*+ )/.test(L[i]) && (L[i].trim() ? (e = 0, true) : ++e < 2)) i++; continue; }
      if ((m = ITEM.exec(l)) && !/^\*/.test(l)) {
        const at = ind(l), num = /\d|[a-zA-Z]/.test(m[2]); let def = false, start = ''; const items: string[] = [];
        while (i < n) { const k = ITEM.exec(L[i]); if (!k || ind(L[i]) !== at || /\d|[a-zA-Z]/.test(k[2]) !== num || /^\*/.test(L[i])) break; let f = L[i].slice(k[0].length); const w = ind(L[i]) + 1; i++; const b: string[] = []; let e = 0; while (i < n && !/^\*+ /.test(L[i])) { if (!L[i].trim()) { if (++e >= 2) break; } else { if (ind(L[i]) < w) break; e = 0; } b.push(L[i++]); } while (b.length && !b.at(-1)!.trim()) b.pop();
          const c = /^\[@(\w+)\]\s*/.exec(f); if (c) { start = c[1]; f = f.slice(c[0].length); } const box = /^\[([ xX-])\]\s+/.exec(f); if (box) f = f.slice(box[0].length); const d = !num && /^(.*?)\s+::(?:\s+|$)/.exec(f); if (d) { def = true; f = f.slice(d[0].length); } const pad = Math.min(...b.filter(x => x.trim()).map(ind)); let html = this.blocks([f, ...b.map(x => x.replace(/^\t+/, t => '        '.repeat(t.length)).slice(Number.isFinite(pad) ? pad : 0))]); html = html.replace(/^<p>((?:(?!<\/?p>)[\s\S])*)<\/p>\s*(?=$|<[uo]l|<dl)/, '$1');
          items.push(d ? `<dt>${this.inline(d[1])}</dt><dd>${html}</dd>` : def ? `<dd>${html}</dd>` : `<li>${box ? `<input type="checkbox"${/x/i.test(box[1]) ? ' checked' : ''}>` : ''}${html}</li>`); let z = i, blankN = 0; while (z < n && !L[z].trim()) { z++; blankN++; } if (blankN < 2 && z < n && ITEM.test(L[z]) && ind(L[z]) === at) i = z; }
        out += def ? `<dl>${items.join('\n')}</dl>\n` : num ? `<ol${start ? ` start="${esc(start)}"` : ''}>${items.join('\n')}</ol>\n` : `<ul>${items.join('\n')}</ul>\n`; if (items.length) continue;
      }
      if ((m = /^\s*\\begin\{(\w+\*?)\}/.exec(l))) { const b: string[] = []; while (i < n) { b.push(L[i]); if (L[i++].includes(`\\end{${m[1]}}`)) break; } out += texMark(b.join('\n').trim().replace(/\\label\{[^}]*\}/g, ''), true) + '\n'; continue; }
      const p: string[] = [l.trim()]; i++; while (i < n && L[i].trim() && !/^(\*+ |\s*#\+|\s*\||\s*:\w+:\s*$|\s*# |\[fn:[\w-]+\]\s|\s*\\begin\{|\s*-{5,}\s*$)/.test(L[i]) && !ITEM.test(L[i])) p.push(L[i++].trim()); const t = this.inline(p.join('\n')); if (t.trim()) out += /^\s*<img [^>]*>\s*$/.test(t) ? fig(caption ? t : `<p>${t}</p>\n`) : `<p>${t}</p>\n`;
    }
    this.depth--; return out;
  }
}

export default async function org(_id: string, input: Input): Promise<Opened> {
  const source = textOf(input), o = new Org(), L = source.split('\n');
  for (let i = 0; i < L.length; i++) {
    let m = /^\s*#\+(\w+):\s*(.*)$/.exec(L[i]); if (m) { const k = m[1].toLowerCase(), v = m[2].trim(); if (/^(todo|seq_todo|typ_todo)$/.test(k)) { const [a, b] = v.includes('|') ? v.split('|') : [v.split(/\s+/).slice(0, -1).join(' '), v.split(/\s+/).at(-1)!]; for (const w of a.split(/\s+/)) if (w) o.todo.add(w.replace(/\(.*/, '')); for (const w of b.split(/\s+/)) if (w) o.done.add(w.replace(/\(.*/, '')); } else if (k === 'macro') { const s = /^([\w-]+)\s+(.*)$/.exec(v); if (s) o.macros.set(s[1].toLowerCase(), s[2]); } else if (k === 'link') { const s = /^(\S+)\s+(\S+)/.exec(v); if (s) o.links.set(s[1], s[2]); } else o.meta[k] = o.meta[k] ? `${o.meta[k]} ${v}` : v; continue; }
    m = /^\[fn:([\w-]+)\]\s*(.*)$/.exec(L[i]); if (m) { const b = [m[2]]; let j = i + 1, e = 0; while (j < L.length && !/^(\[fn:|\*+ )/.test(L[j]) && (L[j].trim() ? (e = 0, true) : ++e < 2)) b.push(L[j++]); o.notes.set(m[1], b.join('\n').trim()); }
  }
  const pass = slugs(); L.forEach((l, i) => { const m = /^\*+\s+(?:[A-Z]{4,}\s+)?(?:\[#\w\]\s*)?(.*?)(?:\s+:[\w@#%:]+:)?\s*$/.exec(l); if (!m || /^COMMENT\b/.test(m[1])) return; const id = pass(o.inline(m[1])); if (!o.ids.has(m[1].toLowerCase())) o.ids.set(m[1].toLowerCase(), id); for (let j = i + 1; j < i + 8 && L[j] !== undefined && !/^\s*:END:|^\*/.test(L[j]); j++) { const c = /^\s*:(CUSTOM_ID|ID):\s*(\S+)/i.exec(L[j]); if (c) o.ids.set('#' + c[2].toLowerCase(), id); } }); o.order = [];
  let html = o.blocks(L); const notes: { n: number; html: string }[] = []; for (let i = 0; i < o.order.length && i < 5000; i++) notes.push({ n: i + 1, html: o.blocks((o.notes.get(o.order[i]) ?? '').split('\n')) }); html = html.replace(/<x-toc><\/x-toc>/g, () => contents(o.heads));
  const M = o.meta; return finish(front(M.title && o.inline(M.title), M.subtitle && o.inline(M.subtitle), M.author && o.inline(M.author), M.date && o.inline(M.date)) + html + noteList(notes), input, { source, lang: 'org' });
}
