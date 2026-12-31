// The same page of text, now with a caret in it. Only fetched when somebody wants to change something.
import { defaultKeymap, history, historyKeymap, indentLess, indentMore, insertTab, redo, undo } from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import { EditorSelection, EditorState, RangeSetBuilder, StateEffect, StateField, type Text } from '@codemirror/state';
import { Decoration, type DecorationSet, drawSelection, EditorView, keymap, lineNumbers } from '@codemirror/view';
import type { Ctx, Mounted } from '../core/host.ts';

export interface Look { size: number; LH: number; gut: number; pad: number; wrap: boolean; digits: number; lang?: string; ext?: string; top: number; from: number; to: number }
const ink = Array.from({ length: 40 }, (_, i) => Decoration.mark({ class: `t${i}` })), hit = Decoration.mark({ class: 'tx-found' }), here = Decoration.mark({ class: 'tx-found on' });

export function editor(host: HTMLElement, text: string, code: (t: string) => Uint8Array, look: Look, ctx: Ctx): Mounted {
  const crlf = /\r\n/.test(text) && !/[^\r]\n|\r(?!\n)/.test(text), nl = crlf ? '\r\n' : text.includes('\n') || !text.includes('\r') ? '\n' : '\r', place = (n: number) => crlf ? n - (text.slice(0, n).match(/\r\n/g)?.length ?? 0) : n;   // two letters end a line in the file, one step in the editor
  const paint = StateEffect.define<{ from: number; to: number; set: DecorationSet }>(), seek = StateEffect.define<DecorationSet>(), layer = (e: typeof paint | typeof seek) => StateField.define<DecorationSet>({ create: () => Decoration.none, update(d, tr) { d = d.map(tr.changes); for (const x of tr.effects) if (x.is(paint) && e === paint) d = x.value.set; else if (x.is(seek) && e === seek) d = x.value; return d; }, provide: f => EditorView.decorations.from(f) });
  let size = look.size, saved: Text, dead = false, dirty = false; const ratio = look.LH / look.size, indent = /^(\t| {2,8})\S/m.exec(text.slice(0, 200000))?.[1] ?? '  ';
  const style = EditorView.theme({
    '&': { position: 'absolute', inset: '0', color: ctx.dark ? '#dcdde1' : '#1f2024', background: 'var(--bg)' }, '&.cm-focused': { outline: 'none' }, '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: 'var(--lh)', fontVariantLigatures: 'none', fontKerning: 'none', scrollbarWidth: 'thin', scrollbarColor: ctx.dark ? 'rgb(255 255 255 / .18) transparent' : 'rgb(0 0 0 / .18) transparent' },
    '.cm-content': { padding: '32px 0 72px', caretColor: 'var(--accent)' }, '.cm-line': { padding: `0 ${look.pad}px 0 ${look.digits ? 0 : look.gut}px` }, '.cm-gutters': { background: 'var(--bg)', border: '0', color: 'var(--faint)' }, '.cm-lineNumbers .cm-gutterElement': { minWidth: `${look.gut}px`, padding: '0 2.55em 0 0', fontSize: '.86em', opacity: ctx.dark ? '.55' : '.7', fontVariantNumeric: 'tabular-nums' },
    '.cm-cursor': { borderLeft: '1.5px solid var(--accent)' }, '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { background: `color-mix(in srgb, var(--accent) ${ctx.dark ? 38 : 22}%, transparent) !important` }, '.tx-found': { borderRadius: '3px', background: ctx.dark ? 'rgb(255 214 92 / .24)' : 'rgb(255 205 40 / .38)' }, '.tx-found.on': { background: ctx.dark ? 'rgb(255 196 40 / .5)' : 'rgb(255 190 0 / .85)' },
  }, { dark: ctx.dark });

  /* Colour, from the same worker that colours the text to read */
  const worker = new Worker(new URL('./text-worker.ts', import.meta.url), { type: 'module' }); let lang = false, wait = 0, asked: { doc: Text; from: number; to: number } | null = null, again = false; worker.onerror = () => { lang = false; };
  const colour = () => { clearTimeout(wait); wait = window.setTimeout(() => { if (!lang || dead) return; if (asked) { again = true; return; } const doc = view.state.doc, { from: a, to: b } = view.viewport, from = b < 2e5 ? 0 : doc.lineAt(Math.max(0, a - 2e4)).from, to = b; if (to - from > 3e5) return; asked = { doc, from, to }; worker.postMessage({ s: 1, k: 1e9, text: doc.sliceString(from, to, '\n'), before: '' }); }, 30); };
  worker.onmessage = ({ data: m }) => {
    if (m.opened) { lang = !!m.lang; return colour(); } const q = asked; asked = null; if (!q || dead) return; if (again || q.doc !== view.state.doc) { again = false; if (q.doc !== view.state.doc) return colour(); colour(); }
    const t = m.tokens as Uint32Array, set = new RangeSetBuilder<Decoration>(), low = view.viewport.from - 2000; for (let i = 0; i < t.length; i += 2) { const a = q.from + t[i], b = i + 2 < t.length ? q.from + t[i + 2] : q.to; if (t[i + 1] && b > a && b > low) set.add(a, Math.min(b, q.to), ink[t[i + 1]] ?? ink[0]); } view.dispatch({ effects: paint.of({ from: q.from, to: q.to, set: set.finish() }) });
  };

  let sent: Text | null = null; const make = () => { sent = view.state.doc; return code(view.state.sliceDoc()); };
  const view = new EditorView({ parent: host, state: EditorState.create({ doc: text, extensions: [
    EditorState.lineSeparator.of(nl), history(), drawSelection(), layer(paint), layer(seek), style, indentUnit.of(indent), EditorState.tabSize.of(4), look.wrap ? EditorView.lineWrapping : [], look.digits ? lineNumbers() : [], EditorView.contentAttributes.of({ spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off', 'aria-label': ctx.name }),
    keymap.of([{ key: 'Tab', run: v => v.state.selection.main.empty ? indent === '\t' ? insertTab(v) : (v.dispatch(v.state.replaceSelection(indent)), true) : indentMore(v), shift: indentLess }, ...historyKeymap, ...defaultKeymap.filter(k => !/^(Mod-i|Ctrl-m|Shift-Alt-m|Alt-Mod-\\|Mod-Alt-\\)$/i.test(k.key ?? '') && k.key !== 'Escape')]),
    EditorView.updateListener.of(u => { if (u.docChanged) { const d = !u.state.doc.eq(saved); if (d !== dirty) { dirty = d; ctx.draft(d ? make : null); } if (query) scan(); } if (u.docChanged || u.viewportChanged) colour(); }),
  ] }) }); saved = view.state.doc; worker.postMessage({ open: 1, lang: look.lang, ext: look.ext, head: text.slice(0, 2000) });
  const resize = (n: number) => { size = Math.max(8, Math.min(72, n)); view.dom.style.fontSize = size + 'px'; view.dom.style.setProperty('--lh', Math.round(size * ratio) + 'px'); view.requestMeasure(); }; resize(size);
  view.dispatch({ selection: EditorSelection.single(place(look.from), place(look.to)), effects: EditorView.scrollIntoView(place(look.top), { y: 'start', yMargin: 0 }) }); view.focus();

  /* Find */
  let query = '', hits: number[] = [], cur = -1; const MAX = 1e5;
  const lit = () => { const b = new RangeSetBuilder<Decoration>(); hits.slice(0, 5000).forEach((h, i) => b.add(h, h + query.length, i === cur ? here : hit)); if (cur >= 5000) b.add(hits[cur], hits[cur] + query.length, here); view.dispatch({ effects: seek.of(b.finish()) }); ctx.pill(query ? { text: hits.length ? `${(cur + 1).toLocaleString('en')} of ${hits.length.toLocaleString('en')}${hits.length >= MAX ? '+' : ''}` : 'Not found' } : null); };
  const scan = () => { hits = []; const t = view.state.doc.toString(), re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'); for (let m; hits.length < MAX && (m = re.exec(t));) hits.push(m.index); cur = Math.min(cur, hits.length - 1); setTimeout(() => { if (!dead) lit(); }); };
  return {
    find(q, next, back) { if (!q) { query = ''; hits = []; cur = -1; lit(); view.focus(); return 0; } if (q !== query) { query = q; scan(); const at = view.state.selection.main.from; cur = hits.findIndex(h => h >= at); if (cur < 0) cur = 0; } else if (next && hits.length) cur = (cur + (back ? hits.length - 1 : 1)) % hits.length; if (hits.length) view.dispatch({ selection: { anchor: hits[cur], head: hits[cur] + q.length }, effects: EditorView.scrollIntoView(hits[cur], { y: 'center' }) }); lit(); return hits.length; },
    zoom: by => resize(typeof by === 'number' ? size * (by > 1 ? 1.12 : 1 / 1.12) : look.size), undo: a => void (a ? redo : undo)(view), saved() { saved = sent ?? saved; dirty = !view.state.doc.eq(saved); ctx.draft(dirty ? () => make() : null); }, key(e) { if (e.key === 'Escape') { ctx.again(); return true; } },
    dispose() { dead = true; clearTimeout(wait); worker.terminate(); view.destroy(); },
  };
}
export default () => ({});
